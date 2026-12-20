// 別エージェントが作ったダミーデータで採点する。
// node test/score.js <dummyフォルダ>
const fs = require('fs'), path = require('path');
const C = require('../core.js');
const dir = process.argv[2];
const rd = p => C.decode(fs.readFileSync(path.join(dir, p)));
const key = JSON.parse(fs.readFileSync(path.join(dir, 'answer_key.json'), 'utf8'));

const state = { settings: C.defaultSettings(), cardRows: [], platform: [], receipts: [], decisions: [], overrides: {} };
for (const f of fs.readdirSync(path.join(dir, 'cards'))) state.cardRows.push(...C.readCardCsv(rd('cards/' + f), f.replace(/\.csv$/, ''), f));
const platName = f => /amazon/i.test(f) ? 'Amazon' : /meta/i.test(f) ? 'Meta広告' : f;
for (const f of fs.readdirSync(path.join(dir, 'platforms'))) state.platform.push(...C.readPlatformCsv(rd('platforms/' + f), platName(f), f));
JSON.parse(rd('receipts/receipts.json')).forEach(r => state.receipts.push({ id: r.file, text: r.ocr_text, uploaded_at: r.uploaded_at, uploaded_by: r.uploaded_by }));

const t0 = Date.now(); const R = C.compute(state); const ms = Date.now() - t0;
const R2 = C.compute(JSON.parse(JSON.stringify(state)));
const same = JSON.stringify(R.tx.map(t => [t.id, t.evidence, t.method, t.status])) === JSON.stringify(R2.tx.map(t => [t.id, t.evidence, t.method, t.status]));

const rowKey = r => `${r.file}:${r.line}`;
const rowById = new Map(state.cardRows.map(r => [r.id, r]));
const flagged = new Set(R.whatIs.flatMap(w => [w.row, w.receipt, w.platform, ...(w.options || [])]).filter(Boolean));
const out = { wrong: [], missedFlagged: [], silent: [], ok: 0 };

// レシート
let recTotal = 0, readOk = 0, readTotal = 0;
for (const [id, k] of Object.entries(key.receipts)) {
  recTotal++;
  const rec = R.receipts.find(r => r.id === id);
  if (!rec) { out.silent.push(`${id}: 読み込まれていない`); continue; }
  if (!k.duplicate_of) { readTotal++; if (rec.ext.total === k.total && rec.ext.date === k.date) readOk++; }
  const link = R.links.get(id), m = R.method.get(id);
  const ourRow = link ? rowKey(rowById.get(link.row)) : null;
  const truthRow = k.card_row ? `${k.card_row.file}:${k.card_row.line}` : null;
  if (k.duplicate_of) {
    if (R.suspect.get(id) || flagged.has(id)) out.ok++;
    else if (ourRow && ourRow !== truthRow) out.wrong.push(`${id}: 重複なのに ${ourRow} に結んだ`);
    else out.silent.push(`${id}: 重複を見逃し（${m ? m.m : ourRow || '—'}）`);
    continue;
  }
  if (R.suspect.has(id)) { out.missedFlagged.push(`${id}: 重複でないのに重複の疑い（人が確認）`); continue; }
  if (ourRow) { if (ourRow === truthRow) out.ok++; else out.wrong.push(`${id}: ${ourRow} に結んだが正解は ${truthRow || 'なし（' + k.payment + '）'} ${k.note || ''}`); continue; }
  if (m) {
    const ourPay = m.m === '現金' ? 'cash' : m.m;
    if (ourPay === 'cash' && k.payment === 'cash') out.ok++;
    else if (/電子マネー/.test(m.m) && k.payment === 'emoney') out.ok++;
    else if (m.m === '翌月明細待ち' && (k.payment || '').startsWith('card')) out.ok++;
    else out.wrong.push(`${id}: ${m.m} と判定、正解は ${k.payment} ${k.note || ''}`);
    continue;
  }
  if (flagged.has(id)) out.missedFlagged.push(`${id}: これ何？へ（正解 ${k.payment}${truthRow ? ' ' + truthRow : ''}）${k.note ? '  ' + k.note : ''}`);
  else out.silent.push(`${id}: どこにも出ていない`);
}
// カード明細
for (const [rk, k] of Object.entries(key.card_rows)) {
  const r = state.cardRows.find(x => rowKey(x) === rk);
  if (!r) { out.silent.push(`${rk}: 読み込まれていない`); continue; }
  const ev = R.tx.find(t => t.id === 'T:' + r.id).evidence;
  if (k.evidence === 'none') { if (!ev.length && flagged.has(r.id)) out.ok++; else if (ev.length) out.wrong.push(`${rk}: 証拠なしが正解なのに ${ev} に結んだ`); else out.silent.push(`${rk}: 証拠なしなのに これ何？に出ていない`); continue; }
  if (k.evidence === 'transfer') { if (ev.length) out.wrong.push(`${rk}: チャージなのに ${ev} に結んだ`); else if (flagged.has(r.id)) out.missedFlagged.push(`${rk}: これ何？へ（正解 チャージ）${k.note ? '  ' + k.note : ''}`); else out.silent.push(`${rk}: チャージが どこにも出ていない`); continue; }
  if (k.evidence === 'amazon' || k.evidence === 'meta') {
    const p = ev.find(e => !/\.jpg|\.txt/.test(e));
    if (p && p.endsWith('|' + k.platform_ref)) out.ok++;
    else if (p) out.wrong.push(`${rk}: ${p} に結んだが正解は ${k.platform_ref}`);
    else if (flagged.has(r.id)) out.missedFlagged.push(`${rk}: これ何？へ（正解 ${k.evidence} ${k.platform_ref}）${k.note ? '  ' + k.note : ''}`);
    else out.silent.push(`${rk}: どこにも出ていない`);
  }
}
const live = R.receipts.filter(r => !key.receipts[r.id].duplicate_of);
const taxOk = live.filter(r => r.ext.taxLines && r.ext.taxLines.reduce((a, x) => a + x.amount, 0) === r.ext.total).length;
const noTax = live.filter(r => !r.ext.taxLines).map(r => r.id);
const n = s => s.length;
console.log(JSON.stringify({ 計算時間ms: ms, 二回目も同じ結果: same, カード明細: state.cardRows.length, レシート: recTotal, プラットフォーム: state.platform.length,
  読み取り正解率: `${readOk}/${readTotal}`, 税率の内訳を読めた: `${taxOk}/${live.length}`, 税率なし: noTax.join(' '), 正解: out.ok, 間違い: n(out.wrong), 人に回した: n(out.missedFlagged), 黙って抜けた: n(out.silent), これ何件数: R.whatIs.length }, null, 1));
for (const k of ['wrong', 'silent', 'missedFlagged']) { console.log('\n## ' + { wrong: '間違い', silent: '黙って抜けた', missedFlagged: '人に回した' }[k]); out[k].forEach(x => console.log(' - ' + x)); }
