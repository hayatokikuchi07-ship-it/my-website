// index.html の <script src> を中に埋め込んだ1ファイル版を作る（Apps Script 用・配布用）
const fs = require('fs'), path = require('path');
const dir = __dirname, out = process.argv[2] || path.join(dir, 'gas/index.html');
let html = fs.readFileSync(path.join(dir, process.argv[3] || 'index.html'), 'utf8');
html = html.replace(/<script src="([^"]+)"><\/script>/g, (_, f) => /^demo/.test(f) ? '' : fs.existsSync(path.join(dir, f)) ? `<script>\n${fs.readFileSync(path.join(dir, f), 'utf8').replace(/<\/script/gi, '<\\/script')}\n</script>` : '');
fs.writeFileSync(out, html); console.log('wrote', out, html.length);
// チャットの受け口（Apps Script の別プロジェクト）用：計算の中身を1つの .gs にまとめる
if (!process.argv[2] && !process.argv[3]) {
  const lib = ['core.js', 'mod/chat.js'].map(f => `// ---- ${f}（build.js が自動で作る。直接直さない）----\n` + fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  fs.writeFileSync(path.join(dir, 'gas-chat/lib.gs'), lib); console.log('wrote gas-chat/lib.gs', lib.length);
}
