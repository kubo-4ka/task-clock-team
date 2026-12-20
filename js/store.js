'use strict';
/* データ層：チームの共有データ（IndexedDB）と、この端末だけの設定（localStorage） */

const APP_VERSION = '1.2.0';
const DEMO = new URLSearchParams(location.search).has('demo');
const NS = DEMO ? 'taskClockTeamDemo' : 'taskClockTeam';
const LS_SETTINGS = NS + '.settings', LS_TIMER = NS + '.timer';
const TYPES = ['member', 'group', 'project', 'task', 'decision', 'config'];
const STATES = ['inbox', 'next', 'waiting', 'calendar', 'later'];
const STATE_LABELS = { inbox: 'Inbox', next: 'Next', waiting: 'Waiting', calendar: 'Calendar', later: 'Later' };
const ROLE_LABELS = { manager: 'マネージャ', leader: 'リーダー', subleader: 'サブリーダー', member: 'メンバー', bplead: 'BP責任者' };
const GROUP_LABELS = { team: 'チーム', dept: '自社・部署', bp: 'BP会社' };
const PRIORITY_LABELS = { high: '高', mid: '中', low: '低' };
const ISSUE_KINDS = ['回答待ち', '仕様が不明', '技術的な問題', '環境・権限', 'レビュー待ち', 'その他'];
const REPEAT_LABELS = { '': 'なし', daily: '毎日', weekday: '勤務日ごと', weekly: '毎週', monthly: '毎月' };
const NO_PROJECT = '(案件なし)';
/* 開発の進め方ごとの一般的な工程（工程の候補にまとめて入れる） */
const PROCESS_PRESETS = {
  waterfall: { label: 'ウォーターフォール', categories: ['要件定義', '外部設計', '内部設計', 'CD', 'UT', 'IT', 'ST', '受入支援', '移行・リリース', 'プロジェクト管理'], units: ['ページ', 'ステップ', '項目', '件', '画面', '本'] },
  agile: { label: 'アジャイル', categories: ['バックログ整備', 'スプリント計画', '設計', '実装', 'テスト', 'コードレビュー', 'スプリントレビュー', 'ふりかえり', 'リリース', '運用改善'], units: ['SP', 'ストーリー', '件', 'ページ', 'ステップ', '項目'] }
};
const QUICK_LEVEL = '仮タスク';
const INTERRUPT_TAG = '割り込み';

/* 共有データの項目と既定値。既定値のままの項目は版情報を持たない（＝競合しない） */
const DEFAULTS = {
  member: { no: 0, name: '', groups: [], role: 'member', mainWork: '', skills: [], certs: [], capMin: 0, teamPct: 100, overPct: 0, underPct: 0, daysOff: [], note: '', active: true, from: '', to: '9999-12-31', createdAt: 0, createdBy: '', del: false },
  group: { name: '', kind: 'team', color: 0, note: '', from: '', to: '9999-12-31', createdAt: 0, del: false },
  project: { title: '', code: '', formal: '', tags: [], color: 0, note: '', archived: false, due: '', budgetMin: 0, leaderId: '', createdAt: 0, del: false },
  task: {
    title: '', kind: '案件', projectId: '', category: '', tags: [], note: '', state: 'inbox', priority: 'mid',
    assigneeId: '', groupId: '', start: '', due: '', estimateMin: 0, estDays: 0, progress: 0, repeat: '', review: '',
    quants: [], inputs: [], outputs: [], issue: null, held: null, dueLog: [], interrupt: false, outside: false, groupOk: false,
    doneAt: 0, createdAt: 0, createdBy: '', assignedAt: 0, assignedBy: '', del: false
  },
  decision: { taskId: '', memberId: '', groupId: '', by: '', at: 0, actions: [], reason: '', before: 0, after: 0, overAccepted: false, createdAt: 0, del: false },
  config: {
    name: '', baseMinutes: 480, offWeekdays: [0, 6], nationalHolidays: true, holidays: [],
    kinds: ['案件', '不備', '障害', '打ち合わせ', '定例作業', '当番', '問い合わせ', '事務総務', 'その他'],
    process: 'waterfall', units: [...PROCESS_PRESETS.waterfall.units], categories: [...PROCESS_PRESETS.waterfall.categories],
    overPct: 100, underPct: 50, windowDays: 5, staleDays: 5, issueDays: 2, groupWaitDays: 2, silentHours: 24, monthOverLimitHours: 45,
    bpAggregate: true, del: false
  }
};
/* 競合にせず新しい方を採る項目（食い違っても実害がなく、選ばせる方が負担なもの） */
const LWW = {
  member: new Set(['createdAt', 'createdBy', 'no', 'del']), group: new Set(['createdAt', 'color', 'del']), project: new Set(['createdAt', 'color', 'del']),
  task: new Set(['state', 'progress', 'held', 'doneAt', 'dueLog', 'assignedAt', 'assignedBy', 'createdAt', 'createdBy', 'interrupt', 'del']),
  decision: new Set(Object.keys(DEFAULTS.decision)), config: new Set(['del'])
};
const FIELD_LABELS = {
  title: '名前', name: '名前', kind: '大分類', projectId: '案件', category: '工程・分類', tags: 'タグ', note: 'メモ', state: '状態', priority: '優先度', assigneeId: '担当者', groupId: '担当グループ',
  start: '着手予定', due: '期限', estimateMin: '想定時間', estDays: '想定日数', progress: '進捗', repeat: '繰り返し', review: '確認日', quants: '数量', inputs: 'インプット', outputs: 'アウトプット',
  issue: '課題・詰まり', doneAt: '完了', dueLog: '期限の変更履歴', del: '削除', groups: '所属', role: '役割', mainWork: 'メイン担当', skills: '経験分野', certs: '資格', capMin: '1日の稼働時間', teamPct: 'チームに関わる割合', outside: 'チーム外', overPct: '過負荷の閾値', underPct: '不足の閾値',
  daysOff: '休暇', active: '在籍', groupOk: 'グループ宛てで問題なし', code: '識別コード', formal: '正式名称', from: '参画・開始日', to: '退場・終了日', no: '番号', archived: 'アーカイブ', budgetMin: '予算工数', leaderId: '責任者', color: '色', baseMinutes: '基準時間', offWeekdays: '休みの曜日', nationalHolidays: '祝日', holidays: '休日一覧', kinds: '大分類の一覧', units: '単位の一覧', categories: '工程の一覧', process: '開発の進め方',
  windowDays: '負荷を見る日数', staleDays: '放置とみなす日数', issueDays: '課題長期化の日数', groupWaitDays: '未割当の日数', silentHours: '未更新とみなす時間', monthOverLimitHours: '月の時間外の上限', bpAggregate: 'BPの会社単位表示', createdBy: '登録者'
};

