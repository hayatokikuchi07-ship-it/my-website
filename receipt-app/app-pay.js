/* 画面：払う（請求書の支払い・給与・税金）と銀行明細
 * 計算は mod/*.js。ここは表示と「人の答え」を記録するだけ。
 * 1件ずつ答える形（Ramp・Brex のカード形式）。承認がそろうまで振込データに入れない（freee・BILL）。
 */
(function () {
  'use strict';
  const A = window.App, C = window.Core, P = window.Pay, B = window.Bank, T = window.TaxCal, W = window.Payroll;
  const { esc, yen } = A;
  let tab = 'bills', ym = null, open = null, tf = 'all';
  const KJ = B.KIND_JA;
  const S = () => A.S;
  const today = () => new Date().toISOString().slice(0, 10);
  const md = d => { if (!d) return '—'; const x = new Date(d + 'T00:00:00Z'); return `${+d.slice(5, 7)}/${+d.slice(8)}(${'日月火水木金土'[x.getUTCDay()]})`; };

  /* ---------- 計算（app.js の recompute から呼ばれる） ---------- */
  A.ext.recompute = (s) => {
    const st = s.pay || (s.pay = blankPay());
    const pay = P.compute({ invoices: st.invoices, bankRows: st.bankRows, paySettings: Object.assign({}, st.settings, { accountEntity: (st.taxSettings || {}).accountEntity || {} }), payDecisions: st.decisions, payOverrides: st.overrides, bankRules: st.bankRules, today: today() });
    const months = [...new Set(st.attendance.map(r => (r.date || '').slice(0, 7)).filter(Boolean))].sort();
    ym = ym && months.includes(ym) ? ym : months[months.length - 1] || today().slice(0, 7);
    const payroll = st.employees.length ? W.compute({ employees: st.employees, attendance: st.attendance, payrollSettings: st.payrollSettings, payrollOverrides: st.payrollOverrides }, ym) : [];
    // 税金の予定：給与と報酬の源泉・住民税・社会保険の額は、計算したものを入れる（確定した月だけ）
    const amounts = { gensenByMonth: {}, residentByMonth: {}, shakaiByMonth: {} };
    Object.entries(st.payrollFixed || {}).forEach(([m, rows]) => { const pm = payMonth(m, st); amounts.gensenByMonth[pm] = { salary: rows.reduce((a, r) => a + r.income, 0) }; amounts.residentByMonth[pm] = rows.reduce((a, r) => a + r.resident, 0); amounts.shakaiByMonth[m] = rows.reduce((a, r) => a + r.social * 2, 0); });
    pay.invoices.filter(i => i.withholding && i.paid_by.length).forEach(i => { const r = st.bankRows.find(b => b.id === i.paid_by[0]); if (!r) return; const m = r.date.slice(0, 7); (amounts.gensenByMonth[m] = amounts.gensenByMonth[m] || {}).fee = ((amounts.gensenByMonth[m] || {}).fee || 0) + i.withholding; });
    const y = +today().slice(0, 4);
    const sched = T.schedule(st.taxSettings, `${y - 1}-04-01`, `${y + 1}-03-31`, amounts);
    const rec = T.reconcile(sched, st.bankRows, pay.bankKinds, today(), st.taxSettings, st.decisions);
    const asks = [];
    pay.whatIs.forEach(w => asks.push({ ...w, mod: 'pay' }));
    rec.ask.forEach(w => asks.push({ ...w, mod: 'tax' }));
    payroll.forEach(r => r.ask.forEach(q => asks.push({ kind: 'payroll', emp: r.emp.id, q: `${r.emp.name}：${q}`, mod: 'payroll' })));
    (payroll.unknownNames || []).forEach(n => asks.push({ kind: 'payrollName', q: `勤怠に「${n}」がいますが、従業員の一覧にいません（給与に入れていません）。一覧に足すか、名前の書き方を確かめてください`, mod: 'payroll' }));
    return { pay, payroll, tax: rec.items, asks, months };
  };
  const payMonth = (m, st) => { const k = (st.payrollSettings || {}).payLag == null ? 1 : st.payrollSettings.payLag; let [y, mo] = m.split('-').map(Number); mo += k; if (mo > 12) { mo -= 12; y++; } return `${y}-${String(mo).padStart(2, '0')}`; };
  function blankPay() { return { invoices: [], bankRows: [], bankImports: [], decisions: [], overrides: {}, approvals: {}, settings: P.defaultSettings(), bankRules: B.defaultRules(), employees: [], attendance: [], payrollSettings: W.defaultSettings(), payrollOverrides: {}, payrollFixed: {}, taxSettings: T.defaultSettings() }; }
  A.ext.blank = blankPay;
  // デモ：取引先・請求書・銀行明細・従業員・勤怠を、ファイルを選んだときと同じ読み方で入れる
  A.ext.demo = S0 => { const D = window.DEMO_PAY; if (!D) return; const st = S0.pay = blankPay();
    st.settings.entities = D.entities; st.settings.vendors = P.readVendors(D.vendors);
    D.invoices.forEach((f, i) => st.invoices.push({ id: 'demo_' + f.file, file: f.file, text: f.text, uploaded_at: '2026-10-01T00:00:' + String(i % 60).padStart(2, '0'), uploaded_by: 'デモ' }));
    D.banks.forEach(b => { const r = B.readBankCsv(b.text, b.name, b.file); st.bankRows.push(...r.rows); st.bankImports.push({ id: 'demo_' + b.file, bank: b.name, file: b.file, count: r.rows.length, skipped: r.skipped.length, ts: A.now() }); });
    st.employees = W.readEmployees(D.employees); D.attendance.forEach(f => st.attendance.push(...W.readAttendance(f.text, st.employees, f.file)));
    A.log('払う', 'デモ', '', `請求書 ${D.invoices.length}件・銀行 ${st.bankRows.length}行・従業員 ${st.employees.length}人`); };
  A.ext.count = () => (A.X ? A.X.asks.length : 0);

  /* ---------- 画面 ---------- */
  // 画面の幅に収まる4つだけをタブに。設定は「その他」と「はじめにやること」から開く
  const TABS = [['bills', '請求書'], ['bank', '銀行明細'], ['payroll', '給与'], ['tax', '税金']];
  A.ext.views.pay = () => {
    const X = A.X;
    if (tab === 'pset') return `<h2>払うの設定</h2><div class="row" style="margin-bottom:12px"><button class="btn sm" data-ptab="bills">← 払うに戻る</button></div>` + vPset();
    const head = `<h2>払う</h2><div class="tabs" role="tablist">${TABS.map(([k, l]) => `<button role="tab" aria-selected="${tab === k}" class="${tab === k ? 'on' : ''}" data-ptab="${k}">${l}</button>`).join('')}</div>`;
    return head + ({ bills: vBills, payroll: vPayroll, tax: vTax, bank: vBank, pset: vPset }[tab])();
  };

  // 確認すること（下のメニュー「確認」の中に出す）。g＝請求書・銀行明細・給与・税金
  const grp = w => w.mod === 'payroll' ? 'payroll' : w.mod === 'tax' ? 'tax' : /^bank|doublePay/.test(w.kind) ? 'bank' : 'bills';
  A.ext.groups = () => [['bills', '請求書'], ['bank', '銀行明細'], ['payroll', '給与'], ['tax', '税金']].map(([k, l]) => [k, l, A.X ? A.X.asks.filter(w => grp(w) === k).length : 0]);
  A.ext.todo = g => { tf = g; return vTodo(); };
  function vTodo() {
    const X = A.X, st = S().pay;
    if (!X.asks.length) return `<div class="done card"><b>✓</b>確認することはありません<p class="muted">請求書を入れるか、銀行明細を取り込むと、ここに出ます。</p><div class="row" style="justify-content:center"><button class="btn" data-ptab="bills">請求書を入れる</button><button class="btn" data-ptab="bank">銀行明細を取り込む</button></div></div>`;
    // お金に直接関わるもの（二重払い・源泉・納付）を先に。同じ種類はまとめて答えられるように並べる（自分の案：Ramp の「要対応」の並べ方を参考）
    const pri = w => w.kind === 'doublePay' ? 0 : w.mod === 'tax' ? 1 : w.kind === 'invoiceRead' && /源泉|宛先|請求額|法人/.test(w.q) ? 2 : w.kind === 'bankGuess' ? 3 : w.mod === 'payroll' ? 4 : w.kind === 'invoiceRead' || w.kind === 'docType' ? 5 : 6;
    let list = X.asks.filter(w => tf === 'all' || grp(w) === tf).sort((a, b) => pri(a) - pri(b));
    // 何の入金か分からない入金が3件以上：1枚にまとめて、チェックした分を一度に「売上の入金」にする（1件ずつ聞かない）
    const ins = list.filter(w => w.kind === 'bankUnknownIn' && !(st.bulkSkip || []).includes(w.row)); let bulk = '';
    if (ins.length >= 3) { const insSet = new Set(ins.map(w => w.row)); list = list.filter(w => !(w.kind === 'bankUnknownIn' && insSet.has(w.row)));
      bulk = `<div class="card"><div class="q">何の入金か分からない入金が ${ins.length}件あります。売上の入金でないものだけチェックを外して、まとめて決めてください。</div>${ins.map(w => `<label class="ev" style="display:flex;gap:12px;align-items:center;min-height:44px"><input type="checkbox" style="width:24px;height:24px;flex:none" data-bulkrow="${esc(w.row)}" checked>${(() => { const r = S().pay.bankRows.find(b => b.id === w.row) || {}; return `<span style="flex:1;min-width:0"><b class="num">${yen(r.in)}</b>　<span class="muted">${md(r.date)}</span><br>${esc(r.desc || '')}</span>`; })()}</label>`).join('')}<div class="row"><button class="btn pri" data-pa="bulkkind" data-kind="sales">チェックした入金を「売上の入金」にする</button></div><p class="muted">外したものは、あとで1件ずつ聞きます。</p></div>`; }
    return `<p class="muted">お金に関わるものから順に並べています。分からないものは飛ばして大丈夫です。</p>` + bulk + list.slice(0, 30).map((w, i) => `<div class="card"><div class="q">${esc(w.q)}</div>${askBody(w, i)}</div>`).join('') + (list.length > 30 ? `<p class="muted">ほか ${list.length - 30}件（答えると次が出ます）</p>` : '');
  }
  const rowHtml = id => { const r = S().pay.bankRows.find(b => b.id === id); return r ? `<div class="ev">${md(r.date)}　${esc(r.desc)}　<b>${r.out ? '出金 ' + yen(r.out) : '入金 ' + yen(r.in)}</b>　<span class="muted">${esc(r.bank)}</span></div>` : ''; };
  const invHtml = id => { const i = A.X.pay.invoices.find(x => x.id === id); return i ? `<div class="ev"><b>${esc(i.vendor || '取引先？')}</b>　${yen(i.pay_amount)}　請求 ${md(i.issue_date)}・期限 ${md(i.due_date)}${i.invoice_no ? '　No.' + esc(i.invoice_no) : ''}</div>` : ''; };
  function askBody(w, i) {
    const k = w.kind;
    if (k === 'bankGuess') return rowHtml(w.row) + w.options.map((o, j) => invHtml(o) + (w.amountDiff ? `<div class="muted">差額 ${yen(w.amountDiff[j])}</div><div class="row"><button class="btn pri sm" data-pa="link" data-row="${esc(w.row)}" data-inv="${esc(o)}">この請求書の支払い（差は手数料・源泉など）</button><button class="btn sm" data-pa="partial" data-row="${esc(w.row)}" data-inv="${esc(o)}">一部だけ払った（残りはまだ）</button></div>` : `<button class="btn pri sm" data-pa="link" data-row="${esc(w.row)}" data-inv="${esc(o)}">この請求書の支払い</button>`)).join('') + kindButtons(w.row);
    if (k === 'doublePay') return rowHtml(w.row) + w.options.map(o => invHtml(o)).join('') + `<div class="row"><button class="btn pri sm" data-pa="double" data-row="${esc(w.row)}" data-inv="${esc(w.options[0])}">二重に払った（返金してもらう）</button><button class="btn sm" data-pa="resend" data-row="${esc(w.row)}" data-inv="${esc(w.options[0])}">前の振込が戻ってきたので送り直した</button></div>` + kindButtons(w.row);
    if (k === 'taxUnknown') return rowHtml(w.row) + `<button class="btn pri sm" data-pa="taxok" data-row="${esc(w.row)}">税金の納付で合っている（予定表にないだけ）</button>` + kindButtons(w.row);
    if (k === 'bankUnknown' || k === 'bankUnknownIn') return rowHtml(w.row) + kindButtons(w.row);
    if (k === 'bankGap') return rowHtml(w.row) + `<p class="muted">この前の行までの銀行明細を、もう一度ダウンロードして取り込んでください。</p><button class="btn sm" data-pa="gapok" data-row="${esc(w.row)}">確かめた（抜けはない）</button>`;
    if (k === 'invoiceRead' || k === 'docType') return invHtml(w.invoice) + `<button class="btn sm pri" data-popen="${esc(w.invoice)}">開いて直す</button>`;
    if (k === 'taxPaid') return (w.options || []).map(o => rowHtml(o) + `<button class="btn pri sm" data-pa="taxpaid" data-item="${esc(w.item)}" data-row="${esc(o)}">これで納めた</button>`).join('');
    if (k === 'payroll') return `<button class="btn sm" data-pemp="${esc(w.emp)}">この人の明細を開く</button>`;
    return '';
  }
  const kindButtons = row => `<div class="row" style="margin-top:8px">${['payroll', 'tax', 'social_insurance', 'card', 'sales', 'loan', 'internal_transfer', 'fee', 'refund', 'other'].map(k => `<button class="btn sm" data-pa="kind" data-row="${esc(row)}" data-kind="${k}">${KJ[k]}</button>`).join('')}</div>`;

  // 請求書
  function vBills() {
    const X = A.X, st = S().pay, inv = X.pay.invoices;
    const sched = X.pay.schedule;
    const appr = st.approvals || {};
    const ready = sched.filter(i => appr[i.id]);
    const by = s => inv.filter(i => i.status === s).length;
    return `<div class="card"><b>請求書を入れる</b><p class="muted">PDF・写真・メールの文章のどれでも。同じものを2回入れても、二重には払いません。</p>
      <div class="row"><label class="btn pri" style="flex:1">ファイルを選ぶ<input type="file" id="invfile" accept="image/*,application/pdf,.txt" multiple hidden></label></div>
      <details style="margin-top:8px"><summary>文章を貼り付ける</summary><textarea id="invtext" placeholder="請求書の文字を貼り付け"></textarea><button class="btn" data-pa="addinv">入れる</button></details></div>
    <div class="tiles">
      <div class="tile ${sched.some(i => i.flags.includes('期限切れ')) ? 'warn' : ''}"><div class="n">${sched.length}</div><div class="l">支払い待ち ${yen(sched.reduce((a, i) => a + (i.pay_amount || 0), 0))}</div></div>
      <div class="tile ok"><div class="n">${by('支払い済み')}</div><div class="l">支払い済み（銀行明細で確認）</div></div>
      <div class="tile"><div class="n">${by('重複') + by('差し替え済み')}</div><div class="l">重複・差し替え（払わない）</div></div>
      <div class="tile"><div class="n">${by('見積書（払わない）') + by('納品書（払わない）')}</div><div class="l">見積書・納品書（払わない）</div></div></div>
    <h3>支払予定（期限の近い順）</h3>
    <div class="card list">${sched.length ? sched.map(i => `<div class="it" data-popen="${esc(i.id)}"><div class="d">${md(i.due_date)}</div><div class="m"><div class="p">${esc(i.vendor || '取引先？')}</div><div class="s">${i.withholding ? '源泉 ' + yen(i.withholding) + ' 差引・' : ''}${esc(i.entity || '')}${i.flags.map(f => `<span class="flag">${esc(f)}</span>`).join('')}</div></div><div class="a">${yen(i.pay_amount)}</div>
      <label class="appr" onclick="event.stopPropagation()"><input type="checkbox" data-appr="${esc(i.id)}" ${appr[i.id] ? 'checked' : ''}> 承認</label></div>`).join('') : '<p class="muted">支払い待ちはありません。</p>'}</div>
    <div class="card"><b>振込データ（全銀形式）</b><p class="muted">承認したもの ${ready.length}件 ${yen(ready.reduce((a, i) => a + (i.pay_amount || 0), 0))}。ネットバンクの「総合振込」で取り込みます。振込はネットバンクで社長が行います。</p>
      <label class="f"><span>振込日</span><input type="date" id="zdate" value="${today()}"></label><button class="btn pri" data-pa="zengin" ${ready.length ? '' : 'disabled'}>振込データを作る</button></div>
    <h3>すべての請求書</h3><div class="card list">${inv.slice().sort((a, b) => String(b.issue_date).localeCompare(String(a.issue_date))).map(i => `<div class="it" data-popen="${esc(i.id)}"><div class="d">${md(i.issue_date)}</div><div class="m"><div class="p">${esc(i.vendor || '取引先？')}</div><div class="s"><span class="st ${i.status === '支払い済み' ? 'sc' : i.status === '支払い待ち' ? 'sq' : 'sw'}">${esc(i.status)}</span> ${esc(i.file)}</div></div><div class="a">${yen(i.total)}</div></div>`).join('') || '<p class="muted">まだありません。</p>'}</div>`;
  }

  // 給与
  function vPayroll() {
    const X = A.X, st = S().pay;
    const fixed = (st.payrollFixed || {})[ym];
    const tot = X.payroll.filter(r => r.include).reduce((a, r) => ({ g: a.g + r.g.gross, n: a.n + r.d.net }), { g: 0, n: 0 });
    return `<div class="card"><b>取り込む</b><p class="muted">① 従業員の一覧（CSV）　② 勤怠（勤怠アプリのCSV・手入力の表・ガイドの記録）。形は自動で見分けます。</p>
      <div class="row"><label class="btn">① 従業員の一覧<input type="file" id="empfile" accept=".csv,text/csv" hidden></label><label class="btn">② 勤怠<input type="file" id="attfile" accept=".csv,text/csv" multiple hidden></label></div></div>
    ${X.months.length ? `<label class="f"><span>対象の月（締め）</span><select id="pym">${X.months.map(m => `<option ${m === ym ? 'selected' : ''} value="${m}">${m.replace('-', '年')}月</option>`).join('')}</select></label>` : ''}
    ${X.payroll.length ? `<div class="tiles"><div class="tile"><div class="n">${X.payroll.filter(r => r.include).length}人</div><div class="l">総支給 ${yen(tot.g)}</div></div><div class="tile ${X.payroll.some(r => r.ask.length) ? 'warn' : 'ok'}"><div class="n">${X.payroll.reduce((a, r) => a + r.ask.length, 0)}</div><div class="l">確認すること</div></div></div>
    <div class="card"><table><tr><th>名前</th><th class="n">総支給</th><th class="n">控除</th><th class="n">差引</th><th></th></tr>${X.payroll.map(r => `<tr data-pemp="${esc(r.emp.id)}" style="cursor:pointer"><td>${esc(r.emp.name)}${r.include ? '' : `<div class="muted">${esc(r.g.excluded)}</div>`}${r.ask.length ? ` <span class="flag">確認 ${r.ask.length}</span>` : ''}</td><td class="n">${r.include ? yen(r.g.gross) : '—'}</td><td class="n">${r.include ? yen(r.d.total) : '—'}</td><td class="n"><b>${r.include ? yen(r.d.net) : '—'}</b></td><td>›</td></tr>`).join('')}</table></div>
    <div class="card"><b>${fixed ? '✓ この月は確定済み' : 'この月を確定する'}</b><p class="muted">確定すると、その時の料率で固定します（あとで料率を変えても動きません）。確定した額が、税金の予定（源泉・住民税・社会保険）に入ります。</p>
      ${fixed ? `<button class="btn" data-pa="unfix">確定を取り消す</button>` : `<button class="btn pri" data-pa="fix" ${X.payroll.some(r => r.ask.length) ? '' : ''}>確定する</button>`}
      <button class="btn" data-pa="slips">明細をまとめて見る</button></div>
    <p class="muted">料率・税額表は設定にあります（いつから使うか付き）。いまの値は東京の例です。先方の都道府県の値に変えてください。</p>` : '<p class="muted">従業員の一覧と勤怠を取り込むと、ここに出ます。</p>'}`;
  }

  // 税金
  function vTax() {
    const X = A.X, st = S().pay.taxSettings;
    const up = X.tax.filter(i => i.due >= today()).slice(0, 12), past = X.tax.filter(i => i.due < today()).reverse().slice(0, 12);
    const row = i => `<div class="it"><div class="d">${md(i.due)}${i.moved ? '<div class="muted" style="font-size:13px">休日でずれた</div>' : ''}</div><div class="m"><div class="p" style="white-space:normal">${esc(i.name)}</div><div class="s" style="white-space:normal">${esc(i.basis)}${i.paid ? '・' + esc(i.paid.how) : ''}</div></div><div class="a">${i.paidAmount ? yen(i.paidAmount) : i.amount ? yen(i.amount) : '<span class="muted">額は通知で</span>'}<div><span class="st ${i.status === '納付済み' ? 'sc' : /期限切れ|確認/.test(i.status) ? 'sq' : 'sw'}">${esc(i.status)}</span></div></div></div>`;
    return `<div class="card"><b>これからの納付</b><div class="list">${up.map(row).join('') || '<p class="muted">ありません</p>'}</div></div>
    <div class="card"><b>過去の納付</b><p class="muted">銀行明細の「税金・社会保険」の出金と、金額・期限で結んでいます。</p><div class="list">${past.map(row).join('') || '<p class="muted">ありません</p>'}</div></div>
    <div class="card"><b>決まり（設定）</b>
      <label class="f"><input type="checkbox" data-tax="gensenSpecial" ${st.gensenSpecial ? 'checked' : ''}> 源泉所得税の納期の特例（年2回：7/10・1/20）の承認を受けている</label>
      <label class="f"><input type="checkbox" data-tax="residentSpecial" ${st.residentSpecial ? 'checked' : ''}> 住民税の納期の特例を受けている</label>
      <label class="f"><input type="checkbox" data-tax="laborSplit" ${st.laborSplit ? 'checked' : ''}> 労働保険を3回に分けて払う</label>
      ${st.entities.map((e, k) => `<div class="row"><b style="min-width:7em">${esc(e.name)}</b><label>決算月 <select data-taxent="${k}" data-f="fyEndMonth">${[...Array(12)].map((_, m) => `<option ${e.fyEndMonth === m + 1 ? 'selected' : ''}>${m + 1}</option>`).join('')}</select></label>
        <label>前年度の法人税 <input type="number" data-taxent="${k}" data-f="prevCorpTax" value="${e.prevCorpTax == null ? '' : e.prevCorpTax}" style="width:9em"></label>
        <label>前年度の消費税（国税分） <input type="number" data-taxent="${k}" data-f="prevConsTax" value="${e.prevConsTax == null ? '' : e.prevConsTax}" style="width:9em"></label></div>`).join('')}
      <p class="muted">前年度の額を入れると、中間申告の予定が出ます（法人税20万円超・消費税48万円超）。</p></div>`;
  }

  // 銀行明細
  function vBank() {
    const X = A.X, st = S().pay;
    const rows = st.bankRows.slice().sort((a, b) => b.date.localeCompare(a.date));
    const cnt = {}; rows.forEach(r => { const k = (X.pay.bankKinds.get(r.id) || {}).kind || (X.pay.matches.has(r.id) ? 'invoice_payment' : 'unknown'); cnt[k] = (cnt[k] || 0) + 1; });
    return `<div class="card"><b>銀行明細を取り込む（CSV）</b><p class="muted">ネットバンクの「入出金明細」のCSVです。銀行ごとに形が違っても、自動で見分けます。同じ期間を2回入れても二重にはなりません。</p>
      <label class="f"><span>どの口座？（例：〇〇銀行 本店 普通）</span><input type="text" id="bankname" value="${esc((st.bankImports.slice(-1)[0] || {}).bank || '')}"></label>
      <label class="btn pri">ファイルを選ぶ<input type="file" id="bankfile" accept=".csv,text/csv" multiple hidden></label></div>
    ${X.pay.balance.length ? `<div class="card" style="border-left:4px solid var(--warn)"><b>残高が続いていない所が ${X.pay.balance.length}か所 あります</b><p class="muted">間の明細が抜けているかもしれません。</p></div>` : rows.length ? '<p class="muted">✓ 残高は途切れずに続いています（抜けなし）</p>' : ''}
    <div class="chips">${Object.entries(cnt).map(([k, v]) => `<span class="chip">${esc(KJ[k] || '未分類')} ${v}</span>`).join('')}</div>
    <div class="card list">${rows.slice(0, 200).map(r => { const k = X.pay.bankKinds.get(r.id), m = X.pay.matches.get(r.id); return `<div class="it"><div class="d">${md(r.date)}</div><div class="m"><div class="p">${esc(r.desc)}</div><div class="s">${esc(r.bank)}・${m ? '請求書 ' + m.invoices.length + '枚（' + esc(m.how) + '）' : k ? esc(KJ[k.kind]) + '（' + esc(k.by) + '）' : '<span class="flag">未分類</span>'}</div></div><div class="a" style="color:${r.in ? 'var(--ok)' : 'inherit'}">${r.in ? '+' + yen(r.in) : '-' + yen(r.out)}</div></div>`; }).join('') || '<p class="muted">まだありません。</p>'}</div>`;
  }

  // 設定（払う）
  function vPset() {
    const st = S().pay, ps = st.settings, f = ps.from || {};
    const vend = ps.vendors || []; const accts = [...new Set(st.bankRows.map(r => r.bank))];
    const fld = (k, l, ph) => `<label class="f"><span>${l}</span><input type="text" data-from="${k}" value="${esc(f[k] || '')}" placeholder="${ph}" inputmode="${/code|bank|branch|number/.test(k) ? 'numeric' : 'text'}"></label>`;
    return `<div class="card"><b>取引先の一覧（CSV）</b><p class="muted">会計ソフトや銀行の「振込先一覧」をそのまま入れてください。名前・口座名義（カナ）・登録番号・口座・源泉の有無を読みます。登録番号（T番号）が同じなら、名前の書き方が違っても同じ取引先と分かります。</p>
      <label class="btn">ファイルを選ぶ<input type="file" id="vendfile" accept=".csv,text/csv" hidden></label>
      <p class="muted">いま ${vend.length}件${vend.length ? `（口座が分かる ${vend.filter(v => v.number).length}件・銀行コードがある ${vend.filter(v => v.bank).length}件）` : ''}</p>
      ${vend.length && vend.some(v => !v.bank) ? '<p class="muted" style="color:var(--warn-ink)">銀行コード・支店コードが無い取引先は、振込データを作るときに足りません（銀行名だけでは作れません）。</p>' : ''}</div>
    <div class="card"><b>自社の名前（請求書の宛先で、どの法人あてかを見分けます）</b><p class="muted">1行に1法人。「法人の呼び名：請求書での書かれ方（、で区切る）」。</p>
      <textarea id="entwords" style="min-height:90px">${esc(ps.entities.map(e => `${e.name}：${e.words.join('、')}`).join('\n'))}</textarea></div>
    ${accts.length ? `<div class="card"><b>口座の持ち主（法人）</b><p class="muted">税金の出金がどちらの法人の分かを、口座で見分けます。</p>${accts.map(a => `<label class="f"><span>${esc(a)}</span><select data-acct="${esc(a)}"><option value="">（分からない）</option>${ps.entities.map(e => `<option ${(st.taxSettings.accountEntity || {})[a] === e.name ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</select></label>`).join('')}</div>` : ''}
    <div class="card"><b>振込元の口座（振込データに入ります）</b>
      ${fld('code', '依頼人コード（10桁・銀行から通知）', '0000000000')}${fld('name', '依頼人名（半角カナ）', 'ｺﾞｳﾄﾞｳｶﾞｲｼﾔ…')}${fld('bank', '銀行コード（4桁）', '0000')}${fld('branch', '支店コード（3桁）', '000')}${fld('type', '種目（1=普通・2=当座）', '1')}${fld('number', '口座番号（7桁）', '0000000')}</div>
    <div class="card"><b>給与（会社の決まり）</b>${(() => { const W0 = st.payrollSettings; const DW = '日月火水木金土'; const hm = m => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; const sa = W0.shiftAllowance || {};
      return `<label class="f"><span>最低賃金（時給・円）　事業所の都道府県の額</span><input type="number" id="minwage" value="${esc(W0.minWage || '')}" inputmode="numeric"></label>
      <div class="f"><span>月給の人の所定労働日</span><div class="chips">${[...DW].map((d, i) => `<label class="chip"><input type="checkbox" data-pdow="${i}" ${W0.schedDow.includes(i) ? 'checked' : ''}> ${d}</label>`).join('')}</div></div>
      <label class="f"><span>始業・終業（遅刻・早退の判定）</span><span class="row"><input id="pstart" value="${hm(W0.schedStart)}" inputmode="numeric" style="width:6em"> 〜 <input id="pend" value="${hm(W0.schedEnd)}" inputmode="numeric" style="width:6em"></span></label>
      <label class="f"><span>月平均の所定労働時間（時間単価の分母）</span><input type="number" id="pavg" value="${esc(W0.avgMonthlyHours)}" inputmode="decimal"></label>
      <label class="f"><span>時間単価に入れる手当（名前の一部を「|」で区切る）</span><input id="punit" value="${esc(W0.unitAllowances)}"></label>
      <label class="f"><span>会社の休日（所定日に数えない日。例 2026-12-31。複数は「,」）</span><input id="phol" value="${esc((W0.companyHolidays || []).join(','))}"></label>
      <label class="f"><span>勤務1回ごとの手当（例：所属「夜間フロント」に 2000円・深夜を含む勤務だけ）</span><span class="row"><input id="psarole" placeholder="所属の言葉" value="${esc(sa.role || '')}" style="width:9em"> <input id="psaamt" type="number" placeholder="円" value="${esc(sa.perShift || '')}" inputmode="numeric" style="width:6em"></span></label>
      <label class="f"><span>住民税が空欄なら確認する入社日（この日以降の入社）</span><input id="presnew" type="date" value="${esc(W0.residentNewHireSince || '')}"></label>`; })()}
      <p class="muted">割増率・週40時間・所定日・通勤手当の非課税の表・保険料率・税額表も設定で持っています（法律や料率が変わったら、ここだけ直します）。</p></div>
    <button class="btn pri" data-pa="vendsave">保存</button>`;
  }

  /* ---------- 詳細シート ---------- */
  function sheet(html) { const m = document.createElement('div'); m.className = 'modal'; m.innerHTML = `<div class="sheet">${html}</div>`; document.body.appendChild(m); m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-close]')) m.remove(); }); return m; }
  function openInvoice(id) {
    const st = S().pay, i = A.X.pay.invoices.find(x => x.id === id), d = st.invoices.find(x => x.id === id); if (!i) return;
    const f = (k, l, v, type = 'text') => `<label class="f"><span>${l}</span><input type="${type}" data-iov="${k}" value="${esc(v == null ? '' : v)}"></label>`;
    const m = sheet(`<div class="top"><h2>請求書</h2><button class="btn sm" data-close>閉じる</button></div>
      <p><span class="st sq">${esc(i.status)}</span> ${i.flags.map(x => `<span class="flag">${esc(x)}</span>`).join('')}</p>${i.problems.length ? `<p class="muted" style="color:var(--warn-ink)">${esc(i.problems.join('／'))}</p>` : ''}
      ${f('vendor', '取引先', i.vendor)}${f('total', '請求額（税込・源泉を引く前）', i.total, 'number')}${f('withholding', '源泉徴収（引く額）', i.withholding, 'number')}${f('issue_date', '請求日', i.issue_date, 'date')}${f('due_date', '支払期限', i.due_date, 'date')}
      <label class="f"><span>種類</span><select data-iov="doc_type">${[['invoice', '請求書'], ['credit_note', '返品・値引'], ['quote', '見積書（払わない）'], ['delivery', '納品書（払わない）'], ['unknown', '分からない']].map(([k, l]) => `<option value="${k}" ${i.doc_type === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="f"><span>宛先の法人</span><select data-iov="entity"><option value="">（分からない）</option>${st.settings.entities.map(e => `<option ${i.entity === e.name ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</select></label>
      <div class="row"><button class="btn pri" data-pa="saveinv" data-id="${esc(id)}">保存</button>${i.status === '重複' ? `<button class="btn" data-pa="notdup" data-id="${esc(id)}">重複ではない</button>` : ''}<button class="btn danger" data-pa="trashinv" data-id="${esc(id)}">ゴミ箱へ</button></div>
      <h3>読み取った文字</h3><div class="ev">${esc(d.text || '')}</div>`);
    m.addEventListener('click', e => { const b = e.target.closest('[data-pa]'); if (b) { act(b).then(() => m.remove()); } });
  }
  function openEmp(id) {
    const r = A.X.payroll.find(x => x.emp.id === id); if (!r) return;
    sheet(`<div class="top"><h2>${esc(r.emp.name)}</h2><button class="btn sm" data-close>閉じる</button></div>${r.ask.length ? `<div class="card" style="border-left:4px solid var(--warn)">${r.ask.map(a => `<div>${esc(a)}</div>`).join('')}</div>` : ''}<div class="ev" style="max-height:none">${esc(W.payslip(r, ym))}</div>${r.g.notes.length ? `<p class="muted">${esc(r.g.notes.join('／'))}</p>` : ''}`);
  }

  /* ---------- 操作 ---------- */
  async function act(b) {
    const st = S().pay, ds = b.dataset, a = ds.pa, who = A.S.settings.user;
    const dec = x => st.decisions.push({ ...x, ts: A.now(), user: who });
    if (a === 'link') { dec({ type: 'banklink', row: ds.row, invoices: [ds.inv] }); A.log(ds.row, '銀行明細', '', '請求書 ' + ds.inv); return A.commit('結びました'); }
    if (a === 'partial') { dec({ type: 'banklink', row: ds.row, invoices: [ds.inv] }); dec({ type: 'partial', invoice: ds.inv }); A.log(ds.row, '銀行明細', '', '一部払い ' + ds.inv); return A.commit('一部払いとして結びました（残りは支払い待ちのまま）'); }
    if (a === 'double') { dec({ type: 'bankkind', row: ds.row, kind: 'other', note: '二重払い ' + ds.inv }); st.doublePaid = (st.doublePaid || []).concat({ row: ds.row, invoice: ds.inv, at: A.now(), by: who }); A.log(ds.row, '二重払い', '', ds.inv); return A.commit('二重払いとして記録しました。返金の入金が来たら「返金」にしてください'); }
    if (a === 'resend') { dec({ type: 'banklink', row: ds.row, invoices: [ds.inv] }); A.log(ds.row, '送り直し', '', ds.inv); return A.commit('送り直しとして結びました'); }
    if (a === 'vendsave') { const el = document.querySelector('#entwords'); if (el) st.settings.entities = el.value.split('\n').map(l => l.split(/[:：]/)).filter(x => x[0] && x[0].trim()).map(([n, w]) => ({ name: n.trim(), words: (w || n).split(/[,、]/).map(x => x.trim()).filter(Boolean) })); const f = {}; document.querySelectorAll('[data-from]').forEach(x => { f[x.dataset.from] = x.value.trim(); }); st.settings.from = f; const ae = {}; document.querySelectorAll('[data-acct]').forEach(x => { if (x.value) ae[x.dataset.acct] = x.value; }); st.taxSettings.accountEntity = ae; const mw = document.querySelector('#minwage'); if (mw && mw.value) st.payrollSettings.minWage = +mw.value;
      { const W0 = st.payrollSettings, q = s => document.querySelector(s), tm = v => { const m = String(v || '').match(/(\d{1,2})\D?(\d{2})?/); return m ? +m[1] * 60 + +(m[2] || 0) : null; };
        const dows = [...document.querySelectorAll('[data-pdow]')]; if (dows.length) W0.schedDow = dows.filter(x => x.checked).map(x => +x.dataset.pdow);
        if (q('#pstart') && tm(q('#pstart').value) != null) W0.schedStart = tm(q('#pstart').value); if (q('#pend') && tm(q('#pend').value) != null) W0.schedEnd = tm(q('#pend').value);
        if (q('#pavg') && +q('#pavg').value) W0.avgMonthlyHours = +q('#pavg').value; if (q('#punit')) W0.unitAllowances = q('#punit').value.trim() || W0.unitAllowances;
        if (q('#phol')) W0.companyHolidays = q('#phol').value.split(/[,、\s]+/).map(x => x.trim()).filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x));
        if (q('#psarole')) W0.shiftAllowance = q('#psarole').value.trim() && +q('#psaamt').value ? { role: q('#psarole').value.trim(), perShift: +q('#psaamt').value, nightOnly: true } : null;
        if (q('#presnew')) W0.residentNewHireSince = q('#presnew').value || null; } A.log('払う', '設定を保存', '', ''); return A.commit('保存しました'); }
    if (a === 'bulkkind') { const rows = [...document.querySelectorAll('[data-bulkrow]')]; const on = rows.filter(x => x.checked).map(x => x.dataset.bulkrow); const off = rows.filter(x => !x.checked).map(x => x.dataset.bulkrow);
      on.forEach(row => { dec({ type: 'bankkind', row, kind: ds.kind }); A.log(row, '銀行明細の種類（まとめて）', '', KJ[ds.kind]); }); st.bulkSkip = (st.bulkSkip || []).concat(off); return A.commit(`${on.length}件を${KJ[ds.kind]}にしました${off.length ? `（${off.length}件はあとで聞きます）` : ''}`); }
    if (a === 'kind') { dec({ type: 'bankkind', row: ds.row, kind: ds.kind }); A.log(ds.row, '銀行明細の種類', '', KJ[ds.kind]); return A.commit(KJ[ds.kind] + 'にしました'); }
    if (a === 'taxok') { dec({ type: 'taxok', row: ds.row }); A.log(ds.row, '税金の出金', '', '予定外の納付'); return A.commit(); }
    if (a === 'gapok') { dec({ type: 'gapok', row: ds.row }); return A.commit(); }
    if (a === 'taxpaid') { dec({ type: 'taxpaid', item: ds.item, row: ds.row }); return A.commit('納付済みにしました'); }
    if (a === 'addinv') { const v = (document.querySelector('#invtext') || {}).value; if (!v || !v.trim()) return; st.invoices.push({ id: A.uid('inv_') + '.txt', file: '貼り付け', text: v.trim(), uploaded_at: A.now(), uploaded_by: who }); A.log('請求書', '追加', '', '貼り付け'); return A.commit('入れました'); }
    if (a === 'saveinv') { const ov = {}; document.querySelectorAll('[data-iov]').forEach(el => { const k = el.dataset.iov; let v = el.value; if (v === '') return; if (el.type === 'number') v = +v; ov[k] = v; }); A.log(ds.id, '請求書を直す', '', JSON.stringify(ov)); st.overrides[ds.id] = { ...(st.overrides[ds.id] || {}), ...ov }; return A.commit('保存しました'); }
    if (a === 'notdup') { dec({ type: 'notdup', id: ds.id }); return A.commit(); }
    if (a === 'trashinv') { const k = st.invoices.findIndex(x => x.id === ds.id); if (k < 0) return; const [x] = st.invoices.splice(k, 1); A.trashItem('invoice', x); return A.commit('ゴミ箱に入れました（戻せます）'); }
    if (a === 'zengin') return zengin();
    if (a === 'fix') { st.payrollFixed[ym] = A.X.payroll.filter(r => r.include).map(r => ({ emp: r.emp.id, gross: r.g.gross, income: r.d.income, resident: r.d.resident, social: r.d.health + r.d.care + r.d.child + r.d.pension, net: r.d.net, at: A.now(), by: who })); A.log('給与', '確定', '', ym); return A.commit('確定しました'); }
    if (a === 'unfix') { if (!(await A.ask('確定を取り消して、今の料率で計算し直します'))) return; delete st.payrollFixed[ym]; A.log('給与', '確定を取り消し', ym, ''); return A.commit(); }
    if (a === 'slips') { sheet(`<div class="top"><h2>給与明細 ${ym}</h2><button class="btn sm" data-close>閉じる</button></div>` + A.X.payroll.filter(r => r.include).map(r => `<div class="ev" style="max-height:none">${esc(W.payslip(r, ym))}</div>`).join('')); return; }
  }
  function zengin() {
    const st = S().pay, ready = A.X.pay.schedule.filter(i => st.approvals[i.id]);
    const vend = n => st.settings.vendors.find(v => v.name === n) || {};
    const items = ready.map(i => { const v = vend(i.vendor); return { bank: v.bank, branch: v.branch, type: v.type || '1', number: v.number, name: v.kana || i.vendor, amount: i.pay_amount, vendor: i.vendor }; });
    const from = st.settings.from || {};
    let z; try { z = P.zengin(from, document.querySelector('#zdate').value || today(), items); } catch (e) { return A.toast(e.message); }
    const missing = z.bad.map(k => items[k].vendor);
    sheet(`<div class="top"><h2>振込データ</h2><button class="btn sm" data-close>閉じる</button></div><p>${z.count}件 ${yen(z.sum)}</p>
      ${missing.length ? `<p style="color:var(--bad)">口座が登録されていない取引先があります：${esc([...new Set(missing)].join('、'))}。設定の「取引先」に入れてください。このままでは銀行で取り込めません。</p>` : ''}
      ${!from.bank ? '<p style="color:var(--bad)">振込元の口座が未設定です（設定）。</p>' : ''}
      <textarea readonly style="min-height:160px">${esc(z.text)}</textarea><button class="btn pri" data-zdl>ダウンロード</button>`).addEventListener('click', e => { if (e.target.closest('[data-zdl]')) { const bytes = new TextEncoder().encode(z.text); A.download(new Blob([bytes], { type: 'text/plain' }), `振込_${today()}.txt`); A.log('振込データ', '作成', '', `${z.count}件 ${z.sum}`); } });
  }

  /* ---------- 取り込み ---------- */
  async function readFile(f) {
    if (/\.(csv|txt)$/i.test(f.name) || /text/.test(f.type)) return C.decode(await f.arrayBuffer());
    // 写真・PDF：Google 版はドライブの文字読み取り。ブラウザ版は読めないので、文字の貼り付けを案内
    if (A.Store.ocr) { const data = await A.fileToDataUrl(f); const pid = A.uid('ph'); await A.Store.putPhoto(pid, data); return { pid, text: (await A.Store.ocr(pid)) || '' }; }
    A.toast('この環境では写真・PDFの文字を読めません。文字を貼り付けてください（Googleドライブ版では自動で読みます）'); return null;
  }
  A.ext.change = async e => {
    const id = e.target.id, st = A.S.pay;
    if (id === 'invfile') { for (const f of e.target.files) { const r = await readFile(f); if (r == null) continue; const text = typeof r === 'string' ? r : r.text; st.invoices.push({ id: A.uid('inv_') + '_' + f.name, file: f.name, text, photo: r.pid, uploaded_at: A.now(), uploaded_by: A.S.settings.user }); } A.log('請求書', '追加', '', e.target.files.length + '件'); await A.commit('入れました'); return true; }
    if (id === 'bankfile') {
      const name = (document.querySelector('#bankname').value || '').trim() || '銀行';
      for (const f of e.target.files) { try { const r = B.readBankCsv(C.decode(await f.arrayBuffer()), name, f.name); const have = new Set(st.bankRows.map(x => x.id)); const add = r.rows.filter(x => !have.has(x.id)); st.bankRows.push(...add); st.bankImports.push({ id: A.uid('bimp'), bank: name, file: f.name, count: add.length, skipped: r.skipped.length, ts: A.now() }); A.log('取り込み', '銀行明細', '', `${name}：${f.name}（新しい行 ${add.length} / ${r.rows.length}）`); if (r.skipped.length) A.toast(`${r.skipped.length}行は日付か金額が読めず、飛ばしました`); } catch (x) { A.toast(f.name + '：' + x.message); } }
      await A.commit('取り込みました'); return true;
    }
    if (id === 'vendfile') { const f = e.target.files[0]; try { const v = P.readVendors(C.decode(await f.arrayBuffer())); st.settings.vendors = v; A.log('払う', '取引先の一覧', '', v.length + '件'); } catch (x) { A.toast(x.message); } await A.commit(`取引先 ${st.settings.vendors.length}件を取り込みました`); return true; }
    if (id === 'empfile') { const f = e.target.files[0]; try { st.employees = W.readEmployees(C.decode(await f.arrayBuffer())); A.log('給与', '従業員の一覧', '', st.employees.length + '人'); } catch (x) { A.toast(x.message); } await A.commit(`${st.employees.length}人を取り込みました`); return true; }
    if (id === 'attfile') { let n = 0; for (const f of e.target.files) { try { const rows = W.readAttendance(C.decode(await f.arrayBuffer()), st.employees, f.name); const have = new Set(st.attendance.map(r => r.key)); rows.filter(r => !have.has(r.key)).forEach(r => { st.attendance.push(r); n++; }); } catch (x) { A.toast(f.name + '：' + x.message); } } A.log('給与', '勤怠', '', n + '行'); await A.commit(`勤怠 ${n}行を取り込みました`); return true; }
    if (id === 'pym') { ym = e.target.value; A.recompute(); A.render(); return true; }
    if (e.target.dataset.appr) { const k = e.target.dataset.appr; if (e.target.checked) st.approvals[k] = { by: A.S.settings.user, at: A.now() }; else delete st.approvals[k]; A.log(k, '承認', '', e.target.checked ? '承認' : '取り消し'); await A.commit(); return true; }
    if (e.target.dataset.tax) { st.taxSettings[e.target.dataset.tax] = e.target.checked; await A.commit(); return true; }
    if (e.target.dataset.taxent != null) { const en = st.taxSettings.entities[+e.target.dataset.taxent]; const v = e.target.value; en[e.target.dataset.f] = v === '' ? null : +v; await A.commit(); return true; }
    return false;
  };
  A.ext.click = async (t, ds) => {
    if (ds.ptab === 'todo') { A.go('whatis'); return true; } // 確認することは「確認」にまとめた
    if (ds.ptab) { tab = ds.ptab; A.go('pay'); return true; }
    if (ds.tf) { tf = ds.tf; A.render(); return true; }
    if (ds.popen) { openInvoice(ds.popen); return true; }
    if (ds.pemp) { openEmp(ds.pemp); return true; }
    if (ds.pa) { await act(t); return true; }
    return false;
  };
  A.ext.tab = ['pay', '¥', '払う'];
})();
