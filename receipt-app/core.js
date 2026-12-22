/* クレカ・レシート集計 — 計算の中身（画面なし）
 * ブラウザでも Node でも同じコードが動く。同じ入力なら毎回同じ結果を返す。
 * AI はここに入らない（AI の役目は写真→文字まで。文字→項目はこのプログラム）。
 */
(function (root) {
  'use strict';
  const C = {};

  /* ---------- 文字のそろえ ---------- */
  const SMALL = 'ァィゥェォッャュョヮ', BIG = 'アイウエオツヤユヨワ';
  C.nfkc = s => String(s == null ? '' : s).normalize('NFKC');
  C.normName = s => {
    let t = C.nfkc(s).toLowerCase();
    t = t.replace(/[\u3041-\u3096]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60));
    t = t.replace(/[ァィゥェォッャュョヮ]/g, c => BIG[SMALL.indexOf(c)]);
    t = t.replace(/株式会社|有限会社|合同会社|\(株\)|\(有\)|カブシキガイシヤ|カ\)/g, '');
    t = t.replace(/[\s・\-ー_.*,、。'"()（）\[\]【】「」&\/#:;!?|]/g, '');
    return t;
  };
  const bigrams = s => { const a = []; for (let i = 0; i < s.length - 1; i++) a.push(s.slice(i, i + 2)); return a; };
  C.sim = (a, b) => {
    a = C.normName(a); b = C.normName(b);
    if (!a || !b) return 0;
    if (a.length >= 3 && b.includes(a) || b.length >= 3 && a.includes(b)) return 1;
    const A = bigrams(a), B = bigrams(b);
    if (!A.length || !B.length) return a === b ? 1 : 0;
    const m = new Map(); A.forEach(x => m.set(x, (m.get(x) || 0) + 1));
    let hit = 0; B.forEach(x => { const n = m.get(x); if (n) { hit++; m.set(x, n - 1); } });
    return 2 * hit / (A.length + B.length);
  };

  /* ---------- 日付 ---------- */
  const pad = n => String(n).padStart(2, '0');
  const mk = (y, m, d) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2000 && y < 2100) ? `${y}-${pad(m)}-${pad(d)}` : null;
  C.parseDate = s => {
    s = C.fixOcr(C.nfkc(s));
    let m;
    if ((m = s.match(/(20\d{2})\s*[年\/\-.]\s*(\d{1,2})\s*[月\/\-.]\s*(\d{1,2})/))) return mk(+m[1], +m[2], +m[3]);
    if ((m = s.match(/(?:令和|R)\s*(\d{1,2})\s*[年.\/\-]\s*(\d{1,2})\s*[月.\/\-]\s*(\d{1,2})/i))) return mk(2018 + +m[1], +m[2], +m[3]);
    const EN = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
    if ((m = s.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2}),?\s+(20\d{2})/i))) return mk(+m[3], EN[m[1].toLowerCase()], +m[2]);
    if ((m = s.match(/(?:^|[^\d])(\d{2})\s*[\/\-.]\s*(\d{1,2})\s*[\/\-.]\s*(\d{1,2})(?!\d)/))) return mk(2000 + +m[1], +m[2], +m[3]);
    return null;
  };
  C.days = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);

  /* ---------- OCR のよくある誤読をなおす（数字のとなりだけ） ---------- */
  C.fixOcr = s => String(s)
    .replace(/(^|[^A-Za-z])[Yy](?=\s*\d)/g, '$1¥')
    .replace(/\\(?=\s*\d)/g, '¥')
    .replace(/(?<=\d[,.]?)[Oo]|[Oo](?=[,.]?\d)/g, '0')
    .replace(/(?<=\d[,.]?)[Oo]/g, '0')   // 「9,8OO」の2つ目の O
    .replace(/(?<=[\d,¥\/\-.])[lI|]|[lI|](?=\d)/g, '1');

  C.num = s => { const m = C.fixOcr(C.nfkc(s)).replace(/\d+\s*点/g, '').replace(/-\s*¥\s*/g, '-').replace(/¥\s*/g, '').match(/-?\d[\d,]*/g); return m ? m.map(x => +x.replace(/,/g, '')) : []; };

  /* ---------- レシート文字 → 項目 ---------- */
  const TOTAL_KEYS = ['合計金額', 'お買上計', 'お買上げ計', 'お買い上げ計', '領収金額', 'お支払金額', 'お支払い金額', '合計', 'ご利用額', 'ご利用金額', '駐車料金', '金額'];
  const SKIP_TOTAL = /小計|対象|内税|外税|消費税|税率|点数|内訳|税額|割引|値引|お預|お釣|釣銭/;
  const CASH_RE = /お預り|お預かり|預り金|お釣り|お釣|おつり|釣銭|釣り銭|現金/;
  const CARD_RE = /クレジット|VISA|MASTER|JCB|AMEX|DINERS|CREDIT|承認番号|QUICPay|(カード|ｶｰﾄﾞ)\s*(支払|払い|決済|売上|ご利用)/i;
  // 電子マネー・QR決済の印（チャージ済みのお金で払ったもの）。QUICPay・iD はカードの後払いなので含めない
  const EMONEY_RE = /Suica|PASMO|ICOCA|交通系\s*IC|PayPay|楽天\s*Edy|楽天ペイ|WAON|nanaco|d払い|au\s*PAY|メルペイ|電子マネー/i;
  const NOT_STORE = /領収|レシート|receipt|いらっしゃいませ|ありがとう|ご来店|^\s*[TＴ]\s?\d|電話|TEL|〒|^\d|^¥|様$|^上記|但し/i;

  // ctx.uploaded_at：年が書かれていないレシート（「12月30日」だけ）の年を、撮った日から決めるのに使う
  C.readReceipt = (text, ctx) => {
    const lines = String(text || '').split(/\r?\n/).map(l => C.nfkc(l).trim()
      .replace(/(?<=[^\x00-\x7F])[ \t]+(?=[^\x00-\x7F])/g, '')   // 「合 計」→「合計」
      .replace(/-\s*¥\s*/g, '-¥').replace(/¥\s*-/g, '-¥')
      .replace(/¥[\d ,]*\d/g, m => m.replace(/ /g, ''))).filter(Boolean);   // 「¥ 4 4 , 000」→「¥44,000」
    const all = lines.join('\n');
    const out = { date: null, total: null, store: null, cash: CASH_RE.test(all), card: CARD_RE.test(all), emoney: EMONEY_RE.test(all) && !CARD_RE.test(all), tnum: null, items: [], problems: [] };
    const exitL = lines.find(l => /出庫|出場/.test(l) && C.parseDate(l));   // 駐車場は出た日
    if (exitL) out.date = C.parseDate(exitL);
    else for (const l of lines) { const d = C.parseDate(l); if (d) { out.date = d; break; } }
    if (!out.date && ctx && ctx.uploaded_at) {
      const md = all.match(/(?:^|[^\d])(\d{1,2})\s*月\s*(\d{1,2})\s*日/), up = String(ctx.uploaded_at).slice(0, 10);
      if (md) { let y = +up.slice(0, 4), d = mk(y, +md[1], +md[2]); if (d && d > up) d = mk(y - 1, +md[1], +md[2]); if (d) { out.date = d; out.yearFromUpload = true; } }
    }
    // 外貨（$ や USD だけで円の金額がない）：円の金額はカード明細で決まる
    if (!/¥|円/.test(all) && /\$\s*\d|USD/.test(all)) { out.currency = 'USD'; const f = all.match(/(?:Total|Amount paid|合計)[^\d$]*\$?\s*([\d,]+\.?\d*)/i); if (f) out.foreignTotal = +f[1].replace(/,/g, ''); }
    for (const key of TOTAL_KEYS) {
      for (let i = 0; i < lines.length && out.total == null; i++) {
        const l = lines[i];
        if (!l.includes(key) || SKIP_TOTAL.test(l.replace(key, ''))) continue;
        if (key === '金額' && /[小税]/.test(l)) continue;
        let after = l.slice(l.indexOf(key) + key.length);
        let n = C.num(after);
        if (!n.length && lines[i + 1]) n = C.num(lines[i + 1]);
        if (n.length) out.total = n[n.length - 1];
      }
      if (out.total != null) break;
    }
    // 「合計」の言葉がないレシート（「お会計 2名様 ¥9,800」「灯油 96L ¥12,096」）：¥の付いた金額のうち一番大きいもの（人が確かめる印を付ける）
    if (out.total == null && !/領収/.test(all)) { const ys = lines.filter(l => /¥\s*[\d,]+/.test(l) && !/内消費税|内税|消費税|税\s*¥|お預|釣/.test(l)).map(l => C.num(l.slice(l.indexOf('¥'))).shift()).filter(v => v != null && v > 0); if (ys.length) { out.total = Math.max(...ys); out.totalGuessed = true; } }
    // 手書きの領収書など「合計」の言葉がないもの：¥で始まる行の金額
    if (out.total == null && /領収/.test(all)) { const l = lines.find(x => /^¥\s*[\d,]+/.test(x)); if (l) out.total = C.num(l)[0]; }
    // カードで払った分の金額（現金と併用のとき合計と違う）
    const cl = lines.find(l => CARD_RE.test(l) && C.num(l).length); if (cl) { const v = C.num(cl).pop(); if (v !== out.total) out.cardAmount = v; }
    const t = all.replace(/\s/g, '').match(/T\d{13}/); if (t) out.tnum = t[0];
    out.store = lines.find(l => !NOT_STORE.test(l) && !C.parseDate(l) && /[ぁ-んァ-ヶ一-龠A-Za-z]{2}/.test(l) && !/[¥]\s*\d|\d{3,}/.test(l)) || null;
    out.items = lines.filter(l => !/レジ|責|No\.|単価|@|^\s*¥|x\s*\d+点|TEL|電話|〒|\d{2,4}-\d{2,4}-\d{3,4}|T\d{13}|登録番号/i.test(l) && /[¥]\s*[\d,]+|[\d,]{3,}\s*$/.test(l) && !SKIP_TOTAL.test(l) && !TOTAL_KEYS.some(k => l.includes(k)) && !C.parseDate(l)).slice(0, 6)
      .map(l => l.replace(/[¥]?\s*[\d,]+\s*円?\s*$/, '').trim()).filter(x => x && !/^\d/.test(x));
    out.taxLines = C.readTaxLines(lines, out.total, /非課税/.test(all));
    if (!out.date) out.problems.push('日付が読めない');
    if (out.total == null) out.problems.push(out.currency ? '外貨のため円の金額がない' : '合計が読めない');
    return out;
  };

  /* ---------- 税率ごとの金額（レシートの「8%対象」「10%対象」の行） ---------- */
  // 返す形：[{rate:'10%'|'8%'|'非課税', amount:税込金額, tax:消費税額|null}]。読めなければ null。
  C.readTaxLines = (lines, total, hasExempt) => {
    const found = [];
    lines.forEach(l => {
      const m = l.match(/(10|8)\s*%\s*(?:対象|課税|タイプ|税率対象)/); if (!m) return;
      const rest = l.slice(l.indexOf(m[0]) + m[0].length);
      const nums = C.num(rest); if (!nums.length) return;
      const tm = rest.match(/(?:内消費税|消費税|税)[^\d-]*([\d,]+)/);
      found.push({ rate: m[1] + '%', amount: nums[0], tax: tm ? +tm[1].replace(/,/g, '') : null });
    });
    // 「消費税(10%) ¥398」のように税率が1つだけ書かれた外税のレシート
    if (!found.length && total != null) {
      const ts = lines.map(l => l.match(/消費税\s*[(（]?\s*(10|8)\s*%/)).filter(Boolean);
      if (ts.length === 1) return [{ rate: ts[0][1] + '%', amount: total, tax: null }];
    }
    if (!found.length || total == null) return null;
    let sum = found.reduce((a, x) => a + x.amount, 0);
    // 外税（税抜の金額が書かれている）なら、税を足して税込にそろえる
    const sumIn = found.reduce((a, x) => a + x.amount + (x.tax || 0), 0);
    if (sum !== total && sumIn <= total && found.every(x => x.tax != null)) { found.forEach(x => { x.amount += x.tax; }); sum = sumIn; }
    if (sum === total) return found;
    if (sum < total && hasExempt) return found.concat({ rate: '非課税', amount: total - sum, tax: 0 });
    // 一部の税率の行しか読めなかった：残りは「不明（仮）」として人に見せる
    if (sum < total) return found.concat({ rate: '不明', amount: total - sum, tax: null, guessed: true });
    return null;
  };

  /* ---------- CSV ---------- */
  C.decode = buf => {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(u8).replace(/^\uFEFF/, ''); }
    catch (e) { return new TextDecoder('shift_jis').decode(u8); }
  };
  C.parseCSV = text => {
    const rows = []; let row = [], f = '', q = false;
    text = String(text).replace(/^\uFEFF/, '');
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
      else f += c;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows.filter(r => r.some(x => String(x).trim() !== ''));
  };
  const findCol = (h, res) => { for (const re of res) { const i = h.findIndex(x => re.test(C.nfkc(x))); if (i >= 0) return i; } return -1; };

  // カード明細：列名を見て自動で「日付・お店・金額」を探す（カード会社ごとに形が違うため）
  C.readCardCsv = (text, cardName, fileName) => {
    const rows = C.parseCSV(text);
    let hi = rows.findIndex(r => findCol(r, [/利用日|日付|取引日|購入日/]) >= 0 && findCol(r, [/金額/]) >= 0);
    if (hi < 0) throw new Error('カード明細の見出し行（日付・金額）が見つかりません');
    const h = rows[hi];
    const di = findCol(h, [/^ご?利用日$/, /利用日|日付|取引日|購入日/]);
    const si = findCol(h, [/利用店|利用先|店名|加盟店|摘要|内容|ご利用先/]);
    const ai = findCol(h, [/^ご?利用金額/, /利用金額|ご利用金額/, /^金額/, /金額/]);
    const out = [], seen = {};
    rows.slice(hi + 1).forEach((r, k) => {
      const date = C.parseDate(r[di] || ''); const amount = C.num(r[ai] || '')[0];
      if (!date || amount == null || isNaN(amount)) return;
      const payee = (r[si] || '').trim();
      const key = `${cardName}|${date}|${amount}|${C.normName(payee)}`; seen[key] = (seen[key] || 0) + 1;
      out.push({ id: `${key}#${seen[key]}`, card: cardName, file: fileName || '', line: k + 1, date, payee, amount });
    });
    return out;
  };

  // プラットフォーム明細（Amazon 注文履歴など）：注文ごとにまとめる
  C.readPlatformCsv = (text, platform, fileName) => {
    const rows = C.parseCSV(text); const h = rows[0];
    const di = findCol(h, [/注文日|請求日|日付|取引日/]);
    const oi = findCol(h, [/注文番号|取引ID|請求書番号|ID/]);
    const ni = findCol(h, [/商品名|品名|内容|キャンペーン/]);
    const ti = findCol(h, [/注文合計|合計|請求額|金額/]);
    const pi = findCol(h, [/支払い?方法/]);
    const map = new Map();
    rows.slice(1).forEach((r, k) => {
      const ref = (oi >= 0 ? r[oi] : '') || `${platform}-${k + 1}`;
      const date = C.parseDate(r[di] || ''); const total = C.num(r[ti] || '')[0];
      if (!date || total == null) return;
      if (!map.has(ref)) map.set(ref, { id: `${platform}|${ref}`, platform, ref, file: fileName || '', date, total, pay: pi >= 0 ? r[pi] : '', items: [] });
      if (ni >= 0 && r[ni]) map.get(ref).items.push(r[ni]);
    });
    return [...map.values()];
  };

  /* ---------- 既定の設定（全部、画面から変えられる） ---------- */
  C.defaultSettings = () => ({
    businesses: ['事業A', '事業B'],
    // 区分＝勘定科目の名前。会計ソフトの科目名に合わせて書き換える
    categories: ['仕入高', '消耗品費', '車両費', '荷造運賃', '広告宣伝費', '通信費', '支払手数料', '旅費交通費', '会議費', '接待交際費', '修繕費', '水道光熱費', '雑費'],
    defaultRate: '10%',        // レシートに税率の行がないときに仮に置く税率（人が直せる）
    checkInvoiceNo: true,      // 証拠にインボイスの登録番号（T＋13桁）が見つからない行に印を付ける
    payAccount: { card: '未払金', cash: '現金', emoney: '電子マネー' },
    // チャージ（Suica・PayPay などへの入金）は経費ではなくお金の移動。使ったときに経費にする（freee の「口座振替」と同じ考え方）
    transferAccount: '電子マネー',
    allocRestAccount: '事業主貸', // 按分で事業以外になる分の科目（法人なら別の科目に変える）
    exportFormat: 'mf',        // 会計ソフトの取り込み形式：mf / freee / list（一覧）
    staleDays: 40,             // カード明細がこの日数より古いと知らせる
    cards: [],                 // {name, business}
    rules: [],                 // {word, business, category, memo(内容), rate, noEvidence, transfer}
    alloc: [],                 // {category, from:'MM-DD', to:'MM-DD', share:% , label}
    tolDays: 5, platformTolDays: 10,
    users: ['本人', 'ディレクター'], user: '本人'
  });

  /* ---------- 突き合わせ本体 ---------- */
  // state.decisions は人が答えた内容。毎回、自動の判断より先に当てる。
  C.compute = state => {
    const S = state.settings, D = state.decisions || [];
    const rows = (state.cardRows || []).slice();
    const recs = (state.receipts || []).filter(r => !r.mergedInto).map(r => ({ ...r, ext: r.manual ? { ...C.readReceipt(r.text, r), ...r.manual, problems: [] } : C.readReceipt(r.text, r) }));
    const payOv = new Map((state.decisions || []).filter(d => d.type === 'platpay').map(d => [d.platform, d.pay]));
    const plats = (state.platform || []).map(p => payOv.has(p.id) ? { ...p, pay: payOv.get(p.id) } : p);
    const dec = (type) => D.filter(d => d.type === type);
    const res = { link: new Map(), linkBy: new Map(), whatIs: [], dupOf: new Map(), method: new Map(), why: new Map() };
    const setLink = (rowId, evid, how) => { res.link.set(rowId, (res.link.get(rowId) || []).concat(evid)); res.linkBy.set(evid, { row: rowId, how }); };

    /* 1. 重複（人の答え → 自動の疑い） */
    const notDup = new Set(dec('notdup').map(d => d.receipt));
    dec('dup').forEach(d => res.dupOf.set(d.receipt, { of: d.of, how: '人' }));
    const sorted = recs.slice().sort((a, b) => String(a.uploaded_at).localeCompare(String(b.uploaded_at)) || a.id.localeCompare(b.id));
    const suspect = new Map();
    for (let i = 0; i < sorted.length; i++) {
      const b = sorted[i]; if (res.dupOf.has(b.id) || notDup.has(b.id)) continue;
      for (let j = 0; j < i; j++) {
        const a = sorted[j]; if (res.dupOf.has(a.id)) continue;
        const same = a.ext.total != null && a.ext.total === b.ext.total && a.ext.date && a.ext.date === b.ext.date && C.sim(a.ext.store, b.ext.store) >= 0.5;
        const textSame = C.sim(a.text.slice(0, 400), b.text.slice(0, 400)) >= 0.9;
        if (same || textSame) { suspect.set(b.id, a.id); break; }
      }
    }
    // チャットで「読めない写真 → すぐ撮り直し」と送られたもの：読めない方を重複の疑いにする（人が確かめる）
    recs.forEach(r => { if (r.retakeBy && !res.dupOf.has(r.id) && !notDup.has(r.id) && recs.some(x => x.id === r.retakeBy)) suspect.set(r.id, r.retakeBy); });
    const live = recs.filter(r => !res.dupOf.has(r.id) && !suspect.has(r.id));

    /* 2. 人が付けたひも付け */
    const forced = new Set();
    dec('link').forEach(d => { setLink(d.row, d.evidence, '人'); forced.add(d.row); });
    dec('cash').forEach(d => res.method.set(d.receipt, { m: '現金', how: '人' }));
    dec('method').forEach(d => res.method.set(d.receipt, { m: d.method, how: '人' }));
    const okNoEv = new Set(dec('noevidence').map(d => d.row));
    const isTransfer = new Set(dec('transfer').map(d => d.row));
    rows.forEach(r => { if (ruleFor(S, r.payee).transfer) isTransfer.add(r.id); });

    /* 3. 候補づくり：金額が同じで、日付が近いもの */
    const evAll = [
      ...live.filter(r => !res.linkBy.has(r.id) && !res.method.has(r.id)).map(r => ({ id: r.id, kind: 'receipt', date: r.ext.date, amount: r.ext.total, alt: r.ext.cardAmount, name: r.ext.store, tol: S.tolDays, cashOnly: r.ext.cash && !r.ext.card })),
      ...plats.filter(p => !res.linkBy.has(p.id) && !/ギフト|残高|ポイント/.test(p.pay || '')).map(p => ({ id: p.id, kind: 'platform', date: p.date, amount: p.total, name: p.platform, tol: S.platformTolDays }))
    ].filter(e => e.date && e.amount != null);
    const open = rows.filter(r => !forced.has(r.id));
    const cand = new Map(), back = new Map();
    open.forEach(r => {
      const list = evAll.filter(e => (e.amount === r.amount || e.alt === r.amount) && r.amount !== 0 && Math.abs(C.days(r.date, e.date)) <= e.tol)
        .map(e => ({ e, s: e.kind === 'platform' ? Math.max(C.sim(r.payee, e.name), /amazon|アマゾン/.test(C.normName(r.payee)) && /amazon/i.test(e.name) ? 1 : 0, /facebk|meta|facebook/.test(C.normName(r.payee)) && /meta|facebook/i.test(e.name) ? 1 : 0) : C.sim(r.payee, e.name) }))
        // 現金の印だけのレシートは、お店の名前も合うときだけ候補にする
        .filter(x => !(x.e.cashOnly && x.s < 0.5));
      cand.set(r.id, list);
      list.forEach(x => back.set(x.e.id, (back.get(x.e.id) || []).concat({ row: r.id, s: x.s })));
    });

    /* 4. 一対一で決まるものから順に決める */
    const usedE = new Set(), usedR = new Set();
    let changed = true;
    while (changed) {
      changed = false;
      for (const r of open) {
        if (usedR.has(r.id)) continue;
        const c = cand.get(r.id).filter(x => !usedE.has(x.e.id));
        if (c.length !== 1) continue;
        const other = (back.get(c[0].e.id) || []).filter(b => !usedR.has(b.row));
        if (other.length !== 1) continue;
        setLink(r.id, c[0].e.id, '自動（金額・日付）'); usedE.add(c[0].e.id); usedR.add(r.id); changed = true;
      }
      // 候補が複数でも、お店の名前で一つにしぼれるもの
      for (const r of open) {
        if (usedR.has(r.id)) continue;
        const c = cand.get(r.id).filter(x => !usedE.has(x.e.id)).sort((a, b) => b.s - a.s);
        if (c.length < 2) continue;
        if (!(c[0].s >= 0.5 && c[1].s < 0.25)) continue;
        const rivals = (back.get(c[0].e.id) || []).filter(b => !usedR.has(b.row) && b.row !== r.id && b.s >= 0.25);
        if (rivals.length) continue;
        setLink(r.id, c[0].e.id, '自動（金額・日付・店名）'); usedE.add(c[0].e.id); usedR.add(r.id); changed = true;
      }
    }

    /* 5. Amazon などの分割請求：1つの注文 = カード明細2行の合計 */
    plats.filter(p => !res.linkBy.has(p.id) && !usedE.has(p.id) && !/ギフト|残高|ポイント/.test(p.pay || '')).forEach(p => {
      const pool = open.filter(r => !usedR.has(r.id) && !(cand.get(r.id) || []).some(x => !usedE.has(x.e.id)) && Math.abs(C.days(r.date, p.date)) <= S.platformTolDays && C.sim(r.payee, p.platform) + (/amazon|アマゾン/.test(C.normName(r.payee)) && /amazon/i.test(p.platform) ? 1 : 0) >= 0.5);
      const hits = [];
      for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) if (pool[i].amount + pool[j].amount === p.total) hits.push([pool[i], pool[j]]);
      if (hits.length === 1) hits[0].forEach(r => { setLink(r.id, p.id, '自動（分割請求）'); usedR.add(r.id); }), usedE.add(p.id);
    });

    /* 6. 残ったものを「これ何？」へ */
    const latest = rows.reduce((m, r) => r.date > m ? r.date : m, '');
    open.forEach(r => {
      if (usedR.has(r.id)) return;
      const c = (cand.get(r.id) || []).filter(x => !usedE.has(x.e.id));
      if (c.length) res.whatIs.push({ kind: 'ambiguous', row: r.id, options: c.map(x => x.e.id), q: '同じ金額の候補が複数あります。どれですか？' });
      else if (isTransfer.has(r.id)) return;
      else if (r.amount < 0) { if (!okNoEv.has(r.id)) res.whatIs.push({ kind: 'refund', row: r.id, q: '返金です。何の返金ですか？' }); }
      else if (!okNoEv.has(r.id) && !ruleFor(S, r.payee).noEvidence) res.whatIs.push({ kind: 'noevidence', row: r.id, q: 'このカード明細のレシート・明細が見つかりません' });
    });
    const ambE = new Set(res.whatIs.filter(w => w.kind === 'ambiguous').flatMap(w => w.options));
    recs.forEach(r => {
      if (res.dupOf.has(r.id)) return;
      if (suspect.has(r.id)) { res.whatIs.push({ kind: 'dup', receipt: r.id, of: suspect.get(r.id), q: '同じレシートが2回登録されていませんか？' }); return; }
      if (res.linkBy.has(r.id) || res.method.has(r.id) || ambE.has(r.id)) return;
      const e = r.ext;
      if (e.currency && e.total == null) {
        // 外貨：金額では探せないので、店名と日付が近いカード明細を候補に出す（人が選ぶ）
        const used = new Set(res.link.keys());
        const opts = rows.filter(x => !used.has(x.id) && e.date && Math.abs(C.days(x.date, e.date)) <= 5 && C.sim(x.payee, e.store) >= 0.4).map(x => x.id);
        res.whatIs.push({ kind: 'foreign', receipt: r.id, rows: opts, q: `外貨のレシートです（${e.currency} ${e.foreignTotal != null ? e.foreignTotal : '?'}）。どのカード明細ですか？` });
      } else if (e.problems.length) res.whatIs.push({ kind: 'unreadable', receipt: r.id, q: `読み取れない所があります（${e.problems.join('・')}）` });
      else if (e.cash && e.card) res.whatIs.push({ kind: 'mixed', receipt: r.id, q: '現金とカードの両方の印があります。どちらで払いましたか？' });
      else if (e.emoney && !e.cash) res.method.set(r.id, { m: '電子マネー・QR', how: '自動（電子マネーの印）' });
      else if (e.cash) res.method.set(r.id, { m: '現金', how: '自動（お預り・お釣り）' });
      else if (e.card && latest && C.days(latest, e.date) <= S.tolDays) res.method.set(r.id, { m: '翌月明細待ち', how: '自動' });
      else if (e.card) res.whatIs.push({ kind: 'cardmissing', receipt: r.id, q: 'カード払いの印がありますが、カード明細に見つかりません' });
      else res.whatIs.push({ kind: 'unknownpay', receipt: r.id, q: '現金かカードか分かりません' });
    });
    plats.forEach(p => {
      if (res.linkBy.has(p.id) || usedE.has(p.id) || ambE.has(p.id)) return;
      if (/ギフト|残高|ポイント/.test(p.pay || '')) return; // カード以外で払った注文 → 取引一覧に独立した行として出す
      res.whatIs.push({ kind: 'platformmissing', platform: p.id, q: 'この注文に当たるカード明細が見つかりません' });
    });

    /* 7. 取引一覧 */
    const ov = state.overrides || {};
    const recBy = new Map(recs.map(r => [r.id, r])), platBy = new Map(plats.map(p => [p.id, p]));
    const tx = [];
    const classify = (t) => {
      const rule = ruleFor(S, `${t.payee} ${t.payeeRaw || ''} ${t.content}`);
      const cardBiz = (S.cards.find(c => c.name === t.method) || {}).business || '';
      t.business = rule.business || cardBiz || '';
      t.category = rule.category || '';
      t.suggestedBy = rule.business || rule.category ? `ルール「${rule.word}」` : cardBiz ? 'カードの既定' : '';
    };
    rows.forEach(r => {
      const ev = (res.link.get(r.id) || []).map(id => recBy.get(id) || platBy.get(id)).filter(Boolean);
      const rec = ev.find(e => e.ext), pl = ev.find(e => e.items);
      const t = { id: 'T:' + r.id, date: r.date, payee: rec ? (rec.ext.store || r.payee) : r.payee, payeeRaw: r.payee, amount: r.amount, method: r.card,
        content: [rec && rec.memo, ...(pl ? pl.items : []), ...(rec ? rec.ext.items : [])].filter(Boolean).slice(0, 4).join(' / '), receiptTax: rec && rec.ext.total === r.amount ? rec.ext.taxLines : null, evidence: ev.map(e => e.id), link: ev.length ? res.linkBy.get(ev[0].id).how : '', src: r };
      tx.push(t);
    });
    recs.forEach(r => {
      if (res.dupOf.has(r.id) || res.linkBy.has(r.id)) return;
      const m = res.method.get(r.id);
      tx.push({ id: 'T:' + r.id, date: r.ext.date, payee: r.ext.store || '', amount: r.ext.total, method: m ? m.m : '未定', content: [r.memo, ...r.ext.items].filter(Boolean).slice(0, 4).join(' / '), receiptTax: r.ext.taxLines, evidence: [r.id], link: m ? m.how : '', src: r });
    });
    // 現金とカードの併用：カード明細に載らない現金の分を別の行にする
    recs.forEach(r => {
      const l = res.linkBy.get(r.id); if (!l || r.ext.cardAmount == null || r.ext.total == null) return;
      const row = rows.find(x => x.id === l.row); if (!row || row.amount !== r.ext.cardAmount) return;
      tx.push({ id: 'T:' + r.id + '#現金分', date: r.ext.date, payee: r.ext.store || '', amount: r.ext.total - r.ext.cardAmount, method: '現金（カードと併用）', content: [r.memo, ...r.ext.items].filter(Boolean).slice(0, 4).join(' / '), evidence: [r.id], link: '自動（併用の残り）', src: r });
    });
    plats.filter(p => /ギフト|残高|ポイント/.test(p.pay || '') && !res.linkBy.has(p.id)).forEach(p =>
      tx.push({ id: 'T:' + p.id, date: p.date, payee: p.platform, amount: p.total, method: p.pay, content: p.items.slice(0, 4).join(' / '), evidence: [p.id], link: '支払い方法の列', src: p }));
    const openIds = new Set(res.whatIs.flatMap(w => [w.row && 'T:' + w.row, w.receipt && 'T:' + w.receipt, w.platform && 'T:' + w.platform, ...(w.options || []).map(o => 'T:' + o)]).filter(Boolean));
    tx.forEach(t => {
      classify(t);
      // お店ごとのルールに「内容」があれば、内容が空の取引に入れる（Ramp の「このお店は今後も同じメモ」と同じ）
      { const r0 = ruleFor(S, `${t.payee} ${t.payeeRaw || ''}`); if (!t.content && r0.memo) { t.content = r0.memo; t.contentBy = `ルール「${r0.word}」`; } }
      t.alloc = allocFor(S, t.category, t.date);
      // 税率ごとの金額：レシートから読めたもの → ルール → 既定（仮）
      const rule = ruleFor(S, `${t.payee} ${t.payeeRaw || ''}`);
      t.taxLines = (t.receiptTax || [{ rate: rule.rate || S.defaultRate || '10%', amount: t.amount, tax: null, guessed: true }]).map(x => x.rate === '不明' ? { ...x, rate: rule.rate || S.defaultRate || '10%' } : x);
      if (t.src && isTransfer.has(t.src.id)) { t.transfer = true; t.category = S.transferAccount || '電子マネー'; t.taxLines = [{ rate: '非課税', amount: t.amount }]; t.content = t.content || 'チャージ（お金の移動）'; }
      Object.assign(t, ov[t.id] || {});
      // 3点（金額・内容・証拠）のそろい具合
      const evRecs = t.evidence.map(id => recBy.get(id)).filter(Boolean);
      t.flags = [];
      if (!t.content) t.flags.push('内容なし');
      if ((!t.evidence.length || (evRecs.length && evRecs.every(e => e.textOnly))) && !t.transfer && !(t.src && t.src.card && (ruleFor(S, t.payeeRaw).noEvidence || okNoEv.has(t.src.id)))) t.flags.push('証拠なし');
      if (S.checkInvoiceNo && evRecs.length && !evRecs.some(e => e.ext.tnum)) t.flags.push('T番号なし');
      if (t.taxLines.some(x => x.guessed)) t.flags.push('税率は仮');
      t.status = openIds.has(t.id) ? 'これ何？' : (ov[t.id] && ov[t.id].confirmed ? '確定' : '確認待ち');
    });
    // 二重の疑い：証拠のないカード明細と、カード明細に結ばれていないレシートが、金額ほぼ同じ・日付が近い
    const loneCard = tx.filter(t => t.src && t.src.card && !t.evidence.length && !t.transfer);
    const loneRec = tx.filter(t => t.src && t.src.ext && !/現金/.test(t.method));
    loneCard.forEach(c => loneRec.forEach(r => {
      if (r.amount != null && c.amount > 0 && Math.abs(c.amount - r.amount) <= Math.max(1, c.amount * 0.05) && r.date && Math.abs(C.days(c.date, r.date)) <= 7 && (c.amount === r.amount || C.sim(c.payeeRaw, r.payee) >= 0.3)) {
        c.flags.push('二重かも'); r.flags.push('二重かも'); c.maybeSame = r.id; r.maybeSame = c.id;
      }
    }));
    tx.sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.id.localeCompare(b.id));

    return { tx, whatIs: res.whatIs, receipts: recs, links: res.linkBy, dup: res.dupOf, suspect, method: res.method, stats: stats(tx, res.whatIs) };
  };

  function ruleFor(S, text) {
    const n = C.normName(text);
    // 当てはまるルールが複数あるときは、言葉が長い（細かい）方を優先。同じ長さなら後から作った方（MF の優先度の考え方をまねた）
    let best = null, bl = -1;
    for (const r of S.rules || []) { const w = r.word && C.normName(r.word); if (w && n.includes(w) && w.length >= bl) { best = r; bl = w.length; } }
    return best || {};
  }
  function allocFor(S, cat, date) {
    if (!date) return null;
    const md = date.slice(5);
    for (const a of S.alloc || []) {
      if (a.category && a.category !== cat) continue;
      const inside = a.from <= a.to ? (md >= a.from && md <= a.to) : (md >= a.from || md <= a.to);
      if (inside) return { share: a.share, label: a.label || '' };
    }
    return null;
  }
  function stats(tx, wi) {
    const s = { total: tx.length, auto: 0, human: 0, confirmed: 0, waiting: 0, whatIs: wi.length, amount: 0, byBiz: {} };
    tx.forEach(t => {
      if (/^自動/.test(t.link)) s.auto++; else if (t.link === '人') s.human++;
      if (t.status === '確定') s.confirmed++; else if (t.status === '確認待ち') s.waiting++;
      s.amount += t.amount || 0; const b = t.business || '未設定'; s.byBiz[b] = (s.byBiz[b] || 0) + (t.amount || 0);
    });
    return s;
  }
  C.ruleFor = ruleFor;
  // 金額が少しだけ違う候補（ガソリンの確定額・外貨・手数料など）。自動では結ばず、人に見せるだけ。
  // 幅は Expensify の自動統合の基準（金額の差5%以内・7日以内）をまねた
  C.nearCandidates = (rows, amount, date, usedRowIds, pct = 5, dayTol = 7) => {
    if (amount == null) return [];
    return rows.filter(r => !usedRowIds.has(r.id) && r.amount !== amount && Math.abs(r.amount - amount) <= Math.max(1, Math.abs(amount) * pct / 100) && (!date || Math.abs(C.days(r.date, date)) <= dayTol))
      .sort((a, b) => Math.abs(a.amount - amount) - Math.abs(b.amount - amount));
  };

  /* ---------- 書き出し ---------- */
  C.toCSV = tx => {
    const h = ['ID', '日付', '支払先', '金額', '支払い方法', '内容', '事業', '区分', '按分', '税率ごとの金額', '状態', '足りないもの', '証拠', 'メモ'];
    const esc = v => { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    return '\uFEFF' + [h, ...tx.map(t => [t.id, t.date, t.payee, t.amount, t.method, t.content, t.business, t.category, t.allocShare != null ? `${t.allocShare}%` : t.alloc ? `${t.alloc.share}% ${t.alloc.label}` : '', (t.taxLines || []).map(x => `${x.rate}:${x.amount}${x.guessed ? '(仮)' : ''}`).join(' '), t.status, (t.flags || []).join(' '), t.evidence.join(' '), t.memo || ''])].map(r => r.map(esc).join(',')).join('\r\n');
  };

  /* ---------- 会計ソフトに取り込む形で書き出す ----------
   * 形式はここ（FORMATS）だけに書く。先方のソフトが決まったら、ここだけ直せばよい。
   * ※列の名前と税区分の名前は、各社のヘルプの記載をもとにした仮のもの。実物のサンプルで要確認。 */
  const TAXNAME = {
    mf: { '10%': '課税仕入 10%', '8%': '課税仕入 (軽)8%', '非課税': '対象外' },
    freee: { '10%': '課対仕入10%', '8%': '課対仕入8%（軽）', '非課税': '対象外' }
  };
  // 1取引 → 仕訳の行（税率ごと・按分ごとに分ける）
  C.toEntries = (t, S) => {
    const share = t.allocShare != null ? t.allocShare : (t.alloc ? t.alloc.share : 100);
    const isCash = /現金/.test(t.method || ''), isEm = /電子マネー|QR/.test(t.method || '');
    const credit = isCash ? S.payAccount.cash : isEm ? (S.payAccount.emoney || S.transferAccount) : S.payAccount.card, creditSub = isCash || isEm ? '' : (t.method || '');
    const out = [];
    (t.taxLines || [{ rate: S.defaultRate, amount: t.amount }]).forEach(x => {
      const biz = Math.round(x.amount * share / 100), rest = x.amount - biz;
      if (biz) out.push({ date: t.date, debit: t.category || '未設定', rate: x.rate, amount: biz, credit, creditSub, payee: t.payee, memo: [t.content, t.business, share < 100 ? `按分${share}%` : ''].filter(Boolean).join(' / '), id: t.id });
      if (rest) out.push({ date: t.date, debit: S.allocRestAccount, rate: '非課税', amount: rest, credit, creditSub, payee: t.payee, memo: [t.content, `按分の残り${100 - share}%`].filter(Boolean).join(' / '), id: t.id });
    });
    return out;
  };
  const FORMATS = {
    mf: {
      label: 'マネーフォワード クラウド会計（仕訳帳インポート）',
      head: ['取引No', '取引日', '借方勘定科目', '借方補助科目', '借方部門', '借方取引先', '借方税区分', '借方インボイス', '借方金額(円)', '借方税額', '貸方勘定科目', '貸方補助科目', '貸方部門', '貸方取引先', '貸方税区分', '貸方インボイス', '貸方金額(円)', '貸方税額', '摘要', '仕訳メモ', 'タグ'],
      row: (e, n) => [n, e.date.replace(/-/g, '/'), e.debit, '', '', e.payee, TAXNAME.mf[e.rate] || '対象外', '', e.amount, '', e.credit, e.creditSub, '', '', '対象外', '', e.amount, '', e.memo, e.id, '']
    },
    freee: {
      label: 'freee会計（取引インポート）',
      head: ['収支区分', '管理番号', '発生日', '決済期日', '取引先', '勘定科目', '税区分', '金額', '税計算区分', '税額', '備考', '品目', '部門', 'メモタグ（複数指定可、カンマ区切り）', '決済日', '決済口座', '決済金額'],
      row: (e, n) => ['支出', n, e.date.replace(/-/g, '/'), '', e.payee, e.debit, TAXNAME.freee[e.rate] || '対象外', e.amount, '内税', '', e.memo, '', '', '', e.date.replace(/-/g, '/'), e.creditSub || e.credit, e.amount]
    }
  };
  C.FORMATS = FORMATS;
  C.toAccountingCSV = (tx, S, fmt) => {
    const F = FORMATS[fmt]; if (!F) return C.toCSV(tx);
    const esc = v => { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    const rows = []; let n = 0;
    tx.forEach(t => { n++; C.toEntries(t, S).forEach(e => rows.push(F.row(e, n))); });
    return '\uFEFF' + [F.head, ...rows].map(r => r.map(esc).join(',')).join('\r\n');
  };

  /* ---------- 月ごとの答え合わせ：取り込んだ明細ファイルの合計 ---------- */
  C.importTotals = state => (state.imports || []).filter(i => i.kind === 'card').map(i => {
    const rows = (state.cardRows || []).filter(r => r.imp === i.id);
    const dates = rows.map(r => r.date).sort();
    return { id: i.id, label: i.label, card: (rows[0] || {}).card, from: dates[0], to: dates[dates.length - 1], sum: rows.reduce((a, r) => a + r.amount, 0), billed: (state.billed || {})[i.id] };
  });

  if (typeof module !== 'undefined' && module.exports) module.exports = C; else root.Core = C;
})(typeof self !== 'undefined' ? self : this);
