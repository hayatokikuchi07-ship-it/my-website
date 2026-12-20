// index.html の <script src> を中に埋め込んだ1ファイル版を作る（Apps Script 用・配布用）
const fs = require('fs'), path = require('path');
const dir = __dirname, out = process.argv[2] || path.join(dir, 'gas/index.html');
let html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
html = html.replace(/<script src="([^"]+)"><\/script>/g, (_, f) => f === 'demo.js' ? '' : fs.existsSync(path.join(dir, f)) ? `<script>\n${fs.readFileSync(path.join(dir, f), 'utf8').replace(/<\/script/gi, '<\\/script')}\n</script>` : '');
fs.writeFileSync(out, html); console.log('wrote', out, html.length);
