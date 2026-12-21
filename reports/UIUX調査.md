# UI/UX調査：経理まわりのツールが「使われなくなる理由」と「使われ続ける仕組み」

調査日：2026-12-21
調べ方：Web検索（日本語と英語）。このセッションでは ramp.com と hrmos.co の本文を開けなかった（ネットワーク制限）ため、この2サイトは検索結果の抜粋をもとにしている。
「要確認」と書いた項目は、出典が二次情報か販売会社の主張のもの。

---

## 1. 事実（出典つき）

### 1-1. 失敗・定着しなかった事例とその原因

| # | 事例・データ | 具体的な原因 | 出典 |
|---|---|---|---|
| F1 | 経費精算システムが現場に定着しない | 契約した時点を「導入完了」と考えてしまう。会計ソフト・社内規程・承認ルートとの調整が足りない | https://www.issoh.co.jp/column/details/15629/ |
| F2 | 経費精算システム選びの5つの失敗パターン | 機能表と価格だけで選び、実際のデータで試していない。導入後も差し戻しや手作業での転記が残る | https://bakuraku.jp/resources/how-to/expense_system_failure_patterns/ |
| F3 | 社員が経費精算をしない | 領収書の管理、規程との照合、差し戻し対応といった申請する側の負担が残っている | https://hrmos.co/keihi/column/expense-not-submitted/ |
| F4 | 会社員1000人の調査（Sansan、2024年） | 7割以上が精算や領収書の管理を面倒と感じている。約半数が「本来の業務の妨げになっている」と回答 | https://it.impress.co.jp/articles/-/26706 （検索結果の抜粋） |
| F5 | タクシー代の精算 | 55.5%が「面倒だから・失くしたから」と申請をあきらめて自腹を切った経験がある。紙に貼って提出する方式が面倒さの原因 | https://mynavi-agent.jp/dainishinsotsu/canvas/2020/02/post-296.html |
| F6 | kintoneが形だけになる | 基幹システムなどにも入力しているのに、kintoneにも転記させる（二重入力）。目的が伝わっていない。一度に全部の業務を移そうとする | https://aurant-technologies.com/blog/kintone-implementation-failure-success-deep-dive-roadmap-323/ |
| F7 | kintone：Excelの表をそのまま移した | 現場からは「入力先が変わっただけ」に見え、入力の手間が減らない | https://funnel-ai.jp/media/kintone-crm-failure-patterns/ |
| F8 | kintone：前のシステムを真似て作った（大英産業） | 現場から「これなら前の方がマシ」と反発が出た。現場の話を聞いて作り直した | https://ascii.jp/elem/000/004/352/4352760/ |
| F9 | SAP Concur への不満 | 画面が分かりにくく、覚えるのが大変。領収書のアップロードが遅い。スマホでできることがWebより少ない。スマホとWebで表示される状態が違う。1件ずつ同じ項目を入力させる。「1回の報告に3時間以上かかる」 | https://www.g2.com/products/sap-concur/reviews / https://community.concur.com/t5/Concur-Expense/Concur-is-an-abomination/td-p/51986 |
| F10 | Concur：運営側の説明 | 不満の多くは、会社の管理者が設定した厳しいルールから来ている | 同上（community.concur.com） |
| F11 | freee の評価 | 経理経験者からは「用語や勘定科目が独特で分かりにくい」「機能ごとに画面の操作感が違う」。簿記を知らない人からは「直感的で使いやすい」 | https://boxil.jp/service/581/reviews/47221/ / https://minhyo.jp/freee |
| F12 | 現場作業員向けアプリ | 机に座って使う前提で設計されている（明るい場所・素手・安定した通信）。紙の運用が並行して残ると、入力しても誰の役にも立たない場所になる | https://www.mangoapps.com/articles/why-technicians-work-around-field-service-software |
| F13 | 現場向けアプリ（Deloitte、2019年） | モバイルで働く人の40%が「技術に慣れていない」という理由で、会社支給のアプリを使っていない（要確認：孫引き） | https://www.supplychainbrain.com/technology/blog/15870476/the-price-of-poor-workforce-engagement-with-mobile-apps |
| F14 | 技術者1,100人の組織 | 現場の人が使いにくいと感じ、モバイルへの投資が無駄になった。対策は、設計の最初から現場の人を入れること | https://insights.samsung.com/?p=10471 |
| F15 | 通知を切られる | 米国の成人の47%が「通知が多すぎる」と回答。しつこいと39%が通知を全部切り、8%がアプリを消す（YouGov、2021年） | https://yougov.com/en-us/articles/36287-how-consumers-feel-about-push-notifications-2021 |
| F16 | 通知の許容量 | 90%の人は週1回までなら通知を切らない（Localytics調べ） | https://www.fastcompany.com/90399157/people-really-really-hate-push-notifications |

