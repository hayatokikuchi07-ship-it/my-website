// 払う（請求書・銀行・給与）のデモ用データを作る：node test/make_demo_pay.js <dummy_pay> <dummy_payroll>
// どちらも別のAIが、こちらの仕組みを見ずに作った架空のデータ
const fs = require('fs'), path = require('path'); const C = require('../core.js');
const [dp, dw] = process.argv.slice(2); const rd = p => C.decode(fs.readFileSync(p));
const D = {
  entities: [{ name: '合同会社', words: ['合同会社アルプス山荘', '(同)アルプス山荘', 'アルプス山荘'] }, { name: '一般社団法人', words: ['一般社団法人', '(一社)', '山岳文化協会'] }],
  vendors: rd(path.join(dp, 'vendors.csv')),
  invoices: fs.readdirSync(path.join(dp, 'invoices')).sort().map(f => ({ file: f, text: rd(path.join(dp, 'invoices', f)) })),
  banks: fs.readdirSync(path.join(dp, 'bank')).sort().map(f => ({ name: f.replace(/\.csv$/, ''), file: f, text: rd(path.join(dp, 'bank', f)) })),
  employees: rd(path.join(dw, 'employees.csv')),
  attendance: fs.readdirSync(path.join(dw, 'attendance')).sort().map(f => ({ file: f, text: rd(path.join(dw, 'attendance', f)) }))
};
fs.writeFileSync(path.join(__dirname, '../demo-pay.js'), '/* 払うのデモ用データ：別のAIエージェントが、この仕組みを見ずに作った架空のデータ */\nwindow.DEMO_PAY=' + JSON.stringify(D) + ';\n');
console.log('ok', D.invoices.length, D.banks.length, D.attendance.length);
