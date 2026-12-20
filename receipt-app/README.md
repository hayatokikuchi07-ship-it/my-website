# クレカ・レシート集計（モジュール①）

- `index.html` / `app.js`：画面
- `core.js`：計算（照合・重複・現金判定・取引一覧）。AI は使わない。同じ入力なら同じ結果になる
- `store.js`：保存先。ここだけ差し替えると保存先が変わる（今：ブラウザ内 / Apps Script 上なら Google ドライブ）
- `gas/`：Google ドライブ版（Apps Script）。`node build.js` で `gas/index.html` を作る。**未検証**
- `demo.js`：別のエージェントが作った架空データ（デモ用）
- `test/score.js`：ダミーデータの正解表で採点する。`node test/score.js <dummyフォルダ>`
- `test/ui.js`：画面の確認（Playwright）
