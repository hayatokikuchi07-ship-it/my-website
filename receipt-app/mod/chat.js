/* 秘書チャット — 写真と一言をチャットで送るだけで、取引一覧に入る（画面なし・ブラウザでも Apps Script でも同じコード）
 *
 * まねしたもの：
 *   freee「LINEで送るだけ」（LINEのグループに公式アカウントを入れ、写真を送るとファイルボックスに入る）
 *   Ramp の SMS レシート（使った直後に写真を返信するとカード明細にくっつく。足りないものは向こうから聞いてくる）
 * 自分の案：写真の前後10分以内に同じ人が送った一言を、その写真の「内容」にする。
 *          質問は1件ずつ送らず、まとめて番号付きで送り、「1 灯油」のように番号で答えてもらう。
 *
 * ここでやるのは「読み取り・組み合わせ・下書きの返事」だけ。突き合わせと集計は Core.compute、確定は人。
 * チャットの文は1通も消さずに state.chat.log に残す（チャットのアプリ側で履歴が消えても、こちらに残る）。
 */
(function (root) {
  'use strict';
  const Ch = {};
  const nfkc = s => String(s == null ? '' : s).normalize('NFKC');
  // 「お疲れ様 です 小松 です」のように単語ごとに空白を入れる人がいるので、日本語どうしの間の空白は詰める
  // ただし「灯油 山荘」のように区切りで入れた1〜3個の空白は残す
  const tidy = s => { const x = nfkc(s); return ((x.match(/(?<=[^\x00-\x7F])[ \t]+(?=[^\x00-\x7F])/g) || []).length >= 4 ? x.replace(/(?<=[^\x00-\x7F])[ \t]+(?=[^\x00-\x7F])/g, '') : x).replace(/(?<=\d)[ \t]+(?=[万千百円])|(?<=[万千])[ \t]+(?=\d)/g, '').trim(); };
  Ch.tidy = tidy;
  // 「1万2千円」「5千4百円」「3千円くらい」「¥12k」→ 数
  const kanjiYen = t => {
    let m = t.match(/(\d+(?:\.\d+)?)\s*万(?:\s*(\d+)\s*千)?(?:\s*(\d+)\s*百)?\s*円?/);
    if (m) return Math.round(+m[1] * 1e4 + (+(m[2] || 0)) * 1e3 + (+(m[3] || 0)) * 100);
    m = t.match(/(\d+(?:\.\d+)?)\s*千(?:\s*(\d+)\s*百)?\s*円?/); if (m) return Math.round(+m[1] * 1e3 + (+(m[2] || 0)) * 100);
    m = t.match(/¥\s*(\d+(?:\.\d+)?)\s*[kK](?![a-zA-Z])/); if (m) return Math.round(+m[1] * 1e3);
    return null;
  };
  const PAIR_MIN = 10;                 // 写真と一言を組にする時間（分）
  Ch.PAIR_MIN = PAIR_MIN;
  const mins = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 6e4;
  const ymd = d => d.toISOString().slice(0, 10);
  const jst = iso => new Date(Date.parse(iso) + 9 * 36e5);   // 日本時間の日付で考える

  /* ---------- 一言を読む ---------- */
  // 「タクシー 2,300円 現金 レシートなし 昨日」→ {amount, date, method, noReceipt, memo}
  Ch.parseNote = (text, at, from) => {
    const sur = from ? nfkc(from).split(/\s/)[0] : '';
    const t = sur ? tidy(text).replace(new RegExp('(^|[。、!！\\s]|です)' + sur.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(です|でございます)[。、!！\\s]*'), '$1') : tidy(text);
    const out = { amount: null, date: null, method: null, noReceipt: false, memo: t };
    // 金額：「¥2,300」「2,300円」「84円×10」。円が無ければ、日付・人数・量ではない3桁以上の数（「駐車場 800」「1280 現金」）
    const mul = t.match(/([\d,]+)\s*円?\s*[×xX*]\s*(\d+)\s*(枚|個|本|冊)?/);
    const am = t.match(/(?:¥\s*([\d,]+))|(?:([\d,]+)\s*円)/);
    const kj = kanjiYen(t);
    if (kj != null) out.amount = kj;
    else if (mul && (am || mul[3])) out.amount = +mul[1].replace(/,/g, '') * +mul[2];
    else if (am) out.amount = +(am[1] || am[2]).replace(/,/g, '');
    else {
      const bare = [...t.replace(/\d{1,4}\s*[\/／年]\s*\d{1,2}(\s*[\/／月]\s*\d{1,2})?\s*日?/g, ' ').matchAll(/(?<![\d.])(\d{1,3}(?:,\d{3})+|\d{3,7})(?![\d,.]|\s*(?:日|月|人|名|L|ℓ|リットル|枚|個|本|時|分|号|番|km|m|g|kg|%|泊|t))/g)].map(x => +x[1].replace(/,/g, ''));
      if (bare.length) out.amount = bare[bare.length - 1];
    }
    const base = jst(at || new Date().toISOString());
    let d = null;
    if (/一昨日|おととい/.test(t)) d = -2; else if (/昨日|きのう/.test(t)) d = -1; else if (/今日|きょう|さっき/.test(t)) d = 0;
    if (d != null) out.date = ymd(new Date(base.getTime() + d * 864e5));
    const dd = t.match(/(?:^|[^\d\/月])(\d{1,2})\s*日(?!本)/);
    if (dd && +dd[1] >= 1 && +dd[1] <= 31) { const y = base.getUTCFullYear(), mo = base.getUTCMonth() + 1; let c = `${y}-${String(mo).padStart(2, '0')}-${String(dd[1]).padStart(2, '0')}`; if (c > ymd(base)) c = ymd(new Date(Date.UTC(y, mo - 2, +dd[1]))); out.date = c; }
    const md = t.match(/(?:^|[^\d])(\d{1,2})\s*[\/月]\s*(\d{1,2})\s*日?(?!\d)/);
    if (md && +md[1] >= 1 && +md[1] <= 12 && +md[2] >= 1 && +md[2] <= 31) {
      let y = base.getUTCFullYear(); const cand = `${y}-${String(md[1]).padStart(2, '0')}-${String(md[2]).padStart(2, '0')}`;
      out.date = cand > ymd(base) ? `${y - 1}${cand.slice(4)}` : cand;
    }
    if (/現金|キャッシュ/.test(t)) out.method = '現金';
    else if (/カード|クレカ|VISA|JCB|AMEX|アメックス/i.test(t)) out.method = 'カード';
    out.noReceipt = /(レシート|領収書)\S{0,4}(どっか|どこか|なくし|無くし|失くし|見つから|見当たら|ない|無い|もらい忘れ|もらいわすれ|忘れ)/.test(t) || /レシート\s*(なし|無し|ない|無い|もらい忘れ|もらってない|なくし|紛失)|領収書\s*(なし|無し|ない|無い|もらい忘れ|なくし|紛失)/.test(t);
    out.memo = t.replace(/^(お疲れ様です|お疲れさまです|おつかれさまです|お疲れ様|おつです〜?|おつかれ〜?|こんにちは|おはようございます|おはよう)[!！。、〜\s\p{Extended_Pictographic}]*/u, '').replace(/(よろしく|宜しく)(お願い)?(します|致します|いたします)?[。!！\s]*$/, '').replace(/¥?\s*\d+(?:\.\d+)?\s*万(?:\s*\d+\s*千)?(?:\s*\d+\s*百)?\s*円?|¥?\s*\d+(?:\.\d+)?\s*千(?:\s*\d+\s*百)?\s*円?|¥\s*\d+(?:\.\d+)?\s*[kK]/, '').replace(/[\d,]+\s*円?\s*[×xX*]\s*\d+/, '').replace(/(?:¥\s*[\d,]+)|(?:[\d,]+\s*円)/, '').replace(out.amount != null && !am && !mul ? new RegExp('(?<![\\d,])' + out.amount.toLocaleString('en-US').replace(/,/g, ',?') + '(?![\\d,])') : /$^/, '').replace(/(?:^|\s)\d{1,2}\s*日(?!本)/, ' ').replace(/(レシート|領収書)\S{0,4}(なし|無し|ない|無い|もらい忘れ|もらいわすれ|忘れ\S*|もらってない|なくした|紛失|どっか\S*|見つから\S*|後日\S*|郵送\S*|後|あとで|明日)/, '')
      .replace(/(一昨日|おととい|昨日|きのう|今日|きょう)の?/, '').replace(/(?:^|\s)\d{1,2}\s*[\/月]\s*\d{1,2}\s*日?/, ' ')
      .replace(/で?(現金|カード|クレカ)(です|で|払い|払った|支払い)*/, '').replace(/\s+/g, ' ').replace(/^[\s、。,.]+|[\s、。,.]+$/g, '').replace(/^の\s*/, '').replace(/。\s*、/g, '。').trim();
    return out;
  };

  // 番号付きの答え：「1 灯油」「②私用」「3. 現金」。行が分かれていても、1行に並んでいてもよい
  const CIRC = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
  Ch.parseAnswers = (text, last) => {
    const t = String(text || '').replace(/最後(のは|は|の)?/, m => last ? ` ${last} ` : m).replace(/[①-⑳]/g, c => ` ${CIRC.indexOf(c) + 1} `);
    const s = tidy(t).replace(/^\s*秘書さん(へ|に)?[、,\s]*/, '').replace(/(一|1)番目|最初/g, ' 1 ').replace(/(二|2)番目/g, ' 2 ').replace(/(三|3)番目/g, ' 3 ').replace(/^\s*(あっ?|えっと|えーと|すみません|すいません|ごめん(なさい)?|追加で?|それと)[、,!！。\s]*/, '');
    // 番号の区切り：空白・読点のあと、または文字の直後（「1現金2はお客さん」）。金額や日付の数字は番号にしない
    const re = /(?:^|\s|、|,|(?<=[^\d,.\/]))(\d{1,2})(?![\d,.]|\s*(?:円|日|月|人|L|枚|個|本|時|分|千|万|百|[kK]))\s*[.．:：、)）]?\s*(?:番(?:は|目)?|は)?\s*(?=\S)/g; const hits = [];
    let m; while ((m = re.exec(s))) hits.push({ n: +m[1], at: m.index + m[0].length, from: m.index });
    if (!hits.length) return [];
    // 先頭が番号で始まらない文は答えではない（「タクシー 2300円」などの数字を番号と取らない）
    if (s.slice(0, hits[0].from).trim()) return [];
    return hits.map((h, i) => ({ n: h.n, text: s.slice(h.at, i + 1 < hits.length ? hits[i + 1].from : s.length).replace(/^[\s、,]+|[\s、,。]+$/g, '') })).filter(a => a.text);
  };

  const isGreeting = t => { const x = nfkc(t).trim(); return /^(ありがと|了解|りょうかい|OK|おk|おけ|はい|よろしく|お疲れ|おつかれ|おつです|おつ〜|おはよう|こんにちは|こんばんは|ごちそうさま|助かり|👍|🙏|🙇)/i.test(x) || (/ありがと|よろしく|ごちそうさま|助かる/.test(x) && x.length < 40) || /^[\p{Extended_Pictographic}\s]+$/u.test(x); };

  /* ---------- 送られた順に、取引一覧の材料へ ---------- */
  // msg：{id, at, from, text?, photo?(写真のid), ocr?(写真の文字)}。同じ id は2回入れない。
  // 返り値：{added:[…], replies:[{to, text}]}（返事の下書き。送るのは受け口の役目）
  Ch.apply = (S, msgs, Core) => {
    S.chat = S.chat || { log: [], asked: [] };
    S.receipts = S.receipts || []; S.overrides = S.overrides || {}; S.decisions = S.decisions || []; S.history = S.history || [];
    const seen = new Set(S.chat.log.map(m => m.id));
    const out = { added: [], replies: [] };
    msgs.slice().sort((a, b) => String(a.at).localeCompare(String(b.at))).forEach(m => {
      if (!m || !m.id || seen.has(m.id)) return; seen.add(m.id);
      S.chat.log.push(m);
      if (m.type === 'asked') { S.chat.asked.push({ at: m.at, to: m.to || '', items: m.items }); return; }
      const r = one(S, m, Core); if (r) { out.added.push(m.id); if (r.reply) out.replies.push({ to: m.from, text: r.reply }); }
    });
    return out;
  };

  const recOf = (S, msgId) => S.receipts.find(r => r.chat === msgId);
  const log = (S, m, target, field, from, to) => S.history.push({ ts: m.at, user: (m.from || '') + '（チャット）', target, field, from, to });
  const yen = n => n == null ? '' : '¥' + Number(n).toLocaleString('ja-JP');
  const md = d => d ? d.slice(5).replace('-', '/') : '';

  const within = (a, b, min) => Date.parse(a) <= Date.parse(b) && mins(a, b) <= min;
  // 人に回す：その場で決めず、経理の人がアプリで見る（S.chat.human）。秘書なら「確認してお返事します」と言う所
  const human = (S, m, kind, target, why) => { (S.chat.human = S.chat.human || []).push({ id: m.id, at: m.at, from: m.from, kind, target: target || null, text: m.text || '', why }); m.res = Object.assign(m.res || {}, { human: kind }); };
  const FIX = /間違え|まちがえ|違う|ちがう|じゃなくて|ではなく|訂正|抜い[てと]|引い[てと]|除い[てと]|なしで|取り消し|(さっき|先程|先ほど|今)の(は|やつ)?(なし|無し|ナシ)|と書きましたが|と言いましたが|の方でした|ではなく/;
  const REF = /さっき|先ほど|さきほど|先程|今の|^\s*[↑⬆]/;
  const REF_DAY = /昨日の|きのうの|先日の|おとといの/;
  const CONT_MIN = 3;   // 同じ人が3分以内に続けて送ったものは、1つの話として読む
  const QUESTION = /秘書さん|[?？]\s*$|(いい|大丈夫|なる|ですか|ますか)[?？]|経費に(なる|できる)/;
  const INCOME = /(もらい|貰い|受け取り|受取り|いただき|頂き)(ました|った)|入金(され|あり)|売上|売り上げ|レジ締め|レジ精算|お客さんに(書いた|渡した|出した)領収書/;
  const INCOME_DOC = /レジ締め|精算レポート|売上合計|総売上|点検レポート|控え/;

  function one(S, m, Core) {
    const mine = S.chat.log.filter(x => x.from === m.from && x.id !== m.id && x.type !== 'asked' && x.from !== '秘書');
    m.res = {};
    if (m.photo) {
      const r = { id: 'c_' + m.id + '.jpg', photo: m.photo, text: m.ocr || '', memo: '', memoFrom: [], uploaded_at: m.at, uploaded_by: m.from, chat: m.id };
      const cap = String(m.text || '').trim();
      if (cap && !QUESTION.test(tidy(cap))) { r.memo = Ch.parseNote(cap, m.at, m.from).memo || tidy(cap); r.memoFrom.push(m.id); }
      const e = Core && r.text ? Core.readReceipt(r.text, r) : null;
      // 先に文字だけで送っていた支払い（「レシートは明日」）と同じ金額なら、そのレシートとして1件にまとめる
      // 金額が「くらい」のときや「レシートは後で」と言っていたときは、1割の違いまで同じものとみなす（違いは人が確かめる）
      // 写真に別の一言（「切手代です」など）が付いているときは、金額がぴったりの時だけ
      const near = x => x.manual.total === e.total || (!cap && (x.approx || x.receiptLater) && Math.abs(x.manual.total - e.total) <= x.manual.total * 0.1);
      const tr = e && e.total != null && S.receipts.filter(x => x.textOnly && !x.mergedInto && x.uploaded_by === m.from && x.manual && near(x) && within(x.uploaded_at, m.at, 7 * 1440)).sort((a, b) => Math.abs(a.manual.total - e.total) - Math.abs(b.manual.total - e.total))[0];
      if (tr && tr.manual.total !== e.total) human(S, m, 'amount', [tr.chat, m.id], `先に聞いた金額 ${yen(tr.manual.total)} とレシートの ${yen(e.total)} が違う（レシートの方で記録）`);
      if (tr) { tr.mergedInto = r.id; if (!r.memo) { r.memo = tr.memo; r.memoFrom.push(tr.chat); } m.res.linked = tr.chat; }
      // 写真の少し前に送った一言（同じ人・10分以内）。続けて何枚か送ったときは、その全部に同じ一言
      {
        const waits = mine.filter(x => !x.photo && x.res && x.res.act === 'wait' && within(x.at, m.at, /今から|これから|このあと|この後/.test(x.text || '') ? 60 : PAIR_MIN));
        const prevs = waits.filter(x => within(x.at, waits[waits.length - 1].at, CONT_MIN));
        if (prevs.length) { r.memo = prevs.map(x => Ch.parseNote(x.text, x.at).memo || tidy(x.text)).join(' '); r.memoBefore = true; }
        prevs.forEach(x => { r.memoFrom.push(x.id); x.res.used = (x.res.used || []).concat(m.id); });
      }
      // 読めない写真のすぐあとに撮り直したもの
      if (e && !e.problems.length) {
        const old = mine.filter(x => x.photo && within(x.at, m.at, 3)).map(x => recOf(S, x.id)).filter(x => x && !x.retakeBy && Core.readReceipt(x.text, x).problems.length).pop();
        if (old) { old.retakeBy = r.id; m.res.retakeOf = old.chat; if (!r.memo && old.memo) { r.memo = old.memo; r.memoFrom.push(...old.memoFrom); } }
      }
      S.receipts.push(r); log(S, m, r.id, 'チャットで受け取り', '', r.memo);
      m.res.act = 'receipt';
      // 売上の控え・レジ締めなど、お金を受け取った側の紙：経費にしない判断は人がする
      if (INCOME.test(tidy(cap)) || INCOME_DOC.test(r.text)) { human(S, m, 'income', m.id, 'お金を受け取った側の紙かも（経費ではないかも）'); return { reply: '受け取りました。売上の分のようなので、経理の方に伝えておきます' }; }
      const what = e && e.total != null ? `${e.store ? e.store + ' ' : ''}${yen(e.total)}${e.date ? '（' + md(e.date) + '）' : ''}` : '写真';
      if (tr) return { reply: `受け取りました：${what}。先に送ってもらった「${tr.memo}」のレシートとして1件にしました` };
      return { reply: r.memo ? `受け取りました：${what}「${r.memo}」` : `受け取りました：${what}。何に使いましたか？（一言でOK）` };
    }
    const t = tidy(m.text); if (!t) return null;
    const note = Ch.parseNote(t, m.at, m.from);
    if (isGreeting(t) && note.amount == null) { m.res.act = 'ignore'; return null; }
    // 0) 続けて送った一言（同じ人・3分以内）：前の話の続きとして、前のメッセージが入れた所に足す
    const prevMsg = S.chat.log.filter(x => x.from === m.from && x.id !== m.id && x.type !== 'asked' && Date.parse(x.at) <= Date.parse(m.at)).pop();
    if (prevMsg && prevMsg.res && within(prevMsg.at, m.at, CONT_MIN) && !Ch.parseAnswers(t).length && !(QUESTION.test(t) && note.amount == null)) {
      const pr = prevMsg.res, add = note.memo || t;
      const recs = pr.act === 'memo' ? [].concat(pr.target || []).map(id => recOf(S, id)).filter(Boolean) : (pr.act === 'receipt' || pr.act === 'noreceipt') ? [recOf(S, prevMsg.id)].filter(r => r && r.memo && (r.memoFrom || []).includes(prevMsg.id)) : [];
      if (recs.length && !(FIX.test(t) && !/なし|無し/.test(add) === false)) {
        recs.forEach(r => {
          if (r.textOnly) { if (note.noReceipt) r.noReceipt = true; if (note.method) { r.manual.cash = note.method === '現金'; r.manual.card = note.method === 'カード'; } if (r.manual.total == null && note.amount != null) r.manual.total = note.amount; if (/くらい|ぐらい|位|ほど|約/.test(t)) r.approx = true; }
          r.memo = r.memo ? `${r.memo} ${add}` : add; r.memoFrom = (r.memoFrom || []).concat(m.id); log(S, m, r.id, '内容（続き）', '', add);
        });
        m.res.act = 'memo'; m.res.target = recs.map(r => r.chat); m.res.cont = true;
        if (FIX.test(t)) { human(S, m, 'correction', recs[0].chat, '本人からの訂正'); m.res.act = 'correction'; m.res.target = recs[0].chat; return { reply: '分かりました、直しておきます（経理の方が確認します）' }; }
        return null;   // 続きには毎回返事をしない
      }
      if (pr.act === 'correction' && pr.target) { const h = (S.chat.human || []).filter(x => x.id === prevMsg.id).pop(); if (h) h.text += '\n' + t; m.res.act = 'correction'; m.res.target = pr.target; m.res.cont = true; human(S, m, 'correction', pr.target, '本人からの訂正（続き）'); return null; }
      if (pr.act === 'answer' && (pr.n || []).length) { const k = pr.n[pr.n.length - 1], q = (pr.asked || {})[k]; if (q) { setOv(S, m, q.tx, 'memo', `チャットの答え（続き）：${t}`); } m.res.act = 'answer'; m.res.n = [k]; m.res.cont = true; return null; }
      if (pr.act === 'wait' && note.amount != null) {
        // 「年末の大掃除で洗剤とか買った」→「3千円くらい」：前の一言と合わせて、レシートのない支払いにする
        note.memo = [Ch.parseNote(prevMsg.text, prevMsg.at).memo || tidy(prevMsg.text), note.memo].filter(Boolean).join(' '); m.res.joined = prevMsg.id; pr.used = [m.id];
        if (!note.date) note.date = Ch.parseNote(prevMsg.text, prevMsg.at).date;
      }
    }
    // 1) 番号付きの答え（直前に送った質問への答え）
    const asked = S.chat.asked.filter(a => !a.to || a.to === m.from).filter(a => Date.parse(a.at) <= Date.parse(m.at)).pop();
    const ans = Ch.parseAnswers(t, asked ? asked.items.length : 0);
    if (ans.length && asked) {
      const done = [], unsure = [];
      ans.forEach(a => {
        const q = asked.items.find(i => i.n === a.n); if (!q) return;
        S.chat.answered = S.chat.answered || {};
        // ほかの人がもう答えていた：食い違うかもしれないので人に回す
        const before = S.chat.answered[q.tx];
        if (before && before.by !== m.from) { unsure.push(a.n); setOv(S, m, q.tx, 'memo', `チャットの答え（${m.from}・${before.by}と別の答え）：${a.text}`); human(S, m, 'conflict', q.tx, `${a.n} 番に ${before.by} さんも答えている（${before.text}）`); return; }
        if (/わから|分から|不明|たぶん|多分|かも|[?？]/.test(a.text)) { unsure.push(a.n); setOv(S, m, q.tx, 'memo', `チャットの答え（はっきりしない）：${a.text}`); S.chat.answered[q.tx] = { at: m.at, by: m.from, text: a.text, unsure: true }; return; }
        if (answer(S, m, q, a.text)) { done.push(a.n); S.chat.answered[q.tx] = { at: m.at, by: m.from, text: a.text }; }
      });
      m.res.act = 'answer'; m.res.n = done.concat(unsure); m.res.asked = Object.fromEntries(asked.items.map(i => [i.n, { tx: i.tx }]));
      if (unsure.length) human(S, m, 'unsure', null, `答えがはっきりしない（${unsure.join('・')} 番）`);
      if (done.length || unsure.length) return { reply: `${done.length ? done.join('・') + ' 番、記録しました。' : ''}${unsure.length ? unsure.join('・') + ' 番は経理の方が確認します。' : ''}ありがとうございます` };
    }
    // 2) 秘書への質問・売上の受け取り：その場で決めない
    if (QUESTION.test(t) && note.amount == null) { human(S, m, 'question', null, '秘書への質問'); m.res.act = 'human'; return { reply: '経理の方に確認して、お返事します' }; }
    if (INCOME.test(t) && !/払|買/.test(t)) {
      const ph = mine.filter(x => x.photo && within(x.at, m.at, PAIR_MIN)).map(x => recOf(S, x.id)).filter(r => r && !r.memo).pop();
      if (ph) { ph.memo = t; ph.memoFrom.push(m.id); m.res.target = [ph.chat]; }
      human(S, m, 'income', ph ? ph.chat : null, 'お金を受け取った話（支出ではない）'); m.res.act = ph ? 'memo' : 'human'; return { reply: '受け取ったお金の件ですね。経理の方に伝えておきます' }; }
    // 3) 同じ人の最近の写真（10分以内。「さっきの」「↑」があれば2時間以内）
    const span = REF_DAY.test(t) ? 2 * 1440 : REF.test(t) ? 120 : PAIR_MIN;
    const photos = mine.filter(x => x.photo && within(x.at, m.at, span)).map(x => recOf(S, x.id)).filter(Boolean);
    const lastRec = S.receipts.filter(x => x.uploaded_by === m.from && !x.mergedInto && within(x.uploaded_at, m.at, REF.test(t) || REF_DAY.test(t) ? 1440 : 120)).pop();
    if (FIX.test(t) && lastRec) {
      lastRec.memo = lastRec.memo ? `${lastRec.memo}／本人より：${t}` : `本人より：${t}`; log(S, m, lastRec.id, '内容（訂正）', '', t);
      human(S, m, 'correction', lastRec.chat, '本人からの訂正'); m.res.act = 'correction'; m.res.target = lastRec.chat;
      return { reply: '分かりました、直しておきます（経理の方が確認します）' };
    }
    // 内容が空の写真（最後に続けて送った分）、または前置きの一言しかない写真
    const last = photos[photos.length - 1];
    let burst = last ? photos.filter(r => mins(r.uploaded_at, last.uploaded_at) <= 3) : [];
    let empty = burst.filter(r => !r.memo);
    const pre = !empty.length && burst.filter(r => r.memoBefore && !r.memoAfter);
    if (!empty.length && pre && pre.length) empty = pre;
    if (empty.length && !note.noReceipt) {
      // 「上から順に 灯油、ガソリン、昼飯」：数が写真と同じなら1枚ずつ
      const parts = /順に|それぞれ|順番/.test(t) ? (note.memo || t).replace(/^.*?(順に|それぞれ|順番に?)\s*/, '').split(/[、,，・\/]\s*|\s+/).filter(Boolean) : [];
      const each = parts.length === empty.length && empty.length > 1;
      empty.forEach((r, i) => { const v = each ? parts[i] : (note.memo || t); r.memo = r.memo ? `${r.memo} ${v}` : v; r.memoFrom.push(m.id); r.memoAfter = true; log(S, m, r.id, '内容', '', r.memo); });
      if (each) { m.res.act = 'memo'; m.res.target = empty.map(r => r.chat); return { reply: `${empty.length}枚、上から順に「${parts.join('」「')}」で記録しました` }; }
      // 写真に金額が読めず、一言に金額がある：本人の記憶の金額として入れる（人が確かめる）
      if (empty.length === 1 && note.amount != null && Core) { const r = empty[0], e = Core.readReceipt(r.text, r); if (e.total == null) { r.manual = { ...(r.manual || {}), total: note.amount, ...(e.date ? { date: e.date } : {}), ...(e.store ? { store: e.store } : {}) }; human(S, m, 'amount', r.chat, '金額は本人の記憶'); } }
      const tot = new Set(empty.map(r => Core && r.text ? Core.readReceipt(r.text, r).total : null));
      if (empty.length > 1 && tot.size > 1) human(S, m, 'multi', empty.map(r => r.chat), '1つの一言で何枚か（別々の用途かも）');
      m.res.act = 'memo'; m.res.target = empty.map(r => r.chat);
      return { reply: empty.length > 1 ? `${empty.length}枚とも「${note.memo || t}」で記録しました（別々なら教えてください）` : `「${empty[0].memo}」で記録しました` };
    }
    // 4) 金額が書いてある一言：レシートのない支払いとして残す（あとで写真が来たら1件にまとめる）
    if (note.amount != null) {
      const r = { id: 'c_' + m.id + '.txt', text: '', memo: note.memo, memoFrom: [m.id].concat(m.res.joined ? [m.res.joined] : []), approx: /くらい|ぐらい|位|ほど|約|確か|たしか/.test(t), receiptLater: /レシート\S{0,3}(後|あと|明日|後日|郵送)|領収書\S{0,6}(後日|郵送|あと)/.test(t), uploaded_at: m.at, uploaded_by: m.from, chat: m.id, textOnly: true, noReceipt: note.noReceipt,
        manual: { date: note.date || ymd(jst(m.at)), total: note.amount, store: note.memo.split(/\s/)[0] || '', cash: note.method === '現金', card: note.method === 'カード' } };
      S.receipts.push(r); log(S, m, r.id, 'チャットで受け取り（文字だけ）', '', t);
      m.res.act = 'noreceipt';
      return { reply: `記録しました：${md(r.manual.date)} ${yen(note.amount)}「${note.memo}」${note.noReceipt ? '（レシートなし）' : '。レシートがあれば写真も送ってください'}` };
    }
    // 5) それ以外の一言は、このあと来る写真の内容として待つ（返事はしない。秘書も毎回は返事しない）
    m.res.act = 'wait';
    return null;
  }

  // 質問への答えを書き込む。q：{n, kind, tx(取引のid), receipt?, row?}
  function answer(S, m, q, text) {
    const note = Ch.parseNote(text, m.at);
    if (q.receipt) {
      const r = S.receipts.find(x => x.id === q.receipt);
      if ((q.kind === 'unknownpay' || q.kind === 'mixed' || q.kind === 'cardmissing') && note.method === '現金') { S.decisions.push({ type: 'cash', receipt: q.receipt, by: 'チャット' }); log(S, m, q.receipt, '支払い方法', '', '現金'); }
      if (r && note.memo && !r.memo) { r.memo = note.memo; log(S, m, r.id, '内容', '', note.memo); }
      else if (note.memo) { setOv(S, m, q.tx, 'memo', 'チャットの答え：' + text); }
      return true;
    }
    if (q.tx) {
      if (note.memo) setOv(S, m, q.tx, 'content', note.memo);
      if (note.noReceipt) setOv(S, m, q.tx, 'memo', 'チャットの答え：レシートなし');
      return true;
    }
    return false;
  }
  function setOv(S, m, id, k, v) { S.overrides[id] = S.overrides[id] || {}; log(S, m, id, k, S.overrides[id][k] || '', v); S.overrides[id][k] = v; }

  /* ---------- まとめて聞く ---------- */
  // その人にしか分からないことだけを聞く（どのレシートか・二重かなどの経理の判断は、経理の人がアプリで決める）
  const ASK_KINDS = { noevidence: 'のレシートがありません。何の支払いですか？（写真があれば送ってください）', refund: 'は返金です。何の返金ですか？', unknownpay: 'は現金とカード、どちらで払いましたか？', mixed: 'は現金とカード、どちらで払いましたか？', cardmissing: 'はカードの明細に見当たりません。どのカードで払いましたか？（現金なら「現金」）' };
  Ch.questions = (S, R, opt) => {
    opt = opt || {}; const max = opt.max || 10;
    const txBy = new Map(R.tx.map(t => [t.id, t])), items = [], seenTx = new Set(Object.keys((S.chat && S.chat.answered) || {}));
    R.whatIs.forEach(w => {
      if (!ASK_KINDS[w.kind]) return;
      const id = 'T:' + (w.row || w.receipt), t = txBy.get(id); if (!t || seenTx.has(id)) return; seenTx.add(id);
      const rec = w.receipt && S.receipts.find(r => r.id === w.receipt);
      if (opt.to && rec && rec.uploaded_by && rec.uploaded_by !== opt.to) return;
      items.push({ kind: w.kind, tx: id, receipt: w.receipt || null, row: w.row || null, text: `${md(t.date)} ${t.payee || '？'} ${yen(t.amount)} ${ASK_KINDS[w.kind]}` });
    });
    R.tx.forEach(t => {
      if (seenTx.has(t.id) || t.status !== '確認待ち' || !(t.flags || []).includes('内容なし') || t.transfer) return;
      const rec = t.evidence.map(e => S.receipts.find(r => r.id === e)).find(Boolean);
      if (opt.to && rec && rec.uploaded_by && rec.uploaded_by !== opt.to) return;
      seenTx.add(t.id); items.push({ kind: 'content', tx: t.id, receipt: rec ? rec.id : null, text: `${md(t.date)} ${t.payee || '？'} ${yen(t.amount)} は何に使いましたか？` });
    });
    const list = items.slice(0, max).map((x, i) => ({ ...x, n: i + 1 }));
    if (!list.length) return null;
    const text = `確認させてください（${list.length}件${items.length > max ? `／ほか${items.length - max}件は次回` : ''}）。\n` + list.map(x => `${x.n}. ${x.text}`).join('\n') + '\n\n番号を付けて返信してください（例：「1 灯油」「2 現金」）。分かるものだけで大丈夫です。';
    return { items: list, text, rest: Math.max(0, items.length - max) };
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = Ch; else root.Chat = Ch;
})(typeof self !== 'undefined' ? self : this);
