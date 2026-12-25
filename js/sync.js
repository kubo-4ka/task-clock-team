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
 *
 * 共有フォルダ1つ＝1チーム。複数のチームにつなぐ時は、チームごとに同期を1つずつ動かし、そのチームのデータだけを読み書きする。
 * 見るだけのチーム（自分をメンバーとして選んでいない）には、何も書かない。
 */
const MARKER = 'team-clock.json';
const SUBDIRS = ['state', 'records', 'live'];

function createSync(opt) {
  const sid = opt.sid || '', mine = e => (e.sp || '') === sid, meHere = () => meIn(sid);
  const S = {
    dir: null, status: 'none', // none / ask / ok / error
    lastAt: 0, lastPullCount: 0, error: '', seen: new Map(), bad: new Map(),
    dirty: { state: false, live: false, months: new Set() }, first: true, deepAt: 0, busy: null, step: '', read: 0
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
        n += apply(name, JSON.parse(await f.text())); S.read++;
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
    if (name === 'live') { if (x.dev && x.dev !== store.dev) { store.live.set(sid + '|' + x.dev, { sp: sid, dev: x.dev, memberId: String(x.memberId || ''), timer: x.timer && num(x.timer.startedAt) ? { taskId: String(x.timer.taskId || ''), label: String(x.timer.label || ''), startedAt: num(x.timer.startedAt) } : null, at: num(x.at), closed: !!x.closed && x.day === todayKey() }); n++; } }
    else if (name === 'records') { for (const r of x.recs || []) if (mergeRecord(r, sid)) n++; }
    else for (const t of TYPES) for (const e of x.ents?.[t] || []) if (mergeEnt(t, e, sid)) n++;
    return n;
  }
  function statePayload() {
    const ents = {};
    for (const t of TYPES) ents[t] = [...store.ents[t].values()].filter(e => mine(e) && e.m?.vv[store.dev]);
    return { app: 'TaskClockTeam', dev: store.dev, memberId: meHere(), at: now(), ents };
  }
  function livePayload() {
    const tm = store.timer, on = tm.running && timerSid() === sid; // ほかのチームの作業は書かない
    return { app: 'TaskClockTeam', dev: store.dev, memberId: meHere(), at: now(), day: todayKey(), closed: store.settings.closedDay === todayKey(), timer: on ? { taskId: getTask(tm.taskId)?.outside ? '' : tm.taskId, label: sharedTimerName(), startedAt: tm.startedAt } : null };
  }
  async function push() {
    if (!meHere()) return; // 誰の端末か決まるまで・見るだけのチームには書かない
    if (S.dirty.state) {
      S.dirty.state = false;
      try { await writeJson(await sub('state', true), store.dev + '.json', statePayload()); } catch (e) { S.dirty.state = true; throw e; }
    }
    for (const ym of [...S.dirty.months]) {
      S.dirty.months.delete(ym);
      const recs = [...store.recs.values()].filter(r => mine(r) && r.dev === store.dev && monthOf(r.startedAt) === ym);
      try { await writeJson(await sub('records', true), `${store.dev}_${ym}.json`, { app: 'TaskClockTeam', dev: store.dev, recs }); } catch (e) { S.dirty.months.add(ym); throw e; }
    }
    if (S.dirty.live) {
      S.dirty.live = false;
      try { await writeJson(await sub('live', true), store.dev + '.json', livePayload()); } catch (e) { S.dirty.live = true; throw e; }
    }
  }
  async function permission(request, dir = S.dir) {
    if (!dir) return false;
    if (!dir.queryPermission) return true;
    const o = { mode: 'readwrite' };
    if (await dir.queryPermission(o) === 'granted') return true;
    if (!request) return false;
    try { return await dir.requestPermission(o) === 'granted'; } catch { return false; }
  }
  async function cycle({ request = false } = {}) {
    if (!S.dir) { S.status = 'none'; changed(); return 0; }
    if (!await permission(request)) { S.status = 'ask'; changed(); return 0; }
    let n = 0;
    const deep = S.first || now() - S.deepAt > HOUR_MS;
    let live = 0; S.read = 0; S.step = 'read';
    for (const d of SUBDIRS) { const c = await pullDir(d, deep); if (d === 'live') live = c; else n += c; }
    if (deep) S.deepAt = now();
    const wasFirst = S.first; S.first = false;
    const stopped = (n || wasFirst) && meHere() && applyRemoteStops(); if (stopped && !n) commit({ local: false });
    if (n) { within(sid, fixMemberNumbers) && (S.dirty.state = true); commit({ local: false }); opt.onPulled?.(n, wasFirst, sid); } else if (live) opt.onLive?.();
    S.step = 'write'; await push();
    S.status = 'ok'; S.error = ''; S.lastAt = now(); S.lastPullCount = n;
    changed();
    return n;
  }
  /* 同時に2回走らせない */
  function run(o) {
    if (S.busy) return S.busy;
    S.busy = cycle(o).catch(e => { S.status = 'error'; S.error = e.name === 'NotFoundError' ? '共有フォルダが見つかりません（NASの接続を確認してください）' : e.message; changed(); return 0; }).finally(() => { S.busy = null; S.step = ''; changed(); });
    setTimeout(() => { if (S.busy) changed(); }, 300); // すぐ終わらない時だけ「同期中」を出す
    return S.busy;
  }
  /* フォルダをつなぐ。確かめ終わるまでは今のフォルダのまま動かす。別のチームのフォルダには、決してつなぎ替えない（データが混ざるため） */
  async function connect(dir, { confirmNew } = {}) {
    if (!await permission(true, dir)) throw new Error('フォルダへのアクセスが許可されませんでした');
    let marker = null;
    try { marker = JSON.parse(await (await (await dir.getFileHandle(MARKER)).getFile()).text()); } catch (e) { if (e.name !== 'NotFoundError') throw new Error('共有フォルダの目印ファイルが読めません: ' + e.message); }
    if (!marker) {
      if (confirmNew && !await confirmNew(dir.name)) return false;
      marker = { app: 'TaskClockTeam', teamId: teamIdOf(sid) || uid('team'), createdAt: new Date().toISOString() };
      await writeJson(dir, MARKER, marker);
    }
    const tid = String(marker.teamId || ''), used = teamList().find(t => t.sid !== sid && t.teamId && t.teamId === tid);
    if (used) throw Object.assign(new Error(`「${dir.name}」は、すでに「${teamName(used.sid)}」としてつながっています`), { code: 'used' });
    if (teamIdOf(sid) && teamIdOf(sid) !== tid) throw Object.assign(new Error(`「${dir.name}」は、別のチームの共有フォルダです`), { code: 'other', dir });
    await S.busy; // 前のフォルダの同期が走っていれば待つ
    S.dir = dir; patchTeam(sid, { teamId: tid, dirName: dir.name });
    S.seen.clear(); S.first = true;
    markAll();
    S.error = '';
    await run();
    if (S.status === 'error') throw new Error(S.error);
    return true;
  }
  function markAll() { S.dirty.state = true; S.dirty.live = true; for (const r of store.recs.values()) if (mine(r) && r.dev === store.dev) S.dirty.months.add(monthOf(r.startedAt)); }
  const markRecord = r => { S.dirty.months.add(monthOf(r.startedAt)); };
  return { sid, S, run, connect, permission, markAll, markRecord, statePayload, livePayload };
}