const LOCAL_DEFAULTS = {
  me: '', viewMode: 'simple', showNavBack: true, memberSort: 'company', csvCustom: false, csvDirName: '', backupEvery: 'off', backupKeep: 10, backupLastAt: 0, backupError: '', backupCustom: false, backupDirName: '', reportProjName: 'short', theme: 'middle', density: 'normal', navPosition: 'auto', clockEnabled: true, durUnit: 'hm',
  workStartMode: 'first', workStart: '09:00', dayBoundary: '00:00', gapMinMinutes: 10, minRecordSec: 30, longTimerHours: 4, sessionIdleHours: 3,
  inboxStaleDays: 3, waitingStaleDays: 7,
  alertEnabled: true, alertIntervalMinutes: 120, osNotify: false, osNotifyAlways: false, idleNotifyMin: 30, runNotifyMin: 30, remindBeforeMin: 15,
  syncSec: 60, syncPathNote: '', teamId: '', lastAlertAt: 0, closedDay: '', notifyMarks: {}, today: {}, seen: {}, seenSince: 0, snooze: {}, heldConflicts: {}, knownAlerts: null
};

const store = {
  dev: '', ents: Object.fromEntries(TYPES.map(t => [t, new Map()])), recs: new Map(), live: new Map(),
  settings: { ...LOCAL_DEFAULTS }, timer: emptyTimer(), rev: 0, listeners: [],
  pending: { ents: new Set(), recs: new Set() }, // IndexedDB へ未保存
  onLocalChange: null, onRecordChange: null, onTimerChange: null // 同期側へ「自分の変更あり」を知らせる
};

function num(v, d = 0) { const n = Number(v); return v !== '' && v != null && Number.isFinite(n) ? n : d; }
function emptyTimer() { return { running: false, startedAt: 0, taskId: '', levels: [], tags: [], note: '', resume: null }; }

/* ---------- IndexedDB ---------- */
let _db = null;
function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(NS, 1);
    req.onupgradeneeded = () => { for (const s of ['ents', 'recs', 'kv']) req.result.createObjectStore(s); };
    req.onsuccess = () => { req.result.onversionchange = () => req.result.close(); resolve(req.result); };
    req.onerror = () => reject(req.error);
  });
}
function dbTx(stores, mode, fn) {
  return new Promise((resolve, reject) => {
    const tx = _db.transaction(stores, mode), out = fn(tx);
    tx.oncomplete = () => resolve(out instanceof IDBRequest ? out.result : out);
    tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
  });
}
const kvGet = k => dbTx(['kv'], 'readonly', tx => tx.objectStore('kv').get(k));
const kvSet = (k, v) => dbTx(['kv'], 'readwrite', tx => { tx.objectStore('kv').put(v, k); });

