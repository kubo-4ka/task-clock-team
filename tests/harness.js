// 1台分のアプリ（画面なし）を独立した環境で動かす。共有フォルダはメモリ上の偽物を使う
const vm = require('vm'), fs = require('fs'), path = require('path');
const FILES = ['util', 'crdt', 'store', 'analysis', 'sync'];
const clock = { t: new Date(2026, 11, 14, 9, 0).getTime() }; // 2026/12/14(月) 9:00
function device(name) {
  const ls = new Map();
  const FakeDate = class extends Date { constructor(...a) { if (a.length) super(...a); else super(clock.t); } static now() { return clock.t; } };
  const ctx = vm.createContext({ console, Date: FakeDate, structuredClone, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, URLSearchParams, location: { search: '' }, navigator: {}, window: {}, alert(m) { throw new Error(m); },
    localStorage: { getItem: k => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, v), removeItem: k => ls.delete(k) } });
  for (const f of FILES) vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8'), ctx, { filename: f + '.js' });
  const run = code => vm.runInContext(code, ctx);
  run(`dbTx = async () => {}; store.dev = ${JSON.stringify(name)}; var onPulled = () => {}, onLivePulled = () => {}, renderSyncChip = () => {};
    store.onLocalChange = () => { sync.S.dirty.state = true; }; store.onRecordChange = r => sync.markRecord(r); store.onTimerChange = () => { sync.S.dirty.live = true; }; rebuildIndex();`);
  return {
    run, ctx, j: code => JSON.parse(run(`JSON.stringify(${code})`)),
    connect: dir => { ctx.__dir = dir; run('sync.S.dir = __dir; sync.markAll()'); },
    sync: async () => { await run('sync.run()'); if (run('sync.S.status') === 'error') throw new Error(run('sync.S.error')); }
  };
}
function memDir() {
  const files = new Map(), dirs = new Map(); let ver = 0;
  const nf = () => Object.assign(new Error('not found'), { name: 'NotFoundError' });
  const fileHandle = n => ({
    kind: 'file',
    getFile: async () => { const f = files.get(n); return { lastModified: f.v, size: f.text.length, text: async () => f.text }; },
    createWritable: async () => { let b = ''; return { write: async t => { b += t; }, close: async () => { files.set(n, { text: b, v: ++ver }); }, abort: async () => {} }; }
  });
  return {
    files, dirs, name: 'nas', writes: () => ver,
    getDirectoryHandle: async (n, { create } = {}) => { if (!dirs.has(n)) { if (!create) throw nf(); dirs.set(n, memDir()); } return dirs.get(n); },
    getFileHandle: async (n, { create } = {}) => { if (!files.has(n) && !create) throw nf(); return fileHandle(n); },
    entries: async function* () { for (const n of [...files.keys()]) yield [n, fileHandle(n)]; }
  };
}
module.exports = { device, memDir, clock };
