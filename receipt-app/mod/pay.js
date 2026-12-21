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
  const DATE_RE = /((?:20\d{2}|令和\s*\d{1,2}|R\s*\d{1,2})\s*[年\/\-.]\s*\d{1,2}\s*[月\/\-.]\s*\d{1,2}\s*日?|\d{1,2}\s*月\s*\d{1,2}\s*日|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},?\s+20\d{2})/i;
  const yen = s => { const m = C.fixOcr(nf(s)).replace(/(\d)\s+(?=[\d,]{2,})/g, '$1').replace(/(\d)\s*,\s*(\d{3})/g, '$1,$2').match(/[-▲△]?\s*[¥\\]?\s*\d{1,3}(?:,\d{3})+(?![\d,])|[-▲△]?\s*[¥\\]?\s*\d+/g); return m ? m.map(x => { const neg = /^[-▲△]/.test(x); const v = +x.replace(/[^\d]/g, ''); return neg ? -v : v; }) : []; };
  const dateIn = (s, base) => {
    s = C.fixOcr(nf(s)); const m = s.match(DATE_RE); if (!m) return null;
    let d = Bk.date(m[1].replace(/日$/, '').replace(/\s/g, '')) || C.parseDate(m[1]);
    if (!d) { const k = m[1].match(/(\d{1,2})\s*月\s*(\d{1,2})/); if (k && base) { let y = +base.slice(0, 4); if (+k[1] < +base.slice(5, 7) - 6) y++; d = `${y}-${pad(+k[1])}-${pad(+k[2])}`; } }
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
    total: /(今回)?ご?請求(金額|額|合計)|御請求(金額|額)|合計金額|総合計|お支払(い)?金額|お支払額|税込合計|請求総額|ご請求総額|Total\s*(Amount|Due)?|Amount\s*Due|Balance\s*Due/i,
    net: /差引(ご?請求|お?支払|振込)|源泉(所得)?税?(差引|控除)後|お振込(金額|額)/,
    wh: /源泉(徴収)?(所得)?税(額)?|源泉徴収/,
    sub: /小計|税抜(合計|金額)?|Subtotal/i,
    no: /(請求書?|インボイス|伝票|Invoice)\s*(番号|No\.?|#|ナンバー)|^\s*No\.?\s*[:：]/i,
    issue: /(請求|発行|作成)日|請求年月日|Invoice\s*Date|^\s*Date/i,
    due: /(お?支払|振込|入金)(い)?(期限|期日|予定日)|支払日|Due\s*Date|Payment\s*Due/i
  };
  P.readInvoice = (text, ctx) => {
    ctx = ctx || {};
    const raw = String(text || ''); const T = nf(raw);
    const lines = T.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const res = { problems: [] };
    // 書類の種類
    const head = lines.slice(0, 8).join(' ');
    res.doc_type = /請求書|御請求|ご請求|INVOICE|請求明細/i.test(T) ? 'invoice' : /見積/.test(T) ? 'quote' : /納品書/.test(T) ? 'delivery' : 'unknown';
    if (/見積書|御見積/.test(head) && !/請求書/.test(head)) res.doc_type = 'quote';
    if (/納品書/.test(head) && !/請求書|請求/.test(head)) res.doc_type = 'delivery';
    if (/(返品|赤伝|クレジットノート|Credit\s*Note|返金|値引)(伝票|通知|書|のお知らせ)?/i.test(head)) res.doc_type = res.doc_type === 'invoice' || res.doc_type === 'unknown' ? 'credit_note' : res.doc_type;
    res.reissue = /再発行|訂正|修正版|差替/.test(T);
    res.currency = /USD|US\$|\$\s*\d/.test(T) && !/円|¥|JPY/.test(T.replace(/\(.*?円.*?\)/g, '')) ? 'USD' : 'JPY';
    // 宛先（自社のどの法人か）
    const ents = (ctx.entities || P.defaultSettings().entities);
    const toLine = lines.find(l => /御中|様\s*$|様\s|^To[:\s]/i.test(l)) || '';
    res.entity = (ents.find(e => e.words.some(w => w && toLine.includes(nf(w)))) || ents.find(e => e.words.some(w => w && T.includes(nf(w)) && T.indexOf(nf(w)) < T.length / 2)) || {}).name || null;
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
    const near = (re) => { for (let i = 0; i < lines.length; i++) if (re.test(lines[i])) { const d = dateIn(lines[i].replace(re, ' ')) || dateIn(lines[i + 1] || ''); if (d) return { d, i }; } return null; };
    const iss = near(KEY.issue); res.issue_date = iss ? iss.d : null;
    if (!res.issue_date) { for (const l of lines) { if (KEY.due.test(l)) continue; const d = dateIn(l); if (d) { res.issue_date = d; break; } } }
    const due = near(KEY.due); res.due_date = due ? due.d : null;
    if (!res.due_date) { const tl = lines.find(l => KEY.due.test(l) || /翌月末|翌々月|当月末|日以内/.test(l)); if (tl) { res.terms = (tl.match(/(翌々?月\s*\d{0,2}\s*日?末?|翌々?月末|当月末|\d{1,3}\s*日\s*以内)/) || [])[1] || null; res.due_date = P.termsDue(res.terms, res.issue_date); } }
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
    let total = amountAt(KEY.total, { not: /差引|源泉|内消費税|消費税額|税額/ });
    res.wh_on_invoice = whv != null ? Math.abs(whv) : 0;
    if (total == null && net != null) total = net + res.wh_on_invoice;
    // 合計が差引後の額を拾ったとき（「ご請求金額 90,000（源泉後）」）
    if (net != null && total === net && res.wh_on_invoice) total = net + res.wh_on_invoice;
    res.total = total;
    res.net_on_invoice = net;
    if (res.doc_type === 'credit_note' && res.total > 0) res.total = -res.total;
    // 税率ごと
    res.tax_by_rate = {};
    lines.forEach((l, i) => {
      const m = l.match(/(10|8)\s*%\s*(対象|対象額|対象計|課税|$)/); if (!m) return;
      const v = yen(l.replace(/(10|8)\s*%/g, ' ')).filter(x => x > 0);
      if (v.length) res.tax_by_rate[m[1]] = (res.tax_by_rate[m[1]] || 0) + v[0];
    });
    // 行の合計と請求額が合うか
    const lineSum = Object.values(res.tax_by_rate).reduce((a, b) => a + b, 0);
    if (lineSum && res.total != null && Math.abs(lineSum - Math.abs(res.total)) > 0 && Math.abs(lineSum - Math.abs(res.total)) <= 2) res.problems.push(`税率ごとの合計と請求額が ${Math.abs(lineSum - Math.abs(res.total))}円 ずれています（端数の計算違い）`);
    // 取引先（発行元）
    res.vendor = P.vendorOf(lines, toLine, ctx.vendors || []);
    res.fee_vendor_pays = /(振込)?手数料は?\s*(当方|当社|弊社)\s*負担/.test(T);
    if (res.total == null) res.problems.push('請求額が読めません');
    if (!res.issue_date) res.problems.push('請求日が読めません');
    if (!res.due_date && res.doc_type === 'invoice') res.problems.push('支払期限が読めません');
    if (res.currency !== 'JPY') res.problems.push('外貨の請求です（円の額は人が入れる）');
    return res;
  };
  // 法人番号のチェック数字（先頭1桁）
  P.checkDigit = d13 => { const d = d13.split('').map(Number); let s = 0; for (let i = 1; i <= 12; i++) s += d[13 - i] * (i % 2 ? 1 : 2); return d[0] === 9 - (s % 9); };

  const CORP = /株式会社|\(株\)|有限会社|\(有\)|合同会社|一般社団法人|事務所|商店|商会|工業|運輸|航空|ガス|燃料|石油|酒店|酒販|食品|フーズ|物産|クリーニング|リネン|サービス|不動産|Inc\.?|LLC|Ltd\.?|Co\.,?/i;
  P.vendorOf = (lines, toLine, vendors) => {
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
    const cand = lines.filter(l => l !== toLine && !/御中|様$|請求書|見積|納品/.test(l) && CORP.test(l) && l.length <= 40);
    if (cand.length) return cand[0].replace(/^(発行元|請求元|From)[:：\s]*/i, '').replace(/\s*(TEL|電話|〒).*$/i, '').trim();
    // 3) 登録番号・住所・電話の直前の行（個人名のことが多い）
    const i = lines.findIndex(l => /登録番号|〒|TEL|電話/.test(l));
    if (i > 0) return lines[i - 1].trim();
    return null;
  };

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
    const vendorBy = n => S.vendors.find(v => v.name === n) || null;
    const docs = (state.invoices || []).map(d => {
      const ext = d.manual ? Object.assign(P.readInvoice(d.text, { entities: S.entities, vendors: S.vendors }), d.manual) : P.readInvoice(d.text, { entities: S.entities, vendors: S.vendors });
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
        if (sameNo && a.ext.total !== b.ext.total) { supersede.set(b.id, a.id); continue; }
        const sameAmt = a.ext.total != null && a.ext.total === b.ext.total && a.ext.issue_date && a.ext.issue_date === b.ext.issue_date && sameVendor;
        const textSame = C.sim(a.text.slice(0, 600), b.text.slice(0, 600)) >= 0.92;
        if (sameNo || sameAmt || textSame) { dupOf.set(b.id, a.id); break; }
      }
    }
    dec('supersede').forEach(x => supersede.set(x.id, x.of));
    const replaced = new Set([...supersede.values()]);
    // 3. 支払う額
    docs.forEach(d => {
      const e = d.ext, v = vendorBy(e.vendor) || {};
      const ov = (state.payOverrides || {})[d.id] || {};
      const inv = { id: d.id, file: d.file || d.id, vendor: ov.vendor || e.vendor, entity: ov.entity || e.entity || (v.entity || null), doc_type: ov.doc_type || e.doc_type, invoice_no: e.invoice_no, issue_date: ov.issue_date || e.issue_date,
        due_date: ov.due_date || e.due_date || P.termsDue(v.terms, e.issue_date) || null, total: ov.total != null ? ov.total : e.total, currency: e.currency, tax_by_rate: e.tax_by_rate, registration_no: e.registration_no,
        registration_valid_format: e.registration_valid_format, problems: e.problems.slice(), flags: [], status: '' };
      // 源泉：請求書に書いてあればそれ。なければ取引先の設定。設定がなければ候補の言葉で「確認して」
      let wh = 0;
      if (ov.withholding != null) wh = ov.withholding;
      else if (e.wh_on_invoice) wh = e.wh_on_invoice;
      else if (v.withholding === true) {
        const tax = (inv.tax_by_rate['10'] || 0) + (inv.tax_by_rate['8'] || 0) ? null : null;
        wh = P.withholding(P.whBase(d.text, inv.total), S);
      } else if (v.withholding == null && !CORP.test(inv.vendor || '') && new RegExp(S.wh.words).test(nf(d.text))) inv.flags.push('源泉が要るかも');
      inv.withholding = wh;
      inv.pay_amount = inv.total == null ? null : inv.total - wh;
      if (!inv.registration_no && inv.doc_type === 'invoice') inv.flags.push('T番号なし');
      if (dupOf.has(d.id)) { inv.status = '重複'; inv.duplicate_of = dupOf.get(d.id); }
      else if (replaced.has(d.id)) { inv.status = '差し替え済み'; }
      else if (inv.doc_type === 'quote' || inv.doc_type === 'delivery') inv.status = inv.doc_type === 'quote' ? '見積書（払わない）' : '納品書（払わない）';
      else inv.status = '支払い待ち';
      if (supersede.has(d.id)) inv.supersedes = supersede.get(d.id);
      if (inv.doc_type === 'invoice' || inv.doc_type === 'credit_note' || inv.doc_type === 'unknown') {
        if (inv.status === '支払い待ち' && inv.problems.length) out.whatIs.push({ kind: 'invoiceRead', invoice: d.id, q: inv.problems.join('／') });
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
    bankRows.forEach(r => {
      if (kindDec.has(r.id)) { out.bankKinds.set(r.id, { kind: kindDec.get(r.id), by: '人' }); return; }
      const g = Bk.guessKind(r, rules, S.own || []); if (g) out.bankKinds.set(r.id, g);
    });
    Bk.pairInternal(bankRows.filter(r => !out.bankKinds.has(r.id))).forEach(([o, i]) => { out.bankKinds.set(o, { kind: 'internal_transfer', by: '同じ日・同じ額の出と入' }); out.bankKinds.set(i, { kind: 'internal_transfer', by: '同じ日・同じ額の出と入' }); });
    const open = out.invoices.filter(x => x.status === '支払い待ち' && x.pay_amount != null && x.currency === 'JPY');
    const paid = new Map(); // invoiceId -> [rowIds]
    const rowUsed = new Map(); // rowId -> [invoiceIds]
    const link = (rowId, invIds, how) => { rowUsed.set(rowId, (rowUsed.get(rowId) || []).concat(invIds)); invIds.forEach(id => paid.set(id, (paid.get(id) || []).concat(rowId))); out.matches.set(rowId, { invoices: invIds, how }); };
    linkDec.forEach(x => link(x.row, x.invoices, '人'));
    const outs = bankRows.filter(r => (r.out > 0 || r.in > 0) && !rowUsed.has(r.id) && !(out.bankKinds.get(r.id) && out.bankKinds.get(r.id).by === '人' && out.bankKinds.get(r.id).kind !== 'invoice_payment'));
    // 人が「この出金はこの請求書」と答えたら、その名義（ｶ)ﾔﾏﾀﾞ…）を取引先の別名として覚える（freee の自動登録ルールと同じ考え方）
    const learned = new Map();
    linkDec.forEach(x => { const r = bankRows.find(b => b.id === x.row); const inv = out.invoices.find(i => i.id === (x.invoices || [])[0]); if (r && inv && inv.vendor) { const k = C.normName(inv.vendor); learned.set(k, (learned.get(k) || []).concat(r.desc)); } });
    out.learned = learned;
    const vk = inv => { const v = vendorBy(inv.vendor) || {}; return [v.kana, inv.vendor, ...(v.alias || []), ...(learned.get(C.normName(inv.vendor || '')) || [])].filter(Boolean); };
    const nameScore = (r, inv) => Math.max(0, ...vk(inv).map(n => { const a = Bk.kana(r.desc), b = Bk.kana(n); if (!a || !b) return 0; return Math.max(C.sim(a, b), b.length >= 3 && a.includes(b.slice(0, Math.min(6, b.length))) ? 0.9 : 0); }));
    const inWin = (r, inv) => { const d0 = inv.issue_date || inv.due_date; if (!d0) return true; const lo = C.days(r.date, d0) >= -S.dayBefore; const hi = C.days(r.date, inv.due_date || inv.issue_date) <= S.dayAfter; return lo && hi; };
    const amtOK = (paidAmt, want) => paidAmt === want || (want > 0 && want - paidAmt > 0 && want - paidAmt <= S.feeMax);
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
        link(r.id, [c[0].id], amt === c[0].pay_amount ? '金額・名前' : `金額（手数料 ${c[0].pay_amount - amt}円 差引）・名前`);
      }
    };
    pass(0.5, false);
    // b) 1行＝まとめて払った複数枚（同じ取引先の支払い待ちの組み合わせ）
    for (const r of outs) {
      if (rowUsed.has(r.id) || r.out <= 0) continue; const k = out.bankKinds.get(r.id); if (k && k.kind !== 'invoice_payment') continue;
      const groups = new Map(); open.filter(inv => !paid.has(inv.id) && inv.pay_amount > 0 && inWin(r, inv) && nameScore(r, inv) >= 0.5).forEach(inv => { const key = C.normName(inv.vendor || ''); if (!groups.has(key)) groups.set(key, []); groups.get(key).push(inv); });
      for (const g of groups.values()) {
        if (g.length < 2 || g.length > 14) continue;
        const hit = subset(g, r.out, S.feeMax); if (hit) { link(r.id, hit.map(x => x.id), `まとめ払い ${hit.length}枚`); break; }
      }
    }
    // c) 分けて払った（複数行の合計＝1枚）
    open.filter(inv => !paid.has(inv.id) && inv.pay_amount > 0).forEach(inv => {
      const rs = outs.filter(r => !rowUsed.has(r.id) && r.out > 0 && r.out < inv.pay_amount && inWin(r, inv) && nameScore(r, inv) >= 0.5 && !(out.bankKinds.get(r.id) && out.bankKinds.get(r.id).kind !== 'invoice_payment'));
      if (rs.length >= 2 && rs.length <= 12) { const hit = subset(rs.map(r => ({ id: r.id, pay_amount: r.out })), inv.pay_amount, S.feeMax * 2); if (hit) hit.forEach(h => link(h.id, [inv.id], '分割払い')); }
    });
    // d) 名前が読めない（ｶ)ﾔﾏ… が切れている等）けど、金額と日付だけで1つに決まる → 自動にせず「たぶんこれ」で人に聞く
    for (const r of outs) {
      if (rowUsed.has(r.id) || r.out <= 0) continue; const k = out.bankKinds.get(r.id); if (k && k.kind !== 'invoice_payment') continue;
      const c = open.filter(inv => !paid.has(inv.id) && amtOK(r.out, inv.pay_amount) && inWin(r, inv));
      if (c.length) out.whatIs.push({ kind: 'bankGuess', row: r.id, options: c.map(x => x.id), q: c.length === 1 ? '金額と日付が合う請求書があります。これの支払いですか？' : `金額と日付が合う請求書が ${c.length}枚 あります。どれですか？` });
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
    // フリーランス新法：受け取りから60日を超える期限は印（判断は人。設定で外せる）
    if (S.check60 !== false) out.invoices.forEach(inv => { if (inv.issue_date && inv.due_date && C.days(inv.due_date, inv.issue_date) > 60 && !CORP.test(inv.vendor || '')) inv.flags.push('60日を超える期限'); });
    out.balance = Bk.checkBalance(bankRows);
    out.balance.forEach(b => out.whatIs.push({ kind: 'bankGap', row: b.row, q: b.q }));
    return out;
  };
  // 源泉の計算のもと：消費税が分けて書いてあれば税抜、なければ総額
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
      if (s === target || (s > target && s - target <= tol)) { if (!best || pick.length > best.length) best = pick; if (s === target) return pick; }
    }
    return best;
  }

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