async function loadStore() {
  _db = await openDb();
  store.dev = await kvGet('dev');
  // 端末IDはデータと同じ場所に置く（片方だけ消えて通し番号が巻き戻ると併合が壊れるため）
  if (!store.dev) { store.dev = 'd' + crypto.getRandomValues(new Uint32Array(2)).reduce((s, n) => s + n.toString(36), ''); await kvSet('dev', store.dev); }
  const ents = await dbTx(['ents'], 'readonly', tx => tx.objectStore('ents').getAll());
  for (const { type, e } of ents) if (DEFAULTS[type] && CRDT.valid(e)) store.ents[type].set(e.id, normEnt(type, e));
  for (const r of await dbTx(['recs'], 'readonly', tx => tx.objectStore('recs').getAll())) { const n = normRecord(r); if (n) store.recs.set(n.id, n); }
  loadLocal();
  rebuildIndex();
}
function loadLocal() {
  store.settings = { ...structuredClone(LOCAL_DEFAULTS), ...(readJSON(localStorage.getItem(LS_SETTINGS)) || {}) };
  const t = readJSON(localStorage.getItem(LS_TIMER));
  store.timer = t && t.running ? { ...emptyTimer(), ...t } : emptyTimer();
}
function saveSettings() { localStorage.setItem(LS_SETTINGS, JSON.stringify(store.settings)); }
function saveTimer() { localStorage.setItem(LS_TIMER, JSON.stringify(store.timer)); }
let _flushing = Promise.resolve();
function flush() {
  const ents = [...store.pending.ents], recs = [...store.pending.recs];
  store.pending.ents.clear(); store.pending.recs.clear();
  if (!ents.length && !recs.length) return _flushing;
  _flushing = _flushing.then(() => dbTx(['ents', 'recs'], 'readwrite', tx => {
    for (const k of ents) { const i = k.indexOf(':'), type = k.slice(0, i), e = store.ents[type].get(k.slice(i + 1)); if (e) tx.objectStore('ents').put({ type, e }, k); }
    for (const id of recs) { const r = store.recs.get(id); if (r) tx.objectStore('recs').put(r, id); }
  })).catch(err => { ents.forEach(k => store.pending.ents.add(k)); recs.forEach(k => store.pending.recs.add(k)); alert('保存に失敗しました: ' + (err?.message || err)); });
  return _flushing;
}
/* 変更を確定：保存・索引更新・再描画・共有フォルダへの書き出し予約 */
function commit({ local = true } = {}) {
  const entsChanged = store.pending.ents.size > 0; // 計測の開始・停止だけなら共有データは書き直さない
  flush(); rebuildIndex();
  if (local && entsChanged) store.onLocalChange?.();
  store.listeners.forEach(fn => fn());
}

/* ---------- 正規化（他端末・旧版のファイルも通る） ---------- */
function normEnt(type, e) {
  const def = DEFAULTS[type];
  for (const k in def) {
    const d = def[k], v = e[k];
    const ok = v !== undefined && (d === null || k === 'del' || (Array.isArray(d) ? Array.isArray(v) : typeof v === typeof d));
    if (!ok) e[k] = structuredClone(d);
  }
  if ('color' in def) e.color = ((Math.trunc(e.color) % 8) + 8) % 8 || 0;
  if (type === 'task') {
    if (!STATES.includes(e.state)) e.state = 'inbox';
    for (const k of ['quants', 'inputs', 'outputs']) e[k] = e[k].filter(q => q && typeof q === 'object');
  }
  return e;
}
function normRecord(r) {
  if (!r || !/^[\w-]{1,64}$/.test(r.id || '')) return null;
  const s = num(r.startedAt); if (!s) return null;
  const e = Math.max(s, num(r.endedAt, s));
  return {
    id: r.id, memberId: String(r.memberId || ''), taskId: String(r.taskId || ''), levels: (Array.isArray(r.levels) ? r.levels : []).map(String).slice(0, 5),
    tags: uniqTags(r.tags), startedAt: s, endedAt: e, durationSec: Math.round((e - s) / 1000), source: String(r.source || ''), note: String(r.note || ''),
    qty: Object.fromEntries(Object.entries(r.qty && typeof r.qty === 'object' ? r.qty : {}).map(([k, v]) => [String(k), num(v)]).filter(([, v]) => v > 0)), // その回にこなした数量（数量の行ID → 数）
    updatedAt: num(r.updatedAt), dev: String(r.dev || ''), del: !!r.del, proxyBy: String(r.proxyBy || '') // proxyBy：代理で入力・修正した人
  };
}

/* ---------- 共有データの読み書き ---------- */
const getEnt = (type, id) => { const e = id ? store.ents[type].get(id) : null; return e && !e.del ? e : null; };
const listEnt = type => [...store.ents[type].values()].filter(e => !e.del);
function writeEnt(type, e, patch) {
  const changed = CRDT.write(e, patch, { dev: store.dev, by: store.settings.me, at: now() });
  if (changed.length) store.pending.ents.add(`${type}:${e.id}`);
  return changed;
}
function createEnt(type, fields, id = uid(type[0])) {
  const e = { id };
  store.ents[type].set(id, e);
  writeEnt(type, e, { createdAt: now(), ...fields });
  return normEnt(type, e);
}
function patchEnt(type, id, fields) {
  let e = store.ents[type].get(id);
  if (!e) { if (type !== 'config') return null; e = normEnt('config', { id, m: { vv: {}, d: {}, x: {} } }); store.ents.config.set(id, e); }
  writeEnt(type, e, fields);
  return e;
}
/* 削除は印だけ付ける。その時点で見えていた版を残し、知らない変更があれば競合として知らせる */
function removeEnt(type, id) { const e = store.ents[type].get(id); if (e) writeEnt(type, e, { del: { vv: { ...e.m.vv } } }); }
function restoreEnt(type, id) { const e = store.ents[type].get(id); if (e) writeEnt(type, e, { del: false }); }

const _defaultConfig = { id: 'team', ...DEFAULTS.config };
const cfg = () => store.ents.config.get('team') || _defaultConfig;
const setCfg = patch => { patchEnt('config', 'team', patch); };

