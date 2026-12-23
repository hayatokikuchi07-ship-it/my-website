/**
 * 秘書チャットの受け口（Apps Script の別プロジェクト。アプリ本体とは分ける）
 *
 * 流れ：LINE（または Chatwork）で写真や一言が届く → 写真をドライブの photos に保存 → ドライブの文字認識で読む
 *       → 1通ずつ inbox に JSON で置く → すぐ短い返事をする。
 *       アプリを開いたときに、アプリが inbox を取り込む（state.json はここでは書かない＝2つのプログラムが同時に書いて壊すことがない）。
 *
 * 守ること：
 *  - 登録した人（ALLOWED）以外から届いたものは保存しない。返事で「登録コード」だけ返す。
 *  - Apps Script は届いた要求のヘッダーを読めないため、LINE・Chatwork の署名を確かめられない。
 *    代わりに、受け口の URL に長い合言葉（?k=…）を付け、合わないものは捨てる。
 *  - 写真の文字は Google ドライブで読む（外部の AI には送らない）。
 *  - ※まだ本物の LINE・Google の環境では試していない（模擬の環境でだけ確認）。
 *
 * スクリプト プロパティ（⚙ プロジェクトの設定 → スクリプト プロパティ）：
 *   FOLDER_ID   アプリ本体の setup で作ったデータのフォルダの ID（同じフォルダを使う）
 *   KEY         受け口の合言葉（setupChat が作る）
 *   LINE_TOKEN  LINE のチャネルアクセストークン（LINE を使うとき）
 *   CW_TOKEN    Chatwork の API トークン（Chatwork を使うとき）／ CW_BOT_ID 秘書のアカウント ID
 *   ALLOWED     {"LINEのユーザーID または cw:アカウントID": "表示名"} の JSON
 *   ASK_TO      質問をまとめて送る先（LINE のグループ ID・ユーザー ID、または cw:ルーム ID）
 */

/** 最初に1回だけ実行：合言葉を作り、受け口の URL を表示する */
function setupChat() {
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty('KEY')) p.setProperty('KEY', Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, ''));
  if (!p.getProperty('ALLOWED')) p.setProperty('ALLOWED', '{}');
  Logger.log('デプロイした URL の後ろに ?k=' + p.getProperty('KEY') + ' を付けたものを、LINE（Webhook URL）または Chatwork（Webhook の URL）に入れてください');
}

/** 毎週の質問を自動にする（月曜の朝8時ごろ）。1回だけ実行 */
function setupWeekly() {
  ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === 'weeklyAsk'; }).forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('weeklyAsk').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(8).create();
}

function doGet() { return ContentService.createTextOutput('ok'); }   // 中身は何も見せない

function doPost(e) {
  const P = PropertiesService.getScriptProperties();
  if (!e || !e.parameter || e.parameter.k !== P.getProperty('KEY')) return ContentService.createTextOutput('ng');
  const body = JSON.parse(e.postData.contents || '{}');
  const lock = LockService.getScriptLock(); lock.waitLock(25000);
  try {
    if (body.events) (body.events || []).forEach(lineEvent_);          // LINE
    else if (body.webhook_event) chatworkEvent_(body);                  // Chatwork
  } finally { lock.releaseLock(); }
  return ContentService.createTextOutput('ok');
}

/* ---------- 共通 ---------- */
function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k); }
function allowed_() { try { return JSON.parse(prop_('ALLOWED') || '{}'); } catch (e) { return {}; } }
function folder_() { return DriveApp.getFolderById(prop_('FOLDER_ID')); }
function sub_(name) { const f = folder_(), it = f.getFoldersByName(name); return it.hasNext() ? it.next() : f.createFolder(name); }
function putInbox_(msg) { sub_('inbox').createFile(msg.id + '.json', JSON.stringify(msg), 'application/json'); }
function savePhoto_(id, blob) { sub_('photos').createFile(blob.setName(id + '.jpg')); return id; }
function ocr_(blob, id) {
  try {
    const tmp = Drive.Files.insert({ title: 'ocr-' + id, mimeType: 'application/vnd.google-apps.document', parents: [{ id: sub_('ocr-tmp').getId() }] }, blob, { ocr: true, ocrLanguage: 'ja' });
    try { return DocumentApp.openById(tmp.id).getBody().getText(); } finally { DriveApp.getFileById(tmp.id).setTrashed(true); }
  } catch (e) { return ''; }
}
// 返事を作る：最近30分の inbox と、最後に送った質問だけで判断する（突き合わせはアプリ側）
function recentState_() {
  const it = sub_('inbox').getFiles(), since = Date.now() - 30 * 6e4, msgs = [];
  while (it.hasNext()) { const f = it.next(); if (f.getDateCreated().getTime() < since) continue; try { msgs.push(JSON.parse(f.getBlob().getDataAsString('UTF-8'))); } catch (e) { } }
  const st = { chat: { log: [], asked: [] }, receipts: [] };
  const last = prop_('LAST_ASKED'); if (last) Chat.apply(st, [JSON.parse(last)], Core);
  Chat.apply(st, msgs, Core);
  return st;
}
function handle_(msg) {
  const st = recentState_();
  putInbox_(msg);
  const r = Chat.apply(st, [msg], Core);
  return r.replies.length ? r.replies[0].text : '';
}
function register_(id) { return 'まだ登録されていません。経理の方に、この登録コードを伝えてください：' + id; }