### 1-2. うまくいっている仕組み

| # | 製品 | 仕組み | 出典 |
|---|---|---|---|
| S1 | Ramp | 領収書の写真をSMSで送るだけで、カード明細と自動で照合する。カードを使うとSMSで「領収書をください」と届き、写真を返信するだけ。添えた文がそのままメモになる。領収書がない場合は「OOPS」と返す | https://support.ramp.com/hc/en-us/articles/360042588454-Submitting-Receipts-and-Memos |
| S2 | Ramp | 自社の発表では「1件15秒未満で完了」「70%以上の領収書が24時間以内に照合される」。同時に「自動化しても、領収書を出さない人はいる」とも書いている | https://ramp.com/blog/how-ramp-users-finish-expenses-in-15-seconds / https://ramp.com/blog/ramp-receipt-automation |
| S3 | Brex | カードを使って**数分後**、記憶が新しいうちにSMSで聞く。メモの案をAIが先に作り、本人は確認するだけ。**必要なときだけ連絡し、それ以外は黙っている**。古い設定では2〜7日後に通知し、未提出分は週1回メールでまとめて知らせる | https://www.brex.com/journal/articles/brex-assistant / https://www.brex.com/support/brex-notifications |
| S4 | Expensify | 受け取った領収書メールを receipts@expensify.com に転送するだけで読み取る。カード明細とは、明細より先に領収書を出しても自動でつながる。7日たっても対応する明細がなければ「現金払い」に切り替えられる | https://community.expensify.com/discussion/5836/how-to-email-receipts-to-expensify |
| S5 | バクラク | Slackで通知し、Slackの中で承認・差し戻しができる。撮影するとAIが入力を埋める。複数枚をまとめて撮影できる | https://bakuraku.jp/workflow/function/slack/ |
| S6 | TOKIUM | 申請する人は「撮影してポストに入れる」だけ。原本の回収・照合・保管は会社側（サービス側）がやる。データ化は2人が別々に入力して一致したものだけ採用（精度99%以上と主張） | https://www.issoh.co.jp/column/details/21415/ |
| S7 | freee × LINE | LINEのグループを事業所とつなげられる（1グループにつき1事業所） | https://support.freee.co.jp/hc/ja/articles/24439979337625 |
| S8 | LINE の普及 | 国内で月1回以上使う人が1億を超えた（2025年12月時点） | https://www.lycorp.co.jp/ja/news/release/020058/ |
| S9 | 初期設定の力 | 何も選ばなかったときの設定（初期設定）で、人の選択は大きく変わる（臓器提供の研究、Johnson & Goldstein、Science 2003） | https://pubmed.ncbi.nlm.nih.gov/15614141/ |
| S10 | ゲーム化（ランキングなど） | 事例はあるが、効果が続くという確かな証拠は少ない。「万能薬ではない」という意見もある | https://dt.com/blog/motivating-traveler-compliance-how-gamification-and-rewards-work-hand-in-hand |

### 1-3. デザインの数値基準

| 項目 | 数値 | 出典 |
|---|---|---|
| タップする場所の大きさ（iOS） | 最低 44×44pt | https://developer.apple.com/design/tips |
| タップする場所の大きさ（Android） | 最低 48×48dp（約9mm）。隣のボタンとは8dp以上あける | https://support.google.com/accessibility/android/answer/7101858 / https://material.io/design/layout/applying-density.html |
| タップする場所の大きさ（WCAG 2.2） | AA：24×24 CSS px。より厳しいAAA：44×44 | https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum |
| 本文の文字（iOS） | 標準 17pt、最小 11pt（要確認：Appleの資料の転載から確認） | https://unpkg.com/apple-hig-mcp@1.1.3/content/accessibility.md |
| 本文の文字（Android） | 最小 12sp。利用者が文字を拡大できるよう sp 単位を使う | https://developer.android.com/design/ui/mobile/guides/foundations/accessibility |
| 本文の文字（デジタル庁デザインシステム） | 本文は16px以上。14pxは補助的な用途に限る。書体は Noto Sans JP（要確認：転載から確認） | https://open-design.ai/design-system-assets/locales/ja/DESIGN-japan-dads.md |
| 行の高さ（デジタル庁） | 本文は文字サイズの150%以上 | https://www.digital.go.jp/assets/contents/node/basic_page/field_ref_resources/79b783f4-5265-4044-a374-f8f6ccd6e5da/d3abed7f/20260806_meeting_How-to-use-DADS_outline_04.pdf |
| 入力欄の文字（iOS Safari） | 16px未満だと入力時に画面が勝手に拡大される | https://css-tricks.com/?p=339455 |
| 文字と背景の明るさの差 | 通常の文字は4.5:1以上、大きな文字は3:1以上（WCAG 1.4.3。今回の検索結果では本文を確認できず、一般に知られた基準として記載） | https://www.w3.org/WAI/WCAG22/quickref/#contrast-minimum |
| 高齢の利用者 | 文字を拡大できるようにする。ボタンが小さいと押しにくい。ただし大きすぎると逆に読みにくくなる | https://www.nngroup.com/articles/usability-seniors-improvements/ / https://pmc.ncbi.nlm.nih.gov/articles/PMC9376262/ |
| エラーメッセージ | 分かりやすい言葉で、何が起きたか・どう直すかを短く書く。利用者を責めない | https://www.nngroup.com/articles/error-message-guidelines/ |
| 中身が空の画面 | 空である理由を1行で書き、そこから次の操作ができるボタンを置く | https://nngroup.com/articles/empty-state-interface-design |
| カメラを直接起動する | `<input type="file" accept="image/*" capture="environment">`。ただし端末によっては選択画面が出る | https://developer.mozilla.org/en-US/docs/Web/HTML/Attributes/capture |