/* 他端末の1件を取り込む。戻り値: 'new' | 'updated' | '' */
function mergeEnt(type, inc) {
  if (!DEFAULTS[type] || !CRDT.valid(inc)) return '';
  const cur = store.ents[type].get(inc.id);
  if (!cur) { store.ents[type].set(inc.id, normEnt(type, inc)); store.pending.ents.add(`${type}:${inc.id}`); return 'new'; }
  if (Object.entries(inc.m.vv).every(([d, n]) => (cur.m.vv[d] || 0) >= n)) return ''; // すでに知っている内容
  store.ents[type].set(inc.id, normEnt(type, CRDT.merge(cur, inc)));
  store.pending.ents.add(`${type}:${inc.id}`);
  return 'updated';
}
function mergeRecord(inc) {
  const r = normRecord(inc); if (!r) return false;
  const cur = store.recs.get(r.id);
  if (cur && (cur.updatedAt > r.updatedAt || (cur.updatedAt === r.updatedAt && cur.dev >= r.dev))) return false;
  store.recs.set(r.id, r); store.pending.recs.add(r.id);
  return true;
}

/* ---------- 索引 ---------- */
const idx = { taskActual: new Map(), taskLast: new Map(), byMember: new Map() };
let _memo = new Map(), _memoMin = 0;
function rebuildIndex() {
  store.rev++; _memo = new Map();
  idx.taskActual = new Map(); idx.taskLast = new Map(); idx.byMember = new Map(); idx.taskQty = new Map();
  for (const r of store.recs.values()) {
    if (r.del) continue;
    if (!idx.byMember.has(r.memberId)) idx.byMember.set(r.memberId, []);
    idx.byMember.get(r.memberId).push(r);
    if (!r.taskId) continue;
    idx.taskActual.set(r.taskId, (idx.taskActual.get(r.taskId) || 0) + r.durationSec);
    if ((idx.taskLast.get(r.taskId) || 0) < r.endedAt) idx.taskLast.set(r.taskId, r.endedAt);
    for (const [k, v] of Object.entries(r.qty)) { const m = idx.taskQty.get(r.taskId) || {}; m[k] = (m[k] || 0) + v; idx.taskQty.set(r.taskId, m); }
  }
}
/* 同じデータ・同じ分の間は計算結果を使い回す */
function memo(key, fn) {
  const min = Math.floor(now() / MIN_MS);
  if (min !== _memoMin) { _memoMin = min; _memo = new Map(); }
  if (!_memo.has(key)) _memo.set(key, fn());
  return _memo.get(key);
}

/* ---------- よく使う参照 ---------- */
const me = () => store.settings.me;
const getTask = id => getEnt('task', id), getProject = id => getEnt('project', id), getMember = id => getEnt('member', id), getGroup = id => getEnt('group', id);
/* 参画・退場（グループは開始・解散）。開始日の空欄は登録日、終了日の既定は 9999-12-31（未定） */
const MAX_DAY = '9999-12-31';
const spanFrom = e => e.from || (e.createdAt ? dateKey(e.createdAt) : '0000-01-01');
/* 旧版の「在籍中」を外した人は、外した日を退場日とみなす */
const spanTo = e => e.to && e.to !== MAX_DAY ? e.to : e.active === false ? (e.m?.d?.active ? dateKey(e.m.d.active[2]) : '0000-01-01') : MAX_DAY;
const activeOn = (e, k = todayKey()) => spanFrom(e) <= k && k <= spanTo(e);
const overlaps = (e, a, b) => spanFrom(e) <= b && spanTo(e) >= a;
const spanLabel = e => { const a = spanFrom(e), b = spanTo(e), t = todayKey(); return a > t ? `${fmtDay(a)}から` : b < t ? `${fmtDay(b)}まで` : b !== MAX_DAY ? `${fmtDay(b)}まで` : ''; };
/* 今日参画している人・活動中のグループ（過去の人・グループは listEnt で全件） */
const members = () => listEnt('member').filter(m => activeOn(m)).sort((a, b) => a.no - b.no || a.createdAt - b.createdAt);
const allGroups = () => listEnt('group').sort((a, b) => a.name.localeCompare(b.name, 'ja'));
const groups = () => listEnt('group').filter(g => activeOn(g)).sort((a, b) => a.name.localeCompare(b.name, 'ja'));
const projects = () => listEnt('project').sort((a, b) => a.title.localeCompare(b.title, 'ja'));
const tasks = () => listEnt('task');
const openTasks = () => tasks().filter(t => !t.doneAt);
const projectTitle = id => getProject(id)?.title || '';
/* 案件の表し方：画面は通称（title）。正式な報告・集計では 識別コード・正式名称 も選べる（未入力なら通称） */
const PROJ_NAME_MODES = [['short', '通称'], ['code', '識別コード'], ['codeFormal', '識別コード＋正式名称'], ['formal', '正式名称']];
function projName(id, how = 'short') {
  const p = getProject(id); if (!p) return '';
  const f = p.formal || p.title, c = p.code;
  return how === 'code' ? c || p.title : how === 'formal' ? f : how === 'codeFormal' ? (c ? `${c} ${f}` : f) : p.title;
}
const memberName = id => store.ents.member.get(id)?.name || '';
const memberNo = m => 'M' + String(m.no).padStart(3, '0');
const groupName = id => store.ents.group.get(id)?.name || '';
const isManager = () => ['manager', 'leader', 'subleader'].includes(getMember(me())?.role);
const isBpLead = () => getMember(me())?.role === 'bplead';
/* サブリーダー以上は誰でも、BP責任者は同じ会社の人だけ、個人の記録・集計を見られる */
const canViewMember = id => id === me() || (isManager() && !maskBp(id)) || (isBpLead() && bpGroupsOf(id).some(g => inGroup(me(), g)));
/* 削除できるのは、自分が登録したもの。サブリーダー以上は何でも */
/* 実績の代理入力（急な不在など）：サブリーダー以上とBP責任者（自社の人だけ）が、記録を見られる相手の分を入力・修正できる */
const canProxyFor = id => !!id && id !== me() && (isManager() || isBpLead()) && canViewMember(id);
/* その記録を直せるか：本人、または代理できる人（チーム外タスクの記録は本人だけ） */
const canEditRecord = r => !!r && (r.memberId === me() || (canProxyFor(r.memberId) && !isOutsideRec(r)));
/* 記録の画面で選べるタスク。後から入れる時のために、最近完了したものも出す。
 * 代理の時は、不在の間に担当を替えたものも選べるように、ほかの人の分も出す（チーム外は代理では触れない） */
