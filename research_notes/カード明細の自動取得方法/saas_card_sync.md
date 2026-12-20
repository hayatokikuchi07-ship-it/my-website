# 会計SaaS（freee・マネーフォワード クラウド・弥生 等）はカード明細をどう自動取得しているか（2026年12月時点）

> 調べ方の注意：このセッションでは support.freee.co.jp と biz.moneyforward.com の本文を直接開けなかった（ネットワークで止められた）。下の「事実」は、検索エンジンが返した公式ページの抜き出しをもとにしている。URLは公式ページだが、全文は読めていない。**本番で使う前に、URLを開いて確認すること。**

---

## Q1. 取得の仕組み：公式APIか、ID・パスワードを預けて画面を読むか（スクレイピング）

### Takeaway
**両方が混ざっている。** freee・MFクラウドとも「API方式」と「ID・パスワード方式（代理ログイン＝スクレイピング）」を併用していて、どちらになるかはカードごとに違う。経産省の資料によると、カード分野では大手もまだ**ほとんどがスクレイピング**で、API化の途中にある。

### Cited Findings
| 項目 | 事実 | 出典 |
|---|---|---|
| MFクラウドの方式 | 「データ連携」は「API方式」と「ID・パスワード方式」の2つ。ID・パスワード方式は、ログイン情報を預かったシステムが代わりにログインして明細を取る | [MFクラウド会計 FAQ s06](https://biz.moneyforward.com/support/account/faq/service/s06.html) |
| freeeの方式 | 同期は本人が希望したときだけ有効になる。ID・パスワードは暗号化して保存する | [freeeと金融機関の連携(同期)について](https://support.freee.co.jp/hc/ja/articles/203063244) |
| freee × JCB | 「JCBカード」（従来方式）と「JCBカード(API)」の2つの口座種別がある。MyJCBでパスキー認証を設定していると、従来口座は自動同期が使えない。API口座は「同期が安定しており」、パスキーを設定したままでも自動同期できるとして、乗り換えを勧めている | [freee JCBカード(API)を連携する](https://support.freee.co.jp/hc/ja/articles/62597343452953)／[JCBカードを連携する](https://support.freee.co.jp/hc/ja/articles/11845946251417) |
| JCB公式 | MyJCBの「外部接続サービス」に、マネーフォワード（ME・クラウド会計・クラウド経費）への明細提供が載っている | [MyJCB 外部接続サービス](https://www.jcb.co.jp/myjcb/pop/external.html) |
| MF × 三井住友カード | 2026-11-16 に一部の法人カード（ビジネスオーナーズ系など）で「三井住友カード(API連携)」を開始。2026-11-19 に Trunkビジネスも追加。VpassID・SMBC ID の従来方式と並べて使うと明細が**重複**するおそれ | [MFクラウド会計 お知らせ](https://biz.moneyforward.com/support/account/?p=58343)／[MFクラウド経費 お知らせ](https://biz.moneyforward.com/support/expense/?p=32584) |
| freee × 三井住友(Olive) | Oliveの同期は「取得漏れや重複にご注意ください」と注意書きがある | [freee 同期できる口座一覧](https://support.freee.co.jp/hc/ja/articles/360000408323) |
| freee 対応カード | 楽天・エポス・MUFG・イオン・ライフ・JACCS などに個別の連携ページがある（方式はページごとに確認が必要） | [freee 同期できるクレジットカード一覧](https://support.freee.co.jp/hc/ja/articles/23682111519385)／[楽天カード](https://support.freee.co.jp/hc/ja/articles/11918974303641) |
| 業界の現状 | 電子決済等代行事業者協会：電子マネー・クレカのデータ連携は「大手のほとんどがスクレイピング接続」。APIはID/パスワードを預けずに済み、スクレイピングより「正確に速く」連携できる | [METI 検討会資料](https://www.meti.go.jp/shingikai/mono_info_service/credit_card_api/pdf/001_06_00.pdf)／[METI 第1回 事務局資料](https://www.meti.go.jp/shingikai/mono_info_service/credit_card_api/pdf/001_04_00.pdf) |
| API接続の割合 | とりまとめ案（2026-03-03）：代行業者A社とAPIでつながっているカード会社は「約3割」 | [METI とりまとめ案 概要](https://www.meti.go.jp/shingikai/mono_info_service/credit_card_api/pdf/003_03_00.pdf) |
| 制度 | 2026-03-27 に検討会のとりまとめを公表。報道によると、API化の**義務付けは見送り**、推進にとどまった | [METI とりまとめ概要](https://www.meti.go.jp/shingikai/mono_info_service/credit_card_api/pdf/20260327_1.pdf)／[FAPI 見解](https://www.fapi.or.jp/20260330-creditcardapi/) |

### Inferences（推測）
- 推測：楽天・セゾン・AMEX・三菱UFJニコスの個人・法人カードは、2026年時点でも ID・パスワード方式（スクレイピング）が中心と思われる。公式のAPI連携開始のお知らせは見つからなかった。
- 推測：同じカードに「API口座」と「従来口座」が両方ある移行期は、二重登録による**重複**がいちばん起きやすい。

### Gaps
- 楽天カード・セゾン・AMEX・ニコスが freee / MF とAPIでつながっているかどうか、公式の情報は確認できなかった。
- 「2028年度末までに取扱高9割のカード会社がAPI接続」という政府目標の話は個人ブログにしかなく、一次資料で確かめられていない。

---

## Q2. 取得の頻度と、よくある失敗のパターン

### Takeaway
**公式は「1日何回」と言っていない。** 自動取得はあるが、頻度は非公開か、金融機関によって違う。弥生は「毎日できるとは限らない（週2回などもある）」とはっきり書いている。失敗の主な原因は、**再認証の期限切れ（API：30〜100日）・パスワード変更・ログインエラー・カード会社の確定処理期間・メンテナンス**。

### Cited Findings
| 項目 | 事実 | 出典 |
|---|---|---|
| freeeの推奨 | 明細の取得を「自動」にしておくことを推奨。取得できる期間は金融機関によって違う | [freee ヘルプ](https://support.freee.co.jp/hc/ja/articles/360014704891) |
| freeeの頻度（第三者） | 自動取得は「1日1〜2回が標準」。**freee公式の記述ではない** | [zeimuwith.com](https://zeimuwith.com/freee-douki-sarenai-taisho-guide/) |
| 弥生の頻度 | 自動更新の予定は金融機関ごとに表示される（例：「毎日18時以降」「火,金 AM02時以降」＝週2回）。**任意の時間や毎日の更新は設定できない** | [弥生 自動更新の時間を確認したい](https://support.yayoi-kk.co.jp/faq_Subcontents.html?page_id=26178) |
| 弥生の自動停止 | ログインエラーが起きると、その金融機関の自動更新は**自動でOffになる**。「対象外」の口座は手動で取得するしかない | 同上／[弥生 自動更新が動作しない](https://support.yayoi-kk.co.jp/faq_Subcontents.html?page_id=27018) |
| API再認証（MF） | APIのアクセス許可は**30〜100日で失効**するため、定期的な再認証が必要 | [MF API連携のメリット](https://biz.moneyforward.com/support/account/faq/specificinformation/sp06.html) |
| API再認証（freee） | 許可期限は連携先によるが、多くは**1〜2か月**。期限が切れると「再度許可するまでfreeeの連携はエラーになり停止」 | [freee ID/パスワード情報の再入力が求められている場合](https://support.freee.co.jp/hc/ja/articles/10957454687257) |
| パスワード変更 | 連携先でパスワードを変えた場合や別の環境からログインした場合は、連携を解除して設定し直す | 同上 |
| 確定処理期間 | イオンカードは毎月**16〜19日**の確定処理中は同期できない（「金融機関メンテナンス」エラー）。ライフカードなども同様 | [freee イオンカード](https://support.freee.co.jp/hc/ja/articles/18601100792217)／[freee ライフカード](https://support.freee.co.jp/hc/ja/articles/11815002463641) |
| MFの一斉停止 | 2026-10-27〜28、システム更新のため一部の連携で自動取得が**停止**。手動の「再取得」で対応。更新後に代理ログイン通知や追加認証が来る場合あり | [MF お知らせ 2026102702](https://biz.moneyforward.com/support/account/news/important/2026102702.html) |
| 取りこぼし（MF公式） | 連携エラーなどで自動取得されないと「明細が取得できない期間が生じる可能性」。照会できる期間を過ぎた明細は**後から取れない** | [MF FAQ s06](https://biz.moneyforward.com/support/account/faq/service/s06.html) |
| 無料利用 | MFは無償利用の状態だと手動の再取得ができない | [MF エラーFAQ](https://biz.moneyforward.com/support/account/faq/error/er01.html) |
| 複数口座 | freee：同じ金融機関のAPIで同じログイン情報を複数口座に登録すると、エラーが頻発する | [freee 同一金融機関で複数口座](https://support.freee.co.jp/hc/ja/articles/900003318666) |

### Inferences（推測）
- 推測：「毎日・自動・漏れなし」は**普段は**ほぼ満たせる。ただし、再認証切れ・ログインエラーが起きると、**人が気づいて直すまで止まったまま**になる。直すのが照会期間を過ぎると、穴は戻らない。
- 推測：ETCや海外利用など、カード会社への到着が遅い明細は、そもそも取得が遅れる（下のQ3）。

### Gaps
- freee・MFが公式に出している自動取得の回数や時刻は見つからなかった。

---

## Q3. 未確定（速報）の明細も取れるか／どれくらい遅れるか

### Takeaway
**カード次第。** 確定後にしか取れないカードと、未確定でも取れるカードがある。未確定で取ったものは、確定時に金額や内容が変わると**重複や差分**のもとになる。

### Cited Findings
| 項目 | 事実 | 出典 |
|---|---|---|
| freee全般 | 多くのカードは確定してから取り込まれる（「支払い金額が確定するタイミングまでお待ちください」）。一方、確定前の［未確定］でも同期できるカードもある | [freee クレジットカード利用明細の連携機能まとめ](https://support.freee.co.jp/hc/ja/articles/360000870143)／[freee クレジットカードを連携する](https://support.freee.co.jp/hc/ja/articles/360000556266) |
| freeeの変更検知 | 一度同期した明細にカード会社側で大きな変更があると、ホーム画面に「反映するか」を選ぶメッセージが出る（ETC・給油など、確定時に変わる例） | [freee JCB(API)](https://support.freee.co.jp/hc/ja/articles/62597343452953)／[freee イオンカード](https://support.freee.co.jp/hc/ja/articles/18601100792217) |
| MFの速報・確報 | 速報と確報で金額や内容が違う取引、キャンセルした取引は「意図しない明細」として出ることがある。連携先サイトの表示を「完全に再現する機能ではありません」 | [MFクラウド経費 FAQ er11](https://biz.moneyforward.com/support/expense/faq/accounts/er11.html) |
| MFの重複事例 | 三井住友カード・SMBCプラチナカードで、分割払いの明細を複数取得してしまう事象を公表 | [MFクラウド会計 FAQ](https://biz.moneyforward.com/support/account/?p=587) |
| ETCの遅れ | ETCは、道路事業者からカード会社にデータが届くまで**1〜2か月**かかることがある | [弥生 カード明細が表示されない](https://support.yayoi-kk.co.jp/faq_Subcontents.html?page_id=16704) |
| 弥生 | 自動更新に対応した金融機関は、［未確定の取引］画面に自動で取り込む（※弥生の「未確定」は仕訳前という意味で、カードの未確定とは別） | [弥生 口座連携の設定](https://support.yayoi-kk.co.jp/product/account-smart/smart_m_11.html) |
| 家族カード | 弥生：本会員のカードを登録すれば家族カード分も取れるが、画面で分けて見ることはできない | 同上 |

### Inferences（推測）
- 推測：広告費などを「毎日」見たいなら、**未確定でも取れるカードかどうか**が決め手になる。確定後にしか取れないカードは、最大で1か月ほど遅れる。
- 推測：自作アプリ側でも「速報 → 確報で金額が変わった」「キャンセル」を同じ取引としてまとめる処理（重複の判定）が必要になる。

### Gaps
- 速報から確報まで何日かかるかの一般的な数字は見つからなかった。カード会社によって違う。

---

## Q4. 取りこぼしや同期エラーを、どうやって利用者に知らせているか

### Takeaway
**画面に出す・自動更新を止める、が中心。** 漏れを自動で見つける仕組みはなく、公式ヘルプも「カード会社サイトの明細と見比べて」と案内している。メールで知らせるかどうかは公式情報を確認できなかった。

### Cited Findings
| 項目 | 事実 | 出典 |
|---|---|---|
| freee | 再認証が必要になると「ID/パスワード情報の再入力が求められています」と表示され、[認証ページへ]ボタンが出る | [freee 10957454687257](https://support.freee.co.jp/hc/ja/articles/10957454687257) |
| freee | 同期エラーのときは、カード会社サイトの利用明細と見比べて抜け漏れ・重複・支払総額のずれを確認し、サポートに問い合わせるよう案内 | [freee 口座が連携できない時](https://support.freee.co.jp/hc/ja/articles/203327720) |
| MF | ログイン情報が合わないと「設定エラー」、取得に失敗すると「連携に失敗しています」と表示。取れなかった明細は手入力かインポートで | [MFクラウド会計 エラーFAQ](https://biz.moneyforward.com/support/account/faq/error/er01.html)／[MF aggre-error](https://biz.moneyforward.com/support/tax-return/faq/error/aggre-error.html) |
| 弥生 | ログインエラーで自動更新がOffになる。予定欄には「未設定」「対象外」が出る | [弥生 26178](https://support.yayoi-kk.co.jp/faq_Subcontents.html?page_id=26178) |

### Inferences（推測）
- 推測：どのSaaSも「抜けがない」ことは**自分では確かめていない**。確かめる手段は、利用者がカード会社の請求額と突き合わせること。→ 自作アプリには「**月の請求確定額と、取り込んだ明細の合計を照らし合わせる**」機能と、「**最後に取得できた日が○日より前なら警告**」機能を入れると、抜けに気づける。

### Gaps
- freee・MFが同期エラーをメールやプッシュ通知で知らせるかどうか、公式の記述は見つからなかった。

---

## Q5. 各社は信頼性や保証について公式に何と言っているか

### Takeaway
**完全さは保証していない。** MFは「完全に再現する機能ではない」「取れない期間が生じる可能性」と明言している。freeeはカードによって「取得漏れや重複にご注意」と注意を出している。

### Cited Findings
- MF：連携先サイトの表示を「完全に再現する機能ではありません」 — [MF経費 FAQ er11](https://biz.moneyforward.com/support/expense/faq/accounts/er11.html)
- MF：連携先に表示されていても、システム上照会できない明細は取得しない。連携エラーで取得できない期間が生じる可能性がある — [MF FAQ s06](https://biz.moneyforward.com/support/account/faq/service/s06.html)
- freee：三井住友(Olive)は「取得漏れや重複にご注意ください」 — [freee 同期できる口座一覧](https://support.freee.co.jp/hc/ja/articles/360000408323)
- freee：カードの種類によって、同期の安定性や取得のタイミングが違う — 同上
- 弥生：明細を保持している期間内に取得する必要があるなど、制約がある — [弥生 口座連携の設定](https://support.yayoi-kk.co.jp/product/account-smart/smart_m_11.html)
- METI：APIはスクレイピングより正確で速い（＝スクレイピングは不安定、という整理） — [METI 資料](https://www.meti.go.jp/shingikai/mono_info_service/credit_card_api/pdf/001_06_00.pdf)

### Inferences（推測）
- 推測：「漏れなし・毎日更新」を**SaaS任せで保証する方法はない**。現実的なのは、①APIで連携できるカードを優先する、②自動取得＋失敗したらすぐ気づく仕組み（最終取得日の監視）、③月1回、請求確定額と照合する、の3重構え。
- 推測：自作アプリでカード明細を直接取るのは、スクレイピングでもAPIでも、電子決済等代行業の登録やカード会社との契約が必要になる可能性が高い。現実的なのは「freee/MFに取得させて、そのデータをAPIかCSVで受け取る」か「カード会社サイトからCSVをダウンロードして取り込む」。

### Gaps
- Moneytree（Moneytree LINK）の取得頻度・方式・保証について、公式情報は今回の検索で見つからなかった。
- 楽天・セゾン・AMEX・ニコスのAPI対応状況は未確認（Q1と同じ）。
