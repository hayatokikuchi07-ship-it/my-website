# 明細をリアルタイムに出せる事業用カード（日本・2026年12月時点）

> 調べ方：Web検索の結果（要約つき）から集めた。freee・マネーフォワード・UPSIDER の公式サイト（www.freee.co.jp / biz.moneyforward.com / corp.up-sider.com）は、この作業環境のネットワーク制限で**本文を直接開けなかった**。そのため、公式ページの内容は検索結果の抜粋に頼っている。申し込みの前に、公式ページで必ず確かめ直すこと。
> 「推測」と書いたものは調べた事実ではなく、私の推測。

## 比較表（事実のみ。空欄 = 確認できず）

| カード | 個人事業主 | 年会費 | 明細の速さ | 通知（金額・店名） | 外への出し方 | 領収書の写真 |
|---|---|---|---|---|---|---|
| freeeカード Unlimited | **不可（法人のみ）** ※出典どうしで食い違いあり | | freee会計に「数秒」で反映 | アプリのプッシュ通知に店名・金額。メール・Slack（DM／チャンネル）にも通知 | freee会計と自動同期 | |
| マネーフォワード ビジネスカード | **可（本人確認だけでWeb申込）** | 無料（1年間使わないと1,000円+税） | MFクラウド確定申告にリアルタイムで反映 | Slackにリアルタイム通知（決済完了・失敗・高額決済など） | MFクラウドと連携 | |
| UPSIDER | **不可（法人のみ）** | 無料 | | | MF・freeeとAPI連携。**MCPサーバー（APIキー方式）** | |
| paild | 確認できず（法人カードとして紹介） | | 「利用明細の即時反映」（第三者サイト） | | MFクラウド会計とAPI連携（2021年〜） | |
| バクラクビジネスカード | 不可とする記事あり（未確定） | 無料 | | | | スマホアプリで提出し、明細と自動で照合 |
| 三井住友カード ビジネスオーナーズ | 可 | 一般カードは永年無料 | | | 経費精算システムへ明細データ連携（記載あり） | |
| freeeセゾンプラチナ・ビジネス（AMEX） | 可（セゾンは個人事業主向けを案内） | | | | freee会計に取り込み可 | |

## Which cards have a public API or webhook a self-built app can use?

### Takeaway
今回調べた中で、自作アプリが**直接**明細を取りに行ける仕組みを公開しているのは **UPSIDER（MCPサーバー／APIキー）だけ**だった。ただしUPSIDERは法人しか申し込めない。ほかのカードは、明細をまず freee／マネーフォワードの会計ソフトに流す形で、そこから先は会計ソフト側の連携になる。

