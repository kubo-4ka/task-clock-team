'use strict';
/* 共有フォルダ（NAS）との同期
 *
 *   <共有フォルダ>/
 *     team-clock.json              チームの目印（別チームのフォルダとの取り違え防止）
 *     state/<端末ID>.json          その端末が書き換えたタスク・案件・メンバー等
 *     records/<端末ID>_YYYYMM.json その端末で記録した実績（月ごと）
 *     live/<端末ID>.json           今なにを計測しているか
 *
 * 各端末は「自分の端末IDのファイル」だけを書き、他の端末のファイルは読むだけ。
 * 同じファイルへ2台が書くことがないので、ファイルの上書き事故は起きない。
 */
const MARKER = 'team-clock.json';
const SUBDIRS = ['state', 'records', 'live'];

function createSync(opt) {
  const S = {
    dir: null, status: 'none', // none / ask / ok / error
    lastAt: 0, lastPullCount: 0, error: '', seen: new Map(), bad: new Map(),
    dirty: { state: false, live: false, months: new Set() }, first: true, deepAt: 0, busy: null
  };
  const changed = () => opt.onStatus?.(S);
  const monthOf = t => { const d = new Date(t); return `${d.getFullYear()}${pad(d.getMonth() + 1)}`; };
  const sub = (name, create) => S.dir.getDirectoryHandle(name, { create });

  async function writeJson(dir, name, obj) {
    const fh = await dir.getFileHandle(name, { create: true });
    const w = await fh.createWritable(); // 閉じるまで本体は書き換わらない
    try { await w.write(JSON.stringify(obj)); await w.close(); } catch (e) { try { await w.abort(); } catch { /* 中断済み */ } throw e; }
  }
  async function pullDir(name, deep) {
    let n = 0, dir;
    try { dir = await sub(name, false); } catch (e) { if (e.name === 'NotFoundError') return 0; throw e; }
    const recent = monthOf(addDays(Date.now(), -31));
    for await (const [file, h] of dir.entries()) {
      if (h.kind !== 'file' || !file.endsWith('.json')) continue;
      const own = file.startsWith(store.dev + '.') || file.startsWith(store.dev + '_');
      if (own && !S.first) continue;
      if (own && name === 'live') continue;
      const ym = /_(\d{6})\.json$/.exec(file);
      if (name === 'records' && !deep && ym && ym[1] < recent) continue;
      const path = name + '/' + file;
      try {
        const f = await h.getFile(), sig = f.lastModified + ':' + f.size;
        if (S.seen.get(path) === sig) continue;
        n += apply(name, JSON.parse(await f.text()));
        S.seen.set(path, sig); S.bad.delete(path);
      } catch (e) { // 書き込み途中などは次回また読む。続くようなら知らせる
        S.bad.set(path, (S.bad.get(path) || 0) + 1);
      }
    }
    return n;
  }
  function apply(name, x) {
    if (x?.app !== 'TaskClockTeam') return 0;
    let n = 0;
    if (name === 'live') { if (x.dev && x.dev !== store.dev) { store.live.set(x.dev, { memberId: String(x.memberId || ''), timer: x.timer && num(x.timer.startedAt) ? { taskId: String(x.timer.taskId || ''), label: String(x.timer.label || ''), startedAt: num(x.timer.startedAt) } : null, at: num(x.at), closed: !!x.closed && x.day === todayKey() }); n++; } }
    else if (name === 'records') { for (const r of x.recs || []) if (mergeRecord(r)) n++; }
    else for (const t of TYPES) for (const e of x.ents?.[t] || []) if (mergeEnt(t, e)) n++;
    return n;
  }
  function statePayload() {
    const ents = {};
    for (const t of TYPES) ents[t] = [...store.ents[t].values()].filter(e => e.m?.vv[store.dev]);
    return { app: 'TaskClockTeam', dev: store.dev, memberId: me(), at: now(), ents };
  }
  function livePayload() {
    const tm = store.timer;
    return { app: 'TaskClockTeam', dev: store.dev, memberId: me(), at: now(), day: todayKey(), closed: store.settings.closedDay === todayKey(), timer: tm.running ? { taskId: getTask(tm.taskId)?.outside ? '' : tm.taskId, label: sharedTimerName(), startedAt: tm.startedAt } : null };
  }
  async function push() {
    if (!me()) return; // 誰の端末か決まるまで書かない
    if (S.dirty.state) {
      S.dirty.state = false;
      try { await writeJson(await sub('state', true), store.dev + '.json', statePayload()); } catch (e) { S.dirty.state = true; throw e; }
    }
    for (const ym of [...S.dirty.months]) {
      S.dirty.months.delete(ym);
      const recs = [...store.recs.values()].filter(r => r.dev === store.dev && monthOf(r.startedAt) === ym);
      try { await writeJson(await sub('records', true), `${store.dev}_${ym}.json`, { app: 'TaskClockTeam', dev: store.dev, recs }); } catch (e) { S.dirty.months.add(ym); throw e; }
    }
    if (S.dirty.live) {
      S.dirty.live = false;
      try { await writeJson(await sub('live', true), store.dev + '.json', livePayload()); } catch (e) { S.dirty.live = true; throw e; }
    }
  }
  async function permission(request) {
    if (!S.dir) return false;
    if (!S.dir.queryPermission) return true;
    const o = { mode: 'readwrite' };
    if (await S.dir.queryPermission(o) === 'granted') return true;
    if (!request) return false;
    try { return await S.dir.requestPermission(o) === 'granted'; } catch { return false; }
  }
  async function cycle({ request = false } = {}) {
    if (!S.dir) { S.status = 'none'; changed(); return 0; }
    if (!await permission(request)) { S.status = 'ask'; changed(); return 0; }
    let n = 0;
    const deep = S.first || now() - S.deepAt > HOUR_MS;
    let live = 0;
    for (const d of SUBDIRS) { const c = await pullDir(d, deep); if (d === 'live') live = c; else n += c; }
    if (deep) S.deepAt = now();
    const wasFirst = S.first; S.first = false;
    if (n) { fixMemberNumbers() && (S.dirty.state = true); commit({ local: false }); opt.onPulled?.(n, wasFirst); } else if (live) opt.onLive?.();
    await push();
    S.status = 'ok'; S.error = ''; S.lastAt = now(); S.lastPullCount = n;
    changed();
    return n;
  }
  /* 同時に2回走らせない */
  function run(o) {
    if (S.busy) return S.busy;
    S.busy = cycle(o).catch(e => { S.status = 'error'; S.error = e.name === 'NotFoundError' ? '共有フォルダが見つかりません（NASの接続を確認してください）' : e.message; changed(); return 0; }).finally(() => { S.busy = null; });
    return S.busy;
  }
  /* フォルダをつなぐ。すでに別チームのフォルダなら confirmTeam で確認する */
  async function connect(dir, { confirmNew, confirmOther } = {}) {
    S.dir = dir;
    if (!await permission(true)) throw new Error('フォルダへのアクセスが許可されませんでした');
    let marker = null;
    try { marker = JSON.parse(await (await (await dir.getFileHandle(MARKER)).getFile()).text()); } catch (e) { if (e.name !== 'NotFoundError') throw new Error('共有フォルダの目印ファイルが読めません: ' + e.message); }
    if (!marker) {
      if (confirmNew && !await confirmNew(dir.name)) { S.dir = null; return false; }
      marker = { app: 'TaskClockTeam', teamId: store.settings.teamId || uid('team'), createdAt: new Date().toISOString() };
      await writeJson(dir, MARKER, marker);
    } else if (store.settings.teamId && store.settings.teamId !== marker.teamId) {
      if (confirmOther && !await confirmOther(dir.name)) { S.dir = null; return false; }
    }
    store.settings.teamId = String(marker.teamId || ''); saveSettings();
    S.seen.clear(); S.first = true;
    markAll();
    S.error = '';
    await S.busy; // 前のフォルダの同期が走っていれば待つ
    await run();
    if (S.status === 'error') throw new Error(S.error);
    return true;
  }
  function markAll() { S.dirty.state = true; S.dirty.live = true; for (const r of store.recs.values()) if (r.dev === store.dev) S.dirty.months.add(monthOf(r.startedAt)); }
  const markRecord = r => { S.dirty.months.add(monthOf(r.startedAt)); };
  return { S, run, connect, permission, markAll, markRecord, statePayload };
}

