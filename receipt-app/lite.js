/* 経理まとめ（最小版）
 * 下のタブは3つ：レシート（毎日）・明細を入れる（月1回）・帳簿（月1回）
 * 画面の作りは reports/画面設計_v1.md（freee「自動で経理」・QuickBooks「For review」・Xero・Ramp をまねた）
 * 計算はすべて core.js（決まったプログラム）。この画面は、入れる・聞く・見せるだけ。
 */
(function () {
  'use strict';
  const C = window.Core, Store = window.Store;
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const yen = n => (n < 0 ? '−' : '') + '¥' + Math.abs(Math.round(n || 0)).toLocaleString('ja-JP');
  const now = () => new Date().toISOString();
  const uid = p => p + Math.random().toString(36).slice(2, 9);
  let S = null, R = null, view = 'book', tab = null, month = 'all', justIn = false;

  const blank = () => ({ v: 1, settings: { ...C.defaultSettings(), companyCards: '', tailMap: {}, cardSigs: {} }, cardRows: [], platform: [], receipts: [], imports: [], decisions: [], overrides: {}, history: [], trash: [] });
  const log = (target, field, from, to) => S.history.push({ ts: now(), user: S.settings.user, target, field, from, to });
  const toast = m => { const t = document.createElement('div'); t.className = 'toast'; t.textContent = m; document.body.appendChild(t); setTimeout(() => t.remove(), 2800); };
  async function commit(msg) {
    R = C.compute(S);
    try { await Store.save(S); }
    catch (e) {
      // ほかの人が先に保存していた：最新を読み直す（今の操作はやり直し）
      if (e.message === 'conflict' && e.latest) { S = e.latest; R = C.compute(S); render(); return toast('ほかの人が先に更新していました。最新に読み込み直したので、もう一度操作してください'); }
      toast('保存できませんでした：' + e.message); return;
    }
    render(); if (msg) toast(msg);
  }

  /* ---------- ファイルを入れる（種類は中身から自動で見分ける） ---------- */
  // カード明細のファイル名は月ごとに変わるので、見出しの形＋ファイル名（数字を除く）でカードを見分ける
  const cardName = (text, file) => {
    const h = (C.parseCSV(text).find(r => r.some(x => /利用日|ご利用/.test(C.nfkc(x)))) || []).map(x => C.nfkc(x).trim()).join('|') + '#' + C.nfkc(file || '').toLowerCase().replace(/\.[^.]+$/, '').replace(/[\d_\-\s()（）]+/g, '');
    const sigs = S.settings.cardSigs = S.settings.cardSigs || {};
    if (!sigs[h]) sigs[h] = 'カード' + (Object.keys(sigs).length + 1);
    return sigs[h];
  };
  const shrink = f => new Promise(ok => { const r = new FileReader(); r.onload = () => { if (!/^image\//.test(f.type)) return ok(r.result); const im = new Image(); im.onload = () => { const k = Math.min(1, 1600 / Math.max(im.width, im.height)); const c = document.createElement('canvas'); c.width = im.width * k; c.height = im.height * k; c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); ok(c.toDataURL('image/jpeg', 0.8)); }; im.onerror = () => ok(r.result); im.src = r.result; }; r.readAsDataURL(f); });

  async function addReceipts(files) {
    const memo = ($('#memo') || {}).value ? $('#memo').value.trim() : '';
    const category = recCat || '';
    if (MEAL.includes(category) && !memo && !confirm('会議費・接待交際費は「誰と何人」を残しておくと、1人1万円以下の飲食費として扱えます。書かずに送りますか？')) return;
    for (const f of files) {
      const pid = uid('ph'); await Store.putPhoto(pid, await shrink(f));
      const r = { id: uid('r_') + '.jpg', photo: pid, text: '', memo, category, uploaded_at: now(), uploaded_by: S.settings.user };
      // Google ドライブ版では、写真の文字をドライブの文字読み取りで読む（読めなければ「確認が必要」に回る）
      if (Store.ocr) { try { r.text = (await Store.ocr(pid)) || ''; } catch (e) { } }
      S.receipts.push(r);
    }
    log('レシート', '写真', '', `${files.length}枚 ${category}`);
    recCat = null;
    await commit(`レシート ${files.length}枚 受け取りました`);
  }
  async function addCsvs(files, slot) {
    const msgs = [];
    for (const f of files) {
      const text = C.decode(await f.arrayBuffer()), d = C.detectCsv(text, f.name);
      if (d.kind === 'card') {
        const name = cardName(text, f.name); let rows;
        try { rows = C.readCardCsv(text, name, f.name); } catch (e) { msgs.push(`${f.name}：読めません（${e.message}）`); continue; }
        const have = new Set(S.cardRows.map(r => r.id)), add = rows.filter(r => !have.has(r.id));
        S.cardRows.push(...add); S.imports.push({ id: uid('imp'), kind: 'card', label: `${name}：${f.name}`, count: add.length, ts: now() });
        log('取り込み', 'カード明細', f.name, `${add.length}行`);
        msgs.push(`${name}の明細 ${add.length}行${rows.length > add.length ? `（${rows.length - add.length}行は入れ済み）` : ''}${slot === 'plat' ? '（カード明細として入れました）' : ''}`);
      } else if (d.kind === 'online') {
        const list = C.readPlatformCsv(text, d.site, f.name);
        const have = new Set(S.platform.map(r => r.id)), add = list.filter(r => !have.has(r.id));
        S.platform.push(...add); S.imports.push({ id: uid('imp'), kind: 'plat', label: `${d.site}：${f.name}`, count: add.length, ts: now() });
        log('取り込み', 'ネットの履歴', f.name, `${add.length}件`);
        msgs.push(`${d.site}の履歴 ${add.length}件${slot === 'card' ? '（購入履歴として入れました）' : ''}`);
      } else msgs.push(`${f.name}：カード明細でも購入履歴でもないようです`);
    }
    justIn = true;
    await commit(msgs.join(' ／ '));
  }

  /* ---------- ① レシート ---------- */
  // 写真と一緒に勘定科目を選ぶ（その場で決めておく。あとで帳簿で直せる）。よく使う科目だけを大きなボタンで出す
  const QUICK = ['会議費', '接待交際費', '消耗品費', '車両費', '旅費交通費', '仕入高'];
  const MEAL = ['会議費', '接待交際費'];
  let recCat = null;
  function vRec() {
    const recs = (R ? R.receipts : []).slice().sort((a, b) => String(b.uploaded_at).localeCompare(a.uploaded_at));
    const ask = new Set(R.whatIs.map(w => w.receipt).filter(Boolean));
    const st = r => R.links.has(r.id) ? '<span class="st sc">カード明細と結べました</span>' : R.method.has(r.id) ? `<span class="st sc">${esc(R.method.get(r.id).m)}</span>` : ask.has(r.id) ? '<span class="st sq">確認が必要</span>' : R.dup.has(r.id) ? '<span class="st">重複</span>' : '<span class="st sw">明細を待っています</span>';
    return `<h2>レシート</h2>
      <div class="card"><b>1. 何の費用？</b><div class="chips" style="margin-top:8px">${QUICK.map(c => `<button class="chip ${recCat === c ? 'on' : ''}" data-reccat="${esc(c)}">${esc(c)}</button>`).join('')}<select data-reccatsel style="width:auto;min-height:44px"><option value="">ほか</option>${S.settings.categories.filter(c => !QUICK.includes(c)).map(c => `<option ${recCat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
        ${MEAL.includes(recCat) ? `<label class="f" style="margin-top:8px"><span>誰と何人（会議費・接待交際費のときに必要）</span><input type="text" id="memo" placeholder="例：〇〇様と4人"></label><p class="muted" style="margin:0">1人1万円以下の飲食費として扱うには、参加者と人数の記録が要ります（国税庁 No.5265）。</p>` : ''}
        <p class="muted" style="margin:8px 0 0">分からなければ選ばなくてかまいません。帳簿で候補から選べます。</p></div>
      <b>2. 写真を送る</b>
      <label class="btn pri big" style="cursor:pointer;min-height:88px;font-size:20px;margin-top:8px">📷 レシートを撮る<input type="file" id="cam" accept="image/*" capture="environment" multiple style="display:none"></label>
      <div class="row" style="margin-top:8px"><label class="btn sm" style="cursor:pointer">写真・PDF を選ぶ<input type="file" id="pick" accept="image/*,.pdf" multiple style="display:none"></label><span class="muted">続けて何枚でも送れます</span></div>
      ${recs.length ? `<h3>送ったレシート（${recs.length}枚）</h3><div class="card list">${recs.slice(0, 50).map(r => `<div class="it" style="cursor:default"><div class="d">${esc(((r.ext && r.ext.date) || String(r.uploaded_at).slice(0, 10)).slice(5))}</div><div class="m"><div class="p">${esc((r.ext && r.ext.store) || '（読み取り中・読めませんでした）')}</div><div class="s">${r.category ? esc(r.category) + ' ・ ' : ''}${r.memo ? esc(r.memo) + ' ・ ' : ''}${st(r)}</div></div><div class="a">${r.ext && r.ext.total != null ? yen(r.ext.total) : ''}</div></div>`).join('')}</div>` : ''}`;
  }

  /* ---------- ② 明細を入れる ---------- */
  function vUp() {
    const cards = {}; S.cardRows.forEach(r => { const c = cards[r.card] = cards[r.card] || { n: 0, sum: 0, from: r.date, to: r.date }; c.n++; c.sum += r.amount; if (r.date < c.from) c.from = r.date; if (r.date > c.to) c.to = r.date; });
    const sites = {}; S.platform.forEach(p => { const x = sites[p.platform] = sites[p.platform] || { n: 0, sum: 0, from: p.date, to: p.date }; x.n++; x.sum += p.total || 0; if (p.date < x.from) x.from = p.date; if (p.date > x.to) x.to = p.date; });
    // 履歴に出てくるカードの下4桁：会社か個人かを一度だけ聞く
    const tails = new Map(); S.platform.forEach(p => { const t = C.cardTail(p.pay); if (!t) return; const v = tails.get(t) || { n: 0, sum: 0, label: p.pay }; v.n++; v.sum += p.total || 0; tails.set(t, v); });
    const comp = C.tails(S.settings.companyCards), tm = S.settings.tailMap || {};
    const unsetN = [...tails.keys()].filter(t => !comp.includes(t) && tm[t] !== 'personal').length;
    const tailQ = [...tails].map(([t, v]) => { const cur = comp.includes(t) ? 'biz' : tm[t] === 'personal' ? 'personal' : ''; return `<div class="it" style="cursor:default${cur ? '' : ';background:var(--warn-bg)'}"><div class="m"><div class="p">下4桁 <b>${esc(t)}</b>（${v.n}件）</div><div class="s">${esc(v.label)}</div></div><button class="chip ${cur === 'biz' ? 'on' : ''}" data-tail="${esc(t)}|biz">会社</button><button class="chip ${cur === 'personal' ? 'on' : ''}" data-tail="${esc(t)}|personal">個人</button></div>`; }).join('');
    // 入っているものを「何月分」で見せる（利用日・注文日の月）。間の月が抜けていたら知らせる
    const byMonth = (list, key, dateOf, amtOf) => { const m = {}; list.forEach(x => { const k = x[key], ym = String(dateOf(x)).slice(0, 7); const o = (m[k] = m[k] || {}); const v = (o[ym] = o[ym] || { n: 0, sum: 0 }); v.n++; v.sum += amtOf(x) || 0; }); return m; };
    const gaps = yms => { const out = []; if (yms.length < 2) return out; let [y, mo] = yms[0].split('-').map(Number); const last = yms[yms.length - 1]; for (let i = 0; i < 36; i++) { mo++; if (mo > 12) { mo = 1; y++; } const k = `${y}-${String(mo).padStart(2, '0')}`; if (k >= last) break; if (!yms.includes(k)) out.push(k); } return out; };
    const ymL = k => `${+k.slice(5)}月分`;
    const have = (m, unit) => Object.keys(m).length ? Object.entries(m).map(([k, o]) => { const yms = Object.keys(o).sort(), g = gaps(yms); return `<div style="margin-top:10px"><b style="font-size:15px">${esc(k)}</b>${g.length ? ` <span class="st sq">${g.map(ymL).join('・')}がありません</span>` : ''}<table>${yms.map(ym => `<tr><td>${ymL(ym)} <span class="muted">${ym.slice(0, 4)}年</span></td><td class="n">${o[ym].n}${unit}</td><td class="n">${yen(o[ym].sum)}</td></tr>`).join('')}</table></div>`; }).join('') : '';
    const cardsM = byMonth(S.cardRows, 'card', r => r.date, r => r.amount), sitesM = byMonth(S.platform, 'platform', p => p.date, p => p.total);
    const COL = { 1: 'var(--acc)', 2: '#2f8f7f' };   // ① 青、② 落ち着いた青緑（蛍光色は使わない）
    const step = (n, done) => `<span style="display:inline-flex;width:28px;height:28px;border-radius:50%;align-items:center;justify-content:center;font-weight:700;margin-right:6px;background:${done ? 'var(--ok)' : COL[n]};color:#fff">${done ? '✓' : n}</span>`;
    return `<h2>明細を入れる <span class="muted">月に1回</span></h2>
      <div class="card" style="border-left:5px solid ${COL[1]}"><b>${step(1, S.cardRows.length)}カード明細</b>
        <p class="muted">カード会社のサイトの「明細」から「CSV ダウンロード」で保存したファイル。カードが2枚なら2つとも。</p>
        <label class="btn pri" style="cursor:pointer;background:${COL[1]};border-color:${COL[1]}">カード明細のファイルを選ぶ<input type="file" id="cardfiles" accept=".csv,text/csv" multiple style="display:none"></label>
        ${have(cardsM, '行')}</div>
      <div class="card" style="border-left:5px solid ${COL[2]}"><b>${step(2, S.platform.length && !unsetN)}ネットの購入履歴</b>
        <p class="muted">Amazon・楽天・Yahoo などの購入履歴（CSV）。サイトはファイルの中身から見分けます。</p>
        <label class="btn pri" style="cursor:pointer;background:${COL[2]};border-color:${COL[2]}">購入履歴のファイルを選ぶ<input type="file" id="platfiles" accept=".csv,text/csv" multiple style="display:none"></label>
        ${have(sitesM, '件')}
        ${tails.size ? `<div style="margin-top:12px"><b>このカードは会社のもの？</b>${unsetN ? ` <span class="st sq">${unsetN}枚 未回答</span>` : ''}<p class="muted">履歴には個人のカードの買い物も入っています。カードの下4桁ごとに一度だけ選んでください。会社のカードの注文だけを帳簿に使います。</p><div class="list">${tailQ}</div></div>` : ''}</div>
      ${S.cardRows.length ? `<button class="btn ${justIn ? 'pri' : ''} big" data-v="book">帳簿を見る →</button>` : ''}
      <p class="muted" style="margin-top:12px">月の区切りは、使った日（注文した日）の月です。前の月と期間が重なるファイルを入れても、同じ行は二重になりません。カード会社の「速報（未確定）」の明細ではなく、確定した明細を入れてください。</p>`;
  }

  /* ---------- ③ 帳簿 ---------- */
  const rowBy = id => S.cardRows.find(r => r.id === id);
  const recBy = id => R.receipts.find(r => r.id === id) || S.receipts.find(r => r.id === id);
  const platBy = id => S.platform.find(p => p.id === id);
  // 勘定科目：候補（最大5件）を上に、その下に全部
  const catSel = (id, cur, cands) => { const cs = (cands || []).map(c => c.cat); return `<select data-cat="${esc(id)}" style="flex:1"><option value="">勘定科目を選ぶ</option>${cs.length ? `<optgroup label="候補">${cs.map(c => `<option ${c === cur ? 'selected' : ''}>${esc(c)}</option>`).join('')}</optgroup>` : ''}<optgroup label="すべて">${S.settings.categories.filter(c => !cs.includes(c)).map(c => `<option ${c === cur ? 'selected' : ''}>${esc(c)}</option>`).join('')}</optgroup></select>`; };
  // 決まりに使う言葉：お店の名前の最初のまとまり（「ENEOS ﾏﾂﾓﾄSS」→「ENEOS」）。Amazon など店名だけの決まりは作らない（注文の照合が効かなくなるため）
  const ruleWord = p => { const full = C.nfkc(p || '').trim(), w = full.split(/[\s*＊]+/)[0] || ''; if (C.siteOf(w) || /^paypay$/i.test(w)) return full; return w.length >= 2 ? w : ''; };
  // 何と結べたかを行に出す（このアプリが付け合わせた結果。freee との違いはここ）
  const evBadge = t => { const e = t.evidence || [], ps = e.map(platBy).filter(Boolean); if (ps.length) { const p = ps[0], items = ps.flatMap(x => x.items || []); return `<span class="st sc">🛒 ${esc(p.platform)} ${esc(String(p.date).slice(5))} の注文と一致</span> <span class="muted">${esc(items[0] || '')}${items.length > 1 ? ` ほか${items.length - 1}点` : ''}</span>`; }
    const rc = e.map(recBy).find(Boolean); if (rc) return `<span class="st sc">🧾 レシートと一致</span>${rc.memo ? ` <span class="muted">${esc(rc.memo)}</span>` : ''}`; if (e.length) return '<span class="st sc">🧾 レシート</span>'; if ((t.flags || []).includes('証拠なし')) return '<span class="st sq">証拠なし</span>'; return '<span class="st">明細のみ</span>'; };
  const inM = t => month === 'all' || String(t.date || '').startsWith(month);

  function qCards() {
    const W = R.whatIs.filter(w => { const r = w.row && rowBy(w.row), rc = w.receipt && recBy(w.receipt), p = w.platform && platBy(w.platform); const d = r ? r.date : rc ? (rc.ext && rc.ext.date) : p ? p.date : ''; return month === 'all' || !d || String(d).startsWith(month); });
    if (!W.length) return '<div class="done"><b>✓</b>確認が必要なものはありません</div>';
    const txOf = rowId => R.tx.find(t => t.id === 'T:' + rowId) || {};
    const one = (w) => {
      const i = R.whatIs.indexOf(w), r = w.row && rowBy(w.row), rc = w.receipt && recBy(w.receipt), p = w.platform && platBy(w.platform);
      const head = r ? `${esc(r.date.slice(5))} ${esc(r.payee)} <b>${yen(r.amount)}</b>` : rc ? `レシート ${esc((rc.ext && rc.ext.date || '').slice(5))} ${esc(rc.ext && rc.ext.store || '')} <b>${rc.ext && rc.ext.total != null ? yen(rc.ext.total) : ''}</b>${rc.memo ? `<div class="muted">ひとこと：${esc(rc.memo)}</div>` : ''}` : p ? `${esc(p.platform)} ${esc(p.date.slice(5))} <b>${yen(p.total)}</b><div class="muted">${esc(p.items.join(' / '))}</div>` : '';
      let a = '';
      if (w.kind === 'noevidence' || w.kind === 'refund') { const t = txOf(w.row), wd = w.kind === 'noevidence' && ruleWord(r.payee); a = `<div class="row" style="margin-top:8px">${catSel('q:' + w.row, t.category, t.cands)}</div>${wd ? `<label class="chip" style="margin:6px 0"><input type="checkbox" data-rule="${esc(w.row)}" value="${esc(wd)}"> 次から「${esc(wd)}」は、レシートなしでこの科目にする</label>` : ''}<div class="row"><button class="btn sm pri" data-ans="${i}|cat">これで決める</button></div>`; }
      else if (w.kind === 'ambiguous') a = `<div class="opts">${w.options.map(o => { const e = platBy(o) || recBy(o); const t = e && e.items ? `${e.platform} ${e.date.slice(5)} ${e.items.join(' / ')} ${yen(e.total)}` : e ? `レシート ${(e.ext && e.ext.store) || ''} ${e.ext && e.ext.total != null ? yen(e.ext.total) : ''}` : o; return `<button class="btn sm" data-ans="${i}|link|${esc(o)}">${esc(t)}</button>`; }).join('')}</div>`;
      else if (w.kind === 'dup') a = `<div class="row"><button class="btn sm" data-ans="${i}|dup">同じレシート（後の方を外す）</button><button class="btn sm" data-ans="${i}|notdup">別のレシート</button></div>`;
      else if (w.kind === 'platformmissing') a = `<div class="row"><button class="btn sm" data-ans="${i}|platother">カード以外で払った</button><button class="btn sm" data-ans="${i}|personal">個人の買い物</button></div>`;
      else if (rc) a = `<div class="row"><button class="btn sm" data-ans="${i}|cash">現金で払った</button><button class="btn sm" data-ans="${i}|cardwait">カードで払った（次の明細に出る）</button></div>`;
      return `<div class="card"><div class="q" style="font-size:16px">${esc(w.q)}</div><div>${head}</div>${a}</div>`;
    };
    // 同じお店の「証拠のない明細」は1つにまとめて、1回で全部に当てる（freee・MF の「まとめて登録」と同じ）
    const groups = new Map(), singles = [];
    W.forEach(w => { const r = w.kind === 'noevidence' && rowBy(w.row), wd = r && ruleWord(r.payee); if (wd) { if (!groups.has(wd)) groups.set(wd, []); groups.get(wd).push(w); } else singles.push(w); });
    const g = ([wd, ws]) => {
      if (ws.length === 1) return one(ws[0]);
      const rows = ws.map(w => rowBy(w.row)), gid = 'g:' + wd, t = txOf(ws[0].row);
      return `<div class="card"><div class="q" style="font-size:16px">「${esc(wd)}」${ws.length}件　レシートも注文も見つかりません</div>
        <details><summary class="muted">${yen(rows.reduce((a, r) => a + r.amount, 0))}・${esc(rows[0].date.slice(5))}〜${esc(rows[rows.length - 1].date.slice(5))}（開いて見る）</summary>${rows.map(r => `<div class="muted">${esc(r.date.slice(5))} ${esc(r.payee)} ${yen(r.amount)}</div>`).join('')}</details>
        <div class="row" style="margin-top:8px">${catSel(gid, t.category, t.cands)}</div>
        <label class="chip" style="margin:6px 0"><input type="checkbox" data-rule="${esc(gid)}" value="${esc(wd)}" checked> 次から「${esc(wd)}」も、レシートなしでこの科目にする</label>
        <div class="row"><button class="btn sm pri" data-ans="${esc(gid)}|cat">${ws.length}件まとめて決める</button></div></div>`;
    };
    return [...[...groups].sort((a, b) => b[1].length - a[1].length).map(g), ...singles.map(one)].join('');
  }

  function vBook() {
    if (!S.cardRows.length && !S.receipts.length) return `<h2>帳簿</h2><div class="card" style="text-align:center;padding:32px 16px"><div style="font-size:40px">📄</div><p>まだ何も入っていません。</p><p class="muted">「明細を入れる」でカード明細・購入履歴を入れるか、「レシート」で写真を送ると、ここに並びます。</p><div class="row" style="justify-content:center"><button class="btn pri" data-v="up">明細を入れる</button><button class="btn" data-v="rec">レシートを送る</button></div></div>`;
    const all = R.tx.filter(inM), sum = a => a.reduce((x, t) => x + (t.amount || 0), 0);
    const q = R.whatIs.length, todo = all.filter(t => t.status === '確認待ち'), done = all.filter(t => t.status === '確定');
    if (!tab) tab = q ? 'q' : 'todo';
    const months = [...new Set(R.tx.map(t => String(t.date || '').slice(0, 7)).filter(Boolean))].sort();
    const line = (t, conf) => `<div class="it" style="cursor:default;flex-wrap:wrap;align-items:flex-start"><div class="d">${esc((t.date || '').slice(5))}</div><div class="m"><div class="p">${esc(t.payee)}</div><div class="s">${evBadge(t)}</div></div><div class="a">${yen(t.amount)}</div>
      <div style="flex-basis:100%;display:flex;gap:8px;align-items:center;margin-top:4px">${conf ? `<span style="flex:1"><b>${esc(t.category || '')}</b>${(S.exported || {})[t.id] ? ` <span class="st">freee へ書き出し済み</span>` : ''}</span><button class="btn sm" data-unconf="${esc(t.id)}">確定を外す</button>` : `${catSel(t.id, t.category, t.cands)}<button class="btn sm pri" data-conf="${esc(t.id)}">確定</button>`}</div>
      ${!conf && t.suggestedBy ? `<div class="muted" style="flex-basis:100%;font-size:13px">候補の理由：${esc(t.suggestedBy)}</div>` : ''}</div>`;
    const tabBtn = (k, l, n) => `<button class="${tab === k ? 'on' : ''}" data-tab="${k}">${l}${n ? `<span class="cnt">${n}</span>` : ''}</button>`;
    let body = '';
    if (tab === 'q') body = qCards();
    if (tab === 'todo') body = todo.length ? `<div class="row" style="margin:4px 0 8px"><button class="btn sm" data-confall ${todo.some(t => t.category) ? '' : 'disabled'}>候補のまま全部確定（${todo.filter(t => t.category).length}件）</button></div><div class="card list">${todo.map(t => line(t, false)).join('')}</div>` : '<div class="done"><b>✓</b>未確定のものはありません</div>';
    if (tab === 'done') body = done.length ? `<div class="card list">${done.map(t => line(t, true)).join('')}</div>` : '<div class="done">まだ確定したものはありません</div>';
    return `<h2>帳簿</h2>
      ${months.length > 1 ? `<div class="chips">${['all', ...months].map(m => `<button class="chip ${month === m ? 'on' : ''}" data-month="${m}">${m === 'all' ? 'すべて' : esc(m.replace('-', '年')) + '月'}</button>`).join('')}</div>` : ''}
      <div class="tiles"><div class="tile"><div class="l">支払いの合計</div><div class="n" style="font-size:22px">${yen(sum(all))}</div><div class="l">${all.length}件</div></div><div class="tile ${done.length === all.length && all.length ? 'ok' : ''}"><div class="l">確定</div><div class="n">${done.length}<span style="font-size:16px"> / ${all.length}</span></div><div class="bar"><i style="width:${all.length ? Math.round(done.length / all.length * 100) : 0}%"></i></div></div></div>
      <div class="tabs">${tabBtn('q', '確認が必要', q)}${tabBtn('todo', '未確定', todo.length)}${tabBtn('done', '確定済み', 0)}</div>
      ${body}
      ${(() => { const ex = S.exported || {}, fresh = done.filter(t => !ex[t.id]); return `<div class="card" style="margin-top:16px"><b>freee に入れる</b><p class="muted">確定したもののうち、まだ書き出していない ${fresh.length}件を、freee の「取引インポート」の形で書き出します。書き出したものは覚えておくので、2回入れて二重になることはありません（書き出し済み ${done.length - fresh.length}件）。</p><button class="btn pri" data-export ${fresh.length ? '' : 'disabled'}>${fresh.length ? `freee 用に書き出す（${fresh.length}件）` : '新しく書き出すものはありません'}</button></div>`; })()}`;
  }

  async function answer(i, act, arg) {
    if (String(i).startsWith('g:')) return answerGroup(i);
    const w = R.whatIs[+i]; if (!w) return;
    const d = x => { S.decisions.push({ ...x, ts: now(), user: S.settings.user }); log(w.row || w.receipt || w.platform, '答え', w.q, JSON.stringify(x)); };
    if (act === 'cat') {
      const cat = (document.querySelector(`[data-cat="${CSS.escape('q:' + w.row)}"]`) || {}).value || '';
      if (!cat) return toast('勘定科目を選んでください');
      const id = 'T:' + w.row; S.overrides[id] = { ...(S.overrides[id] || {}), category: cat };
      d({ type: 'noevidence', row: w.row });
      const rb = document.querySelector(`[data-rule="${CSS.escape(w.row)}"]`);
      if (rb && rb.checked) { S.settings.rules.push({ word: rb.value, business: '', category: cat, noEvidence: true }); log('設定', '決まりを追加', '', `${rb.value}：${cat}`); }
    }
    if (act === 'link') d({ type: 'link', row: w.row, evidence: arg });
    if (act === 'dup') d({ type: 'dup', receipt: w.receipt, of: w.of });
    if (act === 'notdup') d({ type: 'notdup', receipt: w.receipt });
    if (act === 'cash') d({ type: 'cash', receipt: w.receipt });
    if (act === 'cardwait') d({ type: 'method', receipt: w.receipt, method: '翌月明細待ち' });
    if (act === 'platother') d({ type: 'platpay', platform: w.platform, pay: 'カード以外（ギフト残高など）' });
    if (act === 'personal') d({ type: 'platbiz', platform: w.platform, biz: false });
    await commit('記録しました');
  }
  async function answerGroup(gid) {
    const wd = gid.slice(2), cat = (document.querySelector(`[data-cat="${CSS.escape(gid)}"]`) || {}).value || '';
    if (!cat) return toast('勘定科目を選んでください');
    const ws = R.whatIs.filter(w => w.kind === 'noevidence' && ruleWord((rowBy(w.row) || {}).payee) === wd);
    ws.forEach(w => { const id = 'T:' + w.row; S.overrides[id] = { ...(S.overrides[id] || {}), category: cat }; S.decisions.push({ type: 'noevidence', row: w.row, ts: now(), user: S.settings.user }); });
    log(wd, 'まとめて答え', '', `${ws.length}件：${cat}`);
    const rb = document.querySelector(`[data-rule="${CSS.escape(gid)}"]`);
    if (rb && rb.checked) { S.settings.rules.push({ word: wd, business: '', category: cat, noEvidence: true }); log('設定', '決まりを追加', '', `${wd}：${cat}`); }
    await commit(`${ws.length}件 記録しました`);
  }
  const confirmTx = (t, cat) => { S.overrides[t.id] = { ...(S.overrides[t.id] || {}), category: cat, confirmed: true }; log(t.id, '確定', '', cat); };

  /* ---------- 画面の切り替え ---------- */
  function render() {
    const V = { rec: vRec, up: vUp, book: vBook };
    $('#main').innerHTML = V[view]();
    const n = R ? R.whatIs.length : 0;
    $('#nav').innerHTML = [['rec', '📷', 'レシート'], ['up', '⇪', '明細を入れる'], ['book', '≡', '帳簿']].map(([k, i, l]) => `<button data-v="${k}" class="${view === k ? 'on' : ''}"><b>${i}</b>${l}${k === 'book' && n ? `<span class="badge">${n}</span>` : ''}</button>`).join('');
  }
  document.addEventListener('click', async e => {
    const t = e.target.closest('button'); if (!t) return; const ds = t.dataset;
    if (ds.v) { view = ds.v; if (view !== 'up') justIn = false; render(); window.scrollTo(0, 0); return; }
    if (ds.tab) { tab = ds.tab; return render(); }
    if (ds.month) { month = ds.month; return render(); }
    if (ds.tail) { const [tl, k] = ds.tail.split('|'); const st = S.settings; const comp = C.tails(st.companyCards).filter(x => x !== tl); st.tailMap = { ...(st.tailMap || {}) }; delete st.tailMap[tl]; if (k === 'biz') comp.push(tl); else st.tailMap[tl] = 'personal'; st.companyCards = comp.join(','); log('設定', 'カードの下4桁', tl, k === 'biz' ? '会社' : '個人'); return commit(k === 'biz' ? '会社のカードにしました' : '個人のカードにしました'); }
    if (ds.ans) { const [i, act, arg] = ds.ans.split('|'); return answer(i, act, arg); }
    if (ds.conf) { const tx = R.tx.find(x => x.id === ds.conf); const cat = (document.querySelector(`[data-cat="${CSS.escape(ds.conf)}"]`) || {}).value; if (!tx) return; if (!cat) return toast('勘定科目を選んでください'); confirmTx(tx, cat); return commit('確定しました'); }
    if (ds.unconf) { const ex = (S.exported || {})[ds.unconf]; if (ex && !confirm('これはもう freee に書き出しています。ここで直したら、freee 側も同じように直してください。確定を外しますか？')) return; const o = S.overrides[ds.unconf]; if (o) { o.confirmed = false; log(ds.unconf, '確定を外す', '', ''); } if (ex) delete S.exported[ds.unconf]; return commit(ex ? '確定を外しました（freee 側も直してください）' : '確定を外しました'); }
    if (ds.reccat !== undefined) { recCat = recCat === ds.reccat ? null : ds.reccat; return render(); }
    if ('confall' in ds) { const list = R.tx.filter(inM).filter(x => x.status === '確認待ち' && x.category); list.forEach(x => confirmTx(x, x.category)); return commit(`${list.length}件 確定しました`); }
    if ('export' in ds) { S.exported = S.exported || {}; const list = R.tx.filter(inM).filter(x => x.status === '確定' && !S.exported[x.id]); list.forEach(x => { S.exported[x.id] = now(); }); const csv = C.toAccountingCSV(list, S.settings, 'freee'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `freee取引_${month === 'all' ? now().slice(0, 10) : month}.csv`; document.body.appendChild(a); a.click(); setTimeout(() => a.remove(), 500); log('書き出し', 'freee', '', `${month} ${list.length}件`); return commit(`${list.length}件 書き出しました`); }
  });
  document.addEventListener('change', async e => {
    const id = e.target.id;
    if (e.target.dataset.reccatsel !== undefined) { recCat = e.target.value || null; return render(); }
    if (id === 'cam' || id === 'pick') return addReceipts([...e.target.files]);
    if (id === 'cardfiles') return addCsvs([...e.target.files], 'card');
    if (id === 'platfiles') return addCsvs([...e.target.files], 'plat');
  });

  (async () => {
    try { S = (await Store.load()) || blank(); } catch (e) { S = blank(); }
    S.settings = { ...blank().settings, ...S.settings };
    R = C.compute(S);
    view = S.cardRows.length ? 'book' : 'up';
    render();
  })();
})();
