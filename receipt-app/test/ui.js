// 画面の動作確認（デモデータ読込 → これ何？に答える → 一覧 → ゴミ箱）
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: +(process.env.DSF || 1) });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.goto('file://' + __dirname + '/../index.html');
  await p.click('text=デモデータで試す'); await p.waitForTimeout(800);
  await p.screenshot({ path: process.argv[2] + '/ui-home.png' });
  await p.click('nav button[data-v=whatis]'); await p.waitForTimeout(300);
  await p.screenshot({ path: process.argv[2] + '/ui-whatis.png', fullPage: true });
  const before = await p.locator('nav .badge').innerText();
  const opt = p.locator('.opts .btn').first(); await opt.click(); await p.waitForTimeout(400);
  const after = await p.locator('nav .badge').innerText().catch(() => '0');
  await p.click('nav button[data-v=list]'); await p.waitForTimeout(300);
  await p.screenshot({ path: process.argv[2] + '/ui-list.png' });
  await p.locator('.list .it').first().click(); await p.waitForTimeout(300);
  await p.screenshot({ path: process.argv[2] + '/ui-detail.png' });
  await p.click('[data-close]');
  await p.click('nav button[data-v=shoot]'); await p.waitForTimeout(300);
  await p.screenshot({ path: process.argv[2] + '/ui-shoot.png' });
  await p.click('nav button[data-v=more]'); await p.click('text=設定'); await p.waitForTimeout(300);
  await p.screenshot({ path: process.argv[2] + '/ui-settings.png', fullPage: true });
  console.log(JSON.stringify({ before, after, errs }));
  await b.close();
})();
