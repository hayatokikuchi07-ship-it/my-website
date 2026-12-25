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
  C.addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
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
  // ネットの注文履歴（Amazon・楽天・Yahoo など）。形はサイトや書き出し方でばらばらなので、列名から探す。
  // 商品ごとの金額があれば商品ごとに持つ（カードは商品ごと・発送ごとに別の日に請求されることがあるため）
  C.readPlatformCsv = (text, platform, fileName) => {
    // 列に分けてから文字をそろえる（全角の「，」を先にそろえると、列の区切りと間違える）
    const all = C.parseCSV(text).map(r => r.map(x => C.nfkc(x)));
    // 表の上にタイトルの行があるファイル：「注文日」などの列名がある行を見出しにする
    let hi = all.findIndex((r, i) => i < 8 && r.some(x => /注文日|購入日|請求日|取引日|日付/.test(C.nfkc(x))));
    if (hi < 0) hi = 0;
    const h = all[hi], rows = all.slice(hi + 1);
    const di = findCol(h, [/注文日|購入日|請求日|日付|取引日/]);
    const oi = findCol(h, [/注文番号|注文ID|受注番号|取引ID|請求書番号|^ID$/]);
    const ni = findCol(h, [/商品名|品名|商品|内容|キャンペーン/]);
    const qi = findCol(h, [/数量|個数/]);
    const ui = findCol(h, [/単価|商品価格|価格\(税込\)|^価格/]);
    const si = findCol(h, [/商品小計|商品の小計|小計|商品金額|明細金額/]);
    const ti = findCol(h, [/注文合計|お支払い?金額|支払金額|合計金額|^合計|請求額|注文金額|^金額/]);
    const shi = findCol(h, [/配送料|送料/]);
    // 値引きの列は複数あることがある（ポイント・ギフトカード・クーポン）：全部足す
    const ptis = h.map((x, i) => /ポイント|ギフト|クーポン|割引/.test(C.nfkc(x)) && !/獲得|付与/.test(C.nfkc(x)) ? i : -1).filter(i => i >= 0);
    const sti0 = findCol(h, [/ストア|ショップ|店舗|出品者|販売者/]);
    const pi = findCol(h, [/支払い?方法|決済方法/]);
    const sti = findCol(h, [/^状態|ステータス|キャンセル/]);
    const map = new Map();
    const n1 = v => { const x = C.num(v || ''); return x.length ? x[0] : null; };
    rows.forEach((r, k) => {
      if (!r.some(x => String(x).trim())) return;
      const date = C.parseDate(r[di] || '');
      // 注文番号がない履歴（Yahoo など）：同じ日・同じお店の行を1つの注文にまとめる
      const ref = (oi >= 0 ? String(r[oi]).trim() : '') || (sti0 >= 0 && date ? `${date}-${String(r[sti0]).trim()}` : `${platform}-${k + 1}`);
      if (!date && !map.has(ref)) return;
      if (!map.has(ref)) map.set(ref, { id: `${platform}|${ref}`, platform, ref, file: fileName || '', date, total: null, pay: pi >= 0 ? r[pi] : '', store: sti0 >= 0 ? String(r[sti0] || '').trim() : '', items: [], lines: [], shipping: 0, points: 0, _pts: {} });
      const o = map.get(ref);
      // 金額の列が1つだけのファイル（Yahoo の「金額」など）は、行ごとの金額。注文の合計は行を足して出す
      const lineOnly = si < 0 && ui < 0 && ni >= 0;
      const tot = ti >= 0 && !lineOnly ? n1(r[ti]) : null; if (tot != null && (o.total == null || tot > o.total)) o.total = tot;
      if (shi >= 0) { const v = n1(r[shi]); if (v) o.shipping = Math.max(o.shipping, v); }
      ptis.forEach(i => { const v = n1(r[i]); if (v) o._pts[i] = Math.max(o._pts[i] || 0, Math.abs(v)); });
      if (sti0 >= 0 && r[sti0] && !o.store) o.store = String(r[sti0]).trim();
      if (pi >= 0 && r[pi] && !o.pay) o.pay = r[pi];
      let name = ni >= 0 ? String(r[ni] || '').trim() : '';
      if (/^[(（]\d+点[)）]$/.test(name)) name = '';   // 楽天の「（2点）」の行は注文のまとめ行
      if (name) o.items.push(name);
      const q = qi >= 0 ? (n1(r[qi]) || 1) : 1;
      let amt = si >= 0 ? n1(r[si]) : lineOnly && ti >= 0 ? n1(r[ti]) : null;
      if (amt == null && ui >= 0) { const u = n1(r[ui]); if (u != null) amt = u * q; }
      const cancelled = sti >= 0 && /^キャンセル|キャンセル済|^取消|未発送|発送前/.test(String(r[sti] || '').trim());
      if (name && amt != null) o.lines.push({ name, amount: amt, qty: q, cancelled });
    });
    return [...map.values()].map(o => {
      o.points = Object.values(o._pts).reduce((a, v) => a + v, 0); delete o._pts;
      const sum = o.lines.filter(l => !l.cancelled).reduce((a, l) => a + l.amount, 0);
      if (o.total == null) o.total = o.lines.length ? sum + o.shipping - o.points : null;
      // 合計が商品＋送料より少なく、ポイントの列がないとき：差をポイント・ギフト券の利用とみなす
      if (o.lines.length && !o.points && o.total != null && sum + o.shipping > o.total) o.points = sum + o.shipping - o.total;
      return o;
    }).filter(o => o.date && o.total != null);
  };

  /* ---------- 既定の設定（全部、画面から変えられる） ---------- */
  C.defaultSettings = () => ({
    usePay: false,              // 払う（請求書・給与・税金）の画面を出すか
    businesses: ['事業A', '事業B'],
    // 区分＝勘定科目の名前。会計ソフトの科目名に合わせて書き換える
    categories: ['仕入高', '消耗品費', '車両費', '荷造運賃', '広告宣伝費', '通信費', '支払手数料', '旅費交通費', '会議費', '接待交際費', '修繕費', '水道光熱費', '新聞図書費', '諸会費', '福利厚生費', '雑費'],
    // 勘定科目の候補を出すための言葉（お店や商品の名前に含まれていたら、その科目を候補に出す）。決めるのは人。先方に合わせて足し引きする
    catHints: [
      ['etc|高速|ネクスコ|nexco|首都高', '旅費交通費'], ['パーク|駐車|タクシー|jr|鉄道|バス|航空|全日空|日本航空', '旅費交通費'],
      ['eneos|エネオス|出光|コスモ|シェル|ガソリン|軽油|オイル|タイヤ', '車両費'],
      ['ドコモ|docomo|ntt|kddi|ソフトバンク|楽天モバイル|電話|携帯|google|workspace|microsoft|インターネット|サーバー|ドメイン', '通信費'],
      ['ヤマト|佐川|郵便|ゆうパック|ゆうパケット|送料|運輸', '荷造運賃'],
      ['イザカヤ|居酒屋|焼肉|ヤキニク|レストラン|寿司|すし|食堂|ショクドウ|海鮮|カイセン|ガスト|そば|蕎麦|ラーメン|料理', '会議費|接待交際費'],
      ['ドトール|スターバックス|スタバ|コーヒー|カフェ|喫茶', '会議費'],
      ['ケーキ|菓子|手土産|ギフト|花', '接待交際費'],
      ['コメリ|カインズ|ホームセンター|アスクル|モノタロウ|文具|コピー用紙|用紙|電池|手袋|軍手|ロープ|カラビナ|ヘッドランプ|モンベル|工具|ドリル|ライト|ポット|鍋', '消耗品費'],
      ['セブン|ローソン|ファミリーマート|ファミマ', '消耗品費|会議費'],
      ['灯油|電気|ガス料金|水道|プロパン', '水道光熱費'],
      ['kindle|書籍|図書|新聞|雑誌', '新聞図書費'],
      ['prime|プライム|年会費|会費', '諸会費|支払手数料'],
      ['修理|修繕|メンテ', '修繕費'], ['広告|meta|facebook|google広告|チラシ', '広告宣伝費'], ['手数料|振込', '支払手数料']
    ],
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
    const plats0 = (state.platform || []).map(p => payOv.has(p.id) ? { ...p, pay: payOv.get(p.id) } : p);
    // 会社のカードの下4桁（設定）で、履歴の注文を「会社のカード」と「ほかのカード（個人）」に分ける。
    // 下4桁が書いていない注文は会社の方に残す。分け間違いは人が直せる（decisions: platbiz）
    const tails = C.tails(S.companyCards), bizOv = new Map(D.filter(d => d.type === 'platbiz').map(d => [d.platform, d.biz]));
    // tailMap（設定）：下4桁 → カードの名前 または 'personal'。下4桁ごとに一度だけ決めればよい
    const tmap = S.tailMap || {}, configured = tails.length || Object.keys(tmap).length;
    const personal = [], unset = [];
    const plats = plats0.map(p => {
      const t = C.cardTail(p.pay);
      let st = 'biz', card = null;
      if (t && tmap[t]) { if (tmap[t] === 'personal') st = 'personal'; else card = tmap[t]; }
      else if (t && configured && !tails.includes(t)) st = 'unset';
      if (bizOv.has(p.id)) st = bizOv.get(p.id) ? 'biz' : 'personal';
      const q = { ...p, tail: t, cardName: card };
      if (st === 'personal') personal.push({ ...q, how: bizOv.has(p.id) ? '人' : '自動（カードの下4桁）' });
      if (st === 'unset') unset.push(q);
      return st === 'biz' ? q : null;
    }).filter(Boolean);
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
      // Amazon・楽天・Yahoo のカード明細は、ネットの注文とは 5b（商品の組み合わせ）で結ぶ。ここでは注文の合計どうしで結ばない
      const online = !!C.siteOf(r.payee);
      const list = evAll.filter(e => !(e.kind === 'platform' && (online || C.siteOf(e.name))) && (e.amount === r.amount || e.alt === r.amount) && r.amount !== 0 && Math.abs(C.days(r.date, e.date)) <= e.tol)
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

    /* 5b. ネットの注文：カードの1行 = 1つの注文の「一部の商品」（発送ごと・商品ごとに別の日に請求される） */
    const om = C.matchOnline(open.filter(r => !usedR.has(r.id)), plats.filter(p => !usedE.has(p.id)), S);
    om.links.forEach(l => { setLink(l.row, l.order, l.how); usedR.add(l.row); res.partLines = res.partLines || new Map(); res.partLines.set(l.row, l.names); });
    om.ambiguous.forEach(a => { usedR.add(a.row); res.whatIs.push({ kind: 'ambiguous', row: a.row, options: a.orders, q: 'ネットの注文のどれか決められません（同じ金額の組み合わせが複数）。どれですか？' }); });
    res.online = om;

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
      if (res.linkBy.has(p.id) || usedE.has(p.id) || ambE.has(p.id) || (res.online && res.online.touched.has(p.id))) return;
      // 注文の領収書（注文番号が書いてある写真）がカード明細と結ばれていれば、その注文は見つかっている
      if (p.ref && p.ref.length >= 8 && recs.some(r => res.linkBy.has(r.id) && (r.text || '').includes(p.ref))) return;
      if (/ギフト|残高|ポイント|コンビニ|代引|代金引換|銀行振込|後払い/.test(p.pay || '')) return; // カード以外で払った注文 → 取引一覧に独立した行として出す
      // 全部キャンセル・未発送の注文は、お金が動いていないので聞かない
      if (p.lines && p.lines.length && p.lines.every(l => l.cancelled)) return;
      // 明細の最後の日から10日以内の注文は、次の明細で請求される見込み（聞かずに「請求待ち」）
      if (latest && C.days(latest, p.date) <= S.tolDays * 2) { (res.waitOrders = res.waitOrders || []).push(p.id); return; }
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
        content: [rec && rec.memo, ...(res.partLines && res.partLines.has(r.id) ? res.partLines.get(r.id) : pl ? pl.items : []), ...(rec ? rec.ext.items : [])].filter(Boolean).slice(0, 4).join(' / '), receiptTax: rec && rec.ext.total === r.amount ? rec.ext.taxLines : null, evidence: ev.map(e => e.id), link: ev.length ? res.linkBy.get(ev[0].id).how : '', src: r };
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
    plats.filter(p => /ギフト|残高|ポイント|コンビニ|代引|代金引換|銀行振込|後払い/.test(p.pay || '') && !res.linkBy.has(p.id)).forEach(p =>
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
    // 項目の提案（過去の答えから）：決まりがないお店は、前に人が付けた項目を出す（freee の「推測」と同じ）。確定は人
    { const seen = new Map(); tx.forEach(t => { const o = ov[t.id]; if (o && o.category) { const k = C.normName(t.payeeRaw || t.payee); const m = seen.get(k) || new Map(); m.set(o.category, (m.get(o.category) || 0) + 1); seen.set(k, m); } });
      // レシートを送ったときに本人が選んだ科目は、いちばん上の候補にして、そのまま入れる
      const recCat = new Map(recs.filter(r => r.category).map(r => [r.id, r.category]));
      tx.forEach(t => {
        t.cands = C.suggestCats(t, S, seen);
        const rc = (t.evidence || []).map(id => recCat.get(id)).find(Boolean);
        if (rc) { t.cands = [{ cat: rc, why: 'レシートを送ったときに選んだ' }, ...t.cands.filter(c => c.cat !== rc)].slice(0, 5); }
        if (ov[t.id] && ov[t.id].category) return;
        if (rc) { t.category = rc; t.suggestedBy = 'レシートを送ったときに選んだ'; return; }
        if (t.category) return;
        if (t.cands.length) { t.category = t.cands[0].cat; t.suggestedBy = t.cands[0].why; }
      }); }
    // 二重の疑い：証拠のないカード明細と、カード明細に結ばれていないレシートが、金額ほぼ同じ・日付が近い
    const loneCard = tx.filter(t => t.src && t.src.card && !t.evidence.length && !t.transfer);
    const loneRec = tx.filter(t => t.src && t.src.ext && !/現金/.test(t.method));
    loneCard.forEach(c => loneRec.forEach(r => {
      if (r.amount != null && c.amount > 0 && Math.abs(c.amount - r.amount) <= Math.max(1, c.amount * 0.05) && r.date && Math.abs(C.days(c.date, r.date)) <= 7 && (c.amount === r.amount || C.sim(c.payeeRaw, r.payee) >= 0.3)) {
        c.flags.push('二重かも'); r.flags.push('二重かも'); c.maybeSame = r.id; r.maybeSame = c.id;
      }
    }));
    tx.sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.id.localeCompare(b.id));

    return { tx, whatIs: res.whatIs, receipts: recs, links: res.linkBy, dup: res.dupOf, suspect, method: res.method, stats: stats(tx, res.whatIs), online: res.online, waitOrders: res.waitOrders || [], personal, unset, companyOrders: plats.filter(p => (state.platform || []).some(q => q.id === p.id)) };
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
  // 勘定科目の候補（最大5件。freee の「明細勘定科目推測」と同じ数）：①決まり ②前に同じお店で選んだ科目 ③名前の言葉
  C.suggestCats = (t, S, past) => {
    const out = [], add = (cat, why) => { if (cat && !out.some(x => x.cat === cat)) out.push({ cat, why }); };
    const rule = ruleFor(S, `${t.payee} ${t.payeeRaw || ''}`); if (rule.category) add(rule.category, `決まり「${rule.word}」`);
    const m = past && past.get(C.normName(t.payeeRaw || t.payee)); if (m) [...m.entries()].sort((a, b) => b[1] - a[1]).forEach(([c]) => add(c, '前に同じお店で選んだ'));
    const text = C.normName(`${t.payee} ${t.payeeRaw || ''} ${t.content || ''}`).replace(/\s/g, '');
    (S.catHints || []).forEach(([words, cats]) => { const hit = words.split('|').find(w => w && text.includes(C.normName(w).replace(/\s/g, ''))); if (hit) cats.split('|').forEach(c => add(c, `名前に「${hit}」`)); });
    return out.slice(0, 5);
  };
  // 入れたファイルが何かを、中身から決める（人に「どこの明細？」を選ばせない）
  //  → { kind: 'card' | 'online' | null, site: 'Amazon' | '楽天' | 'Yahoo' | ほか }
  C.detectCsv = (text, fileName) => {
    const rows = C.parseCSV(text).slice(0, 10).map(r => r.map(x => C.nfkc(x)));
    const head = rows.find(r => r.some(x => /日/.test(x)) && r.length >= 3) || [];
    const H = head.join('|'), all = C.nfkc(text.slice(0, 20000)), fn = C.nfkc(fileName || '').toLowerCase();
    const strong = /注文番号|注文日|ショップ名|ストア|出品者|取引ID/.test(H);
    const online = strong || /商品名|購入日|商品|請求日/.test(H);
    const card = /利用日|利用店|ご利用|利用金額|加盟店/.test(H);
    if (!online && !card) return { kind: null };
    if (card && !strong) return { kind: 'card' };
    let site = null;
    if (/amazon|アマゾン/.test(fn) || /\b\d{3}-\d{7}-\d{7}\b|D01-\d{7}-\d{7}/.test(all) || /出品者/.test(H)) site = 'Amazon';
    else if (/rakuten|楽天/.test(fn) || /\d{6}-\d{8}-\d{10}/.test(all) || /ショップ名/.test(H) || /楽天/.test(rows[0] ? rows[0].join('') : '')) site = '楽天';
    else if (/yahoo|ヤフー/.test(fn) || /ストア/.test(H)) site = 'Yahoo';
    else site = (fileName || 'ネットの買い物').replace(/\.[^.]+$/, '');
    return { kind: 'online', site };
  };
  // 支払い方法の文字からカードの下4桁を取り出す（「法人カード ****8801」「Mastercard 末尾が 3307」「VISA(1234)」など）
  C.cardTail = s => { const m = C.nfkc(String(s || '')).match(/(?:\*{2,}|末尾(?:が)?|下4桁|x{2,}|-)\s*(\d{4})|(\d{4})\s*\)?\s*$/i); return m ? (m[1] || m[2]) : null; };
  C.tails = v => (Array.isArray(v) ? v.join(',') : String(v || '')).split(/[,、\s]+/).map(x => C.nfkc(x).replace(/\D/g, '')).filter(x => x.length === 4);

  /* ---------- ネットの注文とカード明細の突き合わせ（商品の組み合わせ） ---------- */
  // どのサイトか：カード明細の名前・注文履歴の名前の両方から決める（Amazon と楽天を取り違えない）
  const SITE = [['amazon', /amazon|amzn|アマゾン/], ['rakuten', /rakuten|楽天|ラクテン/], ['yahoo', /yahoo|ヤフー/], ['paypay', /^paypay/]];
  // お店での「楽天ペイ」「PayPay」はネットの注文ではない。PAYPAY*〇〇 は Yahoo のお店のこともあるので、お店の名前が合うときだけ Yahoo の注文を探す
  C.siteOf = s => { const n = C.normName(s).replace(/\s/g, ''); if (/楽天ペイ|ラクテンペイ|rakutenpay/.test(n)) return null; const k = SITE.find(([, re]) => re.test(n)); return k ? k[0] : null; };
  C.ONLINE_DAYS = 60;   // 注文してから請求されるまで（取り寄せ・予約で長くなる）
  // 決め方：
  //  1. カードの1行ごとに「同じサイト・注文日から60日以内の注文の、まだ使っていない商品の組み合わせ（＋送料・−ポイント）」で金額がぴったりになるものを全部探す
  //  2. 組み合わせが1つしかなく、その商品をほかの行が取り合っていないものから決める。決まったら、その商品を外してやり直す
  //  3. 最後まで1つに決まらないものは「これ何？」（人が選ぶ）。勝手に選ばない
  // 数量2以上の商品は1個ずつに分けて持つ（1個ずつ別に発送・請求されることがある。2個まとめての請求は2つを組み合わせれば同じ）
  const unitize = lines => lines.flatMap(l => l.qty > 1 && l.qty <= 6 && l.amount % l.qty === 0 ? Array.from({ length: l.qty }, (_, i) => ({ ...l, key: l.key + 'u' + i, amount: l.amount / l.qty, unit: true })) : [l]);
  C.matchOnline = (rows, orders, S) => {
    const out = { links: [], ambiguous: [], touched: new Set(), left: [] };
    const ord = orders.filter(o => !/コンビニ|代引|代金引換|銀行振込|後払い|ペイディ|Paidy|ギフト券のみ/.test(o.pay || '')).map(o => {
      const lines = (o.lines && o.lines.length ? o.lines.filter(l => !l.cancelled) : [{ name: o.items.join(' / ') || o.ref, amount: o.total - (o.shipping || 0) + (o.points || 0) }]).map((l, i) => ({ ...l, key: o.id + '#' + i }));
      return { o, site: C.siteOf(o.platform) || C.siteOf(o.items.join(' ')), lines: unitize(lines), ship: o.shipping || 0, pts: o.points || 0, usedLines: new Set(), shipUsed: false, ptsUsed: false };
    });
    const rws = rows.filter(r => C.siteOf(r.payee));
    const siteOk = (r, x) => { const st = C.siteOf(r.payee); if (st === 'paypay') return x.site === 'yahoo' && C.sim(r.payee.replace(/^PAYPAY\*/i, ''), x.o.store || '') >= 0.5; return x.site === st; };
    // 注文のカード（下4桁から分かるとき）と、明細のカードが違うものは結ばない
    const cardOk = (r, x) => !x.o.cardName || !r.card || x.o.cardName === r.card;
    let wholeOnly = true;
    const combosFor = r => {
      const site = C.siteOf(r.payee), res = [];
      ord.filter(x => siteOk(r, x) && cardOk(r, x) && r.date >= C.addDays(x.o.date, -3) && C.days(r.date, x.o.date) <= (S.onlineDays || C.ONLINE_DAYS)).forEach(x => {
        const L = x.lines.filter(l => !x.usedLines.has(l.key)).slice(0, 14), n = L.length;
        // 返品は、もう請求に使った商品の中から探す
        if (r.amount < 0) { x.lines.forEach(l => { if (l.amount === -r.amount) res.push({ x, set: [l], ship: false, pts: false, refund: true }); }); return; }
        for (let m = 1; m < (1 << n); m++) {
          let sum = 0; const set = []; for (let i = 0; i < n; i++) if (m & (1 << i)) { sum += L[i].amount; set.push(L[i]); }
          for (const sh of x.ship && !x.shipUsed ? [true, false] : [false]) for (const pt of x.pts && !x.ptsUsed ? [false, true] : [false])
            if (sum + (sh ? x.ship : 0) - (pt ? x.pts : 0) === r.amount) res.push({ x, set, ship: sh, pts: pt });
        }
        // 商品の合計と注文の合計が1円ずれる（注文ごとに税を計算するお店）：まだ何も請求されていない注文は、注文の合計でも探す
        if (!x.usedLines.size && r.amount > 0 && r.amount === x.o.total && !res.some(k => k.x === x && k.set.length === x.lines.length)) res.push({ x, set: x.lines.slice(), ship: !!x.ship, pts: !!x.pts });
      });
      // 1回目は「注文の全部」だけで決める（いちばん多い形）。2回目に商品の組み合わせ
      return wholeOnly && r.amount > 0 ? res.filter(k => !k.x.usedLines.size && k.set.length === k.x.lines.length) : res;
    };
    const take = (r, c, how) => {
      c.set.forEach(l => c.x.usedLines.add(l.key)); if (c.ship) c.x.shipUsed = true; if (c.pts) c.x.ptsUsed = true;
      out.touched.add(c.x.o.id);
      out.links.push({ row: r.id, order: c.x.o.id, names: (c.refund ? ['返品：'] : []).concat(c.set.map(l => l.name)), lines: c.set.map(l => l.key), how });
    };
    // 返品（マイナスの行）は、買ったときの行を全部決めてから探す
    let open = rws.filter(r => r.amount > 0), changed = true;
    for (const phase of [true, false]) { wholeOnly = phase; changed = true;
    while (changed && open.length) {
      changed = false;
      const all = open.map(r => ({ r, c: combosFor(r) }));
      // 取り合いの数え方：同じ商品の1個ずつは区別しない（残っている個数まで取り合えてよい）
      const g = l => l.key.replace(/u\d+$/, '');
      const claim = new Map(); all.forEach(({ r, c }) => c.forEach(k => k.set.forEach(l => claim.set(g(l), (claim.get(g(l)) || new Set()).add(r.id)))));
      const cap = new Map(); ord.forEach(x => x.lines.filter(l => !x.usedLines.has(l.key)).forEach(l => cap.set(g(l), (cap.get(g(l)) || 0) + 1)));
      for (const { r, c } of all) {
        // 同じ商品の組み合わせでも、送料やポイントの付け方だけ違うものは1つとみなす
        const uniq = [...new Map(c.map(k => [k.x.o.id + ':' + k.set.map(g).sort().join(','), k])).values()];
        // 組み合わせが複数でも、お店の名前（楽天のショップ名・Yahoo のストア名）が合うものが1つだけならそれ
        let pick = uniq;
        if (uniq.length > 1) { const byStore = uniq.filter(k => k.x.o.store && C.sim(r.payee, k.x.o.store) >= 0.5); if (byStore.length === 1) pick = byStore; }
        if (pick.length !== 1) continue;
        const k = pick[0]; if (k.set.some(l => (claim.get(g(l)) || new Set()).size > (cap.get(g(l)) || 1))) continue;
        take(r, k, k.refund ? '自動（返品）' : k.set.length === k.x.lines.length ? '自動（注文の全部）' : '自動（注文の一部・商品の組み合わせ）');
        open = open.filter(x => x !== r); changed = true; break;
      }
    }
    }
    wholeOnly = false;
    open = open.concat(rws.filter(r => r.amount < 0).filter(r => { const c = combosFor(r), u = [...new Map(c.map(k => [k.x.o.id + ':' + k.set[0].name, k])).values()]; if (u.length === 1) { take(r, u[0], '自動（返品）'); return false; } return true; }));
    open.forEach(r => { const c = combosFor(r); if (c.length) { out.ambiguous.push({ row: r.id, orders: [...new Set(c.map(k => k.x.o.id))] }); c.forEach(k => out.touched.add(k.x.o.id)); } });
    // まだ請求されていない商品（次の明細・キャンセル・ほかの払い方）
    ord.forEach(x => x.lines.filter(l => !x.usedLines.has(l.key)).forEach(l => { if (x.usedLines.size) out.left.push({ order: x.o.id, name: l.name, amount: l.amount, date: x.o.date }); }));
    return out;
  };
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
