/**
 * Google ドライブ版（Apps Script）。未検証：実際の Google アカウントでの動作確認はまだ。
 * 置き方：
 *  1. Google ドライブにフォルダを1つ作り、見てよい人だけに共有する（ドライブの共有と同じ）。
 *  2. script.google.com で新しいプロジェクトを作り、このファイルと index.html（build.js で作る）を入れる。
 *  3. スクリプトのプロパティ FOLDER_ID に、そのフォルダの ID を入れる。
 *  4. デプロイ → ウェブアプリ → 「実行するユーザー：アクセスしているユーザー」
 *     「アクセスできるユーザー：Google アカウントを持つ全員」。
 *     → フォルダを共有された人だけが読み書きできる（共有されていない人は開いてもデータに届かない）。
 */
function doGet() {
  return HtmlService.createHtmlOutputFromFile('index').setTitle('クレカ・レシート集計')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}
function folder_() { return DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('FOLDER_ID')); }
function sub_(name) { const f = folder_(), it = f.getFoldersByName(name); return it.hasNext() ? it.next() : f.createFolder(name); }
function file_(dir, name) { const it = dir.getFilesByName(name); return it.hasNext() ? it.next() : null; }

function loadState() { const f = file_(folder_(), 'state.json'); return f ? f.getBlob().getDataAsString('UTF-8') : null; }
function saveState(json) {
  const dir = folder_(), f = file_(dir, 'state.json');
  if (f) f.setContent(json); else dir.createFile('state.json', json, 'application/json');
  return true;
}
function putPhoto(id, dataUrl) {
  const m = dataUrl.match(/^data:(.+?);base64,(.*)$/);
  sub_('photos').createFile(Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], id + '.jpg'));
  return true;
}
function getPhoto(id) {
  const f = file_(sub_('photos'), id + '.jpg'); if (!f) return null;
  const b = f.getBlob(); return 'data:' + b.getContentType() + ';base64,' + Utilities.base64Encode(b.getBytes());
}
function dropPhotos(ids) { const d = sub_('photos'); ids.forEach(function (id) { const f = file_(d, id + '.jpg'); if (f) f.setTrashed(true); }); return true; }
