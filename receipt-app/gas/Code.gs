/**
 * クレカ・レシート集計：Google ドライブ版（Apps Script）
 *
 * 見られる人 ＝ データのフォルダを共有された人だけ（Google ドライブの共有と同じ）。
 * 置き方は receipt-app/gas/SETUP.md を参照。
 */

/** 最初に1回だけ、スクリプトの持ち主がエディタで実行する。データ用のフォルダを作る。 */
function setup() {
  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty('FOLDER_ID');
  if (id) { Logger.log('もう作ってあります: https://drive.google.com/drive/folders/' + id); return; }
  const f = DriveApp.createFolder('クレカ・レシート集計データ');
  props.setProperty('FOLDER_ID', f.getId());
  Logger.log('フォルダを作りました。見てよい人だけに共有してください: ' + f.getUrl());
}

function doGet() {
  return HtmlService.createHtmlOutputFromFile('index').setTitle('クレカ・レシート集計')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function folder_() {
  const id = PropertiesService.getScriptProperties().getProperty('FOLDER_ID');
  if (!id) throw new Error('まだ準備ができていません（setup を実行してください）');
  try { return DriveApp.getFolderById(id); }
  catch (e) { throw new Error('データのフォルダが共有されていません。持ち主に共有を頼んでください'); }
}
function sub_(name) { const f = folder_(), it = f.getFoldersByName(name); return it.hasNext() ? it.next() : f.createFolder(name); }
function file_(dir, name) { const it = dir.getFilesByName(name); return it.hasNext() ? it.next() : null; }
function read_() { const f = file_(folder_(), 'state.json'); return f ? f.getBlob().getDataAsString('UTF-8') : null; }

function whoami() { return Session.getActiveUser().getEmail() || ''; }
function loadState() { return read_(); }

/**
 * 保存。2人が同時に保存したとき、後の人が前の人の変更を消さないように、
 * 読んだ時の版（rev）と今の版が違えば保存せず、今の中身を返す。
 */
function saveState(json, baseRev) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const cur = read_();
    const curRev = cur ? (JSON.parse(cur).rev || 0) : 0;
    if (curRev !== (baseRev || 0)) return JSON.stringify({ conflict: true, state: cur });
    const st = JSON.parse(json); st.rev = curRev + 1;
    const out = JSON.stringify(st), dir = folder_(), f = file_(dir, 'state.json');
    if (f) f.setContent(out); else dir.createFile('state.json', out, 'application/json');
    backup_(out);
    return JSON.stringify({ rev: st.rev });
  } finally { lock.releaseLock(); }
}

function putPhoto(id, dataUrl) {
  const m = String(dataUrl).match(/^data:(.+?);base64,(.*)$/);
  if (!m) throw new Error('写真の形式が読めません');
  sub_('photos').createFile(Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], id + '.jpg'));
  return true;
}
function getPhoto(id) {
  const f = file_(sub_('photos'), id + '.jpg'); if (!f) return null;
  const b = f.getBlob(); return 'data:' + b.getContentType() + ';base64,' + Utilities.base64Encode(b.getBytes());
}
// ゴミ箱を空にしたとき：写真はドライブのゴミ箱へ（ドライブ側で30日後に消える）
function dropPhotos(ids) { const d = sub_('photos'); ids.forEach(function (id) { const f = file_(d, id + '.jpg'); if (f) f.setTrashed(true); }); return true; }

/**
 * チャットの受け口（gas-chat フォルダの別プログラム）が inbox に置いた1通ずつのファイルを返す。
 * 取り込んだかどうかはアプリ側が state.chat.log の id で見る（同じものは2回入らない）。ファイルは消さない。
 * 30日より古いものは、もう取り込み済みのはずなので読まない（速さのため）。
 */
function loadInbox() {
  const it = sub_('inbox').getFiles(), out = [], since = Date.now() - 30 * 864e5;
  while (it.hasNext()) { const f = it.next(); if (f.getDateCreated().getTime() < since) continue; try { out.push(JSON.parse(f.getBlob().getDataAsString('UTF-8'))); } catch (e) { } }
  return JSON.stringify(out);
}

/**
 * 1日1回の控え：その日に最初に保存したときの中身を backups/state-YYYY-MM-DD.json に残す。
 * 誤操作で中身が壊れても、前の日の状態に戻せる。（控えは消さない。容量が気になったら手で整理）
 */
function backup_(json) {
  const day = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd');
  const dir = sub_('backups'), name = 'state-' + day + '.json';
  if (!file_(dir, name)) dir.createFile(name, json, 'application/json');
}

/**
 * 写真の文字を読む（ドライブの文字認識を使う。外部のAIには送らない）。
 * 必要なもの：エディタの「サービス」で Drive API（v2）を追加しておくこと（appsscript.json に記載済み）。
 * 一時的に Google ドキュメントを作って文字を取り出し、すぐゴミ箱へ移す。
 * ※まだ実物の Google 環境では試していない。
 */
function ocrPhoto(id) {
  const f = file_(sub_('photos'), id + '.jpg'); if (!f) return '';
  const tmp = Drive.Files.insert({ title: 'ocr-' + id, mimeType: 'application/vnd.google-apps.document', parents: [{ id: sub_('ocr-tmp').getId() }] },
    f.getBlob(), { ocr: true, ocrLanguage: 'ja' });
  try { return DocumentApp.openById(tmp.id).getBody().getText(); }
  finally { DriveApp.getFileById(tmp.id).setTrashed(true); }
}

/**
 * 毎朝のお知らせ：「これ何？」が残っていたら、持ち主にメールで知らせる。
 * （Ramp が、レシートが足りないとその人にSMSで知らせる仕組みをまねた。メールは Google の中だけで送る）
 * 使い方：エディタで setupDaily を1回実行する。※まだ本物の Google の環境では試していない。
 */
function setupDaily() {
  ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === 'dailyDigest'; }).forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('dailyDigest').timeBased().everyDays(1).atHour(7).create();
}
function dailyDigest() {
  const txt = read_(); if (!txt) return;
  const o = JSON.parse(txt).open || {};
  if (!o.whatIs && !o.lack) return;
  const url = ScriptApp.getService().getUrl();
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), '［経理］答えが必要なものが ' + (o.whatIs || 0) + ' 件あります',
    '「これ何？」：' + (o.whatIs || 0) + ' 件\nそろっていないもの（内容・証拠など）がある取引：' + (o.lack || 0) + ' 件\n\n開く：' + url + '\n（数は ' + String(o.at || '').slice(0, 16).replace('T', ' ') + ' 時点）');
}
