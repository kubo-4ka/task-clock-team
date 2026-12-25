const test = require('node:test'), assert = require('node:assert');
const { device, memDir, clock } = require('./harness');
const CRDT = require('../js/crdt.js');
const tick = (m = 1) => { clock.t += m * 60000; };
async function team(n) {
  const dir = memDir(), ds = [];
  for (let i = 0; i < n; i++) { const d = device('dev' + i); d.connect(dir); d.run(`store.settings.me='m${i}'; createEnt('member',{name:'人${i}',no:${i + 1}},'m${i}'); commit()`); ds.push(d); tick(); }
  const all = async (r = 2) => { for (let k = 0; k < r; k++) for (const d of ds) await d.sync(); };
  await all(); return { ds, dir, all };
}
const edit = (d, f) => { tick(); d.run(`updateTask('t1',${JSON.stringify(f)}); commit()`); };
const T = d => d.j(`store.ents.task.get('t1')`), C = d => d.j(`listConflicts().map(c=>[c.field,c.options.map(o=>o.v)])`);
async function withTask(n) { const t = await team(n); t.ds[0].run(`createEnt('task',{title:'設計',due:'2026-12-18',assigneeId:'m1'},'t1'); commit()`); await t.all(); return t; }

test('全員に届く・空回りの書き込みをしない', async () => {
  const { ds, dir, all } = await withTask(3);
  for (const d of ds) assert.equal(T(d).title, '設計');
  assert.equal(ds[2].run('members().length'), 3);
  const writes = () => [...dir.dirs.values()].reduce((a, x) => a + x.writes(), 0), w = writes();
  await all(3); assert.equal(writes(), w);
});
test('別々の項目の同時変更は競合せず両方残る', async () => {
  const { ds, all } = await withTask(3);
  edit(ds[0], { due: '2026-12-25' }); edit(ds[1], { title: '外部設計' }); await all();
  for (const d of ds) { assert.equal(T(d).due, '2026-12-25'); assert.equal(T(d).title, '外部設計'); assert.deepEqual(C(d), []); }
});
test('相手の変更を見てから直したものは競合しない', async () => {
  const { ds, all } = await withTask(2);
  edit(ds[0], { due: '2026-12-25' }); await all(); edit(ds[1], { due: '2026-12-28' }); await all();
  for (const d of ds) { assert.equal(T(d).due, '2026-12-28'); assert.deepEqual(C(d), []); }
});
test('同じ項目の同時変更は全員に競合として見え、1人が選べば全員で解消', async () => {
  const { ds, all } = await withTask(3);
  edit(ds[0], { due: '2026-12-25' }); edit(ds[1], { due: '2026-12-21' }); await all();
  for (const d of ds) assert.deepEqual(C(d), [['due', ['2026-12-21', '2026-12-25']]]);
  tick(); ds[2].run(`resolveConflict(listConflicts()[0],'2026-12-25'); commit()`); await all();
  for (const d of ds) { assert.equal(T(d).due, '2026-12-25'); assert.deepEqual(C(d), []); }
});
test('3人の同時変更は候補3つ。同じ値なら競合にしない', async () => {
  const { ds, all } = await withTask(3);
  ds.forEach((d, i) => edit(d, { title: 'x' + i })); await all(); assert.equal(C(ds[0])[0][1].length, 3);
  ds.forEach(d => edit(d, { title: '同じ' })); await all(); for (const d of ds) assert.deepEqual(C(d), []);
});
test('削除と編集の同時発生は競合。普通の削除は競合しない', async () => {
  const { ds, all } = await withTask(2);
  tick(); ds[0].run(`removeEnt('task','t1'); commit()`); edit(ds[1], { title: '変更' }); await all();
  for (const d of ds) { assert.equal(C(d).length, 1); assert.equal(C(d)[0][0], 'del'); }
  tick(); ds[1].run(`resolveConflict(listConflicts()[0], false); commit()`); await all();
  for (const d of ds) { assert.equal(T(d).del, false); assert.equal(T(d).title, '変更'); assert.deepEqual(C(d), []); }
  tick(); ds[1].run(`removeEnt('task','t1'); commit()`); await all();
  for (const d of ds) { assert.ok(T(d).del); assert.deepEqual(C(d), []); }
});
test('実績は新しい方・削除も伝わる。月ごとのファイルに分かれる', async () => {
  const { ds, dir, all } = await withTask(2);
  ds[0].run(`putRecord({id:'r1',taskId:'t1',startedAt:${clock.t - 36e5},endedAt:${clock.t}}); commit()`); await all();
  assert.equal(ds[1].run(`taskActualSec('t1')`), 3600);
  assert.ok([...dir.dirs.get('records').files.keys()].includes('dev0_202612.json'));
  tick(); ds[0].run(`deleteRecord('r1'); commit()`); await all(); assert.equal(ds[1].run(`taskActualSec('t1')`), 0);
});
test('計測中の状況が他の人から見える', async () => {
  const { ds, all } = await withTask(2);
  ds[1].run(`startTimer({taskId:'t1'}); commit()`); await all(); assert.equal(ds[0].run(`liveOf('m1').timer.label`), '設計');
  ds[1].run(`stopTimer(); commit()`); await all(); assert.equal(ds[0].run(`liveOf('m1').timer`), null);
});
test('壊れたファイル・不正なIDがあっても止まらない', async () => {
  const { ds, dir, all } = await withTask(2);
  dir.dirs.get('state').files.set('broken.json', { text: '{"app":', v: 9999 });
  dir.dirs.get('state').files.set('evil.json', { text: JSON.stringify({ app: 'TaskClockTeam', ents: { task: [{ id: '"><img>', m: { vv: {}, d: {}, x: {} } }] } }), v: 9998 });
  await all(); assert.equal(ds[0].run('sync.S.bad.size'), 1); assert.equal(ds[0].run('store.ents.task.size'), 1);
});
test('番号の重なりは後から登録した側が振り直される', async () => {
  const dir = memDir(), a = device('A'), b = device('B');
  for (const [d, n] of [[a, 'ma'], [b, 'mb']]) { tick(); d.connect(dir); d.run(`store.settings.me='${n}'; createEnt('member',{name:'${n}',no:nextMemberNo()},'${n}'); commit()`); }
  for (let i = 0; i < 4; i++) { await a.sync(); await b.sync(); }
  for (const d of [a, b]) assert.deepEqual(d.j('members().map(m=>[m.id,m.no])'), [['ma', 1], ['mb', 2]]);
});
test('乱数の変更を併合：順番によらず一致する', () => {
  let seed = 7; const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
  for (let round = 0; round < 200; round++) {
    const base = { id: 'e' }; CRDT.write(base, { a: 0, b: 0 }, { dev: 'x', by: '', at: 0 });
    const rep = [0, 1, 2, 3].map(() => structuredClone(base));
    for (let i = 0; i < 25; i++) { const k = rnd(4); if (rnd(3)) CRDT.write(rep[k], { [rnd(2) ? 'a' : 'b']: rnd(4) }, { dev: 'd' + k, by: '', at: rnd(50) }); else rep[k] = CRDT.merge(rep[k], structuredClone(rep[rnd(4)])); }
    const fold = o => o.map(i => structuredClone(rep[i])).reduce((x, y) => CRDT.merge(x, y));
    const view = e => CRDT.key([e.a, e.b, e.m.vv, Object.fromEntries(Object.entries(e.m.x).map(([f, l]) => [f, l.map(s => s.v)]))]);
    const want = view(fold([0, 1, 2, 3]));
    for (const o of [[3, 2, 1, 0], [1, 3, 0, 2], [2, 0, 3, 1, 2, 0]]) assert.equal(view(fold(o)), want);
  }
});