/* ---------- ブラウザでの結線（フォルダの選択・記憶・定期実行） ---------- */
const canUseDir = () => !!window.showDirectoryPicker && window.isSecureContext;
const newSync = sid => createSync({ sid, onStatus: () => renderSyncChip?.(), onPulled: (n, first, s) => onPulled(n, first, s), onLive: () => onLivePulled() });
const sync = newSync(''), syncs = new Map([['', sync]]); // sync は最初のチームの分
function syncOf(sid) { if (!syncs.has(sid)) syncs.set(sid, newSync(sid)); return syncs.get(sid); }
const activeSyncs = () => teamList().map(t => syncOf(t.sid));
let whileBusy = (_text, fn) => fn(); // 画面がある時は ui.js が「処理中」の表示に差し替える
/* 処理中の表示に添える、いまの段階 */
function syncStep() {
  const y = activeSyncs().find(x => x.S.busy && x.S.step); if (!y) return '';
  return (isMulti() ? teamName(y.sid) + '：' : '') + (y.S.step === 'write' ? '書き出しています' : `読み込んでいます${y.S.read ? `（${y.S.read}ファイル）` : ''}`);
}
const dirKey = sid => sid ? 'dir:' + sid : 'dir';
/* 全チームを順に同期する（許可を求める画面が重ならないように、1つずつ） */
async function syncAll(o) { let n = 0; for (const y of activeSyncs()) n += await y.run(o) || 0; return n; }
function markLive() { activeSyncs().forEach(y => { y.S.dirty.live = true; }); }
let _pushTimer = null, _loopTimer = null;
function schedulePush(ms = 3000) { clearTimeout(_pushTimer); _pushTimer = setTimeout(() => syncAll(), ms); }
function syncUnsaved() { return activeSyncs().some(y => y.S.dir && meIn(y.sid) && (y.S.dirty.state || y.S.dirty.months.size > 0)); }
async function setupSync() {
  store.onLocalChange = sids => { sids.forEach(s => { syncOf(s).S.dirty.state = true; }); schedulePush(); };
  store.onRecordChange = r => { syncOf(spOf(r)).markRecord(r); schedulePush(); };
  store.onTimerChange = () => { markLive(); schedulePush(); };
  // お試しの仮の共有フォルダ。index.html を直接開いた時（file://）は作れないので、フォルダなしで動かす
  for (const y of activeSyncs()) {
    if (DEMO) { try { y.S.dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('team-demo' + (y.sid && '-' + y.sid), { create: true }); } catch { y.S.dir = null; } }
    else if (canUseDir()) { try { y.S.dir = await kvGet(dirKey(y.sid)) || null; } catch { y.S.dir = null; } }
    y.markAll();
  }
  startSyncLoop();
  await syncAll();
}
function startSyncLoop() {
  clearInterval(_loopTimer);
  const sec = Math.max(15, num(store.settings.syncSec, 60));
  let n = 0;
  _loopTimer = setInterval(() => { if (++n % Math.max(1, Math.round(300 / sec)) === 0) markLive(); syncAll(); }, sec * 1000);
}
const pickDir = () => {
  if (!canUseDir()) throw new Error('このブラウザではフォルダ共有が使えません。Edge または Chrome で、http://localhost か https のアドレスから開いてください。');
  return window.showDirectoryPicker({ id: 'task-clock-team', mode: 'readwrite' });
};
const confirmNewDir = async name => confirm(`「${name}」はまだチームの共有フォルダになっていません。\nここを新しい共有フォルダとして使いますか？\n\n（すでにチームで使っている場合は、キャンセルして正しいフォルダを選んでください）`);
/* 今のチームの共有フォルダを選ぶ・選び直す（場所が変わった時など） */
async function chooseSharedDir(sid = '') {
  const dir = await pickDir(), y = syncOf(sid);
  // まだ誰として使うか決めていない時（はじめての画面）は、選び直したら前のフォルダの中身を捨てる
  if (!sid && !store.settings.me && store.settings.teamId) { await y.S.busy; y.S.dir = null; store.settings.teamId = ''; await dropTeamData(''); }
  const ok = await whileBusy(`「${dir.name}」につないでいます…`, () => y.connect(dir, { confirmNew: confirmNewDir }));
  if (ok) await kvSet(dirKey(sid), dir);
  return ok ? dir.name : '';
}
/* ほかのチームの共有フォルダを足す。まず「見るだけ」でつなぎ、自分を選んだらメンバーになる。戻り値は sid（やめた時は ''） */
async function addTeamDir(dir = null) {
  dir = dir || await pickDir();
  const sid = uid('s'); store.settings.teams.push({ sid, teamId: '', me: '', alias: '', dirName: dir.name, since: now() }); saveSettings();
  let ok = false;
  try { ok = await whileBusy(`「${dir.name}」につないでいます…`, () => syncOf(sid).connect(dir, { confirmNew: confirmNewDir })); if (ok) await kvSet(dirKey(sid), dir); }
  finally { if (!ok) await removeTeam(sid); }
  return ok ? sid : '';
}
/* 接続をやめる。この端末の中のそのチームのデータを消す。共有フォルダの中身は残る */
async function removeTeam(sid) {
  const y = syncOf(sid), s = store.settings; await y.S.busy; y.S.dir = null;
  if (sid) { s.teams = s.teams.filter(t => t.sid !== sid); syncs.delete(sid); } else { Object.assign(s, { baseOff: true, me: '', teamId: '', baseAlias: '', baseDirName: '' }); }
  if (s.curSid === sid) s.curSid = mainSid();
  saveSettings(); await dropTeamData(sid);
  await dbTx(['kv'], 'readwrite', tx => { tx.objectStore('kv').delete(dirKey(sid)); });
}
