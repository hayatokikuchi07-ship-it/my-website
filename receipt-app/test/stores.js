// お店ごとにまとめて答える：1回答えると、そのお店の過去の明細がまとめて埋まる
const { chromium } = require('playwright'), path = require('path');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + path.join(__dirname, '../index.html'));
  await p.evaluate(() => indexedDB.deleteDatabase('kurekaRecipt')); await p.reload(); await p.waitForTimeout(400);
  await p.click('text=デモデータで試す'); await p.waitForTimeout(600);
  const out = { homeCard: await p.locator('text=お店ごとにまとめて答える').count() };
  await p.click('nav button[data-v=more]'); await p.click('text=お店ごとにまとめて答える（溜まった分）');
  out.before = await p.locator('text=答えが要るお店').innerText();
  const card = p.locator('[data-store]').first(); out.store = (await card.locator('b').innerText());
  await card.locator('.st-memo').fill('テスト内容'); await card.locator('.st-biz').selectOption({ index: 1 }); await card.locator('[data-storesave]').click(); await p.waitForTimeout(300);
  out.after = await p.locator('text=答えが要るお店').innerText();
  await p.click('nav button[data-v=list]'); await p.fill('#search', 'テスト内容'); await p.waitForTimeout(200);
  out.filled = await p.locator('.list .it').count();
  await p.screenshot({ path: require('os').tmpdir() + '/stores.png' });
  out.errs = errs; console.log(JSON.stringify(out, null, 1)); await b.close();
})();
