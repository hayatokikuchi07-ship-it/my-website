/* 画面：秘書チャット
 * 本番では、使う人は LINE など普段のチャットで「秘書」に送るだけ（このアプリは開かない）。
 * この画面は ①送られたものの記録（チャット側で履歴が消えても、ここに全部残る） ②試しに送ってみる、のためのもの。
 * 読み取り・組み合わせは mod/chat.js。突き合わせは Core.compute。確定は経理の人。
 */
(function () {
  'use strict';
  const A = window.App, C = window.Core, Ch = window.Chat;
  const { esc } = A;
  const S = () => A.S;
  const BOT = '秘書';
  const hhmm = iso => { const d = new Date(Date.parse(iso) + 9 * 36e5); return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };

  // 受け取ったものを記録に入れ、秘書の返事も記録に残す
  async function receive(msgs, quiet) {
    const s = S(), r = Ch.apply(s, msgs, C);
    r.replies.forEach((x, i) => s.chat.log.push({ id: 'b_' + A.uid('') + i, at: A.now(), from: BOT, to: x.to, text: x.text, type: 'reply' }));
    if (r.added.length || r.replies.length) await A.commit(quiet ? '' : '');
    return r;
  }

  // Google ドライブ版：チャットの受け口（gas-chat）が inbox に置いたものを、開いたときに取り込む
  const prevLoad = A.ext.load;
  A.ext.load = async () => {
    if (prevLoad) await prevLoad();
    if (!A.Store.inbox) return;
    const items = await A.Store.inbox(); if (!items || !items.length) return;
    const r = Ch.apply(S(), items, C);
    if (r.added.length || items.length) { A.recompute(); await A.commit(r.added.length ? `チャットで届いた ${r.added.length} 件を入れました` : ''); }
  };

  A.ext.views.chat = () => {
    const s = S(), lg = (s.chat && s.chat.log) || [], me = s.settings.user;
    const bubble = m => {
      const mine = m.from === me, bot = m.from === BOT;
      const body = m.type === 'asked' ? esc(m.text || m.items.map(i => `${i.n}. ${i.text}`).join('\n')) : esc(m.text || '');
      const rec = m.photo && s.receipts.find(r => r.chat === m.id);
      return `<div style="display:flex;flex-direction:column;align-items:${mine ? 'flex-end' : 'flex-start'};margin:6px 0">
        <span class="muted" style="font-size:12px">${esc(m.from)} ${hhmm(m.at)}</span>
        <div style="max-width:82%;white-space:pre-wrap;padding:8px 12px;border-radius:14px;${mine ? 'background:#c7f0c2' : bot ? 'background:#fff;border:1px solid var(--line)' : 'background:#eef'}">${m.photo ? `<div>${rec && rec.photo ? `<img data-photo="${esc(rec.photo)}" alt="" style="max-width:180px;max-height:180px;display:block;border-radius:8px">` : '📷 写真'}</div>` : ''}${body}</div></div>`;
    };
    const q = A.R ? Ch.questions(s, A.R) : null;
    const hu = ((s.chat && s.chat.human) || []).filter(h => !h.done);
    const HK = { question: '秘書への質問', income: 'お金を受け取った話', correction: '本人からの訂正', unsure: 'はっきりしない答え', multi: '1つの一言で何枚か', amount: '金額は本人の記憶' };
    const humanCard = hu.length ? `<div class="card" style="border-left:4px solid #d97706"><b>経理の人が見るもの（${hu.length}件）</b><p class="muted">秘書が自分では決めずに残したものです。チャットで返事をしたら「見た」を押してください（記録は消えません）。</p>${hu.map(h => `<div class="ev"><span class="flag">${esc(HK[h.kind] || h.kind)}</span> <b>${esc(h.from)}</b> ${hhmm(h.at)}<br>${esc(h.text || '')}${h.target ? `<br><span class="muted">対象：${esc([].concat(h.target).join('・'))}</span>` : ''}<br><button class="btn sm" data-hudone="${esc(h.id)}|${esc(h.kind)}">見た</button></div>`).join('')}</div>` : '';
    return `<h2>秘書チャット</h2>${humanCard}
    <div class="card"><b>使う人がすること：普段のチャットで、秘書に送るだけ</b>
      <p class="muted">使った直後に、レシートの写真と「何に使ったか」の一言を送ります（順番はどちらが先でも、${Ch.PAIR_MIN}分以内なら組にします）。レシートがないときは「タクシー 2,300円 現金 レシートなし」のように文字だけで送ります。<br>本番では LINE などのチャットです。この画面は、届いたものの記録（チャット側で消えてもここに残ります）と、試しに送ってみるためのものです。</p></div>
    <div class="card" id="chatlog" style="background:#f4f6f8;max-height:60vh;overflow:auto">${lg.map(bubble).join('') || '<p class="muted">まだ何も届いていません。下から送ってみてください。</p>'}</div>
    <div class="card">
      <div class="row"><input type="text" id="chattext" placeholder="例：ガイドの下見の昼食" style="flex:1"><label class="btn" style="flex:none">📷<input type="file" id="chatcam" accept="image/*" multiple hidden></label><button class="btn pri" data-chatsend style="flex:none">送る</button></div>
      <p class="muted" style="margin-top:6px">送る人：${esc(me)}（上で切り替え）</p>
      <div class="row" style="margin-top:8px;flex-wrap:wrap"><button class="btn sm" data-chatask>秘書から質問をまとめて送る（本番は週1回・自動）${q ? `：${q.items.length}件` : ''}</button><button class="btn sm" data-chatdemo>例を流してみる</button></div>
    </div>`;
  };

  async function send(text, photos) {
    const s = S(), at = A.now(), msgs = [];
    for (const p of photos || []) msgs.push({ id: A.uid('m_'), at, from: s.settings.user, photo: p.pid, ocr: p.ocr || '', text: msgs.length ? '' : '' });
    if (text) { if (msgs.length) msgs[0].text = text; else msgs.push({ id: A.uid('m_'), at, from: s.settings.user, text }); }
    if (!msgs.length) return;
    await receive(msgs);
    const el = document.getElementById('chatlog'); if (el) el.scrollTop = el.scrollHeight;
  }

  async function ask() {
    const s = S(); A.recompute(); const q = Ch.questions(s, A.R);
    if (!q) return A.toast('いま聞くことはありません');
    const m = { id: A.uid('q_'), at: A.now(), from: BOT, type: 'asked', to: '', items: q.items, text: q.text };
    Ch.apply(s, [m], C); await A.commit('質問を送りました');
  }

  // 例：カード明細にレシートがないものを1つ選び、その写真が届いたことにする（写真の代わりに文字で）
  async function demo() {
    const s = S(); A.recompute(); const R = A.R;
    const w = R.whatIs.find(x => x.kind === 'noevidence' && !/AMAZON|ｱﾏｿﾞﾝ|GOOGLE|ADOBE/i.test((s.cardRows.find(r => r.id === x.row) || {}).payee || ''));
    const row = w && s.cardRows.find(r => r.id === w.row);
    const t0 = Date.now(), at = k => new Date(t0 + k * 60e3).toISOString(), me = s.settings.user;
    const msgs = [];
    if (row) {
      const [y, m, d] = row.date.split('-');
      msgs.push({ id: A.uid('m_'), at: at(0), from: me, text: 'ガイドの下見の昼食' });
      msgs.push({ id: A.uid('m_'), at: at(1), from: me, photo: 'demo-none', ocr: `${C.nfkc(row.payee)}\n${+y}年${+m}月${+d}日\n合計 ¥${row.amount.toLocaleString('ja-JP')}\nVISA` });
    }
    msgs.push({ id: A.uid('m_'), at: at(3), from: me, text: 'タクシー 2,300円 現金 レシートもらい忘れ 昨日' });
    await receive(msgs);
    await ask();
    A.toast('例を流しました。届いた写真はカード明細と自動で結ばれます');
  }

  const prevClick = A.ext.click;
  A.ext.click = async (t, ds) => {
    if ('chatsend' in ds) { const i = document.getElementById('chattext'); const v = (i.value || '').trim(); i.value = ''; await send(v, []); return true; }
    if ('chatask' in ds) { await ask(); return true; }
    if (ds.hudone) { const [id, k] = ds.hudone.split('|'); const h = (S().chat.human || []).find(x => x.id === id && x.kind === k); if (h) { h.done = A.now(); h.doneBy = S().settings.user; A.log(id, 'チャット：見た', '', k); await A.commit(); } return true; }
    if ('chatdemo' in ds) { await demo(); return true; }
    return prevClick ? prevClick(t, ds) : false;
  };
  const prevChange = A.ext.change;
  A.ext.change = async e => {
    if (e.target.id === 'chatcam') {
      const ps = [];
      for (const f of [...e.target.files]) {
        const data = await A.fileToDataUrl(f), pid = A.uid('ph'); await A.Store.putPhoto(pid, data);
        let ocr = ''; if (A.Store.ocr) { try { ocr = (await A.Store.ocr(pid)) || ''; } catch (x) { } }
        ps.push({ pid, ocr });
      }
      const i = document.getElementById('chattext'), v = (i.value || '').trim(); i.value = '';
      await send(v, ps); return true;
    }
    return prevChange ? prevChange(e) : false;
  };
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'chattext' && !e.isComposing) { e.preventDefault(); document.querySelector('[data-chatsend]').click(); } });
})();