### Cited Findings
- UPSIDERは、法人カードとして国内初のMCPサーバーをβ版で出すと、2026年10月28日に発表した。AIエージェントから利用明細を見る・集計する・証憑とひも付ける、ができる。最初は一部の利用企業だけで、今後すべての利用企業に広げる予定 — [paymentnavi](https://paymentnavi.com/?p=184361)
- UPSIDERの開発者ページには `card_list` と `transaction_search` というツールがある。`npx @upsider/mcp-server` で入れて、APIキーで認証する。環境変数 `UPSIDER_SANDBOX` は最初からオン（本番で使うときは変える） — [UPSIDER Developers](https://corp.up-sider.com/developers/mcp)（検索結果の抜粋。本文は開けず）
- UPSIDERは、マネーフォワード クラウド会計／クラウド会計Plusとカード利用データの連携を始めている — [voix.jp](https://voix.jp/biz/?p=37225)。freee会計ともAPI連携している — [paymentnavi](https://paymentnavi.com/paymentnews/146482.html)
- paildは2021年5月10日から、マネーフォワード クラウド会計とAPI連携している — [MFクラウド会計 お知らせ](https://biz.moneyforward.com/support/account/news/new-feature/20210510-2.html)、[paymentnavi](https://paymentnavi.com/?p=105859)
- freeeカード Unlimitedの明細は、アクティベーションのときに口座が作られ、freee会計へ自動で同期される — [freee ヘルプ](https://support.freee.co.jp/hc/ja/articles/4415358038425)
- freee会計と連携（同期）できるクレジットカードの一覧が公開されている — [freee ヘルプ](https://support.freee.co.jp/hc/ja/articles/23682111519385)
- paild・バクラク・三井住友・セゾンについて、**公開APIやwebhookの記載は見つからなかった** — 上の各検索結果より

### Inferences
- 推測：カードを特定の1社に固定しないなら、自作アプリでいちばん確実なのは「カード → freee会計（またはMFクラウド）が自動で取得 → 会計ソフトのAPIで自作アプリへ」という2段の流れ。カードごとに個別対応するより、会計ソフトのAPIを1か所つなぐほうが作るのが楽。（freee会計の公開APIの中身は、今回の調査範囲外）
- 推測：Slack通知（freee・MF）を、自作アプリ用の「速報」として受け取る使い方もできる。ただしSlackが届かないと漏れる、という点はメール通知と同じ弱みがある。最後の突き合わせは、会計ソフトの同期データで行うのが安全。

### Gaps
- UPSIDERに、MCPのほかに通常のREST APIやwebhookがあるか。MCPの一般提供がいつになるか。
- paild・バクラクに開発者向けAPIがあるか（公式ドキュメントが見つからなかった）。
- freee会計の公開APIで、カード明細（未仕訳の取引）がどこまで取れるか。

## Do transaction notifications include amount and merchant name immediately?

### Takeaway
freeeカード Unlimitedのプッシュ通知には、**店名と金額が入ることを公式に確認できた**。マネーフォワード ビジネスカードはSlackにリアルタイムで通知されるが、通知に入る項目そのものは確認できなかった。

### Cited Findings
- freeeカード Unlimitedのプッシュ通知（freee経費精算アプリ）は、決済したときに届く。中身は「利用店舗名」「利用金額」と明細の情報で、タップすると明細の画面に飛ぶ — [freee ヘルプ Android](https://support.freee.co.jp/hc/ja/articles/58081939250713)、[freee ヘルプ iOS](https://support.freee.co.jp/hc/ja/articles/58081910275737)
- freeeはメール通知もほぼリアルタイムで送り、決済できなかったときも通知する。管理者・経理担当はすべてのカード、一般のユーザーは自分のカードの通知を受け取る — [freee 通知設定](https://support.freee.co.jp/hc/ja/articles/32689222129689)
- freeeは、Slackチャンネルへの決済通知も出している。管理者が送り先のチャンネル（最大100）、対象のカード、通知の種類を決める。DMの通知とは別の設定 — [freee ヘルプ](https://support.freee.co.jp/hc/ja/articles/33163266840217)、[プレスリリース](https://digitalpr.jp/r/89854)
- マネーフォワード ビジネスカードは、Slackと連携すると、決済の完了・失敗・高額決済・ウォレット残高の不足などを「リアルタイムに」通知する。管理者がWeb版で連携しておく必要があり、Slackのアカウントがない人には届かない — [MF 使い方ガイド](https://biz.moneyforward.com/support/biz-pay/guide/setting-guide/g121.html)、[MF お知らせ](https://biz.moneyforward.com/support/biz-pay/news/new-feature/20250219.html)
- マネーフォワード ビジネスカードは、確定した明細に返金が出たときも通知するようになった — [MF お知らせ](https://biz.moneyforward.com/support/biz-pay/?p=13128)

### Inferences
- 推測：通常の銀行系カード（三井住友・セゾンなど）の利用通知は「利用がありました」程度のことが多い、と依頼者は話している。今回、それを公式資料で確かめることはできなかった。

### Gaps
- MFのSlack通知と、freeeのSlackチャンネル通知に、どの項目（店名・金額）が入るか。
- 三井住友・セゾン・UPSIDER・paild・バクラクの通知の中身。

## Eligibility: 個人事業主OK? 設立直後OK? annual fee?

### Takeaway
**個人事業主がはっきり申し込めて、明細もリアルタイムで反映されるのは、マネーフォワード ビジネスカード**。freeeカード Unlimited・UPSIDERは法人だけ。山小屋が個人事業主なら、まずMFビジネスカードが候補になる。

### Cited Findings
- freeeのヘルプには「freeeカード Unlimitedは法人限定クレジットカードのため、個人事業主様はお申し込みいただけません」とある — [freee ヘルプ](https://support.freee.co.jp/hc/ja/articles/58081910275737)（検索の要約による）。**一方で**、freeeのカードのページの見出しは「個人事業主でも、会社設立直後でも、」となっている — [freee card](https://www.freee.co.jp/card)。**食い違っているので、公式で確かめる必要がある**
- マネーフォワード ビジネスカードは、個人事業主なら本人確認だけでWebから申し込める。年会費は無料だが、2年目以降に直前の1年間で一度も支払いがなければ1,000円+税がかかる — [MF 個人事業主向け](https://biz.moneyforward.com/biz-pay/topics/2813/)、[MF 年会費](https://biz.moneyforward.com/biz-pay/topics/7229/)
- マネーフォワード ビジネスカードは、バーチャルカードなら2枚目以降も無料。リアルカードの2枚目以降は発行手数料900円+税 — 同上の検索結果
- マネーフォワード ビジネスカードの明細は、マネーフォワード クラウド確定申告に「リアルタイムに反映」される — [MF 使い方ガイド](https://biz.moneyforward.com/support/biz-pay/?p=4628)
- UPSIDERは「法人のみ（個人事業主は不可）」。年会費は無料で、利用枠は最大10億円（実際の枠は審査で決まる） — [voix.jp](https://voix.jp/business-cards/upsider/sole-proprietor/)、[onamae.com](https://www.onamae.com/business/product/38977/)（比較サイト。公式ではない）
- バクラクビジネスカードは年会費無料。個人事業主は申し込めないとする記事がある — [kabutan](https://kabutan.jp/hikaku/credit_bakuraku/)（比較サイト）
- 三井住友カード ビジネスオーナーズは、一般カードが年会費永年無料で、登記簿謄本や決算書を出さなくてよい。個人事業主・フリーランスも対象 — [三井住友カード](https://www.smbc-card.com/hojin/lineup/biz_owners_index.jsp)、[個人事業主向け記事](https://www.smbc-card.com/hojin/magazine/select/recommended_for_sole_proprietors/index.jsp)
- セゾンは、個人事業主・フリーランス向けのビジネスカード（コバルト等）や、freeeと提携したプラチナカードを出している — [セゾン コバルト](https://www.saisoncard.co.jp/amex/cobalt-cs/)、[freeeセゾンプラチナ](https://www.saisoncard.co.jp/amextop/freee-pro/)

### Inferences
- 推測：MFビジネスカードは、口座のお金を使う「ウォレット」の仕組みがある（Slack通知の種類に「ウォレット残高の不足」がある）。そのため、普通の後払いのクレジットカードとは、利用枠の決まり方が違う可能性がある。残高が足りないと決済に失敗するので、季節営業で入出金に波がある山小屋では注意が必要。

### Gaps
- MFビジネスカードの利用枠の決まり方（後払いの枠があるか、ウォレットの入金次第か）。
- freeeのカードで、個人事業主が申し込めるもの（Unlimited以外）が今あるか。
- paildの申し込み条件・料金。

## Any limitations (merchant name delays, refund handling, settlement-date differences)?

### Takeaway
**速報で出た店名・日付は、確定するときに変わる**ことがある。自動仕分けのルールは、確定したデータを基準に作るべき。

### Cited Findings
- freeeカード：加盟店から届くデータによっては、明細の日付が実際に使った日と数日ずれることがある。明細が確定するのは毎月1日 — [freee 明細確認](https://support.freee.co.jp/hc/ja/articles/7728703116569)（検索の要約による）
- マネーフォワード：2026年12月15日から、クラウド確定申告で取ってくる明細の支払先の表示が変わった。前の速報時点の支払先名で自動仕訳のルールを作っていた場合、ルールが効かなくなることがあるため、見直しを勧めている — [MF クラウド確定申告 お知らせ](https://biz.moneyforward.com/support/ca-app/news/important/20261124.html)
- マネーフォワード：確定した明細に返金が出たときに通知する機能を加えた — [MF お知らせ](https://biz.moneyforward.com/support/biz-pay/?p=13128)
- 三井住友カード ビジネスオーナーズは、2026年11月中旬にカードのデザインなどを変える予定と案内している — [三井住友カード](https://www.smbc-card.com/hojin/lineup/biz_owners_index.jsp)

### Inferences
- 推測：自作アプリでは、①速報の明細と確定した明細を同じ取引として扱えるようにする（金額・カード・日付の近さで照合）、②返金はマイナスの別の行として持つ、③店名の表記ゆれを前提に自動仕分けルールを作る、の3点が必要になる。

### Gaps
- 外貨で決済したときの項目（元の通貨・為替レート）が明細や通知に入るか。どのカードについても確認できなかった。
- UPSIDER・paild・バクラクで、明細が反映されるまでの時間と、確定するタイミング。
- カードのアプリで、使った直後に領収書を撮影して添付できるか。freee・MF・UPSIDERについては今回確認できなかった（バクラクのスマホ提出だけ確認）。