/* ---------- ブラウザでの結線（フォルダの選択・記憶・定期実行） ---------- */
const canUseDir = () => !!window.showDirectoryPicker && window.isSecureContext;
const sync = createSync({ onStatus: () => renderSyncChip?.(), onPulled: (n, first) => onPulled(n, first), onLive: () => onLivePulled() });
let _pushTimer = null, _loopTimer = null;
function schedulePush(ms = 3000) { clearTimeout(_pushTimer); _pushTimer = setTimeout(() => sync.run(), ms); }
function syncUnsaved() { const d = sync.S.dirty; return sync.S.dir && (d.state || d.months.size > 0); }
async function setupSync() {
  store.onLocalChange = () => { sync.S.dirty.state = true; schedulePush(); };
  store.onRecordChange = r => { sync.markRecord(r); schedulePush(); };
  store.onTimerChange = () => { sync.S.dirty.live = true; schedulePush(); };
  if (DEMO) sync.S.dir = await navigator.storage.getDirectory().then(r => r.getDirectoryHandle('team-demo', { create: true }));
  else if (canUseDir()) { try { sync.S.dir = await kvGet('dir') || null; } catch { sync.S.dir = null; } }
  sync.markAll();
  startSyncLoop();
  await sync.run();
}
function startSyncLoop() {
  clearInterval(_loopTimer);
  const sec = Math.max(15, num(store.settings.syncSec, 60));
  let n = 0;
  _loopTimer = setInterval(() => { if (++n % Math.max(1, Math.round(300 / sec)) === 0) sync.S.dirty.live = true; sync.run(); }, sec * 1000);
}
async function chooseSharedDir() {
  if (!canUseDir()) throw new Error('このブラウザではフォルダ共有が使えません。Edge または Chrome で、http://localhost か https のアドレスから開いてください。');
  const dir = await window.showDirectoryPicker({ id: 'task-clock-team', mode: 'readwrite' });
  const prev = sync.S.dir;
  let ok = false;
  try {
    ok = await sync.connect(dir, {
      confirmNew: async name => confirm(`「${name}」はまだチームの共有フォルダになっていません。\nここを新しい共有フォルダとして使いますか？\n\n（すでにチームで使っている場合は、キャンセルして正しいフォルダを選んでください）`),
      confirmOther: async name => confirm(`「${name}」は、これまでと別のチームの共有フォルダです。\n続けると、この端末のデータが両方のチームで混ざります。本当に切り替えますか？`)
    });
  } finally { if (!ok) sync.S.dir = prev; }
  if (ok) await kvSet('dir', dir);
  return ok ? dir.name : '';
}
