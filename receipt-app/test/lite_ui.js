// 最小版（index.html）を、別のエージェントが作ったデータで通しで動かす
const { chromium } = require('playwright'); const path = require('path');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.goto('file://' + path.join(__dirname, '../index.html')); await p.waitForTimeout(300);
  const d = path.join(__dirname, 'dummy_online');
  await p.setInputFiles('#files', ['cards/card_A.csv', 'cards/card_B.csv', 'online/amazon.csv', 'online/rakuten.csv', 'online/yahoo.csv'].map(f => path.join(d, f)));
  await p.waitForTimeout(800);
  const toast1 = await p.locator('.toast').allInnerTexts();
  const tails = await p.locator('[data-tail]').count();
  for (const t of ['8801', '3302']) await p.click(`[data-tail="${t}|biz"]`), await p.waitForTimeout(300);
  await p.click('[data-tail="1234|personal"]'); await p.waitForTimeout(300);
  await p.screenshot({ path: process.argv[2] + '/lite_in.png', fullPage: true });
  const badge = await p.locator('nav .badge').innerText();
  await p.click('nav button[data-v=check]'); await p.waitForTimeout(200);
  await p.screenshot({ path: process.argv[2] + '/lite_check.png', fullPage: true });
  // 1件答える（証拠のない明細）
  const inp = p.locator('[data-what]').first(); let answered = false;
  if (await inp.count()) { await inp.fill('灯油'); await p.locator('.card:has([data-what]) select').first().selectOption('水道光熱費'); await p.locator('[data-ans$="|what"]').first().click(); await p.waitForTimeout(300); answered = true; }
  const badge2 = await p.locator('nav .badge').innerText();
  await p.click('nav button[data-v=sum]'); await p.waitForTimeout(200);
  await p.locator('.list select[data-cat]').first().selectOption('消耗品費'); await p.waitForTimeout(300);
  await p.locator('[data-conf]').first().click(); await p.waitForTimeout(300);
  await p.screenshot({ path: process.argv[2] + '/lite_sum.png', fullPage: true });
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-export]')]);
  const csv = require('fs').readFileSync(await dl.path(), 'utf8');
  // 再読み込みしても残る
  await p.reload(); await p.waitForTimeout(500); await p.click('nav button[data-v=sum]');
  const conf = await p.locator('text=確定 ').first().innerText();
  console.log(JSON.stringify({ toast1, tails, badge, answered, badge2, csvLines: csv.trim().split('\n').length, conf, errs }));
  await b.close();
})();
