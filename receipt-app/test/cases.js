// 現場で起きそうなこと（プレモーテムで洗い出したもの）の動きを確かめる。採点用ではなく、動きの確認用
const C = require('../core.js');
const base = () => ({ settings: C.defaultSettings(), cardRows: [], platform: [], receipts: [], decisions: [], overrides: {} });
const row = (id, date, payee, amount) => ({ id, card: 'カードA', date, payee, amount });
const out = {};
// 1. Suica へのチャージ：人が「チャージ」と答えたら、これ何？から消え、証拠なしの印も付かず、経費の科目にならない
let st = base(); st.cardRows = [row('c1', '2026-12-01', 'ﾓﾊﾞｲﾙSuica', 5000)];
let r = C.compute(st); out.chargeBefore = r.whatIs.map(w => w.kind).join();
st.decisions.push({ type: 'transfer', row: 'c1' }); r = C.compute(st);
out.chargeAfter = { whatIs: r.whatIs.length, flags: r.tx[0].flags.join(), category: r.tx[0].category, entry: C.toEntries(r.tx[0], st.settings).map(e => `${e.debit}/${e.credit}/${e.rate}`).join() };
// 2. ルールで「チャージ」にしたお店は、次から聞かれない
st = base(); st.settings.rules.push({ word: 'Suica', transfer: true }); st.cardRows = [row('c1', '2026-12-01', 'ﾓﾊﾞｲﾙSuica', 5000)];
out.chargeRule = C.compute(st).whatIs.length;
// 3. ガソリン：レシート 6,050円、カード明細 6,000円（仮の金額のまま）→ 自動では結ばない。候補としては出る
st = base(); st.cardRows = [row('c1', '2026-12-02', 'ENEOS', 6000)];
st.receipts = [{ id: 'r1', text: 'ENEOS 白馬SS\n2026/12/02\nレギュラー 35.2L\n合計 ¥6,050\nクレジット ¥6,050', uploaded_at: '2026-12-02T10:00' }];
r = C.compute(st); out.gasFlags = r.tx.map(t => t.flags.includes('二重かも')).join(); out.gas = { autoLinked: r.links.size, whatIs: r.whatIs.map(w => w.kind).join(), near: C.nearCandidates(st.cardRows, 6050, '2026-12-02', new Set()).map(x => x.amount).join() };
// 4. 電子マネーで払ったレシート：相手の科目が電子マネーになる
st = base(); st.receipts = [{ id: 'r1', text: 'ローソン\n2026/12/03\nコーヒー ¥150\n合計 ¥150', uploaded_at: '2026-12-03T09:00' }];
st.decisions.push({ type: 'method', receipt: 'r1', method: '電子マネー・QR' }); r = C.compute(st);
out.emoney = C.toEntries(r.tx[0], st.settings).map(e => e.credit).join();
console.log(JSON.stringify(out, null, 1));
const ok = out.chargeAfter.whatIs === 0 && !out.chargeAfter.flags.includes('証拠なし') && out.chargeRule === 0 && out.gas.autoLinked === 0 && out.gas.near === '6000' && out.emoney === '電子マネー' && out.gasFlags === 'true,true';
console.log(ok ? 'OK' : 'NG'); process.exit(ok ? 0 : 1);
