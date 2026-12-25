/* 経理まとめ（最小版）
 * 画面は3つだけ：入れる → 確認 → まとめ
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
  let S = null, R = null, view = 'in';

  const blank = () => ({ v: 1, settings: { ...C.defaultSettings(), companyCards: '', tailMap: {}, cardSigs: {} }, cardRows: [], platform: [], receipts: [], imports: [], decisions: [], overrides: {}, history: [], trash: [] });
  const log = (target, field, from, to) => S.history.push({ ts: now(), user: S.settings.user, target, field, from, to });
  const toast = m => { const t = document.createElement('div'); t.className = 'toast'; t.textContent = m; document.body.appendChild(t); setTimeout(() => t.remove(), 2400); };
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

  /* ---------- 入れる ---------- */
  // カード明細のファイル名は月ごとに変わるので、見出しの形でカードを見分ける（同じ形 → 同じカード）
  const cardName = (text, file) => {
    // 見出しの形＋ファイル名から数字（年月）を除いたもの：同じカード会社のカードが2枚あっても、ファイル名が違えば分ける
    const h = (C.parseCSV(text).find(r => r.some(x => /利用日|ご利用/.test(C.nfkc(x)))) || []).map(x => C.nfkc(x).trim()).join('|') + '#' + C.nfkc(file || '').toLowerCase().replace(/\.[^.]+$/, '').replace(/[\d_\-\s()（）]+/g, '');
    const sigs = S.settings.cardSigs = S.settings.cardSigs || {};
    if (!sigs[h]) sigs[h] = 'カード' + (Object.keys(sigs).length + 1);
    return sigs[h];
  };
  const shrink = f => new Promise(ok => { const r = new FileReader(); r.onload = () => { const im = new Image(); im.onload = () => { const k = Math.min(1, 1600 / Math.max(im.width, im.height)); const c = document.createElement('canvas'); c.width = im.width * k; c.height = im.height * k; c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); ok(c.toDataURL('image/jpeg', 0.8)); }; im.onerror = () => ok(r.result); im.src = r.result; }; r.readAsDataURL(f); });

  async function addFiles(files) {
    const memo = ($('#memo') || {}).value ? $('#memo').value.trim() : '';
    const msgs = [];
    for (const f of files) {
      if (/^image\//.test(f.type) || /\.pdf$/i.test(f.name)) {
        const pid = uid('ph'); await Store.putPhoto(pid, await shrink(f));
        const r = { id: uid('r_') + '.jpg', photo: pid, text: '', memo, uploaded_at: now(), uploaded_by: S.settings.user };
        if (Store.ocr) { try { r.text = (await Store.ocr(pid)) || ''; } catch (e) { } }
        S.receipts.push(r); msgs.push('レシート 1枚'); continue;
      }
      const text = C.decode(await f.arrayBuffer()), d = C.detectCsv(text, f.name);
      if (d.kind === 'card') {
        const name = cardName(text, f.name); let rows;
        try { rows = C.readCardCsv(text, name, f.name); } catch (e) { msgs.push(`${f.name}：読めません（${e.message}）`); continue; }
        const have = new Set(S.cardRows.map(r => r.id)), add = rows.filter(r => !have.has(r.id));
        S.cardRows.push(...add); S.imports.push({ id: uid('imp'), kind: 'card', label: `${name}：${f.name}`, count: add.length, ts: now() });
        log('取り込み', 'カード明細', f.name, `${add.length}行`); msgs.push(`${name}の明細 ${add.length}行${rows.length > add.length ? `（${rows.length - add.length}行は入れ済み）` : ''}`);
      } else if (d.kind === 'online') {
        const list = C.readPlatformCsv(text, d.site, f.name);
        const have = new Set(S.platform.map(r => r.id)), add = list.filter(r => !have.has(r.id));
        S.platform.push(...add); S.imports.push({ id: uid('imp'), kind: 'plat', label: `${d.site}：${f.name}`, count: add.length, ts: now() });
        log('取り込み', 'ネットの履歴', f.name, `${add.length}件`); msgs.push(`${d.site}の履歴 ${add.length}件`);
      } else msgs.push(`${f.name}：カード明細でもネットの履歴でもないようです`);
    }
    if ($('#memo')) $('#memo').value = '';
    await commit(msgs.join(' ／ '));
  }

  function vIn() {
    const cards = {}; S.cardRows.forEach(r => { const c = cards[r.card] = cards[r.card] || { n: 0, sum: 0, from: r.date, to: r.date }; c.n++; c.sum += r.amount; if (r.date < c.from) c.from = r.date; if (r.date > c.to) c.to = r.date; });
    const sites = {}; S.platform.forEach(p => { const x = sites[p.platform] = sites[p.platform] || { n: 0, sum: 0 }; x.n++; x.sum += p.total || 0; });
    // 履歴に出てくるカードの下4桁：会社か個人かを一度だけ聞く
    const tails = new Map(); S.platform.forEach(p => { const t = C.cardTail(p.pay); if (!t) return; const v = tails.get(t) || { n: 0, sum: 0, label: p.pay }; v.n++; v.sum += p.total || 0; tails.set(t, v); });
    const comp = C.tails(S.settings.companyCards), tm = S.settings.tailMap || {};
    const tailQ = [...tails].map(([t, v]) => { const cur = comp.includes(t) ? 'biz' : tm[t] === 'personal' ? 'personal' : ''; return `<div class="it" style="cursor:default"><div class="m"><div class="p">下4桁 <b>${esc(t)}</b>（${v.n}件 ${yen(v.sum)}）</div><div class="s">${esc(v.label)}</div></div><button class="chip ${cur === 'biz' ? 'on' : ''}" data-tail="${esc(t)}|biz">会社</button><button class="chip ${cur === 'personal' ? 'on' : ''}" data-tail="${esc(t)}|personal">個人</button></div>`; }).join('');
    const row = (l, n, s) => `<tr><td>${l}</td><td class="n">${n}</td><td class="n">${yen(s)}</td></tr>`;
    const recs = (R ? R.receipts : []);
    return `<h2>入れる</h2>
      <div class="card"><label class="f"><span>レシートの一言（何に使った？　写真のときだけ）</span><input type="text" id="memo" placeholder="例：ガイドの昼食 4人"></label>
        <label class="btn pri big" style="cursor:pointer">ファイル・写真を選ぶ<input type="file" id="files" multiple accept=".csv,text/csv,image/*,.pdf" style="display:none"></label>
        <p class="muted">カード明細（CSV）・ネットの購入履歴（CSV）・レシートの写真を、まとめて選んでかまいません。どれかは自動で見分けます。同じものを2回入れても二重になりません。</p></div>
      ${tails.size ? `<div class="card"><b>履歴のカードは会社のもの？</b><p class="muted">ネットの履歴には個人のカードの買い物も入っています。カードの下4桁ごとに一度だけ選んでください。「会社」のものだけを突き合わせます。</p><div class="list">${tailQ}</div></div>` : ''}
      <div class="card"><b>入っているもの</b><table>
        ${Object.entries(cards).map(([k, c]) => row(`${esc(k)}の明細<br><span class="muted">${esc(c.from)}〜${esc(c.to)}</span>`, c.n + '行', c.sum)).join('') || '<tr><td class="muted">カード明細はまだありません</td></tr>'}
        ${Object.entries(sites).map(([k, x]) => row(`${esc(k)}の履歴`, x.n + '件', x.sum)).join('')}
        ${recs.length ? row('レシート', recs.length + '枚', recs.reduce((a, r) => a + (r.ext && r.ext.total || 0), 0)) : ''}
      </table></div>`;
  }

  /* ---------- 確認（これ何？） ---------- */
  const rowBy = id => S.cardRows.find(r => r.id === id);
  const recBy = id => R.receipts.find(r => r.id === id) || S.receipts.find(r => r.id === id);
  const platBy = id => S.platform.find(p => p.id === id);
  const catSel = (id, cur) => `<select data-cat="${esc(id)}"><option value="">項目を選ぶ</option>${S.settings.categories.map(c => `<option ${c === cur ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>`;
  // ルールに使う言葉：お店の名前の最初のまとまり（「ENEOS ﾏﾂﾓﾄSS」→「ENEOS」）。決まりは人が付けたときだけできる（freee の自動登録ルールと同じ）
  const ruleWord = p => { const full = C.nfkc(p || '').trim(), w = full.split(/[\s*＊]+/)[0] || ''; if (C.siteOf(w) || /^paypay$/i.test(w)) return full; return w.length >= 2 ? w : ''; };   // Amazon・楽天などの名前だけの決まりは作らない（ネットの注文の照合が効かなくなるため）
  function vCheck() {
    const W = R.whatIs;
    if (!W.length) return `<h2>確認</h2><div class="done"><b>✓</b>確認することはありません</div>`;
    const card = (w, i) => {
      const r = w.row && rowBy(w.row), rc = w.receipt && recBy(w.receipt), p = w.platform && platBy(w.platform);
      const head = r ? `${esc(r.date.slice(5))} ${esc(r.payee)} <b>${yen(r.amount)}</b> <span class="muted">${esc(r.card)}</span>` : rc ? `レシート ${esc((rc.ext && rc.ext.date || '').slice(5))} ${esc(rc.ext && rc.ext.store || '')} <b>${rc.ext && rc.ext.total != null ? yen(rc.ext.total) : ''}</b>${rc.memo ? `<div class="muted">一言：${esc(rc.memo)}</div>` : ''}` : p ? `${esc(p.platform)} ${esc(p.date.slice(5))} <b>${yen(p.total)}</b><div class="muted">${esc(p.items.join(' / '))}</div>` : '';
      let a = '';
      if (w.kind === 'noevidence' || w.kind === 'refund') { const wd = ruleWord(r.payee); a = `<input type="text" data-what="${esc(w.row)}" placeholder="何に使った？（例：灯油）">${catSel(w.row, '')}${w.kind === 'noevidence' && wd ? `<label class="chip" style="margin:6px 0"><input type="checkbox" data-rule="${esc(w.row)}" value="${esc(wd)}"> 次から「${esc(wd)}」の明細は、レシートなしで同じ内容・項目にする</label>` : ''}<div class="row"><button class="btn sm pri" data-ans="${i}|what">これで決める</button></div>`; }
      else if (w.kind === 'ambiguous') a = `<div class="opts">${w.options.map(o => { const e = platBy(o) || recBy(o); const t = e && e.items ? `${e.platform} ${e.date.slice(5)} ${e.items.join(' / ')} ${yen(e.total)}` : e ? `レシート ${(e.ext && e.ext.store) || ''} ${e.ext && e.ext.total != null ? yen(e.ext.total) : ''}` : o; return `<button class="btn sm" data-ans="${i}|link|${esc(o)}">${esc(t)}</button>`; }).join('')}</div>`;
      else if (w.kind === 'dup') a = `<div class="row"><button class="btn sm" data-ans="${i}|dup">同じレシート（後の方を外す）</button><button class="btn sm" data-ans="${i}|notdup">別のレシート</button></div>`;
      else if (w.kind === 'platformmissing') a = `<div class="row"><button class="btn sm" data-ans="${i}|platother">カード以外で払った</button><button class="btn sm" data-ans="${i}|personal">個人の買い物</button></div>`;
      else if (rc) a = `<div class="row"><button class="btn sm" data-ans="${i}|cash">現金で払った</button><button class="btn sm" data-ans="${i}|cardwait">カードで払った（次の明細に出る）</button></div>`;
      return `<div class="card"><div class="q">${esc(w.q)}</div><div>${head}</div>${a}</div>`;
    };
    // 同じお店の「レシートが見つからない明細」は1つにまとめて、1回の答えで全部に当てる（freee・MF の「まとめて登録」と同じ）
    const groups = new Map(), singles = [];
    W.forEach((w, i) => { const r = w.kind === 'noevidence' && rowBy(w.row), wd = r && ruleWord(r.payee); if (wd) { if (!groups.has(wd)) groups.set(wd, []); groups.get(wd).push(i); } else singles.push(i); });
    const gcard = ([wd, idx]) => {
      if (idx.length === 1) return card(W[idx[0]], idx[0]);
      const rows = idx.map(i => rowBy(W[i].row)), gid = 'g:' + wd;
      return `<div class="card"><div class="q">「${esc(wd)}」の明細 ${idx.length}件　レシートが見つかりません</div>
        <details><summary class="muted">${yen(rows.reduce((a, r) => a + r.amount, 0))}・${esc(rows[0].date.slice(5))}〜${esc(rows[rows.length - 1].date.slice(5))}（開いて見る）</summary>${rows.map(r => `<div class="muted">${esc(r.date.slice(5))} ${esc(r.payee)} ${yen(r.amount)}</div>`).join('')}</details>
        <input type="text" data-what="${esc(gid)}" placeholder="何に使った？（例：ガソリン）">${catSel(gid, '')}
        <label class="chip" style="margin:6px 0"><input type="checkbox" data-rule="${esc(gid)}" value="${esc(wd)}" checked> 次から「${esc(wd)}」の明細も、レシートなしで同じにする</label>
        <div class="row"><button class="btn sm pri" data-ans="${esc(gid)}|what">${idx.length}件まとめて決める</button></div></div>`;
    };
    const list = [...[...groups].filter(([, x]) => x.length > 1).sort((a, b) => b[1].length - a[1].length).map(gcard), ...[...groups].filter(([, x]) => x.length === 1).map(gcard), ...singles.map(i => card(W[i], i))];
    return `<h2>確認 <span class="muted">${W.length}件</span></h2><p class="muted">プログラムで決められなかったものだけです。同じお店はまとめてあります。</p>${list.join('')}`;
  }
  async function answer(i, act, arg) {
    if (String(i).startsWith('g:')) return answerGroup(i);
    const w = R.whatIs[+i]; if (!w) return;
    const d = x => { S.decisions.push({ ...x, ts: now(), user: S.settings.user }); log(w.row || w.receipt || w.platform, '答え', w.q, JSON.stringify(x)); };
    if (act === 'what') {
      const txt = (document.querySelector(`[data-what="${CSS.escape(w.row)}"]`) || {}).value || '', cat = (document.querySelector(`[data-cat="${CSS.escape(w.row)}"]`) || {}).value || '';
      if (!txt.trim()) return toast('何に使ったかを書いてください');
      const id = 'T:' + w.row; S.overrides[id] = { ...(S.overrides[id] || {}), content: txt.trim(), ...(cat ? { category: cat } : {}) };
      d({ type: 'noevidence', row: w.row });
      const rb = document.querySelector(`[data-rule="${CSS.escape(w.row)}"]`);
      if (rb && rb.checked) { S.settings.rules.push({ word: rb.value, business: '', category: cat, memo: txt.trim(), noEvidence: true }); log('設定', 'ルール追加', '', `${rb.value}：${txt.trim()} ${cat}`); }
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
    const wd = gid.slice(2), txt = ((document.querySelector(`[data-what="${CSS.escape(gid)}"]`) || {}).value || '').trim(), cat = (document.querySelector(`[data-cat="${CSS.escape(gid)}"]`) || {}).value || '';
    if (!txt) return toast('何に使ったかを書いてください');
    const ws = R.whatIs.filter(w => w.kind === 'noevidence' && ruleWord((rowBy(w.row) || {}).payee) === wd);
    ws.forEach(w => { const id = 'T:' + w.row; S.overrides[id] = { ...(S.overrides[id] || {}), content: txt, ...(cat ? { category: cat } : {}) }; S.decisions.push({ type: 'noevidence', row: w.row, ts: now(), user: S.settings.user }); });
    log(wd, 'まとめて答え', '', `${ws.length}件：${txt} ${cat}`);
    const rb = document.querySelector(`[data-rule="${CSS.escape(gid)}"]`);
    if (rb && rb.checked) { S.settings.rules.push({ word: wd, business: '', category: cat, memo: txt, noEvidence: true }); log('設定', 'ルール追加', '', `${wd}：${txt} ${cat}`); }
    await commit(`${ws.length}件 記録しました`);
  }

  /* ---------- まとめ（金額 → 証拠 → 項目 → 書き出し） ---------- */
  function vSum() {
    const tx = R.tx, sum = a => a.reduce((x, t) => x + (t.amount || 0), 0);
    const cardTx = tx.filter(t => t.src && t.src.card), cashTx = tx.filter(t => !(t.src && t.src.card));
    const byCard = {}; cardTx.forEach(t => { (byCard[t.src.card] = byCard[t.src.card] || []).push(t); });
    const noEv = tx.filter(t => (t.flags || []).includes('証拠なし')), q = tx.filter(t => t.status === 'これ何？');
    const conf = tx.filter(t => t.status === '確定'), todo = tx.filter(t => t.status !== '確定');
    const line = (l, a, warn) => `<tr><td${warn && a.length ? ' style="color:var(--warn-ink);font-weight:600"' : ''}>${l}</td><td class="n">${a.length}件</td><td class="n">${yen(sum(a))}</td></tr>`;
    const items = todo.slice().sort((a, b) => (a.status === 'これ何？') - (b.status === 'これ何？') || String(a.date).localeCompare(b.date));
    return `<h2>まとめ</h2>
      <div class="card"><b>① 金額</b><table>${Object.entries(byCard).map(([k, a]) => line(esc(k), a)).join('')}${line('現金など（レシート）', cashTx)}<tr><td><b>合計</b></td><td class="n">${tx.length}件</td><td class="n"><b>${yen(sum(tx))}</b></td></tr></table></div>
      <div class="card"><b>② 証拠</b><table>${line('レシート・ネットの注文と結んだ', tx.filter(t => t.evidence.length))}${line('証拠なしでよいもの', tx.filter(t => !t.evidence.length && !(t.flags || []).includes('証拠なし')))}${line('まだ結べていない', noEv, true)}</table>${q.length ? `<button class="btn sm" data-v="check">確認に答える（${R.whatIs.length}件）</button>` : ''}</div>
      <div class="card"><b>③ 項目</b> <span class="muted">確定 ${conf.length} ／ ${tx.length}件</span>
        ${items.filter(t => t.status !== 'これ何？').length ? `<div class="row" style="margin:8px 0"><button class="btn sm" data-confirmall>項目が入っているものをまとめて確定</button></div>` : ''}
        <div class="list">${items.slice(0, 300).map(t => `<div class="it" style="cursor:default;flex-wrap:wrap"><div class="d">${esc((t.date || '').slice(5))}</div><div class="m"><div class="p">${esc(t.payee)} ${t.status === 'これ何？' ? '<span class="st sq">確認</span>' : ''}</div><div class="s">${esc(t.content || '')}${t.suggestedBy ? ` ・候補：${esc(t.suggestedBy)}` : ''}</div></div><div class="a">${yen(t.amount)}</div><div style="flex-basis:100%;display:flex;gap:8px">${catSel(t.id, t.category)}<button class="btn sm" data-conf="${esc(t.id)}" ${t.category ? '' : 'disabled'}>確定</button></div></div>`).join('')}</div></div>
      <div class="card"><b>④ freee に入れる</b><p class="muted">確定したもの ${conf.length}件を、freee の取引インポートの形で書き出します。</p><button class="btn pri" data-export ${conf.length ? '' : 'disabled'}>書き出す（CSV）</button></div>`;
  }

  /* ---------- 画面の切り替え ---------- */
  function render() {
    const V = { in: vIn, check: vCheck, sum: vSum };
    $('#main').innerHTML = V[view]();
    const n = R ? R.whatIs.length : 0;
    $('#nav').innerHTML = [['in', '⇪', '入れる'], ['check', '?', '確認'], ['sum', '≡', 'まとめ']].map(([k, i, l]) => `<button data-v="${k}" class="${view === k ? 'on' : ''}"><b>${i}</b>${l}${k === 'check' && n ? `<span class="badge">${n}</span>` : ''}</button>`).join('');
  }
  document.addEventListener('click', async e => {
    const t = e.target.closest('button,[data-v]'); if (!t) return; const ds = t.dataset;
    if (ds.v) { view = ds.v; render(); window.scrollTo(0, 0); return; }
    if (ds.tail) { const [tl, k] = ds.tail.split('|'); const st = S.settings; const comp = C.tails(st.companyCards).filter(x => x !== tl); st.tailMap = { ...(st.tailMap || {}) }; delete st.tailMap[tl]; if (k === 'biz') comp.push(tl); else st.tailMap[tl] = 'personal'; st.companyCards = comp.join(','); log('設定', 'カードの下4桁', tl, k === 'biz' ? '会社' : '個人'); return commit(k === 'biz' ? '会社のカードにしました' : '個人のカードにしました'); }
    if (ds.ans) { const [i, act, arg] = ds.ans.split('|'); return answer(i, act, arg); }
    if (ds.conf) { const tx = R.tx.find(x => x.id === ds.conf); if (!tx || !tx.category) return; S.overrides[tx.id] = { ...(S.overrides[tx.id] || {}), category: tx.category, confirmed: true }; log(tx.id, '確定', '', tx.category); return commit('確定しました'); }
    if ('confirmall' in ds) { const list = R.tx.filter(x => x.status === '確認待ち' && x.category); list.forEach(x => { S.overrides[x.id] = { ...(S.overrides[x.id] || {}), category: x.category, confirmed: true }; }); log('まとめ', 'まとめて確定', '', list.length + '件'); return commit(`${list.length}件 確定しました`); }
    if ('export' in ds) { const csv = C.toAccountingCSV(R.tx.filter(x => x.status === '確定'), S.settings, 'freee'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `freee取引_${now().slice(0, 10)}.csv`; document.body.appendChild(a); a.click(); setTimeout(() => a.remove(), 500); log('書き出し', 'freee', '', ''); return commit('書き出しました'); }
  });
  document.addEventListener('change', async e => {
    if (e.target.id === 'files') return addFiles([...e.target.files]);
    if (e.target.dataset.cat && e.target.closest('.list')) { const id = e.target.dataset.cat, v = e.target.value; S.overrides[id] = { ...(S.overrides[id] || {}), category: v || null }; log(id, '項目', '', v); return commit(); }
  });

  (async () => { try { S = (await Store.load()) || blank(); } catch (e) { S = blank(); } S.settings = { ...blank().settings, ...S.settings }; R = C.compute(S); render(); })();
})();