/* ---------- LINE ---------- */
function lineEvent_(ev) {
  // 秘書を最初に招待したグループを「秘書のグループ」にする。2つ目以降のグループには入らない（知らない所で使われないように）
  if (ev.type === 'join' && ev.source.type === 'group') {
    const g = prop_('GROUP_ID');
    if (!g) { PropertiesService.getScriptProperties().setProperties({ GROUP_ID: ev.source.groupId, ASK_TO: prop_('ASK_TO') || ev.source.groupId }); return lineReply_(ev.replyToken, '秘書です。このグループに、使ったときのレシートの写真と「何に使ったか」の一言を送ってください。レシートがないときは「タクシー 2,300円 現金 レシートなし」のように文字だけで大丈夫です。'); }
    if (g !== ev.source.groupId) { lineReply_(ev.replyToken, 'このグループでは使えません。'); UrlFetchApp.fetch('https://api.line.me/v2/bot/group/' + ev.source.groupId + '/leave', { method: 'post', headers: { Authorization: 'Bearer ' + prop_('LINE_TOKEN') }, muteHttpExceptions: true }); }
    return;
  }
  if (ev.type !== 'message') return;
  // 送れる人：秘書のグループに入っている人（グループに招待する＝ドライブの共有と同じ考え方）。ALLOWED に書いた人は、その名前で記録
  const who = allowed_()[ev.source.userId] || memberName_(ev.source);
  // グループでは、登録していない人の雑談に毎回返事をしない（「登録」と送ったときだけ答える）
  if (!who) { if (ev.source.type === 'user' || (ev.message.type === 'text' && /^登録$/.test(String(ev.message.text).trim()))) lineReply_(ev.replyToken, register_(ev.source.userId)); return; }
  Logger.log('room: ' + (ev.source.groupId || ev.source.userId));   // ASK_TO に入れる ID（実行数のログで見られる）
  const at = new Date(ev.timestamp).toISOString(), id = 'line_' + ev.message.id;
  let msg = { id: id, at: at, from: who, src: 'line', room: ev.source.groupId || ev.source.userId };
  if (ev.message.type === 'image' || ev.message.type === 'file') {
    // 写真は LINE 側では一定期間で見られなくなるので、届いたその場でドライブに保存する
    const blob = UrlFetchApp.fetch('https://api-data.line.me/v2/bot/message/' + ev.message.id + '/content', { headers: { Authorization: 'Bearer ' + prop_('LINE_TOKEN') } }).getBlob();
    msg.photo = savePhoto_(id, blob); msg.ocr = ocr_(blob, id);
  } else if (ev.message.type === 'text') msg.text = ev.message.text;
  else return;
  const reply = handle_(msg);
  if (reply) lineReply_(ev.replyToken, reply);
}
// グループの人の LINE の表示名（最初に見た名前を覚えておき、表示名を変えても記録の名前は変わらないようにする）
function memberName_(src) {
  const names = JSON.parse(prop_('NAMES') || '{}');
  if (names[src.userId]) return names[src.userId];
  if (src.type !== 'group' || src.groupId !== prop_('GROUP_ID')) return null;
  const r = UrlFetchApp.fetch('https://api.line.me/v2/bot/group/' + src.groupId + '/member/' + src.userId, { headers: { Authorization: 'Bearer ' + prop_('LINE_TOKEN') }, muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) return null;
  const n = JSON.parse(r.getContentText()).displayName || null;
  if (n) { names[src.userId] = n; PropertiesService.getScriptProperties().setProperty('NAMES', JSON.stringify(names)); }
  return n;
}
function lineReply_(token, text) {
  UrlFetchApp.fetch('https://api.line.me/v2/bot/message/reply', { method: 'post', contentType: 'application/json', headers: { Authorization: 'Bearer ' + prop_('LINE_TOKEN') }, payload: JSON.stringify({ replyToken: token, messages: [{ type: 'text', text: text }] }), muteHttpExceptions: true });
}
function linePush_(to, text) {
  UrlFetchApp.fetch('https://api.line.me/v2/bot/message/push', { method: 'post', contentType: 'application/json', headers: { Authorization: 'Bearer ' + prop_('LINE_TOKEN') }, payload: JSON.stringify({ to: to, messages: [{ type: 'text', text: text }] }), muteHttpExceptions: true });
}

/* ---------- Chatwork ---------- */
function chatworkEvent_(body) {
  const ev = body.webhook_event; if (!ev || String(ev.account_id) === prop_('CW_BOT_ID')) return;   // 秘書自身の発言は無視
  const room = ev.room_id, who = allowed_()['cw:' + ev.account_id];
  if (!who) { if (/^登録$/.test(String(ev.body || '').trim())) cwSend_(room, register_('cw:' + ev.account_id)); return; }
  const at = new Date((ev.send_time || ev.update_time) * 1000).toISOString(), id = 'cw_' + ev.message_id;
  const text = String(ev.body || '').replace(/\[download:(\d+)\][^\[]*\[\/download\]/g, '').replace(/\[To:\d+\][^\n]*\n?|\[rp[^\]]*\][^\n]*\n?/g, '').trim();
  const files = (String(ev.body || '').match(/\[download:(\d+)\]/g) || []).map(function (x) { return x.match(/\d+/)[0]; });
  const msgs = [];
  files.forEach(function (fid, i) {
    const info = JSON.parse(UrlFetchApp.fetch('https://api.chatwork.com/v2/rooms/' + room + '/files/' + fid + '?create_download_url=1', { headers: { 'X-ChatWorkToken': prop_('CW_TOKEN') } }).getContentText());
    const blob = UrlFetchApp.fetch(info.download_url).getBlob(), pid = id + '_' + fid;
    msgs.push({ id: pid, at: at, from: who, src: 'chatwork', room: 'cw:' + room, photo: savePhoto_(pid, blob), ocr: ocr_(blob, pid), text: i === 0 ? text : '' });
  });
  if (!msgs.length && text) msgs.push({ id: id, at: at, from: who, src: 'chatwork', room: 'cw:' + room, text: text });
  const replies = msgs.map(handle_).filter(String);
  if (replies.length) cwSend_(room, replies.join('\n'));
}
function cwSend_(room, text) {
  UrlFetchApp.fetch('https://api.chatwork.com/v2/rooms/' + room + '/messages', { method: 'post', headers: { 'X-ChatWorkToken': prop_('CW_TOKEN') }, payload: { body: text }, muteHttpExceptions: true });
}

/* ---------- 毎週：その人にしか分からないことだけ、まとめて聞く ---------- */
function weeklyAsk() {
  const f = folder_().getFilesByName('state.json'); if (!f.hasNext()) return;
  const st = JSON.parse(f.next().getBlob().getDataAsString('UTF-8'));
  // 取り込み前の inbox も足してから数える（もう答えたことを聞き直さない）
  Chat.apply(st, JSON.parse(loadInboxForAsk_()), Core);
  const q = Chat.questions(st, Core.compute(st)); if (!q) return;
  const to = prop_('ASK_TO'); if (!to) return;
  const m = { id: 'ask_' + Date.now(), at: new Date().toISOString(), from: '秘書', type: 'asked', to: '', items: q.items, text: q.text };
  putInbox_(m); PropertiesService.getScriptProperties().setProperty('LAST_ASKED', JSON.stringify(m));
  if (/^cw:/.test(to)) cwSend_(to.slice(3), q.text); else linePush_(to, q.text);
}
function loadInboxForAsk_() {
  const it = sub_('inbox').getFiles(), out = [], since = Date.now() - 30 * 864e5;
  while (it.hasNext()) { const f = it.next(); if (f.getDateCreated().getTime() < since) continue; try { out.push(JSON.parse(f.getBlob().getDataAsString('UTF-8'))); } catch (e) { } }
  return JSON.stringify(out);
}
