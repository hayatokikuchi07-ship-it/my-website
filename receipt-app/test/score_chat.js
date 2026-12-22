// 別エージェントが作ったチャットのダミー（test/dummy_chat）で採点する
// node test/score_chat.js [フォルダ]
const fs = require('fs'), path = require('path');
const C = require('../core.js'), Ch = require('../mod/chat.js');
const dir = process.argv[2] || path.join(__dirname, 'dummy_chat');
const msgs = JSON.parse(fs.readFileSync(path.join(dir, 'messages.json'), 'utf8'));
const exp = JSON.parse(fs.readFileSync(path.join(dir, 'expected.json'), 'utf8'));
const S = { settings: C.defaultSettings(), cardRows: [], platform: [], receipts: [], decisions: [], overrides: {}, history: [] };
const out = Ch.apply(S, msgs, C);
const R = C.compute(S);
const by = new Map(S.chat.log.map(m => [m.id, m]));
// 何通かに分けて送った「文字だけの支払い」は、どの通の id でも同じ1件を指す
const rec = id => S.receipts.find(r => r.chat === id) || S.receipts.find(r => r.textOnly && (r.memoFrom || []).includes(id));
const humanOf = id => (S.chat.human || []).filter(h => h.id === id);
const arr = x => x == null ? [] : Array.isArray(x) ? x : [x];
const res = [];
for (const e of exp) {
  const m = by.get(e.id), r = m && m.res || {}; let ok = false, got = r.act || '-';
  switch (e.action) {
    case 'new_receipt': { const x = rec(e.id); ok = !!x && !(e.memo && !x.memo); got += x ? ` memo=${x.memo || '（空）'}` : ''; break; }
    case 'memo_for': ok = arr(e.target).every(t => { const x = rec(t); return x && (x.memoFrom || []).includes(e.id); }); got += ' →' + arr(r.target).join(','); break;
    case 'no_receipt_expense': { const x = rec(e.id); ok = !!x && x.textOnly && x.manual.total === e.amount && x.manual.date === e.date && (!e.method || (e.method === '現金' ? x.manual.cash : x.manual.card)); got += x ? ` ${x.manual.date} ${x.manual.total} ${x.manual.cash ? '現金' : x.manual.card ? 'カード' : ''}` : ''; break; }
    case 'answer': ok = e.also === 'new_receipt' ? !!rec(e.id) : arr(e.q_n).every(n => (r.n || []).includes(n)); got += ' n=' + (r.n || []).join(','); break;
    case 'ignore': ok = !rec(e.id) && !out.replies.some(x => false) && !['noreceipt', 'memo', 'correction'].includes(r.act); break;
    // 写真なら「確認」の画面（読めない等）に出ていればよい
    case 'needs_human': ok = humanOf(e.id).length > 0 || (!!rec(e.id) && R.whatIs.some(w => w.receipt === rec(e.id).id)); break;
    case 'correction': ok = humanOf(e.id).some(h => h.kind === 'correction' && h.target === e.target); got += ' →' + (r.target || ''); break;
    case 'duplicate_of': { const x = rec(e.id), y = rec(e.target); ok = !!x && !!y && (R.suspect.get(x.id) === y.id || R.suspect.get(y.id) === x.id || R.whatIs.some(w => w.kind === 'dup' && w.receipt === x.id)); break; }
  }
  // 二重計上の罠：あとから来たレシートが、先の「文字だけ」と1件になっているか
  if (e.links_to) { const t = rec(e.links_to); ok = ok && t && t.mergedInto === (rec(e.id) || {}).id; }
  res.push({ id: e.id, want: e.action, ok, got, note: (e.note || '').slice(0, 40) });
}
const bad = res.filter(x => !x.ok);
bad.forEach(x => console.log('✗', x.id, x.want, '|', x.got, '|', x.note));
const byAct = {}; res.forEach(x => { const k = x.want; byAct[k] = byAct[k] || [0, 0]; byAct[k][1]++; if (x.ok) byAct[k][0]++; });
console.log(JSON.stringify({ ok: res.length - bad.length, of: res.length, byAct, human: (S.chat.human || []).length, receipts: S.receipts.length }));
