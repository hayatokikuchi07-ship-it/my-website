// 最小版（index.html）を、別のエージェントが作ったデータで通しで動かす
const { chromium } = require('playwright'); const path = require('path'); const fs = require('fs');
(async () => {
  const out = process.argv[2] || require('os').tmpdir();
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.goto('file://' + path.join(__dirname, '../index.html')); await p.waitForTimeout(300);
  const first = await p.locator('h2').first().innerText();
  await p.click('nav button[data-v=book]'); const empty = await p.locator('main').innerText(); await p.click('nav button[data-v=up]');
  const d = path.join(__dirname, 'dummy_online');
  await p.setInputFiles('#cardfiles', ['cards/card_A.csv', 'cards/card_B.csv'].map(f => path.join(d, f))); await p.waitForTimeout(600);
  await p.setInputFiles('#platfiles', ['online/amazon.csv', 'online/rakuten.csv', 'online/yahoo.csv'].map(f => path.join(d, f))); await p.waitForTimeout(600);
  const toast = await p.locator('.toast').allInnerTexts();
  for (const t of ['8801', '3302']) { await p.click(`[data-tail="${t}|biz"]`); await p.waitForTimeout(250); }
  await p.click('[data-tail="1234|personal"]'); await p.waitForTimeout(300);
  await p.screenshot({ path: out + '/v2_up.png', fullPage: true });
  await p.click('main [data-v=book]'); await p.waitForTimeout(300);
  const badge = await p.locator('nav .badge').innerText();
  await p.screenshot({ path: out + '/v2_q.png', fullPage: true });
  // まとめて答える（最初のグループ）
  const gbtn = p.locator('[data-ans^="g:"]').first(); await gbtn.click(); await p.waitForTimeout(300);
  const badge2 = await p.locator('nav .badge').innerText();
  await p.click('[data-tab=todo]'); await p.waitForTimeout(200);
  await p.screenshot({ path: out + '/v2_todo.png', fullPage: true });
  const todoN = await p.locator('[data-conf]').count();
  await p.locator('[data-conf]').first().click(); await p.waitForTimeout(300);
  await p.click('[data-confall]'); await p.waitForTimeout(300);
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-export]')]);
  const csv = fs.readFileSync(await dl.path(), 'utf8');
  await p.click('nav button[data-v=rec]'); await p.waitForTimeout(200);
  await p.click('[data-reccat="会議費"]'); await p.waitForTimeout(150);
  await p.fill('#memo', '〇〇様と4人');
  await p.setInputFiles('#cam', { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') }); await p.waitForTimeout(600);
  await p.screenshot({ path: out + '/v2_rec.png', fullPage: true });
  const recs = await p.locator('main .list .it').count(); const recLine = await p.locator('main .list .it').first().innerText();
  await p.click('nav button[data-v=book]'); await p.click('[data-tab=done]'); await p.waitForTimeout(150);
  const exBtn = await p.locator('[data-export]').innerText();
  await p.click('nav button[data-v=up]'); await p.waitForTimeout(150); const upTxt = await p.locator('main').innerText();
  const months = (upTxt.match(/\d+月分/g) || []).length;
  await p.reload(); await p.waitForTimeout(500); const after = await p.locator('h2').first().innerText();
  console.log(JSON.stringify({ first, emptyOk: /まだ何も/.test(empty) && !/まず/.test(empty), toast, badge, badge2, todoN, csvLines: csv.trim().split('\n').length, recs, recLine, exBtn, months, after, errs }));
  await b.close();
})();
