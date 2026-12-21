// 別エージェントが作った「意地悪な」支払い・銀行データで採点する。node test/score_pay.js <dummy_payフォルダ>
const fs = require('fs'), path = require('path');
const C = require('../core.js'), B = require('../mod/bank.js'), P = require('../mod/pay.js');
const dir = process.argv[2]; const rd = p => C.decode(fs.readFileSync(path.join(dir, p)));
const key = JSON.parse(rd('answer_key.json'));
// 会社名の表記（アプリでは「設定」に人が入れる）。データの README にある表記を使う
const SETS = {
  dummy_pay: { today: '2026-10-01', ent: [{ name: '合同会社', words: ['合同会社アルプス山荘', '(同)アルプス山荘', 'アルプス山荘'] }, { name: '一般社団法人', words: ['一般社団法人', '(一社)', '山岳文化協会'] }] },
  dummy_pay2: { today: '2026-12-18', ent: [{ name: '合同会社', words: ['合同会社スノーベル白樺', '(同)スノーベル白樺', 'スノーベル白樺', 'スノーベルロッジ白樺', 'スノーベルロッジ', 'Snowbell Shirakaba', 'ﾄﾞ)ｽﾉ-ﾍﾞﾙｼﾗｶﾊﾞ'] }, { name: '一般社団法人', words: ['一般社団法人谷川岳スキー文化振興会', '(一社)谷川', '谷川岳スキー文化振興会', '谷川スキー文化振興会', 'ｼﾔ)ﾀﾆｶﾞﾜﾀﾞｹｽｷ-ﾌﾞﾝｶｼﾝｺｳｶｲ'] }] }
};
const SET = SETS[path.basename(path.resolve(dir))] || SETS.dummy_pay; const ENT = SET.ent, TODAY = SET.today;
const vendors = P.readVendors(rd('vendors.csv'));
// 銀行
let bankRows = [];
const bankFiles = fs.readdirSync(path.join(dir, 'bank'));
for (const f of bankFiles) bankRows.push(...B.readBankCsv(rd('bank/' + f), f.replace(/\.csv$/, ''), f).rows);
const at = r => `${r.file}:${r.line}`;
const byAt = new Map(bankRows.map(r => [at(r), r]));
let readOk = 0, readBad = [];
for (const [k, v] of Object.entries(key.bank_rows)) {
  const r = byAt.get(k);
  if (!r) { if (v.amount_out || v.amount_in) readBad.push(k + ' 読めない'); else readOk++; continue; }
  if (r.out === v.amount_out && r.in === v.amount_in && r.date === v.date) readOk++; else readBad.push(`${k} ${r.date}/${r.out}/${r.in} ≠ ${v.date}/${v.amount_out}/${v.amount_in}`);
}
const gaps = B.checkBalance(bankRows);
// 請求書
const invoices = fs.readdirSync(path.join(dir, 'invoices')).sort().map((f, i) => ({ id: f, file: f, text: rd('invoices/' + f), uploaded_at: '2026-10-01T00:00:' + String(i).padStart(2, '0') }));
const R = P.compute({ invoices, bankRows, paySettings: { vendors, entities: ENT }, today: TODAY });
const inv = new Map(R.invoices.map(i => [i.id, i]));
const asked = new Set(R.whatIs.flatMap(w => [w.invoice, w.row, ...(w.options || [])]).filter(Boolean));
const F = { doc_type: [0, []], total: [0, []], issue_date: [0, []], due_date: [0, []], invoice_no: [0, []], registration_valid_format: [0, []], withholding: [0, []], pay_amount: [0, []], entity: [0, []], dup: [0, []] };
const cmp = (f, id, ours, truth, flagged) => { if (ours === truth) F[f][0]++; else F[f][1].push(`${id}: ${JSON.stringify(ours)} ≠ ${JSON.stringify(truth)}${flagged ? '（人に回した）' : ''}`); };
let n = 0;
// 重複の組（どちらを「元」とみなすかは、届いた順で決まるので、どちらでも正解とする）
const grp = new Map(); for (const [id, k] of Object.entries(key.invoices)) if (k.duplicate_of) { grp.set(id, k.duplicate_of); grp.set(k.duplicate_of, id); }
const same = (a, b) => a === b || grp.get(a) === b;
for (const [id, k] of Object.entries(key.invoices)) {
  const i = inv.get(id); n++; const fl = asked.has(id) || (i.problems || []).length > 0;
  const dt = { invoice: 'invoice', credit_note: 'credit_note', quote: 'quote', delivery: 'delivery', not_ours: 'not_ours' }[k.doc_type];
  cmp('doc_type', id, dt === 'not_ours' ? (i.entity == null ? 'not_ours' : i.doc_type) : i.doc_type, dt, fl);
  if (k.doc_type === 'quote' || k.doc_type === 'delivery') continue;
  cmp('total', id, i.total, k.total, fl); cmp('issue_date', id, i.issue_date, k.issue_date, fl); cmp('due_date', id, i.due_date, k.due_date, fl);
  cmp('invoice_no', id, i.invoice_no, k.invoice_no, fl); cmp('registration_valid_format', id, !!i.registration_valid_format && !(i.problems || []).some(p => /チェック/.test(p)), k.registration_valid_format, fl);
  cmp('withholding', id, i.withholding, k.withholding, fl || i.flags.includes('源泉が要るかも')); cmp('pay_amount', id, i.pay_amount, k.pay_amount, fl); cmp('entity', id, i.entity, k.entity, fl);
  const partnerSaysDup = grp.has(id) && (inv.get(grp.get(id)) || {}).duplicate_of === id;
  if (partnerSaysDup) { F.dup[0]++; } else {
  const ourDup = i.duplicate_of && same(i.duplicate_of, k.duplicate_of || grp.get(id)) ? (k.duplicate_of || null) : i.duplicate_of; if (!k.duplicate_of && i.duplicate_of && grp.get(id) === i.duplicate_of) { F.dup[0]++; } else
  cmp('dup', id, (i.duplicate_of ? ourDup : null) || (i.status === '差し替え済み' ? 'superseded' : null), k.duplicate_of || (Object.values(key.invoices).some(x => x.supersedes && Object.keys(key.invoices).find(kk => key.invoices[kk] === x) && x.supersedes === id) ? 'superseded' : null), fl);
  }
}
// 銀行の行：種類と消し込み
const out = { ok: 0, wrong: [], human: 0, silent: [] };
for (const [k, v] of Object.entries(key.bank_rows)) {
  const r = byAt.get(k); if (!r) continue;
  const m = R.matches.get(r.id), kind = R.bankKinds.get(r.id), q = R.whatIs.some(w => w.row === r.id);
  if (v.kind === 'invoice_payment') {
    if (m) { const norm = l => l.map(x => grp.has(x) && x > grp.get(x) ? grp.get(x) : x).sort().join(); const a = norm(m.invoices), b = norm(v.invoices); if (a === b) out.ok++; else if (/前回の残り/.test(m.how) && norm(m.invoices.slice(0, 1)) === b) { out.ok++; out.conv = (out.conv || []).concat(k); } else out.wrong.push(`${k} ${m.how}: [${a}] ≠ [${b}]`); }
    else if (kind && kind.kind !== 'invoice_payment') out.wrong.push(`${k} 種類を「${B.KIND_JA[kind.kind]}」にした（正：請求書の支払い）`);
    else if (q) { out.human++; (out.hk = out.hk || []).push(v.kind + "|" + (R.whatIs.find(w => w.row === r.id) || {}).kind + "|" + r.desc); } else out.silent.push(k);
  } else {
    if (m) out.wrong.push(`${k} 請求書と結んだ（正：${B.KIND_JA[v.kind]}）`);
    else if (kind && kind.kind === v.kind) out.ok++;
    else if (kind) out.wrong.push(`${k} 「${B.KIND_JA[kind.kind]}」（正：${B.KIND_JA[v.kind]}）${r.desc}`);
    else if (q) { out.human++; (out.hk = out.hk || []).push(v.kind + "|" + (R.whatIs.find(w => w.row === r.id) || {}).kind + "|" + r.desc); } else out.silent.push(`${k} ${v.kind} ${r.desc}`);
  }
}
console.log(`銀行明細の読み取り ${readOk}/${Object.keys(key.bank_rows).length}`); readBad.slice(0, 10).forEach(x => console.log('  ', x));
console.log(`残高の切れ目（データは抜けなし → 0が正）: ${gaps.length}`); gaps.slice(0, 5).forEach(g => console.log('  ', g.row, g.diff));
console.log(`請求書 ${n}枚：`); for (const [f, [ok, bad]] of Object.entries(F)) { console.log(`  ${f}: 正 ${ok} / 違う ${bad.length}（うち人に回した ${bad.filter(x => /人に回した/.test(x)).length}）`); if (process.env.V) bad.forEach(x => console.log('     ', x)); }
if (out.conv) console.log(`  （答えの決め方の違い ${out.conv.length}件：繰越の前回分の請求書も一緒に結んだ ${out.conv.join(', ')}）`);
console.log(`銀行の行 ${Object.keys(key.bank_rows).length}：正しく自動 ${out.ok} / 間違い ${out.wrong.length} / 人に回した ${out.human} / 黙って抜けた ${out.silent.length}`);
if (process.env.V) { out.wrong.forEach(x => console.log('  ×', x)); out.silent.forEach(x => console.log('  ？', x)); }
if (process.env.H) {
  const c = {}; for (const [k, v] of Object.entries(key.bank_rows)) { const r = byAt.get(k); if (r && !R.matches.get(r.id) && !R.bankKinds.get(r.id) && R.whatIs.some(w => w.row === r.id)) { c[v.kind] = (c[v.kind] || []).concat(r.desc); } }
  for (const [k, l] of Object.entries(c)) console.log(k, l.length, [...new Set(l)].slice(0, 8).join(' | '));
  console.log('請求書の質問', R.whatIs.filter(w => w.invoice).length, '件'); R.whatIs.filter(w => w.invoice).forEach(w => console.log('  ', w.invoice, w.q));
}
if (process.env.D) for (const [k, v] of Object.entries(key.bank_rows)) { const r = byAt.get(k); if (!r || v.kind !== 'invoice_payment' || R.matches.get(r.id)) continue; const w = R.whatIs.find(x => x.row === r.id); console.log(k, r.date, r.out, r.desc, '|', w && w.kind, (w && w.options || []).length, '| 正:', v.invoices.map(x => `${x}(${(inv.get(x) || {}).pay_amount},${(inv.get(x) || {}).status},${(inv.get(x) || {}).vendor})`).join(' ')); }
// S=1：人が質問に正しく答えたとして（古い順に1問ずつ）、覚えた内容で残りがどれだけ自動になるか
if (process.env.S) {
  const st = { invoices, bankRows, paySettings: R._settingsIn || { vendors, entities: ENT }, today: TODAY, payDecisions: [] };
  let answered = 0, guard = 0, R2 = R;
  const pending = () => Object.entries(key.bank_rows).map(([k, v]) => [k, v, byAt.get(k)]).filter(([k, v, r]) => r && !R2.matches.get(r.id) && !(R2.bankKinds.get(r.id) && R2.bankKinds.get(r.id).by === '人') && R2.whatIs.some(w => w.row === r.id)).sort((a, b) => a[2].date.localeCompare(b[2].date));
  while (guard++ < 300) {
    const p = pending(); if (!p.length) break;
    const [k, v, r] = p[0]; answered++;
    if (v.kind === 'invoice_payment') {
      st.payDecisions.push({ type: 'banklink', row: r.id, invoices: v.invoices });
      v.invoices.forEach(id => { const ki = key.invoices[id]; if (ki && ki.paid_by.length > 1) st.payDecisions.push({ type: 'partial', invoice: id }); });
    } else st.payDecisions.push({ type: 'bankkind', row: r.id, kind: v.kind });
    R2 = P.compute(st);
  }
  let ok = 0, bad = [];
  for (const [k, v] of Object.entries(key.bank_rows)) { const r = byAt.get(k); if (!r || v.kind !== 'invoice_payment') continue; const m = R2.matches.get(r.id); const nz = l => l.map(x => grp.has(x) && x > grp.get(x) ? grp.get(x) : x).sort().join(); if (m && nz(m.invoices) === nz(v.invoices)) ok++; else bad.push(`${k} ${m ? m.how + ' [' + m.invoices + ']' : 'なし'} ≠ [${v.invoices}]`); }
  console.log(`人が答えた質問 ${answered}問 → 請求書の支払い行 正 ${ok} / 違う ${bad.length}`); bad.forEach(x => console.log('  ×', x));
}
if (process.env.H) (out.hk || []).sort().forEach(x => console.log("  H", x));
