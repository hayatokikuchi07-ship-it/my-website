// チャットの受け口（gas-chat/）を、Apps Script・LINE・Chatwork をまねた環境で動かして確かめる
const fs = require('fs'), vm = require('vm'), path = require('path');
let idc = 0; const files = new Map();
const mkFile = (name, data, type, parent) => { const f = { id: 'f' + (++idc), name, data, type, parent, trashed: false, created: Date.now(),
  getBlob: () => ({ getDataAsString: () => f.data, getContentType: () => f.type, setName: n => { f.name = n; return f; } }), getDateCreated: () => new Date(f.created), setTrashed: v => { f.trashed = v; }, getId: () => f.id }; files.set(f.id, f); return f; };
const iter = a => { let i = 0; return { hasNext: () => i < a.length, next: () => a[i++] }; };
const mkFolder = (name, parent) => { const d = mkFile(name, null, 'folder', parent); Object.assign(d, {
  getFiles: () => iter([...files.values()].filter(x => x.parent === d.id && x.type !== 'folder' && !x.trashed)),
  getFilesByName: n => iter([...files.values()].filter(x => x.parent === d.id && x.name === n && x.type !== 'folder' && !x.trashed)),
  getFoldersByName: n => iter([...files.values()].filter(x => x.parent === d.id && x.name === n && x.type === 'folder')),
  createFolder: n => mkFolder(n, d.id), createFile: (a, b, c) => typeof a === 'string' ? mkFile(a, b, c, d.id) : (a.parent = d.id, a) }); return d; };
const root = mkFolder('データ', null);
const props = { FOLDER_ID: root.id, LINE_TOKEN: 'x', CW_TOKEN: 'y', CW_BOT_ID: '999', ALLOWED: JSON.stringify({ U1: 'まゆか', U2: '田中', 'cw:5': '佐藤' }) };
const sent = [];
let ocrText = '';
const ctx = { Logger: { log: () => { } }, JSON, String, Error, Date, Math, console,
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; }, setProperties: o => Object.assign(props, o) }) },
  DriveApp: { getFolderById: id => files.get(id), getFileById: id => files.get(id) },
  Drive: { Files: { insert: (meta) => { const d = mkFile(meta.title, ocrText, 'doc', meta.parents[0].id); return { id: d.id }; } } },
  DocumentApp: { openById: id => ({ getBody: () => ({ getText: () => files.get(id).data }) }) },
  ContentService: { createTextOutput: t => ({ t }) },
  LockService: { getScriptLock: () => ({ waitLock: () => { }, releaseLock: () => { } }) },
  Utilities: { getUuid: () => 'uuid-' + (++idc) },
  ScriptApp: { getProjectTriggers: () => [], newTrigger: () => { const c = { timeBased: () => c, onWeekDay: () => c, atHour: () => c, create: () => { } }; return c; }, WeekDay: { MONDAY: 1 } },
  UrlFetchApp: { fetch: (url, opt) => {
    if (/api-data\.line\.me/.test(url) || /download\.example/.test(url)) return { getBlob: () => mkFile('blob', 'IMG', 'image/jpeg', null).getBlob() };
    const gm = url.match(/bot\/group\/(\w+)\/member\/(\w+)/);
    if (gm) { const ok = gm[1] === 'G1' && gm[2] === 'U3'; return { getResponseCode: () => ok ? 200 : 404, getContentText: () => JSON.stringify({ displayName: '佐藤' }) }; }
    if (/chatwork\.com\/v2\/rooms\/\d+\/files/.test(url)) return { getContentText: () => JSON.stringify({ download_url: 'https://download.example/1' }) };
    sent.push({ url, body: opt && opt.payload }); return {};
  } } };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../gas-chat/lib.gs'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../gas-chat/Code.gs'), 'utf8'), ctx);
ctx.setupChat();
const K = props.KEY, errs = [];
const post = (body, k = K) => ctx.doPost({ parameter: { k }, postData: { contents: JSON.stringify(body) } });
const last = () => { const s = sent[sent.length - 1]; if (!s) return ''; return typeof s.body === 'string' ? JSON.parse(s.body).messages[0].text : s.body.body; };
const ok = (c, m) => { if (!c) errs.push(m); };
const t0 = Date.parse('2026-12-21T01:00:00Z');
const line = (uid, mid, msg, min, src) => ({ events: [{ type: 'message', replyToken: 'r' + mid, timestamp: t0 + min * 6e4, source: src || { type: 'group', groupId: 'G1', userId: uid }, message: { id: mid, ...msg } }] });

