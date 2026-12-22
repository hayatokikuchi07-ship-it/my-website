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
  const PAIR_MIN = 10;                 // 写真と一言を組にする時間（分）
  Ch.PAIR_MIN = PAIR_MIN;
  const mins = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 6e4;
  const ymd = d => d.toISOString().slice(0, 10);
  const jst = iso => new Date(Date.parse(iso) + 9 * 36e5);   // 日本時間の日付で考える

  /* ---------- 一言を読む ---------- */
  // 「タクシー 2,300円 現金 レシートなし 昨日」→ {amount, date, method, noReceipt, memo}
  Ch.parseNote = (text, at) => {
    const t = nfkc(text).trim();
    const out = { amount: null, date: null, method: null, noReceipt: false, memo: t };
    // 金額：「¥2,300」「2,300円」「84円×10」。円が無ければ、日付・人数・量ではない3桁以上の数（「駐車場 800」「1280 現金」）
    const mul = t.match(/([\d,]+)\s*円?\s*[×xX*]\s*(\d+)\s*(枚|個|本|冊)?/);
    const am = t.match(/(?:¥\s*([\d,]+))|(?:([\d,]+)\s*円)/);
    if (mul && (am || mul[3])) out.amount = +mul[1].replace(/,/g, '') * +mul[2];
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
    out.noReceipt = /レシート\s*(なし|無し|ない|無い|もらい忘れ|もらってない|なくし|紛失)|領収書\s*(なし|無し|ない|無い|もらい忘れ|なくし|紛失)/.test(t);
    out.memo = t.replace(/[\d,]+\s*円?\s*[×xX*]\s*\d+/, '').replace(/(?:¥\s*[\d,]+)|(?:[\d,]+\s*円)/, '').replace(out.amount != null && !am && !mul ? new RegExp('(?<![\\d,])' + out.amount.toLocaleString('en-US').replace(/,/g, ',?') + '(?![\\d,])') : /$^/, '').replace(/(?:^|\s)\d{1,2}\s*日(?!本)/, ' ').replace(/(レシート|領収書)\s*(なし|無し|ない|無い|もらい忘れ|もらってない|なくした|紛失)/, '')
      .replace(/一昨日|おととい|昨日|きのう|今日|きょう/, '').replace(/(?:^|\s)\d{1,2}\s*[\/月]\s*\d{1,2}\s*日?/, ' ')
      .replace(/で?(現金|カード|クレカ)(です|で|払い|払った|支払い)*/, '').replace(/\s+/g, ' ').replace(/^[\s、。,.]+|[\s、。,.]+$/g, '').replace(/^の\s*/, '').replace(/。\s*、/g, '。').trim();
    return out;
  };

  // 番号付きの答え：「1 灯油」「②私用」「3. 現金」。行が分かれていても、1行に並んでいてもよい
  const CIRC = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
  Ch.parseAnswers = text => {
    const t = String(text || '').replace(/[①-⑳]/g, c => ` ${CIRC.indexOf(c) + 1} `);
    const s = nfkc(t).replace(/^\s*(あっ?|えっと|えーと|すみません|すいません|ごめん(なさい)?|追加で?|それと)[、,!！。\s]*/, '');
    // 番号の区切り：空白・読点のあと、または文字の直後（「1現金2はお客さん」）。金額や日付の数字は番号にしない
    const re = /(?:^|\s|、|,|(?<=[^\d,.\/]))(\d{1,2})(?![\d,]|\s*(?:円|日|月|人|L|枚|個|本|時|分))\s*[.．:：、)）]?\s*(?:番(?:は|目)?|は)?\s*(?=\S)/g; const hits = [];
    let m; while ((m = re.exec(s))) hits.push({ n: +m[1], at: m.index + m[0].length, from: m.index });
    if (!hits.length) return [];
    // 先頭が番号で始まらない文は答えではない（「タクシー 2300円」などの数字を番号と取らない）
    if (s.slice(0, hits[0].from).trim()) return [];
    return hits.map((h, i) => ({ n: h.n, text: s.slice(h.at, i + 1 < hits.length ? hits[i + 1].from : s.length).replace(/^[\s、,]+|[\s、,。]+$/g, '') })).filter(a => a.text);
  };

  const isGreeting = t => { const x = nfkc(t).trim(); return /^(ありがと|了解|りょうかい|OK|おk|おけ|はい|よろしく|お疲れ|おつかれ|おはよう|こんにちは|こんばんは|ごちそうさま|助かり|👍|🙏|🙇)/i.test(x) || (/ありがと|よろしく|ごちそうさま|助かる/.test(x) && x.length < 40) || /^[\p{Extended_Pictographic}\s]+$/u.test(x); };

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
  const FIX = /間違え|まちがえ|違う|ちがう|じゃなくて|ではなく|訂正|抜い[てと]|引い[てと]|除い[てと]|なしで|取り消し/;
  const REF = /さっき|先ほど|さきほど|今の|^\s*[↑⬆]/;
  const QUESTION = /秘書さん|[?？]\s*$|(いい|大丈夫|なる|ですか|ますか)[?？]|経費に(なる|できる)/;
  const INCOME = /(もらい|貰い|受け取り|受取り|いただき|頂き)(ました|った)|入金(され|あり)|売上|売り上げ/;

  function one(S, m, Core) {
    const mine = S.chat.log.filter(x => x.from === m.from && x.id !== m.id && x.type !== 'asked' && x.from !== '秘書');
    m.res = {};
    if (m.photo) {
      const r = { id: 'c_' + m.id + '.jpg', photo: m.photo, text: m.ocr || '', memo: '', memoFrom: [], uploaded_at: m.at, uploaded_by: m.from, chat: m.id };
      const cap = String(m.text || '').trim();
      if (cap && !QUESTION.test(cap)) { r.memo = Ch.parseNote(cap, m.at).memo || nfkc(cap); r.memoFrom.push(m.id); }
      const e = Core && r.text ? Core.readReceipt(r.text, r) : null;
      // 先に文字だけで送っていた支払い（「レシートは明日」）と同じ金額なら、そのレシートとして1件にまとめる
      const tr = e && e.total != null && S.receipts.find(x => x.textOnly && !x.mergedInto && x.uploaded_by === m.from && x.manual && x.manual.total === e.total && within(x.uploaded_at, m.at, 3 * 1440));
      if (tr) { tr.mergedInto = r.id; if (!r.memo) { r.memo = tr.memo; r.memoFrom.push(tr.chat); } m.res.linked = tr.chat; }
      // 写真の少し前に送った一言（同じ人・10分以内）。続けて何枚か送ったときは、その全部に同じ一言
      if (!r.memo) {
        const prev = mine.filter(x => !x.photo && x.res && x.res.act === 'wait' && within(x.at, m.at, /今から|これから|このあと|この後/.test(x.text || '') ? 60 : PAIR_MIN)).pop();
        if (prev) { r.memo = Ch.parseNote(prev.text, prev.at).memo || nfkc(prev.text); r.memoFrom.push(prev.id); r.memoBefore = true; prev.res.used = (prev.res.used || []).concat(m.id); }
      }
      // 読めない写真のすぐあとに撮り直したもの
      if (e && !e.problems.length) {
        const old = mine.filter(x => x.photo && within(x.at, m.at, 3)).map(x => recOf(S, x.id)).filter(x => x && !x.retakeBy && Core.readReceipt(x.text, x).problems.length).pop();
        if (old) { old.retakeBy = r.id; m.res.retakeOf = old.chat; if (!r.memo && old.memo) { r.memo = old.memo; r.memoFrom.push(...old.memoFrom); } }
      }
      S.receipts.push(r); log(S, m, r.id, 'チャットで受け取り', '', r.memo);
      m.res.act = 'receipt';
      const what = e && e.total != null ? `${e.store ? e.store + ' ' : ''}${yen(e.total)}${e.date ? '（' + md(e.date) + '）' : ''}` : '写真';
      if (tr) return { reply: `受け取りました：${what}。先に送ってもらった「${tr.memo}」のレシートとして1件にしました` };
      return { reply: r.memo ? `受け取りました：${what}「${r.memo}」` : `受け取りました：${what}。何に使いましたか？（一言でOK）` };
    }
    const t = nfkc(m.text).trim(); if (!t) return null;
    const note = Ch.parseNote(t, m.at);
    if (isGreeting(t) && note.amount == null) { m.res.act = 'ignore'; return null; }
    // 1) 番号付きの答え（直前に送った質問への答え）
    const ans = Ch.parseAnswers(t);
    const asked = S.chat.asked.filter(a => !a.to || a.to === m.from).filter(a => Date.parse(a.at) <= Date.parse(m.at)).pop();
    if (ans.length && asked) {
      const done = [], unsure = [];
      ans.forEach(a => {
        const q = asked.items.find(i => i.n === a.n); if (!q) return;
        S.chat.answered = S.chat.answered || {};
        if (/わから|分から|不明|たぶん|多分|かも|[?？]/.test(a.text)) { unsure.push(a.n); setOv(S, m, q.tx, 'memo', `チャットの答え（はっきりしない）：${a.text}`); S.chat.answered[q.tx] = { at: m.at, by: m.from, text: a.text, unsure: true }; return; }
        if (answer(S, m, q, a.text)) { done.push(a.n); S.chat.answered[q.tx] = { at: m.at, by: m.from, text: a.text }; }
      });
      m.res.act = 'answer'; m.res.n = done.concat(unsure);
      if (unsure.length) human(S, m, 'unsure', null, `答えがはっきりしない（${unsure.join('・')} 番）`);
      if (done.length || unsure.length) return { reply: `${done.length ? done.join('・') + ' 番、記録しました。' : ''}${unsure.length ? unsure.join('・') + ' 番は経理の方が確認します。' : ''}ありがとうございます` };
    }
    // 2) 秘書への質問・売上の受け取り：その場で決めない
    if (QUESTION.test(t) && note.amount == null) { human(S, m, 'question', null, '秘書への質問'); m.res.act = 'human'; return { reply: '経理の方に確認して、お返事します' }; }
    if (INCOME.test(t) && !/払|買/.test(t)) { human(S, m, 'income', null, 'お金を受け取った話（支出ではない）'); m.res.act = 'human'; return { reply: '受け取ったお金の件ですね。経理の方に伝えておきます' }; }
    // 3) 同じ人の最近の写真（10分以内。「さっきの」「↑」があれば2時間以内）
    const span = REF.test(t) ? 120 : PAIR_MIN;
    const photos = mine.filter(x => x.photo && within(x.at, m.at, span)).map(x => recOf(S, x.id)).filter(Boolean);
    const lastRec = S.receipts.filter(x => x.uploaded_by === m.from && !x.mergedInto && within(x.uploaded_at, m.at, 120)).pop();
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
      empty.forEach(r => { r.memo = r.memo ? `${r.memo} ${note.memo || t}` : (note.memo || t); r.memoFrom.push(m.id); r.memoAfter = true; log(S, m, r.id, '内容', '', r.memo); });
      // 写真に金額が読めず、一言に金額がある：本人の記憶の金額として入れる（人が確かめる）
      if (empty.length === 1 && note.amount != null && Core) { const r = empty[0], e = Core.readReceipt(r.text, r); if (e.total == null) { r.manual = { ...(r.manual || {}), total: note.amount, ...(e.date ? { date: e.date } : {}), ...(e.store ? { store: e.store } : {}) }; human(S, m, 'amount', r.chat, '金額は本人の記憶'); } }
      const tot = new Set(empty.map(r => Core && r.text ? Core.readReceipt(r.text, r).total : null));
      if (empty.length > 1 && tot.size > 1) human(S, m, 'multi', empty.map(r => r.chat), '1つの一言で何枚か（別々の用途かも）');
      m.res.act = 'memo'; m.res.target = empty.map(r => r.chat);
      return { reply: empty.length > 1 ? `${empty.length}枚とも「${note.memo || t}」で記録しました（別々なら教えてください）` : `「${empty[0].memo}」で記録しました` };
    }
    // 4) 金額が書いてある一言：レシートのない支払いとして残す（あとで写真が来たら1件にまとめる）
    if (note.amount != null) {
      const r = { id: 'c_' + m.id + '.txt', text: '', memo: note.memo, memoFrom: [m.id], uploaded_at: m.at, uploaded_by: m.from, chat: m.id, textOnly: true, noReceipt: note.noReceipt,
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
