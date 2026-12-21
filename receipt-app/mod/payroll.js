/* 給与モジュール：従業員の一覧・勤怠（3つの形） → 1分ごとの判定 → 総支給 → 控除 → 差引支給 → 明細
 * 画面なし・同じ入力なら同じ結果。
 * 割増率・週40時間・所定日・端数・通勤手当の非課税限度・最低賃金・料率・税額表は全部「設定」。毎年変わるので、プログラムに書き込まない。
 * 参考：MF給与・freee人事労務（料率に適用開始日／確定した月は古い料率のまま）、弥生給与（住民税は6月と7月以降を別に持つ）、
 *       KING OF TIME・ジョブカン（勤怠CSVの列）、厚労省 基発150号（端数：50銭未満切捨て・以上切上げ。毎日の時間は切り捨てない）。
 * 判断が要るもの（打刻もれ・休憩不足・業務委託かどうか・退職者の住民税）は推測せずに「確認して」を出す。
 */
(function (root) {
  'use strict';
  const C = root.Core || (typeof require !== 'undefined' ? require('../core.js') : null);
  const W = {};
  const nf = s => C.nfkc(s == null ? '' : String(s)).trim();
  const pad = n => String(n).padStart(2, '0');
  const yen50 = x => { const f = Math.floor(x + 1e-9); return x - f >= 0.5 - 1e-9 ? f + 1 : f; };   // 50銭以上切上げ（基発150号）
  const yenIns = x => { const f = Math.floor(x); return x - f > 0.5 ? f + 1 : f; };                  // 50銭以下切捨て（保険料の本人分）
  const dowOf = d => new Date(d + 'T00:00:00Z').getUTCDay();
  const addDay = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10);
  const lastDay = ym => { const [y, m] = ym.split('-').map(Number); return `${ym}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`; };

  /* ---------- 設定（会社が決めること・国が毎年変えること） ---------- */
  W.defaultSettings = () => ({
    dailyMin: 480, weeklyMin: 2400, weekStart: 0, legalHoliday: 0,
    schedDow: [1, 2, 3, 4, 5],            // 月給の人の所定労働日（祝日も出勤日として扱う会社が多い山小屋向けの初期値）
    schedStart: 9 * 60, schedEnd: 18 * 60, // 遅刻・早退の判定（月給の人）
    avgMonthlyHours: 170,                 // 月給の時間単価 = (基本給＋単価に入れる手当) ÷ これ
    unitAllowances: '資格|職務|役職|技能', // 時間単価に入れる手当の名前（家族・通勤・住宅などは入れない）
    rates: { over: 25, night: 25, holiday: 35, over60: 50 },
    nightFrom: 22 * 60, nightTo: 5 * 60,
    prorate: 'scheduled',                 // 入退社の月：'scheduled'（所定日数割り）/'calendar'（暦日割り）
    over45: 2700,                         // 36協定の目安（月45時間）を超えたら知らせる
    minWage: 1023,                        // 最低賃金（要確認：事業所の都道府県の額に置き換える）。日給の人は日給÷8で比べる
    companyHolidays: [],                  // 会社が決めた休みの日（例：'2026-12-31'）。月給の所定日数に数えない。出勤しても休日割増はなし
    shiftAllowance: null,                 // 例：{ role: '夜間フロント', perShift: 2000, nightOnly: true }（所属にroleを含む人に、深夜を含む勤務1回ごと）
    residentNewHireSince: null,           // 例：'2026-06-01'。これ以降の入社で住民税が空欄なら確認（null＝月給の人の空欄だけ確認）
    guide: { dayMin: 480, cancelSameDay: 50, cancelPriorDay: 0 },
    commute: { public: 150000, byKm: [[2, 0], [10, 4200], [15, 7300], [25, 13500], [35, 19700], [45, 25900], [55, 32300], [Infinity, 38700]], note: '要確認：国税庁の最新の表（令和7年改正）' },
    insurance: [
      { from: '2026-03', health: 9.85, care: 1.62, child: 0.23, pension: 18.3, employment: 0.5, note: '協会けんぽ東京 令和8年3月分〜／雇用保険 令和8年度 一般の事業（本人分）。都道府県・健保組合に合わせて書き換える（要確認）' }
    ],
    withholding: [
      { from: '2026-01', depBase: 31667,
        empDed: [[158333, 0, 54167], [299999, 30, 6667], [549999, 20, 36667], [708330, 10, 91667], [Infinity, 0, 162500]],
        basicDed: [[2120833, 48334], [2162499, 40000], [2204166, 26667], [2245833, 13334], [Infinity, 0]],
        tax: [[162500, 5.105, 0], [275000, 10.21, 8296], [579166, 20.42, 36374], [750000, 23.483, 54113], [1500000, 33.693, 130688], [3333333, 40.84, 237893], [Infinity, 45.945, 408061]],
        note: '要原典確認（国税庁「電算機計算の特例」）。令和9年分は値が変わる' }
    ]
  });
  const pick = (list, ym) => list.filter(x => x.from <= ym).sort((a, b) => b.from.localeCompare(a.from))[0] || null;

  /* ---------- 読み取りの部品 ---------- */
  // 金額："250,000円" "¥9,500" "２１０，０００" "500円/日" "1日1,000円" "3,000/泊" "25,000（税別）"
  W.money = s => { let t = nf(s).replace(/^1日/, '').replace(/[円¥\\,]/g, ''); const m = t.match(/\d+(\.\d+)?/); return m ? +m[0] : null; };
  // 日付："2026/4/1" "2026-07-15" "R8.6.15" "6/1" "6月3日" "6/3(水)" → YYYY-MM-DD
  W.date = (s, y0) => {
    const t = nf(s).replace(/\(.\)/, '').trim(); if (!t) return null;
    let m = t.match(/^R(\d{1,2})[.\/\-年](\d{1,2})[.\/\-月](\d{1,2})/i) || t.match(/^令和(\d{1,2})年(\d{1,2})月(\d{1,2})/);
    if (m) return `${2018 + +m[1]}-${pad(m[2])}-${pad(m[3])}`;
    m = t.match(/^(\d{4})[\/\-年.](\d{1,2})[\/\-月.](\d{1,2})/); if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
    m = t.match(/^(\d{1,2})[\/月](\d{1,2})日?$/); if (m && y0) return `${y0}-${pad(m[1])}-${pad(m[2])}`;
    return null;
  };
  // 時刻："5:30" "05:30" "５：３０" "5時30分" "13時" "1300" "翌4:00" "28:00" "15:3O"（英字のO）→ 分（翌日は +1440）
  W.time = s => {
    const raw = nf(s); if (!raw || /^[-–—]$/.test(raw)) return null;
    let t = C.fixOcr(raw).replace(/時/g, ':').replace(/分/g, '').replace(/:$/, ':00');
    const next = /翌|\+1|next/i.test(t); t = t.replace(/翌日?|\(翌\)|\+1|next/gi, '').trim();
    const m = t.match(/^(\d{1,2}):(\d{1,2})(?::\d{2})?$/) || t.match(/^(\d{1,2})(\d{2})$/) || t.match(/^(\d{1,2})$/);
    if (!m) return null;
    return +m[1] * 60 + (m[2] != null ? +m[2] : 0) + (next ? 1440 : 0);
  };
  const typoIn = s => { const r = nf(s); return !!r && C.fixOcr(r) !== r; };
  // 休憩："60" "1h" "1:00" "1時間" "3h" "180" "なし" → 分。空欄は「記録なし」= null
  W.breakMin = s => {
    const t = nf(s); if (!t) return null; if (/^(なし|無し|無|0)$/.test(t)) return 0;
    let m = t.match(/^(\d+(?:\.\d+)?)\s*(h|時間)$/i); if (m) return Math.round(+m[1] * 60);
    m = t.match(/^(\d{1,2}):(\d{2})$/); if (m) return +m[1] * 60 + +m[2];
    m = t.match(/^(\d+)\s*分?$/); if (m) return +m[1];
    return null;
  };

  /* ---------- 名前の照合：空白・全角半角・旧字体（髙→高、齋/斎→斉）・カナ読み・姓だけ ---------- */
  const OLD = { '髙': '高', '齋': '斉', '斎': '斉', '齊': '斉', '﨑': '崎', '邊': '辺', '邉': '辺', '濵': '浜', '濱': '浜', '德': '徳', '櫻': '桜', '國': '国', '澤': '沢', '廣': '広', '藏': '蔵', '眞': '真' };
  const nameKey = s => nf(s).replace(/[\s　・]/g, '').replace(/./g, c => OLD[c] || c);
  const kanaKey = s => nameKey(s).replace(/[ァ-ン]/g, c => c).replace(/[ぁ-ん]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60));
  W.findEmp = (emps, name, code) => {
    const live = emps.filter(e => !e.dupOf);
    if (code) { const c = nf(code); const e = live.find(x => (x.code && nf(x.code) === c) || nf(x.id) === c); if (e) return e; }
    if (!name || !nf(name)) return null; const k = nameKey(name), kk = kanaKey(name);
    return live.find(e => nameKey(e.name) === k) || live.find(e => e.kana && kanaKey(e.kana) === kk)
      || (() => { const l = live.filter(e => nameKey(e.name).startsWith(k) && k.length >= 2); return l.length === 1 ? l[0] : null; })() || null; // 姓だけ（一人に決まるときだけ）
  };

  /* ---------- 従業員の一覧（CSV）。列名で探す（会社・ソフトごとに列名が違う前提） ---------- */
  W.readEmployees = text => {
    const rows = C.parseCSV(String(text).replace(/^\uFEFF/, '')).filter(r => r.some(x => nf(x)));
    const h = rows[0].map(nf); const col = re => h.findIndex(x => re.test(x)); const at = (r, re) => { const i = col(re); return i >= 0 ? nf(r[i]) : ''; };
    const list = [];
    rows.slice(1).forEach(r => {
      const name = at(r, /^氏名$|^氏名|^名前|^従業員名/) || (at(r, /^姓$/) + ' ' + at(r, /^名$/)).trim(); if (!name) return;
      const kana = at(r, /フリガナ|カナ氏名|^カナ$/) || (at(r, /^セイ$/) + ' ' + at(r, /^メイ$/)).trim();
      const kubun = at(r, /雇用区分|雇用形態|区分/), form = at(r, /給与形態|支給形態|支給区分/);
      const join = W.date(at(r, /入社/), 2026), leave = W.date(at(r, /退職/), 2026);
      const y0 = (join || '2026').slice(0, 4);
      const basis = /役員/.test(kubun + form) ? 'officer' : /委託|請求/.test(kubun + form) ? 'contractor' : /時給/.test(form) ? 'hourly' : /日給/.test(form) ? 'daily' : 'monthly';
      const r2 = at(r, /時給2|業務2|単価\(別|別業務/); const rates = {}; if (r2) { const m = r2.match(/^(\D+?)\s*([\d,]+)/); if (m) rates[m[1].trim()] = W.money(m[2]); }
      const allowances = [];
      for (let k = 1; k <= 6; k++) { const n = at(r, new RegExp(`手当${k}名称`)), v = at(r, new RegExp(`手当${k}金額`)); if (n && v) allowances.push({ name: n, amount: W.money(v), perNight: /泊/.test(v + n), perDay: /日/.test(v) && !/泊/.test(v + n) }); }
      // 「役職手当」「家族手当」のように、手当が1列ずつの一覧
      h.forEach((x, i) => { if (/手当$/.test(x) && !/^手当\d|固定残業|通勤/.test(x) && nf(r[i])) allowances.push({ name: x, amount: W.money(r[i]), perNight: /泊/.test(nf(r[i]) + x), perDay: /日/.test(nf(r[i])) && !/泊/.test(nf(r[i]) + x) }); });
      const cmM = at(r, /^通勤手当$|通勤費\(月額\)|通勤手当\(月/), cmD = at(r, /通勤費\(日額\)|通勤手当\(日/), method = at(r, /通勤方法|交通手段/), km = W.money(at(r, /距離/));
      const cm = cmM || (cmD ? cmD + '/日' : '');
      const hrs = at(r, /所定労働時間|所定時間/);
      const res6 = at(r, /住民税\(6月\)|住民税.*6月/), res7 = at(r, /住民税\(7月|住民税.*7月/);
      const std = W.money(at(r, /標準報酬|健保等級|等級/));
      const fxA = W.money(at(r, /固定残業代|固定残業手当/));
      const emp = {
        id: nf(at(r, /社員番号|従業員番号|従業員コード|社員コード|^ID$/)) || name, name: name.replace(/\s+/g, ' '), kana, kubun, job: at(r, /職種|所属|部署/), join, leave, basis,
        amount: W.money(at(r, /基本給|^時給|^日給|単価$|^単価|金額/)), rates, allowances,
        fixedOT: fxA ? { amount: fxA, hours: W.money(at(r, /固定残業時間|固定残業\(時間\)/)) || 0 } : null,
        commute: cm ? { amount: W.money(cm), perDay: /日/.test(cm), method: /電車|バス|定期|鉄道|公共/.test(method) ? 'public' : /車|カー|自家用|自転車|バイク|二輪/.test(method) ? 'car' : /徒歩/.test(method) ? 'walk' : '', km } : null,
        dailyHours: W.money(hrs) || 8, deemed: /みなし/.test(hrs) || /ガイド/.test(at(r, /職種/)) && basis === 'daily',
        deps: W.money(at(r, /扶養/)) || 0,
        resident: { june: /普通/.test(res6) ? 0 : W.money(res6), other: /普通/.test(res7) ? 0 : W.money(res7), normal: /普通/.test(res6 + res7), blank: !res6 && !res7 },
        koyo: /^加入/.test(at(r, /雇用保険/)), shaho: /^加入/.test(at(r, /社会保険/)), healthStd: std,
        dorm: W.money(at(r, /寮費/)) || 0, meal: W.money(at(r, /食費/)) || 0, dormFrom: W.date(at(r, /入寮/), y0), dormTo: W.date(at(r, /退寮/), y0),
        code: at(r, /勤怠コード|打刻コード/), birth: W.date(at(r, /生年月日/)), memo: at(r, /備考|メモ/)
      };
      // 同じ人の二重登録（勤怠コードが同じ／名前とフリガナが同じ／名前と生年月日が同じ）。後の行を対象外にして、両方に知らせる
      const dup = list.find(e => (emp.code && e.code === emp.code) || (nameKey(e.name) === nameKey(emp.name) && (kanaKey(e.kana) === kanaKey(emp.kana) || (e.birth && e.birth === emp.birth))));
      if (dup) { emp.dupOf = dup.id; dup.hasDup = emp.id; }
      list.push(emp);
    });
    return list;
  };

  /* ---------- 勤怠：形は自動で見分ける ---------- */
  // ① クラウド勤怠（1行=1人1日）② シフト表（1行=1日、列=人）③ 手入力の表（■で人が変わる）④ シフトアプリ（ISOの日時）⑤ 紙のタイムカードのOCR ⑥ ガイドのツアー記録
  W.readAttendance = (text, employees, file) => {
    text = String(text).replace(/^\uFEFF/, '').replace(/\r/g, '');
    const lines = text.split('\n'); const emps = employees || [];
    const out = []; file = file || 'file';
    const who = (name, code) => { const e = W.findEmp(emps, name, code); return e ? e.id : null; };
    const yearOf = (text.match(/(20\d{2})\s*[年\/]/) || [])[1] || '2026';
    const rec = (o) => out.push(Object.assign({ breaks: null, breakMin: null, job: '', memo: '', typo: false }, o));
    // 「9-14」「930-15」「17-21時半」「18:00-25:30」「22-翌0:30」「10-17(45)」→ 出勤・退勤・休憩（分）
    const cell = c => { const t = nf(c); const m = t.match(/^(.+?)\s*[-~〜～–]\s*(.+?)(?:\((\d+)\))?$/); if (!m) return null; const fix = s => s.replace(/時半$/, ':30').replace(/時$/, ':00'); return { start: fix(m[1]), end: fix(m[2]), breakMin: m[3] != null ? +m[3] : null }; };
    const kindOf = s => /^(有|有給|有休|年休)/.test(s) ? 'paid_leave' : /^(欠|欠勤)/.test(s) ? 'absence' : /^(休|公休|-|－)$/.test(s) || !s ? 'off' : 'work';
    const hdr = re => lines.findIndex(l => re.test(nf(l)));
    // ④ シフトアプリ（start_at / end_at が ISO の日時）
    if (/start_at|開始日時/.test(lines[0]) && /end_at|終了日時/.test(lines[0])) {
      const rows = C.parseCSV(text); const h = rows[0].map(nf); const c = re => h.findIndex(x => re.test(x));
      const ni = c(/staff_name|氏名/), ki = c(/kana|カナ/), ri = c(/^role$|業務|職種/), si = c(/start_at|開始/), ei = c(/end_at|終了/), bi = c(/break|休憩/), sti = c(/status|状態/), mi = c(/memo|備考/), idi = c(/shift_id|^id$/), ci = c(/staff_code|従業員コード|社員番号/);
      const local = iso => { const d = new Date(iso); if (isNaN(d)) return null; const j = new Date(d.getTime() + 9 * 3600e3); return { date: j.toISOString().slice(0, 10), min: j.getUTCHours() * 60 + j.getUTCMinutes() }; };
      rows.slice(1).forEach((r, k) => {
        if (!r.some(x => nf(x))) return; const st = nf(r[sti]);
        if (/cancel|取消|キャンセル/i.test(st)) return;
        const name = nf(r[ni]) || nf(r[ki]); const emp = who(nf(r[ni]), ci >= 0 ? r[ci] : null) || who(nf(r[ki]));
        if (/paid|有給|有休/i.test(st)) { const d = W.date(r[si]) || W.date(nf(r[si]).slice(0, 10)); if (d) rec({ key: `${file}#${k + 2}`, src: 'app', emp, name, date: d, kind: 'paid_leave' }); return; }
        const a = local(nf(r[si])), b = local(nf(r[ei])); if (!a) return;
        const endMin = b ? b.min + C.days(b.date, a.date) * 1440 : null;
        rec({ key: `${file}#${k + 2}`, src: 'app', emp, name, date: a.date, kind: 'work', job: nf(r[ri]), start: `${Math.floor(a.min / 60)}:${pad(a.min % 60)}`, end: endMin == null ? '' : `${Math.floor(endMin / 60)}:${pad(endMin % 60)}`, breakMin: bi >= 0 && nf(r[bi]) !== '' ? +nf(r[bi]) : null, memo: (idi >= 0 ? 'id:' + nf(r[idi]) + ' ' : '') + (mi >= 0 ? nf(r[mi]) : '') });
      });
      return out;
    }
    // ⑤ 紙のタイムカードのOCR（「氏名 ○○」「2026年 11月分」「日 曜 出勤 退勤 休憩」）
    if (/タイムカード/.test(text) && /出勤/.test(text) && !/,/.test(lines.find(l => /出勤/.test(l)) || '')) {
      let y = yearOf, mo = null, name = '';
      lines.forEach((l, k) => {
        const t = nf(l); let m;
        if ((m = t.match(/(20\d{2})\s*年\s*(\d{1,2})\s*月/))) { y = m[1]; mo = +m[2]; return; }
        if ((m = t.match(/^氏名\s+(.+?)(\s{2,}|\s+No\.|$)/))) { name = m[1].trim(); return; }
        if (!mo || !(m = t.match(/^(\d{1,2})\s+[日月火水木金土]\s*(.*)$/))) return;
        const parts = m[2].trim().split(/\s+/).filter(Boolean); if (!parts.length) return;
        const date = `${y}-${pad(mo)}-${pad(m[1])}`;
        if (/有|欠|休/.test(parts[0]) && !/\d/.test(parts[0])) { rec({ key: `${file}#${k + 1}`, src: 'card', emp: who(name), name, date, kind: kindOf(parts[0]) }); return; }
        const s = parts[0], e = /^[-－—–]+$/.test(parts[1] || '') ? '' : parts[1] || '';
        rec({ key: `${file}#${k + 1}`, src: 'card', emp: who(name), name, date, kind: 'work', start: s, end: e, breakMin: parts[2] != null ? W.breakMin(parts[2]) : null, typo: typoIn(s) || typoIn(e) });
      });
      return out;
    }
    // ① クラウド勤怠
    const hi = hdr(/(従業員番号|社員番号|勤怠コード|従業員コード|社員コード|スタッフコード)/);
    if (hi >= 0 && /出勤/.test(lines[hi]) && /退勤/.test(lines[hi])) {
      const rows = C.parseCSV(lines.slice(hi).join('\n')); const h = rows[0].map(nf); const c = re => h.findIndex(x => re.test(x));
      const ci = c(/従業員番号|社員番号|勤怠コード|従業員コード|社員コード|スタッフコード/), ni = c(/氏名|名前/), di = c(/^日付|^勤務日/), ki = c(/勤怠区分|^区分/), ji = c(/業務|職種/), si = c(/^出勤/), ei = c(/^退勤/), mi = c(/備考/);
      const bs = h.map((x, i) => /休憩.*開始/.test(x) ? i : -1).filter(i => i >= 0), be = h.map((x, i) => /休憩.*終了/.test(x) ? i : -1).filter(i => i >= 0);
      const bmi = c(/^休憩(時間)?(\(分\))?$/);
      rows.slice(1).forEach((r, k) => {
        if (!r.some(x => nf(x))) return; const date = W.date(r[di]); if (!date) return; // 「合計」行は日付が無いので読まない
        const s = nf(r[si]), e = nf(r[ei]), kv = (ki >= 0 ? nf(r[ki]) : '') + (!s && !e && mi >= 0 ? nf(r[mi]) : '');
        const kind = /有休|有給/.test(kv) ? 'paid_leave' : /欠勤/.test(kv) ? 'absence' : (!s && !e) ? 'off' : 'work';
        const breaks = bs.map((b, i) => [nf(r[b]), nf(r[be[i]])]).filter(p => p[0] || p[1]);
        rec({ key: `${file}#${hi + k + 2}`, src: 'cloud', emp: who(r[ni], r[ci]), name: nf(r[ni]), date, kind, job: ji >= 0 ? nf(r[ji]) : '', start: s, end: e,
          breaks: breaks.length ? breaks : null, breakMin: bmi >= 0 && nf(r[bmi]) !== '' ? W.breakMin(r[bmi]) : null, memo: mi >= 0 ? nf(r[mi]) : '', typo: typoIn(s) || typoIn(e) });
      });
      return out;
    }
    // ⑥ ガイドのツアー記録
    if (/実施日|ツアー/.test(lines[0]) && /ガイド/.test(lines[0])) {
      const rows = C.parseCSV(text); const h = rows[0].map(nf); const c = re => h.findIndex(x => re.test(x));
      const di = c(/実施日|日付/), ti = c(/ツアー名/), pi = c(/日程/), gi = c(/ガイド/), mi = c(/備考/);
      rows.slice(1).forEach((r, k) => {
        if (!r.some(x => nf(x))) return; const date = W.date(r[di], yearOf); if (!date) return;
        const plan = nf(r[pi]); const pm = plan.match(/(\d+)泊(\d+)日/); const days = pm ? +pm[2] : 1, nights = pm ? +pm[1] : 0;
        const memo = nf(r[mi]); const cancel = /中止|キャンセル/.test(memo) ? (/前日|前々日|事前|連絡/.test(memo) && !/当日|集合後/.test(memo) ? 'prior' : 'same') : null;
        nf(r[gi]).split(/[／\/・、,&＆]/).map(s => s.trim()).filter(Boolean).forEach(g => out.push({ key: `${file}#${k + 2}#${nameKey(g)}`, src: 'tour', kind: 'tour', emp: who(g), name: g, date, days, nights, cancel, tour: nf(r[ti]), memo }));
      });
      return out;
    }
    // ② シフト表（1行=1日、列=人）。月ごとに見出しが変わってもよい
    if (lines.some(l => /^日付,/.test(nf(l)) && nf(l).split(',').filter(x => x && W.findEmp(emps, x)).length >= 1) && !lines.some(l => /^■/.test(nf(l)))) {
      let y = yearOf, mo = null, cols = null;
      lines.forEach((l, k) => {
        const r = C.parseCSV(l)[0] || []; const t0 = nf(r[0]); let m;
        if ((m = nf(l).match(/(20\d{2})\s*年\s*(\d{1,2})\s*月/))) { y = m[1]; mo = +m[2]; return; }
        if (/^日付/.test(t0)) { cols = r.map((x, i) => i > 0 && nf(x) && !/^(曜|曜日|備考|メモ)$/.test(nf(x)) ? { i, name: nf(x), emp: who(x) } : null).filter(Boolean); return; }
        if (!cols) return;
        let date = /^\d{5}$/.test(t0) ? new Date(Date.UTC(1899, 11, 30) + +t0 * 864e5).toISOString().slice(0, 10) : W.date(t0, y); // Excel の日付の数字（46327 = 2026/11/1）
        if (!date) return; // 「合計」行は読まない
        cols.forEach(cn => {
          const v = nf(r[cn.i]); if (!v) return; const kd = kindOf(v);
          if (kd !== 'work') { if (kd !== 'off') rec({ key: `${file}#${k + 1}#${cn.i}`, src: 'matrix', emp: cn.emp, name: cn.name, date, kind: kd }); return; }
          const p = cell(v); if (!p) return;
          rec({ key: `${file}#${k + 1}#${cn.i}`, src: 'matrix', emp: cn.emp, name: cn.name, date, kind: 'work', start: p.start, end: p.end, breakMin: p.breakMin, typo: typoIn(p.start) || typoIn(p.end) });
        });
      });
      return out;
    }
    // ③ 手入力のシフト表：「■名前」で人が変わる。タイトルの「2026年6月」で年月を決める
    let emp = null, name = '';
    lines.forEach((l, k) => {
      const t = nf(l); if (!t) return;
      if (/^■/.test(t)) { name = t.replace(/^■/, '').replace(/[(（].*$/, '').trim(); emp = who(name); return; }
      const r = C.parseCSV(l)[0] || []; const date = W.date(r[0], yearOf);
      if (!date) return;
      const s = nf(r[1]), e = nf(r[2]);
      const kind = /有休|有給/.test(s + nf(r[4])) ? 'paid_leave' : /欠勤/.test(s) ? 'absence' : (/休/.test(s) || !s && !e) ? 'off' : 'work';
      rec({ key: `${file}#${k + 1}`, src: 'sheet', emp, name, date, kind, start: kind === 'work' ? s : '', end: kind === 'work' ? e : '', breakMin: kind === 'work' ? W.breakMin(r[3]) : null, memo: nf(r[4]), typo: typoIn(s) || typoIn(e) });
    });
    return out;
  };

  /* ---------- 1人分：全部の勤務を時系列に並べて、1分ずつ「休日・深夜・時間外」を決める ---------- */
  // 週40時間は月をまたいで数える（6/28〜7/4 の週は6月の勤務も数える）。日をまたぐ勤務は始まった日の勤務（＝その月で集計）。
  // ただし0時を過ぎて法定休日（日曜）に入った分は休日労働（時間外・週40時間には数えない）。
  W.minutes = (emp, recs, S) => {
    const months = new Map(); const M = ym => { if (!months.has(ym)) months.set(ym, { worked: 0, over: 0, over60: 0, night: 0, holiday: 0, weekly: 0, paidLeave: 0, absence: 0, lateEarly: 0, workDates: new Set(), baseDates: new Set(), byJob: new Map(), flags: [], notes: new Set(), leaveDates: new Set(), recDates: new Set() }); return months.get(ym); };
    const job = (m, j) => { if (!m.byJob.has(j)) m.byJob.set(j, { reg: 0, over: 0, over60: 0, night: 0, holiday: 0 }); return m.byJob.get(j); };
    const seen = new Set(); const shifts = [];
    recs.slice().sort((a, b) => a.date.localeCompare(b.date) || (W.time(a.start) || 0) - (W.time(b.start) || 0)).forEach(r => {
      const m = M(r.date.slice(0, 7)); if (r.kind !== 'off') m.recDates.add(r.date);
      const k = JSON.stringify([r.src, r.date, r.kind, nf(r.start), nf(r.end), r.breaks, r.breakMin, r.job, r.days, r.nights, r.cancel, r.tour]);
      if (seen.has(k)) { m.flags.push({ date: r.date, flag: 'duplicate_rows' }); return; } seen.add(k);
      if (r.typo) m.flags.push({ date: r.date, flag: 'input_typo_autocorrected' });
      if (r.kind === 'paid_leave') { if (!m.leaveDates.has(r.date)) { m.leaveDates.add(r.date); m.paidLeave += r.half ? 0.5 : 1; } return; }
      if (r.kind === 'absence') { m.absence += 1; m.absDates = (m.absDates || new Set()).add(r.date); return; }
      if (r.kind && r.kind !== 'work') return;
      let a = W.time(r.start), b = W.time(r.end);
      if (a == null && b == null) return;
      if (a == null) { m.flags.push({ date: r.date, flag: 'missing_clock_in' }); return; }
      if (b == null) { m.flags.push({ date: r.date, flag: 'missing_clock_out' }); return; }
      if (b <= a) b += 1440;
      if (b - a > 20 * 60) m.flags.push({ date: r.date, flag: 'too_long' });
      if (b > 1440) m.notes.add('shift_crosses_midnight');
      if (r.date.slice(0, 7) !== addDay(r.date, Math.floor((b - 1) / 1440)).slice(0, 7)) m.notes.add('shift_crosses_month_end_counted_in_start_month');
      // 休憩：時刻が分かればその時間。分だけ分かれば、始まってから深夜でない時間の最初に充てる。記録がなければ0（全額払う）
      const brk = new Set();
      if (r.breaks) r.breaks.forEach(([s, e]) => { let x = W.time(s), y = W.time(e); if (x == null || y == null) return; if (x < a) x += 1440; if (y <= x) y += 1440; for (let t = x; t < y; t++) brk.add(t); });
      else if (r.breakMin) { let left = r.breakMin; for (let t = a; t < b && left > 0; t++) if (!isNight(t, S)) { brk.add(t); left--; } for (let t = a; t < b && left > 0; t++) if (!brk.has(t)) { brk.add(t); left--; } }
      const worked = b - a - [...brk].filter(t => t >= a && t < b).length;
      const need = worked > 480 ? 60 : worked > 360 ? 45 : 0; const got = b - a - worked;
      shifts.push({ r, a, b, brk, worked, short: got < need });
    });
    // 同じ日に2回出勤（中抜け）：間は休憩とみなす（休憩不足にしない）
    const perDate = new Map(); shifts.forEach(s => perDate.set(s.r.date, (perDate.get(s.r.date) || []).concat(s)));
    for (const [d, l] of perDate) if (l.length > 1) { M(d.slice(0, 7)).notes.add('split_shift_same_day'); l.forEach(s => { const tot = l.reduce((x, y) => x + y.worked, 0); const gaps = l.length - 1; if (tot <= 480 || gaps) s.short = false; }); }
    shifts.forEach(s => { if (s.short) M(s.r.date.slice(0, 7)).flags.push({ date: s.r.date, flag: 'break_short_or_missing' }); });
    if (emp.basis === 'officer') { months.forEach(m => m.notes.add('officer_hours_ignored')); return months; }
    const dayCount = new Map(), weekCount = new Map(), monthOver = new Map();
    shifts.forEach(s => {
      const d0 = s.r.date, ym = d0.slice(0, 7), m = M(ym), j = job(m, s.r.job || '');
      const w0 = addDay(d0, -((dowOf(d0) - S.weekStart + 7) % 7));
      m.workDates.add(d0); const sh = { night: 0 }; (m.shiftList = m.shiftList || []).push(sh);
      if (dowOf(d0) !== S.legalHoliday) m.baseDates.add(d0);
      for (let t = s.a; t < s.b; t++) {
        if (s.brk.has(t)) continue;
        m.worked++;
        const night = isNight(t, S); if (night) { m.night++; j.night++; sh.night++; }
        const cal = addDay(d0, Math.floor(t / 1440));
        if (dowOf(cal) === S.legalHoliday) { m.holiday++; j.holiday++; if (cal !== d0) m.notes.add('sunday_portion_of_overnight_shift_is_holiday'); continue; }
        const dc = dayCount.get(d0) || 0, wc = weekCount.get(w0) || 0;
        let over = false;
        if (dc >= S.dailyMin) over = true;
        else { dayCount.set(d0, dc + 1); if (S.weeklyMin && wc >= S.weeklyMin) { over = true; m.weekly++; m.notes.add('weekly_40h_overtime'); } else weekCount.set(w0, wc + 1); }
        if (!over) { j.reg++; continue; }
        const mo = (monthOver.get(ym) || 0) + 1; monthOver.set(ym, mo); m.over++;
        if (mo > 3600) { m.over60++; j.over60++; } else j.over++;
      }
    });
    // 遅刻・早退（月給の人、所定労働日）：その日の最初の出勤と最後の退勤で見る
    if (emp.basis === 'monthly') for (const [d, l] of perDate) if (S.schedDow.includes(dowOf(d)) && !(S.companyHolidays || []).includes(d) && (!emp.join || d >= emp.join) && (!emp.leave || d <= emp.leave)) { const a = Math.min(...l.map(x => x.a)), b = Math.max(...l.map(x => x.b)); M(d.slice(0, 7)).lateEarly += Math.max(0, a - S.schedStart) + Math.max(0, S.schedEnd - Math.min(b, 1440)); }
    return months;
  };
  const isNight = (t, S) => { const x = ((t % 1440) + 1440) % 1440; return x >= S.nightFrom || x < S.nightTo; };

  /* ---------- 1人・1か月の総支給 ---------- */
  W.month = (emp, all, ym, S, months) => {
    S = Object.assign(W.defaultSettings(), S || {});
    months = months || W.minutes(emp, all, S);
    const first = `${ym}-01`, last = lastDay(ym);
    const m = months.get(ym) || W.minutes(emp, [], S).get(ym) || { worked: 0, over: 0, over60: 0, night: 0, holiday: 0, paidLeave: 0, absence: 0, lateEarly: 0, workDates: new Set(), baseDates: new Set(), byJob: new Map(), flags: [], notes: new Set(), leaveDates: new Set(), recDates: new Set() };
    const res = { emp: emp.id, ym, include: true, reason: '', flags: [], notes: [...m.notes], t: null, g: null };
    const flag = f => { if (!res.flags.includes(f)) res.flags.push(f); };
    const R = S.rates;
    // 対象外
    if (emp.basis === 'contractor') { res.include = false; res.reason = '業務委託（給与ではなく報酬。支払いの請求書で払う）'; flag('contractor_excluded'); }
    else if (emp.dupOf) { res.include = false; res.reason = `従業員の一覧の二重登録（${emp.dupOf} と同じ人）`; flag('duplicate_employee_record'); }
    if (emp.hasDup && res.include) flag('duplicate_employee_record');
    if (res.include && ((emp.join && emp.join > last) || (emp.leave && emp.leave < first))) { res.include = false; res.reason = emp.join && emp.join > last ? '入社前' : '退職済み'; }
    const zeroT = { worked: 0, over: 0, over60: 0, night: 0, holiday: 0, paidLeave: 0, absence: 0, lateEarly: 0, workDays: 0 };
    const zeroG = { base: 0, over: 0, night: 0, holiday: 0, allowTax: 0, commute: 0, gross: 0, taxable: 0, otherDeduct: 0, resident: 0, notes: [] };
    if (!res.include) { res.t = zeroT; res.g = Object.assign(zeroG, { excluded: res.reason }); res.days = []; res.dayFlags = []; return res; }
    m.flags.forEach(f => flag(f.flag)); res.dayFlags = m.flags;
    // 在籍している所定労働日（入退社の月の日割りに使う）
    const sched = []; for (let d = first; d <= last; d = addDay(d, 1)) if (S.schedDow.includes(dowOf(d)) && !(S.companyHolidays || []).includes(d)) sched.push(d);
    const inEmp = d => (!emp.join || d >= emp.join) && (!emp.leave || d <= emp.leave);
    const enrolled = sched.filter(inEmp);
    const ratio = S.prorate === 'calendar' ? (() => { let n = 0, a = 0; for (let d = first; d <= last; d = addDay(d, 1)) { n++; if (inEmp(d)) a++; } return a / n; })() : enrolled.length / sched.length;
    if (ratio < 1) res.notes.push('prorated_by_scheduled_days');
    const t = { worked: m.worked, over: m.over, over60: m.over60, night: m.night, holiday: m.holiday, paidLeave: m.paidLeave, absence: 0, lateEarly: 0, workDays: m.workDates.size };
    const g = { base: 0, over: 0, night: 0, holiday: 0, allowTax: 0, commute: 0, otherDeduct: 0, resident: 0, notes: [] };
    const allow = emp.allowances || [];
    const monthlyAllow = allow.filter(a => !a.perNight && !a.perDay);
    if (emp.basis === 'officer') {
      t.worked = t.over = t.over60 = t.night = t.holiday = 0; t.workDays = 0; t.paidLeave = 0;
      g.base = emp.amount || 0;
      if (emp.koyo) flag('officer_in_employment_insurance');
    } else if (emp.basis === 'monthly') {
      const base = emp.amount || 0;
      const unitBase = base + monthlyAllow.filter(a => new RegExp(S.unitAllowances).test(a.name)).reduce((x, a) => x + a.amount, 0);
      const unit = unitBase / S.avgMonthlyHours;
      // 欠勤：在籍中の所定労働日に、勤務も有給も記録もない日（打刻もれの日は欠勤にしない＝人が決める）
      const absDays = enrolled.filter(d => !m.recDates.has(d) || (m.absDates && m.absDates.has(d))).length;
      t.absence = absDays; t.lateEarly = m.lateEarly;
      const prorated = ratio < 1 ? yen50(base * ratio) : base;
      const absDed = absDays ? Math.floor(base / sched.length * absDays) : 0;
      const lateDed = m.lateEarly ? Math.floor(base / S.avgMonthlyHours * m.lateEarly / 60) : 0;
      if (absDed) res.notes.push('absence_deducted'); if (lateDed) res.notes.push('late_early_deducted');
      g.base = prorated - absDed - lateDed;
      const calc = yen50(unit * (100 + R.over) / 100 * (m.over - m.over60) / 60 + unit * (100 + R.over60) / 100 * m.over60 / 60);
      g.over = calc;
      if (emp.fixedOT) {
        const fx = ratio < 1 ? yen50(emp.fixedOT.amount * ratio) : emp.fixedOT.amount;
        const need = unit * (100 + R.over) / 100 * emp.fixedOT.hours;
        if (emp.fixedOT.hours && emp.fixedOT.amount < need - 0.5) flag('fixed_overtime_amount_below_stated_hours');
        if (calc > fx) res.notes.push('fixed_overtime_exceeded_difference_paid');
        g.over = Math.max(fx, calc);
      }
      g.night = yen50(unit * R.night / 100 * m.night / 60);
      g.holiday = yen50(unit * (100 + R.holiday) / 100 * m.holiday / 60);
    } else if (emp.basis === 'hourly') {
      const rateOf = j => (emp.rates && emp.rates[j]) || emp.amount || 0;
      let base = 0, over = 0, night = 0, hol = 0;
      for (const [j, x] of m.byJob) { const h = rateOf(j); base += h * x.reg / 60; over += h * (100 + R.over) / 100 * x.over / 60 + h * (100 + R.over60) / 100 * x.over60 / 60; night += h * R.night / 100 * x.night / 60; hol += h * (100 + R.holiday) / 100 * x.holiday / 60; }
      base += m.paidLeave * (emp.amount || 0) * (emp.dailyHours || 8);
      g.base = yen50(base); g.over = yen50(over); g.night = yen50(night); g.holiday = yen50(hol);
      const minRate = Math.min(emp.amount || Infinity, ...Object.values(emp.rates || {}));
      if (S.minWage && minRate < S.minWage) flag('hourly_rate_below_minimum_wage_check');
    } else if (emp.basis === 'daily' && !emp.deemed) {
      const unit = (emp.amount || 0) / (S.dailyMin / 60);
      // 日給は法定休日でない勤務がある日ごと（短くても満額）。日曜は日給を払わず休日の時間給
      g.base = (m.baseDates.size + m.paidLeave) * (emp.amount || 0);
      g.over = yen50(unit * (100 + R.over) / 100 * (m.over - m.over60) / 60 + unit * (100 + R.over60) / 100 * m.over60 / 60);
      g.night = yen50(unit * R.night / 100 * m.night / 60);
      g.holiday = yen50(unit * (100 + R.holiday) / 100 * m.holiday / 60);
      if (S.minWage && unit < S.minWage) flag('hourly_rate_below_minimum_wage_check');
    }
    // ガイド（事業場外みなし）：ツアーの日数 × 日給。日曜は日給×1.35を休日手当に。宿泊手当は泊まった夜の月
    if (emp.deemed) {
      const tours = all.filter(r => r.kind === 'tour'); const seenT = new Set(); let base = 0, hol = 0, nights = 0, worked = 0, holMin = 0; const days = new Set();
      tours.forEach(r => {
        const k = JSON.stringify([r.date, r.tour, r.days, r.nights, r.cancel]); if (seenT.has(k)) { if (r.date.slice(0, 7) === ym) flag('duplicate_rows'); return; } seenT.add(k);
        if (r.cancel === 'prior') { if (r.date.slice(0, 7) === ym) res.notes.push('tour_cancelled_prior_day_0yen'); base += (emp.amount || 0) * S.guide.cancelPriorDay / 100 * (r.date.slice(0, 7) === ym ? 1 : 0); return; }
        if (r.cancel === 'same') { if (r.date.slice(0, 7) === ym) { base += (emp.amount || 0) * S.guide.cancelSameDay / 100; res.notes.push('tour_cancelled_same_day_50pct'); } return; }
        for (let i = 0; i < (r.days || 1); i++) { const d = addDay(r.date, i); if (d.slice(0, 7) !== ym) { res.notes.push('tour_spans_month_boundary'); continue; } if (r.date.slice(0, 7) !== ym) res.notes.push('tour_spans_month_boundary'); if (days.has(d)) continue; days.add(d); worked += S.guide.dayMin; if (dowOf(d) === S.legalHoliday) { hol += (emp.amount || 0) * (100 + R.holiday) / 100; holMin += S.guide.dayMin; } else base += emp.amount || 0; }
        for (let i = 0; i < (r.nights || 0); i++) if (addDay(r.date, i).slice(0, 7) === ym) nights++;
      });
      g.base = yen50(base); g.holiday = yen50(hol); t.worked = worked; t.holiday = holMin; t.workDays = days.size; t.over = t.over60 = t.night = 0; g.over = g.night = 0;
      allow.filter(a => a.perNight).forEach(a => { g.allowTax += a.amount * nights; });
    }
    // 手当（月額のものは入退社の月に日割り）
    if (emp.basis !== 'officer') monthlyAllow.forEach(a => { g.allowTax += ratio < 1 ? yen50(a.amount * ratio) : a.amount; });
    // 会社独自の勤務ごとの手当（例：夜間フロント手当）。打刻もれで外した日は払わない
    const SA = S.shiftAllowance; if (SA && SA.perShift && new RegExp(SA.role).test(emp.job || '') && m.shiftList) { const n = m.shiftList.filter(x => !SA.nightOnly || x.night > 0).length; if (n) { g.allowTax += SA.perShift * n; res.notes.push('night_desk_allowance'); } }
    // 通勤手当：月額は日割り、日額は出勤した日数（同じ日に2回でも1日）。非課税の限度を超えた分は課税の手当へ
    if (emp.commute && emp.commute.amount && emp.basis !== 'officer') {
      const amt = emp.commute.perDay ? emp.commute.amount * t.workDays : (ratio < 1 ? yen50(emp.commute.amount * ratio) : emp.commute.amount);
      const lim = emp.commute.method === 'car' ? (S.commute.byKm.find(([k]) => (emp.commute.km || 0) < k) || [0, 0])[1] : S.commute.public;
      g.commute = Math.min(amt, lim); if (amt > lim) { g.allowTax += amt - lim; res.notes.push('commute_over_nontaxable_limit'); }
    }
    // 寮費・食費（日額 × その月に寮にいた日数。協定があるときだけ引ける → 運用で確認）
    if (emp.dorm || emp.meal) { const a = [emp.dormFrom || emp.join || first, first].sort()[1], b = [emp.dormTo || emp.leave || last, last].sort()[0]; const n = a <= b ? C.days(b, a) + 1 : 0; g.otherDeduct = (emp.dorm + emp.meal) * n; }
    // 住民税：6月と7月以降で額が違う。空欄・普通徴収は0
    const r = emp.resident || {}; g.resident = (ym.slice(5) === '06' ? r.june : r.other) || 0;
    if (r.blank && (S.residentNewHireSince ? emp.join && emp.join >= S.residentNewHireSince && emp.basis !== 'officer' : emp.basis === 'monthly') || /切替|普通徴収/.test(emp.memo || '') && !g.resident) flag('resident_tax_check_new_hire');
    if (emp.leave && emp.leave.slice(0, 7) === ym) flag('resident_tax_leaver_collection_method');
    if (emp.shaho && !emp.healthStd) flag('standard_remuneration_missing');
    if (t.over > S.over45) flag('over_45h_check_36_agreement');
    if (t.over60 > 0) flag('over_60h_overtime');
    g.taxable = g.base + g.over + g.night + g.holiday + g.allowTax;
    g.gross = g.taxable + g.commute;
    res.t = t; res.g = g; res.notes = [...new Set(res.notes)];
    return res;
  };
  // 旧い呼び方（業務委託の判定だけ使う所がある）
  W.gross = (emp, m) => (emp.type === '業務委託' || emp.basis === 'contractor') ? { excluded: '業務委託（給与ではなく報酬）' } : (m && m.g) || {};

  /* ---------- 控除 ---------- */
  W.deduct = (emp, g, ym, S) => {
    S = Object.assign(W.defaultSettings(), S || {});
    const d = { health: 0, care: 0, child: 0, pension: 0, employment: 0, income: 0, resident: 0, other: 0, notes: [], ask: [] };
    if (g.excluded) { d.total = 0; d.net = 0; return d; }
    const ins = pick(S.insurance, ym); const wt = pick(S.withholding, ym);
    if (emp.shaho && emp.healthStd && ins) {
      d.health = yenIns(emp.healthStd * ins.health / 200); d.child = yenIns(emp.healthStd * (ins.child || 0) / 200);
      if (emp.care) d.care = yenIns(emp.healthStd * ins.care / 200);
      d.pension = yenIns((emp.pensionStd || Math.min(Math.max(emp.healthStd, 88000), 650000)) * ins.pension / 200);
    }
    if (emp.koyo && emp.basis !== 'officer' && ins) d.employment = yenIns(g.gross * ins.employment / 100);
    const social = d.health + d.care + d.child + d.pension + d.employment;
    const A = g.taxable - social;
    if (emp.kou === false) d.ask.push('乙欄の人：税額表（乙欄）で確かめてください（計算式は甲欄だけ）');
    else if (wt && A > 0) d.income = W.incomeTax(A, emp.deps || 0, wt);
    d.resident = g.resident != null ? g.resident : 0;
    d.other = (g.otherDeduct || 0) + (emp.otherDeduct || []).reduce((a, x) => a + x.amount, 0);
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
    (state.employees || []).forEach(emp0 => {
      const emp = Object.assign({}, emp0);
      if (!emp.basis) emp.basis = emp.type === '業務委託' ? 'contractor' : emp.type === '役員' ? 'officer' : emp.hourly ? 'hourly' : emp.daily ? 'daily' : 'monthly';
      if (emp.amount == null) emp.amount = emp.hourly || emp.daily || emp.monthly || 0;
      const recs = (state.attendance || []).filter(r => r.emp === emp.id && r.date);
      const res = W.month(emp, recs, ym, S);
      const ov = ((state.payrollOverrides || {})[ym] || {})[emp.id] || {};
      const g = Object.assign(res.g, ov.gross || {});
      const d = W.deduct(emp, g, ym, S); Object.assign(d, ov.deduct || {});
      const ask = d.ask.slice();
      res.flags.forEach(f => { const days = (res.dayFlags || []).filter(x => x.flag === f).map(x => x.date.slice(5).replace('-', '/')); ask.push((FLAG_JA[f] || f) + (days.length ? `（${[...new Set(days)].join('、')}）` : '')); });
      g.notes = res.notes.map(n => NOTE_JA[n] || n);
      out.push({ emp, m: { t: res.t, flags: res.dayFlags || [] }, g, d, ask, flags: res.flags, notes: res.notes, include: res.include, reason: res.reason });
    });
    // 勤怠にあるのに、従業員の一覧にない名前
    const known = new Set((state.employees || []).map(e => e.id));
    const stray = [...new Set((state.attendance || []).filter(r => r.date && r.date.slice(0, 7) === ym && (!r.emp || !known.has(r.emp))).map(r => r.name || '?'))];
    out.unknownNames = stray;
    return out;
  };
  const FLAG_JA = {
    missing_clock_out: '退勤の打刻がありません。その日は計算から外しました', missing_clock_in: '出勤の打刻がありません。その日は計算から外しました',
    break_short_or_missing: '休憩が法律の時間（6時間超で45分・8時間超で60分）より短いか、記録がありません。記録どおり全額払っています',
    duplicate_rows: 'まったく同じ行が2回あります（1回として数えました）', too_long: '20時間を超える勤務（打刻の間違い？）',
    input_typo_autocorrected: '時刻の打ち間違い（英字のOなど）を直して読みました', officer_in_employment_insurance: '役員なのに雇用保険「加入」になっています',
    fixed_overtime_amount_below_stated_hours: '固定残業代が「○時間分」として計算上足りません', over_45h_check_36_agreement: '時間外が月45時間を超えました（36協定の確認）',
    over_60h_overtime: '時間外が月60時間を超えました（超えた分は50%増し）', resident_tax_check_new_hire: '住民税が空欄です（特別徴収の切替がまだ？）',
    resident_tax_leaver_collection_method: '今月退職：住民税を一括で引くか、普通徴収に切り替えるか決めてください', standard_remuneration_missing: '社会保険に入っているのに標準報酬月額が空欄です',
    contractor_excluded: '業務委託なので給与に入れていません（請求書で払う）', hourly_rate_below_minimum_wage_check: '時給が最低賃金（設定の額）より低い可能性があります',
    duplicate_employee_record: '従業員の一覧で二重登録の可能性（同じ勤怠コード・同じ名前）。後の行は対象外にしました'
  };
  const NOTE_JA = {
    officer_hours_ignored: '役員なので勤怠があっても時間では計算しません', commute_over_nontaxable_limit: '通勤手当の非課税の限度を超えた分は課税の手当にしました',
    fixed_overtime_exceeded_difference_paid: '固定残業代を超えたので、計算した額で払います', weekly_40h_overtime: '週40時間を超えた分を時間外にしました',
    absence_deducted: '欠勤を引きました', late_early_deducted: '遅刻・早退を引きました', prorated_by_scheduled_days: '入社・退職の月なので所定日数で日割りしました',
    split_shift_same_day: '同じ日に2回の勤務（中抜け）', shift_crosses_midnight: '日をまたぐ勤務は始まった日の勤務にしました',
    sunday_portion_of_overnight_shift_is_holiday: '日曜の0時を過ぎた分は休日労働にしました', shift_crosses_month_end_counted_in_start_month: '月をまたぐ勤務は始まった月に入れました',
    tour_cancelled_same_day_50pct: '当日中止のツアーは日給の50%', tour_spans_month_boundary: '月をまたぐツアーは日ごとにその月へ', tour_cancelled_prior_day_0yen: '前日までに中止のツアーは0円'
  };
  W.FLAG_JA = FLAG_JA; W.NOTE_JA = NOTE_JA;

  /* ---------- 明細（文字） ---------- */
  W.payslip = (r, ym) => {
    const g = r.g, d = r.d, L = [];
    const row = (k, v) => v ? L.push(`${k}\t${v.toLocaleString()}円`) : null;
    L.push(`給与明細　${ym.replace('-', '年')}月分　${r.emp.name}`);
    L.push('【支給】'); row('基本給', g.base); row('時間外手当', g.over); row('深夜手当', g.night); row('休日手当', g.holiday); row('手当', g.allowTax); row('通勤手当（非課税）', g.commute);
    L.push(`総支給額\t${g.gross.toLocaleString()}円`);
    L.push('【控除】'); row('健康保険', d.health); row('介護保険', d.care); row('子ども・子育て支援金', d.child); row('厚生年金', d.pension); row('雇用保険', d.employment); row('所得税', d.income); row('住民税', d.resident); row('その他（寮費・食費など）', d.other);
    L.push(`控除合計\t${(d.total || 0).toLocaleString()}円`); L.push(`差引支給額\t${(d.net || 0).toLocaleString()}円`);
    const t = r.m.t; L.push(`【勤怠】出勤 ${t.workDays}日　労働 ${(t.worked / 60).toFixed(2)}時間　時間外 ${(t.over / 60).toFixed(2)}　深夜 ${(t.night / 60).toFixed(2)}　休日 ${(t.holiday / 60).toFixed(2)}　有給 ${t.paidLeave}日`);
    if (g.notes && g.notes.length) L.push('【説明】' + g.notes.join('／'));
    return L.join('\n');
  };

  root.Payroll = W;
  if (typeof module !== 'undefined') module.exports = W;
})(typeof window !== 'undefined' ? window : globalThis);
