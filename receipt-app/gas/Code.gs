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
