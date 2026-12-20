# 自作アプリ（GASなど）からクレカ明細を毎日自動で取る方法（2026年12月時点）

> 調査方法についての注意：このセッションでは developer.freee.co.jp、developers.api-accounting.moneyforward.com、meti.go.jp、qiita.com などの本文を開けなかった（ネットワーク設定で許可されていないため）。以下の「出典付きの事実」は、検索エンジンが返した各ページの抜粋がもとになっている。そのため、実装に入る前に公式ページの本文を読んで確かめること。

## 早見表（事実を表にまとめたもの。根拠は各節の出典）

| ルート | 自分の会社のアプリから使えるか | 主な条件・費用 | 明細の鮮度（未確定分） | 状態 |
|---|---|---|---|---|
| freee会計 API（wallet_txns） | 使える（OAuth） | 会計APIは全プランで利用可。1日の呼び出し上限はプランで変わる | カードによる。JCBなど一部のカードは未確定明細も同期できる | 提供中 |
| MFクラウド会計 API V3（GET /v3/transactions） | 使える（OAuth / APIキー） | 利用中のプランに追加料金なし（個人向けは月900円〜） | 未確定分の扱いは確認できず | 2026年7月に提供開始 |
| Moneytree LINK API | 実質使えない（法人限定、審査・NDA・初期費用あり） | 見積もり制 | ― | 提供中（事業者向け） |
| Zaim API | 使えない | ― | 手入力の明細しか取れなかった | 2026年12月7日に終了 |
| カード会社が会員向けに出すAPI | 見つからず | ― | ― | 経産省の検討会で議論中 |
| カード会社のWeb画面からCSVを落とす | 手作業。自動配信は見つからず | 無料 | 会社による | 提供中 |
| カード利用通知メールを読む | GASでGmailを読めば可能 | 無料 | 利用の直後に届く | 提供中（取りこぼす可能性あり） |

---

## 1. freee API で、連携済みクレカの明細（wallet_txns）を自分のアプリから読めるか

### Takeaway
読める。GET /api/1/wallet_txns に walletable_type=credit_card を付けて取得する。アクセストークンは6時間で切れ、リフレッシュトークンは使うたびに新しいものに変わる。このため、GASで毎日動かすなら、トークンを保存して更新する仕組みが必要になる。未確定明細を取れるかはカードごとに違う。