function recTaskGroups(mid, curId = '') {
  const proxy = mid !== me(), since = now() - 31 * DAY_MS;
  const ok = t => t.id !== curId && !outsideHidden(t) && !(proxy && t.outside) && (!t.doneAt || t.doneAt >= since);
  const his = t => t.assigneeId === mid || ((!t.assigneeId || t.groupOk) && !!t.groupId && inGroup(mid, t.groupId));
  const list = tasks().filter(ok).sort((a, b) => projectTitle(a.projectId).localeCompare(projectTitle(b.projectId), 'ja')), cur = getTask(curId);
  return [['今の選択', cur ? [cur] : []], ['未完了', list.filter(t => !t.doneAt && his(t))], ['最近完了したもの（31日以内）', list.filter(t => t.doneAt && his(t))],
    ['ほかの人のタスク（担当が替わったものなど）', proxy ? list.filter(t => !his(t)) : []]].filter(g => g[1].length);
}
const canDelete = e => !!e && (isManager() || e.createdBy === me());
/* チーム外タスクは、登録した本人と担当の人だけが中身を見られ、編集は登録した本人だけ */
const OUTSIDE_LABEL = 'チーム外タスク';
/* 担当なし・グループ宛てのチーム外タスクは、そのグループのメンバーで共有する（例：BP社内の定例会） */
const sharedOutside = t => !!t?.outside && !t.assigneeId && !!t.groupId && inGroup(me(), t.groupId);
const outsideHidden = t => !!t?.outside && t.createdBy !== me() && t.assigneeId !== me() && !sharedOutside(t);
const canEditTask = t => !t?.outside || !t.createdBy || t.createdBy === me() || sharedOutside(t);
const taskTitle = t => !t ? '' : outsideHidden(t) ? OUTSIDE_LABEL : t.title;
/* 数量：記録ごとに入れた数の累計 */
const qtyCum = (t, q) => num(idx.taskQty?.get(t.id)?.[q.id]);
const qtyDone = (t, q) => num(q.done) || qtyCum(t, q);
const myGroups = () => getMember(me())?.groups || [];
const inGroup = (memberId, groupId) => !!getMember(memberId)?.groups.includes(groupId);
const bpGroupsOf = memberId => (getMember(memberId)?.groups || []).filter(g => getGroup(g)?.kind === 'bp');
/* BP所属の人への直接の割当は、同じ会社の人だけができる（それ以外は会社宛てにする） */
function canAssignTo(memberId, actorId = me()) { const bp = bpGroupsOf(memberId); return !bp.length || bp.some(g => inGroup(actorId, g)); }
const isMine = t => !!t.assigneeId && t.assigneeId === me();
/* groupOk：グループ宛てのままで問題なし（定例会など）。担当者はファシリテーター等として付けてもよく、グループ全員の仕事として扱う */
const isMyGroupTask = t => (!t.assigneeId || !!t.groupOk) && !!t.groupId && myGroups().includes(t.groupId);
/* BP会社単位の表示が有効なとき、他社の人の名前は会社名に置き換える */
const maskBp = memberId => cfg().bpAggregate && !canAssignTo(memberId);
const assigneeLabel = t => t.assigneeId ? (maskBp(t.assigneeId) ? groupName(bpGroupsOf(t.assigneeId)[0]) : memberName(t.assigneeId)) : t.groupId ? groupName(t.groupId) : '担当なし';

function taskActualSec(id) {
  let s = idx.taskActual.get(id) || 0;
  if (store.timer.running && store.timer.taskId === id) s += (now() - store.timer.startedAt) / 1000;
  return s;
}
function levelsForTask(t) { if (outsideHidden(t)) return ['チーム外', '', OUTSIDE_LABEL]; return t ? [projectTitle(t.projectId) || NO_PROJECT, t.category, t.title] : [QUICK_LEVEL, `${todayKey().replaceAll('-', '')}に開始`]; }
function levelsOf(r) { const t = r.taskId ? store.ents.task.get(r.taskId) : null; return t ? levelsForTask(t) : r.levels; }
function tagsForTask(t) { return t ? uniqTags([...(getProject(t.projectId)?.tags || []), ...t.tags]) : []; }

