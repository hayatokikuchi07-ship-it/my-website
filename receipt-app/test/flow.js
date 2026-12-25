const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + require('path').join(__dirname, '../index.html') + '');
  await p.click('text=デモデータで試す'); await p.waitForTimeout(600);
  await p.click('nav button[data-v=whatis]');
  await p.click('text=明細だけでOK（今回だけ）'); await p.waitForTimeout(300);
  const a = await p.locator('nav .badge').innerText();
  // 重複の質問まで進めて答える
  for (let i = 0; i < 44; i++) { if (await p.locator('text=同じレシート → 後の方を除外').count()) break; await p.click('[data-act=next]'); }
  await p.screenshot({ path: '' + require('os').tmpdir() + '/ui-dup.png', fullPage: true });
  await p.click('text=同じレシート → 後の方を除外'); await p.waitForTimeout(300);
  const b2 = await p.locator('nav .badge').innerText();
  // 一覧で確定 → ゴミ箱
  await p.click('nav button[data-v=list]'); await p.click('[data-filt=wait]'); await p.locator('.list .it').first().click();
  await p.selectOption('[data-field=business]', '山荘'); await p.click('[data-save]'); await p.waitForTimeout(300);
  await p.click('nav button[data-v=home]'); const conf = await p.locator('.tile.ok .n').first().innerText();
  await p.reload(); await p.waitForTimeout(600); const confAfterReload = await p.locator('.tile.ok .n').first().innerText();
  await p.click('nav button[data-v=shoot]');
  // カード明細と結ばれていないレシートを開く（結ばれたものはゴミ箱に入れられない）
  for (let i = 0; i < 10; i++) { await p.locator('.list .it').nth(i).click(); if (await p.locator('[data-trash]').count()) break; await p.locator('[data-close]').first().click(); await p.click('nav button[data-v=shoot]'); }
  await p.click('[data-trash]'); await p.waitForTimeout(300);
  await p.click('nav button[data-v=more]'); await p.click('text=ゴミ箱'); const tr = await p.locator('.list .it').count();
  await p.click('[data-emptytrash]'); await p.click('[data-ok]'); await p.waitForTimeout(2000); // デモに払うのデータも入ったので、計算し直しに時間がかかる
  const tr2 = await p.locator('.list .it').count(); if (process.env.DBG) console.log(await p.locator('#main').innerText());
  console.log(JSON.stringify({ afterNoEv: a, afterDup: b2, confirmed: conf, confAfterReload, trashBefore: tr, trashAfterEmpty: tr2, errs }));
  await b.close();
})();