---

## 2. NG（避けること）チェックリスト

事実から言えること。（ ）内は根拠にした事実の番号。

- [ ] **二重入力をさせる**：同じ情報を2か所に入れさせない（F6, F7, F12）
- [ ] **紙やExcelの運用を並行して残す**：残すと、新しい仕組みが「入れても無駄な場所」になる（F12）
- [ ] **前のやり方（Excel表など）をそのまま画面にする**（F7, F8）
- [ ] **1件ずつ同じ項目を入力させる**：取引先・科目・理由などを毎回打たせない（F9）
- [ ] **スマホでできないことがある**：スマホとPCで表示される状態が食い違う（F9）
- [ ] **独自の用語や画面ごとに違う操作感**（F11）
- [ ] **細かいルールで差し戻す**：厳しすぎる確認ルールが不満の大半を生む（F3, F10）
- [ ] **毎日の通知やしつこい催促**：週2回以上は通知を切られやすい（F15, F16）
- [ ] **一度に全部の業務を移す**（F6）
- [ ] **実データで試さずに完成とする**（F2）
- [ ] **薄い灰色の小さな文字、16px未満の入力欄、44px未満のボタン**（1-3の表）
- [ ] **ランキングや罰則で動かそうとする**：効果の証拠が弱い（S10）

---

## 3. 採用すること（具体的な数値）

| 項目 | 採用する値 | 根拠 |
|---|---|---|
| 本文の文字 | **16px**（金額は18〜20pxで太字） | デジタル庁（16px以上）、iOS（17pt） |
| 注記・補足の文字 | 最小**14px**。12px以下は使わない | デジタル庁、Android（12sp未満は不可） |
| 入力欄の文字 | **16px以上**（iOSの勝手な拡大を防ぐ） | css-tricks |
| 行の高さ | 本文 **1.7**（最低1.5） | デジタル庁（150%以上） |
| ボタンの高さ | 主なボタンは**高さ48px以上・横幅いっぱい**。そのほかのボタンも44×44px以上。ボタン同士は8px以上あける | Apple、Material |
| 文字と背景の明るさの差 | 本文は**4.5:1以上**（目安は #333 の文字を白の背景に） | WCAG |
| 書体 | 端末に入っている書体（ヒラギノ / Noto Sans JP / Meiryo）を使い、Webフォントは読み込まない（電波が弱い山の上を想定） | デジタル庁＋自分の判断 |
| 金額 | `12,345円`（3桁ごとにカンマ、数字は半角、「円」は後ろ）。数字の幅をそろえる（tabular-nums）。一覧では右寄せ | 一般的な慣習（公的な出典は見つからず） |
| 日付 | 画面には `12/21(月)` のように表示し、保存は `2026-12-21`。和暦は使わない | 自分の案（公的な出典は見つからず） |
| 領収書の提出 | **起動から2タップで撮影 → 一言 → 送信**（3回の操作以内） | Ramp・Brexの「写真1枚＋一言」 |
| 催促 | **週1回まとめて**。急ぎのときだけ個別に送る | Localytics（週1回なら90%が許容）、Brex |
| 空の画面 | 「今月の未提出はありません」と1行で書き、次の操作ボタンを置く | NN/g |
| エラー | 「何が起きたか＋どう直すか」を1〜2行で書く。赤い色だけで伝えず、アイコンと文字も付ける | NN/g、Adobe |

