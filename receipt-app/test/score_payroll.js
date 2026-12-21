// 給与：別のエージェントが作った意地悪データ（dummy_payroll）を、ファイルだけ読んで計算し、正解と比べる
// 使い方：node test/score_payroll.js <dummy_payrollのフォルダ>   （V=1 で違いを全部出す）
const fs = require('fs'), path = require('path');
global.Core = require('../core.js'); const C = global.Core;
const W = require('../mod/payroll.js');
const dir = process.argv[2]; const key = JSON.parse(fs.readFileSync(path.join(dir, 'answer_key.json'), 'utf8'));
const employees = W.readEmployees(C.decode(fs.readFileSync(path.join(dir, 'employees.csv'))));
let attendance = [];
for (const f of fs.readdirSync(path.join(dir, 'attendance')).sort()) attendance = attendance.concat(W.readAttendance(C.decode(fs.readFileSync(path.join(dir, 'attendance', f))), employees, f));
const unmatched = attendance.filter(r => !r.emp);
const fields = ['include', 'worked_minutes', 'overtime_minutes', 'over60_minutes', 'night_minutes', 'holiday_minutes', 'paid_leave_days', 'absence_days', 'late_early_minutes', 'base_pay', 'overtime_pay', 'night_pay', 'holiday_pay', 'allowances_taxable', 'commute_nontaxable', 'gross', 'other_deductions', 'resident_tax'];
const ok = {}, bad = {}; fields.forEach(f => { ok[f] = 0; bad[f] = []; }); const fl = { hit: 0, miss: [], extra: [] };
for (const ym of ['2026-06', '2026-07']) {
  const R = W.compute({ employees, attendance }, ym);
  for (const r of R) {
    const k = (key[r.emp.id] || {})[ym]; if (!k) continue;
    const t = r.m.t, g = r.g;
    const ours = { include: r.include, worked_minutes: t.worked, overtime_minutes: t.over, over60_minutes: t.over60, night_minutes: t.night, holiday_minutes: t.holiday, paid_leave_days: t.paidLeave, absence_days: t.absence, late_early_minutes: t.lateEarly,
      base_pay: g.base, overtime_pay: g.over, night_pay: g.night, holiday_pay: g.holiday, allowances_taxable: g.allowTax, commute_nontaxable: g.commute, gross: g.gross, other_deductions: g.otherDeduct, resident_tax: g.resident };
    fields.forEach(f => { if (ours[f] === k[f]) ok[f]++; else bad[f].push(`${r.emp.id} ${ym}: ${ours[f]} ≠ ${k[f]}`); });
    k.flags.forEach(f => { if (r.flags.includes(f)) fl.hit++; else fl.miss.push(`${r.emp.id} ${ym} ${f}`); });
    r.flags.forEach(f => { if (!k.flags.includes(f)) fl.extra.push(`${r.emp.id} ${ym} ${f}`); });
  }
}
console.log(`従業員 ${employees.length}人 / 勤怠 ${attendance.length}行（人が分からない行 ${unmatched.length}：${[...new Set(unmatched.map(r => r.name))].join('、')}）`);
let tot = 0, totBad = 0; fields.forEach(f => { tot += ok[f]; totBad += bad[f].length; console.log(`  ${f}: 正 ${ok[f]} / 違う ${bad[f].length}`); if (process.env.V) bad[f].forEach(x => console.log('     ', x)); });
console.log(`項目 合計：正 ${tot} / 違う ${totBad}`);
console.log(`要確認の印：正解にある ${fl.hit + fl.miss.length} のうち出せた ${fl.hit} / 出せなかった ${fl.miss.length} / 余分 ${fl.extra.length}`);
if (process.env.V) { fl.miss.forEach(x => console.log('  ✕', x)); fl.extra.forEach(x => console.log('  ＋', x)); }
