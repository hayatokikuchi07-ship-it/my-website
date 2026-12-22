/* データの置き場所（ここだけ差し替えれば保存先が変わる）
 *  - LocalStore : このブラウザの中（デモ・試用）
 *  - GoogleStore: Google ドライブ（Apps Script で動かしたとき自動で切り替わる）
 * どちらも同じ4つの関数だけを持つ：load / save / putPhoto / getPhoto / dropPhotos
 */
(function (root) {
  'use strict';
  const LocalStore = () => {
    const open = () => new Promise((ok, ng) => {
      const r = indexedDB.open('kurekaRecipt', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('photo'); };
      r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error);
    });
    const tx = async (store, mode, fn) => { const db = await open(); return new Promise((ok, ng) => { const t = db.transaction(store, mode); const s = t.objectStore(store); const q = fn(s); t.oncomplete = () => ok(q && q.result); t.onerror = () => ng(t.error); }); };
    return {
      name: 'このブラウザの中（試用）',
      load: () => tx('kv', 'readonly', s => s.get('state')),
      save: state => tx('kv', 'readwrite', s => s.put(state, 'state')),
      putPhoto: (id, dataUrl) => tx('photo', 'readwrite', s => s.put(dataUrl, id)),
      getPhoto: id => tx('photo', 'readonly', s => s.get(id)),
      dropPhotos: ids => tx('photo', 'readwrite', s => { ids.forEach(id => s.delete(id)); })
    };
  };
  const GoogleStore = () => {
    const call = (fn, ...a) => new Promise((ok, ng) => root.google.script.run.withSuccessHandler(ok).withFailureHandler(ng)[fn](...a));
    return {
      name: 'Google ドライブ',
      load: async () => { const s = await call('loadState'); return s ? JSON.parse(s) : null; },
      // 他の人が先に保存していたら、保存せずに最新の中身を返してもらう
      save: async state => {
        const r = JSON.parse(await call('saveState', JSON.stringify(state), state.rev || 0));
        if (r.conflict) { const e = new Error('conflict'); e.latest = r.state ? JSON.parse(r.state) : null; throw e; }
        state.rev = r.rev;
      },
      whoami: () => call('whoami'),
      putPhoto: (id, dataUrl) => call('putPhoto', id, dataUrl),
      getPhoto: id => call('getPhoto', id),
      dropPhotos: ids => call('dropPhotos', ids),
      ocr: id => call('ocrPhoto', id),
      // チャットの受け口（gas-chat）が置いた、まだ取り込んでいないもの
      inbox: async () => JSON.parse((await call('loadInbox')) || '[]')
    };
  };
  // IndexedDB が使えない環境では、開いている間だけメモリに置く
  const MemoryStore = () => { let st = null; const ph = new Map(); return { name: 'この画面の中だけ（閉じると消えます）', load: async () => st, save: async x => { st = JSON.parse(JSON.stringify(x)); }, putPhoto: async (i, d) => ph.set(i, d), getPhoto: async i => ph.get(i), dropPhotos: async ids => ids.forEach(i => ph.delete(i)) }; };
  const pick = () => {
    if (root.google && root.google.script && root.google.script.run) return GoogleStore();
    const L = LocalStore(), M = MemoryStore(); let use = null;
    const guard = k => async (...a) => { if (!use) { try { await L.load(); use = L; } catch (e) { use = M; } } return use[k](...a); };
    return { get name() { return (use || L).name; }, load: guard('load'), save: guard('save'), putPhoto: guard('putPhoto'), getPhoto: guard('getPhoto'), dropPhotos: guard('dropPhotos') };
  };
  root.Store = pick();
})(typeof self !== 'undefined' ? self : this);