// 0. 最初に招待されたグループが秘書のグループになる。2つ目のグループからは抜ける
post({ events: [{ type: 'join', replyToken: 'j1', timestamp: t0, source: { type: 'group', groupId: 'G1' } }] });
ok(props.GROUP_ID === 'G1' && props.ASK_TO === 'G1' && /秘書です/.test(last()), '秘書のグループにならない');
post({ events: [{ type: 'join', replyToken: 'j2', timestamp: t0, source: { type: 'group', groupId: 'G9' } }] });
ok(props.GROUP_ID === 'G1' && sent.some(x => /G9\/leave/.test(x.url)), '2つ目のグループから抜けない');
// 1. 合言葉なし → 捨てる
post(line('U1', '1', { type: 'text', text: 'こんにちは' }, 0), 'wrong');
ok(!sub('inbox'), '合言葉なしで保存された');
function sub(n) { const it = root.getFoldersByName(n); if (!it.hasNext()) return null; const d = it.next(); const a = []; const i2 = d.getFiles(); while (i2.hasNext()) a.push(i2.next()); return a.length ? a : null; }
// 2. 登録していない人：グループの雑談には黙る。「登録」にだけ答える
let n = sent.length; post(line('UX', '2', { type: 'text', text: '今日寒いね' }, 0)); ok(sent.length === n, '未登録の雑談に返事した');
post(line('UX', '3', { type: 'text', text: '登録' }, 0)); ok(/登録コードを伝えてください：UX/.test(last()), '登録コードを返さない');
ok(!sub('inbox'), '未登録の人のものを保存した');
// 2b. 秘書のグループの人は、登録しなくても LINE の表示名で受け付ける
post(line('U3', '5', { type: 'text', text: 'タクシー 1,500円 現金 レシートなし' }, 0));
ok(/記録しました/.test(last()) && sub('inbox').some(f => JSON.parse(f.data).from === '佐藤'), 'グループの人を受け付けない：' + last());
// 3. 一言 → 写真（2分後）：組になる
post(line('U1', '10', { type: 'text', text: '灯油 山荘' }, 1));
ocrText = 'コメリ\n2026年12月21日\n合計 ¥5,920\nVISA';
post(line('U1', '11', { type: 'image' }, 3));
ok(/コメリ ¥5,920.*「灯油 山荘」/.test(last()), '写真と一言が組にならない：' + last());
ok(sub('photos') && sub('photos').some(f => f.name === 'line_11.jpg'), '写真がドライブに保存されない');
// 4. 写真だけ → 聞き返す → 一言で埋まる
ocrText = 'セブンイレブン\n2026/12/21\n合計 ¥727';
post(line('U2', '20', { type: 'image' }, 5)); ok(/何に使いましたか/.test(last()), '内容を聞き返さない：' + last());
post(line('U2', '21', { type: 'text', text: 'お客さんの水' }, 7)); ok(/「お客さんの水」で記録/.test(last()), '後から来た一言が入らない：' + last());
// 5. Chatwork：写真つき1通
ocrText = 'ENEOS\n2026/12/21\n合計 ¥3,678';
post({ webhook_event_type: 'message_created', webhook_event: { message_id: '77', room_id: 8, account_id: 5, send_time: (t0 + 9 * 6e4) / 1000, body: 'ガイド送迎のガソリン\n[download:123]IMG.jpg (1KB)[/download]' } });
ok(/ENEOS ¥3,678.*ガイド送迎のガソリン/.test(last()), 'Chatwork の写真つきが読めない：' + last());
n = sent.length; post({ webhook_event_type: 'message_created', webhook_event: { message_id: '78', room_id: 8, account_id: 999, send_time: (t0 + 9 * 6e4) / 1000, body: '受け取りました' } }); ok(sent.length === n, '秘書自身の発言に反応した');
// 6. アプリ側の取り込み（本体の Code.gs の loadInbox と同じ読み方）
const C = require('../core.js'), Ch = require('../mod/chat.js');
const inbox = sub('inbox').map(f => JSON.parse(f.data));
const S = { settings: C.defaultSettings(), cardRows: [{ id: 'a1', date: '2026-12-21', payee: 'ｺﾒﾘ', amount: 5920, card: 'カードA' }, { id: 'a2', date: '2026-12-18', payee: 'AMAZON.CO.JP', amount: 4980, card: 'カードA' }], platform: [], receipts: [], decisions: [], overrides: {}, history: [] };
const r = Ch.apply(S, inbox, C); ok(r.added.length >= 3, '取り込めない ' + r.added.length);
ok(Ch.apply(S, inbox, C).added.length === 0, '同じものが2回入った');
const R = C.compute(S); const a1 = R.tx.find(t => t.id === 'T:a1');
ok(a1 && a1.content === '灯油 山荘' && a1.evidence.length, 'カード明細に結ばれない：' + JSON.stringify(a1 && [a1.content, a1.evidence]));
// 7. 毎週の質問 → 番号で答える
root.createFile('state.json', JSON.stringify(S), 'application/json');
n = sent.length; ctx.weeklyAsk(); ok(sent.length === n + 1 && /AMAZON/.test(last()), '質問が送られない：' + last());
post(line('U1', '30', { type: 'text', text: '1 山荘のシーツ' }, (Date.now() - t0) / 6e4 + 1));
ok(/1 番、記録しました/.test(last()), '番号の答えが入らない：' + last());
const inbox2 = sub('inbox').map(f => JSON.parse(f.data));
Ch.apply(S, inbox2, C); const R2 = C.compute(S);
ok((R2.tx.find(t => t.id === 'T:a2') || {}).content === '山荘のシーツ', '答えが取引に入らない');
ok(!Ch.questions(S, R2) || !Ch.questions(S, R2).items.some(i => i.tx === 'T:a2'), '答えたことをまた聞く');
console.log(JSON.stringify({ errs, inbox: inbox2.length, sent: sent.length }));
process.exit(errs.length ? 1 : 0);