/* ---- 分析 ---- */
function solo() { clock.t = new Date(2026, 11, 14, 9, 0).getTime(); const d = device('S'); d.run(`store.settings.me='m'; createEnt('member',{name:'私',no:1},'m'); commit()`); return d; }
const add = (d, f) => d.run(`addTask(${JSON.stringify({ state: 'next', assigneeId: 'm', ...f })}).id`);
const load = d => d.j(`memberLoad('m')`);
test('負荷：1日8h×5日で 20h → 50%。時間外は不要', () => {
  const d = solo(); add(d, { title: 'a', due: '2026-12-18', estimateMin: 1200 }); d.run('commit()');
  assert.equal(load(d).pct, 50); assert.equal(load(d).short, null);
});
test('時間外不可避：水曜までに 30h は 24h しか空きがなく 6h 不足', () => {
  const d = solo(); add(d, { title: 'a', due: '2026-12-16', estimateMin: 1800 }); d.run('commit()');
  const l = load(d); assert.deepEqual([l.short.min, l.short.due, l.status], [360, '2026-12-16', 'over']);
});
test('時間外不可避：遠い期限に余裕があっても、手前の期限で判定する', () => {
  const d = solo(); add(d, { title: 'a', due: '2026-12-15', estimateMin: 1020 }); add(d, { title: 'b', due: '2026-12-31', estimateMin: 60 }); d.run('commit()');
  assert.equal(load(d).short.due, '2026-12-15');
});
test('休暇・今日の実績・進捗・中断が負荷に反映される', () => {
  const d = solo(); const id = add(d, { title: 'a', due: '2026-12-15', estimateMin: 960 }); d.run('commit()');
  assert.equal(load(d).short, null);
  d.run(`patchEnt('member','m',{daysOff:['2026-12-15']}); commit()`); assert.equal(load(d).short.min, 480);
  d.run(`updateTask('${id}',{progress:50}); commit()`); assert.equal(load(d).short, null);
  clock.t = new Date(2026, 11, 14, 13, 0).getTime();
  d.run(`putRecord({startedAt:${clock.t - 4 * 36e5},endedAt:${clock.t}}); commit()`); assert.equal(load(d).short.min, 240);
  d.run(`updateTask('${id}',{state:'later'}); commit()`); assert.equal(load(d).short, null);
});
test('タスク不足を検出する', () => { const d = solo(); add(d, { title: 'a', due: '2026-12-18', estimateMin: 300 }); d.run('commit()'); assert.equal(load(d).status, 'under'); });
test('祝日・年末の休日登録を勤務日から除く', () => {
  const d = solo(); d.run(`setCfg({holidays:[{date:'2026-12-29',name:'年末'}]}); commit()`);
  assert.deepEqual(['2026-12-29', '2027-01-01', '2026-12-28'].map(k => d.run(`isWorkday('${k}')`)), [false, false, true]);
});
test('問題検出：期限超過・間に合わない・詰まり・担当なし', () => {
  const d = solo(); add(d, { title: '超過', due: '2026-12-11' }); add(d, { title: '不足', due: '2026-12-15', estDays: 4 }); add(d, { title: '詰', issue: { kind: '回答待ち', text: '', at: clock.t - 4 * 864e5 } }); add(d, { title: '無', assigneeId: '' }); d.run('commit()');
  const a = d.j(`teamAlerts().map(a=>a.title+':'+a.label+':'+a.sev)`);
  for (const x of ['超過:期限超過:critical', '不足:期限に間に合わない見込み:critical', '詰:回答待ち:critical', '無:担当なし:warning']) assert.ok(a.includes(x), x + ' / ' + a);
});
test('生産性：15時間で XX案件のCD 300ステップ', () => {
  const d = solo(); const id = d.run(`addTask({title:'実装',assigneeId:'m',projectId:findOrCreateProject('XX案件'),category:'CD',quants:[{id:'q',unit:'ステップ',plan:300,done:300}]}).id`);
  d.run(`putRecord({taskId:'${id}',startedAt:${clock.t - 15 * 36e5},endedAt:${clock.t}}); updateTask('${id}',{doneAt:${clock.t}}); commit()`);
  assert.equal(d.run(`productivityLine(productivity(0,now()).rows[0])`), '15.0時間で XX案件のCD 300ステップ（20ステップ/時）');
  assert.equal(d.j(`suggestEstimate('x','CD','ステップ',100)`).min, 300);
});
test('BP所属の個人へは、同じ会社の人だけが割り当てられる', () => {
  const d = solo(); d.run(`createEnt('group',{name:'B社',kind:'bp'},'g'); createEnt('member',{name:'b1',groups:['g']},'b1'); createEnt('member',{name:'b2',groups:['g']},'b2'); commit()`);
  assert.equal(d.run(`canAssignTo('b1')`), false); assert.equal(d.run(`canAssignTo('b1','b2')`), true); assert.deepEqual(d.j(`loadUnits().map(u=>u.name)`), ['私', 'B社']);
});
test('繰り返しは同時に完了しても次回が1件、期日変更は履歴に残る', async () => {
  const { ds, all } = await withTask(2); ds[0].run(`updateTask('t1',{repeat:'weekly'}); commit()`); await all();
  for (const d of ds) { tick(); d.run(`updateTask('t1',{doneAt:now()}); commit()`); } await all();
  assert.equal(ds[0].run('openTasks().length'), 1); assert.deepEqual(C(ds[0]), []);
  edit(ds[0], { due: '2026-12-30' }); assert.equal(T(ds[0]).dueLog.length, 1);
});
test('コピー：中身は引き継ぎ、日付・進捗・実績の数・アウトプットは引き継がない', () => {
  const d = solo(), id = add(d, { title: 'a', state: 'later', due: '2026-12-18', repeat: 'weekly', progress: 50, estimateMin: 90, category: 'UT', quants: [{ id: 'q', plan: 10, unit: '件', done: 4 }], outputs: [{ name: 'x' }] });
  const c = d.j(`copyFields(getTask('${id}'))`);
  assert.equal(c.state, 'next'); assert.equal(c.estimateMin, 90); assert.equal(c.category, 'UT'); assert.equal(c.assigneeId, 'm'); assert.deepEqual(c.quants, [{ id: 'q', plan: 10, unit: '件', done: 0 }]);
  for (const k of ['due', 'repeat', 'progress', 'outputs', 'doneAt', 'id']) assert.ok(!(k in c), k);
});
test('分割：連番で同じ中身。実績は _1 に残り、等分なら合計が変わらない。元に戻せる', () => {
  const d = solo(), id = add(d, { title: '設計', due: '2026-12-18', progress: 20, estimateMin: 100, quants: [{ id: 'q', plan: 10, unit: '件' }] });
  d.run(`putRecord({taskId:'${id}',startedAt:${clock.t - 36e5},endedAt:${clock.t}}); commit()`);
  const s = d.j(`splitTask('${id}',3,{even:true})`), L = () => d.j('openTasks()').sort((a, b) => a.title < b.title ? -1 : 1);
  assert.deepEqual(L().map(t => [t.title, t.estimateMin, t.quants[0].plan, t.progress, t.due]), [['設計_1', 34, 4, 20, '2026-12-18'], ['設計_2', 33, 3, 0, '2026-12-18'], ['設計_3', 33, 3, 0, '2026-12-18']]);
  assert.equal(d.run(`taskActualSec('${id}')`), 3600); assert.equal(d.run(`getTask('${id}').title`), '設計_1');
  d.ctx.__s = s; d.run(`__s.ids.forEach(x=>removeEnt('task',x)); updateTask('${id}',__s.before); commit()`);
  assert.deepEqual(L().map(t => [t.title, t.estimateMin, t.quants[0].plan]), [['設計', 100, 10]]);
  d.run(`splitTask('${id}',2)`); assert.deepEqual(L().map(t => t.estimateMin), [100, 100]);
});
test('代理の記録：完了したもの・担当が替わったものも選べる。チーム外は出ない。本人の時はほかの人の分を出さない', () => {
  const d = solo(); d.run(`patchEnt('member','m',{role:'subleader'}); createEnt('member',{name:'休',no:2},'x'); commit()`);
  const mk = f => add(d, f); mk({ title: '途中', assigneeId: 'x' }); const done = mk({ title: '済み', assigneeId: 'x' }), old = mk({ title: '昔', assigneeId: 'x' }); mk({ title: '交代', assigneeId: 'm' }); mk({ title: '外', assigneeId: 'x', outside: true });
  d.run(`updateTask('${done}',{doneAt:now()}); updateTask('${old}',{doneAt:now()-40*DAY_MS}); commit()`);
  const G = id => Object.fromEntries(d.j(`recTaskGroups('${id}')`).map(([l, ts]) => [l.slice(0, 2), ts.map(t => t.title)]));
  assert.deepEqual(G('x'), { '未完': ['途中'], '最近': ['済み'], 'ほか': ['交代'] }); assert.deepEqual(G('m'), { '未完': ['交代'] });
});
test('代理入力：BP責任者は自社の人だけ。サブリーダー以上は他社の個人には触れない。メンバーはできない', () => {
  const d = solo(); d.run(`for (const [g,k] of [['A','bp'],['B','bp'],['T','team']]) createEnt('group',{name:g,kind:k},g);
    createEnt('member',{name:'長',role:'bplead',groups:['A','T']},'lead'); createEnt('member',{name:'a1',groups:['A','T']},'a1'); createEnt('member',{name:'b1',groups:['B','T']},'b1'); createEnt('member',{name:'社',groups:['T']},'s1'); createEnt('member',{name:'副',role:'subleader',groups:['T']},'sub'); commit()`);
  const can = who => { d.run(`store.settings.me='${who}'`); return d.j(`['a1','b1','s1','lead','sub'].filter(canProxyFor)`); };
  assert.deepEqual(can('lead'), ['a1']); assert.deepEqual(can('sub'), ['s1']); assert.deepEqual(can('a1'), []); assert.deepEqual(can('s1'), []);
  d.run(`store.settings.me='a1'; putRecord({id:'r1',startedAt:${clock.t - 36e5},endedAt:${clock.t}}); store.settings.me='b1'; putRecord({id:'r2',startedAt:${clock.t - 36e5},endedAt:${clock.t}}); store.settings.me='lead'`);
  assert.deepEqual(d.j(`['r1','r2'].map(i=>canEditRecord(getRecord(i)))`), [true, false]);
});
test('翌勤務日は休日と自分の休暇を飛ばす', () => {
  const d = solo(); assert.equal(d.run(`myNextWorkKey('2026-12-17')`), '2026-12-18'); assert.equal(d.run(`myNextWorkKey('2026-12-18')`), '2026-12-21');
  d.run(`patchEnt('member','m',{daysOff:['2026-12-21']}); commit()`); assert.equal(d.run(`myNextWorkKey('2026-12-18')`), '2026-12-22');
});
test('個人版の JSON を取り込める（2回でも重複しない）', () => {
  const d = solo(); d.ctx.__x = { projects: [{ id: 'p_1', title: 'A' }], tasks: [{ id: 't_1', title: 'x', projectId: 'p_1', done: false }], records: [{ id: 'r_1', taskId: 't_1', startedAt: 1e12, endedAt: 1e12 + 36e5, kind: 'actual' }, { id: 'r_2', startedAt: 1e12, kind: 'plan' }] };
  assert.deepEqual(d.j('importTaskClock(__x)'), { p: 1, t: 1, r: 1 }); assert.deepEqual(d.j('importTaskClock(__x)'), { p: 0, t: 0, r: 0 });
});
test('チーム外タスクは負荷・問題一覧・集計に入らず、本人のホームには出る', () => {
  const d = solo(); add(d, { title: '兼務先', due: '2026-12-11', estimateMin: 600, outside: true }); d.run('commit()');
  const id = d.run(`tasks().find(t=>t.title==='兼務先').id`);
  d.run(`putRecord({taskId:'${id}',startedAt:${clock.t - 2 * 36e5},endedAt:${clock.t}}); commit()`);
  assert.equal(load(d).minWin, 0);
  assert.ok(!d.j(`teamAlerts().filter(a=>!a.outside).map(a=>a.title)`).includes('兼務先'));
  assert.ok(d.j(`myAlerts().map(a=>a.title)`).includes('兼務先'));
  assert.equal(d.run(`recordsInRange(0, now(), {team:true}).length`), 0);
  assert.equal(d.run(`recordsInRange(0, now()).length`), 1);
});
test('チームに関わる割合で、チームに使える時間が減る', () => {
  const d = solo(); d.run(`patchEnt('member','m',{teamPct:50}); commit()`);
  assert.equal(d.run(`memberCap(getMember('m'))`), 240);
  add(d, { title: 'a', due: '2026-12-18', estimateMin: 600 }); d.run('commit()');
  assert.equal(load(d).capWin, 240 * 5);
});
/* ---------- 繰り返しの曜日 ---------- */
test('繰り返しの曜日：曜日ごとの時刻・休日・今回だけの時刻', () => {
  const d = solo(), nx = t => d.run(`nextOccurrence(${JSON.stringify(t)})`), R = '1@09:00,2@09:00,3@10:00,4@09:00,5@09:00,skip'; // 12/14 は月曜
  assert.equal(nx({ due: '2026-12-15T09:00', repeat: 'weekly', repeatDays: R }), '2026-12-16T10:00');
  assert.equal(nx({ due: '2026-12-16T13:30', repeat: 'weekly', repeatDays: R }), '2026-12-17T09:00'); // 今回だけ違っても次回はいつもの時刻
  assert.equal(nx({ due: '2026-12-31T09:00', repeat: 'weekly', repeatDays: R }), '2027-01-04T09:00'); // 元日（金）は飛ばす
  assert.equal(nx({ due: '2026-12-31T09:00', repeat: 'weekly', repeatDays: '4@09:00,5@09:00' }), '2027-01-01T09:00');
  assert.equal(nx({ due: '2026-12-14', repeat: 'weekly', repeatDays: '1,6,skip' }), '2026-12-19'); // わざわざ選んだ土曜は飛ばさない
  assert.equal(nx({ due: '2026-12-14T09:00', repeat: 'weekly', repeatDays: '' }), '2026-12-21T09:00');
  assert.equal(nx({ due: '2026-12-14T11:00', repeat: 'weekday', usualTime: '09:00' }), '2026-12-15T09:00');
  assert.equal(d.run(`onceUsual({due:'2026-12-16T13:30',repeat:'weekly',repeatDays:'${R}'})`), '10:00');
  assert.equal(d.run(`repeatText({repeat:'weekly',repeatDays:'1,3,0'})`), '毎週 月・水・日');
});
test('今回だけ時刻を変えた予定：過ぎて送られても、完了しても、次回はいつもの時刻', () => {
  const d = solo(), base = { title: '朝会', state: 'calendar', repeat: 'weekday', usualTime: '09:00' };
  const a = add(d, { ...base, due: '2026-12-11T11:00' }), b = add(d, { ...base, title: '夕会', due: '2026-12-14T17:00' });
  d.run('rollRecurring()'); assert.deepEqual(d.j(`(t=>[t.due,t.usualTime])(getTask('${a}'))`), ['2026-12-14T09:00', '']);
  d.run(`updateTask('${b}',{doneAt:now()})`); assert.deepEqual(d.j(`openTasks().filter(t=>t.title==='夕会').map(t=>[t.due,t.usualTime])`), [['2026-12-15T09:00', '']]);
});
test('想定時間なし：予定・Later・チーム外・想定日数のあるものは数えず、件数と一覧が一致する', () => {
  const d = solo(); add(d, { title: 'a' }); add(d, { title: 'b', state: 'inbox' }); add(d, { title: 'c', estimateMin: 60 }); add(d, { title: 'd', estDays: 2 });
  add(d, { title: '定例', state: 'calendar', due: '2026-12-15T10:00' }); add(d, { title: 'e', state: 'later' }); add(d, { title: 'f', outside: true }); d.run('commit()');
  assert.deepEqual(d.j('noEstTasks().map(t=>t.title).sort()'), ['a', 'b']); assert.equal(d.run("memberLoad('m').noEst"), 2);
});
/* 計測を代わりに止める：ds[0]＝サブリーダー、ds[1]＝止め忘れた本人（t1 を計測中のまま休み） */
async function stuck() {
  const t = await withTask(3), [a, b] = t.ds; a.run(`patchEnt('member','m0',{role:'subleader'}); commit()`);
  tick(); b.run(`startTimer({taskId:'t1',note:'途中'}); commit()`); await t.all(); tick(26 * 60); return { ...t, s: b.run('store.timer.startedAt') };
}
const recsOf1 = d => d.j(`recsOfMember('m1').map(r=>[r.taskId,r.durationSec/60,r.proxyBy,r.note])`);
test('代わりに停止：本人のPCが閉じていても表示が止まって記録され、本人のPCは次の同期で二重に記録せず止まる', async () => {
  const { ds: [a, b, c], all, s } = await stuck();
  assert.equal(a.run(`runningLive('m1').timer.taskId`), 't1'); assert.ok(a.run(`teamAlerts().some(x=>x.label==='計測の止め忘れ？'&&x.running&&x.memberId==='m1')`));
  assert.equal(c.run(`stopFor(runningLive('m1'),${s + 36e5})`), null); // メンバーは止められない
  a.run(`stopFor(runningLive('m1'),${s + 36e5}); commit()`); await a.sync(); await c.sync();
  for (const d of [a, c]) { assert.equal(d.run(`runningLive('m1')`), null); assert.equal(d.run(`liveOf('m1').timer`), null); assert.deepEqual(recsOf1(d), [['t1', 60, 'm0', '']]); }
  assert.equal(b.run('store.timer.running'), true);
  await all(); assert.equal(b.run('store.timer.running'), false);
  for (const d of [a, b, c]) assert.deepEqual(recsOf1(d), [['t1', 60, 'm0', '途中']]);
  tick(); b.run(`startTimer({taskId:'t1'}); commit()`); await all(); assert.equal(b.run('store.timer.running'), true); assert.ok(a.run(`!!runningLive('m1')`)); // 次の計測には効かない
});
test('代わりに停止：届く前に本人も止めていたら、本人の記録だけが残る', async () => {
  const { ds: [a, b, c], all, s } = await stuck();
  a.run(`stopFor(runningLive('m1'),${s + 36e5}); commit()`); await a.sync();
  b.run(`stopTimer({endAt:${s + 72e5}}); commit()`); await all();
  for (const d of [a, b, c]) { assert.deepEqual(recsOf1(d), [['t1', 120, '', '途中']]); assert.equal(d.run(`runningLive('m1')`), null); }
});
test('代わりに停止：止めた後に記録を消しても、止まったまま', async () => {
  const { ds: [a, b], all, s } = await stuck();
  a.run(`deleteRecord(stopFor(runningLive('m1'),${s + 36e5}).id); commit()`); await all();
  assert.equal(b.run('store.timer.running'), false); assert.equal(a.run(`runningLive('m1')`), null); assert.deepEqual(recsOf1(b), []);
});
test('代わりに停止：チーム外は中身を出さず、時間は本人のPCが記録する', async () => {
  const { ds: [a, b], all } = await stuck();
  b.run(`stopTimer({discard:true}); createEnt('task',{title:'秘密',assigneeId:'m1',createdBy:'m1',outside:true},'o1'); commit()`); tick();
  b.run(`startTimer({taskId:'o1'}); commit()`); await all(); const s = b.run('store.timer.startedAt'); tick(300);
  a.run(`stopFor(runningLive('m1'),${s + 18e5}); commit()`); assert.deepEqual(recsOf1(a), []); await all();
  assert.equal(b.run('store.timer.running'), false); assert.deepEqual(recsOf1(b), [['o1', 30, '', '']]);
});
test('放置などの日数：初期値は暦日、勤務日にすると土日祝・登録した休日を数えない', () => {
  const t0 = clock.t, d = solo(), at = (day, h = 9) => { clock.t = new Date(2026, 11, day, h).getTime(); };
  const label = id => d.j(`taskAlerts(store.ents.task.get('${id}')).filter(a=>['グループ内で担当未割当','長期間動きなし','中断したまま','課題あり'].includes(a.label)).map(a=>[a.label,a.sev,a.detail])`);
  try {
    at(18, 17); // 金曜
    d.run(`createEnt('group',{name:'G'},'g'); createEnt('task',{title:'未割当',groupId:'g'},'w1'); createEnt('task',{title:'放置',assigneeId:'m',state:'next'},'w2'); createEnt('task',{title:'詰まり',assigneeId:'m',issue:{text:'x',at:${clock.t}}},'w3'); commit()`);
    at(20); assert.deepEqual(label('w1'), [['グループ内で担当未割当', 'warning', 'G 宛てのまま 2日']]); // 日曜
    d.run(`setCfg({ageMode:'work'}); commit()`); assert.deepEqual(label('w1'), []);
    at(21); assert.deepEqual(label('w1'), []); assert.equal(label('w3')[0][1], 'warning');
    at(22, 0); assert.deepEqual(label('w1'), [['グループ内で担当未割当', 'warning', 'G 宛てのまま 2勤務日']]); assert.equal(label('w3')[0][1], 'critical'); assert.match(label('w3')[0][2], /2勤務日経過/);
    d.run(`setCfg({holidays:[{date:'2026-12-22',name:'休業'}]}); commit()`); assert.deepEqual(label('w1'), []);
    at(23); assert.equal(label('w1').length, 1);
    at(25); assert.deepEqual(label('w2'), []); // 12/18 から4勤務日（22日が休み）
    at(28); assert.deepEqual(label('w2'), [['長期間動きなし', 'warning', '5勤務日 記録も更新もありません']]);
    d.run(`setCfg({ageMode:'calendar'}); commit()`); assert.match(label('w2')[0][2], /^10日 /);
  } finally { clock.t = t0; }
});
