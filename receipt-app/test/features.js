// あとから足した機能を画面で確かめる：撮るときの一言、税率の手直し、書き出しの形、請求額の答え合わせ、ゴミ箱の保護、明細が古いときの知らせ
const { chromium } = require('playwright'), path = require('path');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + path.join(__dirname, '../index.html'));
  await p.evaluate(() => indexedDB.deleteDatabase('kurekaRecipt')); await p.reload(); await p.waitForTimeout(400);
  await p.click('text=デモデータで試す'); await p.waitForTimeout(600);
  const out = {};
  out.staleAlarm = await p.locator('text=明細が古いカードがあります').count();
  out.lackChips = await p.locator('text=そろっていないもの').count();
  // 撮るときの一言
  await p.click('nav button[data-v=shoot]'); await p.fill('#memo', 'ガイド下見の昼食'); await p.click('summary:has-text("貼り付け")');
  await p.fill('#ocr', 'そば処 白樺\n2026/12/05\nざるそば ¥1,100\n合計 ¥1,100\n(10%対象 ¥1,100)\nお預り ¥2,000\nお釣り ¥900'); await p.click('[data-addtext]'); await p.waitForTimeout(300);
  await p.click('nav button[data-v=list]'); await p.fill('#search', '白樺'); await p.waitForTimeout(200);
  out.memoShown = await p.locator('.list .it').first().innerText();
  // 税率の手直し（合計が合わないと止める → 合えば保存）
  await p.locator('.list .it').first().click();
  out.taxRows = await p.locator('.taxrow').count();
  await p.click('[data-addtax]'); await p.locator('.taxrow select').nth(1).selectOption('8%'); await p.locator('.taxrow input').nth(1).fill('100');
  await p.click('[data-save]'); await p.waitForTimeout(200); out.badSumBlocked = await p.locator('.toast').last().innerText();
  await p.locator('.taxrow input').nth(0).fill('1000'); await p.click('[data-save]'); await p.waitForTimeout(300);
  // 確定したレシートはゴミ箱に入れられない
  await p.click('nav button[data-v=list]'); await p.fill('#search', '白樺'); await p.waitForTimeout(200); await p.locator('.list .it').first().click();
  out.confirmedBadge = await p.locator('[data-unconfirm]').count();
  await p.click('[data-trash]'); await p.waitForTimeout(200); out.trashGuard = await p.locator('.toast').last().innerText();
  // 書き出し：形を切り替え
  await p.click('nav button[data-v=home]'); await p.click('[data-export]'); await p.waitForTimeout(200);
  out.exportMF = (await p.locator('.modal textarea').inputValue()).split('\n')[0];
  await p.click('[data-fmt=freee]'); out.exportFreee = (await p.locator('.modal textarea').inputValue()).split('\n')[0];
  await p.click('[data-fmt=list]'); out.exportList = (await p.locator('.modal textarea').inputValue()).split('\n')[0];
  out.mfRowsForSoba = (await (async () => { await p.click('[data-fmt=mf]'); return (await p.locator('.modal textarea').inputValue()).split('\n').filter(l => l.includes('白樺')); })());
  await p.click('.modal [data-close]');
  // 請求額の答え合わせ
  await p.click('nav button[data-v=more]'); await p.click('text=明細を取り込む'); 
  const first = p.locator('[data-billed]').first(); const sum = await p.locator('table tr').nth(1).locator('td').nth(2).innerText();
  await first.fill('1'); await first.dispatchEvent('change'); await p.waitForTimeout(300);
  out.billedMismatch = await p.locator('table tr').nth(1).locator('td').nth(4).innerText();
  await p.locator('[data-billed]').first().fill(sum.replace(/[¥,]/g, '')); await p.locator('[data-billed]').first().dispatchEvent('change'); await p.waitForTimeout(300);
  out.billedMatch = await p.locator('table tr').nth(1).locator('td').nth(4).innerText();
  // 設定
  await p.click('nav button[data-v=more]'); await p.click('[data-go=settings]'); await p.selectOption('[data-str=exportFormat]', 'freee'); await p.click('[data-savesettings]'); await p.waitForTimeout(300);
  await p.click('nav button[data-v=home]'); await p.click('[data-export]'); out.defaultFmtAfterSetting = await p.locator('.modal .chip.on').innerText();
  await p.screenshot({ path: require('os').tmpdir() + '/features-export.png' });
  out.errs = errs; console.log(JSON.stringify(out, null, 1)); await b.close();
})();
