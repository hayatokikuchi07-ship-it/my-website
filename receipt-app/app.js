/* 画面 */
(function () {
  'use strict';
  const C = window.Core, Store = window.Store;
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const yen = n => n == null ? '—' : (n < 0 ? '-' : '') + '¥' + Math.abs(n).toLocaleString('ja-JP');
  const now = () => new Date().toISOString();
  const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  let S = null, R = null, X = null, view = 'home', filt = 'all', search = '', qIndex = 0, month = 'all', qg = null;
  // 画面に出す状態の名前（中の名前はそのまま）
  // 使う人の役割：スタッフは「撮る」「確認（レシート・カードだけ）」だけを見る。経理は全部（設定で人ごとに決める）
  // 払う（請求書・給与・税金）は、先方の優先順位が低いので、設定で「使う」にしたときだけ出す（中身は残してある）
  const payOn = () => !!(S && S.settings && S.settings.usePay);
  const staff = () => ((S.settings.roles || {})[S.settings.user] || '経理') === 'スタッフ';
  const STJ = { 'これ何？': '要確認', '確認待ち': '確定前', '確定': '確定' };
  // 枝（支払い・給与・税金…）の画面が使う入口。枝は app-pay.js のように別ファイルで、ext に画面と計算を登録する
  const A = window.App = { ext: { views: {}, recompute: null, blank: null, count: null, change: null, click: null, tab: null }, esc: null, yen: null };

  const blank = () => { const b = { v: 1, settings: C.defaultSettings(), cardRows: [], platform: [], receipts: [], imports: [], decisions: [], overrides: {}, history: [], trash: [] }; if (A.ext.blank) b.pay = A.ext.blank(); return b; };

  /* ---------- 保存と再計算 ---------- */
  async function save() {
    // 毎朝のお知らせメール（Google版）用に、答えが要る数を一緒に保存する
    if (R) S.open = { whatIs: R.whatIs.length, lack: R.tx.filter(t => (t.flags || []).length).length, at: now() };
    try { await Store.save(S); }
    catch (e) {
      if (e.message !== 'conflict') { toast('保存できませんでした：' + e.message); throw e; }
      // 同時に別の人が保存していた：最新を読み込み直す（今の1操作はやり直しが必要）
      S = e.latest || S; recompute(); render(); toast('ほかの人が先に更新していました。最新に読み込み直したので、もう一度操作してください');
      throw e;
    }
  }
  function recompute() { R = C.compute(S); X = A.ext.recompute ? A.ext.recompute(S) : null; }
  function log(target, field, from, to) { S.history.push({ ts: now(), user: S.settings.user, target, field, from, to }); }
  async function commit(msg) { recompute(); try { await save(); } catch (e) { return; } render(); if (msg) toast(msg); }
  function toast(m) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = m; document.body.appendChild(t); setTimeout(() => t.remove(), 2400); }


  /* ---------- 画面の中のダイアログ（埋め込み先で confirm/prompt が使えないため） ---------- */
  function dialog(msg, withInput) {
    return new Promise(ok => {
      const m = document.createElement('div'); m.className = 'modal';
      m.innerHTML = `<div class="sheet"><p class="q">${esc(msg)}</p>${withInput ? '<input type="text" id="dlg-in">' : ''}<div class="row" style="margin-top:12px"><button class="btn pri" data-ok>OK</button><button class="btn" data-ng>やめる</button></div></div>`;
      document.body.appendChild(m);
      m.addEventListener('click', e => { if (e.target.closest('[data-ok]')) { const v = withInput ? m.querySelector('#dlg-in').value.trim() : true; m.remove(); ok(v || (withInput ? null : true)); } else if (e.target.closest('[data-ng]') || e.target === m) { m.remove(); ok(withInput ? null : false); } });
    });
  }
  const ask = msg => dialog(msg, false), askText = msg => dialog(msg, true), note = msg => toast(msg);
  // 書き出し：一覧（表計算用）か、会計ソフトに取り込む形（形式は core.js の FORMATS。仮・要確認）
  function exportCsv(tx) {
    let fmt = S.settings.exportFormat || 'list';
    const make = () => fmt === 'list' ? C.toCSV(tx) : C.toAccountingCSV(tx, S.settings, fmt);
    const name = () => `${fmt === 'list' ? '取引一覧' : fmt === 'mf' ? '仕訳_MF' : '取引_freee'}_${month}.csv`;
    const notConf = tx.filter(t => t.status !== '確定').length, lack = tx.filter(t => (t.flags || []).length).length;
    const m = document.createElement('div'); m.className = 'modal';
    const draw = () => {
      const csv = make();
      m.innerHTML = `<div class="sheet"><div class="top"><h2>書き出し（${tx.length}件）</h2><button class="btn sm" data-close>閉じる</button></div>
        <div class="chips">${[['list', '一覧（表計算）'], ...Object.entries(C.FORMATS).map(([k, f]) => [k, f.label])].map(([k, l]) => `<button class="chip ${fmt === k ? 'on' : ''}" data-fmt="${k}">${esc(l)}</button>`).join('')}</div>
        ${fmt !== 'list' ? '<p class="muted">※会計ソフトの列の名前・税区分の名前は仮です。先方のソフトで1回試して直します。</p>' : ''}
        ${notConf || lack ? `<p class="muted" style="color:#b45309">未確定 ${notConf} 件 ・ 足りないものがある取引 ${lack} 件が含まれています。</p>` : ''}
        <p class="muted">ダウンロードが始まらないときは、コピーして貼り付けてください。</p><textarea readonly style="min-height:200px">${esc(csv.replace(/^\uFEFF/, ''))}</textarea>
        <div class="row"><button class="btn pri" data-dl>ダウンロード</button><button class="btn" data-copy>コピー</button></div></div>`;
    };
    draw(); document.body.appendChild(m);
    m.addEventListener('click', async e => {
      if (e.target === m || e.target.closest('[data-close]')) return m.remove();
      const f = e.target.closest('[data-fmt]'); if (f) { fmt = f.dataset.fmt; return draw(); }
      const csv = make();
      if (e.target.closest('[data-dl]')) { try { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = name(); document.body.appendChild(a); a.click(); a.remove(); log('書き出し', fmt, '', `${tx.length}件`); save().catch(() => { }); } catch (x) { toast('ダウンロードできません。コピーしてください'); } }
      if (e.target.closest('[data-copy]')) { try { await navigator.clipboard.writeText(csv.replace(/^\uFEFF/, '')); toast('コピーしました'); } catch (x) { m.querySelector('textarea').select(); toast('選択しました。コピーしてください'); } }
    });
  }

  /* ---------- 見出し ---------- */
  function renderHeader() {
    const months = [...new Set(R.tx.map(t => (t.date || '').slice(0, 7)).filter(Boolean))].sort();
    $('#month').innerHTML = `<option value="all">全期間</option>` + months.map(m => `<option value="${m}" ${m === month ? 'selected' : ''}>${m.replace('-', '年')}月</option>`).join('');
    $('#who').innerHTML = S.settings.users.map(u => `<option ${u === S.settings.user ? 'selected' : ''}>${esc(u)}</option>`).join('');
    const n = R.whatIs.length, np = A.ext.count && payOn() ? A.ext.count() : 0;
    document.querySelector('header h1').textContent = S.settings.appName || '経理まとめ'; document.title = S.settings.appName || '経理まとめ';
    // 期間は「まとめ」「一覧」だけ、操作している人は「その他」「設定」だけに出す（関係ない画面に部品を出さない）
    $('#month').style.display = ['home', 'list'].includes(view) && !staff() ? '' : 'none'; $('#who').style.display = ['more', 'settings'].includes(view) ? '' : 'none';
    const tabs = staff() ? [['home', '⌂', 'ホーム'], ['shoot', '◉', '撮る'], ['whatis', '?', '確認'], ['more', '⋯', 'その他']]
      : [['home', '⌂', 'まとめ'], ['shoot', '◉', '撮る'], ['whatis', '?', '確認'], ['list', '≡', '一覧'], ...(A.ext.tab && payOn() ? [A.ext.tab] : []), ['more', '⋯', 'その他']];
    $('#nav').innerHTML = tabs.map(([k, i, l]) => `<button data-v="${k}" class="${view === k || (k === 'more' && ['import', 'settings', 'trash', 'stores', 'historyall', 'recon', 'chat'].includes(view)) ? 'on' : ''}"><b>${i}</b>${l}${k === 'whatis' && n + (staff() ? 0 : np) ? `<span class="badge">${n + (staff() ? 0 : np)}</span>` : ''}</button>`).join('');
  }
  const inMonth = t => month === 'all' || (t.date || '').startsWith(month);

  /* ---------- はじめにやること（初めて開いたとき。3つ終われば消える） ---------- */
  // 設定しないまま使うと質問が増えて「使えない」となるので、最初に必要な準備だけを順に出す（freee・マネーフォワードの初期設定の案内と同じ考え方）
  function setupCard(empty) {
    const P0 = S.pay || {}, ps = P0.settings || {};
    const named = (ps.entities || []).some(e => (e.words || []).some(w => w && w !== e.name));
    const steps = !payOn() ? [
      { done: S.cardRows.length > 0, t: '① カードの明細（CSV）を入れる', d: '毎月の締めのあと、カード会社のサイトから落としたCSVをそのまま入れます。金額はここで決まります。', go: 'import', b: '取り込む' },
      { done: (S.platform || []).length > 0, t: '② ネットの注文履歴を入れる', d: 'Amazon・楽天・Yahoo などの注文履歴（スプレッドシートを CSV で保存したもの）。カードの1行が、どの注文のどの商品かを結びます。', go: 'import', b: '取り込む' },
      ...((S.platform || []).length && R && (R.unset || []).length ? [{ done: false, t: '②-2 履歴のカードを決める', d: `どのカードで払ったか決まっていない注文が ${R.unset.length}件あります。カードの下4桁ごとに「会社のカード／個人のカード」を一度だけ選びます。`, go: 'recon', b: '選ぶ' }] : []),
      { done: S.receipts.length > 0, t: '③ その場で払ったものは、レシートを撮る', d: '現金やお店でのカード払いは、その場でレシートの写真と「何に使ったか」の一言を入れます。', go: 'shoot', b: '撮る' }
    ] : [
      { done: named, t: '自社の名前を入れる', d: '自社の名前の書き方（例：(同)○○、○○山荘）。請求書の宛先や、自社口座どうしの移動を見分けます。', go: 'pay', tab: 'pset', b: '設定を開く' },
      { done: S.cardRows.length > 0 && (P0.bankRows || []).length > 0, t: '明細を取り込む（カード・銀行）', d: `カード ${S.cardRows.length ? '✓' : '未'}・銀行 ${(P0.bankRows || []).length ? '✓' : '未'}。各社のサイトから落としたCSVを、そのまま入れます。`, go: S.cardRows.length ? 'pay' : 'import', tab: 'bank', b: '取り込む' },
      { done: (ps.vendors || []).length > 0 && (P0.employees || []).length > 0, t: '一覧を入れる（取引先・従業員）', d: `取引先 ${(ps.vendors || []).length ? '✓' : '未'}・従業員 ${(P0.employees || []).length ? '✓' : '未'}。会計ソフトや給与ソフトから書き出したCSVで大丈夫です。`, go: 'pay', tab: (ps.vendors || []).length ? 'payroll' : 'pset', b: '入れる' }];
    const left = steps.filter(s => !s.done).length;
    if (!left || (S.settings.hideSetup && !empty)) return '';
    return `<div class="card"><h2>はじめにやること（あと ${left}つ）</h2><p class="muted">ここまで済むと、あとはレシートを撮るだけで、迷ったものだけ「確認」に出ます。</p>
      ${steps.map((s, i) => `<div class="ev" style="display:flex;gap:12px;align-items:flex-start"><b style="flex:none;width:28px;height:28px;border-radius:50%;display:grid;place-items:center;${s.done ? 'background:var(--ok-ink);color:#fff' : 'border:2px solid var(--line)'}">${s.done ? '✓' : i + 1}</b><span style="flex:1;min-width:0"><b>${s.t}</b><br><span class="muted">${s.d}</span>${s.done ? '' : `<br><button class="btn sm" data-go="${s.go}" ${s.go === 'pay' ? `data-ptab="${s.tab}"` : ''}>${s.b}</button>`}</span></div>`).join('')}
      <div class="row">${empty ? '<button class="btn" data-demo>まずデモデータで試す</button>' : '<button class="btn sm" data-hidesetup>あとでやる（この案内を閉じる）</button>'}</div></div>`;
  }

  /* ---------- まとめ ---------- */
  function vHome() {
    if (staff()) { const n = R.whatIs.length; return `<h2>${esc(S.settings.user)}さん</h2>
      <div class="opts"><button class="btn pri" style="min-height:96px;font-size:20px" data-go="shoot">◉ レシートを撮る</button>
      <button class="btn ${n ? 'pri' : ''}" style="min-height:96px;font-size:20px" data-go="whatis">? 確認に答える（${n}件）</button></div>
      <p class="muted" style="margin-top:12px">${n ? '分からないものは「あとで」で飛ばして大丈夫です。' : '答えるものはありません。レシートを撮ったら終わりです。'}</p>`; }
    const tx = R.tx.filter(inMonth), wi = R.whatIs.length;
    const auto = tx.filter(t => /^自動/.test(t.link)).length, human = tx.filter(t => t.link === '人').length;
    const conf = tx.filter(t => t.status === '確定').length, wait = tx.filter(t => t.status === '確認待ち').length;
    const biz = {}; tx.forEach(t => { const b = t.business || '未設定'; biz[b] = (biz[b] || 0) + (t.amount || 0); });
    const total = tx.reduce((a, t) => a + (t.amount || 0), 0);
    if (!S.cardRows.length && !S.receipts.length && !(S.pay && (S.pay.invoices.length || S.pay.bankRows.length || S.pay.employees.length))) return setupCard(true);
    // 明細の取り込み漏れの見張り：カードごとの最新の明細の日付が古すぎたら知らせる
    const today = new Date().toISOString().slice(0, 10);
    const cov = S.settings.cards.map(c => { const d = S.cardRows.filter(r => r.card === c.name).map(r => r.date).sort().pop(); return { name: c.name, last: d, old: !d || C.days(today, d) > (S.settings.staleDays || 40) }; });
    const lack = {}; tx.forEach(t => (t.flags || []).forEach(f => lack[f] = (lack[f] || 0) + 1));
    return `${setupCard(false)}${cov.some(c => c.old) ? `<div class="card" style="border-left:4px solid #d97706"><b>明細が古いカードがあります</b>${cov.filter(c => c.old).map(c => `<div class="muted">${esc(c.name)}：最新の明細 ${esc(c.last || 'なし')}（${S.settings.staleDays || 40}日より前）</div>`).join('')}<button class="btn sm" data-go="import">明細を取り込む</button></div>` : ''}
    <div class="tiles">
      ${(() => { const all = wi + (A.ext.count && payOn() ? A.ext.count() : 0); return `<div class="tile ${all ? 'warn' : 'ok'}" data-go="whatis"><div class="n">${all}</div><div class="l">確認すること（人が答える）</div></div>`; })()}
      <div class="tile" data-go="list" data-f="wait"><div class="n">${wait}</div><div class="l">確定前（自動で結んだもの）</div></div>
      <div class="tile ok" data-go="list" data-f="conf"><div class="n">${conf}</div><div class="l">確定</div></div>
      <div class="tile"><div class="n">${tx.length}</div><div class="l">取引 合計 ${yen(total)}</div></div></div>
    <div class="card"><b>自動でひも付いた割合</b><div class="bar"><i style="width:${tx.length ? Math.round(auto / tx.length * 100) : 0}%"></i></div><div class="muted">自動 ${auto} 件 ・ 人が結んだ ${human} 件 ・ 証拠なし／未決 ${tx.length - auto - human} 件</div></div>
    ${(lack['内容なし'] || 0) >= 10 ? `<div class="card"><b>内容が空の明細が ${lack['内容なし']} 件あります</b><p class="muted">溜まった分は、お店ごとにまとめて答えると早く終わります。</p><button class="btn sm pri" data-go="stores">お店ごとにまとめて答える</button></div>` : ''}
    ${Object.keys(lack).length ? `<div class="card"><b>そろっていないもの（内容・金額・証拠）</b><div class="chips">${Object.entries(lack).map(([k, v]) => `<button class="chip" data-go="list" data-f="lack:${esc(k)}">${esc(k)} ${v}</button>`).join('')}</div></div>` : ''}
    <div class="card"><b>事業ごとの金額</b><table>${Object.entries(biz).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="n">${yen(v)}</td></tr>`).join('')}</table></div>
    <div class="row"><button class="btn pri" data-go="whatis">確認することに答える</button><button class="btn" data-go="recon">照合の内訳（どこが合っているか）</button><button class="btn" data-export>書き出し（会計ソフト・CSV）</button></div>`;
  }

  /* ---------- 撮る ---------- */
  function vShoot() {
    const mine = S.receipts.slice().sort((a, b) => String(b.uploaded_at).localeCompare(String(a.uploaded_at))).slice(0, 12);
    return `<h2>レシートを撮る</h2>
    <label class="f"><span>何に使った？（一言。あとからでも入れられます）</span><input type="text" id="memo" placeholder="例：山荘の灯油、ガイドの下見の昼食"></label>
    <details class="card"><summary>何を撮る？ 何を書く？</summary>
      <table><tr><th>場面</th><th>撮るもの</th><th>一言の例</th></tr>
      <tr><td>お店（紙）</td><td>レシート全体（合計・日付・店名・登録番号が写るように）</td><td>山荘の除雪用スコップ</td></tr>
      <tr><td>飲食</td><td>レシート</td><td><b>誰と・何人・何のため</b>：○○社 山田さんと2人、ツアーの打合せ</td></tr>
      <tr><td>ネットで買った</td><td>サイトの「領収書」PDF か、注文確認メール。無ければ<b>日付・金額・店名・品名が全部写る画面</b></td><td>物販の仕入（手ぬぐい50枚）</td></tr>
      <tr><td>毎月同じ（サブスク等）</td><td>請求書・請求メール</td><td>1回目だけ。2回目からは「お店ごとにまとめて答える」で自動</td></tr>
      <tr><td>私用で使った</td><td>撮らなくてよい</td><td>「私用」と一言だけ</td></tr></table>
      <p class="muted">レシートに「お食事代として」と書いてあっても、飲食は<b>誰と・何人</b>が別に要ります。</p></details>
    <label class="btn pri big">📷 撮る・選ぶ（何枚でも）<input id="cam" type="file" accept="image/*" capture="environment" multiple hidden></label>
    <p class="muted">撮ったら終わりです。仕分けはしなくて大丈夫です。紙のレシートは、撮ったあとも捨てずに箱に保管してください。ネットの買い物は、領収書の画面（スクリーンショット）を同じように入れてください。</p>
    <details class="card"><summary>レシートの文字を貼り付ける（試用・電子レシート用）</summary><textarea id="ocr" placeholder="レシートの文字をそのまま貼り付け"></textarea><button class="btn" data-addtext>追加</button></details>
    <h3>最近のアップロード</h3><div class="card list">${mine.map(r => { const e = (R.receipts.find(x => x.id === r.id) || {}).ext || {}; const st = stOf('T:' + r.id, r.id); return `<div class="it" data-rec="${esc(r.id)}"><div class="d">${esc((e.date || '').slice(5) || '—')}</div><div class="m"><div class="p">${esc(e.store || (r.photo ? '写真（読み取り待ち）' : '—'))}</div><div class="s">${esc(r.uploaded_by || '')} ${esc((r.uploaded_at || '').slice(0, 16).replace('T', ' '))}</div></div><div class="a">${yen(e.total)}</div>${st}</div>`; }).join('') || '<p class="muted">まだありません</p>'}</div>`;
  }
  function stOf(txId, recId) {
    if (R.dup.has(recId)) return '<span class="st sc">重複・除外</span>';
    const t = R.tx.find(x => x.id === txId) || R.tx.find(x => x.evidence.includes(recId));
    if (!t) return '';
    return `<span class="st ${t.status === 'これ何？' ? 'sq' : t.status === '確定' ? 'sc' : 'sw'}">${STJ[t.status] || t.status}</span>`;
  }

  /* ---------- これ何？ ---------- */
  const rowBy = id => S.cardRows.find(r => r.id === id);
  const recBy = id => R.receipts.find(r => r.id === id);
  const platBy = id => S.platform.find(p => p.id === id);
  function evHtml(id) {
    const r = recBy(id), p = platBy(id), c = rowBy(id);
    if (r) return `<div class="muted">レシート ${esc(r.id)}（${esc(r.uploaded_by || '')}）</div>${r.photo ? `<img class="photo" data-photo="${esc(r.photo)}" alt="レシート写真">` : ''}${r.text ? `<div class="ev">${esc(r.text)}</div>` : ''}<div class="muted">読み取り：${esc(r.ext.date || '日付?')} ・ ${esc(r.ext.store || '店名?')} ・ ${yen(r.ext.total)}${r.ext.cash ? ' ・ 現金の印あり' : ''}${r.ext.card ? ' ・ カードの印あり' : ''}</div>`;
    if (p) return `<div class="ev"><b>${esc(p.platform)}</b> ${esc(p.date)} ${yen(p.total)}  ${esc(p.ref)}\n${esc(p.items.join('\n'))}${p.pay ? '\n支払い：' + esc(p.pay) : ''}</div>`;
    if (c) return `<div class="ev"><b>${esc(c.card)}</b> ${esc(c.date)} ${yen(c.amount)}\n${esc(c.payee)}</div>`;
    return '';
  }
  function nearRows(amount, date) {
    const linked = new Set([...R.links.values()].map(v => v.row));
    return S.cardRows.filter(r => r.amount === amount && !linked.has(r.id) && (!date || Math.abs(C.days(r.date, date)) <= 40));
  }
  // 金額が少し違う候補（ガソリンの確定額・外貨など）。人が選んだときだけ結ぶ
  const nearish = (amount, date) => C.nearCandidates(S.cardRows, amount, date, new Set([...R.links.values()].map(v => v.row))).slice(0, 3);
  // 確認：レシート・カードの質問と、払う（請求書・銀行明細・給与・税金）の質問を1か所に
  function vWhatIs() {
    const G = [['card', 'レシート・カード', R.whatIs.length], ...(A.ext.groups && !staff() && payOn() ? A.ext.groups() : [])];
    const total = G.reduce((a, g) => a + g[2], 0);
    if (!total) return `<h2>確認すること</h2><div class="done card"><b>✓</b>確認することはありません<p class="muted">レシートを撮るか、明細・請求書を入れると、迷ったものだけここに出ます。</p></div>`;
    if (!qg || !G.find(g => g[0] === qg && g[2])) qg = (G.find(g => g[2]) || G[0])[0];
    const chips = `<h2>確認すること</h2><div class="chips">${G.filter(g => g[2]).map(([k, l, c]) => `<button class="chip ${qg === k ? 'on' : ''}" data-qg="${k}">${l} ${c}</button>`).join('')}</div>`;
    return chips + (qg === 'card' ? vWhatIsCard() : A.ext.todo(qg));
  }
  function vWhatIsCard() {
    const W = R.whatIs;
    if (!W.length) return `<div class="done card"><b>✓</b>答える項目はありません</div>`;
    if (qIndex >= W.length) qIndex = 0;
    const w = W[qIndex];
    let body = '', opts = [];
    const O = (label, act, extra = '') => opts.push(`<button class="btn" data-act="${act}" ${extra}>${label}</button>`);
    if (w.kind === 'ambiguous') {
      body = evHtml(w.row) + '<div class="muted">候補：</div>' + w.options.map(o => `<div class="card">${evHtml(o)}<button class="btn pri sm" data-act="link" data-ev="${esc(o)}">これです</button></div>`).join('');
      O('どれでもない（証拠なしにする）', 'noev-once');
    } else if (w.kind === 'noevidence' || w.kind === 'refund') {
      body = evHtml(w.row);
      // 金額が少し違うレシート（ガソリンの確定額など）が、カード明細と結ばれずに残っていたら候補に出す
      const cr = rowBy(w.row);
      R.receipts.filter(x => !R.links.has(x.id) && !R.dup.has(x.id) && x.ext.total != null && C.nearCandidates([cr], x.ext.total, x.ext.date, new Set()).length)
        .forEach(x => O(`このレシートでは？：${esc(x.ext.date || '')} ${esc(x.ext.store || '')} ${yen(x.ext.total)}（差 ${yen(cr.amount - x.ext.total)}）`, 'link', `data-ev="${esc(x.id)}"`));
      O('📷 レシートを撮る', 'goshoot');
      O('明細だけでOK（今回だけ）', 'noev-once');
      O('このお店は今後も明細だけでOK', 'noev-rule');
      if (w.kind === 'noevidence') { O('チャージ（Suica・PayPay などへの入金。経費ではない）', 'transfer'); O('このお店は今後もチャージとして扱う', 'transfer-rule'); }
    } else if (w.kind === 'dup') {
      body = '<div class="muted">あとから登録された方：</div>' + evHtml(w.receipt) + '<div class="muted">先に登録された方：</div>' + evHtml(w.of);
      O('同じレシート → 後の方を除外', 'dup');
      O('別の買い物', 'notdup');
    } else if (w.kind === 'platformmissing') {
      body = evHtml(w.platform);
      const p = platBy(w.platform);
      nearRows(p.total, p.date).forEach(r => O(`カード明細と結ぶ：${esc(r.card)} ${esc(r.date)} ${esc(r.payee)} ${yen(r.amount)}`, 'linkrow', `data-row="${esc(r.id)}"`));
      nearish(p.total, p.date).forEach(r => O(`金額が少し違う明細と結ぶ：${esc(r.card)} ${esc(r.date)} ${esc(r.payee)} ${yen(r.amount)}（差 ${yen(r.amount - p.total)}）`, 'linkrow', `data-row="${esc(r.id)}"`));
      O('カード以外で払った（ギフト残高など）', 'platother');
    } else {
      const r = recBy(w.receipt);
      body = evHtml(w.receipt);
      if (w.kind === 'foreign') { (w.rows || []).map(rowBy).forEach(c => O(`カード明細と結ぶ：${esc(c.card)} ${esc(c.date)} ${esc(c.payee)} ${yen(c.amount)}`, 'linkrow', `data-row="${esc(c.id)}"`)); O('現金・その他で払った', 'cash'); }
      else if (w.kind === 'unreadable') body += `<div class="card"><b>読めない所を入れてください</b><label class="f"><span>日付</span><input type="date" id="fx-date" value="${esc(r.ext.date || '')}"></label><label class="f"><span>合計金額</span><input type="number" id="fx-total" value="${r.ext.total == null ? '' : r.ext.total}"></label><label class="f"><span>お店</span><input type="text" id="fx-store" value="${esc(r.ext.store || '')}"></label><button class="btn pri" data-act="fix">これで読み直す</button></div>`;
      else {
        nearRows(r.ext.total, r.ext.date).forEach(c => O(`カード明細と結ぶ：${esc(c.card)} ${esc(c.date)} ${esc(c.payee)} ${yen(c.amount)}`, 'linkrow', `data-row="${esc(c.id)}"`));
        nearish(r.ext.total, r.ext.date).forEach(c => O(`金額が少し違う明細と結ぶ：${esc(c.card)} ${esc(c.date)} ${esc(c.payee)} ${yen(c.amount)}（差 ${yen(c.amount - r.ext.total)}）`, 'linkrow', `data-row="${esc(c.id)}"`));
        O('現金で払った', 'cash');
        O('電子マネー・QR決済で払った（Suica・PayPay など）', 'emoney');
        O('カードで払った（明細はまだ）', 'cardwait');
      }
      O('レシートをゴミ箱へ（撮り間違いなど）', 'trashrec');
    }
    return `<div class="row" style="margin-bottom:8px"><span class="muted" style="flex:1">${qIndex + 1} / ${W.length}</span><button class="btn sm" data-act="prev">← 前</button><button class="btn sm" data-act="next">あとで →</button></div>
      <div class="card"><div class="q">${esc(w.q)}</div>${body}<div class="opts">${opts.join('')}</div></div>`;
  }
  async function answer(act, el) {
    const w = R.whatIs[qIndex], d = x => { S.decisions.push({ ...x, ts: now(), user: S.settings.user }); log(w.row || w.receipt || w.platform, '答え', w.q, JSON.stringify(x)); };
    if (act === 'next') { qIndex = (qIndex + 1) % R.whatIs.length; return render(); }
    if (act === 'prev') { qIndex = (qIndex - 1 + R.whatIs.length) % R.whatIs.length; return render(); }
    if (act === 'goshoot') { view = 'shoot'; return render(); }
    if (act === 'link') d({ type: 'link', row: w.row, evidence: el.dataset.ev });
    if (act === 'linkrow') d({ type: 'link', row: el.dataset.row, evidence: w.receipt || w.platform });
    if (act === 'noev-once') d({ type: 'noevidence', row: w.row });
    if (act === 'noev-rule') { const p = rowBy(w.row).payee; S.settings.rules.push({ word: p, business: '', category: '', noEvidence: true }); log('設定', 'ルール追加', '', p + '：明細だけでOK'); d({ type: 'noevidence', row: w.row }); }
    if (act === 'dup') d({ type: 'dup', receipt: w.receipt, of: w.of });
    if (act === 'notdup') d({ type: 'notdup', receipt: w.receipt });
    if (act === 'cash') d({ type: 'cash', receipt: w.receipt });
    if (act === 'emoney') d({ type: 'method', receipt: w.receipt, method: '電子マネー・QR' });
    if (act === 'transfer') d({ type: 'transfer', row: w.row });
    if (act === 'transfer-rule') { const p = rowBy(w.row).payee; S.settings.rules.push({ word: p, business: '', category: '', noEvidence: false, transfer: true }); log('設定', 'ルール追加', '', p + '：チャージ'); d({ type: 'transfer', row: w.row }); }
    if (act === 'cardwait') d({ type: 'method', receipt: w.receipt, method: '翌月明細待ち' });
    if (act === 'platother') d({ type: 'platpay', platform: w.platform, pay: 'カード以外（ギフト残高など）' });
    if (act === 'fix') {
      const r = S.receipts.find(x => x.id === w.receipt);
      const m = { date: $('#fx-date').value || null, total: $('#fx-total').value === '' ? null : +$('#fx-total').value, store: $('#fx-store').value || null };
      log(r.id, '読み取りの手直し', JSON.stringify(r.manual || {}), JSON.stringify(m)); r.manual = m;
    }
    if (act === 'trashrec') return trash('receipt', w.receipt);
    await commit('記録しました');
  }

  /* ---------- 一覧 ---------- */
  function vList() {
    const F = { all: () => true, q: t => t.status === 'これ何？', wait: t => t.status === '確認待ち', conf: t => t.status === '確定', nobiz: t => !t.business, lack: t => (t.flags || []).length };
    if (filt.startsWith('lack:')) F[filt] = t => (t.flags || []).includes(filt.slice(5));
    const s = C.normName(search);
    const tx = R.tx.filter(inMonth).filter(F[filt]).filter(t => !s || C.normName(`${t.payee} ${t.payeeRaw || ''} ${t.content} ${t.amount}`).includes(s));
    const chip = (k, l) => `<button class="chip ${filt === k ? 'on' : ''}" data-filt="${k}">${l}</button>`;
    return `<h2>取引一覧</h2><div class="chips">${chip('all', 'すべて')}${chip('q', '要確認')}${chip('wait', '確定前')}${chip('conf', '確定')}${chip('nobiz', '事業が未設定')}${chip('lack', '足りないものあり')}${filt.startsWith('lack:') ? chip(filt, filt.slice(5)) : ''}</div>
      <input type="text" id="search" placeholder="お店・内容・金額で探す" value="${esc(search)}">
      <div class="row" style="margin:8px 0"><span class="muted" style="flex:1">${tx.length} 件 ・ ${yen(tx.reduce((a, t) => a + (t.amount || 0), 0))}</span>${filt === 'wait' && tx.length ? `<button class="btn sm" data-confirmall>表示中をまとめて確定</button>` : ''}</div>
      <div class="card list">${tx.map(t => `<div class="it" data-tx="${esc(t.id)}"><div class="d">${esc((t.date || '').slice(5))}</div><div class="m"><div class="p">${esc(t.payee || t.payeeRaw || '—')}</div><div class="s">${esc(t.method)}${t.business ? ' ・ ' + esc(t.business) : ''}${t.category ? ' ・ ' + esc(t.category) : ''}${t.content ? ' ・ ' + esc(t.content) : ''}</div></div><div><div class="a">${yen(t.amount)}</div><span class="st ${t.status === 'これ何？' ? 'sq' : t.status === '確定' ? 'sc' : 'sw'}">${t.status}</span>${(t.flags || []).map(f => `<span class="flag">${esc(f)}</span>`).join('')}</div></div>`).join('') || '<p class="muted">ありません</p>'}</div>`;
  }
  function openTx(id) {
    const t = R.tx.find(x => x.id === id); if (!t) return;
    const S2 = S.settings, sel = (k, list) => `<select data-field="${k}"><option value="">（未設定）</option>${list.map(v => `<option ${v === t[k] ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`;
    const hist = S.history.filter(h => h.target === t.id || t.evidence.includes(h.target) || (t.src && h.target === t.src.id)).slice().reverse();
    const m = document.createElement('div'); m.className = 'modal';
    m.innerHTML = `<div class="sheet"><div class="top"><h2>${esc(t.payee || t.payeeRaw)}</h2><button class="btn sm" data-close>閉じる</button></div>
      <div class="muted">${esc(t.date)} ・ ${yen(t.amount)} ・ ${esc(t.method)} ・ ひも付け：${esc(t.link || 'なし')} ${t.suggestedBy ? ' ・ 候補の出どころ：' + esc(t.suggestedBy) : ''}</div>
      ${(t.flags || []).length ? `<div>${t.flags.map(f => `<span class="flag">${esc(f)}</span>`).join('')}</div>` : ''}
      <h3>証拠</h3>${t.src && t.src.card ? evHtml(t.src.id) : ''}${t.evidence.map(evHtml).join('') || '<p class="muted">なし</p>'}
      <h3>判断（いつでも変えられます。変えた記録は残ります）</h3>
      <label class="f"><span>内容</span><input type="text" data-field="content" value="${esc(t.content)}"></label>
      <label class="f"><span>事業</span>${sel('business', S2.businesses)}</label>
      <label class="f"><span>区分</span>${sel('category', S2.categories)}</label>
      <label class="f"><span>按分（%）${t.alloc && t.alloc.label ? '　設定より：' + esc(t.alloc.label) : ''}</span><input type="number" data-field="allocShare" value="${t.allocShare != null ? t.allocShare : (t.alloc ? t.alloc.share : '')}" placeholder="例：60"></label>
      <div class="f"><span>税率ごとの金額 ${t.taxLines.some(x => x.guessed) ? '（レシートから読めず仮）' : '（レシートから）'}</span><div id="taxl">${t.taxLines.map(x => taxRow(x)).join('')}</div><button class="btn sm" data-addtax>＋ 行を足す</button> <span class="muted" id="taxsum"></span></div>
      <label class="f"><span>メモ</span><input type="text" data-field="memo" value="${esc(t.memo || '')}"></label>
      <label class="f"><input type="checkbox" data-field="ruleSave"> この店は次から同じ事業・区分にする（ルールに追加）</label>
      <div class="row"><button class="btn pri" data-save>${t.status === '確定' ? '保存' : '保存して確定'}</button>${t.status === '確定' ? '<button class="btn" data-unconfirm>確定を外す</button>' : ''}${t.src && t.src.ext !== undefined || (t.src && t.src.text != null) ? '<button class="btn danger" data-trash>ゴミ箱へ</button>' : ''}</div>
      <h3>変更の記録</h3><div class="hist">${hist.map(h => `<div>${esc(h.ts.slice(0, 16).replace('T', ' '))} ${esc(h.user)}：${esc(h.field)} ${esc(h.from || '')} → ${esc(h.to || '')}</div>`).join('') || 'まだありません'}</div></div>`;
    document.body.appendChild(m); loadPhotos(m);
    m.addEventListener('click', async e => {
      if (e.target === m || e.target.closest('[data-close]')) return m.remove();
      if (e.target.closest('[data-addtax]')) { m.querySelector('#taxl').insertAdjacentHTML('beforeend', taxRow({ rate: S.settings.defaultRate, amount: 0 })); return; }
      if (e.target.closest('[data-deltax]')) { e.target.closest('.taxrow').remove(); return; }
      if (e.target.closest('[data-trash]')) { m.remove(); return trash('receipt', t.src.id); }
      if (e.target.closest('[data-unconfirm]')) { setOv(t, 'confirmed', false); m.remove(); return commit('確定を外しました'); }
      if (e.target.closest('[data-save]')) {
        const v = k => m.querySelector(`[data-field="${k}"]`);
        ['content', 'business', 'category', 'memo'].forEach(k => { if ((v(k).value || '') !== (t[k] || '')) setOv(t, k, v(k).value); });
        const share = v('allocShare').value === '' ? null : +v('allocShare').value;
        const tl = [...m.querySelectorAll('.taxrow')].map(r => ({ rate: r.querySelector('select').value, amount: +r.querySelector('input').value || 0 }));
        if (tl.length && tl.reduce((a, x) => a + x.amount, 0) !== t.amount) return note(`税率ごとの金額の合計を ${yen(t.amount)} にしてください`);
        if (JSON.stringify(tl) !== JSON.stringify(t.taxLines.map(x => ({ rate: x.rate, amount: x.amount })))) setOv(t, 'taxLines', tl);
        if (share !== (t.allocShare != null ? t.allocShare : (t.alloc ? t.alloc.share : null))) setOv(t, 'allocShare', share);
        if (v('ruleSave').checked) { const w = t.src && t.src.payee ? t.src.payee : t.payee; S.settings.rules.push({ word: w, business: v('business').value, category: v('category').value, noEvidence: false }); log('設定', 'ルール追加', '', `${w} → ${v('business').value} / ${v('category').value}`); }
        if (t.status !== '確定' && t.status !== 'これ何？') setOv(t, 'confirmed', true);
        m.remove(); return commit('保存しました');
      }
    });
  }
  const RATES = ['10%', '8%', '非課税'];
  const taxRow = x => `<div class="row taxrow"><select style="flex:1">${RATES.map(r => `<option ${r === x.rate ? 'selected' : ''}>${r}</option>`).join('')}</select><input type="number" style="flex:2" value="${x.amount}"><button class="btn sm" data-deltax>×</button></div>`;
  function setOv(t, k, val) { S.overrides[t.id] = S.overrides[t.id] || {}; log(t.id, k, S.overrides[t.id][k] != null ? S.overrides[t.id][k] : t[k], val); S.overrides[t.id][k] = val; }

  /* ---------- お店ごとにまとめて答える（溜まった分を片付ける） ----------
   * 1行ずつ聞かず、お店ごとに1回だけ答える。答えはルールになり、過去の分にも、これからの分にも当たる（MF の自動仕訳ルール・Ramp のお店ごとのメモと同じ） */
  function vStores() {
    const g = new Map();
    R.tx.filter(t => t.src && t.src.card && !t.transfer).forEach(t => { const k = C.normName(t.payeeRaw); const x = g.get(k) || { raw: t.payeeRaw, n: 0, sum: 0, lack: 0, ex: t }; x.n++; x.sum += t.amount; if (!t.content) x.lack++; g.set(k, x); });
    const list = [...g.values()].filter(x => x.lack).sort((a, b) => b.lack - a.lack || b.sum - a.sum);
    const s = S.settings, opt = (l, v) => `<option value="">${v}</option>` + l.map(b => `<option>${esc(b)}</option>`).join('');
    return `<h2>お店ごとにまとめて答える</h2><p class="muted">溜まった明細は、1行ずつではなく、お店ごとに1回だけ答えます。答えは「ルール」になり、過去の分にもこれからの分にも当たります。お店によって中身が毎回違うもの（Amazon・飲食店など）は空けておけば、1件ずつ聞きます。</p>
      <p class="muted">答えが要るお店：${list.length} 軒（明細 ${list.reduce((a, x) => a + x.lack, 0)} 行）</p>
      ${list.map((x, i) => `<div class="card" data-store="${i}"><b>${esc(x.raw)}</b> <span class="muted">内容が空 ${x.lack}件 / 全${x.n}件 ・ ${yen(x.sum)}</span>${x.lack < x.n ? '<div class="muted" style="color:#b45309">中身が毎回違うお店かもしれません（ほかの明細には別の内容が入っています）。その場合は空けておいてください。</div>' : ''}
        <div class="row"><input type="text" class="st-memo" placeholder="内容（例：灯油、会計ソフト代）" style="flex:2"><select class="st-biz" style="flex:1">${opt(s.businesses, '事業')}</select><select class="st-cat" style="flex:1">${opt(s.categories, '区分')}</select></div>
        <div class="row"><label class="muted"><input type="checkbox" class="st-noev"> レシートは無くてよい（サブスク・ETC など）</label><button class="btn sm pri" data-storesave="${i}" data-word="${esc(x.raw)}">このお店は全部これ</button></div></div>`).join('') || '<div class="done card"><b>✓</b>答えが要るお店はありません</div>'}`;
  }

  /* ---------- その他：取り込み・設定・ゴミ箱 ---------- */
  function vMore() {
    if (staff()) return `<h2>その他</h2><div class="opts"><button class="btn" data-go="chat">秘書チャット（送ったものの記録・試す）${(() => { const n = ((S.chat && S.chat.human) || []).filter(h => !h.done).length; return n ? `：見るもの ${n}件` : ""; })()}</button><button class="btn" data-go="trash">ゴミ箱（${S.trash.length}）</button></div><p class="muted" style="margin-top:16px">いま「${esc(S.settings.user)}」（スタッフ）で使っています。上で人を切り替えられます。</p>`;
    return `<h2>その他</h2><div class="opts"><button class="btn" data-go="chat">秘書チャット（送ったものの記録・試す）${(() => { const n = ((S.chat && S.chat.human) || []).filter(h => !h.done).length; return n ? `：見るもの ${n}件` : ""; })()}</button>${A.ext.tab && payOn() ? '<button class="btn" data-go="pay" data-ptab="pset">払うの設定（自社の名前・取引先・給与の決まり）</button>' : ''}<button class="btn" data-go="import">明細を取り込む（カード・Amazon など）</button><button class="btn" data-go="recon">照合の内訳（どこが合っているか）</button><button class="btn" data-go="stores">お店ごとにまとめて答える（溜まった分）</button><button class="btn" data-go="settings">設定（事業・区分・按分・ルール・カード）</button><button class="btn" data-go="trash">ゴミ箱（${S.trash.length}）</button><button class="btn" data-export>書き出し（会計ソフト・CSV）</button><button class="btn" data-go="historyall">変更の記録（すべて）</button></div>
      <p class="muted" style="margin-top:16px">保存先：${esc(Store.name)}</p>`;
  }
  function vImport() {
    const cards = S.settings.cards.map(c => c.name);
    return `<h2>明細を取り込む</h2>
    <div class="card"><b>カード明細（CSV）</b><p class="muted">カード会社のWebの「明細」画面にある「CSVダウンロード」のファイルです。月に1回、カードごとに入れます。同じ月を2回入れても二重にはなりません。</p>
      <label class="f"><span>どのカード？</span><select id="cardname">${cards.map(c => `<option>${esc(c)}</option>`).join('')}<option value="__new">＋ 新しいカード</option></select></label>
      <input type="file" id="cardfile" accept=".csv,text/csv" multiple></div>
    <div class="card"><b>プラットフォームの明細</b><p class="muted">Amazon の注文履歴、広告の請求一覧など。カード明細1行の「中身」になります。</p>
      <label class="f"><span>どこの明細？</span><select id="platname"><option>Amazon</option><option>Meta広告</option><option>Google広告</option><option>その他</option></select></label>
      <input type="file" id="platfile" accept=".csv,text/csv" multiple></div>
    <div class="card"><b>デモデータ</b><p class="muted">別の担当（AI）が、こちらの仕組みを見ずに作った3か月分の練習用データです。</p><button class="btn" data-demo>デモデータを読み込む</button></div>
    <h3>月ごとの答え合わせ（明細の合計 ＝ 請求額？）</h3><p class="muted">カード会社の請求額（引き落とし額）を入れると、取り込んだ明細に抜けがないか確かめられます。</p>
    <div class="card"><table><tr><th>明細ファイル</th><th>期間</th><th>明細の合計</th><th>請求額</th><th></th></tr>${C.importTotals(S).map(i => `<tr><td>${esc(i.label)}</td><td>${esc((i.from || '').slice(5))}〜${esc((i.to || '').slice(5))}</td><td class="n">${yen(i.sum)}</td><td><input type="number" data-billed="${esc(i.id)}" value="${i.billed == null ? '' : i.billed}" style="width:110px"></td><td>${i.billed == null ? '' : i.billed === i.sum ? '✓' : `<b style="color:#b91c1c">✗ 差 ${yen(i.billed - i.sum)}</b>`}</td></tr>`).join('') || '<tr><td class="muted">まだありません</td></tr>'}</table></div>
    <h3>取り込んだもの</h3><div class="card list">${S.imports.map(i => `<div class="it"><div class="m"><div class="p">${esc(i.label)}</div><div class="s">${esc(i.ts.slice(0, 16).replace('T', ' '))} ・ ${i.count} 行</div></div><button class="btn sm danger" data-trashimp="${esc(i.id)}">ゴミ箱へ</button></div>`).join('') || '<p class="muted">まだありません</p>'}</div>`;
  }
  async function importFiles(kind, files) {
    for (const f of files) {
      const text = C.decode(await f.arrayBuffer());
      let name;
      if (kind === 'card') {
        name = $('#cardname').value;
        if (name === '__new') { name = await askText('カードの名前（例：楽天カード 法人）'); if (!name) return; S.settings.cards.push({ name, business: '' }); }
        try { addCard(C.readCardCsv(text, name, f.name), `${name}：${f.name}`); } catch (e) { note(e.message); }
      } else {
        name = $('#platname').value;
        addPlat(C.readPlatformCsv(text, name, f.name), `${name}：${f.name}`);
      }
    }
    await commit('取り込みました');
  }
  function addCard(rows, label) {
    const id = uid('imp'), have = new Set(S.cardRows.map(r => r.id));
    const add = rows.filter(r => !have.has(r.id)).map(r => ({ ...r, imp: id }));
    S.cardRows.push(...add); S.imports.push({ id, kind: 'card', label, count: add.length, ts: now() }); log('取り込み', 'カード明細', '', `${label}（新しい行 ${add.length} / ${rows.length}）`);
  }
  function addPlat(list, label) {
    const id = uid('imp'), have = new Set(S.platform.map(r => r.id));
    const add = list.filter(r => !have.has(r.id)).map(r => ({ ...r, imp: id }));
    S.platform.push(...add); S.imports.push({ id, kind: 'plat', label, count: add.length, ts: now() }); log('取り込み', 'プラットフォーム明細', '', `${label}（${add.length}件）`);
  }
  function vSettings() {
    const s = S.settings;
    const lines = (k, l) => `<label class="f"><span>${l}（1行に1つ）</span><textarea data-set="${k}" style="min-height:90px">${esc(s[k].join('\n'))}</textarea></label>`;
    return `<h2>設定</h2><p class="muted">判断の決まりはプログラムに書き込んでいません。ここで決めた内容だけが使われます。</p>
      <div class="card"><label class="f"><span>アプリの名前（画面の上に出ます。短いほど見やすい）</span><input data-str="appName" value="${esc(s.appName || '')}" placeholder="経理まとめ"></label>
      <label class="f"><span>会社のカードの下4桁（ネットの購入履歴から、会社のカードで払った注文だけを使います。複数あるときは「,」で区切る）</span><input type="text" inputmode="numeric" data-str="companyCards" value="${esc(s.companyCards || '')}" placeholder="例：8801, 3307"></label>
      <label class="f" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" data-bool="usePay" ${s.usePay ? 'checked' : ''} style="width:24px;height:24px"> 「払う」（請求書の支払い・給与・税金）も使う</label>
      <label class="f" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" data-bool="hideSetup" ${s.hideSetup ? 'checked' : ''} style="width:24px;height:24px"> 「はじめにやること」の案内を隠す</label></div>
      <div class="card">${lines('businesses', '事業')}${lines('categories', '区分')}${lines('users', '使う人')}
      <b>使う人の役割</b><p class="muted">スタッフは「撮る」と「確認（レシート・カード）」だけが見えます。経理は全部見えます。</p>
      ${s.users.map(u => `<label class="f"><span>${esc(u)}</span><select data-role="${esc(u)}"><option ${((s.roles || {})[u] || '経理') === '経理' ? 'selected' : ''}>経理</option><option ${(s.roles || {})[u] === 'スタッフ' ? 'selected' : ''}>スタッフ</option></select></label>`).join('')}</div>
      <div class="card"><b>カード</b><p class="muted">事業ごとにカードを分けているなら、ここで決めると事業が自動で入ります。</p><table>${s.cards.map((c, i) => `<tr><td>${esc(c.name)}</td><td><select data-cardbiz="${i}"><option value="">（決めない）</option>${s.businesses.map(b => `<option ${b === c.business ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></td></tr>`).join('') || '<tr><td class="muted">明細を取り込むと出ます</td></tr>'}</table></div>
      <div class="card"><b>ルール（このお店・言葉なら → この事業・区分）</b><p class="muted">一覧で「次から同じにする」にチェックすると、ここに増えます。</p><table><tr><th>言葉</th><th>事業</th><th>区分</th><th>税率</th><th>明細だけでOK</th><th></th></tr>${s.rules.map((r, i) => `<tr><td>${esc(r.word)}</td><td>${esc(r.business)}</td><td>${esc(r.category)}${r.memo ? '<br><span class="muted">内容：' + esc(r.memo) + '</span>' : ''}</td><td>${esc(r.rate || '')}</td><td>${r.noEvidence ? '○' : ''}${r.transfer ? 'チャージ' : ''}</td><td><button class="btn sm" data-delrule="${i}">消す</button></td></tr>`).join('')}</table>
        <div class="row" style="margin-top:8px"><input type="text" id="rw" placeholder="言葉（例：コメリ）" style="flex:2"><select id="rb" style="flex:1"><option value="">事業</option>${s.businesses.map(b => `<option>${esc(b)}</option>`).join('')}</select><select id="rc" style="flex:1"><option value="">区分</option>${s.categories.map(b => `<option>${esc(b)}</option>`).join('')}</select><select id="rr" style="flex:1"><option value="">税率</option>${RATES.map(r => `<option>${r}</option>`).join('')}</select><button class="btn sm" data-addrule>追加</button></div></div>
      <div class="card"><b>按分（期間で切り替え）</b><p class="muted">例：雪で閉める時期は自宅兼事務所の割合、営業中は別の割合。</p><table><tr><th>区分</th><th>期間</th><th>割合</th><th>名前</th><th></th></tr>${s.alloc.map((a, i) => `<tr><td>${esc(a.category || 'すべて')}</td><td>${esc(a.from)}〜${esc(a.to)}</td><td>${a.share}%</td><td>${esc(a.label)}</td><td><button class="btn sm" data-delalloc="${i}">消す</button></td></tr>`).join('')}</table>
        <div class="row" style="margin-top:8px"><select id="ac" style="flex:1"><option value="">すべての区分</option>${s.categories.map(b => `<option>${esc(b)}</option>`).join('')}</select><input type="text" id="af" placeholder="開始 11-01" style="flex:1"><input type="text" id="at" placeholder="終了 04-30" style="flex:1"><input type="number" id="as" placeholder="%" style="flex:1"><input type="text" id="al" placeholder="名前（冬季など）" style="flex:2"><button class="btn sm" data-addalloc>追加</button></div></div>
      <div class="card"><b>照合の幅</b><label class="f"><span>レシートとカード明細の日付のずれ（日）</span><input type="number" data-num="tolDays" value="${s.tolDays}"></label><label class="f"><span>Amazon など明細とカード明細の日付のずれ（日）</span><input type="number" data-num="platformTolDays" value="${s.platformTolDays}"></label></div>
      <div class="card"><b>会計ソフトへの書き出し</b><p class="muted">勘定科目の名前・税区分の名前は、先方のソフトの設定に合わせて直します（いまは仮）。</p>
        <label class="f"><span>書き出しの形</span><select data-str="exportFormat"><option value="list" ${s.exportFormat === 'list' ? 'selected' : ''}>一覧（表計算）</option>${Object.entries(C.FORMATS).map(([k, f]) => `<option value="${k}" ${s.exportFormat === k ? 'selected' : ''}>${esc(f.label)}</option>`).join('')}</select></label>
        <label class="f"><span>レシートから税率が読めないときの税率（仮として入れる）</span><select data-str="defaultRate">${RATES.map(r => `<option ${r === s.defaultRate ? 'selected' : ''}>${r}</option>`).join('')}</select></label>
        <label class="f"><span>カードで払ったときの相手の科目</span><input type="text" data-path="payAccount.card" value="${esc(s.payAccount.card)}"></label>
        <label class="f"><span>現金で払ったときの相手の科目</span><input type="text" data-path="payAccount.cash" value="${esc(s.payAccount.cash)}"></label>
        <label class="f"><span>電子マネー・QRで払ったときの相手の科目</span><input type="text" data-path="payAccount.emoney" value="${esc(s.payAccount.emoney || '')}"></label>
        <label class="f"><span>チャージ（お金の移動）の科目</span><input type="text" data-str="transferAccount" value="${esc(s.transferAccount || '')}"></label>
        <label class="f"><span>按分の残り（事業でない分）の科目</span><input type="text" data-str="allocRestAccount" value="${esc(s.allocRestAccount)}"></label>
        <label class="f"><input type="checkbox" data-bool="checkInvoiceNo" ${s.checkInvoiceNo ? 'checked' : ''}> 証拠に登録番号（T＋13桁）がないとき「T番号なし」の印を付ける</label>
        <label class="f"><span>カード明細が何日より古いと知らせるか</span><input type="number" data-num="staleDays" value="${s.staleDays || 40}"></label></div>
      <button class="btn pri" data-savesettings>設定を保存</button>`;
  }
  function vTrash() {
    return `<h2>ゴミ箱</h2><p class="muted">消したものはここに残ります。「ゴミ箱を空にする」で本当に消えます（変更の記録の行は残ります）。</p>
      <div class="card list">${S.trash.map((t, i) => `<div class="it"><div class="m"><div class="p">${esc(t.label)}</div><div class="s">${esc(t.ts.slice(0, 16).replace('T', ' '))} ${esc(t.user)}</div></div><button class="btn sm" data-restore="${i}">戻す</button></div>`).join('') || '<p class="muted">空です</p>'}</div>
      <button class="btn danger" data-emptytrash ${S.trash.length ? '' : 'disabled'}>ゴミ箱を空にする（${S.trash.length}件）</button>`;
  }
  function vHistoryAll() {
    return `<h2>変更の記録</h2><div class="card hist">${S.history.slice().reverse().slice(0, 500).map(h => `<div>${esc(h.ts.slice(0, 16).replace('T', ' '))} ${esc(h.user)}：[${esc(h.target)}] ${esc(h.field)} ${esc(h.from || '')} → ${esc(h.to || '')}</div>`).join('') || 'まだありません'}</div>`;
  }
  async function trash(kind, id) {
    if (kind === 'receipt') {
      const i = S.receipts.findIndex(r => r.id === id); if (i < 0) return;
      const used = R.tx.find(t => t.status === '確定' && t.evidence.includes(id));
      if (used) return note('確定した取引の証拠なので、ゴミ箱へ移せません。先に「確定を外す」をしてください');
      const [r] = S.receipts.splice(i, 1); S.trash.push({ kind, ts: now(), user: S.settings.user, label: `レシート ${r.id}`, data: r }); log(r.id, 'ゴミ箱へ', '', '');
    } else if (kind === 'import') {
      const imp = S.imports.find(x => x.id === id); if (!imp) return;
      const used = R.tx.filter(t => t.status === '確定' && t.src && t.src.imp === id).length;
      if (used) return note(`この明細には確定した取引が ${used} 件あります。先に「確定を外す」をしてください`);
      const rows = S.cardRows.filter(r => r.imp === id), pl = S.platform.filter(r => r.imp === id);
      S.cardRows = S.cardRows.filter(r => r.imp !== id); S.platform = S.platform.filter(r => r.imp !== id); S.imports = S.imports.filter(x => x.id !== id);
      S.trash.push({ kind, ts: now(), user: S.settings.user, label: `取り込み ${imp.label}`, data: { imp, rows, pl } }); log('取り込み', 'ゴミ箱へ', imp.label, '');
    }
    await commit('ゴミ箱へ移しました');
  }
  async function restore(i) {
    const [t] = S.trash.splice(i, 1);
    if (t.kind === 'receipt') S.receipts.push(t.data);
    else if (t.kind === 'invoice') S.pay.invoices.push(t.data);
    else { S.imports.push(t.data.imp); S.cardRows.push(...t.data.rows); S.platform.push(...t.data.pl); }
    log('ゴミ箱', '戻す', t.label, ''); await commit('戻しました');
  }
  async function emptyTrash() {
    if (!(await ask(`ゴミ箱の ${S.trash.length} 件を完全に消します。元に戻せません。よろしいですか？`))) return;
    const photos = S.trash.filter(t => t.kind === 'receipt' && t.data.photo).map(t => t.data.photo);
    log('ゴミ箱', '空にした', `${S.trash.length}件`, ''); S.trash = []; await Store.dropPhotos(photos); await commit('ゴミ箱を空にしました');
  }

  /* ---------- 写真 ---------- */
  async function addPhotos(files) {
    const memo = ($('#memo') || {}).value ? $('#memo').value.trim() : '';
    for (const f of files) {
      const data = await shrink(f), pid = uid('ph');
      await Store.putPhoto(pid, data);
      const r = { id: uid('r_') + '.jpg', photo: pid, text: '', memo, uploaded_at: now(), uploaded_by: S.settings.user };
      S.receipts.push(r);
      // Google ドライブ版では、写真の文字をドライブの文字認識で読む（読めなければ「これ何？」に回る）
      if (Store.ocr) { try { r.text = (await Store.ocr(pid)) || ''; } catch (e) { } }
    }
    log('レシート', '写真を追加', '', `${files.length}枚`);
    await commit(`${files.length}枚 受け取りました`);
  }
  // 写真は長辺1600pxに縮めて保存（容量を食いすぎないように）
  const shrink = f => new Promise(ok => { const img = new Image(); img.onload = () => { const k = Math.min(1, 1600 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); ok(c.toDataURL('image/jpeg', 0.8)); URL.revokeObjectURL(img.src); }; img.src = URL.createObjectURL(f); });
  async function loadPhotos(scope) { for (const im of scope.querySelectorAll('img[data-photo]')) { const d = await Store.getPhoto(im.dataset.photo); if (d) im.src = d; } }

  /* ---------- デモ ---------- */
  async function loadDemo() {
    const D = window.DEMO; if (!D) return note('デモデータが入っていません');
    S = blank(); S.settings = { ...S.settings, ...D.settings };
    D.cards.forEach(c => addCard(C.readCardCsv(c.text, c.name, c.file), `${c.name}：${c.file}`));
    D.platforms.forEach(p => addPlat(C.readPlatformCsv(p.text, p.name, p.file), `${p.name}：${p.file}`));
    D.receipts.forEach(r => S.receipts.push({ id: r.file, text: r.ocr_text, uploaded_at: r.uploaded_at, uploaded_by: r.uploaded_by }));
    log('レシート', 'デモのレシート', '', `${D.receipts.length}枚`);
    if (A.ext.demo) A.ext.demo(S); // 払う（請求書・銀行明細・給与）のデモも入れる
    view = 'home'; await commit('デモデータを読み込みました');
  }

  /* ---------- 枝の画面に渡す道具 ---------- */
  Object.defineProperty(A, 'S', { get: () => S }); Object.defineProperty(A, 'X', { get: () => X }); Object.defineProperty(A, 'R', { get: () => R });
  Object.assign(A, { month: () => month, esc, yen, Store, commit, render: () => render(), recompute: () => recompute(), go: v => { view = v; render(); }, log, uid, now, toast, ask,
    trashItem: (kind, data) => { S.trash.push({ kind, ts: now(), user: S.settings.user, label: `${kind === 'invoice' ? '請求書' : kind} ${data.file || data.id}`, data }); log(data.id, 'ゴミ箱へ', '', ''); },
    download: (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); },
    fileToDataUrl: f => new Promise((ok, ng) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = ng; r.readAsDataURL(f); }) });

  /* ---------- 描画とイベント ---------- */
  function render() {
    if (staff() && !['home', 'shoot', 'whatis', 'more', 'trash', 'chat'].includes(view)) view = 'home'; // スタッフに経理の画面は出さない
    renderHeader();
    const V = Object.assign({ stores: vStores, home: vHome, shoot: vShoot, whatis: vWhatIs, list: vList, more: vMore, import: vImport, settings: vSettings, trash: vTrash, historyall: vHistoryAll }, A.ext.views);
    $('#main').innerHTML = (V[view] || vHome)();
    loadPhotos($('#main'));
  }
  document.addEventListener('click', async e => {
    const t = e.target.closest('button,[data-go],[data-tx],[data-rec],[data-filt],[data-popen],[data-pemp]'); if (!t || t.closest('.modal')) return;
    const ds = t.dataset;
    if (A.ext.click && await A.ext.click(t, ds)) return;
    if (ds.v) { view = ds.v; return render(); }
    if (ds.qg) { qg = ds.qg; return render(); }
    if ('hidesetup' in ds) { S.settings.hideSetup = true; return commit('閉じました（設定からいつでも見られます）'); }
    if (ds.go) { view = ds.go; if (ds.f) filt = ds.f; return render(); }
    if (ds.filt) { filt = ds.filt; return render(); }
    if (ds.tx) return openTx(ds.tx);
    if (ds.rec) { const tx = R.tx.find(x => x.evidence.includes(ds.rec) || x.id === 'T:' + ds.rec); if (tx) return openTx(tx.id); return; }
    if (ds.act) return answer(ds.act, t);
    if ('demo' in ds) return loadDemo();
    if ('export' in ds) return exportCsv(R.tx.filter(inMonth));
    if ('addtext' in ds) { const v = $('#ocr').value.trim(); if (!v) return; S.receipts.push({ id: uid('r_') + '.txt', text: v, memo: ($('#memo').value || '').trim(), uploaded_at: now(), uploaded_by: S.settings.user }); log('レシート', '文字で追加', '', ''); return commit('追加しました'); }
    if ('confirmall' in ds) { const tx = R.tx.filter(inMonth).filter(x => x.status === '確認待ち'); if (!(await ask(`${tx.length}件を確定します`))) return; tx.forEach(x => setOv(x, 'confirmed', true)); return commit('確定しました'); }
    if (ds.trashimp) return trash('import', ds.trashimp);
    if (ds.restore != null) return restore(+ds.restore);
    if (ds.storesave != null) {
      const c = t.closest('[data-store]'), r = { word: ds.word, memo: c.querySelector('.st-memo').value.trim(), business: c.querySelector('.st-biz').value, category: c.querySelector('.st-cat').value, noEvidence: c.querySelector('.st-noev').checked };
      if (!r.memo && !r.business && !r.category && !r.noEvidence) return note('内容・事業・区分のどれかを入れてください');
      const old = C.ruleFor(S.settings, ds.word); ['business', 'category', 'rate', 'memo'].forEach(k => { if (!r[k] && old[k]) r[k] = old[k]; }); if (old.noEvidence) r.noEvidence = true;
      S.settings.rules.push(r); log('設定', 'お店ごとのルール', '', JSON.stringify(r)); return commit(`${ds.word} の分をまとめて決めました`);
    }
    if ('emptytrash' in ds) return emptyTrash();
    if (ds.delrule != null) { const [r] = S.settings.rules.splice(+ds.delrule, 1); log('設定', 'ルール削除', r.word, ''); return commit(); }
    if ('addrule' in ds) { const w = $('#rw').value.trim(); if (!w) return; S.settings.rules.push({ word: w, business: $('#rb').value, category: $('#rc').value, rate: $('#rr').value, noEvidence: false }); log('設定', 'ルール追加', '', w); return commit('ルールを追加しました'); }
    if (ds.delalloc != null) { S.settings.alloc.splice(+ds.delalloc, 1); log('設定', '按分削除', '', ''); return commit(); }
    if ('addalloc' in ds) { const a = { category: $('#ac').value, from: $('#af').value.trim(), to: $('#at').value.trim(), share: +$('#as').value, label: $('#al').value.trim() }; if (!/^\d\d-\d\d$/.test(a.from) || !/^\d\d-\d\d$/.test(a.to)) return note('期間は 11-01 の形で入れてください'); S.settings.alloc.push(a); log('設定', '按分追加', '', JSON.stringify(a)); return commit('追加しました'); }
    if ('savesettings' in ds) {
      document.querySelectorAll('[data-set]').forEach(el => { S.settings[el.dataset.set] = el.value.split('\n').map(x => x.trim()).filter(Boolean); });
      document.querySelectorAll('[data-num]').forEach(el => { S.settings[el.dataset.num] = +el.value; });
      document.querySelectorAll('[data-str]').forEach(el => { S.settings[el.dataset.str] = el.value; });
      document.querySelectorAll('[data-bool]').forEach(el => { S.settings[el.dataset.bool] = el.checked; });
      { const ro = {}; document.querySelectorAll('[data-role]').forEach(el => { ro[el.dataset.role] = el.value; }); if (Object.keys(ro).length) S.settings.roles = ro; }
      document.querySelectorAll('[data-path]').forEach(el => { const [a, b] = el.dataset.path.split('.'); S.settings[a] = { ...S.settings[a], [b]: el.value }; });
      document.querySelectorAll('[data-cardbiz]').forEach(el => { S.settings.cards[+el.dataset.cardbiz].business = el.value; });
      log('設定', '保存', '', ''); return commit('設定を保存しました');
    }
  });
  document.addEventListener('change', async e => {
    if (A.ext.change && await A.ext.change(e)) return;
    if (e.target.id === 'cam') addPhotos([...e.target.files]);
    if (e.target.id === 'cardfile') importFiles('card', [...e.target.files]);
    if (e.target.id === 'platfile') importFiles('plat', [...e.target.files]);
    if (e.target.id === 'month') { month = e.target.value; render(); }
    if (e.target.dataset && e.target.dataset.billed) { S.billed = S.billed || {}; const v = e.target.value === '' ? null : +e.target.value; log('答え合わせ', '請求額', S.billed[e.target.dataset.billed], v); if (v == null) delete S.billed[e.target.dataset.billed]; else S.billed[e.target.dataset.billed] = v; commit(); }
    if (e.target.id === 'who') { S.settings.user = e.target.value; save().catch(() => { }); render(); }
  });
  document.addEventListener('input', e => { if (e.target.id === 'search') { search = e.target.value; const p = e.target.selectionStart; render(); const s = $('#search'); s.focus(); s.setSelectionRange(p, p); } });

  (async () => {
    try { S = (await Store.load()) || blank(); }
    catch (e) { $('#main').innerHTML = `<div class="card"><h2>開けませんでした</h2><p>${esc(e.message || e)}</p></div>`; return; }
    // 古い保存データに、あとから増えた設定の項目を足す
    S.settings = { ...C.defaultSettings(), ...S.settings };
    if (A.ext.blank) { const b = A.ext.blank(); S.pay = Object.assign(b, S.pay || {}); ['settings', 'payrollSettings', 'taxSettings'].forEach(k => { S.pay[k] = Object.assign(b[k], (S.pay || {})[k] || {}); }); }
    // Google ドライブ版では、ログインしている人の名前で記録する
    if (Store.whoami) { try { const me = await Store.whoami(); if (me) { if (!S.settings.users.includes(me)) S.settings.users.push(me); S.settings.user = me; } } catch (e) { } }
    recompute();
    if (A.ext.load) { try { await A.ext.load(); } catch (e) { } }
    render();
  })();
})();
