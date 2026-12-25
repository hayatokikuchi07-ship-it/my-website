/* 画面：照合の内訳（どこが合っていて、どこが合っていないか）
 * 依頼者の要望：ミスが出たとき、全部を一から見直さずに済むよう、集計を出どころ・段階ごとに分けて照合できること。
 * 段階：① 金額を決める（カード明細・その場の支払い） → ② 証拠と照合 → ③ 項目（提案 → 本人が確認）
 * 数はすべて Core.compute の結果から数えるだけ（ここで判断はしない）。
 */
(function () {
  'use strict';
  const A = window.App, C = window.Core;
  const { esc, yen } = A;
  const S = () => A.S;
  const sum = a => a.reduce((x, t) => x + (t.amount || 0), 0);
  const row = (label, list, opts) => {
    opts = opts || {};
    const items = list.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
    return `<tr class="${opts.warn && list.length ? 'warnrow' : ''}"><td>${label}</td><td class="r">${list.length}</td><td class="r">${yen(sum(list))}</td><td>${list.length ? `<details><summary>見る</summary>${items.slice(0, 200).map(t => `<div class="muted" data-tx="${esc(t.id)}" style="cursor:pointer">${esc((t.date || '').slice(5))} ${esc(t.payee || '')} ${yen(t.amount)} ${esc(t.content ? '・' + t.content.slice(0, 30) : '')}</div>`).join('')}</details>` : ''}</td></tr>`;
  };
  const tbl = (head, rows) => `<table class="recon"><tr><th>${head}</th><th class="r">件数</th><th class="r">金額</th><th></th></tr>${rows.join('')}</table>`;
  const ok = (a, b) => a === b ? '<b style="color:var(--ok-ink)" title="合っています">✓</b>' : `<b style="color:var(--warn-ink)">✗ 差 ${yen(a - b)}</b>`;

  A.ext.views.recon = () => {
    const s = S(), R = A.R; if (!R) return '';
    const month = A.month ? A.month() : '';
    const inM = t => !month || month === 'all' || String(t.date || '').startsWith(month);
    const tx = R.tx.filter(inM);
    const cardTx = tx.filter(t => t.src && t.src.card);
    const cards = [...new Set(cardTx.map(t => t.src.card))];
    const site = t => C.siteOf(t.payeeRaw || t.payee);
    const onlineLink = t => /注文|返品|分割/.test(t.link || '') || (t.evidence || []).some(e => (s.platform || []).some(p => p.id === e));

    // ① 金額：カード会社ごと（明細の合計と、カード会社の請求額）・その場の支払い
    const imp = C.importTotals(s);
    const step1 = `<div class="card"><h3>① 金額を決める</h3><p class="muted">金額はうそをつかないので、最初に決めます。カード会社の請求額を入れると、明細の取り込み漏れがないか確かめられます。</p>
      ${tbl('カード', cards.map(c => row(esc(c), cardTx.filter(t => t.src.card === c))))}
      ${imp.length ? `<table class="recon"><tr><th>取り込んだ明細</th><th class="r">明細の合計</th><th class="r">カード会社の請求額</th><th></th></tr>${imp.map(i => `<tr><td>${esc(i.label)}<br><span class="muted">${esc(i.from || '')}〜${esc(i.to || '')}</span></td><td class="r">${yen(i.sum)}</td><td class="r">${i.billed != null ? yen(i.billed) : '<span class="muted">未入力</span>'}</td><td>${i.billed != null ? ok(i.sum, i.billed) : '<button class="btn sm" data-go="import">入れる</button>'}</td></tr>`).join('')}</table>` : ''}
      ${tbl('その場の支払い（カード明細にないもの）', [row('現金など（レシート）', tx.filter(t => t.src && t.src.ext && !t.src.textOnly && !t.src.card)), row('レシートなし（本人の申告）', tx.filter(t => t.src && t.src.textOnly && !t.src.card), { warn: true })])}</div>`;

    // ② 証拠：カード明細の1行ごとに、何と結んだか
    const kinds = [
      ['レシートと結んだ', t => t.evidence.length && !onlineLink(t) && !(t.flags || []).includes('証拠なし')],
      ['ネットの注文と結んだ', t => onlineLink(t)],
      ['明細だけでよい（設定・人の判断）', t => !t.evidence.length && !(t.flags || []).includes('証拠なし')],
      ['まだ結べていない', t => (t.flags || []).includes('証拠なし')]
    ];
    const sites = [...new Set(cardTx.map(site).filter(Boolean))];
    const om = R.online || { left: [] };
    const step2 = `<div class="card"><h3>② 証拠と照合する</h3><p class="muted">カード明細の行を、レシートやネットの注文と結びます。分からないものは「確認」に出ます。</p>
      ${tbl('カード明細の行', kinds.map(([l, f], i) => row(l, cardTx.filter(f), { warn: i === 3 })))}
      <p class="muted">上の4つの合計 ${yen(kinds.reduce((a, [, f]) => a + sum(cardTx.filter(f)), 0))} ／ カード明細の合計 ${yen(sum(cardTx))} ${ok(kinds.reduce((a, [, f]) => a + sum(cardTx.filter(f)), 0), sum(cardTx))}</p>
      ${sites.length ? `<h4>ネットの注文（サイトごと）</h4><table class="recon"><tr><th>サイト</th><th class="r">カード明細</th><th class="r">注文と結んだ</th><th class="r">結べていない</th><th></th></tr>${sites.map(st => { const all = cardTx.filter(t => site(t) === st), lk = all.filter(onlineLink), rest = all.filter(t => !onlineLink(t) && !t.evidence.length); return `<tr><td>${esc(st)}</td><td class="r">${all.length}件 ${yen(sum(all))}</td><td class="r">${lk.length}件 ${yen(sum(lk))}</td><td class="r">${rest.length}件 ${yen(sum(rest))}</td><td>${ok(sum(lk) + sum(rest) + sum(all.filter(t => !onlineLink(t) && t.evidence.length)), sum(all))}</td></tr>`; }).join('')}</table>` : ''}
      ${om.left.length ? `<details><summary>注文したが、まだカードに請求されていない商品 ${om.left.length}件 ${yen(om.left.reduce((a, l) => a + l.amount, 0))}（次の明細・キャンセル・ほかの払い方）</summary>${om.left.map(l => `<div class="muted">${esc((l.date || '').slice(5))} ${esc(l.order)} ${esc(l.name)} ${yen(l.amount)}</div>`).join('')}</details>` : ''}</div>`;

    // ③ 項目：提案済み・本人の確認待ち・確定
    const step3 = `<div class="card"><h3>③ 項目（提案 → 本人が確認）</h3>
      ${tbl('取引', [row('確定', tx.filter(t => t.status === '確定')), row('提案あり（決まりから）・確定前', tx.filter(t => t.status !== '確定' && t.category)), row('項目なし・確定前', tx.filter(t => t.status !== '確定' && !t.category), { warn: true }), row('要確認（「確認」に出ているもの）', tx.filter(t => t.status === 'これ何？'), { warn: true })])}</div>`;

    return `<h2>照合の内訳</h2><p class="muted">数が合わないときは、ここで「どの段階の、どの出どころ」かを見ます。行の「見る」から1件ずつ開けます。${month && month !== 'all' ? `（${esc(month)}）` : ''}</p>${step1}${step2}${step3}`;
  };
})();