---

## 4. このアプリへの当てはめ（※ここから下はすべて私の案）

### 4-1. 利用者ごとに画面を分ける

| 利用者 | 主な操作 | 画面の方針 |
|---|---|---|
| 現場のスタッフ | 領収書を撮る、「これ何？」に答える | ホームには**大きなボタン2つだけ**（「領収書を撮る」「質問に答える（3件）」）。ほかのメニューは見せない |
| 社長 | 支払いの承認、税金の予定を見る | ホームの一番上に**「あなたの対応待ち：N件」**。中身はカード形式で、1件ずつ「承認」「保留」 |
| ディレクター | 月1回のCSV取り込み、確認 | PCで使う前提。表の形で、手順を順番に案内する画面（①取り込む → ②照合 → ③未解決のもの） |

### 4-2. 領収書を撮ってもらう仕組み

1. **撮影の画面を最初に出す**：アプリを開くとカメラが起動する（`capture="environment"`）。撮ったら「何に使った？」の一言欄が出る。**よく使う言葉をボタンで出す**（「ガソリン」「食材」「備品」など、その人が過去に入れたもの上位5つ）→ 送信。目標は**10秒以内**。
2. **一言を書かなくても送れる**：あとで「これ何？」の質問として本人に戻ってくる。完璧に入力させないと送れない仕組みは作らない（F3）。
3. **まとめて撮れる**：レシートを数枚並べて続けて撮影できるようにする（バクラクの真似）。
4. **領収書の写真が先、カード明細が後でもよい**：月1回のCSVを取り込んだときに、自動で照合する（Expensifyの真似）。
5. **「これ何？」の質問**：1画面に1問。答えの候補を3〜4個ボタンで出し、「分からない」も選べるようにする（RampのOOPSに相当）。
6. **催促の通知**：週1回（例：月曜の朝）に「未提出N件」とだけ送る。罰則やランキングはやらない。

### 4-3. 「いつも使っている場所」に近づける

| 案 | 中身 | 判断 |
|---|---|---|
| A. ホーム画面に追加（PWA） | アプリのアイコンをホーム画面に置き、1タップで撮影 | **最初に採用**。今の作り方（素のJavaScript）で実現できる |
| B. LINEで写真を送る | LINE公式アカウントに写真と一言を送る → 取引一覧に追加 | **効果が最も大きいと予想**（国内1億人が使用：S8、Rampと同じ型：S1）。ただしLINE公式アカウントの開設、Messaging APIの設定、サーバーが必要になる。社長への確認が必要 |
| C. Googleドライブのフォルダに入れる | スマホの写真から共有 →「ドライブ」→ 決まったフォルダ | 導入の手間はほぼゼロ。ただし一言が付かない |
| D. メールで転送 | 電子領収書（Amazonなど）を決まったアドレスに転送 | ネットで買ったものの分だけ有効 |

**提案**：まずA＋C（今の仕組みで作れる）。実際の運用で「アプリを開いてくれない」と分かったら、Bを社長に提案する。

### 4-4. 「半年後に使われなくなった」理由の想定と対策

| 想定される失敗 | 対策 |
|---|---|
| 現場の人がアプリを開かず、レシートを財布に溜める | 撮影まで2タップにする、週1回の催促、LINEで送れる案を用意しておく |
| 紙の提出も受け付け続けて、どちらも中途半端になる | 開始日を決めて「紙は受け取らない」を社長から伝えてもらう（F12） |
| 社長が承認を溜める | 承認は1件ずつのカード形式で、ホームの一番上に表示。毎月の締め日の3日前にだけ通知する |
| ディレクターがCSVの取り込みで迷う | 手順を順番に案内する画面にする。エラーは「どの行の何が問題か＋どう直すか」で表示 |
| 確認ルールを増やしすぎて差し戻しが増える | 判断は設定で決める（CLAUDE.mdの決まり）。初期設定はゆるめにする |
| 山の上で電波が弱く、送信に失敗する | 端末に一時保存して、電波が戻ったら自動で送る。「送信待ち N件」と表示する |
| 文字が小さくて読めない | 本文16px、ブラウザの文字拡大に合わせて崩れないようにする（単位はrem） |

### 4-5. 確認が必要なこと（依頼者向け）

- 現場の人が普段LINEで会社の連絡を受けているか（受けているなら、4-3のBの効果が大きい）
- 現場の人のスマホがiPhoneかAndroidか、会社のアカウントを使っているか
- 「紙の領収書を受け取らない」と社長が言えるか（言えないと、二重運用になる危険が残る）
