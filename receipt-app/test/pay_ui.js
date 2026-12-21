// 画面の動作確認：払う（取引先 → 請求書 → 銀行明細 → 確認に答える → 給与 → 税金 → 設定）
// node test/pay_ui.js <スクショの出力先> <dummy_pay> <dummy_payroll>
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const [out, dp, dw] = process.argv.slice(2);
// Playwright はパスに日本語があるファイルを落とすので、中身で渡す
const F = l => [].concat(l).map(f => ({ name: path.basename(f), mimeType: /\.csv$/.test(f) ? 'text/csv' : 'text/plain', buffer: fs.readFileSync(f) }));
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: +(process.env.DSF || 1) });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.goto('file://' + __dirname + '/../index.html'); await p.waitForTimeout(500);
  const R = {};
  await p.click('nav button[data-v=pay]'); await p.waitForTimeout(300);
  await p.screenshot({ path: out + '/pay-empty.png' });
  // 設定：取引先の一覧・自社の名前
  await p.click('nav button[data-v=more]'); await p.click('[data-ptab=pset]'); await p.setInputFiles('#vendfile', F(path.join(dp, 'vendors.csv'))); await p.waitForTimeout(500);
  await p.fill('#entwords', '合同会社：合同会社アルプス山荘、(同)アルプス山荘、アルプス山荘\n一般社団法人：一般社団法人、(一社)、山岳文化協会');
  await p.click('[data-pa=vendsave]'); await p.waitForTimeout(400);
  await p.screenshot({ path: out + '/pay-settings.png', fullPage: true });
  R.vendors = await p.locator('text=/いま \\d+件/').innerText();
  // 請求書（文字のファイル）
  await p.click('[data-ptab=bills]');
  const inv = fs.readdirSync(path.join(dp, 'invoices')).map(f => path.join(dp, 'invoices', f));
  await p.setInputFiles('#invfile', F(inv)); await p.waitForFunction(n => App.S.pay.invoices.length >= n, inv.length, { timeout: 60000 }); await p.waitForTimeout(500);
  // 銀行明細
  await p.click('[data-ptab=bank]');
  for (const f of fs.readdirSync(path.join(dp, 'bank'))) { await p.fill('#bankname', f.replace(/\.csv$/, '')); await p.setInputFiles('#bankfile', F(path.join(dp, 'bank', f))); await p.waitForTimeout(1500); }
  await p.screenshot({ path: out + '/pay-bank.png' });
  await p.click('[data-ptab=bills]'); await p.waitForTimeout(300);
  await p.screenshot({ path: out + '/pay-bills.png' });
  R.tilesBills = await p.locator('.tile .n').allInnerTexts();
  // 確認すること：1件答える
  await p.click('nav button[data-v=whatis]'); await p.waitForTimeout(300);
  R.badgeBefore = await p.locator('nav button[data-v=whatis] .badge').innerText();
  await p.screenshot({ path: out + '/pay-todo.png' });
  await p.click('[data-qg=bank]'); await p.waitForTimeout(300); await p.screenshot({ path: out + '/pay-todo-bank.png' });
  const linkBtn = p.locator('[data-pa=link]').first();
  R.clicked = await linkBtn.count(); if (R.clicked) { await linkBtn.click(); await p.waitForTimeout(1500); }
  R.badgeAfter = await p.locator('nav button[data-v=whatis] .badge').innerText();
  // 給与
  await p.click('nav button[data-v=pay]'); await p.waitForTimeout(200); await p.click('[data-ptab=payroll]');
  await p.setInputFiles('#empfile', F(path.join(dw, 'employees.csv'))); await p.waitForTimeout(800);
  await p.setInputFiles('#attfile', F(fs.readdirSync(path.join(dw, 'attendance')).map(f => path.join(dw, 'attendance', f)))); await p.waitForTimeout(2000);
  await p.selectOption('#pym', '2026-07'); await p.waitForTimeout(800);
  await p.screenshot({ path: out + '/pay-payroll.png', fullPage: true });
  R.payrollRows = await p.locator('tr[data-pemp]').count();
  await p.locator('tr[data-pemp]').nth(2).click(); await p.waitForTimeout(300);
  await p.screenshot({ path: out + '/pay-payslip.png' });
  R.slipHasGross = /総支給額/.test(await p.locator('.sheet').innerText());
  await p.click('.sheet [data-close]');
  // 税金
  await p.click('[data-ptab=tax]'); await p.waitForTimeout(300);
  await p.screenshot({ path: out + '/pay-tax.png', fullPage: true });
  R.taxItems = await p.locator('.list .it').count();
  // 再読み込みしても残る（保存できている）
  await p.reload(); await p.waitForTimeout(1500);
  await p.click('nav button[data-v=pay]'); await p.click('[data-ptab=bills]'); await p.waitForTimeout(300);
  R.tilesAfterReload = await p.locator('.tile .n').allInnerTexts();
  // 請求書をゴミ箱へ → ゴミ箱から戻す
  await p.locator('.list .it[data-popen]').last().click(); await p.waitForTimeout(300);
  await p.click('.sheet [data-pa=trashinv]'); await p.waitForTimeout(800);
  await p.click('nav button[data-v=more]'); await p.click('text=ゴミ箱'); await p.waitForTimeout(300);
  R.trash = await p.locator('[data-restore]').count();
  if (R.trash) { await p.locator('[data-restore]').first().click(); await p.waitForTimeout(800); }
  await p.click('nav button[data-v=home]'); await p.waitForTimeout(300);
  await p.screenshot({ path: out + '/pay-home.png' });
  console.log(JSON.stringify({ ...R, errs }, null, 1));
  await b.close();
})();