### Cited Findings
- 明細一覧は `GET /api/1/wallet_txns` で取る。口座の種類は `bank_account`（銀行口座）、`credit_card`（クレカ）、`wallet`（その他の決済口座）の3つ。認証は OAuth2 の Bearer トークンで、ほぼすべてのAPIで company_id が必要 — [freee Rust SDK docs WalletTxnsApi](https://rust-digger.code-maven.com/src/freee-0.7.0/docs/WalletTxnsApi.md)、[apis.io freee Wallet Transactions API](https://apis.io/apis/freee/freee-wallet-transactions-api/)（apis.io の仕様は手で書き起こした一部とされているので、最後は公式リファレンスで確認する）
- アクセストークンの有効期限は24時間から6時間に変更された。この変更は公式の告知とされる — [【重要】freee APIの仕様変更について（freee Developers Community）](https://developer.freee.co.jp/accounting/accounting-improvement/5565)（検索の抜粋から得た情報）、[note: freee API のアクセストークンは6時間で切れる](https://note.com/masuyohasiri/n/n75f1f871ec95)
- リフレッシュトークンは発行から90日で切れ、1回しか使えない（更新するたびに新しいものが出て、古いものは無効になる）。2023年5月の告知で「期限なし」から変わったとする記事がある。一方、「リフレッシュトークンに期限はない」とする記述も残っており、情報が食い違っている — [Aurant Technologies](https://aurant-technologies.com/blog/freee-mf-oauth-token-operations/)、[freee Developers Community](https://developer.freee.co.jp/accounting/accounting-improvement/5565)
- 呼び出し上限：「一定期間に過剰なアクセスがあると403」「一部のエンドポイントは毎秒10回程度で、超えると429」とする記事がある。「事業所とアプリの組み合わせごとに1日3,000〜10,000回で、プランによる」とする記事もある。旧プランの公式ヘルプには「1日あたり3,000回」という記載がある。どれも公式の最新の数値としては確認できていない — [issoh.co.jp](https://www.issoh.co.jp/tech/details/19184/)、[freee ヘルプ 旧プラン（法人）](https://support.freee.co.jp/hc/ja/articles/202849000)
- 会計の公開APIは全プランで使える。ただし Webhook などの一部は「プラン限定アプリ」扱い（個人はプレミアム、法人はアドバンス以上）とする記事がある。総勘定元帳APIのように、プランが足りないとエラーになるものもある — [leapal.jp](https://leapal.jp/blog/it-cloud/freee-api-integration/)、[issoh.co.jp](https://www.issoh.co.jp/tech/details/19184/)
- 未確定明細について：基本は「カード会社が確定させてから freee に入る」。ただし一部のカードは確定前の「未確定明細」も同期できる。JCBカードとセブンカード（JCB）は未確定明細に対応しており、最長15か月分を取れる。確定処理中は同期できない（「金融機関メンテナンス」エラーになる）。楽天カードの返金明細は確定後にしか取れない。未確定分を手で登録していると、確定後の同期で同じ明細が重複する — [freee ヘルプ: クレジットカード利用明細の連携機能まとめ](https://support.freee.co.jp/hc/ja/articles/360000870143)、[JCBカードを連携](https://support.freee.co.jp/hc/ja/articles/11845946251417)、[楽天カードを連携](https://support.freee.co.jp/hc/ja/articles/11918974303641)
- 口座連携の画面で、freee がどのくらいの間隔で自動同期しているかを書いた公式ページは見つからなかった — [freee ヘルプ: クレジットカードを連携（同期）する](https://support.freee.co.jp/hc/ja/articles/360000556266)

### Inferences（推測）
- 推測：freee 側でカードを連携しておき、GASから1日1回 wallet_txns を読むという構成なら、カード会社の情報に直接ログインせずに毎日取り込める。ただし freee の契約（有料）が前提になる。
- 推測：GASは6時間ごとにトークンを更新し、新しいリフレッシュトークンをスクリプトプロパティに保存する必要がある。更新に一度失敗すると、人がもう一度ログインして認可し直すことになる。これを放置すると明細を取りこぼすので、失敗したら通知する仕組みが必要。
- 推測：未確定明細に対応していないカードでは、利用してから freee に載るまで数日〜数週間遅れる。毎日ちゃんと見たいなら、カードを選ぶ（JCB系など）か、利用通知メールと組み合わせる必要がある。

### Gaps
- 公式リファレンスの wallet_txns の項目（status、未確定かどうかのフラグ、description に何が入るか）は、本文を開けなかったため確認できていない。
- 自社用の非公開アプリにも利用規約上の制限があるかは確認できていない。
- 現在の公式の呼び出し上限の数値も確認できていない。

---

## 2. マネーフォワード クラウドに、自分の事業のカード明細を読める公開APIはあるか（MF ME も含む）

### Takeaway
ある。2026年7月に「明細API」（GET /v3/transactions）が出て、連携サービス（銀行・カード）で集めた明細を自分のシステムから読めるようになった。利用中のプランに追加料金はかからない。マネーフォワード ME（個人の家計簿）に公開APIがあるかは確認できなかった。

### Cited Findings
- 会計API V3 のリリースノートに「明細API」と「連携サービスAPI」が新機能として載っている。V1 と V2 は2025年9月30日で提供終了 — [MFクラウド会計API V3 Release Notes](https://developers.api-accounting.moneyforward.com/release-notes)
- `GET /v3/transactions` は「連携サービスで収集された明細一覧を取得」するもので、連携サービスIDや補助科目IDで絞り込める。start_date は必須。期間は366日以内 — [MFクラウド会計API リファレンス](https://developers.api-accounting.moneyforward.com/)（検索の抜粋から得た情報）
- 提供開始日は公式の開発者サイトでは2026年7月14日。Qiitaの記事は「2026年7月13日に POST /api/v3/transactions/journalize が出た」としていて、1日ずれている — [Release Notes](https://developers.api-accounting.moneyforward.com/release-notes)、[Qiita](https://qiita.com/ponfreelance/items/ac4ac73f3148408c042c)
- 公式アカウントの告知：「API/MCPサーバーで『連携した金融機関明細から仕訳登録』が可能に！外部連携サービスから『未仕訳明細』を取得し…」 — [マネーフォワード クラウド公式 X](https://x.com/_mfcloud/status/2076963581887942951)
- 2026年9月24日に APIキー認証が加わった。一度認証すれば複数の事業者を操作できる — [Release Notes](https://developers.api-accounting.moneyforward.com/release-notes)
- 「利用中のプランに追加料金なく API を利用でき、OAuth 2.0 または API キーで認証」。個人向けは月900円から — [マネーフォワード クラウド会計 API連携](https://biz.moneyforward.com/accounting/smb/function/api/)
- 2026年3月26日に「クラウド会計・確定申告で API と MCP サーバーの提供を開始」した。全プランが対象 — [MF公式お知らせ](https://biz.moneyforward.com/support/account/news/new-feature/20260326.html)、[PR TIMES](https://prtimes.com/main/html/rd/p/000001605.000008962.html)
- 返ってくる項目は、日付、金額、入金か出金か、取引内容（店名など）、仕訳済みかどうか — [note（ただし）](https://note.com/note_tds/n/n7926cec87e66)（個人のブログ）
- GASで口座明細から仕訳を作った実例がある — [note: GASで口座明細から仕訳を作成](https://note.com/note_tds/n/n7b2e6264c826)
- 楽天カード・楽天銀行には API がないが、MF経由なら自分のシステムから読めるとする記事がある — [alcuesto](https://pro.alcuesto.jp/blog/moneyforward-api-gateway-bank-card)（本文は開けていない）

### Inferences（推測）
- 推測：MFクラウドを契約していれば、APIキー認証を使うことでGASから毎日明細を読める。freee より仕組みは簡単そうだが、APIキーの有効期限は確認していない。
- 推測：MF側が何日おきにカード会社から明細を取ってくるかで、鮮度の上限が決まる。

### Gaps
- MFクラウドがカード明細を集める間隔（毎日なのか）と、未確定明細を含むかどうかは確認できていない。
- 確定申告（個人事業主）プランで明細APIが使えるかは確認できていない。
- 呼び出し上限、OAuthトークンの有効期限、APIキーの有効期限も確認できていない。
- マネーフォワード ME（個人の家計簿）の公開API：見つからなかった。

---

## 3. 明細を集める事業者のAPI（Moneytree LINK、MF の連携サービス、Zaim など）を小さな事業者や個人開発者が使えるか

### Takeaway
小さな事業者が自分のために使うには向かない。Moneytree LINK API は法人限定で、審査・NDA・初期費用がかかる。Zaim API は2026年12月7日に終わり、後継もない。

### Cited Findings
- Moneytree の LINK API Private は「セキュリティ上の理由から API 接続は法人のお客さまに限定」されていて、利用開始には審査がある。契約を結んだ月に初期費用の30%が請求される。見積もりをもらうには手続きと秘密保持契約が必要 — [LINK API Private｜マネーツリー](https://getmoneytree.com/jp/link/link-api-private)、[Contact LINK](https://getmoneytree.com/jp/link/contact)
- 本番での接続試験は2か月間で、契約を結んでから行う。料金表は2021年版で、金融機関が10を超える場合は個別に相談 — [LINK API Private](https://getmoneytree.com/jp/link/link-api-private)
- 検証環境は30日間無料で試せる — [Request API Staging](https://getmoneytree.com/jp/link/request-api-sandbox-trial)
- マネーツリー株式会社は電子決済等代行業者として登録されている（関東財務局長（電代）第12号） — [マネーツリー 電子決済等代行業者に係る表示](https://moneytree.jp/legal/contracts)
- Zaim：2026年11月9日に新規アプリの登録受付を終え、2026年12月7日に止まった。「後継の API や代替手段のご用意はございません」 — [くふう Zaim お知らせ](https://content.zaim.net/notices/show/2280)
- API経由で取ったデータと認証情報は、遅くとも2027年1月7日までに消すよう求められているとする開発者の整理がある — [GitHub Issue guchi-apps/asset-manager #788](https://github.com/guchi-apps/asset-manager/issues/788)
- Zaim API で取れたのは、手で入力した明細だけだった。銀行やカードの連携明細は取れなかったとする検証記事がある — [money-leaf.net](https://www.money-leaf.net/zaim-chatgpt-claude-api-integration/)
- 「マネーフォワード 金融機関連携サービス」を事業者向けに提供している条件は見つからなかった（検索結果なし）。

### Inferences（推測）
- 推測：今の時点で、小さな事業者が「明細を集める仕組み」を使える現実的な道は、freee か MFクラウドを契約してそのAPIを読むことだけ。

### Gaps
- MF の金融機関連携サービスを事業者向けに提供する条件と価格は確認できていない。
- Moneytree の現在の料金も確認できていない（公開されている料金表は2021年版）。

---

## 4. カード会社が会員向けに出しているAPI（JCB・三井住友・楽天・AMEX）と、電子決済等代行業の登録について

### Takeaway
カード会員が自分で使える明細APIは見つからなかった。経済産業省が2025年12月から検討会を開き、カード分野でAPI連携を進めようとしている段階（2026年3月にとりまとめ）。今は、電子決済等代行業者がIDとパスワードを預かってカード会社の画面にログインし、データを取ってくる方式（スクレイピング）が主流。

### Cited Findings
- 経産省の検討会は2025年12月17日が第1回。事務局資料によると、今の主流は「電子決済等代行業者が利用者の ID/パスワードを預かり、カード会社の Web サイトにログインしてデータを取得」する方式。API方式にするには、カード会社が API を決め、受け入れる仕組みを作る必要がある — [第1回 事務局説明資料（経産省）](https://www.meti.go.jp/shingikai/mono_info_service/credit_card_api/pdf/001_04_00.pdf)
- 2026年3月27日のとりまとめは、API連携の良い点として次を挙げている：ID/パスワードを第三者に預けなくてよい、スクレイピングより正確で速い、カード会社の画面のセキュリティが強くなっても（パスキーなど）連携を続けられる — [とりまとめ概要版 2026年3月27日](https://www.meti.go.jp/shingikai/mono_info_service/credit_card_api/pdf/20260327_1.pdf)
- 電子決済等代行事業者協会の資料（2025年12月17日）には、会員企業ごとにAPIを使っているかどうかの一覧がある。2026年3月30日には協会としての見解を出した — [協会資料](https://www.meti.go.jp/shingikai/mono_info_service/credit_card_api/pdf/001_06_00.pdf)、[FAPI 見解](https://www.fapi.or.jp/20260330-creditcardapi/)
- 電子決済等代行業の登録について：銀行の口座情報を電子的に取ってきて利用者に渡すことは、原則として登録が必要。ただし、すでに登録済みの業者を通して取る場合は「再委託者」となり、登録が要らないことがある — [logit.jp](https://partners.logit.jp/news/2026-09-05-dendaigyo/)、[BUSINESS LAWYERS](https://www.businesslawyers.jp/practices/876)
- 2023〜24年の改正で、グループ企業の中での情報取得は対象外になった — [金融庁](https://www.fsa.go.jp/news/r5/ginkou/20231208-2/20231208.html)、[長島・大野・常松](https://www.nagashima.com/publications/publication20240801-1/)
- 銀行法の電子決済等代行業が対象にしているのは「預金等の口座に係る情報」とする見解がある（カードは別の扱い） — [BUSINESS LAWYERS](https://www.businesslawyers.jp/practices/877)

### Inferences（推測）
- 推測：自分の会社の明細を自分のアプリで取るだけなら、他人のためのサービスではない。このため、電子決済等代行業の登録が必要になる場面ではないと考えられる。また、freee や MF は登録済みの業者なので、そのAPIを読むだけなら登録の問題は起きにくい。カード明細には、割賦販売法の「電子決済等取扱業」側の決まりが関係する可能性がある。いずれにしても、法的な判断は専門家に確認すること。
- 推測：自作アプリでカード会社のサイトに直接ログインして情報を取るスクレイピングは、カード会社の会員規約に反するおそれがある。パスキーや多要素認証が入ると止まるため、勧めない。

### Gaps
- JCB・三井住友・楽天・AMEX の会員向けAPIは、どれも公式の情報が見つからなかった（存在しないと思われるが、断定はできない）。
- 割賦販売法の「電子決済等取扱業」の条文は確認できていない。

---

## 5. カード会社のWeb画面からのCSVダウンロード（何か月前まで、未確定分、自動配信）

### Takeaway
三井住友系の Vpass は過去15か月分を見られるが、CSVで取れるかは月によって違う。CSVの定期配信や、明細そのものをメールで送るサービスは見つからなかった。代わりに、カード利用通知メールには利用日・利用先・金額が載る会社がある（三井住友）。楽天の速報版メールには利用先が載らない。

### Cited Findings
- 三井住友カードの Vpass は本会員なら過去15か月分（家族会員は6か月分）を見られる。WEB明細を見たり落としたりできる期間は2014年に15か月へ延びた — [マイナビニュース](https://news.mynavi.jp/article/20140704-a239/)、[近畿信用金庫カード](https://www.kinki-shinkincard.co.jp/visa/notice/110/)
- りそなVISA（Vpass）は確定した15か月分と未確定分を見られる。「CSVはPCで」と案内している — [りそなVISAカード ご利用明細の見かた](https://www3.vpass.ne.jp/mem/oshiharai/meisai_about.jsp?cc=016)
- 当月の請求分は CSV で落とせるが、過去分は PDF だけという案内もある — [セディナ FAQ](https://faq-memfs.smbc-card.com/--69858c73ae35bde8f904d539)
- 三井住友カードの利用通知（公式サンプル）には、カード名・利用日・利用先の店名・取引の種類・利用金額が載る — [三井住友カード 通知サンプル](https://www.smbc-card.com/mem/service/sec/selfcontrol/pop/usage_notice_sample.jsp)。ただし法人カードでは、利用確認の通知に店名が載らない場合がある — [三井住友 法人FAQ](https://faq-hojin.smbc-card.com/--69969bae0d8eb14be0a006c0)
- 楽天カードの「【速報版】カード利用のお知らせメール」は利用日・利用金額・利用者だけを送る。店名などの詳しい内容は、後日の「カード利用お知らせメール」で送られる — [楽天カード FAQ 72](https://support.rakuten-card.jp/faq/show/72?site_domain=guest)、[FAQ 183](https://support.rakuten-card.jp/faq/show/183?site_domain=guest)
- 三井住友と楽天の利用通知メールを家計簿に取り込む個人開発の例がある（楽天は実物のメールを見ずに書いている） — [GitHub daizooo/sukusuku PR #274](https://github.com/daizooo/sukusuku/pull/274)

### Inferences（推測）
- 推測：GASは Gmail を読めるので、利用通知メールを読むやり方なら会計ソフトの契約なしで毎日取れる。ただし次の弱点がある。届かないことがある、迷惑メールに入ることがある、楽天の速報版には店名がない、取り消しや返金が反映されない。依頼者は「抜け漏れは絶対NG」としているので、これだけに頼るのは向かない。月に1回、確定した明細（CSVかAPI）と突き合わせる必要がある。
- 推測：一番手間が少なく漏れも少ない組み合わせは、「freee か MF の明細API を毎日読む（主な取得元）」と「利用通知メールで早めに見る（速報）」を併用し、確定明細で照合するやり方。

### Gaps
- 楽天e-NAVI、JCB MyJCB、AMEX の CSV を何か月前まで取れるか、未確定分を含むか、どんな形式かは、公式ページで確認できていない。
- CSVを定期的にメールで送るサービスは、どのカード会社にも見つからなかった。
