/* 支払いモジュール（後払い：受け取った請求書 → 支払予定 → 振込データ → 銀行明細で消し込み）
 * 画面なし・同じ入力なら同じ結果。AIは「写真/PDF→文字」まで。文字→項目・計算・照合はこのプログラム。
 * 参考にした仕組み（reports/既存製品の仕組み_支払い給与税金.md）：
 *   バクラク請求書受取・MF債務支払 … 請求書を読み取り、支払予定に並べ、全銀データを出す
 *   freee「自動で経理」・Xero … 金額・日付・名前で銀行明細と消し込む。振込手数料の差し引きを許す
 *   Bill.com・Ramp … 請求書番号＋取引先＋金額で二重請求を止める
 */
(function (root) {
  'use strict';
  const C = root.Core || (typeof require !== 'undefined' ? require('../core.js') : null);
  const Bk = root.Bank || (typeof require !== 'undefined' ? require('./bank.js') : null);
  const P = {};
  const nf = s => C.nfkc(s);
  const pad = n => String(n).padStart(2, '0');

  P.defaultSettings = () => ({
    entities: [{ name: '合同会社', words: ['合同会社'] }, { name: '一般社団法人', words: ['一般社団法人'] }],
    payFrom: '',                 // 振込元の口座（全銀データのヘッダ）
    feeMax: 990,                 // 先方が振込手数料を差し引いて入れたとみなす上限（円）
    dayBefore: 15, dayAfter: 75, // 銀行明細と結ぶ日付の幅（請求日の何日前〜期限の何日後）
    // 源泉徴収：率は設定。どの支払いが対象かは人が取引先ごとに決める（候補の言葉で印を付けるだけ）
    wh: { rate1: 10.21, rate2: 20.42, border: 1000000, words: 'デザイン|原稿|執筆|講演|講師|撮影|写真|カメラ|翻訳|通訳|イラスト|作曲|司法書士|税理士|社会保険労務士|社労士|弁護士|ガイド報酬|監修' },
    vendors: []                  // {name, kana(口座名義), bank, branch, type, number, terms:'翌月末', withholding:true/false/null, entity}
  });

  /* ---------- 請求書の文字 → 項目 ---------- */
  const DATE_RE = /(\d{1,2}\/\d{1,2}\/20\d{2}|(?:20\d{2}|令和\s*\d{1,2}|R\s*\d{1,2})\s*[年\/\-.]\s*\d{1,2}\s*[月\/\-.]\s*\d{1,2}\s*日?|\d{1,2}\s*月\s*\d{1,2}\s*日|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},?\s+20\d{2})/i;
  // 金額を読む：OCR で数字の間に空白が入る（「19,95 8」「88 ,000」「2 0,000」）のを、桁の区切りを手がかりにつなぎ直す
  const yen = (s, joinAll) => {
    let x = C.fixOcr(nf(s)).replace(/[¥\\]/g, ' ¥').replace(/(\d)\.(\d{3})(?!\d)/g, '$1,$2').replace(/\s+(?=,)|(?<=,)\s+/g, '');
    const out = []; const re = /([-▲△ー−－]?)\s*¥?\s*([\d,]+)/g; let m; const fr = [];
    while ((m = re.exec(x))) fr.push({ neg: !!m[1], v: m[2], s: m.index, e: m.index + m[0].length });
    for (let i = 0; i < fr.length; i++) {
      let cur = fr[i];
      while (i + 1 < fr.length && /^\s?$/.test(x.slice(cur.e, fr[i + 1].s)) && !fr[i + 1].neg) {
        const nx = fr[i + 1].v;
        const incomplete = /,\d{0,2}$/.test(cur.v) || /,$/.test(cur.v);
        const joinZero = /^\d+$/.test(cur.v) && cur.v.length <= 2 && /^0/.test(nx) && /,\d{3}$/.test(nx);
        if (!(incomplete || joinZero || /^,/.test(nx) || (joinAll && /^\d/.test(nx) && /^\d{1,3}$/.test(cur.v)))) break;
        cur = { neg: cur.neg, v: cur.v + nx, s: cur.s, e: fr[i + 1].e }; i++;
      }
      const v = +cur.v.replace(/,/g, ''); if (!isNaN(v) && cur.v.replace(/,/g, '')) out.push(cur.neg ? -v : v);
    }
    return out;
  };
  const dateIn = (s, base) => {
    s = C.fixOcr(nf(s)).replace(/(\d{1,2})\s*月\s*末日?/, (_, mo) => { const y = base ? +base.slice(0, 4) : 2000; return `${mo}月${lastDay(y, +mo)}日`; }); const m = s.match(DATE_RE); if (!m) return null;
    const us = m[1].match(/^(\d{1,2})\/(\d{1,2})\/(20\d{2})$/); // 9/30/2026（米国式）
    let d = us ? `${us[3]}-${pad(+us[1])}-${pad(+us[2])}` : Bk.date(m[1].replace(/日$/, '').replace(/\s/g, '')) || C.parseDate(m[1]);
    if (!d) { const k = m[1].match(/(\d{1,2})\s*月\s*(\d{1,2})/); if (k && base) { let y = +base.slice(0, 4); d = `${y}-${pad(+k[1])}-${pad(+k[2])}`; if (C.days(d, base) > 120) d = `${y - 1}-${pad(+k[1])}-${pad(+k[2])}`; else if (C.days(base, d) > 240) d = `${y + 1}-${pad(+k[1])}-${pad(+k[2])}`; } }
    return d;
  };
  const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  // 「翌月末」「当月末」「翌々月10日」「30日以内」→ 日付
  P.termsDue = (terms, issue) => {
    if (!terms || !issue) return null; const t = nf(terms); let y = +issue.slice(0, 4), m = +issue.slice(5, 7);
    let add = /翌々月/.test(t) ? 2 : /翌月/.test(t) ? 1 : /当月|今月/.test(t) ? 0 : null;
    if (add != null) { m += add; while (m > 12) { m -= 12; y++; } const d = /末/.test(t) ? lastDay(y, m) : (t.match(/(\d{1,2})\s*日/) || [])[1]; if (!d) return null; return `${y}-${pad(m)}-${pad(Math.min(+d, lastDay(y, m)))}`; }
    const k = t.match(/(\d{1,3})\s*日\s*以内/); if (k) { const x = new Date(Date.parse(issue) + +k[1] * 864e5); return x.toISOString().slice(0, 10); }
    return null;
  };

  const KEY = {
    total: /(今回)?ご?請求(金額|額|合計)|御請求(金額|額)|合計金額|総合計|お支払(い)?金額|お支払額|税込合計|合計\s*\(税込\)|^合計(?![^\s\d¥ー△▲-])|請求総額|ご請求総額|Total\s*(Amount|Due)?|Amount\s*Due|Balance\s*Due/i,
    net: /差引(ご?請求|お?支払|振込)|源泉(所得)?税?(差引|控除)後|お振込(金額|額)/,
    wh: /源泉(徴収)?(所得)?税(額)?|源泉徴収/,
    sub: /小計|税抜(合計|金額)?|Subtotal/i,
    no: /(請求書?|インボイス|伝票|お知らせ|領収書?|Invoice|Receipt)\s*(番号|No\.?|#|ナンバー)|^\s*No\.?\s*[:：]?(?=\s*[A-Za-z0-9])/i,
    issue: /(請求|発行|作成)日|請求年月日|Invoice\s*Date|^\s*Date/i,
    due: /(お?支払|振込|入金)(い)?(期限|期日|予定日)|支払日|口座振替日|引落(と?し)?日|Due\s*Date|Payment\s*Due|まで|迄/i
  };
  P.readInvoice = (text, ctx) => {
    ctx = ctx || {};
    const raw = String(text || ''); const T = nf(raw);
    const lines = T.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const res = { problems: [] };
    // 書類の種類
    const head = lines.slice(0, 8).join(' ').replace(/\s/g, ''); const T0 = T.replace(/[ \t　]/g, '');
    res.doc_type = /請求書|御請求|ご請求|INVOICE|請求明細/i.test(T0) ? 'invoice' : /見積/.test(T0) ? 'quote' : /納品書/.test(T0) ? 'delivery' : 'unknown';
    const title = lines.map(l => l.replace(/\s/g, '')).find(l => /^(御?請求書|納品書|御?見積書|領収書|返品伝票|請求明細書?)$|書$/.test(l) && l.length <= 14) || '';
    if (/^領収(書|証)/.test(title) && !/請求/.test(head)) res.doc_type = 'receipt';
    else if (/^納品書/.test(title)) res.doc_type = 'delivery'; else if (/見積/.test(title)) res.doc_type = 'quote'; else if (/請求/.test(title)) res.doc_type = 'invoice';
    res.autoDebit = /口座振替日|引落(と?し)?日|自動引落/.test(T0);
    if (/見積書|御見積/.test(head) && !/請求書/.test(head)) res.doc_type = 'quote';
    if (/納品書/.test(head) && !/請求書/.test(head)) res.doc_type = 'delivery';
    if (/(返品|赤伝|クレジットノート|Credit\s*Note|返金|値引)(伝票|通知|書|のお知らせ)?/i.test(head)) res.doc_type = res.doc_type === 'invoice' || res.doc_type === 'unknown' ? 'credit_note' : res.doc_type;
    res.reissue = /再発行|訂正|修正版|差替/.test(T);
    res.currency = /USD|US\$|\$\s*\d/.test(T) && !/円|¥|JPY/.test(T.replace(/\(.*?円.*?\)/g, '')) ? 'USD' : 'JPY';
    // 宛先（自社のどの法人か）
    const ents = (ctx.entities || P.defaultSettings().entities);
    const toLine = lines.find(l => /御中|様\s*$|様\s|^To[:\s]/i.test(l)) || '';
    res.toLine = toLine;
    res.entity = (ents.find(e => e.words.some(w => w && toLine.includes(nf(w)))) || (!toLine && ents.find(e => e.words.some(w => w && T.includes(nf(w)) && T.indexOf(nf(w)) < T.length / 2))) || {}).name || null;
    // 登録番号
    let tm = null; for (const l of lines) { const m = l.replace(/[\s\-ー－]/g, '').match(/(?:^|[^A-Za-z])T(\d{10,15})(?!\d)/i); if (m) { tm = m; break; } }
    res.registration_no = tm ? 'T' + tm[1] : null;
    res.registration_valid_format = !!(tm && tm[1].length === 13);
    if (res.registration_no && !res.registration_valid_format) res.problems.push('登録番号の桁が13桁ではありません');
    if (res.registration_valid_format && !P.checkDigit(tm[1])) res.problems.push('登録番号のチェック数字が合いません（法人の番号なら打ち間違い）');
    // 番号
    for (const l of lines) { if (KEY.no.test(l)) { const m = l.replace(KEY.no, '').match(/[:：#]?\s*([A-Za-z0-9][A-Za-z0-9\-_\/]{2,})/); if (m && !/^T\d{13}$/.test(m[1])) { res.invoice_no = m[1]; break; } } }
    res.invoice_no = res.invoice_no || null;
    // 日付
    const base0 = String(ctx.uploaded_at || '').slice(0, 10) || null;
    const near = (re, base) => { for (let i = 0; i < lines.length; i++) if (re.test(lines[i])) { const d = dateIn(lines[i].replace(re, ' '), base) || dateIn(lines[i + 1] || '', base); if (d) return { d, i }; } return null; };
    const iss = near(KEY.issue, base0); res.issue_date = iss ? iss.d : null;
    if (!res.issue_date) { for (const l of lines) { if (KEY.due.test(l) || /納品日|期間|～|〜/.test(l)) continue; const d = dateIn(l, base0); if (d) { res.issue_date = d; break; } } }
    // 支払期限：「翌月末」などの決まり → 日付 の順に見る
    const TERMS = /(翌々?月\s*\d{1,2}\s*日|翌々?月\s*末日?|当月\s*末日?|\d{1,3}\s*日\s*以内)/;
    const tl = lines.find(l => (KEY.due.test(l) || /締日|締め|支払|払い|Payment/i.test(l)) && TERMS.test(l));
    if (tl) { res.terms = tl.match(TERMS)[1].replace(/\s/g, ''); res.due_date = P.termsDue(res.terms, res.issue_date); }
    if (!res.due_date && res.issue_date) { const dl = lines.find(l => /口座振替日|引落(と?し)?日|振替日/.test(l) && /(毎月)?\s*\d{1,2}\s*日/.test(l) && !DATE_RE.test(l.replace(/^.*?(日)\s*[:：]?/, ''))); if (dl) { const n = +dl.replace(/^.*?(口座振替日|引落(と?し)?日|振替日)/, '').match(/(\d{1,2})\s*日/)[1];
      let y = +res.issue_date.slice(0, 4), mo = +res.issue_date.slice(5, 7); let d = `${y}-${pad(mo)}-${pad(Math.min(n, lastDay(y, mo)))}`; if (d < res.issue_date) { mo++; if (mo > 12) { mo = 1; y++; } d = `${y}-${pad(mo)}-${pad(Math.min(n, lastDay(y, mo)))}`; }
      if (/翌営業日|休業日|土日|祝/.test(dl)) d = P.nextBusinessDay(d, ctx.holidays); res.due_date = d; res.terms = `口座振替 毎月${n}日`; } }
    if (!res.due_date) { for (let i = 0; i < lines.length; i++) { const l = lines[i]; if (!KEY.due.test(l)) continue; let d = dateIn(l.replace(KEY.due, ' '), res.issue_date || base0); if (!d && /[:：]\s*$/.test(l)) d = dateIn(lines[i + 1] || '', res.issue_date || base0); if (d) { res.due_date = d; break; } } }
    // 金額：見出しの行（または次の行）の数字
    const amountAt = (re, opt) => {
      for (let i = 0; i < lines.length; i++) {
        if (!re.test(lines[i])) continue; if (opt && opt.not && opt.not.test(lines[i])) continue;
        const rest = lines[i].replace(re, ' ').replace(/\d{1,2}(\.\d+)?\s*%/g, ' ');
        let v = yen(rest).filter(x => Math.abs(x) >= 1);
        if (!v.length && lines[i + 1] && !/[a-zA-Zぁ-んァ-ン一-龥]{2,}/.test(lines[i + 1].replace(/円|税込|¥|\(|\)/g, ''))) v = yen(lines[i + 1]);
        if (v.length) return v[v.length - 1];
      }
      return null;
    };
    const net = amountAt(KEY.net); const whv = amountAt(KEY.wh, { not: KEY.net });
    let total = amountAt(KEY.total, { not: /差引|源泉|内消費税|消費税額|税額|前回|繰越|御?入金/ });
    // 照合：合計らしい行を全部、2通り（空白でつなぐ／つながない）に読んで、いちばん多く一致する値を使う
    { const cand = new Map(); const TOT = /御?請求(金額|額)|合計|総額|Total|Amount\s*Due/i;
      lines.forEach((l, i) => { if (!TOT.test(l) || /差引|源泉|消費税|税額|小計|対象|前回|繰越|入金|充当|振込/.test(l)) return; const rest = l.replace(TOT, ' ').replace(/\d{1,2}(\.\d+)?\s*%/g, ' ');
        const a = yen(rest).filter(x => x > 0), b = yen(rest, true).filter(x => x > 0); new Set([a[a.length - 1], b[b.length - 1]].filter(Boolean)).forEach(v => cand.set(v, (cand.get(v) || 0) + 1)); });
      const best = [...cand.entries()].sort((x, y) => y[1] - x[1])[0]; if (best && best[1] >= 2 && best[0] !== total && !(cand.get(total) >= best[1])) total = best[0]; }
    res.wh_on_invoice = whv != null ? Math.abs(whv) : 0;
    if (total == null && net != null) total = net + res.wh_on_invoice;
    // 合計が差引後の額を拾ったとき（「ご請求金額 90,000（源泉後）」）
    if (net != null && total === net && res.wh_on_invoice) total = net + res.wh_on_invoice;
    res.total = total;
    res.net_on_invoice = net;
    // 前払金の充当（「前払金充当額 -1,100,000」）：請求額はその前、払う額は引いた後
    const pre = amountAt(/前払金?(充当|相殺)|前受金?(充当|相殺)|前払(い)?分/); res.prepayment_offset = pre ? Math.abs(pre) : 0;
    if (res.prepayment_offset && res.total != null) { const gross = amountAt(/税込合計|総合計|合計金額/, { not: /前払|充当|差引/ }); if (gross && gross - res.prepayment_offset === res.total) res.total = gross; }
    // 前回の残り（繰越）を含む請求
    const carry = amountAt(/繰越(金額|額)?|前回(残|未入金)/); res.carry = carry > 0 ? carry : 0;
    const kaiage = amountAt(/今回(御|お)?(買上|買い上げ|お買上げ?|取引|ご利用)(額|高|分)?/); if (kaiage && /前回/.test(T)) res.total = kaiage; if (carry && carry > 0) res.problems.push(`前回の残り（繰越）${carry.toLocaleString()}円を含む請求です。前の月の請求書と合わせて確認してください`);
    // 立替金・不課税（源泉のもとから外す）
    res.nontaxable = 0; lines.forEach(l => { if (/立替|不課税|\(非\)/.test(l) && !/対象|合計|小計|^不課税・立替等/.test(l)) { const v = yen(l.replace(/\d+\s*(個|枚|件|式|回)/g, ' ')).filter(x => x > 0); if (v.length) res.nontaxable += v[v.length - 1]; } });
    if (res.doc_type === 'credit_note' && res.total > 0) res.total = -res.total;
    // 税率ごと
    res.tax_by_rate = {}; res.taxable_by_rate = {};
    lines.forEach((l, i) => {
      const m = l.match(/(10|8)\s*%\s*(対象|対象額|対象計|課税|$)/); if (!m) return;
      const v = yen(l.replace(/(10|8)\s*%/g, ' ')).filter(x => x > 0);
      if (v.length) res.taxable_by_rate[m[1]] = (res.taxable_by_rate[m[1]] || 0) + v[0];
      const tx = l.match(/(消費税|税額|内税)[^\d¥\\-]*(.*)$/); const tv = tx ? yen(tx[2]).filter(x => x > 0) : (v.length > 1 ? [v[1]] : []);
      if (tv.length) res.tax_by_rate[m[1]] = (res.tax_by_rate[m[1]] || 0) + tv[0];
    });
    // 行の合計と請求額が合うか
    const lineSum = Object.keys(res.taxable_by_rate).reduce((a, k) => a + res.taxable_by_rate[k] + (res.tax_by_rate[k] || 0), 0) + (res.nontaxable || 0);
    if (lineSum && res.total != null && Math.abs(lineSum - Math.abs(res.total)) > 0 && Math.abs(lineSum - Math.abs(res.total)) <= 2) res.problems.push(`税率ごとの合計と請求額が ${Math.abs(lineSum - Math.abs(res.total))}円 ずれています（端数の計算違い）`);
    // 取引先（発行元）
    res.vendor = P.vendorOf(lines, toLine, ctx.vendors || [], [].concat(...(ctx.entities || []).map(e => e.words || [])));
    res.fee_vendor_pays = /(振込)?手数料は?\s*(当方|当社|弊社)\s*負担/.test(T);
    if (res.total == null) res.problems.push('請求額が読めません');
    // 宛先が自社の名前でない（よその会社あての請求書が紛れている）
    if (toLine && !res.entity && res.doc_type === 'invoice') { res.notOurs = true; res.problems.push(`宛先「${toLine.replace(/御中|様/g, '').trim()}」が自社の名前ではありません`); }
    if (!res.issue_date) res.problems.push('請求日が読めません');
    if (!res.due_date && res.doc_type === 'invoice') res.problems.push('支払期限が読めません');
    if (res.currency !== 'JPY') res.problems.push('外貨の請求です（円の額は人が入れる）');
    return res;
  };
  // 法人番号のチェック数字（先頭1桁）
  P.checkDigit = d13 => { const d = d13.split('').map(Number); let s = 0; for (let i = 1; i <= 12; i++) s += d[13 - i] * (i % 2 ? 1 : 2); return d[0] === 9 - (s % 9); };

  const CORP = /株式会社|\(株\)|有限会社|\(有\)|合同会社|一般社団法人|[^\s]法人|会社|商店|商会|工業|運輸|航空|ガス|燃料|石油|酒店|酒販|食品|フーズ|物産|クリーニング|リネン|サービス|不動産|Inc\.?|LLC|Ltd\.?|Co\.,?/i;
  P.vendorOf = (lines, toLine, vendors, ownWords) => {
    const own = l => (ownWords || []).some(w => w && C.normName(l).includes(C.normName(w)));
    // 1) 取引先の一覧に載っている名前が文中にあれば、それ（いちばん確か）
    let best = null, bs = 0;
    const T = lines.join('\n');
    for (const v of vendors) {
      for (const n of [v.name, ...(v.alias || [])].filter(Boolean)) {
        const nn = C.normName(n); if (nn.length < 2) continue;
        if (C.normName(T).includes(nn)) { const s = nn.length + 10; if (s > bs) { bs = s; best = v.name; } }
      }
    }
    if (best) return best;
    // 2) 会社らしい名前で、宛先の行ではないもの
    const cand = lines.filter(l => l !== toLine && !own(l) && !/御中|様$|請求書|見積|納品/.test(l) && CORP.test(l) && l.length <= 40);
    if (cand.length) return cand[0].replace(/^(発行元|請求元|From)[:：\s]*/i, '').replace(/\s*(TEL|電話|〒).*$/i, '').trim();
    // 3) 登録番号・住所・電話の直前の行（個人名のことが多い）
    const i = lines.findIndex(l => /登録番号|〒|TEL|電話/.test(l));
    if (i > 0) return lines[i - 1].trim();
    return null;
  };

  // 祝日（国のカレンダー：毎年増やす。内閣府「国民の祝日について」で確認）
  P.HOLIDAYS = ['2026-01-01', '2026-01-12', '2026-02-11', '2026-02-23', '2026-03-20', '2026-04-29', '2026-05-03', '2026-05-04', '2026-05-05', '2026-05-06', '2026-07-20', '2026-08-11', '2026-09-21', '2026-09-22', '2026-09-23', '2026-10-12', '2026-11-03', '2026-11-23',
    '2027-01-01', '2027-01-11', '2027-02-11', '2027-02-23', '2027-03-21', '2027-03-22', '2027-04-29', '2027-05-03', '2027-05-04', '2027-05-05', '2027-07-19', '2027-08-11', '2027-09-20', '2027-09-23', '2027-10-11', '2027-11-03', '2027-11-23'];
  P.nextBusinessDay = (d, hol) => { const H = new Set(hol || P.HOLIDAYS); for (let i = 0; i < 10; i++) { const w = new Date(d + 'T00:00:00Z').getUTCDay(); if (w !== 0 && w !== 6 && !H.has(d) && !/-12-3[01]$|-01-0[1-3]$/.test(d)) return d; d = new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10); } return d; };
  /* ---------- 源泉徴収の計算（率と境目は設定） ---------- */
  P.withholding = (base, S) => {
    const w = (S && S.wh) || P.defaultSettings().wh; if (!base || base <= 0) return 0;
    if (base <= w.border) return Math.floor(base * w.rate1 / 100);
    return Math.floor(w.border * w.rate1 / 100 + (base - w.border) * w.rate2 / 100);
  };

  /* ---------- 全体：請求書の一覧 → 重複・差し替え → 支払予定 → 消し込み ---------- */
  P.compute = state => {
    const S = Object.assign(P.defaultSettings(), state.paySettings || {});
    const D = state.payDecisions || [];
    // 取引先の一覧から探す（一覧の名前に誤字がある前提で、似ていれば同じとみなす）
    const LEGAL = /株式会社|\(株\)|（株）|有限会社|\(有\)|（有）|合同会社|\(同\)|一般社団法人|税理士法人|社会保険労務士事務所|事務所|\s/g;
    const bare = n => C.normName(String(n || '').replace(LEGAL, ''));
    // 同じ名前の別の請求書に書いてある登録番号を借りる（今回だけ番号が抜けている請求書のため）
    const regByName = new Map(); (state.invoices || []).forEach(d => { const e = P.readInvoice(d.text, { entities: S.entities, vendors: S.vendors, uploaded_at: d.uploaded_at }); if (e.vendor && e.registration_no && e.registration_valid_format) regByName.set(C.normName(e.vendor), e.registration_no); });
    const vendorBy = (n, reg) => {
      if (!reg && n) reg = regByName.get(C.normName(n));
      // 1) 登録番号（T番号）が同じ → 同じ取引先（名前の誤字・表記ゆれに強い）
      if (reg) { const r = S.vendors.find(v => v.regNo && v.regNo === reg); if (r) return r; }
      if (!n) return null; let b = null, bs = 0;
      for (const v of S.vendors) { const s = Math.max(C.sim(v.name, n), C.sim(bare(v.name), bare(n))); if (s > bs) { bs = s; b = v; } }
      return bs >= 0.75 ? b : null;
    };
    const docs = (state.invoices || []).map(d => {
      const ext = d.manual ? Object.assign(P.readInvoice(d.text, { entities: S.entities, vendors: S.vendors, uploaded_at: d.uploaded_at }), d.manual) : P.readInvoice(d.text, { entities: S.entities, vendors: S.vendors, uploaded_at: d.uploaded_at });
      return Object.assign({}, d, { ext });
    });
    const out = { invoices: [], schedule: [], whatIs: [], matches: new Map(), bankKinds: new Map() };
    const dec = t => D.filter(x => x.type === t);
    // 1. 種類：見積書・納品書は支払いに入れない（ただし一覧には残す。消さない）
    // 2. 重複と差し替え
    const sorted = docs.slice().sort((a, b) => String(a.uploaded_at || '').localeCompare(String(b.uploaded_at || '')) || a.id.localeCompare(b.id));
    const dupOf = new Map(dec('dup').map(x => [x.id, x.of])), notDup = new Set(dec('notdup').map(x => x.id));
    const supersede = new Map();
    for (let i = 0; i < sorted.length; i++) {
      const b = sorted[i]; if (dupOf.has(b.id) || notDup.has(b.id)) continue;
      for (let j = 0; j < i; j++) {
        const a = sorted[j]; if (dupOf.has(a.id)) continue;
        const sameVendor = a.ext.vendor && b.ext.vendor && C.sim(a.ext.vendor, b.ext.vendor) >= 0.6;
        const sameNo = a.ext.invoice_no && a.ext.invoice_no === b.ext.invoice_no && (sameVendor || !a.ext.vendor || !b.ext.vendor);
        if (sameNo && a.ext.total !== b.ext.total) {
          // 新しい方＝発行日が後／「再発行・差し替え」と書いてある方（アップロード順・ファイル名順はあてにしない）
          const re = x => /再発行|差し?替え|訂正/.test(x.text.slice(0, 400)) ? 1 : 0;
          const newer = (b.ext.issue_date || '') > (a.ext.issue_date || '') ? b : (a.ext.issue_date || '') > (b.ext.issue_date || '') ? a : re(a) > re(b) ? a : b;
          const older = newer === a ? b : a; supersede.set(newer.id, older.id); continue;
        }
        const sameAmt = a.ext.total != null && a.ext.total === b.ext.total && a.ext.issue_date && a.ext.issue_date === b.ext.issue_date && sameVendor;
        // 毎月同じ文面の請求書（警備料・顧問料）は文面がほぼ同じ。番号か日付が違えば別の月の請求書（重複にしない）
        const noA = a.ext.invoice_no && C.fixOcr(nf(a.ext.invoice_no)).toUpperCase(), noB = b.ext.invoice_no && C.fixOcr(nf(b.ext.invoice_no)).toUpperCase();
        const diffNo = noA && noB && noA !== noB, far = a.ext.issue_date && b.ext.issue_date && Math.abs(C.days(a.ext.issue_date, b.ext.issue_date)) >= 20;
        const textSame = !diffNo && !far && C.sim(a.text.slice(0, 600), b.text.slice(0, 600)) >= 0.92;
        if (sameNo || sameAmt || textSame) { dupOf.set(b.id, a.id); break; }
      }
    }
    dec('supersede').forEach(x => supersede.set(x.id, x.of));
    const replaced = new Set([...supersede.values()]);
    // 同じ取引先で、前の請求書には源泉が書いてあった（テンプレートが変わって消えた等）
    const whSeen = new Map(); docs.slice().sort((a, b) => String(a.ext.issue_date).localeCompare(String(b.ext.issue_date))).forEach(d => { if (d.ext.wh_on_invoice && d.ext.vendor) { const k = C.normName(d.ext.vendor); if (!whSeen.has(k)) whSeen.set(k, d.ext.issue_date); } });
    const whMaybe = new Set(docs.filter(d => d.ext.vendor && !CORP.test(d.ext.vendor) && new RegExp(S.wh.words).test(nf(d.text))).map(d => C.normName(d.ext.vendor)));
    // 3. 支払う額
    docs.forEach(d => {
      const e = d.ext, v = vendorBy(e.vendor, e.registration_no) || {};
      const ov = (state.payOverrides || {})[d.id] || {};
      const inv = { id: d.id, file: d.file || d.id, vendor: ov.vendor || e.vendor, entity: ov.entity || e.entity || (v.entity || null), doc_type: ov.doc_type || e.doc_type, invoice_no: e.invoice_no, issue_date: ov.issue_date || e.issue_date,
        due_date: ov.due_date || e.due_date || P.termsDue(v.terms, e.issue_date) || null, total: ov.total != null ? ov.total : e.total, currency: e.currency, tax_by_rate: e.tax_by_rate, registration_no: e.registration_no,
        registration_valid_format: e.registration_valid_format, carry: e.carry || 0, problems: e.problems.slice(), flags: [], status: '' };
      // 再発行の請求書：支払期限は元の請求書のまま（再発行で期限は延びない。延びると書いてあれば人が直す）
      if (supersede.has(d.id) && !ov.due_date) { const o = docs.find(x => x.id === supersede.get(d.id)); if (o && o.ext.due_date && o.ext.due_date >= (e.issue_date || '')) inv.due_date = o.ext.due_date; }
      // 源泉：請求書に書いてあればそれ。なければ取引先の設定。設定がなければ候補の言葉で「確認して」
      let wh = 0;
      if (ov.withholding != null) wh = ov.withholding;
      else if (e.wh_on_invoice) { wh = e.wh_on_invoice; const base = P.whBase2(e, inv.total - (e.prepayment_offset || 0)); const calc = base ? P.withholding(base, S) : 0;
        if (calc && Math.abs(calc - wh) > 1 && !dec('whok').some(x => x.invoice === d.id)) inv.problems.push(`請求書の源泉 ${wh.toLocaleString()}円 は、計算（${base.toLocaleString()}円 に対して ${calc.toLocaleString()}円）と合いません。${base > S.wh.border ? '100万円を超えた分は20.42%です。' : ''}どちらで払いますか？`); }
      else if (v.withholding === true && CORP.test(inv.vendor || '')) { inv.problems.push('取引先の一覧では「源泉あり」ですが、名前は法人です。源泉は引かずにおきました。どちらが正しいか確認してください'); }
      else if (v.withholding === true || (whSeen.has(C.normName(inv.vendor || '')) && whSeen.get(C.normName(inv.vendor || '')) < (inv.issue_date || ''))) {
        const base = P.whBase2(e, inv.total - (e.prepayment_offset || 0)) || P.whBase(d.text, inv.total);
        wh = P.withholding(base, S);
        inv.flags.push(v.withholding === true ? '源泉を計算（請求書に記載なし）' : '源泉を計算（前回までは請求書に記載あり）');
        if (!dec('whok').some(x => C.normName(x.vendor) === C.normName(inv.vendor || ''))) inv.problems.push(`請求書に源泉の記載がありません。${v.withholding === true ? '取引先の設定' : '前回までの請求書'}に合わせて ${wh.toLocaleString()}円 を引きます。この取引先は源泉が要りますか？`);
      } else if (v.withholding == null && !CORP.test(inv.vendor || '') && (new RegExp(S.wh.words).test(nf(d.text)) || whMaybe.has(C.normName(inv.vendor || '')))) {
        // 個人への報酬で源泉が要るかもしれない（同じ取引先の別の請求書に「デザイン」等があれば、これも）→ 引くかどうかは人が決める
        inv.flags.push('源泉が要るかも');
        const base = P.whBase2(e, inv.total - (e.prepayment_offset || 0)) || P.whBase(d.text, inv.total); const calc = P.withholding(base, S);
        if (calc && !dec('whno').some(x => C.normName(x.vendor) === C.normName(inv.vendor || ''))) inv.problems.push(`個人の方への報酬（デザイン・講師・撮影など）は、源泉を引く決まりのことがあります。引くなら ${calc.toLocaleString()}円（交通費などの立替を除いた額で計算）。この取引先は源泉を引きますか？`);
      }
      inv.withholding = wh;
      inv.prepayment_offset = e.prepayment_offset || 0;
      inv.pay_amount = inv.total == null ? null : inv.total - wh - inv.prepayment_offset;
      if (!inv.registration_no && inv.doc_type === 'invoice') inv.flags.push('T番号なし');
      if (dupOf.has(d.id)) { inv.status = '重複'; inv.duplicate_of = dupOf.get(d.id); }
      else if (replaced.has(d.id)) { inv.status = '差し替え済み'; }
      else if (e.notOurs && !ov.entity) inv.status = '宛先が違う（払わない）';
      else if (inv.doc_type === 'quote' || inv.doc_type === 'delivery') inv.status = inv.doc_type === 'quote' ? '見積書（払わない）' : '納品書（払わない）';
      else inv.status = '支払い待ち';
      if (supersede.has(d.id)) inv.supersedes = supersede.get(d.id);
      if (inv.doc_type === 'invoice' || inv.doc_type === 'credit_note' || inv.doc_type === 'unknown') {
        if ((inv.status === '支払い待ち' || inv.status === '宛先が違う（払わない）') && inv.problems.length) out.whatIs.push({ kind: 'invoiceRead', invoice: d.id, q: inv.problems.join('／') });
      }
      if (inv.doc_type === 'unknown' && inv.status === '支払い待ち') out.whatIs.push({ kind: 'docType', invoice: d.id, q: '請求書かどうか分かりません' });
      if (!inv.entity && inv.status === '支払い待ち') inv.flags.push('宛先の法人が不明');
      out.invoices.push(inv);
    });
    // 4. 消し込み（銀行の出金 ↔ 支払い待ちの請求書）
    const bankRows = (state.bankRows || []).slice();
    const kindDec = new Map(dec('bankkind').map(x => [x.row, x.kind]));
    const linkDec = dec('banklink');
    const rules = (state.bankRules || Bk.defaultRules());
    // 人が一度決めた名義は、同じ名義・同じ向き（出金/入金）の行にも使う（freee の「自動登録ルール」と同じ考え方）。請求書の支払いは毎回照合するので覚えない
    const nameKey = r => Bk.kana(String(r.desc || '').replace(/^(振込入金|振込|フリコミ|ﾌﾘｺﾐ|口座振替|ｺｳｻﾞﾌﾘｶｴ)\s*/, '')) + (r.out ? '|out' : '|in');
    const kindByName = new Map(); bankRows.forEach(r => { const k = kindDec.get(r.id); if (k && k !== 'invoice_payment' && Bk.kana(r.desc || '').length >= 3) kindByName.set(nameKey(r), k); });
    bankRows.forEach(r => {
      if (kindDec.has(r.id)) { out.bankKinds.set(r.id, { kind: kindDec.get(r.id), by: '人' }); return; }
      if (kindByName.has(nameKey(r))) { out.bankKinds.set(r.id, { kind: kindByName.get(nameKey(r)), by: '前に人が決めた同じ名義' }); return; }
      const g = Bk.guessKind(r, rules, S.own || []); if (g) out.bankKinds.set(r.id, g);
    });
    // どの法人の口座か：設定（accountEntity）→ CSVの口座名義。別の法人どうしの送金は「自社の口座間の移動」にしない
    const entWords = (S.entities || []).map(e => ({ name: e.name, words: (e.words || []).map(w => Bk.kana(w)).filter(w => w.length >= 3) }));
    const entOfName = t => { const k = Bk.kana(t || ''); const e = entWords.find(e => e.words.some(w => k.includes(w))); return e ? e.name : null; };
    const entOf = r => (S.accountEntity || {})[r.bank] || entOfName(r.holder);
    bankRows.filter(r => !out.bankKinds.has(r.id) && entOf(r)).forEach(r => { const other = entOfName(r.desc); if (other && other !== entOf(r)) out.bankKinds.set(r.id, { kind: 'other', by: `関連する別の法人（${other}）との送金` }); });
    Bk.pairInternal(bankRows.filter(r => !out.bankKinds.has(r.id)), entOf).forEach(([o, i]) => { out.bankKinds.set(o, { kind: 'internal_transfer', by: '同じ日・同じ額の出と入' }); out.bankKinds.set(i, { kind: 'internal_transfer', by: '同じ日・同じ額の出と入' }); });
    const open = out.invoices.filter(x => x.status === '支払い待ち' && x.pay_amount != null && x.currency === 'JPY');
    const usd = out.invoices.filter(x => x.status === '支払い待ち' && x.total != null && x.currency !== 'JPY');
    const paid = new Map(); // invoiceId -> [rowIds]
    const rowUsed = new Map(); // rowId -> [invoiceIds]
    const link = (rowId, invIds, how) => { rowUsed.set(rowId, (rowUsed.get(rowId) || []).concat(invIds)); invIds.forEach(id => paid.set(id, (paid.get(id) || []).concat(rowId))); out.matches.set(rowId, { invoices: invIds, how }); };
    linkDec.forEach(x => link(x.row, x.invoices, '人'));
    // 一部だけ払った請求書の「残り」（人が「一部払い」と結んだもの）。残りは次の出金の候補に残す
    const rowAmt = id => { const r = bankRows.find(b => b.id === id); return r ? (r.out || -r.in) : 0; };
    const rest = inv => { const ids = paid.get(inv.id) || []; return inv.pay_amount - ids.reduce((a, id) => a + (((out.matches.get(id) || {}).invoices || []).length === 1 ? rowAmt(id) : inv.pay_amount), 0); };
    const openLeft = inv => !paid.has(inv.id) || (dec('partial').some(x => x.invoice === inv.id) && rest(inv) > S.feeMax);
    const amtOf = inv => paid.has(inv.id) ? rest(inv) : inv.pay_amount;
    const outs = bankRows.filter(r => (r.out > 0 || r.in > 0) && !rowUsed.has(r.id) && !(out.bankKinds.get(r.id) && out.bankKinds.get(r.id).by === '人' && out.bankKinds.get(r.id).kind !== 'invoice_payment'));
    // 人が「この出金はこの請求書」と答えたら、その名義（ｶ)ﾔﾏﾀﾞ…）を取引先の別名として覚える（freee の自動登録ルールと同じ考え方）
    const learned = new Map();
    linkDec.forEach(x => { const r = bankRows.find(b => b.id === x.row); const inv = out.invoices.find(i => i.id === (x.invoices || [])[0]); if (r && inv && inv.vendor) { const k = C.normName(inv.vendor); learned.set(k, (learned.get(k) || []).concat(r.desc)); } });
    out.learned = learned;
    const vk = inv => { const v = vendorBy(inv.vendor, inv.registration_no) || {}; return [v.kana, v.yomi && nf(v.yomi).replace(/^(カブシキ|ユウゲン|ゴウドウ)ガイシ[ャヤ]|(カブシキ|ユウゲン|ゴウドウ)ガイシ[ャヤ]$|^(ゼイリシ|イツパンシ[ャヤ]ダン|イッパンシャダン|イリョウ|シャカイフクシ)ホウジン/g, ''), inv.vendor, ...(v.alias || []), ...(learned.get(C.normName(inv.vendor || '')) || [])].filter(Boolean); };
    const nameScore = (r, inv) => Math.max(0, ...vk(inv).map(n => { const a = Bk.kana(r.desc), b = Bk.kana(n); if (!a || !b) return 0; return Math.max(C.sim(a, b), b.length >= 3 && a.includes(b.slice(0, Math.min(6, b.length))) ? 0.9 : 0); }));
    const inWin = (r, inv) => { const d0 = inv.issue_date || inv.due_date; if (!d0) return true; const lo = C.days(r.date, d0) >= -S.dayBefore; const hi = C.days(r.date, inv.due_date || inv.issue_date) <= S.dayAfter; return lo && hi; };
    // 先方が手数料を引いた（少ない）／銀行が手数料を出金に含めた（多い）の両方を許す
    const amtOK = (paidAmt, want) => paidAmt === want || (want > 0 && Math.abs(want - paidAmt) <= S.feeMax && paidAmt !== want);
    const signed = r => r.out > 0 ? r.out : -r.in; // 返金（入金）はマイナスの請求書（返品）と結ぶ
    // a) 1行＝1枚：金額が合い（または手数料分だけ少ない）、名前が似ている
    const pass = (minName, needUnique) => {
      for (const r of outs) {
        if (rowUsed.has(r.id)) continue;
        const k = out.bankKinds.get(r.id); if (k && k.kind !== 'invoice_payment' && k.kind !== 'fee' && k.kind !== 'refund') { if (!(k.kind === 'fee' && false)) continue; }
        const amt = signed(r);
        const c = open.filter(inv => !paid.has(inv.id) && amtOK(amt, inv.pay_amount) && inWin(r, inv) && nameScore(r, inv) >= minName);
        if (!c.length) continue;
        if (c.length > 1) { c.sort((a, b) => nameScore(r, b) - nameScore(r, a) || Math.abs(C.days(r.date, a.due_date || a.issue_date)) - Math.abs(C.days(r.date, b.due_date || b.issue_date))); if (needUnique && nameScore(r, c[0]) === nameScore(r, c[1]) && amt === c[1].pay_amount) continue; }
        link(r.id, [c[0].id], amt === c[0].pay_amount ? '金額・名前' : amt < c[0].pay_amount ? `金額（手数料 ${c[0].pay_amount - amt}円 差引）・名前` : `金額（手数料 ${amt - c[0].pay_amount}円 込み）・名前`);
      }
    };
    pass(0.5, false);
    // b) 1行＝まとめて払った複数枚（同じ取引先の支払い待ちの組み合わせ）
    for (const r of outs) {
      if (rowUsed.has(r.id) || r.out <= 0) continue; const k = out.bankKinds.get(r.id); if (k && k.kind !== 'invoice_payment') continue;
      // 取引先は一覧の名前でまとめる（OCRで「フ一ズ」「フーズ」と割れても同じ取引先）。返品伝票（マイナス）も相殺に使う
      const groups = new Map(); open.filter(inv => openLeft(inv) && inv.pay_amount !== 0 && inWin(r, inv) && nameScore(r, inv) >= 0.5).forEach(inv => { const vm = vendorBy(inv.vendor, inv.registration_no); const key = vm ? 'v:' + vm.name : C.normName(inv.vendor || ''); if (!groups.has(key)) groups.set(key, []); groups.get(key).push(inv); });
      for (const g of groups.values()) {
        if (g.length < 2 || g.length > 14) continue;
        const hit = subset(g.map(x => Object.assign({}, x, { pay_amount: amtOf(x) })), r.out, S.feeMax); if (hit) { link(r.id, hit.map(x => x.id), hit.some(x => x.pay_amount < 0) ? `まとめ払い ${hit.length}枚（返品を相殺）` : `まとめ払い ${hit.length}枚`); break; }
      }
    }
    // c) 分けて払った（複数行の合計＝1枚）
    open.filter(inv => !paid.has(inv.id) && inv.pay_amount > 0).forEach(inv => {
      const rs = outs.filter(r => !rowUsed.has(r.id) && r.out > 0 && r.out < inv.pay_amount && inWin(r, inv) && nameScore(r, inv) >= 0.5 && !(out.bankKinds.get(r.id) && out.bankKinds.get(r.id).kind !== 'invoice_payment'));
      if (rs.length >= 2 && rs.length <= 12) { const hit = subset(rs.map(r => ({ id: r.id, pay_amount: r.out })), inv.pay_amount, S.feeMax * 2); if (hit) hit.forEach(h => link(h.id, [inv.id], '分割払い')); }
    });
    // b2) 総合振込（「ｿｳｺﾞｳﾌﾘｺﾐ 3ｹﾝ」のように件数が書いてある）→ 取引先をまたいで、件数と合計がぴったり合う組み合わせ
    for (const r of outs) {
      if (rowUsed.has(r.id) || r.out <= 0) continue;
      const m = Bk.kana(r.desc).match(/(ソウゴウフリコミ|総合振込|ソウフリ)(\d+)ケ?ン?/); if (!m) continue; const n = +m[2];
      const pool = open.filter(inv => !paid.has(inv.id) && inv.pay_amount > 0 && (inv.due_date ? Math.abs(C.days(r.date, inv.due_date)) <= 10 : inWin(r, inv))).slice(0, 22);
      const hits = []; (function go(i, pick, sum) { if (hits.length > 1) return; if (pick.length === n) { if (Math.abs(sum - r.out) <= S.feeMax) hits.push(pick.slice()); return; } for (let j = i; j < pool.length; j++) { if (sum + pool[j].pay_amount > r.out + S.feeMax) continue; pick.push(pool[j]); go(j + 1, pick, sum + pool[j].pay_amount); pick.pop(); } })(0, [], 0);
      if (hits.length === 1) { const d = r.out - hits[0].reduce((a, x) => a + x.pay_amount, 0); link(r.id, hits[0].map(x => x.id), d ? `総合振込 ${n}件（件数が一致・手数料 ${d}円 込み）` : `総合振込 ${n}件（件数と合計が一致）`); }
      else if (hits.length > 1) out.whatIs.push({ kind: 'bankGuess', row: r.id, options: [...new Set([].concat(...hits).map(x => x.id))], q: `総合振込 ${n}件 の中身の候補が複数あります。どれとどれですか？` });
    }
    // b3) 外貨（Visaデビット等）：明細の「1,188.00USD」と請求額が同じで、名前が似ている
    for (const r of outs) {
      if (rowUsed.has(r.id) || r.out <= 0) continue; const m = nf(r.desc).match(/([\d,]+(?:\.\d+)?)\s*(USD|US\$)/i); if (!m) continue;
      const fx = parseFloat(m[1].replace(/,/g, ''));
      const c = usd.filter(inv => !paid.has(inv.id) && Math.abs(inv.total - fx) < 0.01 && C.sim(Bk.kana(r.desc).replace(/[\d.,]+USD/i, ''), Bk.kana(inv.vendor || '')) >= 0.3);
      if (c.length === 1) { link(r.id, [c[0].id], `外貨 ${fx}USD（円 ${r.out.toLocaleString()}）`); c[0].jpy_paid = r.out; c[0].flags.push(`円での支払額 ${r.out.toLocaleString()}円（為替 ${(r.out / fx).toFixed(2)}円）`); }
    }
    // b4) 一部払いのあとの残り（人が「一部払い」と答えた請求書の残り＋同じ取引先の別の請求書）
    for (const r of outs) {
      if (rowUsed.has(r.id) || r.out <= 0) continue;
      const c = open.filter(inv => paid.has(inv.id) && openLeft(inv) && nameScore(r, inv) >= 0.5); if (!c.length) continue;
      for (const inv of c) {
        const left = rest(inv); if (amtOK(r.out, left)) { link(r.id, [inv.id], `残り ${left.toLocaleString()}円`); break; }
        const others = open.filter(o => o.id !== inv.id && !paid.has(o.id) && nameScore(r, o) >= 0.5 && inWin(r, o));
        const hit = others.find(o => amtOK(r.out, left + o.pay_amount)); if (hit) { link(r.id, [inv.id, hit.id], `残り ${left.toLocaleString()}円 ＋ 1枚`); break; }
      }
    }
    // b5) 繰越：今回の請求書に「前回の残り ○円」が入っている → 前回の請求書（その分だけ足りなかった）もこの出金で払い終わったことにする
    for (const [rowId, m] of out.matches) {
      if (m.invoices.length !== 1) continue; const cur = out.invoices.find(i => i.id === m.invoices[0]); if (!cur || !cur.carry) continue;
      const prev = open.filter(o => o.id !== cur.id && paid.has(o.id) && (o.issue_date || '') < (cur.issue_date || '') && vendorBy(o.vendor, o.registration_no) === vendorBy(cur.vendor, cur.registration_no) && vendorBy(cur.vendor, cur.registration_no))
        .filter(o => Math.abs(o.pay_amount - (paid.get(o.id) || []).reduce((a, id) => a + rowAmt(id), 0) - cur.carry) <= 0).sort((a, b) => String(b.issue_date).localeCompare(String(a.issue_date)))[0];
      if (prev) { m.invoices.push(prev.id); paid.set(prev.id, paid.get(prev.id).concat(rowId)); rowUsed.set(rowId, rowUsed.get(rowId).concat(prev.id)); m.how += `＋前回の残り ${cur.carry.toLocaleString()}円`; }
    }
    // d) 名前が読めない（ｶ)ﾔﾏ… が切れている等）けど、金額と日付だけで1つに決まる → 自動にせず「たぶんこれ」で人に聞く
    for (const r of outs) {
      if (rowUsed.has(r.id) || r.out <= 0) continue; const k = out.bankKinds.get(r.id); if (k && k.kind !== 'invoice_payment') continue;
      // 期日にいちばん近いものを先頭に（毎月同じ額の口座振替など）
      const near = inv => Math.abs(C.days(r.date, inv.due_date || inv.issue_date || r.date));
      const c = open.filter(inv => !paid.has(inv.id) && amtOK(r.out, inv.pay_amount) && inWin(r, inv)).sort((a, b) => near(a) - near(b));
      // 二重払い：もう払った請求書と、名前も金額も同じ出金がもう1回ある（同じ請求書を2回撮った、組戻し後の再送 など）
      const twice = open.filter(inv => paid.has(inv.id) && !dec('partial').some(x => x.invoice === inv.id) && amtOK(r.out, inv.pay_amount) && nameScore(r, inv) >= 0.5);
      if (twice.length) { out.whatIs.push({ kind: 'doublePay', row: r.id, options: twice.map(x => x.id), q: `この請求書は ${(() => { const f = bankRows.find(b => b.id === (paid.get(twice[0].id) || [])[0]); return f ? `${f.date.slice(5).replace('-', '/')} に ${f.out.toLocaleString()}円` : 'すでに'; })()} 払っています。同じ額をもう1回払っています。二重払いですか？ 返ってきた振込の送り直しですか？` }); continue; }
      if (c.length) { const sure = c.length > 1 && near(c[0]) <= 5 && near(c[1]) > 15; out.whatIs.push({ kind: 'bankGuess', row: r.id, options: sure ? [c[0].id] : c.map(x => x.id), q: sure ? '金額が同じで、期日がいちばん近い請求書があります。これの支払いですか？' : c.length === 1 ? '金額と日付が合う請求書があります。これの支払いですか？' : `金額と日付が合う請求書が ${c.length}枚 あります。どれですか？` }); continue; }
      // 名前ははっきり合うが金額が違う（一部払い・源泉の引き方の違い・手数料の扱い）→ 差額を見せて人に聞く
      const byName = open.filter(inv => openLeft(inv) && inv.pay_amount > 0 && inWin(r, inv) && nameScore(r, inv) >= 0.85).sort((a, b) => Math.abs(amtOf(a) - r.out) - Math.abs(amtOf(b) - r.out)).slice(0, 4);
      if (byName.length) out.whatIs.push({ kind: 'bankGuess', row: r.id, options: byName.map(x => x.id), amountDiff: byName.map(x => r.out - amtOf(x)), q: `名前が合う請求書はありますが、金額が ${(r.out - amtOf(byName[0])).toLocaleString()}円 違います。一部払い・源泉の引き方・手数料のどれかですか？` });
      else if (!k) out.whatIs.push({ kind: 'bankUnknown', row: r.id, q: 'この出金は何ですか？（請求書・給与・税金・カード引落…）' });
    }
    bankRows.forEach(r => { if (r.in > 0 && !rowUsed.has(r.id) && !out.bankKinds.has(r.id)) out.whatIs.push({ kind: 'bankUnknownIn', row: r.id, q: 'この入金は何ですか？' }); });
    // 5. 支払予定（払っていないもの）と、期限切れ
    const today = state.today || new Date().toISOString().slice(0, 10);
    out.invoices.forEach(inv => {
      inv.paid_by = paid.get(inv.id) || [];
      if (inv.status !== '支払い待ち') return;
      if (inv.paid_by.length) { const sum = inv.paid_by.reduce((a, id) => a + ((bankRows.find(r => r.id === id) || {}).out || 0), 0); inv.status = sum && sum < inv.pay_amount - S.feeMax ? '一部支払い済み' : '支払い済み'; return; }
      if (inv.due_date && inv.due_date < today) inv.flags.push('期限切れ');
      out.schedule.push(inv);
    });
    out.schedule.sort((a, b) => String(a.due_date || '9999').localeCompare(String(b.due_date || '9999')));
    // 払い終わった請求書には、支払いに関係ない質問（期限が読めない等）はしない。お金に関わる質問（額・源泉・宛先）だけ残す
    out.whatIs = out.whatIs.map(w => {
      if (w.kind !== 'invoiceRead') return w; const inv = out.invoices.find(i => i.id === w.invoice); if (!inv || inv.status !== '支払い済み') return w;
      // 登録番号の問題は払った後も消費税の控除に効くので残す
      const q = w.q.split('／').filter(x => !/期限/.test(x)); return q.length ? Object.assign({}, w, { q: q.join('／') }) : null;
    }).filter(Boolean);
    // フリーランス新法：受け取りから60日を超える期限は印（判断は人。設定で外せる）
    if (S.check60 !== false) out.invoices.forEach(inv => { if (inv.issue_date && inv.due_date && C.days(inv.due_date, inv.issue_date) > 60 && !CORP.test(inv.vendor || '')) inv.flags.push('60日を超える期限'); });
    out.balance = Bk.checkBalance(bankRows);
    out.balance.forEach(b => { if (!dec('gapok').some(x => x.row === b.row)) out.whatIs.push({ kind: 'bankGap', row: b.row, q: b.q }); });
    return out;
  };
  // 源泉の計算のもと：消費税が分けて書いてあれば税抜、なければ総額
  P.whBase2 = (e, total) => { const tax = Object.values(e.tax_by_rate || {}).reduce((a, b) => a + b, 0); return tax ? total - tax - (e.nontaxable || 0) : null; };
  P.whBase = (text, total) => {
    const lines = nf(text).split(/\r?\n/);
    const tl = lines.find(l => /消費税/.test(l) && !/対象|込/.test(l)); if (!tl) return total;
    const v = yen(tl.replace(/\d{1,2}\s*%/g, ' ')).filter(x => x > 0); return v.length ? total - v[v.length - 1] : total;
  };
  function subset(items, target, tol) {
    const n = items.length; let best = null;
    for (let mask = 1; mask < (1 << n); mask++) {
      if ((mask & (mask - 1)) === 0) continue; // 2枚以上
      let s = 0; const pick = []; for (let i = 0; i < n; i++) if (mask & (1 << i)) { s += items[i].pay_amount; pick.push(items[i]); }
      if (s === target || Math.abs(s - target) <= tol) { if (!best || pick.length > best.length) best = pick; if (s === target) return pick; }
    }
    return best;
  }


  /* ---------- 取引先の一覧（CSV） ---------- */
  // 列名で探す。銀行コードは無い一覧が多いので、銀行名・支店名も持つ（振込データには銀行コードが要る → 人が入れる）
  P.readVendors = text => {
    const rows = C.parseCSV(String(text).replace(/^\uFEFF/, '')).filter(r => r.some(x => nf(x))); const h = rows[0].map(x => nf(x));
    const c = res => h.findIndex(x => res.test(x));
    const ni = c(/取引先名$|^名称|^取引先$|会社名|氏名|^支払先(名)?$|^仕入先(名)?$|^相手先(名)?$|^業者名?$/), ki = c(/口座名義|名義|受取人/), yi = c(/フリガナ|カナ|ふりがな|読み/), ri = c(/登録番号|インボイス|適格/), bi = c(/銀行名|金融機関名/), bci = c(/銀行コード|金融機関コード/), si = c(/支店名/), sci = c(/支店コード|支店番号/), ti = c(/種別|種目/), ai = c(/口座番号/), wi = c(/源泉/), fi = c(/手数料/), mi = c(/備考|メモ/), pi = c(/^振込先|^口座$|口座情報|支払方法/), tri = c(/支払条件|支払サイト|締め?日|支払期日/), idi = c(/^(支払先|取引先|仕入先)(No|番号|コード|ID)|^コード$/);
    // 「群馬中央銀行 沼田支店 普通 3307712 ｶ)ｼﾞﾖｳｼﾕｳ…」のように1つの欄にまとめて書いた振込先
    const ACC = /^(.+?(?:銀行|信用金庫|信金|信用組合|信組|労働金庫|農業協同組合|農協|JA\S*))\s+(.+?(?:支店|営業部|本店|出張所|支所))\s+(普通|当座|貯蓄)\s*(\d{6,8})\s*(.*)$/;
    return rows.slice(1).filter(r => ni >= 0 && nf(r[ni])).map(r => {
      const p = pi >= 0 ? nf(r[pi]).match(ACC) : null; const memo = mi >= 0 ? nf(r[mi]) : '';
      return { code: idi >= 0 ? nf(r[idi]) : '', name: nf(r[ni]), kana: ki >= 0 ? nf(r[ki]) : (p ? p[5] : ''), yomi: yi >= 0 ? nf(r[yi]) : '', regNo: ri >= 0 ? nf(r[ri]).replace(/[\s-]/g, '') : '', bankName: bi >= 0 ? nf(r[bi]) : (p ? p[1] : ''), bank: bci >= 0 ? nf(r[bci]) : '', branchName: si >= 0 ? nf(r[si]) : (p ? p[2] : ''), branch: sci >= 0 ? nf(r[sci]) : '',
        type: (ti >= 0 && /当座/.test(r[ti])) || (p && p[3] === '当座') ? '2' : '1', number: ai >= 0 ? nf(r[ai]).replace(/\D/g, '') : (p ? p[4] : ''), withholding: wi >= 0 ? (/[○◯〇有要1yY]|対象|あり|要/.test(r[wi]) && !/対象外|なし|不要/.test(r[wi]) ? true : null) : null,
        fee: fi >= 0 ? nf(r[fi]) : '', terms: tri >= 0 ? nf(r[tri]) : '', autoDebit: pi >= 0 && /口座振替|引落/.test(r[pi]), card: pi >= 0 && /カード/.test(r[pi]), memo, old: /^旧|旧口座|使わない|廃止/.test(memo) };
    });
  };

  /* ---------- 全銀協フォーマット（総合振込）120バイト固定長 ---------- */
  // 半角カナ・英数・一部記号だけ。銀行に出す前に、銀行の画面で取り込めるか1回試す（C1）
  const HW = { 'ア': 'ｱ', 'イ': 'ｲ', 'ウ': 'ｳ', 'エ': 'ｴ', 'オ': 'ｵ', 'カ': 'ｶ', 'キ': 'ｷ', 'ク': 'ｸ', 'ケ': 'ｹ', 'コ': 'ｺ', 'サ': 'ｻ', 'シ': 'ｼ', 'ス': 'ｽ', 'セ': 'ｾ', 'ソ': 'ｿ', 'タ': 'ﾀ', 'チ': 'ﾁ', 'ツ': 'ﾂ', 'テ': 'ﾃ', 'ト': 'ﾄ', 'ナ': 'ﾅ', 'ニ': 'ﾆ', 'ヌ': 'ﾇ', 'ネ': 'ﾈ', 'ノ': 'ﾉ', 'ハ': 'ﾊ', 'ヒ': 'ﾋ', 'フ': 'ﾌ', 'ヘ': 'ﾍ', 'ホ': 'ﾎ', 'マ': 'ﾏ', 'ミ': 'ﾐ', 'ム': 'ﾑ', 'メ': 'ﾒ', 'モ': 'ﾓ', 'ヤ': 'ﾔ', 'ユ': 'ﾕ', 'ヨ': 'ﾖ', 'ラ': 'ﾗ', 'リ': 'ﾘ', 'ル': 'ﾙ', 'レ': 'ﾚ', 'ロ': 'ﾛ', 'ワ': 'ﾜ', 'ヲ': 'ｦ', 'ン': 'ﾝ', 'ー': '-', '－': '-', '（': '(', '）': ')', '　': ' ', '．': '.', '，': ',', '／': '/' };
  const DAK = { 'ガ': 'ｶﾞ', 'ギ': 'ｷﾞ', 'グ': 'ｸﾞ', 'ゲ': 'ｹﾞ', 'ゴ': 'ｺﾞ', 'ザ': 'ｻﾞ', 'ジ': 'ｼﾞ', 'ズ': 'ｽﾞ', 'ゼ': 'ｾﾞ', 'ゾ': 'ｿﾞ', 'ダ': 'ﾀﾞ', 'ヂ': 'ﾁﾞ', 'ヅ': 'ﾂﾞ', 'デ': 'ﾃﾞ', 'ド': 'ﾄﾞ', 'バ': 'ﾊﾞ', 'ビ': 'ﾋﾞ', 'ブ': 'ﾌﾞ', 'ベ': 'ﾍﾞ', 'ボ': 'ﾎﾞ', 'パ': 'ﾊﾟ', 'ピ': 'ﾋﾟ', 'プ': 'ﾌﾟ', 'ペ': 'ﾍﾟ', 'ポ': 'ﾎﾟ', 'ヴ': 'ｳﾞ' };
  const SM = { 'ァ': 'ｱ', 'ィ': 'ｲ', 'ゥ': 'ｳ', 'ェ': 'ｴ', 'ォ': 'ｵ', 'ッ': 'ﾂ', 'ャ': 'ﾔ', 'ュ': 'ﾕ', 'ョ': 'ﾖ', 'ヮ': 'ﾜ' }; // 全銀は小さい字を使えない
  P.zenginKana = s => {
    let t = C.nfkc(s).toUpperCase().replace(/[\u3041-\u3096]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60));
    let o = ''; for (const c of t) o += DAK[c] || SM[c] || HW[c] || c;
    return o.replace(/[^0-9A-Zｦ-ﾟ ()\-.,\/\\]/g, '');
  };
  const fit = (s, n, padc = ' ', left = true) => { s = String(s); if (s.length > n) s = s.slice(0, n); return left ? s + padc.repeat(n - s.length) : padc.repeat(n - s.length) + s; };
  // from: {code(依頼人コード10), name(依頼人名カナ), bank(4), branch(3), type:'1'普通/'2'当座, number(7)}
  // items: {bank(4), branch(3), type, number, name(受取人カナ), amount}
  P.zengin = (from, payDate, items) => {
    const mmdd = payDate.slice(5, 7) + payDate.slice(8, 10);
    const lines = [];
    lines.push('1' + '21' + '0' + fit(from.code || '', 10, '0', false) + fit(P.zenginKana(from.name || ''), 40) + mmdd + fit(from.bank || '', 4, '0', false) + fit('', 15) + fit(from.branch || '', 3, '0', false) + fit('', 15) + (from.type || '1') + fit(from.number || '', 7, '0', false) + fit('', 17));
    const bad = [];
    items.forEach((it, i) => {
      if (!/^\d{4}$/.test(it.bank || '') || !/^\d{3}$/.test(it.branch || '') || !/^\d{1,7}$/.test(it.number || '') || !it.name) bad.push(i);
      lines.push('2' + fit(it.bank || '', 4, '0', false) + fit('', 15) + fit(it.branch || '', 3, '0', false) + fit('', 15) + fit('', 4) + (it.type || '1') + fit(it.number || '', 7, '0', false) + fit(P.zenginKana(it.name || ''), 30) + fit(it.amount, 10, '0', false) + '0' + fit('', 10) + fit('', 10) + ' ' + ' ' + fit('', 7));
    });
    const sum = items.reduce((a, b) => a + b.amount, 0);
    lines.push('8' + fit(items.length, 6, '0', false) + fit(sum, 12, '0', false) + fit('', 101));
    lines.push('9' + fit('', 119));
    lines.forEach((l, i) => { if (l.length !== 120) throw new Error(`全銀データの${i + 1}行目が120文字になっていません（${l.length}）`); });
    return { text: lines.join('\r\n') + '\r\n', bad, count: items.length, sum };
  };

  root.Pay = P;
  if (typeof module !== 'undefined') module.exports = P;
})(typeof window !== 'undefined' ? window : globalThis);
