// ネットの注文 × カード明細（別エージェントが作った test/dummy_online）で採点する
// node test/score_online.js [フォルダ]
const fs = require('fs'), path = require('path');
const C = require('../core.js');
const dir = process.argv[2] || path.join(__dirname, 'dummy_online');
const key = JSON.parse(fs.readFileSync(path.join(dir, 'answer_key.json'), 'utf8'));
const rd = p => C.decode(fs.readFileSync(path.join(dir, p)));
const state = { settings: { ...C.defaultSettings(), companyCards: '', tailMap: process.env.NOTAIL ? {} : process.env.HALF ? { 8801: 'card_A' } : { 8801: 'card_A', 3302: 'card_B', 1234: 'personal' } }, cardRows: [], platform: [], receipts: [], decisions: [], overrides: {} };
const lineId = new Map();
for (const f of fs.readdirSync(path.join(dir, 'cards'))) { const rows = C.readCardCsv(rd('cards/' + f), f.replace(/\.csv$/, ''), f); rows.forEach((r, i) => lineId.set(`${f}#${i + 1}`, r)); state.cardRows.push(...rows); }
const NAME = { 'amazon.csv': 'Amazon', 'rakuten.csv': '楽天', 'yahoo.csv': 'Yahoo' };
for (const f of fs.readdirSync(path.join(dir, 'online'))) state.platform.push(...C.readPlatformCsv(rd('online/' + f), NAME[f] || f, f));
// Yahoo の Y1.. = 同じ日付＋ストアのまとまり（上から順）
const yah = state.platform.filter(p => p.platform === 'Yahoo'); const yid = new Map(yah.map((p, i) => [p.id, 'Y' + (i + 1)]));
const ref = id => yid.get(id) || (state.platform.find(p => p.id === id) || {}).ref || id;
const t0 = Date.now(); const R = C.compute(state); const ms = Date.now() - t0;
const res = []; let wrong = 0, ok = 0, toHuman = 0, silent = 0;
for (const k of key.lines) {
  const row = lineId.get(k.card_line); if (!row) { res.push(`? ${k.card_line} 読めない`); continue; }
  const linked = (R.tx.find(t => t.id === 'T:' + row.id) || {}).evidence || [];
  const got = linked.map(ref), w = R.whatIs.find(x => x.row === row.id);
  if (k.ambiguous) {
    if (w) { ok++; toHuman++; } else if (!got.length) { silent++; res.push(`✗ ${k.card_line} あいまいなのに人に回らない`); } else { wrong++; res.push(`✗ ${k.card_line} あいまいなのに自動で決めた → ${got}`); }
    continue;
  }
  if (k.no_history) { if (w) { ok++; toHuman++; } else { silent++; res.push(`✗ ${k.card_line} 履歴なしが人に回らない`); } continue; }
  const want = k.orders.slice().sort().join(',');
  if (got.slice().sort().join(',') === want) ok++;
  else if (!got.length && w) { toHuman++; res.push(`△ ${k.card_line} ${k.payee} ${k.amount} 人に回した（正解 ${want}）：${w.kind}`); }
  else if (!got.length) { silent++; res.push(`✗ ${k.card_line} ${k.payee} ${k.amount} 結ばれず・質問もなし（正解 ${want}）`); }
  else { wrong++; res.push(`✗ ${k.card_line} ${k.payee} ${k.amount} 間違い → ${got}（正解 ${want}）`); }
}
// おとり：ネットに見えるがお店での支払い → ネットの注文と結んではいけない
for (const d of key.decoys_offline_that_look_online) { const name = d.split(' ')[0]; state.cardRows.filter(r => r.payee === name).forEach(r => { const ev = (R.tx.find(t => t.id === 'T:' + r.id) || {}).evidence || []; if (ev.some(e => state.platform.some(p => p.id === e))) { wrong++; res.push(`✗ おとり ${name} をネットの注文と結んだ`); } }); }
res.forEach(x => console.log(x));
console.log(JSON.stringify({ lines: key.lines.length, ok, wrong, toHuman, silent, left: (R.online || { left: [] }).left.length, personal: R.personal.length, unset: R.unset.map(p => p.ref + " " + p.pay), ms }));
