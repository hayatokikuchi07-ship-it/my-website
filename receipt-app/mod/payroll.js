/* 給与モジュール：勤怠 → 時間の集計 → 総支給 → 控除 → 差引支給 → 明細・振込データ
 * 画面なし・同じ入力なら同じ結果。
 * 料率・税額表・割増率・端数の決まりは全部「設定」（いつから使うか付き）。毎年変わるため、プログラムに書き込まない。
 * 参考：MF給与（料率に適用開始日を付けて持つ・確定した月は古い料率のまま）、弥生給与（住民税は6月と7月以降を別に持つ）、
 *       厚労省 基発150号（端数：50銭未満切捨て・以上切上げ。毎日の時間は切り捨てない）。
 * 判断が要るもの（打刻もれ・休憩なし・業務委託かどうか）は計算せずに「確認して」を出す。
 */
(function (root) {
  'use strict';
  const C = root.Core || (typeof require !== 'undefined' ? require('../core.js') : null);
  const W = {};
  const nf = s => C.nfkc(s == null ? '' : s).trim();
  const pad = n => String(n).padStart(2, '0');
  const yen50 = x => { const f = Math.floor(x); return x - f >= 0.5 ? f + 1 : f; };      // 50銭以上切上げ（基発150号）
  const yenIns = x => { const f = Math.floor(x); return x - f > 0.5 ? f + 1 : f; };      // 50銭以下切捨て・50銭超切上げ（保険料の本人分）

  /* ---------- 設定 ---------- */
  W.defaultSettings = () => ({
    dailyMin: 480,              // 1日の法定（所定）時間（分）
    weeklyMin: null,            // 週40時間の判定をするなら 2400（日曜はじまり）。null で日ごとだけ
    weekStart: 0,
    legalHoliday: 0,            // 法定休日の曜日（0=日）
    rates: { over: 25, night: 25, holiday: 35, over60: 50 },
    nightFrom: 22 * 60, nightTo: 5 * 60,
    breakRule: 'flag',          // 休憩の記録がないとき：'flag'（人に聞く・計算は記録どおり）/'law'（6時間超45分・8時間超60分を引く）
    roundMonthly: false,        // 月の時間外などの合計を30分単位で丸めるか（基発150号で認められている）
    prorate: 'calendar',        // 月給の日割り：'calendar'（暦日）/'scheduled'（所定日数）
    scheduledDays: 22,
    commuteLimit: 150000,       // 通勤手当の非課税の上限（月）
    // 料率（いつから使うか付き）。値は2026年度の東京の例。都道府県・健保組合に合わせて書き換える（要確認）
    insurance: [
      { from: '2026-03', health: 9.85, care: 1.62, child: 0.23, pension: 18.3, employment: 0.5, note: '協会けんぽ東京 令和8年3月分〜／雇用保険 令和8年度 一般の事業（本人分）' }
    ],
    // 源泉所得税（電算機計算の特例。甲欄だけ）。令和8年分の値（要原典確認）。令和9年分は値が変わる
    withholding: [
      { from: '2026-01', depBase: 31667,
        empDed: [[158333, 0, 54167], [299999, 30, 6667], [549999, 20, 36667], [708330, 10, 91667], [Infinity, 0, 162500]],
        basicDed: [[2120833, 48334], [2162499, 40000], [2204166, 26667], [2245833, 13334], [Infinity, 0]],
        tax: [[162500, 5.105, 0], [275000, 10.21, 8296], [579166, 20.42, 36374], [750000, 23.483, 54113], [1500000, 33.693, 130688], [3333333, 40.84, 237893], [Infinity, 45.945, 408061]],
        note: '要原典確認（国税庁「電算機計算の特例」）' }
    ]
  });
  const pick = (list, ym) => list.filter(x => x.from <= ym).sort((a, b) => b.from.localeCompare(a.from))[0] || null;

  /* ---------- 時刻 ---------- */
  // "5:30" "21:00" "17:3O" "翌2:00" "26:00" "2:00(翌)" "0530" → 分（翌日は +1440）
  W.time = (s, prevMin) => {
    let t = C.fixOcr(nf(s)).replace(/[時]/g, ':').replace(/分/g, '').replace(/：/g, ':');
    if (!t || /^[-–—]$/.test(t)) return null;
    let next = /翌|\+1|next/i.test(t); t = t.replace(/翌日?|\(翌\)|\+1|next/gi, '').trim();
    let m = t.match(/^(\d{1,2}):(\d{1,2})(?::\d{2})?$/) || t.match(/^(\d{1,2})(\d{2})$/) || t.match(/^(\d{1,2})$/);
    if (!m) { const d = t.match(/(\d{1,2}):(\d{2})/); if (!d) return null; m = d; }
    let v = +m[1] * 60 + (m[2] != null ? +m[2] : 0);
    if (next) v += 1440;
    return v;
  };
  const night = (a, b, S) => { // [a,b) 分（0=当日0時、1440以上は翌日）
    let n = 0; for (let base = -1440; base <= 2880; base += 1440) { const s = base + S.nightFrom, e = base + 1440 + S.nightTo; n += Math.max(0, Math.min(b, e) - Math.max(a, s)); } return n;
  };
  const dowOf = d => new Date(d + 'T00:00:00Z').getUTCDay();
  const addDay = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10);

  /* ---------- 1日の勤怠 → 分 ---------- */
  // rec: {emp, date, start, end, breakMin|null, kind:'work'|'paid_leave'|'absence'|'off', job, src}
  W.day = (rec, S) => {
    const r = { date: rec.date, worked: 0, night: 0, flags: [], job: rec.job || '' };
    if (rec.kind && rec.kind !== 'work') return Object.assign(r, { kind: rec.kind });
    let a = W.time(rec.start), b = W.time(rec.end);
    if (a == null && b == null) return Object.assign(r, { kind: 'off' });
    if (a == null) { r.flags.push('missing_clock_in'); return r; }
    if (b == null) { r.flags.push('missing_clock_out'); return r; }
    if (b <= a) b += 1440;                                   // 日をまたぐ（22:00→2:00）
    if (b - a > 20 * 60) { r.flags.push('too_long'); }
    let br = rec.breakMin;
    const span = b - a;
    if (br == null || br === '') {
      if (span > 360) { r.flags.push('break_not_recorded'); br = S.breakRule === 'law' ? (span > 480 + 60 ? 60 : span > 360 + 45 ? 45 : 0) : 0; }
      else br = 0;
    }
    r.start = a; r.end = b; r.breakMin = +br;
    r.worked = Math.max(0, span - br);
    // 休憩の時間帯は分からないので、深夜は「深夜帯の長さ − 休憩のうち深夜帯にかかる分（休憩の位置が分かるときだけ）」
    r.night = night(a, b, S);
    if (rec.breakStart != null && rec.breakEnd != null) { const bs = W.time(rec.breakStart), be = W.time(rec.breakEnd); if (bs != null && be != null) r.night -= night(bs < a ? bs + 1440 : bs, be < a ? be + 1440 : be, S); }
    r.night = Math.max(0, Math.min(r.night, r.worked));
    return r;
  };

  /* ---------- 月の集計 ---------- */
  W.month = (emp, recs, ym, S) => {
    S = Object.assign(W.defaultSettings(), S || {});
    const days = [], flags = [];
    // 同じ日に同じ打刻が2回 → 重複（1つだけ数えて、印）
    const seen = new Map();
    recs.filter(r => r.date && r.date.slice(0, 7) === ym).sort((x, y) => x.date.localeCompare(y.date) || String(x.start).localeCompare(String(y.start))).forEach(r => {
      const k = `${r.date}|${nf(r.start)}|${nf(r.end)}|${r.kind || ''}`;
      if (seen.has(k)) { flags.push({ date: r.date, flag: 'duplicate_row' }); return; }
      seen.set(k, 1);
      const d = W.day(r, S); d.rate = r.rate; d.daily = r.daily; days.push(d); d.flags.forEach(f => flags.push({ date: r.date, flag: f }));
    });
    // 同じ日に時間が重なる2行
    for (let i = 1; i < days.length; i++) { const p = days[i - 1], c = days[i]; if (p.date === c.date && p.end != null && c.start != null && c.start < p.end) flags.push({ date: c.date, flag: 'overlap' }); }
    const t = { worked: 0, over: 0, over60: 0, night: 0, holiday: 0, holidayNight: 0, paidLeave: 0, absence: 0, workDays: 0, byRate: new Map() };
    const perDate = new Map();
    days.forEach(d => {
      if (d.kind === 'paid_leave') { t.paidLeave += d.half ? 0.5 : 1; return; }
      if (d.kind === 'absence') { t.absence += 1; return; }
      if (!d.worked) return;
      const isHol = dowOf(d.date) === S.legalHoliday;
      const pd = perDate.get(d.date) || { reg: 0 }; perDate.set(d.date, pd);
      t.worked += d.worked; t.night += d.night;
      if (!pd.counted) { t.workDays++; pd.counted = true; }
      if (isHol) { t.holiday += d.worked; t.holidayNight += d.night; addRate(t, d, d.worked, 'holiday'); return; }
      const before = pd.reg; pd.reg += d.worked;
      const reg = Math.max(0, Math.min(d.worked, S.dailyMin - before)), ov = d.worked - reg;
      t.over += ov; addRate(t, d, reg, 'reg'); addRate(t, d, ov, 'over');
    });
    // 週40時間（設定したときだけ）
    if (S.weeklyMin) {
      const wk = new Map(); [...perDate.entries()].forEach(([date, pd]) => { if (dowOf(date) === S.legalHoliday) return; const w0 = addDay(date, -((dowOf(date) - S.weekStart + 7) % 7)); wk.set(w0, (wk.get(w0) || 0) + Math.min(pd.reg, S.dailyMin)); });
      for (const v of wk.values()) if (v > S.weeklyMin) t.over += v - S.weeklyMin, t.weeklyOver = (t.weeklyOver || 0) + v - S.weeklyMin;
    }
    t.over60 = Math.max(0, t.over - 3600);
    if (S.roundMonthly) ['over', 'over60', 'night', 'holiday'].forEach(k => { const r = t[k] % 60; t[k] = t[k] - r + (r >= 30 ? 60 : 0); });
    return { emp: emp.id, ym, days, flags, t };
  };
  function addRate(t, d, min, kind) { if (!min) return; const k = (d.rate || '') + '|' + kind; t.byRate.set(k, (t.byRate.get(k) || 0) + min); }

  /* ---------- 総支給 ---------- */
  // emp: {id,name,type:'役員'|'正社員'|'パート'|'季節'|'ガイド'|'業務委託', basis:'monthly'|'hourly'|'daily', monthly, hourly, rates:{職種:時給}, daily,
  //       fixedOT:{amount, minutes}, allowances:[{name, amount, taxable}], commute, join, leave, tours:[{date, days, rate}], perDiem}
  W.gross = (emp, m, S) => {
    S = Object.assign(W.defaultSettings(), S || {});
    const ym = m.ym, [y, mo] = ym.split('-').map(Number), dim = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    const g = { base: 0, over: 0, night: 0, holiday: 0, over60: 0, fixedOT: 0, allowTax: 0, commute: 0, deductAbsence: 0, notes: [] };
    const R = S.rates;
    if (emp.type === '業務委託') { g.excluded = '業務委託（給与ではなく報酬。支払いモジュールへ）'; return g; }
    if (emp.leave && emp.leave < ym + '-01') { g.excluded = '退職済み'; return g; }
    if (emp.join && emp.join > `${ym}-${pad(dim)}`) { g.excluded = 'まだ入社していない'; return g; }
    // 時間単価（割増のもと）
    let unit = 0;
    if (emp.basis === 'monthly') {
      // 在籍日数で日割り（入社・退職の月）
      const from = emp.join && emp.join > ym + '-01' ? +emp.join.slice(8) : 1;
      const to = emp.leave && emp.leave.slice(0, 7) === ym ? +emp.leave.slice(8) : dim;
      const full = from === 1 && to === dim;
      const days = to - from + 1;
      g.base = full ? emp.monthly : yen50(emp.monthly * (S.prorate === 'scheduled' ? Math.min(1, countWeekdays(ym, from, to, S) / S.scheduledDays) : days / dim));
      if (!full) g.notes.push(`日割り ${days}/${dim}日`);
      unit = emp.unit || (emp.monthly / (emp.monthlyHours || (S.scheduledDays * S.dailyMin / 60)));
      if (m.t.absence && emp.absenceDeduct !== false) { g.deductAbsence = yen50(emp.monthly / S.scheduledDays * m.t.absence); g.notes.push(`欠勤 ${m.t.absence}日`); }
    }
    if (emp.type === '役員') { g.base = emp.monthly; return finish(g, emp); } // 役員報酬は時間で変えない
    const rateOf = k => { const r = k.split('|')[0]; return r ? +r : emp.basis === 'hourly' ? emp.hourly : unit; };
    if (emp.basis === 'hourly') {
      for (const [k, min] of m.t.byRate) { const kind = k.split('|')[1], h = rateOf(k);
        if (kind === 'reg') g.base += h * min / 60; else if (kind === 'over') { g.base += h * min / 60; g.over += h * R.over / 100 * min / 60; } else if (kind === 'holiday') { g.holiday += h * (100 + R.holiday) / 100 * min / 60; } }
      g.base = yen50(g.base); g.holiday = yen50(g.holiday);
      unit = emp.hourly;
      g.paidLeave = m.t.paidLeave ? yen50(m.t.paidLeave * (emp.leaveHours || S.dailyMin / 60) * emp.hourly) : 0;
      g.base += g.paidLeave;
    } else if (emp.basis === 'daily') {
      const workDays = new Set(m.days.filter(d => d.worked).map(d => d.date)).size;
      g.base = workDays * emp.daily + (m.t.paidLeave ? m.t.paidLeave * emp.daily : 0);
      unit = emp.unit || emp.daily / (S.dailyMin / 60);
      for (const [k, min] of m.t.byRate) { const kind = k.split('|')[1]; if (kind === 'over') g.over += unit * (100 + R.over) / 100 * min / 60; if (kind === 'holiday') g.holiday += unit * R.holiday / 100 * min / 60; }
    } else if (emp.basis === 'monthly') {
      for (const [k, min] of m.t.byRate) { const kind = k.split('|')[1]; if (kind === 'over') g.over += unit * (100 + R.over) / 100 * min / 60; if (kind === 'holiday') g.holiday += unit * (100 + R.holiday) / 100 * min / 60; }
    }
    // 深夜・60時間超は上乗せ分だけ
    g.night = (m.t.night) * unit * R.night / 100 / 60;
    g.over60 = m.t.over60 * unit * (R.over60 - R.over) / 100 / 60;
    if (emp.basis !== 'hourly') g.over = yen50(g.over), g.holiday = yen50(g.holiday);
    else g.over = yen50(g.over);
    g.night = yen50(g.night); g.over60 = yen50(g.over60);
    // 固定残業代：その時間までは払い済み。超えた分だけ追加で払う
    if (emp.fixedOT && emp.fixedOT.amount) {
      g.fixedOT = emp.fixedOT.amount;
      const coveredMin = emp.fixedOT.minutes || 0; const otMin = m.t.over;
      if (otMin <= coveredMin) { g.over = 0; } else { g.over = yen50(unit * (100 + R.over) / 100 * (otMin - coveredMin) / 60); g.notes.push(`固定残業 ${coveredMin / 60}時間を超えた分を支給`); }
    }
    // ガイド：ツアー日当
    if (emp.tours && emp.tours.length) { const tm = emp.tours.filter(x => x.date.slice(0, 7) === ym); g.base += tm.reduce((a, x) => a + (x.rate || emp.daily || 0) * (x.days || 1), 0); g.allowTax += tm.reduce((a, x) => a + (emp.perDiem || 0) * Math.max(0, (x.days || 1) - 1), 0); }
    return finish(g, emp);
  };
  function countWeekdays(ym, from, to, S) { let n = 0; for (let d = from; d <= to; d++) { const w = dowOf(`${ym}-${pad(d)}`); if (w !== S.legalHoliday && w !== 6) n++; } return n; }
  function finish(g, emp) {
    (emp.allowances || []).forEach(a => { if (a.taxable === false) g.commute += a.amount; else g.allowTax += a.amount; });
    if (emp.commute) g.commute += emp.commute;
    g.taxable = g.base + g.over + g.night + g.holiday + g.over60 + g.fixedOT + g.allowTax - g.deductAbsence;
    g.gross = g.taxable + g.commute;
    return g;
  }

  /* ---------- 控除 ---------- */
  // emp: {healthStd(標準報酬月額), pensionStd, care:true(40〜64歳), shaho:true, koyo:true, kou:true(甲欄)/false(乙), deps(扶養の人数), resident:{june, other}, otherDeduct:[{name, amount}]}
  W.deduct = (emp, g, ym, S) => {
    S = Object.assign(W.defaultSettings(), S || {});
    const d = { health: 0, care: 0, child: 0, pension: 0, employment: 0, income: 0, resident: 0, other: 0, notes: [], ask: [] };
    if (g.excluded) return d;
    const ins = pick(S.insurance, ym); const wt = pick(S.withholding, ym);
    if (emp.shaho) {
      if (!emp.healthStd) d.ask.push('標準報酬月額が入っていません（社会保険の加入者）');
      else {
        d.health = yenIns(emp.healthStd * ins.health / 200); d.child = yenIns(emp.healthStd * (ins.child || 0) / 200);
        if (emp.care) d.care = yenIns(emp.healthStd * ins.care / 200); else if (emp.care == null) d.ask.push('40〜64歳か（介護保険）が分かりません');
        d.pension = yenIns((emp.pensionStd || Math.min(Math.max(emp.healthStd, 88000), 650000)) * ins.pension / 200);
      }
    }
    if (emp.koyo) d.employment = yenIns(g.gross * ins.employment / 100);
    const social = d.health + d.care + d.child + d.pension + d.employment;
    // 源泉所得税
    const A = g.taxable - social;
    if (emp.kou === false) d.ask.push('乙欄の人：税額表（乙欄）で確かめてください（計算式は甲欄だけ）');
    else if (wt && A > 0) d.income = W.incomeTax(A, emp.deps || 0, wt);
    // 住民税
    if (emp.resident) d.resident = ym.slice(5) === '06' && emp.resident.june != null ? emp.resident.june : (emp.resident.other || 0);
    d.other = (emp.otherDeduct || []).reduce((a, x) => a + x.amount, 0);
    d.total = social + d.income + d.resident + d.other;
    d.net = g.gross - d.total;
    if (d.net < 0) d.ask.push('差引支給額がマイナスです');
    return d;
  };
  W.incomeTax = (A, deps, wt) => {
    const ed = wt.empDed.find(r => A <= r[0]); const empDed = Math.ceil(ed[1] ? A * ed[1] / 100 + ed[2] : ed[2]);
    const basic = wt.basicDed.find(r => A <= r[0])[1];
    let B = A - empDed - basic - wt.depBase * deps; B = Math.max(0, Math.floor(B / 1000) * 1000);
    if (B <= 0) return 0;
    const t = wt.tax.find(r => B <= r[0]);
    return Math.max(0, Math.round((B * t[1] / 100 - t[2]) / 10) * 10);
  };

  /* ---------- 全体 ---------- */
  W.compute = (state, ym) => {
    const S = Object.assign(W.defaultSettings(), state.payrollSettings || {});
    const out = [];
    (state.employees || []).forEach(emp => {
      const recs = (state.attendance || []).filter(r => r.emp === emp.id);
      const m = W.month(emp, recs, ym, S);
      const g = W.gross(emp, m, S);
      const ov = ((state.payrollOverrides || {})[ym] || {})[emp.id] || {};
      Object.assign(g, ov.gross || {});
      const d = W.deduct(emp, g, ym, S); Object.assign(d, ov.deduct || {});
      const ask = d.ask.slice(); m.flags.forEach(f => ask.push(`${f.date}：${FLAG_JA[f.flag] || f.flag}`));
      if (emp.commute > S.commuteLimit) ask.push('通勤手当が非課税の上限を超えています');
      out.push({ emp, m, g, d, ask, include: !g.excluded });
    });
    return out;
  };
  const FLAG_JA = { missing_clock_out: '退勤の打刻がありません', missing_clock_in: '出勤の打刻がありません', break_not_recorded: '休憩の記録がありません（6時間を超える勤務）', duplicate_row: '同じ打刻が2回あります（1回として数えました）', overlap: '時間が重なる勤務があります', too_long: '20時間を超える勤務（打刻の間違い？）' };
  W.FLAG_JA = FLAG_JA;

  /* ---------- 明細（文字）と振込データ用 ---------- */
  W.payslip = (r, ym) => {
    const g = r.g, d = r.d, L = [];
    const row = (k, v) => v ? L.push(`${k}\t${v.toLocaleString()}円`) : null;
    L.push(`給与明細　${ym.replace('-', '年')}月分　${r.emp.name}`);
    L.push('【支給】'); row('基本給', g.base); row('時間外手当', g.over); row('深夜手当', g.night); row('休日手当', g.holiday); row('60時間超', g.over60); row('固定残業代', g.fixedOT); row('手当', g.allowTax); row('通勤手当（非課税）', g.commute); if (g.deductAbsence) L.push(`欠勤控除\t-${g.deductAbsence.toLocaleString()}円`);
    L.push(`総支給額\t${g.gross.toLocaleString()}円`);
    L.push('【控除】'); row('健康保険', d.health); row('介護保険', d.care); row('子ども・子育て支援金', d.child); row('厚生年金', d.pension); row('雇用保険', d.employment); row('所得税', d.income); row('住民税', d.resident); row('その他（寮費・食費など）', d.other);
    L.push(`控除合計\t${d.total.toLocaleString()}円`); L.push(`差引支給額\t${d.net.toLocaleString()}円`);
    const t = r.m.t; L.push(`【勤怠】出勤 ${t.workDays}日　労働 ${(t.worked / 60).toFixed(2)}時間　時間外 ${(t.over / 60).toFixed(2)}　深夜 ${(t.night / 60).toFixed(2)}　休日 ${(t.holiday / 60).toFixed(2)}　有給 ${t.paidLeave}日`);
    return L.join('\n');
  };

  root.Payroll = W;
  if (typeof module !== 'undefined') module.exports = W;
})(typeof window !== 'undefined' ? window : globalThis);
