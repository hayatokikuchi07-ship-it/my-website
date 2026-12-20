# クレカ・レシート集計（モジュール①）

- `index.html` / `app.js`：画面
- `core.js`：計算（照合・重複・現金判定・税率ごとの金額・取引一覧・会計ソフト用の書き出し）。AI は使わない。同じ入力なら同じ結果になる
  - 会計ソフトの列の名前・税区分の名前は `FORMATS` / `TAXNAME` の1か所だけ。**仮**（先方のソフトで1回試して直す）
- `store.js`：保存先。ここだけ差し替えると保存先が変わる（今：ブラウザ内 / Apps Script 上なら Google ドライブ）
- `gas/`：Google ドライブ版（Apps Script）。`node build.js` で `gas/index.html` を作る。毎日の控え・写真の文字読み取り（ドライブの OCR）付き。**模擬環境でのみ確認、本物では未確認**
- `demo.js`：別のエージェントが作った架空データ（デモ用）
- `QUESTIONS.md`：先方（と顧問）に確認すること。答えが来たら、どこを直すかも書いてある
- `test/score.js`：ダミーデータの正解表で採点する。`node test/score.js <dummyフォルダ>`
- `test/ui.js` `test/flow.js` `test/features.js`：画面の確認（Playwright）
- `test/gas.js`：Google ドライブ版を、Apps Script をまねた環境で動かす
