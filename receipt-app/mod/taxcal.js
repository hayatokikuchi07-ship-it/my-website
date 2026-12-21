/* ④ 支払い（税金・保険料の納付）モジュール
 * 役目：「いつ・何を・いくら納めるか」の予定表を作り、銀行明細で「納めた」を確かめる。
 *       期限が休みの日なら次の平日にずらす（国税通則法10条2項：土日祝・12/29〜1/3）。
 * どの税金が対象か・納期の特例を使うか・決算月は「設定」。プログラムは日付と金額の計算だけ。
 * 参考：Gusto の給与カレンダー（締切と支給日を並べる）、freee の「税金の納付予定」。
 */
(function (root) {
  'use strict';
  const C = root.Core || (typeof require !== 'undefined' ? require('../core.js') : null);
  const T = {};
  const pad = n => String(n).padStart(2, '0');
  const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
  const dow = s => new Date(s + 'T00:00:00Z').getUTCDay();
  const addDays = (s, n) => new Date(Date.parse(s + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const addMonths = (y, m, k) => { m += k; while (m > 12) { m -= 12; y++; } while (m < 1) { m += 12; y--; } return [y, m]; };

  /* ---------- 祝日（法律の決まりから計算。2020年以降） ---------- */
  const nthMon = (y, m, n) => { const first = dow(iso(y, m, 1)); const d = 1 + ((8 - first) % 7) + (n - 1) * 7; return iso(y, m, d); };
  const cache = {};
  T.holidays = y => {
    if (cache[y]) return cache[y];
    const h = new Map();
    const add = (d, n) => h.set(d, n);
    add(iso(y, 1, 1), '元日'); add(nthMon(y, 1, 2), '成人の日'); add(iso(y, 2, 11), '建国記念の日'); add(iso(y, 2, 23), '天皇誕生日');
    add(iso(y, 3, Math.floor(20.8431 + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4))), '春分の日');
    add(iso(y, 4, 29), '昭和の日'); add(iso(y, 5, 3), '憲法記念日'); add(iso(y, 5, 4), 'みどりの日'); add(iso(y, 5, 5), 'こどもの日');
    add(nthMon(y, 7, 3), '海の日'); add(iso(y, 8, 11), '山の日'); add(nthMon(y, 9, 3), '敬老の日');
    add(iso(y, 9, Math.floor(23.2488 + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4))), '秋分の日');
    add(nthMon(y, 10, 2), 'スポーツの日'); add(iso(y, 11, 3), '文化の日'); add(iso(y, 11, 23), '勤労感謝の日');
    // 振替休日：日曜の祝日 → 次の祝日でない日
    [...h.keys()].sort().forEach(d => { if (dow(d) === 0) { let x = addDays(d, 1); while (h.has(x)) x = addDays(x, 1); h.set(x, '振替休日'); } });
    // 国民の休日：祝日に挟まれた平日
    [...h.keys()].sort().forEach(d => { const x = addDays(d, 2); const mid = addDays(d, 1); if (h.has(x) && !h.has(mid) && dow(mid) !== 0) h.set(mid, '国民の休日'); });
    return (cache[y] = h);
  };
  T.isOff = (s, extra) => {
    const y = +s.slice(0, 4), md = s.slice(5);
    if (dow(s) === 0 || dow(s) === 6) return true;
    if (T.holidays(y).has(s)) return true;
    if (md >= '12-29' || md <= '01-03') return true;
    return !!(extra && extra.includes(s));
  };
  // 期限が休みなら、次の平日
  T.nextBiz = (s, extra) => { let x = s; while (T.isOff(x, extra)) x = addDays(x, 1); return x; };
  // 振込の取組日など「前の平日」に寄せるとき
  T.prevBiz = (s, extra) => { let x = s; while (T.isOff(x, extra)) x = addDays(x, -1); return x; };

  /* ---------- 設定（全部、画面から変えられる） ---------- */
  T.defaultSettings = () => ({
    entities: [
      { name: '合同会社', fyEndMonth: 3, prevCorpTax: null, prevConsTax: null, consTaxpayer: true, firstYear: false },
      { name: '一般社団法人', fyEndMonth: 3, prevCorpTax: null, prevConsTax: null, consTaxpayer: false, firstYear: false }
    ],
    gensenSpecial: false,        // 源泉所得税の納期の特例（承認を受けているか）
    residentSpecial: false,      // 住民税の納期の特例
    laborSplit: false,           // 労働保険の分割（3回）
    shakaiDebitDay: 'end',       // 社会保険料の引き落とし日（月末）
    depreciable: true,           // 償却資産の申告をするか
    extraOff: [],                // 銀行の休みなどを足す
    manual: [],                  // 手で足す予定 {name, due, amount, entity}
    accountEntity: {},           // どの口座がどの法人のものか {口座の名前: 法人}（法人が2つあると、税金の出金がどちらの分か口座で見分ける）
    // 銀行明細の摘要で、どの税金かを見分ける言葉（銀行・自治体で書き方が違うので設定。全角/半角は気にしない）
    words: { gensen: 'ゲンセン|ショトクゼイ|源泉|所得税|ゾウセイ', gensen_fee: 'ゲンセン|ショトクゼイ|源泉|所得税', resident: 'ジユウミン|ジュウミン|住民税|トクベツチヨウシユウ|特別徴収',
      shakai: 'ネンキン|年金|ケンポ|健保|シヤカイホケン|社会保険|トクベツカイケイ', labor: 'ロウドウホケン|労働保険|ロウホ', corp: 'ホウジン|法人|ジギヨウ|事業税|コクゼイ|国税', cons: 'シヨウヒ|消費税|コクゼイ|国税', corp_mid: 'ホウジン|法人|コクゼイ|国税', cons_mid: 'シヨウヒ|消費税|コクゼイ|国税' }
  });

  /* ---------- 予定表を作る ---------- */
  // from〜to の期間の予定。amounts は給与・支払いモジュールの結果から：
  //   gensenByMonth: {'2026-06': {salary: 円, fee: 円}}  （支払った月ごと。fee＝報酬など納期の特例が使えないもの）
  //   residentByMonth: {'2026-06': 円}  shakaiByMonth: {'2026-06': 円（本人＋会社）}
  T.schedule = (S, from, to, amounts) => {
    S = Object.assign(T.defaultSettings(), S || {}); amounts = amounts || {};
    const items = [];
    const push = (o) => { o.due = T.nextBiz(o.rawDue, S.extraOff); o.moved = o.due !== o.rawDue; if (o.due >= from && o.due <= to) items.push(o); };
    const y0 = +from.slice(0, 4) - 1, y1 = +to.slice(0, 4) + 1;
    const g = amounts.gensenByMonth || {}, r = amounts.residentByMonth || {}, sh = amounts.shakaiByMonth || {};
    for (let y = y0; y <= y1; y++) for (let m = 1; m <= 12; m++) {
      const ym = `${y}-${pad(m)}`; const [ny, nm] = addMonths(y, m, 1);
      const gm = g[ym] || {};
      // 源泉所得税
      if (S.gensenSpecial) {
        if (gm.fee) push({ kind: 'gensen_fee', name: `源泉所得税（報酬など・${m}月払い分）`, rawDue: iso(ny, nm, 10), amount: gm.fee, basis: '翌月10日（報酬は納期の特例が使えない）' });
      } else if (gm.salary || gm.fee || !Object.keys(g).length) {
        push({ kind: 'gensen', name: `源泉所得税（${m}月払い分）`, rawDue: iso(ny, nm, 10), amount: (gm.salary || 0) + (gm.fee || 0) || null, basis: '支払った月の翌月10日' });
      }
      // 住民税（特別徴収）
      if (!S.residentSpecial && (r[ym] || !Object.keys(r).length)) push({ kind: 'resident', name: `住民税 特別徴収（${m}月分）`, rawDue: iso(ny, nm, 10), amount: r[ym] || null, basis: '翌月10日' });
      // 社会保険料（前月分を月末に引き落とし）
      const [py, pm] = addMonths(y, m, -1); const pym = `${py}-${pad(pm)}`;
      if (sh[pym] || !Object.keys(sh).length) push({ kind: 'shakai', name: `社会保険料（${pm}月分）`, rawDue: iso(y, m, lastDay(y, m)), amount: sh[pym] || null, basis: '前月分を月末に口座から引き落とし', debit: true });
    }
    for (let y = y0; y <= y1; y++) {
      if (S.gensenSpecial) {
        const h1 = sumMonths(g, y, 1, 6, 'salary'), h2 = sumMonths(g, y - 1, 7, 12, 'salary');
        push({ kind: 'gensen', name: `源泉所得税 納期の特例（${y}年1〜6月分）`, rawDue: iso(y, 7, 10), amount: h1 || null, basis: '1〜6月分は7/10' });
        push({ kind: 'gensen', name: `源泉所得税 納期の特例（${y - 1}年7〜12月分）`, rawDue: iso(y, 1, 20), amount: h2 || null, basis: '7〜12月分は1/20' });
      }
      if (S.residentSpecial) {
        push({ kind: 'resident', name: `住民税 納期の特例（${y - 1}年12月〜${y}年5月分）`, rawDue: iso(y, 6, 10), amount: sumMonths2(r, y - 1, 12, y, 5) || null, basis: '6/10（要確認）' });
        push({ kind: 'resident', name: `住民税 納期の特例（${y}年6〜11月分）`, rawDue: iso(y, 12, 10), amount: sumMonths2(r, y, 6, y, 11) || null, basis: '12/10（要確認）' });
      }
      // 労働保険 年度更新
      if (S.laborSplit) { push({ kind: 'labor', name: `労働保険 年度更新（1回目）`, rawDue: iso(y, 7, 10), amount: null, basis: '7/10' }); push({ kind: 'labor', name: `労働保険（2回目）`, rawDue: iso(y, 10, 31), amount: null, basis: '10/31' }); push({ kind: 'labor', name: `労働保険（3回目）`, rawDue: iso(y, 1, 31), amount: null, basis: '1/31' }); }
      else push({ kind: 'labor', name: `労働保険 年度更新`, rawDue: iso(y, 7, 10), amount: null, basis: '6/1〜7/10' });
      if (S.depreciable) push({ kind: 'depreciable', name: '償却資産の申告（市区町村）', rawDue: iso(y, 1, 31), amount: null, basis: '1/31（申告。納付は市区町村の通知で）' });
      // 法人ごと：確定・中間
      for (const e of S.entities) {
        const fe = e.fyEndMonth; const [dy, dm] = addMonths(y, fe, 2);
        push({ kind: 'corp', entity: e.name, name: `${e.name}：法人税・住民税・事業税（${y}年${fe}月決算）`, rawDue: iso(dy, dm, lastDay(dy, dm)), amount: null, basis: '決算から2か月以内（住民税の均等割は赤字でもかかる）' });
        if (e.consTaxpayer) push({ kind: 'cons', entity: e.name, name: `${e.name}：消費税（${y}年${fe}月決算）`, rawDue: iso(dy, dm, lastDay(dy, dm)), amount: null, basis: '決算から2か月以内' });
        // 中間：前の年度の税額が決まりを超えたら（設定に前年度の額を入れると出る）
        const [sy, sm] = addMonths(y, fe, -11); // 事業年度の始まり
        const [h6y, h6m] = addMonths(sy, sm, 5); const [iy, im] = addMonths(h6y, h6m, 2);
        if (!e.firstYear && e.prevCorpTax != null && e.prevCorpTax > 200000) push({ kind: 'corp_mid', entity: e.name, name: `${e.name}：法人税の中間申告`, rawDue: iso(iy, im, lastDay(iy, im)), amount: Math.floor(e.prevCorpTax / 2), basis: '前年度の法人税が20万円超（前年度の半分が目安）' });
        if (e.consTaxpayer && e.prevConsTax != null) {
          const n = e.prevConsTax <= 480000 ? 0 : e.prevConsTax <= 4000000 ? 1 : e.prevConsTax <= 48000000 ? 3 : 11;
          const step = n ? 12 / (n + 1) : 0;
          for (let k = 1; k <= n; k++) { const [py2, pm2] = addMonths(sy, sm, Math.round(step * k) - 1); const [qy, qm] = addMonths(py2, pm2, 2); push({ kind: 'cons_mid', entity: e.name, name: `${e.name}：消費税の中間申告（${k}/${n}）`, rawDue: iso(qy, qm, lastDay(qy, qm)), amount: Math.floor(e.prevConsTax / (n + 1)), basis: `前年度の消費税（国税）${e.prevConsTax.toLocaleString()}円 → 年${n}回` }); }
        }
      }
    }
    (S.manual || []).forEach(x => push({ kind: 'manual', name: x.name, rawDue: x.due, amount: x.amount || null, entity: x.entity, basis: '手で追加' }));
    const seen = new Set();
    return items.filter(x => { const k = x.kind + x.name + x.due; if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => a.due.localeCompare(b.due) || a.name.localeCompare(b.name));
  };
  const sumMonths = (g, y, a, b, key) => { let s = 0; for (let m = a; m <= b; m++) s += ((g[`${y}-${pad(m)}`] || {})[key] || 0); return s; };
  const sumMonths2 = (r, y1, m1, y2, m2) => { let s = 0, y = y1, m = m1; while (y < y2 || (y === y2 && m <= m2)) { s += r[`${y}-${pad(m)}`] || 0; [y, m] = addMonths(y, m, 1); } return s; };

  /* ---------- 銀行明細で「納めた」を確かめる ---------- */
  // 税金・社会保険の出金（種類の候補 tax / social_insurance）と、期限の前後で金額が合うものを結ぶ。
  // 金額が分からない予定は、期限の前後に税金の出金があれば「たぶんこれ」で人に聞く。
  T.reconcile = (items, bankRows, kinds, today, S, decisions) => {
    const D = decisions || [];
    const lastRow = bankRows.map(r => r.date).sort().pop() || null;
    const used = new Set(), usedBy = new Map(); const ask = []; const acct = (S && S.accountEntity) || {}; const words = (S && S.words) || T.defaultSettings().words;
    const named = (r, kind) => words[kind] && new RegExp(words[kind]).test(C.nfkc(r.desc || '').replace(/\s/g, ''));
    const taxRows = bankRows.filter(r => r.out > 0 && kinds && kinds.get(r.id) && /tax|social_insurance/.test(kinds.get(r.id).kind));
    // 人が「これで納めた」と答えたもの（同じ予定に何回分でも）
    items.forEach(it => { const key = it.kind + '|' + it.due + '|' + it.name; const ids = D.filter(x => x.type === 'taxpaid' && x.item === key).map(x => x.row); if (ids.length) { ids.forEach(id => used.add(id)); it.paid = { row: ids[0], rows: ids, how: '人' }; it.paidAmount = ids.reduce((a, id) => a + ((bankRows.find(r => r.id === id) || {}).out || 0), 0); } });
    items.forEach(it => {
      if (it.paid) return;
      const want = /shakai|labor/.test(it.kind) ? 'social_insurance' : 'tax';
      const near = taxRows.filter(r => !used.has(r.id) && kinds.get(r.id).kind === want && C.days(r.date, it.due) <= 5 && C.days(r.date, it.due) >= -40);
      const exact = it.amount != null ? near.filter(r => r.out === it.amount) : [];
      if (exact.length) { used.add(exact[0].id); it.paid = { row: exact[0].id, how: '金額・期限' }; return; }
      // 額が通知で決まるもの（住民税・社会保険・法人税など）：期限の近くに、その税金の名前の出金が1つだけ → それで納めた
      const byName0 = (/corp|cons/.test(it.kind) ? taxRows.filter(r => kinds.get(r.id).kind === want && C.days(r.date, it.due) <= 5 && C.days(r.date, it.due) >= -40 && (!usedBy.has(r.id) || usedBy.get(r.id) === it.entity) && (!acct[r.bank] || acct[r.bank] === it.entity)) : near).filter(r => named(r, it.kind));
      // 毎月の税金は、前の月の納付も窓に入る → 期限にいちばん近いものだけにする（近いものが1つで、次が20日以上離れているとき）
      const dd = r => Math.abs(C.days(r.date, it.due)); byName0.sort((a, b) => dd(a) - dd(b));
      const byName = !/corp|cons/.test(it.kind) && byName0.length > 1 && dd(byName0[0]) <= 10 && dd(byName0[1]) >= 20 ? [byName0[0]] : byName0;
      // 法人が2つあって同じ日が期限：口座の持ち主が設定されていなければ、どちらの分か決められない → 人に聞く
      const twin = /corp|cons/.test(it.kind) && items.some(o => o !== it && o.kind === it.kind && o.due === it.due && o.entity !== it.entity) && byName.some(r => !acct[r.bank]);
      if (twin && byName.length) { it.maybe = byName.map(r => r.id); it.whichEntity = true; return; }
      if (it.amount == null && byName.length === 1 || (/corp|cons/.test(it.kind) && it.amount == null && byName.length)) {
        const ids = /corp|cons/.test(it.kind) ? byName.map(r => r.id) : [byName[0].id]; ids.forEach(id => { used.add(id); usedBy.set(id, it.entity); });
        it.paid = { row: ids[0], rows: ids, how: ids.length > 1 ? `期限・名前（${ids.length}回に分けて）` : '期限・名前' }; it.paidAmount = byName.reduce((a, r) => a + r.out, 0); return;
      }
      // 源泉：給与を確定する前は、報酬の分しか額が分からない → 名前の合う出金が1つで、その額以上なら納付済み（額は出金の額）
      if (it.kind === 'gensen' && it.amount != null && byName.length === 1 && byName[0].out >= it.amount) { used.add(byName[0].id); it.paid = { row: byName[0].id, rows: [byName[0].id], how: '期限・名前（給与分を含む額）' }; it.paidAmount = byName[0].out; return; }
      if (near.length && it.amount == null) { it.maybe = near.map(r => r.id); }
      if (near.length && it.amount != null) { it.maybe = near.map(r => r.id); it.diff = near.map(r => r.out - it.amount); }
    });
    items.forEach(it => {
      if (it.paid) it.status = '納付済み';
      // 銀行明細がまだその日まで無いなら「期限切れ」ではなく「明細待ち」（あわてさせない）
      else if (it.due < today) it.status = it.maybe ? '納めたか確認' : (lastRow && it.due > lastRow ? '明細待ち' : '期限切れ');
      else { const d = C.days(it.due, today); it.status = d <= 7 ? 'もうすぐ' : '予定'; }
      if (it.maybe && !it.paid) ask.push({ kind: 'taxPaid', item: it.kind + '|' + it.due + '|' + it.name, options: it.maybe, q: it.whichEntity ? `「${it.name}」の納付はどれですか？（法人が2つあり、口座から見分けられません。設定で口座の持ち主を入れると、次からは自動になります）` : `「${it.name}」はこの出金で納めましたか？` });
    });
    // 税金の出金なのに、どの予定にも当たらないもの
    // 銀行が利息から引いた税（リソクゼイ）は納付ではないので聞かない
    taxRows.filter(r => !used.has(r.id) && !items.some(it => (it.maybe || []).includes(r.id)) && !/リソク|リシ|利息|利子/.test(C.nfkc(r.desc || '')) && !D.some(x => x.type === 'taxok' && x.row === r.id)).forEach(r => ask.push({ kind: 'taxUnknown', row: r.id, q: '税金・保険料の出金ですが、予定表にありません。何の納付ですか？' }));
    return { items, ask };
  };

  root.TaxCal = T;
  if (typeof module !== 'undefined') module.exports = T;
})(typeof window !== 'undefined' ? window : globalThis);