/* ---------- 業務日・休日 ---------- */
function dayOffsetMs() { return minutesFromHHMM(store.settings.dayBoundary, 0) * MIN_MS; }
function bizDayKey(t = now()) { return dateKey(t - dayOffsetMs()); }
function bizDayStartOfKey(key) { return parseDateKey(key) + dayOffsetMs(); }
function todayKey() { return bizDayKey(); }
const addDaysKey = (key, n) => dateKey(addDays(parseDateKey(key), n));
/* 休日なら名前、勤務日なら ''（登録した休日・出勤日 → 祝日 → 休みの曜日 の順に判定） */
function holidayName(key) {
  return memo('hol:' + key, () => {
    const c = cfg(), own = c.holidays.find(h => h.date === key);
    if (own) return own.work ? '' : (own.name || '休日');
    const nat = c.nationalHolidays && jpHolidays(+key.slice(0, 4)).get(key);
    if (nat) return nat;
    const wd = new Date(parseDateKey(key)).getDay();
    return c.offWeekdays.includes(wd) ? WEEKDAYS[wd] + '曜' : '';
  });
}
const isWorkday = key => !holidayName(key);
const baseSecOf = key => isWorkday(key) ? cfg().baseMinutes * 60 : 0;
/* チームに使える時間＝1日に割り当てできる時間 × チームに関わる割合（兼務の人は少なくなる） */
const teamPctOf = m => Math.min(100, Math.max(0, num(m.teamPct, 100)));
const memberCap = m => Math.round((m.capMin || cfg().baseMinutes) * teamPctOf(m) / 100);
const memberCapOn = (m, key) => isWorkday(key) && !m.daysOff.includes(key) && activeOn(m, key) ? memberCap(m) : 0;
function nextOccurrence(due, repeat) {
  const base = parseLocalDateTime(due);
  if (Number.isNaN(base)) return '';
  const time = due.length > 10 ? due.slice(10) : '';
  let d = new Date(base);
  const step = () => {
    if (repeat === 'monthly') { const day = new Date(base).getDate(); d = new Date(d.getFullYear(), d.getMonth() + 1, 1); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); }
    else d = new Date(addDays(d.getTime(), repeat === 'weekly' ? 7 : 1));
  };
  step();
  if (repeat === 'weekday') for (let i = 0; i < 30 && !isWorkday(dateKey(d.getTime())); i++) step();
  return dateKey(d.getTime()) + time;
}

/* ---------- メンバー番号：別々のPCで同時に登録して重なったら、後から登録した側を振り直す ---------- */
function nextMemberNo() { return Math.max(0, ...listEnt('member').map(m => m.no)) + 1; }
function fixMemberNumbers() {
  const seen = new Set(); let n = 0;
  for (const m of listEnt('member').sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))) {
    if (!m.no || seen.has(m.no)) { if (m.m.d.createdAt?.[0] === store.dev) { patchEnt('member', m.id, { no: nextMemberNo() }); n++; } }
    else seen.add(m.no);
  }
  return n;
}

