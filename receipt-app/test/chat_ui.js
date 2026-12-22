// 秘書チャットの画面：デモ → 例を流す → 自分で送る → 番号で答える
const { chromium } = require('playwright');
(async () => {
  const out = process.argv[2] || '/tmp';
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: +(process.env.DSF || 1) });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.goto('file://' + __dirname + '/../index.html');
  await p.click('text=デモデータで試す'); await p.waitForTimeout(1500);
  await p.click('nav button[data-v=more]'); await p.click('text=秘書チャット'); await p.waitForTimeout(300);
  const lack0 = await p.evaluate(() => App.R.tx.filter(t => t.flags.includes('証拠なし')).length);
  await p.click('[data-chatdemo]'); await p.waitForTimeout(2500);
  const lack1 = await p.evaluate(() => App.R.tx.filter(t => t.flags.includes('証拠なし')).length);
  const bubbles1 = await p.locator('#chatlog > div').count();
  await p.fill('#chattext', '1 灯油'); await p.click('[data-chatsend]'); await p.waitForTimeout(1500);
  const lastBot = await p.locator('#chatlog > div').last().innerText();
  await p.fill('#chattext', '秘書さん、長靴って経費になる？'); await p.click('[data-chatsend]'); await p.waitForTimeout(1500);
  const human = await p.locator('[data-hudone]').count();
  await p.evaluate(() => { const el = document.getElementById('chatlog'); el.scrollTop = el.scrollHeight; });
  await p.screenshot({ path: out + '/chat.png', fullPage: true });
  await p.reload(); await p.waitForTimeout(1500);
  await p.click('nav button[data-v=more]'); const moreTxt = await p.locator('text=秘書チャット').innerText();
  await p.click('text=秘書チャット'); await p.waitForTimeout(300);
  const kept = await p.locator('#chatlog > div').count();
  console.log(JSON.stringify({ lack0, lack1, bubbles1, lastBot, human, moreTxt, kept, errs }));
  await b.close();
})();
