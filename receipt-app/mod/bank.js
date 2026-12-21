/* 銀行明細モジュール — 画面なし・同じ入力なら同じ結果
 * 役目：銀行のCSV（銀行ごとに形が違う）を「入出金の行」にそろえる。
 *       残高の連続を確かめて、抜けている行を見つける（抜けゼロのため）。
 *       行の種類（給与・税金・カード引落…）は、設定の言葉ルールで「候補」を付けるだけ。確定は人。
 * 参考：freee「自動で経理」の口座明細取り込み、MF の連携口座。どちらも列は自動判定、残高で抜けを見る。
 */
(function (root) {
  'use strict';
  const C = root.Core || (typeof require !== 'undefined' ? require('../core.js') : null);
  const B = {};
  const nf = s => C.nfkc(s).trim();

  /* ---------- 日付（銀行は書き方がばらばら） ---------- */
  const pad = n => String(n).padStart(2, '0');
  const ok = (y, m, d) => y >= 2000 && y < 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${pad(m)}-${pad(d)}` : null;
  B.date = s => {
    s = nf(s).replace(/\s+/g, '');
    let m;
    if ((m = s.match(/^(20\d{2})(\d{2})(\d{2})$/))) return ok(+m[1], +m[2], +m[3]);
    if ((m = s.match(/^(?:令和|R)(\d{1,2})[年.\/\-](\d{1,2})[月.\/\-](\d{1,2})/i))) return ok(2018 + +m[1], +m[2], +m[3]);
    if ((m = s.match(/^(20\d{2})[年.\/\-](\d{1,2})[月.\/\-](\d{1,2})/))) return ok(+m[1], +m[2], +m[3]);
    if ((m = s.match(/^(\d{2})[.\/\-](\d{1,2})[.\/\-](\d{1,2})$/))) { // 2桁年：令和(1〜30)か西暦下2桁か
      const y = +m[1]; return ok(y <= 30 && y >= 1 ? 2018 + y : 2000 + y, +m[2], +m[3]);
    }
    return C.parseDate(s);
  };
  const money = s => { const t = nf(s).replace(/[,円¥\s]/g, '').replace(/^▲|^△/, '-'); if (!t || !/^-?\d+$/.test(t)) return null; return +t; };

  /* ---------- 列を探す ---------- */
  const col = (h, res) => { for (const re of res) { const i = h.findIndex(x => re.test(nf(x))); if (i >= 0) return i; } return -1; };
  const COLS = {
    date: [/^(取引|お取引|お取扱|勘定|入出金)?日(付)?$/, /^年月日$/, /取引日|日付|年月日|勘定日/],
    out: [/^(お?引出し?|お?支払い?(金額)?|出金(金額)?|払出(金額)?|払戻|引落)(\(円\))?$/, /出金|引出|支払|払出|払戻/],
    in: [/^(お?預入れ?|お?預かり(金額)?|預り(金額)?|入金(金額)?|受入(金額)?)(\(円\))?$/, /入金|預入|預かり|預り|受入/],
    signed: [/^入出金(額|\(円\))?$/, /^(取引)?金額(\(円\))?$/],
    bal: [/残高|現在高|現在\(貸付\)高/],
    desc: [/摘要|取引内容|お取り?扱い?内容|入出金内容|内容|詳細1|お取引内容|取引名/],
    desc2: [/摘要2|摘要内容|詳細2|メモ|備考|振込依頼人|相手/],
    kubun: [/^(入払|入出金|取引)?区分$/]
  };
  B.readBankCsv = (text, bankName, fileName) => {
    const rows = []; // 物理行番号を保つ
    const lines = String(text).replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);
    lines.forEach((ln, i) => { const r = C.parseCSV(ln + '\n')[0]; if (r) rows.push({ r, line: i + 1 }); });
    let hi = -1, h = null;
    for (let k = 0; k < rows.length; k++) {
      const r = rows[k].r;
      if (col(r, COLS.date) >= 0 && (col(r, COLS.out) >= 0 || col(r, COLS.in) >= 0 || col(r, COLS.signed) >= 0) && !r.some(x => B.date(x))) { hi = k; h = r; break; }
    }
    if (hi < 0) throw new Error('銀行明細の見出し行（日付・金額）が見つかりません');
    const si = col(h, COLS.signed), bi = col(h, COLS.bal), ki = col(h, COLS.kubun);
    const pick = res => col(h.map((x, j) => j === si || j === bi || /内容|摘要|残高|区分|日/.test(nf(x)) ? '' : x), res);
    const di = col(h, COLS.date), oi = pick(COLS.out), ii = pick(COLS.in);
    const ti = col(h, COLS.desc); const t2 = col(h, COLS.desc2);
    const out = [], skipped = [], seen = {};
    rows.slice(hi + 1).forEach(({ r, line }) => {
      const dv = nf(r[di] || ''); const date = /^\d{5}$/.test(dv) && +dv > 30000 && +dv < 80000 ? new Date(Date.UTC(1899, 11, 30) + +dv * 864e5).toISOString().slice(0, 10) : B.date(dv); // Excel の日付の数字（46366 = 2026/12/10）
      let o = oi >= 0 ? money(r[oi]) : null, n = ii >= 0 ? money(r[ii]) : null;
      if (oi < 0 && ii < 0 && si >= 0) {
        const v = money(r[si]);
        if (v != null) { const kb = ki >= 0 ? nf(r[ki]) : ''; if (/出|払|引/.test(kb)) o = Math.abs(v); else if (/入|預/.test(kb)) n = Math.abs(v); else if (v < 0) o = -v; else n = v; }
      }
      if (!date || (o == null && n == null)) { if (r.some(x => nf(x))) skipped.push({ line, text: r.join(',') }); return; }
      // 摘要が2列に分かれている銀行：1列目が決まった長さで切れていれば、そのままつなぐ（ﾄﾞ)ｽﾉ-ﾍﾞﾙｼ ＋ ﾗｶﾊﾞ）。濁点だけ次の列に行くこともある
      const d1 = ti >= 0 ? String(r[ti] || '') : '', d2 = t2 >= 0 && t2 !== ti ? String(r[t2] || '') : '';
      let desc = nf(d1 && d2 ? d1 + (/^[ﾞﾟ゛゜]/.test(d2) || d1.length >= (B.descCut || 10) ? '' : ' ') + d2 : d1 || d2);
      // 摘要が空で「取引区分」だけある行（振込手数料・利息など）は区分を使う
      const kb0 = ki >= 0 ? nf(r[ki] || '') : ''; if (!desc && kb0) desc = kb0; else if (kb0 && /手数料|利息|口座振替|自動払込/.test(kb0) && !desc.includes(kb0)) desc = kb0 + ' ' + desc;
      const amt = (n || 0) - (o || 0);
      const key = `${bankName}|${date}|${amt}|${desc}`; seen[key] = (seen[key] || 0) + 1;
      out.push({ id: `B:${key}#${seen[key]}`, bank: bankName, file: fileName || '', line, date, desc, out: o || 0, in: n || 0, balance: bi >= 0 ? money(r[bi]) : null });
    });
    // 前置きの「口座名義」（どの法人の口座か）
    let holder = ''; rows.slice(0, hi).forEach(({ r }) => { const j = r.findIndex(x => /口座名義/.test(nf(x))); if (j < 0) return; const v = nf(r[j]).replace(/^.*口座名義[:：\s]*/, '') || nf(r[j + 1] || ''); holder = v.split(/\s+/)[0] || nf(r[j + 1] || ''); });
    if (holder) out.forEach(x => { x.holder = holder; });
    return { rows: out, skipped, header: { line: rows[hi].line, cols: h, holder } };
  };

  /* ---------- 残高の連続チェック（抜け・重複・順番違いを見つける） ---------- */
  // 前の行の残高 ＋ 入金 − 出金 ＝ この行の残高 になっていなければ、間に行が抜けている
  B.checkBalance = rows => {
    const issues = [];
    const byBank = new Map(); rows.forEach(r => { if (!byBank.has(r.bank)) byBank.set(r.bank, []); byBank.get(r.bank).push(r); });
    for (const [bank, rs] of byBank) {
      let order = rs.slice();
      // 新しい順のCSVがある：残高の連続が合う向きを選ぶ
      const fit = a => { let g = 0; for (let i = 1; i < a.length; i++) if (a[i].balance != null && a[i - 1].balance != null && a[i - 1].balance + a[i].in - a[i].out === a[i].balance) g++; return g; };
      if (fit(order.slice().reverse()) > fit(order)) order = order.slice().reverse();
      for (let i = 1; i < order.length; i++) {
        const p = order[i - 1], c = order[i];
        if (p.balance == null || c.balance == null) continue;
        const exp = p.balance + c.in - c.out;
        if (exp !== c.balance) issues.push({ bank, after: p.id, row: c.id, diff: c.balance - exp, q: `残高が ${(c.balance - exp).toLocaleString()}円 合いません。この間の明細が抜けているかもしれません` });
      }
    }
    return issues;
  };

  /* ---------- 半角カナの名義をそろえる（ｶ)ﾔﾏﾀﾞｼﾖｳﾃﾝ → ヤマダシヨウテン） ---------- */
  B.kana = s => C.normName(String(s || '').replace(/[(（]?(ｶ|カ|ﾕ|ユ|ｼﾔ|シヤ|ﾄﾞ|ド|ｼﾕｳ|ｲ|イ|ｾﾞｲ|ゼイ|ｻﾞｲ|ザイ|ｶﾞｸ|ガク|ﾌｸ|フク|ﾄｸﾋ|トクヒ|ｼﾕｳ|シユウ)[)）]/g, '').replace(/^(振込|フリコミ|ﾌﾘｺﾐ|振込み|ﾌﾘｺﾐ\s*)/, ''));

  /* ---------- 種類の候補（言葉ルール。設定で足せる・変えられる） ---------- */
  B.defaultRules = () => ([
    { word: 'ﾌﾘｺﾐﾌﾉｳ|振込不能|ｸﾐﾓﾄﾞｼ|組戻', kind: 'refund' }, // 振り込めずに戻ってきたお金（口座が古い等）。送り直しが要る
    { word: 'ｷﾕｳﾖ|給与|給料|ｼﾖｳﾖ|賞与', kind: 'payroll' },
    { word: 'ｿﾞｳｾｲ|ｹﾞﾝｾﾝ|源泉|ｼﾖﾄｸｾﾞｲ|所得税|ｼﾞﾕｳﾐﾝｾﾞｲ|ｼﾞﾕｳﾐﾝ|住民税|ﾎｳｼﾞﾝｾﾞｲ|法人税|ｼﾖｳﾋｾﾞｲ|消費税|ｾﾞｲﾑｼﾖ|税務署|ｹﾝｾﾞｲ|ｼｾﾞｲ|国税|地方税|ｴﾙﾀｯｸｽ|eLTAX|ﾍﾟｲｼﾞｰ|ﾍﾟｲｼﾞ-|Pay-easy|ﾎｳｼﾞﾝ|ｼﾞｷﾞﾖｳｾﾞｲ|事業税|ｼﾐﾝｾﾞｲ|ｹﾝﾐﾝｾﾞｲ|ﾘｿｸｾﾞｲ|ﾘｼｾﾞｲ', kind: 'tax' },
    { word: 'ﾛｳﾄﾞｳﾎｹﾝ|労働保険|ﾈﾝｷﾝ|年金|ﾄｸﾍﾞﾂｶｲｹｲ|社会保険|ｼﾔｶｲﾎｹﾝ|ｹﾝﾎﾟ|健保|ｷﾖｳｶｲｹﾝﾎﾟ', kind: 'social_insurance' },
    { word: 'ｶ-ﾄﾞ|ｶｰﾄﾞ|ｸﾚｼﾞﾂﾄ|ｸﾚｼﾞｯﾄ|ｾｿﾞﾝ|ﾐﾂｲｽﾐﾄﾓｶ|ｼﾞｴｰｼｰﾋﾞｰ|JCB|ｱﾒﾂｸｽ|ｱﾒｯｸｽ|AMEX|ﾗｸﾃﾝｶ|ｵﾘｺ|UCｶ|ﾋﾞｭｰｶ|ｲｵﾝｸﾚ|ﾃﾞｲｰｴｲﾁｼ|ｴﾎﾟｽ|ﾐｽﾞﾎﾏｲ', kind: 'card' },
    { word: 'ﾘｸﾙｰﾄ|ﾘｸﾙ-ﾄ|ｼﾞﾔﾗﾝ|じゃらん|ﾗｸﾃﾝﾄﾗﾍﾞﾙ|楽天トラベル|ﾌﾞﾂｷﾝｸﾞ|Booking|ｴｸｽﾍﾟﾃﾞｲｱ|ｱｺﾞﾀﾞ|ｲﾂｷﾕｳ|一休|ｽｸｴｱ|ｽｸｳｴｱ|Square|ｽﾄﾗｲﾌﾟ|Stripe|ｴｱﾍﾟｲ|AirPAY|ｴｱ-ﾍﾟｲ|PayPay|ﾍﾟｲﾍﾟｲ', kind: 'sales' },
    { word: 'ﾕｳｼ|融資|ﾍﾝｻｲ|返済|ｶﾞﾝｷﾝ|元金|ｺｳｺ|公庫|ﾛ-ﾝ|ﾛｰﾝ', kind: 'loan' },
    { word: 'ﾘｿｸ|利息|ﾘｼ|利子|ﾖｷﾝﾘｿｸ', kind: 'interest' },
    { word: 'ATM|ｴｰﾃｲｰｴﾑ|ｶｰﾄﾞ出金|CD出金|ｺﾝﾋﾞﾆATM|ｾﾌﾞﾝ銀行|ｾﾌﾞﾝｷﾞﾝｺｳ|ｲｵﾝｷﾞﾝｺｳ|ﾛ-ｿﾝ|ﾛｰｿﾝ|ｲ-ﾈﾂﾄ|ｲｰﾈｯﾄ', kind: 'atm' },
    { word: '手数料|ﾃｽｳﾘﾖｳ|ﾃｽｳﾘｮｳ|振込料|ﾌﾘｺﾐﾘﾖｳ', kind: 'fee' }
  ]);
  const KIND_JA = { invoice_payment: '請求書の支払い', payroll: '給与', tax: '税金', social_insurance: '社会保険', card: 'カード引落', sales: '売上の入金', loan: '借入・返済', interest: '利息', atm: '現金の出し入れ', internal_transfer: '自社の口座間の移動', fee: '手数料', refund: '返金', other: 'その他' };
  B.KIND_JA = KIND_JA;
  const ruleHit = (word, text) => word.split('|').some(w => w && (text.includes(w) || C.nfkc(text).toLowerCase().includes(C.nfkc(w).toLowerCase())));
  B.guessKind = (row, rules, own) => {
    const t = row.desc || '';
    if (!row.out && !row.in) return { kind: 'other', by: '金額なし（繰越・残高だけの行）' };
    // 自社の別口座への移動：同じ日に同じ金額の入と出（own＝自社口座の名義の言葉）
    for (const r of rules) if (ruleHit(r.word, t)) {
      // 「手数料」は小さい出金だけ（大きい額は手数料を含む名前の取引先かもしれない）
      if (r.kind === 'fee' && (row.out > 2000 || !row.out)) continue;
      if (r.kind === 'interest' && row.out > 0) continue;
      if (r.kind === 'refund' && (/手数料|ﾃｽｳﾘﾖｳ|テスウリヨウ/.test(t) || !row.in)) continue; // 組戻の手数料は手数料
      // カード会社からの入金は売上（カード売上の入金）。引落は出金だけ
      if (r.kind === 'card' && !row.out) return { kind: 'sales', by: `カード会社からの入金「${r.word.split('|').find(w => ruleHit(w, t))}」` };
      return { kind: r.kind, by: `言葉「${r.word.split('|').find(w => ruleHit(w, t))}」` };
    }
    if (own && own.some(w => w && B.kana(t).includes(B.kana(w)))) return { kind: 'internal_transfer', by: '自社の名義' };
    return null;
  };
  // 自社口座どうしの移動：同じ日（±2日）に同じ金額の出と入が別の口座にある
  B.pairInternal = (rows, entOf) => {
    const pairs = [], used = new Set();
    const outs = rows.filter(r => r.out > 0), ins = rows.filter(r => r.in > 0);
    outs.forEach(o => {
      const m = ins.find(i => !used.has(i.id) && i.bank !== o.bank && i.in === o.out && Math.abs(C.days(i.date, o.date)) <= 2 && !(entOf && entOf(i) && entOf(o) && entOf(i) !== entOf(o)));
      if (m) { used.add(m.id); used.add(o.id); pairs.push([o.id, m.id]); }
    });
    return pairs;
  };

  root.Bank = B;
  if (typeof module !== 'undefined') module.exports = B;
})(typeof window !== 'undefined' ? window : globalThis);
