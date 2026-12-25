// Apps Script をまねた環境で、Google ドライブ版（gas/）を動かして確かめる
const fs = require('fs'), vm = require('vm'), path = require('path');
const { chromium } = require('playwright');
// --- ドライブの模型 ---
let idc = 0; const files = new Map();
const mkFile = (name, data, type, parent) => { const f = { id: 'f' + (++idc), name, data, type, parent, trashed: false,
  getBlob: () => ({ getDataAsString: () => f.data, getContentType: () => f.type, getBytes: () => Buffer.from(f.data, 'binary') }), setContent: s => { f.data = s; }, setTrashed: v => { f.trashed = v; }, getId: () => f.id, getUrl: () => 'drive://' + f.id }; files.set(f.id, f); return f; };
const iter = a => { let i = 0; return { hasNext: () => i < a.length, next: () => a[i++] }; };
const mkFolder = (name, parent) => { const d = mkFile(name, null, 'folder', parent); Object.assign(d, {
  getFilesByName: n => iter([...files.values()].filter(x => x.parent === d.id && x.name === n && x.type !== 'folder' && !x.trashed)),
  getFoldersByName: n => iter([...files.values()].filter(x => x.parent === d.id && x.name === n && x.type === 'folder')),
  createFolder: n => mkFolder(n, d.id), createFile: (a, b, c) => typeof a === 'string' ? mkFile(a, b, c, d.id) : mkFile(a.name, a.data, a.type, d.id) }); return d; };
let shared = true; const props = {};
const ctx = { Logger: { log: () => { } }, JSON, String, Error,
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
  DriveApp: { createFolder: n => mkFolder(n, null), getFolderById: id => { if (!shared) throw new Error('denied'); return files.get(id); }, getFileById: id => files.get(id) },
  // 文字認識の模型：写真を Google ドキュメントにすると、決まった文字が読める
  Drive: { Files: { insert: (meta, blob, opt) => { const d = mkFile(meta.title, 'ENEOS 白馬SS\n2026/12/03\n灯油 ¥4,400\n合計 ¥4,400\nクレジット ¥4,400', 'doc', meta.parents[0].id); d.ocr = opt; return { id: d.id }; } } },
  DocumentApp: { openById: id => ({ getBody: () => ({ getText: () => files.get(id).data }) }) },
  ScriptApp: { getService: () => ({ getUrl: () => 'https://script.example/exec' }), getProjectTriggers: () => [], newTrigger: () => { const c = { timeBased: () => c, everyDays: () => c, atHour: () => c, create: () => { ctx.__trig = true; } }; return c; } },
  MailApp: { sendEmail: (to, sub, body) => { (ctx.__mail = ctx.__mail || []).push({ to, sub, body }); } },
  LockService: { getScriptLock: () => ({ waitLock: () => { }, releaseLock: () => { } }) },
  Session: { getActiveUser: () => ({ getEmail: () => 'owner@example.com' }), getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) },
  Utilities: { newBlob: (bytes, type, name) => ({ data: Buffer.from(bytes).toString('binary'), type, name }), base64Decode: s => Buffer.from(s, 'base64'), base64Encode: b => Buffer.from(b).toString('base64'), formatDate: (d) => d.toISOString().slice(0, 10) } };
vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, '../gas/Code.gs'), 'utf8'), ctx);
(async () => {
  const out = {};
  out.beforeSetup = await (async () => { try { ctx.loadState(); return 'no error?'; } catch (e) { return e.message; } })();
  ctx.setup();
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.exposeFunction('__gas', (fn, args) => { try { return { ok: ctx[fn](...args) }; } catch (e) { return { err: e.message }; } });
  await page.addInitScript(() => {
    const mk = (ok, ng) => new Proxy({}, { get: (_, fn) => fn === 'withSuccessHandler' ? (f => mk(f, ng)) : fn === 'withFailureHandler' ? (f => mk(ok, f)) : (...a) => window.__gas(fn, a).then(r => r.err ? ng && ng(new Error(r.err)) : ok && ok(r.ok)) });
    window.google = { script: { get run() { return mk(); } } };
  });
  const tmpf = require('os').tmpdir() + '/gas-full.html'; require('child_process').execSync(`node ${path.join(__dirname, '../build.js')} ${tmpf} full.html`); const html = fs.readFileSync(tmpf, 'utf8');
  await page.goto('about:blank'); await page.setContent(html); await page.waitForTimeout(500);
  out.storeName = await page.evaluate(() => Store.name);
  out.user = await page.locator('#who').inputValue();
  // テキストでレシートを1枚追加 → 保存される
  await page.click('nav button[data-v=shoot]'); await page.click('summary:has-text("貼り付け")');
  await page.fill('#ocr', 'コメリ 白馬店\n2026/12/01\n軍手 ¥298\n合計 ¥298\nお預り ¥500\nお釣り ¥202'); await page.click('[data-addtext]'); await page.waitForTimeout(300);
  let st = JSON.parse(ctx.loadState()); out.savedReceipts = st.receipts.length; out.rev1 = st.rev;
  // 写真
  await page.setInputFiles('#cam', { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') });
  await page.waitForTimeout(800);
  st = JSON.parse(ctx.loadState()); out.ocrText = (st.receipts.find(r => r.photo) || {}).text; out.ocrTmpTrashed = [...files.values()].filter(f => f.type === 'doc').every(f => f.trashed);
  out.backups = [...files.values()].filter(f => /^state-\d{4}-\d\d-\d\d\.json$/.test(f.name)).length;
  ctx.setupDaily(); ctx.dailyDigest(); out.dailyTrigger = !!ctx.__trig; out.digestMail = (ctx.__mail || []).map(m => m.sub);
  out.photosInDrive = [...files.values()].filter(f => f.name.endsWith('.jpg') && !f.trashed).length;
  // 別の人が先に保存 → こちらの保存はぶつかって、最新を読み直す
  st = JSON.parse(ctx.loadState()); st.settings.businesses.push('別の人が足した事業'); ctx.saveState(JSON.stringify(st), st.rev);
  await page.click('nav button[data-v=shoot]'); await page.click('summary:has-text("貼り付け")'); await page.fill('#ocr', 'ローソン\n2026/12/02\n合計 ¥500\nクレジット ¥500'); await page.click('[data-addtext]'); await page.waitForTimeout(400);
  out.conflictToast = await page.locator('.toast').allInnerTexts();
  st = JSON.parse(ctx.loadState()); out.otherPersonsChangeKept = st.settings.businesses.includes('別の人が足した事業');
  // やり直すと保存できる
  await page.click('nav button[data-v=shoot]'); await page.click('summary:has-text("貼り付け")'); await page.fill('#ocr', 'ローソン\n2026/12/02\n合計 ¥500\nクレジット ¥500'); await page.click('[data-addtext]'); await page.waitForTimeout(400);
  st = JSON.parse(ctx.loadState()); out.afterRetryReceipts = st.receipts.length; out.otherStillKept = st.settings.businesses.includes('別の人が足した事業');
  // 写真をゴミ箱 → 空にする → ドライブのゴミ箱へ
  const photoRec = st.receipts.find(r => r.photo);
  await page.evaluate(() => 0); await page.click('nav button[data-v=shoot]');
  await page.locator(`[data-rec="${photoRec.id}"]`).click(); await page.click('[data-trash]'); await page.waitForTimeout(300);
  await page.click('nav button[data-v=more]'); await page.click('text=ゴミ箱'); await page.click('[data-emptytrash]'); await page.click('[data-ok]'); await page.waitForTimeout(400);
  out.photosAfterEmpty = [...files.values()].filter(f => f.name.endsWith('.jpg') && !f.trashed).length;
  // フォルダを共有されていない人
  shared = false; const p2 = await b.newPage(); await p2.exposeFunction('__gas', (fn, args) => { try { return { ok: ctx[fn](...args) }; } catch (e) { return { err: e.message }; } });
  await p2.addInitScript(() => { const mk = (ok, ng) => new Proxy({}, { get: (_, fn) => fn === 'withSuccessHandler' ? (f => mk(f, ng)) : fn === 'withFailureHandler' ? (f => mk(ok, f)) : (...a) => window.__gas(fn, a).then(r => r.err ? ng && ng(new Error(r.err)) : ok && ok(r.ok)) }); window.google = { script: { get run() { return mk(); } } }; });
  await p2.goto('about:blank'); await p2.setContent(html); await p2.waitForTimeout(500);
  out.notSharedScreen = await p2.locator('#main').innerText();
  out.errs = errs; console.log(JSON.stringify(out, null, 1)); await b.close();
})();