/* ---------- タスク ---------- */
function isToday(t) { return store.settings.today[t.id] === todayKey(); }
function setToday(id, on) { if (on) store.settings.today[id] = todayKey(); else delete store.settings.today[id]; saveSettings(); }
function addTask(fields) {
  const f = { createdBy: me(), ...fields };
  if (f.assigneeId || f.groupId) { f.assignedAt = now(); f.assignedBy = me(); }
  return createEnt('task', f);
}
function updateTask(id, fields, reason = '') {
  const t = getTask(id); if (!t) return null;
  const f = { ...fields };
  if (('assigneeId' in f && f.assigneeId !== t.assigneeId) || ('groupId' in f && f.groupId !== t.groupId)) { f.assignedAt = now(); f.assignedBy = me(); }
  if ('due' in f && t.due && f.due !== t.due) f.dueLog = [...t.dueLog, { from: t.due, to: f.due, by: me(), at: now(), reason }].slice(-20);
  if ('state' in f && f.state !== 'later' && t.held) f.held = null;
  let spawnedId = '';
  if (f.doneAt && !t.doneAt) { f.issue = null; f.progress = 100; spawnedId = spawnNext(t); }
  if (f.doneAt === 0 && t.doneAt && t.progress === 100) f.progress = 0;
  if (f.doneAt === 0 && t.doneAt) dropUntouchedSpawn(t); // 未完了に戻したら、作った次回も（まだ手を付けていなければ）消す
  patchEnt('task', id, f);
  return { task: t, spawnedId };
}
/* 写しの担当：他社BPの人へは直接割り当てられないので、会社宛てにする */
const whoForCopy = t => t.assigneeId && !canAssignTo(t.assigneeId) ? { assigneeId: '', groupId: t.groupId || bpGroupsOf(t.assigneeId)[0] || '' } : { assigneeId: t.assigneeId, groupId: t.groupId };
/* コピーして作成：案件・担当・想定時間・数量（予定）・インプットなどを引き継ぎ、日付・繰り返し・進捗・詰まり・アウトプットは引き継がない */
function copyFields(t) {
  const m = getMember(t.assigneeId), gone = t.assigneeId && !(m && activeOn(m)); // 退場した人の分は自分に（グループ宛てで問題なしなら担当なし）
  return {
    title: t.title, kind: t.kind, projectId: t.projectId, category: t.category, tags: [...t.tags], note: t.note, priority: t.priority, estimateMin: t.estimateMin, estDays: t.estDays, outside: t.outside, groupOk: t.groupOk,
    ...(gone ? { assigneeId: t.groupOk ? '' : me(), groupId: t.groupOk ? t.groupId : '' } : whoForCopy(t)),
    state: ['waiting', 'later'].includes(t.state) ? 'next' : t.state, quants: t.quants.map(q => ({ ...q, done: 0 })), inputs: structuredClone(t.inputs)
  };
}
/* 分割：元のタスクを「名前_1」にし（実績・進捗・詰まりはそのまま）、同じ中身の「名前_2」～を作る。even なら想定時間・日数・数量を等分 */
function splitTask(id, n, { even = false } = {}) {
  const t = getTask(id); if (!t || t.doneAt || !(n >= 2)) return null;
  const { id: _, m, del, doneAt, progress, issue, held, dueLog, createdAt, createdBy, assignedAt, assignedBy, ...rest } = structuredClone(t);
  const est = evenParts(t.estimateMin, n), plan = t.quants.map(q => evenParts(num(q.plan), n));
  const part = i => !even ? {} : { estimateMin: est[i], estDays: Math.round(t.estDays / n * 100) / 100, quants: rest.quants.map((q, k) => ({ ...q, plan: plan[k][i] })) };
  const parts = Array.from({ length: n }, (_x, i) => ({ title: `${rest.title}_${i + 1}`, ...part(i) })), who = whoForCopy(t);
  const ids = parts.slice(1).map(p => { const f = { ...structuredClone(rest), ...who, ...p }; f.quants = f.quants.map(q => ({ ...q, done: 0 })); return addTask(f).id; });
  updateTask(id, parts[0]);
  return { ids, before: { title: rest.title, estimateMin: rest.estimateMin, estDays: rest.estDays, quants: rest.quants } };
}
const nextOccId = (t, due) => (t.id.split('-')[0] + '-' + due.replace(/\D/g, '')).slice(0, 64);
function dropUntouchedSpawn(t) {
  const due = t.repeat && t.due && nextOccurrence(t.due, t.repeat); if (!due) return;
  const s = store.ents.task.get(nextOccId(t, due));
  if (s && !s.del && !s.doneAt && !taskActualSec(s.id)) removeEnt('task', s.id);
}
function spawnNext(t) {
  if (!t.repeat || !t.due) return '';
  const due = nextOccurrence(t.due, t.repeat); if (!due) return '';
  const { id, m, del, doneAt, progress, issue, held, dueLog, createdAt, assignedAt, start, ...rest } = t;
  // 両方のPCで同時に完了しても次回が二重にならないよう、IDを元タスク＋日付から決める
  const nid = nextOccId(t, due);
  const old = store.ents.task.get(nid);
  if (old) { if (old.del) restoreEnt('task', nid); return nid; }
  return createEnt('task', { ...rest, due, quants: t.quants.map(q => ({ ...q, done: 0 })), inputs: structuredClone(t.inputs), outputs: [] }, nid).id;
}
/* 日時固定（Calendar）の繰り返しは、過ぎた回を次回へ送る。自分が持っているものだけ */
function rollRecurring() {
  const today = todayKey(); let n = 0;
  for (const t of openTasks()) {
    if (!t.repeat || !t.due || t.state !== 'calendar' || !(isMine(t) || (!t.assigneeId && t.createdBy === me()))) continue;
    let due = t.due, guard = 0;
    while (due.slice(0, 10) < today && guard++ < 400) due = nextOccurrence(due, t.repeat);
    if (due !== t.due) { patchEnt('task', t.id, { due }); n++; }
  }
  return n;
}
function findOrCreateProject(title) {
  const k = cmpKey(title); if (!k) return '';
  const hit = projects().find(p => cmpKey(p.title) === k) || projects().find(p => p.code && cmpKey(p.code) === k); // 通称か識別コードで探す
  return hit ? hit.id : createEnt('project', { title: nfkc(title), color: listEnt('project').length % 8 }).id;
}

/* ---------- 記録 ---------- */
function putRecord(fields) {
  const r = normRecord({ memberId: me(), ...fields, id: fields.id || uid('r'), updatedAt: now(), dev: store.dev });
  if (!r) return null;
  store.recs.set(r.id, r); store.pending.recs.add(r.id);
  store.onRecordChange?.(r);
  return r;
}
const getRecord = id => { const r = store.recs.get(id); return r && !r.del ? r : null; };
function updateRecord(id, fields) { const r = store.recs.get(id); return r ? putRecord({ ...r, ...fields }) : null; }
const deleteRecord = id => updateRecord(id, { del: true });

/* ---------- タイマー ---------- */
function timerElapsedSec() { return store.timer.running ? (now() - store.timer.startedAt) / 1000 : 0; }
function startTimer({ taskId = '', levels = null, tags = null, note = '', resume = null } = {}) {
  const t = getTask(taskId);
  store.timer = { running: true, startedAt: now(), taskId: t ? t.id : '', levels: levels || levelsForTask(t), tags: tags || tagsForTask(t), note, resume };
  saveTimer(); store.onTimerChange?.();
}
function stopTimer({ endAt = now(), discard = false } = {}) {
  if (!store.timer.running) return null;
  const tm = store.timer, dur = Math.round((endAt - tm.startedAt) / 1000), minSec = Math.max(1, num(store.settings.minRecordSec, 30));
  let rec = null;
  if (!discard && dur >= minSec) rec = putRecord({ taskId: tm.taskId, levels: tm.taskId ? [] : tm.levels, tags: tm.tags, startedAt: tm.startedAt, endedAt: endAt, source: 'timer', note: tm.note });
  store.timer = emptyTimer(); saveTimer(); store.onTimerChange?.();
  return { rec, resume: tm.resume, tooShort: !discard && dur < minSec, minSec };
}

