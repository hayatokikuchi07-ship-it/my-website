// 給与：別のエージェントが作った意地悪データ（dummy_payroll）を、ファイルだけ読んで計算し、正解と比べる
// 使い方：node test/score_payroll.js <dummy_payrollのフォルダ>   （V=1 で違いを全部出す）
const fs = require('fs'), path = require('path');
global.Core = require('../core.js'); const C = global.Core;
const W = require('../mod/payroll.js');
const dir = process.argv[2]; const key = JSON.parse(fs.readFileSync(path.join(dir, 'answer_key.json'), 'utf8'));
const employees = W.readEmployees(C.decode(fs.readFileSync(path.join(dir, 'employees.csv'))));
let attendance = [];
for (const f of fs.readdirSync(path.join(dir, 'attendance')).sort()) attendance = attendance.concat(W.readAttendance(C.decode(fs.readFileSync(path.join(dir, 'attendance', f))), employees, f));
// 会社ごとのルール（rules.json）があれば、アプリの「設定」に入れる値として渡す（人が設定画面で入れる想定）
let payrollSettings = {};
const rp = path.join(dir, 'rules.json');
if (fs.existsSync(rp)) {
  const J = JSON.parse(fs.readFileSync(rp, 'utf8')), ms = J.monthly_staff || {}; const hm = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
  if (ms.scheduled_weekdays_py) payrollSettings.schedDow = ms.scheduled_weekdays_py.map(d => (d + 1) % 7);
  if (ms.company_holidays) payrollSettings.companyHolidays = ms.company_holidays;
  if (ms.average_monthly_hours) payrollSettings.avgMonthlyHours = ms.average_monthly_hours;
  if (ms.start) { payrollSettings.schedStart = hm(ms.start); payrollSettings.schedEnd = hm(ms.end); }
  if (J.unit_allowances) payrollSettings.unitAllowances = J.unit_allowances.map(x => x.replace(/手当$/, '')).join('|');
  if (J.minimum_wage_test_value) payrollSettings.minWage = J.minimum_wage_test_value;
  if (J.night_desk_allowance) payrollSettings.shiftAllowance = { role: J.night_desk_allowance.role_keyword, perShift: J.night_desk_allowance.per_shift, nightOnly: true };
  if (J.resident_tax && J.resident_tax.new_hire_since) payrollSettings.residentNewHireSince = J.resident_tax.new_hire_since;
}
const unmatched = attendance.filter(r => !r.emp);
const fields = ['include', 'worked_minutes', 'overtime_minutes', 'over60_minutes', 'night_minutes', 'holiday_minutes', 'paid_leave_days', 'absence_days', 'late_early_minutes', 'base_pay', 'overtime_pay', 'night_pay', 'holiday_pay', 'allowances_taxable', 'commute_nontaxable', 'gross', 'other_deductions', 'resident_tax'];
const ok = {}, bad = {}; fields.forEach(f => { ok[f] = 0; bad[f] = []; }); const fl = { hit: 0, miss: [], extra: [] };
for (const ym of [...new Set(Object.values(key).flatMap(v => Object.keys(v)))].sort()) {
  const R = W.compute({ employees, attendance, payrollSettings }, ym);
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
