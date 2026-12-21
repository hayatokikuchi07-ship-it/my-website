// 支払い・給与・税金・銀行モジュールの決まりごとのテスト（node test/modules.js）
const assert = require('assert');
const B = require('../mod/bank.js'), P = require('../mod/pay.js'), T = require('../mod/taxcal.js'), W = require('../mod/payroll.js');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };

// 祝日（2026年の実際の暦）
const h = T.holidays(2026);
['2026-01-12', '2026-03-20', '2026-05-06', '2026-07-20', '2026-09-21', '2026-09-22', '2026-09-23', '2026-10-12'].forEach(d => ok(h.has(d), '祝日 ' + d));
ok(T.nextBiz('2026-05-10') === '2026-05-11', '日曜→月曜');
ok(T.nextBiz('2027-01-10') === '2027-01-12', '日曜＋成人の日→火曜');
ok(T.nextBiz('2026-12-31') === '2027-01-04', '年末年始');

// 全銀：各行120文字・カナは半角大文字
const z = P.zengin({ name: 'やまのいえ', bank: '0005', branch: '123', number: '1234567' }, '2026-05-29', [{ bank: '0009', branch: '001', number: '7654321', name: 'カ)ヤマダショウテン', amount: 65800 }]);
z.text.split('\r\n').filter(Boolean).forEach(l => ok(l.length === 120, '全銀 120文字'));
ok(P.zenginKana('ショウテン') === 'ｼﾖｳﾃﾝ', '小さい字は大きく');

// 源泉（報酬）
ok(P.withholding(100000) === 10210, '10.21%');
ok(P.withholding(1500000) === 102100 + 102100, '100万円超は20.42%');

// 請求書の読み取り
const inv = P.readInvoice('請 求 書\n合同会社山の家 御中\n請求日 2026年4月30日\n請求書番号 INV-0425\n株式会社 ヤマダ商店\n登録番号 T1234567890123\n10%対象 50,000 消費税 5,000\nご請求金額 ¥65,800\nお支払期限 翌月末');
ok(inv.total === 65800 && inv.due_date === '2026-05-31' && inv.invoice_no === 'INV-0425' && inv.registration_no === 'T1234567890123', '請求書');
ok(P.readInvoice('御見積書\n合計 10,000円').doc_type === 'quote', '見積書は払わない');

// 銀行：入出金が1列の形・2桁年
const b = B.readBankCsv('取引日,入出金(円),取引後残高(円),入出金内容\nR8.04.03,-3000,10000,ATM\n20260404,5000,15000,ﾌﾘｺﾐ ｽﾄﾗｲﾌﾟ', 'net', 'b.csv').rows;
ok(b[0].out === 3000 && b[1].in === 5000 && b[0].date === '2026-04-03', '入出金1列');
ok(B.checkBalance(b).length === 0, '残高が続いている');
ok(B.checkBalance([b[0], { ...b[1], balance: 99999 }]).length === 1, '残高が飛んだら知らせる');

// 給与：日またぎ・深夜・休日・打刻もれ
const emp = { id: 'e', name: 'x', type: 'パート', basis: 'hourly', hourly: 1200 };
const r = W.compute({ employees: [emp], attendance: [
  { emp: 'e', date: '2026-06-02', start: '22:00', end: '2:00' },
  { emp: 'e', date: '2026-06-07', start: '8:00', end: '17:00', breakMin: 60 },
  { emp: 'e', date: '2026-06-08', start: '8:00', end: '' }] }, '2026-06')[0];
ok(r.m.t.night === 240 && r.m.t.holiday === 480 && r.m.t.workDays === 2, '深夜・休日');
ok(r.ask.some(a => /退勤/.test(a)), '打刻もれは人に聞く');
ok(W.time('17:3O') === 1050 && W.time('翌2:00') === 1560 && W.time('26:00') === 1560, '時刻の読み');
ok(W.gross({ type: '業務委託' }, r.m).excluded, '業務委託は給与に入れない');

console.log(`ok ${n}`);