/* チーム外タスクの記録（チームの集計・負荷に入れない） */
const isOutsideRec = r => !!store.ents.task.get(r.taskId)?.outside;
/* 期間の記録。member を省くと全員。team: チーム外タスクの記録を除く */
function recordsInRange(from, to, { member = '', includeRunning = true, team = false } = {}) {
  const src = member ? (idx.byMember.get(member) || []) : [...idx.byMember.values()].flat();
  const list = src.filter(r => r.startedAt >= from && r.startedAt <= to);
  if (includeRunning && store.timer.running && (!member || member === me()) && store.timer.startedAt >= from && store.timer.startedAt <= to) {
    list.push({ id: '__running', memberId: me(), taskId: store.timer.taskId, levels: store.timer.levels, tags: store.timer.tags, startedAt: store.timer.startedAt, endedAt: now(), durationSec: Math.round(timerElapsedSec()), source: 'running', note: store.timer.note });
  }
  return team ? list.filter(r => !isOutsideRec(r)) : list;
}
/* 今なにをしているか（自分は手元のタイマー、他の人は共有フォルダの状況ファイル） */
function liveOf(memberId) {
  if (memberId === me()) return { memberId, timer: store.timer.running ? store.timer : null, at: now(), closed: store.settings.closedDay === todayKey() };
  let best = null;
  for (const l of store.live.values()) if (l.memberId === memberId && (!best || l.at > best.at)) best = l;
  return best;
}

/* ---------- 競合 ---------- */
function listConflicts() {
  return memo('conflicts', () => {
    const out = [];
    for (const type of TYPES) for (const e of store.ents[type].values()) {
      if (e.del) {
        const edited = CRDT.editedAfterDelete(e);
        if (edited.length) {
          const d = e.m.d.del, f = edited.map(x => ({ at: e.m.d[x][2], by: e.m.d[x][3] })).sort((a, b) => b.at - a.at)[0];
          out.push({ key: `${type}:${e.id}:del`, type, id: e.id, field: 'del', e, options: [{ v: e.del, at: d[2], by: d[3], text: '削除する' }, { v: false, at: f.at, by: f.by, text: `残す（${edited.map(x => FIELD_LABELS[x] || x).join('・')} を変更していた）` }] });
        }
        continue;
      }
      for (const f of CRDT.conflictFields(e, LWW[type])) out.push({ key: `${type}:${e.id}:${f}`, type, id: e.id, field: f, e, options: CRDT.distinct(CRDT.siblings(e, f)) });
    }
    const at = c => Math.max(...c.options.map(o => o.at));
    return out.sort((a, b) => at(b) - at(a));
  });
}
function resolveConflict(c, value) {
  if (c.field === 'del') return value ? removeEnt(c.type, c.id) : restoreEnt(c.type, c.id);
  patchEnt(c.type, c.id, { [c.field]: structuredClone(value) });
}

/* ---------- まとめて書き出し・取り込み ---------- */
function bundle() {
  return { app: 'TaskClockTeam', schema: 1, exportedAt: new Date().toISOString(), dev: store.dev, teamId: store.settings.teamId, ents: Object.fromEntries(TYPES.map(t => [t, [...store.ents[t].values()]])), recs: [...store.recs.values()] };
}
function mergeBundle(b) {
  const res = { ents: 0, recs: 0 };
  for (const t of TYPES) for (const e of Array.isArray(b.ents?.[t]) ? b.ents[t] : []) if (mergeEnt(t, e)) res.ents++;
  for (const r of Array.isArray(b.recs) ? b.recs : []) if (mergeRecord(r)) res.recs++;
  return res;
}
/* 個人版 Task Clock の JSON を自分のデータとして取り込む（何度取り込んでも重複しない） */
function importTaskClock(d) {
  const ok = id => /^[\w-]{1,64}$/.test(id || ''); let p = 0, t = 0, r = 0;
  for (const x of d.projects || []) if (ok(x.id) && !store.ents.project.has(x.id)) { createEnt('project', { title: String(x.title || ''), tags: uniqTags(x.tags), color: num(x.color), note: String(x.note || ''), archived: !!x.archived }, x.id); p++; }
  for (const x of d.tasks || []) if (ok(x.id) && !store.ents.task.has(x.id)) {
    createEnt('task', { title: String(x.title || ''), projectId: ok(x.projectId) ? x.projectId : '', category: String(x.category || ''), tags: uniqTags(x.tags), state: STATES.includes(x.state) ? x.state : 'inbox', due: String(x.due || ''), review: String(x.review || ''), estimateMin: num(x.estimateMin), repeat: REPEAT_LABELS[x.repeat] ? x.repeat : '', note: String(x.note || ''), doneAt: x.done ? num(x.doneAt) || now() : 0, createdAt: num(x.createdAt) || now(), createdBy: me(), assigneeId: me(), kind: x.projectId ? '案件' : 'その他' }, x.id); t++;
  }
  for (const x of d.records || []) if ((x.kind || x.recordKind) !== 'plan' && ok(x.id) && !store.recs.has(x.id)) if (putRecord({ ...x, memberId: me() })) r++;
  return { p, t, r };
}
async function wipeAll() {
  await _flushing; _db.close();
  await new Promise(res => { const q = indexedDB.deleteDatabase(NS); q.onsuccess = q.onerror = q.onblocked = res; });
  localStorage.removeItem(LS_SETTINGS); localStorage.removeItem(LS_TIMER);
}
