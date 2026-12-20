/* 画面 */
(function () {
  'use strict';
  const C = window.Core, Store = window.Store;
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const yen = n => n == null ? '—' : (n < 0 ? '-' : '') + '¥' + Math.abs(n).toLocaleString('ja-JP');
  const now = () => new Date().toISOString();
  const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  let S = null, R = null, view = 'home', filt = 'all', search = '', qIndex = 0, month = 'all';

  const blank = () => ({ v: 1, settings: C.defaultSettings(), cardRows: [], platform: [], receipts: [], imports: [], decisions: [], overrides: {}, history: [], trash: [] });

  /* ---------- 保存と再計算 ---------- */
  async function save() {
    try { await Store.save(S); }
    catch (e) {
      if (e.message !== 'conflict') { toast('保存できませんでした：' + e.message); throw e; }
      // 同時に別の人が保存していた：最新を読み込み直す（今の1操作はやり直しが必要）
      S = e.latest || S; recompute(); render(); toast('ほかの人が先に更新していました。最新に読み込み直したので、もう一度操作してください');
      throw e;
    }
  }
  function recompute() { R = C.compute(S); }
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
  function exportCsv(tx) {
    const csv = C.toCSV(tx);
    try { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `取引一覧_${month}.csv`; document.body.appendChild(a); a.click(); a.remove(); } catch (e) { }
    const m = document.createElement('div'); m.className = 'modal';
    m.innerHTML = `<div class="sheet"><div class="top"><h2>書き出し（${tx.length}件）</h2><button class="btn sm" data-close>閉じる</button></div><p class="muted">ダウンロードが始まらないときは、コピーして表計算ソフトに貼り付けてください。</p><textarea readonly style="min-height:240px">${esc(csv.replace(/^\uFEFF/, ''))}</textarea><button class="btn pri" data-copy>コピー</button></div>`;
    document.body.appendChild(m);
    m.addEventListener('click', async e => { if (e.target === m || e.target.closest('[data-close]')) m.remove(); if (e.target.closest('[data-copy]')) { try { await navigator.clipboard.writeText(csv.replace(/^\uFEFF/, '')); toast('コピーしました'); } catch (x) { m.querySelector('textarea').select(); toast('選択しました。コピーしてください'); } } });
  }

  /* ---------- 見出し ---------- */
  function renderHeader() {
    const months = [...new Set(R.tx.map(t => (t.date || '').slice(0, 7)).filter(Boolean))].sort();
    $('#month').innerHTML = `<option value="all">全期間</option>` + months.map(m => `<option value="${m}" ${m === month ? 'selected' : ''}>${m.replace('-', '年')}月</option>`).join('');
    $('#who').innerHTML = S.settings.users.map(u => `<option ${u === S.settings.user ? 'selected' : ''}>${esc(u)}</option>`).join('');
    const n = R.whatIs.length;
    const tabs = [['home', '⌂', 'まとめ'], ['shoot', '◉', '撮る'], ['whatis', '?', 'これ何？'], ['list', '≡', '一覧'], ['more', '⋯', 'その他']];
    $('#nav').innerHTML = tabs.map(([k, i, l]) => `<button data-v="${k}" class="${view === k || (k === 'more' && ['import', 'settings', 'trash'].includes(view)) ? 'on' : ''}"><b>${i}</b>${l}${k === 'whatis' && n ? `<span class="badge">${n}</span>` : ''}</button>`).join('');
  }
  const inMonth = t => month === 'all' || (t.date || '').startsWith(month);

  /* ---------- まとめ ---------- */
  function vHome() {
    const tx = R.tx.filter(inMonth), wi = R.whatIs.length;
    const auto = tx.filter(t => /^自動/.test(t.link)).length, human = tx.filter(t => t.link === '人').length;
    const conf = tx.filter(t => t.status === '確定').length, wait = tx.filter(t => t.status === '確認待ち').length;
    const biz = {}; tx.forEach(t => { const b = t.business || '未設定'; biz[b] = (biz[b] || 0) + (t.amount || 0); });
    const total = tx.reduce((a, t) => a + (t.amount || 0), 0);
    if (!S.cardRows.length && !S.receipts.length) return `<div class="card"><h2>はじめに</h2><p>カード明細を取り込むか、レシートを撮ると、ここに集計が出ます。</p><div class="row"><button class="btn pri" data-go="import">明細を取り込む</button><button class="btn" data-demo>デモデータで試す</button></div></div>`;
    return `<div class="tiles">
      <div class="tile ${wi ? 'warn' : 'ok'}" data-go="whatis"><div class="n">${wi}</div><div class="l">これ何？（人が答える）</div></div>
      <div class="tile" data-go="list" data-f="wait"><div class="n">${wait}</div><div class="l">確認待ち</div></div>
      <div class="tile ok" data-go="list" data-f="conf"><div class="n">${conf}</div><div class="l">確定</div></div>
      <div class="tile"><div class="n">${tx.length}</div><div class="l">取引 合計 ${yen(total)}</div></div></div>
    <div class="card"><b>自動でひも付いた割合</b><div class="bar"><i style="width:${tx.length ? Math.round(auto / tx.length * 100) : 0}%"></i></div><div class="muted">自動 ${auto} 件 ・ 人が結んだ ${human} 件 ・ 証拠なし／未決 ${tx.length - auto - human} 件</div></div>
    <div class="card"><b>事業ごとの金額</b><table>${Object.entries(biz).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="n">${yen(v)}</td></tr>`).join('')}</table></div>
    <div class="row"><button class="btn pri" data-go="whatis" ${wi ? '' : 'disabled'}>これ何？に答える</button><button class="btn" data-export>書き出し（CSV）</button></div>`;
  }

  /* ---------- 撮る ---------- */
  function vShoot() {
    const mine = S.receipts.slice().sort((a, b) => String(b.uploaded_at).localeCompare(String(a.uploaded_at))).slice(0, 12);
    return `<h2>レシートを撮る</h2>
    <label class="btn pri big">📷 撮る・選ぶ（何枚でも）<input id="cam" type="file" accept="image/*" capture="environment" multiple hidden></label>
    <p class="muted">撮ったら終わりです。仕分けはしなくて大丈夫です。紙のレシートは、撮ったあとも捨てずに保管してください。</p>
    <details class="card"><summary>レシートの文字を貼り付ける（試用・電子レシート用）</summary><textarea id="ocr" placeholder="レシートの文字をそのまま貼り付け"></textarea><button class="btn" data-addtext>追加</button></details>
    <h3>最近のアップロード</h3><div class="card list">${mine.map(r => { const e = (R.receipts.find(x => x.id === r.id) || {}).ext || {}; const st = stOf('T:' + r.id, r.id); return `<div class="it" data-rec="${esc(r.id)}"><div class="d">${esc((e.date || '').slice(5) || '—')}</div><div class="m"><div class="p">${esc(e.store || (r.photo ? '写真（読み取り待ち）' : '—'))}</div><div class="s">${esc(r.uploaded_by || '')} ${esc((r.uploaded_at || '').slice(0, 16).replace('T', ' '))}</div></div><div class="a">${yen(e.total)}</div>${st}</div>`; }).join('') || '<p class="muted">まだありません</p>'}</div>`;
  }
  function stOf(txId, recId) {
    if (R.dup.has(recId)) return '<span class="st sc">重複・除外</span>';
    const t = R.tx.find(x => x.id === txId) || R.tx.find(x => x.evidence.includes(recId));
    if (!t) return '';
    return `<span class="st ${t.status === 'これ何？' ? 'sq' : t.status === '確定' ? 'sc' : 'sw'}">${t.status}</span>`;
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
  function vWhatIs() {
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
      O('📷 レシートを撮る', 'goshoot');
      O('明細だけでOK（今回だけ）', 'noev-once');
      O('このお店は今後も明細だけでOK', 'noev-rule');
    } else if (w.kind === 'dup') {
      body = '<div class="muted">あとから登録された方：</div>' + evHtml(w.receipt) + '<div class="muted">先に登録された方：</div>' + evHtml(w.of);
      O('同じレシート → 後の方を除外', 'dup');
      O('別の買い物', 'notdup');
    } else if (w.kind === 'platformmissing') {
      body = evHtml(w.platform);
      const p = platBy(w.platform);
      nearRows(p.total, p.date).forEach(r => O(`カード明細と結ぶ：${esc(r.card)} ${esc(r.date)} ${esc(r.payee)} ${yen(r.amount)}`, 'linkrow', `data-row="${esc(r.id)}"`));
      O('カード以外で払った（ギフト残高など）', 'platother');
    } else {
      const r = recBy(w.receipt);
      body = evHtml(w.receipt);
      if (w.kind === 'unreadable') body += `<div class="card"><b>読めない所を入れてください</b><label class="f"><span>日付</span><input type="date" id="fx-date" value="${esc(r.ext.date || '')}"></label><label class="f"><span>合計金額</span><input type="number" id="fx-total" value="${r.ext.total == null ? '' : r.ext.total}"></label><label class="f"><span>お店</span><input type="text" id="fx-store" value="${esc(r.ext.store || '')}"></label><button class="btn pri" data-act="fix">これで読み直す</button></div>`;
      else {
        nearRows(r.ext.total, r.ext.date).forEach(c => O(`カード明細と結ぶ：${esc(c.card)} ${esc(c.date)} ${esc(c.payee)} ${yen(c.amount)}`, 'linkrow', `data-row="${esc(c.id)}"`));
        O('現金で払った', 'cash');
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
    const F = { all: () => true, q: t => t.status === 'これ何？', wait: t => t.status === '確認待ち', conf: t => t.status === '確定', nobiz: t => !t.business };
    const s = C.normName(search);
    const tx = R.tx.filter(inMonth).filter(F[filt]).filter(t => !s || C.normName(`${t.payee} ${t.payeeRaw || ''} ${t.content} ${t.amount}`).includes(s));
    const chip = (k, l) => `<button class="chip ${filt === k ? 'on' : ''}" data-filt="${k}">${l}</button>`;
    return `<h2>取引一覧</h2><div class="chips">${chip('all', 'すべて')}${chip('q', 'これ何？')}${chip('wait', '確認待ち')}${chip('conf', '確定')}${chip('nobiz', '事業が未設定')}</div>
      <input type="text" id="search" placeholder="お店・内容・金額で探す" value="${esc(search)}">
      <div class="row" style="margin:8px 0"><span class="muted" style="flex:1">${tx.length} 件 ・ ${yen(tx.reduce((a, t) => a + (t.amount || 0), 0))}</span>${filt === 'wait' && tx.length ? `<button class="btn sm" data-confirmall>表示中をまとめて確定</button>` : ''}</div>
      <div class="card list">${tx.map(t => `<div class="it" data-tx="${esc(t.id)}"><div class="d">${esc((t.date || '').slice(5))}</div><div class="m"><div class="p">${esc(t.payee || t.payeeRaw || '—')}</div><div class="s">${esc(t.method)}${t.business ? ' ・ ' + esc(t.business) : ''}${t.category ? ' ・ ' + esc(t.category) : ''}${t.content ? ' ・ ' + esc(t.content) : ''}</div></div><div><div class="a">${yen(t.amount)}</div><span class="st ${t.status === 'これ何？' ? 'sq' : t.status === '確定' ? 'sc' : 'sw'}">${t.status}</span></div></div>`).join('') || '<p class="muted">ありません</p>'}</div>`;
  }
  function openTx(id) {
    const t = R.tx.find(x => x.id === id); if (!t) return;
    const S2 = S.settings, sel = (k, list) => `<select data-field="${k}"><option value="">（未設定）</option>${list.map(v => `<option ${v === t[k] ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`;
    const hist = S.history.filter(h => h.target === t.id || t.evidence.includes(h.target) || (t.src && h.target === t.src.id)).slice().reverse();
    const m = document.createElement('div'); m.className = 'modal';
    m.innerHTML = `<div class="sheet"><div class="top"><h2>${esc(t.payee || t.payeeRaw)}</h2><button class="btn sm" data-close>閉じる</button></div>
      <div class="muted">${esc(t.date)} ・ ${yen(t.amount)} ・ ${esc(t.method)} ・ ひも付け：${esc(t.link || 'なし')} ${t.suggestedBy ? ' ・ 候補の出どころ：' + esc(t.suggestedBy) : ''}</div>
      <h3>証拠</h3>${t.src && t.src.card ? evHtml(t.src.id) : ''}${t.evidence.map(evHtml).join('') || '<p class="muted">なし</p>'}
      <h3>判断（いつでも変えられます。変えた記録は残ります）</h3>
      <label class="f"><span>内容</span><input type="text" data-field="content" value="${esc(t.content)}"></label>
      <label class="f"><span>事業</span>${sel('business', S2.businesses)}</label>
      <label class="f"><span>区分</span>${sel('category', S2.categories)}</label>
      <label class="f"><span>按分（%）${t.alloc && t.alloc.label ? '　設定より：' + esc(t.alloc.label) : ''}</span><input type="number" data-field="allocShare" value="${t.allocShare != null ? t.allocShare : (t.alloc ? t.alloc.share : '')}" placeholder="例：60"></label>
      <label class="f"><span>メモ</span><input type="text" data-field="memo" value="${esc(t.memo || '')}"></label>
      <label class="f"><input type="checkbox" data-field="ruleSave"> この店は次から同じ事業・区分にする（ルールに追加）</label>
      <div class="row"><button class="btn pri" data-save>${t.status === '確定' ? '保存' : '保存して確定'}</button>${t.status === '確定' ? '<button class="btn" data-unconfirm>確定を外す</button>' : ''}${t.src && t.src.ext !== undefined || (t.src && t.src.text != null) ? '<button class="btn danger" data-trash>ゴミ箱へ</button>' : ''}</div>
      <h3>変更の記録</h3><div class="hist">${hist.map(h => `<div>${esc(h.ts.slice(0, 16).replace('T', ' '))} ${esc(h.user)}：${esc(h.field)} ${esc(h.from || '')} → ${esc(h.to || '')}</div>`).join('') || 'まだありません'}</div></div>`;
    document.body.appendChild(m); loadPhotos(m);
    m.addEventListener('click', async e => {
      if (e.target === m || e.target.closest('[data-close]')) return m.remove();
      if (e.target.closest('[data-trash]')) { m.remove(); return trash('receipt', t.src.id); }
      if (e.target.closest('[data-unconfirm]')) { setOv(t, 'confirmed', false); m.remove(); return commit('確定を外しました'); }
      if (e.target.closest('[data-save]')) {
        const v = k => m.querySelector(`[data-field="${k}"]`);
        ['content', 'business', 'category', 'memo'].forEach(k => { if ((v(k).value || '') !== (t[k] || '')) setOv(t, k, v(k).value); });
        const share = v('allocShare').value === '' ? null : +v('allocShare').value;
        if (share !== (t.allocShare != null ? t.allocShare : (t.alloc ? t.alloc.share : null))) setOv(t, 'allocShare', share);
        if (v('ruleSave').checked) { const w = t.src && t.src.payee ? t.src.payee : t.payee; S.settings.rules.push({ word: w, business: v('business').value, category: v('category').value, noEvidence: false }); log('設定', 'ルール追加', '', `${w} → ${v('business').value} / ${v('category').value}`); }
        if (t.status !== '確定' && t.status !== 'これ何？') setOv(t, 'confirmed', true);
        m.remove(); return commit('保存しました');
      }
    });
  }
  function setOv(t, k, val) { S.overrides[t.id] = S.overrides[t.id] || {}; log(t.id, k, S.overrides[t.id][k] != null ? S.overrides[t.id][k] : t[k], val); S.overrides[t.id][k] = val; }

  /* ---------- その他：取り込み・設定・ゴミ箱 ---------- */
  function vMore() {
    return `<h2>その他</h2><div class="opts"><button class="btn" data-go="import">明細を取り込む（カード・Amazon など）</button><button class="btn" data-go="settings">設定（事業・区分・按分・ルール・カード）</button><button class="btn" data-go="trash">ゴミ箱（${S.trash.length}）</button><button class="btn" data-export>書き出し（CSV）</button><button class="btn" data-go="historyall">変更の記録（すべて）</button></div>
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
      <div class="card">${lines('businesses', '事業')}${lines('categories', '区分')}${lines('users', '使う人')}</div>
      <div class="card"><b>カード</b><p class="muted">事業ごとにカードを分けているなら、ここで決めると事業が自動で入ります。</p><table>${s.cards.map((c, i) => `<tr><td>${esc(c.name)}</td><td><select data-cardbiz="${i}"><option value="">（決めない）</option>${s.businesses.map(b => `<option ${b === c.business ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></td></tr>`).join('') || '<tr><td class="muted">明細を取り込むと出ます</td></tr>'}</table></div>
      <div class="card"><b>ルール（このお店・言葉なら → この事業・区分）</b><p class="muted">一覧で「次から同じにする」にチェックすると、ここに増えます。</p><table><tr><th>言葉</th><th>事業</th><th>区分</th><th>明細だけでOK</th><th></th></tr>${s.rules.map((r, i) => `<tr><td>${esc(r.word)}</td><td>${esc(r.business)}</td><td>${esc(r.category)}</td><td>${r.noEvidence ? '○' : ''}</td><td><button class="btn sm" data-delrule="${i}">消す</button></td></tr>`).join('')}</table>
        <div class="row" style="margin-top:8px"><input type="text" id="rw" placeholder="言葉（例：コメリ）" style="flex:2"><select id="rb" style="flex:1"><option value="">事業</option>${s.businesses.map(b => `<option>${esc(b)}</option>`).join('')}</select><select id="rc" style="flex:1"><option value="">区分</option>${s.categories.map(b => `<option>${esc(b)}</option>`).join('')}</select><button class="btn sm" data-addrule>追加</button></div></div>
      <div class="card"><b>按分（期間で切り替え）</b><p class="muted">例：雪で閉める時期は自宅兼事務所の割合、営業中は別の割合。</p><table><tr><th>区分</th><th>期間</th><th>割合</th><th>名前</th><th></th></tr>${s.alloc.map((a, i) => `<tr><td>${esc(a.category || 'すべて')}</td><td>${esc(a.from)}〜${esc(a.to)}</td><td>${a.share}%</td><td>${esc(a.label)}</td><td><button class="btn sm" data-delalloc="${i}">消す</button></td></tr>`).join('')}</table>
        <div class="row" style="margin-top:8px"><select id="ac" style="flex:1"><option value="">すべての区分</option>${s.categories.map(b => `<option>${esc(b)}</option>`).join('')}</select><input type="text" id="af" placeholder="開始 11-01" style="flex:1"><input type="text" id="at" placeholder="終了 04-30" style="flex:1"><input type="number" id="as" placeholder="%" style="flex:1"><input type="text" id="al" placeholder="名前（冬季など）" style="flex:2"><button class="btn sm" data-addalloc>追加</button></div></div>
      <div class="card"><b>照合の幅</b><label class="f"><span>レシートとカード明細の日付のずれ（日）</span><input type="number" data-num="tolDays" value="${s.tolDays}"></label><label class="f"><span>Amazon など明細とカード明細の日付のずれ（日）</span><input type="number" data-num="platformTolDays" value="${s.platformTolDays}"></label></div>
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
      const [r] = S.receipts.splice(i, 1); S.trash.push({ kind, ts: now(), user: S.settings.user, label: `レシート ${r.id}`, data: r }); log(r.id, 'ゴミ箱へ', '', '');
    } else if (kind === 'import') {
      const imp = S.imports.find(x => x.id === id); if (!imp) return;
      const rows = S.cardRows.filter(r => r.imp === id), pl = S.platform.filter(r => r.imp === id);
      S.cardRows = S.cardRows.filter(r => r.imp !== id); S.platform = S.platform.filter(r => r.imp !== id); S.imports = S.imports.filter(x => x.id !== id);
      S.trash.push({ kind, ts: now(), user: S.settings.user, label: `取り込み ${imp.label}`, data: { imp, rows, pl } }); log('取り込み', 'ゴミ箱へ', imp.label, '');
    }
    await commit('ゴミ箱へ移しました');
  }
  async function restore(i) {
    const [t] = S.trash.splice(i, 1);
    if (t.kind === 'receipt') S.receipts.push(t.data);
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
    for (const f of files) {
      const data = await shrink(f), pid = uid('ph');
      await Store.putPhoto(pid, data);
      S.receipts.push({ id: uid('r_') + '.jpg', photo: pid, text: '', uploaded_at: now(), uploaded_by: S.settings.user });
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
    view = 'home'; await commit('デモデータを読み込みました');
  }

  /* ---------- 描画とイベント ---------- */
  function render() {
    renderHeader();
    const V = { home: vHome, shoot: vShoot, whatis: vWhatIs, list: vList, more: vMore, import: vImport, settings: vSettings, trash: vTrash, historyall: vHistoryAll };
    $('#main').innerHTML = V[view]();
    loadPhotos($('#main'));
  }
  document.addEventListener('click', async e => {
    const t = e.target.closest('button,[data-go],[data-tx],[data-rec],[data-filt]'); if (!t || t.closest('.modal')) return;
    const ds = t.dataset;
    if (ds.v) { view = ds.v; return render(); }
    if (ds.go) { view = ds.go; if (ds.f) filt = ds.f; return render(); }
    if (ds.filt) { filt = ds.filt; return render(); }
    if (ds.tx) return openTx(ds.tx);
    if (ds.rec) { const tx = R.tx.find(x => x.evidence.includes(ds.rec) || x.id === 'T:' + ds.rec); if (tx) return openTx(tx.id); return; }
    if (ds.act) return answer(ds.act, t);
    if ('demo' in ds) return loadDemo();
    if ('export' in ds) { const tx = R.tx.filter(inMonth); exportCsv(tx); log('書き出し', 'CSV', '', `${tx.length}件`); return save().catch(() => { }); }
    if ('addtext' in ds) { const v = $('#ocr').value.trim(); if (!v) return; S.receipts.push({ id: uid('r_') + '.txt', text: v, uploaded_at: now(), uploaded_by: S.settings.user }); log('レシート', '文字で追加', '', ''); return commit('追加しました'); }
    if ('confirmall' in ds) { const tx = R.tx.filter(inMonth).filter(x => x.status === '確認待ち'); if (!(await ask(`${tx.length}件を確定します`))) return; tx.forEach(x => setOv(x, 'confirmed', true)); return commit('確定しました'); }
    if (ds.trashimp) return trash('import', ds.trashimp);
    if (ds.restore != null) return restore(+ds.restore);
    if ('emptytrash' in ds) return emptyTrash();
    if (ds.delrule != null) { const [r] = S.settings.rules.splice(+ds.delrule, 1); log('設定', 'ルール削除', r.word, ''); return commit(); }
    if ('addrule' in ds) { const w = $('#rw').value.trim(); if (!w) return; S.settings.rules.push({ word: w, business: $('#rb').value, category: $('#rc').value, noEvidence: false }); log('設定', 'ルール追加', '', w); return commit('ルールを追加しました'); }
    if (ds.delalloc != null) { S.settings.alloc.splice(+ds.delalloc, 1); log('設定', '按分削除', '', ''); return commit(); }
    if ('addalloc' in ds) { const a = { category: $('#ac').value, from: $('#af').value.trim(), to: $('#at').value.trim(), share: +$('#as').value, label: $('#al').value.trim() }; if (!/^\d\d-\d\d$/.test(a.from) || !/^\d\d-\d\d$/.test(a.to)) return note('期間は 11-01 の形で入れてください'); S.settings.alloc.push(a); log('設定', '按分追加', '', JSON.stringify(a)); return commit('追加しました'); }
    if ('savesettings' in ds) {
      document.querySelectorAll('[data-set]').forEach(el => { S.settings[el.dataset.set] = el.value.split('\n').map(x => x.trim()).filter(Boolean); });
      document.querySelectorAll('[data-num]').forEach(el => { S.settings[el.dataset.num] = +el.value; });
      document.querySelectorAll('[data-cardbiz]').forEach(el => { S.settings.cards[+el.dataset.cardbiz].business = el.value; });
      log('設定', '保存', '', ''); return commit('設定を保存しました');
    }
  });
  document.addEventListener('change', e => {
    if (e.target.id === 'cam') addPhotos([...e.target.files]);
    if (e.target.id === 'cardfile') importFiles('card', [...e.target.files]);
    if (e.target.id === 'platfile') importFiles('plat', [...e.target.files]);
    if (e.target.id === 'month') { month = e.target.value; render(); }
    if (e.target.id === 'who') { S.settings.user = e.target.value; save().catch(() => { }); }
  });
  document.addEventListener('input', e => { if (e.target.id === 'search') { search = e.target.value; const p = e.target.selectionStart; render(); const s = $('#search'); s.focus(); s.setSelectionRange(p, p); } });

  (async () => {
    try { S = (await Store.load()) || blank(); }
    catch (e) { $('#main').innerHTML = `<div class="card"><h2>開けませんでした</h2><p>${esc(e.message || e)}</p></div>`; return; }
    // Google ドライブ版では、ログインしている人の名前で記録する
    if (Store.whoami) { try { const me = await Store.whoami(); if (me) { if (!S.settings.users.includes(me)) S.settings.users.push(me); S.settings.user = me; } } catch (e) { } }
    recompute(); render();
  })();
})();
