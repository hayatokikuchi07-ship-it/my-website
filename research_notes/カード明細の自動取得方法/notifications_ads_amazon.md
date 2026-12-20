# 補助データ源の調査：カード利用通知／広告の日次費用／Amazon注文データ（2026年12月時点）

> 調査方法の制約：この環境からはカード会社・Amazonなどのページを直接開けなかった（smbc-card.com、support.rakuten-card.jp、no-genkin.com がネットワーク設定で拒否された）。そのため、事実はすべて検索結果に出た要約・抜粋から取っている。数字や条件は、出典ページで最終確認すること。

---

## (A) カード利用通知（メール・アプリ）に金額と利用先は載るか。全部の取引が通知されるか

### Takeaway
多くのカード会社には「すぐ届く利用通知」があり、**金額は載る**ことが多い。ただし**利用先が載らない・あいまいな場合がある**（楽天の速報版／アプリ通知、オリコの「Visa加盟店利用」表記など）。また**公共料金・ETC・一部の継続払い・少額は通知されない、または遅れて届く**と公式に書いているカード会社がある。通知は請求の確定ではないため、**通知だけでは抜けなく集計できない**。最終的な照合は利用明細（確定データ）で行う必要がある。

### Cited Findings

**会社別（取れた範囲）**

| カード | 通知手段 | 金額 | 利用先 | タイミング | 通知されない・遅れる取引 | 出典 |
|---|---|---|---|---|---|---|
| 楽天カード（通常版メール） | メール | あり | あり | 加盟店から利用情報が届いて最短2日後 | — | [楽天カード 規約](https://www.rakuten-card.co.jp/agreement/information_mail/)／[FAQ 72](https://support.rakuten-card.jp/faq/show/72?site_domain=guest) |
| 楽天カード（速報版メール） | メール | あり（確定前） | **なし**（利用日・金額・利用者のみ） | 最短翌日 | — | [FAQ 72](https://support.rakuten-card.jp/faq/show/72?site_domain=guest)／[FAQ 44914](https://support.rakuten-card.jp/faq/show/44914?site_domain=guest) |
| 楽天カード（アプリ通知） | プッシュ | あり | 通知時点では**載らない** | 2024年8月末から即時通知 | **500円未満は通知なし** | [楽天カード FAQ 183](https://support.rakuten-card.jp/faq/show/183?site_domain=guest)（検索要約）／[ザイ・オンライン](https://diamond.jp/zai/articles/-/261006) |
| 三井住友カード | メール／アプリ／LINEから選べる | あり | 検索結果では確認できず | 即時（リアルタイム） | 検索結果では確認できず | [三井住友カード ご利用通知サービス](https://www.smbc-card.com/mem/service/sec/selfcontrol/usage_notice.jsp)（ページは開けず、検索要約のみ） |
| JCB（My安心設定） | メール／アプリ | あり | — | 原則として利用した時点 | **公共料金・電話料金などの各種料金、一部のガソリンスタンド、ETC、QUICPay、一部の交通機関のタッチ決済**は、売上情報が届いた時点で通知（＝遅れる）。海外は為替の差で実際の請求額と違う場合あり | [JCB公式 カードご利用通知](https://www.jcb.co.jp/security/my-anshin/usage-notice/index.html) |
| JCB（報道） | — | — | — | — | 2025年にETC・QUICPayなども通知対象にし、対象を9割以上に拡大 | [Impress Watch](https://www.watch.impress.co.jp/docs/news/2007056.html) |
| AMEX | アプリのプッシュ／メール | あり | 個別の利用先表示は確認できず | 決済時の通知あり。ただし「確定前」の利用は合計額に入らない | 家族カード・追加カードの通知は本会員に届かない | [AMEX FAQ（プッシュ通知）](https://www.americanexpress.com/jp/customer-service/faq.faq-67-payment-balance-payments-direct-debits.html)／[AMEX FAQ（ご利用金額のお知らせ）](https://www.americanexpress.com/jp/customer-service/faq.faq-21-credit-collections-payment-plans.html) |
| セゾン（セゾンアメックス含む） | プッシュ（比較サイトの表） | — | — | — | 通知金額の設定はできない（比較サイト） | [no-genkin.com](https://no-genkin.com/entry/usage-notice/)（第三者・更新日の注意あり） |
| エポス | メール／プッシュ（比較サイト） | — | — | — | 1000円未満は対象外とする古い記事あり（約4年前の情報） | [no-genkin.com](https://no-genkin.com/entry/usage-notice/)（第三者） |
| dカード | メール／プッシュ | — | — | — | — | [dカード FAQ](https://fw.dcard.docomo.ne.jp/st/faq/detail/?faqId=451202)／[no-genkin.com](https://no-genkin.com/entry/usage-notice/) |
| PayPayカード | メール／プッシュ（比較サイト） | — | — | — | — | [no-genkin.com](https://no-genkin.com/entry/usage-notice/)（第三者） |
| イオンカード | プッシュ（比較サイト） | — | — | — | **500円未満は通知なし**（条件は設定できる） | [no-genkin.com](https://no-genkin.com/entry/usage-notice/)（第三者） |
| 三菱UFJニコス | — | — | — | — | — | **検索で情報を得られず** |

**各社に共通する注意（参考：他社の公式ページ）**
- ライフカードは「公共料金などの一部継続的なお支払い」「10円未満のご利用」を通知の対象外としている。また通知内容は請求の確定ではないと注意している — [ライフカード](https://www.lifecard.co.jp/howto/lwd/usage_notice.html)
- オリコでは、利用先が店名ではなく「Visa加盟店利用／Mastercard加盟店利用／JCB加盟店利用」のような決まった名前になる場合がある — [オリコ](https://www.orico.co.jp/creditcard/for/member/about/eorico/service/usage_notice/)
- 利用から通知メールまで時間差が出ることがある — [トップカード](https://www.topcard.co.jp/support/self_control/notice.html)
- JCB公式FAQ：例外以外の取引でも、利用時と通知の時刻がずれる場合がある。また通知は明細ではない — [JCB FAQ 7174](https://j-faq.jcb.co.jp/faq/show/7174?site_domain=default)
- 個人ブログの推測：JCBの即時通知は「オンライン承認」を使っているので、承認を通らない取引（ホテル内レストラン・フードコートなど）は届かないことがある — [クレカぐらし](https://card-kurashi.com/jcbcard-usage-notice/)（推測・体験談）

### Inferences
- 推測：**通知メールは「早く気づく」ためのもので、「全部そろえる」ためのものではない**。各社とも、少額・公共料金・ETC・継続払い・オフライン決済で通知が抜けたり遅れたりする。抜けをゼロにするには、**確定した利用明細（CSV、またはfreee・MFのような明細取得）を正本にし、通知は速報として使う**のが妥当。
- 推測：通知メールを読み取る場合、楽天の速報版のように利用先がないもの、オリコのように「Visa加盟店利用」と書かれるものがある。そのため通知だけでは仕分け（勘定科目の判定）まで自動化しにくい。
- 推測：通知だけに頼る仕組みは、メールが届かない（迷惑メール判定・設定忘れ・家族カード）と抜けが出る。依頼者が心配している「メールが届かなかったら終わる」はそのとおりで、明細データとの付き合わせ（照合）は必ず入れる必要がある。

### Gaps
- 三菱UFJニコス、セゾン、エポス、PayPayカード、dカード、イオンについて、公式ページで「通知に利用先が載るか」を確認できなかった（公式ページを開けず、比較サイトの情報のみ）。
- 三井住友カードの、通知の対象外になる取引の一覧は未確認。
- サブスクリプションや海外利用が通知されるかを明記した公式情報は、JCB（海外は金額がずれる）以外に見つからなかった。

---

## (B) 広告（Meta・Google）の日次費用を自動で取るには何が必要か

### Takeaway
**Google広告は「Google Ads スクリプト → Googleスプレッドシート」が最も手軽**で、API申請は要らない（公式がAPIの代わりとして案内している）。**Metaは自社の広告アカウントだけなら、ads_readの標準アクセスで日次費用（Insights）を取れる**。ただし初期の「Limited」段階は回数制限が厳しい。プログラムなしの手段としては、Meta広告マネージャの**定期メールレポート**がある。**請求書のデータ取得には制約がある**：Googleは月次請求書払いのアカウントだけ、Metaの領収書は管理者権限が必要。

### Cited Findings

**Google広告**
- Google Ads APIの開発者トークンは、最初は「テストアカウント用アクセス」で、本番アカウントには使えない。本番で使うにはBasicかStandardのアクセス申請が要る。Basicは1日15,000操作まで — [Google: Access levels](https://developers.google.com/google-ads/api/docs/access-levels?hl=en)／[Google: Developer token](https://developers.google.com/google-ads/api/docs/first-call/dev-token)
- 申請はマネージャーアカウントのAPIセンターから行う。ツールの設計資料を求められ、用意がないと却下される — [Google: onboarding](https://developers.google.com/google-ads/api/docs/get-started/onboarding)／[Google Ads API Token Application](https://support.google.com/adspolicy/contact/new_token_application?hl=bn)
- 2026年2月の公式ブログ：Basic申請では、使い道と「今のアクセスでは足りない理由」を具体的に書くよう求めている — [Google Ads Developer Blog 2026/02](https://developers.google.com/ads/blog/posts/2026/02/an-update-on-google-ads-api-developer)
- 開発者トークンは2026年9月9日に終了し、アクセス権はGoogle Cloudプロジェクトに付く方式へ移った（検索要約。原文で要確認） — [Google Ads Developer Blog 2026/02](https://developers.google.com/ads/blog/posts/2026/02/an-update-on-google-ads-api-developer)
- 公式は、開発者でない人や自前のサーバーを管理したくない人には、APIの代わりに**Google Ads スクリプト**を勧めている — [Google: first call overview](https://developers.google.com/google-ads/api/docs/first-call/overview)
- スクリプトの `AdsApp.report(クエリ).exportToSheet(シート)` で、レポートをGoogleスプレッドシートへ直接書き出せる。クエリには `metrics.cost_micros`（費用。100万で割ると円）や `segments.date` を使う — [Google: AdsApp.Report](https://developers.google.com/google-ads/scripts/docs/reference/adsapp/adsapp_report)／[Google: Reports concepts](https://developers.google.com/google-ads/scripts/docs/concepts/reports)
- 請求書の取得（InvoiceService）は、**月次請求書払いを設定しているアカウントだけ**が対象。請求書はPDFで取れる — [Google: Invoice](https://developers.google.com/google-ads/api/docs/billing/invoice)／[Google: Billing overview](https://developers.google.com/google-ads/api/docs/billing/overview)
- 月次請求書払い以外（自動支払い・手動支払い）では、Googleは税の請求書や明細を郵送・メールしない — [Google広告ヘルプ](https://support.google.com/google-ads/answer/1723045?hl=en-GB)

**Meta広告**
- 自社の広告アカウントだけを扱うアプリなら、`ads_read`／`ads_management` の**標準アクセスで足りる**。他社のアカウントを扱う場合は、権限ごとにアプリレビューを受けて高度なアクセスにする必要がある — [Meta: Authorization](https://developers.facebook.com/documentation/ads-commerce/marketing-api/get-started/authorization)
- `ads_read` でInsights API（広告レポート）を取れる — [Meta: Permissions Reference](https://developers.facebook.com/docs/permissions)
- Marketing APIは最初「Limited」段階で、回数制限が厳しく開発向け。「Full」にするにはアプリレビューが要る（15日で500回以上の呼び出し・エラー率15%未満が条件、という説明あり） — 第三者まとめ：[Climent Media](https://climentmedia.com/learn/meta-marketing-api-access/)／[tofuads](https://tofuads.com/resources/meta-marketing-api-access-own-ad-accounts)（数字は第三者の説明。公式で要確認）
- 広告マネージャの「広告レポート」は保存したレポートを毎日・毎週・毎月メールで定期送信できる。ただし複数アカウントをまたぐレポートは対象外。書き出し形式はXLSX・CSVなど — 第三者まとめ：[Madgicx](https://madgicx.com/answers/automate-meta-ads-reporting)／[Coinis](https://coinis.com/how-to/weekly-facebook-ads-report)（Meta公式ページは検索で見つからず）
- Metaの領収書を見たり支払い情報を管理したりするには、広告アカウントの管理者である必要がある — [Orbee KB](https://kb.orbee.com/download-meta-invoice)（第三者）

### Inferences
- 推測：小さな事業者がまず使うなら、**Google＝Ads スクリプトで毎日スプレッドシートへ書き出す**、**Meta＝定期メールレポート（CSV）か、自社アカウント用の簡単なアプリ（ads_read標準アクセス）**が手間とコストの面で現実的。どちらも利用料は検索結果では確認できず、無料と思われるが要確認。
- 推測：広告費が**カード払い**の場合、経費の正本は**カード明細**になる。広告プラットフォームのデータは「日々の成果を見る」「カード明細の『Facebook』『Google』の行を何の費用か説明する」補助として使うのがよい。月次請求書APIはカード払いのアカウントでは使えない可能性が高い。
- 推測：Googleスプレッドシートは依頼者が選んだ保存先（Googleドライブ）と同じ仕組みなので、Ads スクリプトの書き出し先とアプリの取り込み元をそろえやすい。

### Gaps
- Meta公式の「定期レポートのメール送信」のヘルプページ、Metaの請求・領収書データをAPIで取る方法（請求関連のエンドポイント）は、公式ページを確認できなかった。
- Looker Studioの無料コネクタ（Google広告は公式コネクタがあると思われるが、今回は出典なし。Metaは公式コネクタがない）を確認できなかった。
- Google広告スクリプトの実行頻度の上限（毎日・毎時）の公式の記載は未取得。

---

## (C) Amazonの注文データを自動で取れるか

### Takeaway
**Amazonビジネスなら公式の道がある**：freee・マネーフォワードとの公式連携（商品ごとの明細、適格請求書の自動保存）と、Reconciliation API（日本でも使える）。**個人のamazon.co.jpには公式APIがない**。ブログには「注文履歴レポート（CSV）」が使えるという説明があるが、公式では確認できなかった。代わりの手段はfreeeの購入履歴同期（ログイン型）、個人データの開示請求、第三者の拡張機能。**注文確認メールからは商品名が消える仕様変更が報じられており**、メールを読み取る方法は頼りにならない。

### Cited Findings

**Amazonビジネス**
- freeeは2022年1月、Amazonビジネスの購買明細APIと公式に連携した。注文した商品ごとの明細を取り込める（以前は1注文1明細にまとめられていた） — [Web担当者Forum](https://webtan.impress.co.jp/n/2022/01/25/42257)／[ネットショップ担当者フォーラム](https://netshop.impress.co.jp/node/11384)
- freee×Amazonビジネスは、インボイス制度の適格請求書の自動保存にも対応 — [ネットショップ担当者フォーラム](https://netshop.impress.co.jp/node/11384)／[freeeヘルプ](https://support.freee.co.jp/hc/ja/articles/4409921778457)
- マネーフォワード クラウド会計／確定申告は、2024年12月18日からAmazonビジネス連携で**支払明細書（適格請求書）の証憑を自動取得**できるようになった。領収書・請求書払いの請求書は対象外。2025年1月16日から返金明細書も取得できる — [MF お知らせ 2024/12/18](https://biz.moneyforward.com/support/account/news/new-feature/20241218.html)／[MF お知らせ 2025/01/16](https://biz.moneyforward.com/support/account/news/new-feature/20250116.html)
- Amazon Business Reconciliation APIは日本（Far East地域、`jp.business-api.amazon.com`）で使える。日本向けの請求書明細取得の手引きもある — [Reconciliation API overview](https://developer-docs.amazon.com/amazon-business/docs/reconciliation-api-overview)／[Endpoints](https://developer-docs.amazon.com/amazon-business/docs/ab-api-endpoints)／[Retrieving invoice details in JP region](https://docs.business.amazon.com/docs/retrieving-invoice-details-in-jp-region)
- 2026年のリリースノート：Amazon Business APIの開発者登録には、事前にAmazonビジネスチームの承認が必要になった。利用には「Business Purchase Reconciliation」ロールが要る — [Release Notes 2026](https://docs.business.amazon.com/page/release-notes-2026)
- VCS-Lite、IDU（請求書アップロード）、STEP（免税出品者）の取引はReconciliation APIの対象外 — [Reconciliation API overview](https://docs.business.amazon.com/docs/reconciliation-api-overview)
- 2026年10月5日、日本限定の「Invoices API」が公開された（Business Credit Account利用者向けの月まとめ請求書データ） — [Amazon Business changelog](https://docs.business.amazon.com/changelog)
- Amazonビジネスの画面では、注文履歴を期間指定でCSVにまとめて取れる（注文番号・購入者・承認者・商品情報など）。購買分析ダッシュボードもCSV出力ができ、Businessプライム向けの機能として案内されている — [Amazonビジネス マニュアル（注文データ）](https://business.amazon.co.jp/assets/jp/file/manual/OrderData1.pdf)／[同（購買データ）](https://business.amazon.co.jp/assets/jp/file/manual/PurchaseData1.pdf)

**個人のamazon.co.jp**
- freeeは個人向けAmazon.co.jpの購入履歴も同期できる（日本版だけ対応）。ログインに失敗することがある — [freeeヘルプ「Amazon 購入履歴を取り込む」](https://support.freee.co.jp/hc/ja/articles/202847550)
- ブログ・解説記事では、アカウントサービスの「注文履歴レポート」で期間を指定してCSVを取れると説明している（直近2年分までとする記事もある）。**Amazon公式の手順は見つからなかった** — [ishitax-blog](https://ishitax-blog.jp/order-history-amazon_csv-file/)／[zuki's タイムズ](https://zuki.hatenablog.jp/entry/2025/12/29/113654)
- 個人データの開示請求で、注文履歴をCSVで受け取れる。数時間〜最長1か月程度かかる — [hep.eiz.jp](https://hep.eiz.jp/amazon/az-order-history-csv/)（第三者）
- 第三者のChrome拡張で、商品ごとに1行のCSVを作れる（例：「注文履歴 明細CSV for Amazon」「アマゾン注文履歴フィルタ」） — [Chrome Web Store](https://chromewebstore.google.com/detail/%E6%B3%A8%E6%96%87%E5%B1%A5%E6%AD%B4-%E6%98%8E%E7%B4%B0csv-for-amazon-%E2%80%94-n/gkpofjaalcodmnbodhfpbmgpfednncjo)／[窓の杜](https://forest.watch.impress.co.jp/library/software/amordhisfil/)
- 注文履歴の「非表示」機能は廃止された（時期は2025年5月・2025年8月・2026年4月と記事によって違う）。履歴を削除する機能はない — [pricey.jp](https://www.pricey.jp/web/articles/2620)／[365ドットコム](https://sanroku-go.com/archives/15451)

**注文確認メール**
- Amazonの注文確認メールから具体的な商品名が消え、「ハードウェアアイテム1点」のようなジャンル名に変わったと報道された。Amazonはプライバシー保護のための簡素化と説明。商品は注文履歴にログインして見る必要がある — [INTERNET Watch（やじうまWatch）](https://internet.watch.impress.co.jp/docs/yajiuma/2132477.html)／[AIOnPulse](https://aionpulse.com/ja/news/article/01KZRGPQ8VBD4XVJ79958XNF6Y/)
  - 注意：記事は「今年7月ごろから」と書いているが、年と、日本のamazon.co.jpにも当てはまるかは検索結果からは確定できなかった（海外の話題として紹介されている）。

### Inferences
- 推測：仕事用の購入を**Amazonビジネス（無料アカウント）に切り替える**のが、抜けを防ぐうえで最も確実。freee・MFの公式連携で商品ごとの明細と適格請求書が自動で入るため、カード明細の「AMAZON」1行を中身で説明できる。
- 推測：個人アカウントのまま使う場合、カード明細の「Amazon」行は金額だけになる。中身（商品名）は、注文履歴CSV（もし使えれば）・freeeの同期・拡張機能で補うことになり、どれも公式APIほど安定しない。
- 推測：注文確認メールから商品名が消える流れがあるため、**メールを読み取る設計は避けるべき**。
- 推測：Reconciliation APIは承認制になったため、小さな事業者が自分でつなぐより、freee・MFの連携を使うかCSVを取り込む方が現実的。

### Gaps
- amazon.co.jpの「注文履歴レポート」が2026年12月時点で公式に使えるか（米国では廃止されたという話もあるが、今回は出典を得られず）。
- Amazonビジネスの注文履歴CSVを「定期的に自動で送る」機能（スケジュールレポート）があるかは、公式資料で確認できなかった。
- Amazon Business APIの費用（利用料）は検索結果に出なかった。
- 日本の注文確認メールで、合計金額が今も載っているかは未確認。
