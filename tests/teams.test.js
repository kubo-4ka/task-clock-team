// 複数のチーム（共有フォルダ）をつないだ時の確認。 node --test tests/teams.test.js
const { test } = require('node:test'), assert = require('node:assert/strict');
const vm = require('vm'), fs = require('fs'), path = require('path');
const { device, memDir, clock } = require('./harness.js');

const files = d => [...d.dirs.entries()].flatMap(([n, x]) => [...x.files.entries()].map(([f, v]) => [n + '/' + f, v.text]));
const textOf = d => files(d).map(x => x[1]).join('\n');
/* チームAとB。掛け持ちの人 dual（Aでは a1、Bでは b9）と、それぞれの1チームだけの人 */
async function setup({ view = false } = {}) {
  const A = memDir(), B = memDir(), one = (name, me, dir, extra) => {
    const d = device(name); d.run(`store.settings.me='${me}'`); d.run(`createEnt('member',{name:'${name}',no:1,role:'leader'},'${me}'); ${extra} commit()`); d.connect(dir); return d;
  };
  const a = one('devA', 'a0', A, `setCfg({name:'甲'}); createEnt('member',{name:'掛持',no:2},'a1'); createEnt('task',{title:'甲の作業',assigneeId:'a1',estimateMin:600,due:'2026-12-18',state:'next'},'ta'); createEnt('task',{title:'甲の他人',assigneeId:'a0'},'ta0');`);
  const b = one('devB', 'b0', B, `setCfg({name:'乙',baseMinutes:420,kinds:['開発']}); createEnt('member',{name:'掛持',no:5,teamPct:50},'b9'); createEnt('task',{title:'乙の作業',assigneeId:'b9',estimateMin:300,due:'2026-12-18',state:'next'},'tb');`);
  await a.sync(); await b.sync();
  const x = device('devX');
  x.run(`store.settings.me='a1'; store.settings.teams=[{sid:'s1',teamId:'TB',me:'${view ? '' : 'b9'}',alias:'',dirName:'b',since:0}];
    store.onLocalChange = sids => sids.forEach(s => { syncOf(s).S.dirty.state = true; }); store.onRecordChange = r => syncOf(spOf(r)).markRecord(r); store.onTimerChange = markLive;`);
  x.ctx.__a = A; x.ctx.__b = B; x.run(`syncOf('').S.dir=__a; syncOf('s1').S.dir=__b; activeSyncs().forEach(y=>y.markAll())`);
  const sync = async () => { await x.run('syncAll()'); for (const s of ['', 's1']) assert.equal(x.run(`syncOf('${s}').S.error`), ''); };
  await sync();
  return { A, B, a, b, x, sync };
}
const at0 = clock.t - 36e5;

test('1つの画面に両方の自分の分が出て、チームの画面は選んだ方だけになる', async () => {
  const { x } = await setup();
  assert.deepEqual(x.j(`allOpenTasks().filter(isMine).map(t=>t.title)`), ['甲の作業', '乙の作業']);
  assert.deepEqual(x.j(`tasks().map(t=>t.title)`), ['甲の作業', '甲の他人']); assert.equal(x.run('cfg().name+cfg().baseMinutes+me()'), '甲480a1');
  x.run(`store.settings.curSid='s1'`);
  assert.deepEqual(x.j(`tasks().map(t=>t.title)`), ['乙の作業']); assert.equal(x.run('cfg().name+cfg().baseMinutes+me()'), '乙420b9');
  assert.equal(x.run(`members().length`), 2); assert.equal(x.run(`teamName('')+teamName('s1')`), '甲乙');
});
test('実績・変更は、そのタスクのあるチームのフォルダだけに書く（二重に数えない・ほかのチームに漏れない）', async () => {
  const { A, B, a, b, x, sync } = await setup();
  x.run(`putRecord({taskId:'tb',startedAt:${at0},endedAt:${clock.t},note:'乙の秘密'}); putRecord({taskId:'ta',startedAt:${at0 - 36e5},endedAt:${at0},note:'甲のメモ'}); putRecord({startedAt:${at0 - 72e5},endedAt:${at0 - 36e5},note:'未定の作業'}); updateTask('tb',{note:'乙だけの話'}); commit()`);
  await sync(); await a.sync(); await b.sync();
  const ta = textOf(A), tb = textOf(B);
  assert.ok(tb.includes('乙の秘密') && tb.includes('乙だけの話') && !tb.includes('甲のメモ') && !tb.includes('甲の作業') && !tb.includes('未定の作業'));
  assert.ok(ta.includes('甲のメモ') && ta.includes('未定の作業') && !ta.includes('乙')); // 未定の作業はメインのチーム
  assert.deepEqual(a.j(`[...store.recs.values()].map(r=>r.memberId)`), ['a1', 'a1']); assert.deepEqual(b.j(`[...store.recs.values()].map(r=>r.memberId)`), ['b9']);
  assert.equal(x.run(`recordsInRange(0,now(),{member:'*'}).length`), 3); assert.equal(x.run(`recordsInRange(0,now()).length`), 2); assert.equal(x.run(`within('s1',()=>recordsInRange(0,now()).length)`), 1);
  assert.ok(!ta.includes('"sp"') && !tb.includes('"sp"')); // 端末の中だけの印を書き出さない
});
test('新しいタスクはメインのチームへ。記録をほかのチームのタスクへ付け替えると、元の分は消えて移る', async () => {
  const { a, b, x, sync } = await setup();
  x.run(`store.settings.mainSid='s1'`);
  assert.equal(x.run(`within(mainSid(),()=>addTask({title:'新規',assigneeId:me()})).sp`), 's1');
  x.run(`putRecord({id:'r1',taskId:'ta',startedAt:${at0},endedAt:${clock.t}}); commit()`); await sync(); await a.sync();
  assert.equal(a.run(`taskActualSec('ta')`), 3600);
  clock.t += 1000; x.run(`updateRecord('r1',{taskId:'tb'}); commit()`); await sync(); await a.sync(); await b.sync();
  assert.equal(a.run(`taskActualSec('ta')`), 0); assert.equal(b.run(`taskActualSec('tb')`), 3600); assert.equal(x.run(`recordsInRange(0,now(),{member:'*'}).length`), 1);
  assert.equal(b.run(`tasks().some(t=>t.title==='新規'&&t.assigneeId==='b9')`), true);
});
test('計測中の作業は、ほかのチームのフォルダには出さない', async () => {
  const { a, b, x, sync } = await setup();
  x.run(`startTimer({taskId:'tb'}); store.timer.note='x'; markLive()`); await sync(); await a.sync(); await b.sync();
  assert.equal(b.run(`[...store.live.values()].find(l=>l.memberId==='b9').timer.taskId`), 'tb'); assert.equal(a.run(`[...store.live.values()].find(l=>l.memberId==='a1').timer`), null);
  assert.equal(x.run(`recordsInRange(0,now()+9e5,{member:'a1'}).length`), 0);
});
test('見るだけのチームには、何も書かない', async () => {
  const { B, x, sync } = await setup({ view: true });
  assert.ok(x.run(`within('s1',()=>tasks().length)`) === 1); assert.ok(!files(B).some(([n]) => n.includes('devX')));
  x.run(`updateTask('tb',{title:'書き換え'}); within('s1',()=>{ createEnt('task',{title:'勝手に追加'},'zz'); setCfg({name:'改名'}); addTask({title:'追加2'}); }); putRecord({taskId:'tb',startedAt:${at0},endedAt:${clock.t}}); commit()`);
  await sync();
  assert.equal(x.run(`getTask('tb').title+within('s1',()=>tasks().length+cfg().name)`), '乙の作業1乙'); assert.equal(x.run('store.recs.size'), 0);
  assert.ok(!files(B).some(([n]) => n.includes('devX'))); assert.ok(x.run(`allOpenTasks().every(t=>!t.sp)`));
});
test('別のチームのフォルダには、つなぎ替えない。同じフォルダを2回つながない', async () => {
  const { A, B, x } = await setup();
  for (const [d, id] of [[A, 'TA'], [B, 'TB']]) d.files.set('team-clock.json', { text: JSON.stringify({ app: 'TaskClockTeam', teamId: id }), v: 1 });
  x.run(`store.settings.teamId='TA'`); const n = x.run('store.ents.task.size');
  await assert.rejects(x.run(`syncOf('').connect(__b)`), e => e.code === 'used');
  x.run(`store.settings.teams=[]`);
  await assert.rejects(x.run(`syncOf('').connect(__b)`), e => e.code === 'other' && e.dir === B);
  assert.equal(x.run(`syncOf('').S.dir===__a`), true); assert.equal(x.run('store.ents.task.size'), n); assert.equal(x.run('store.settings.teamId'), 'TA');
  assert.equal(await x.run(`syncOf('').connect(__a)`), true); // 同じチームなら選び直せる
});
test('チームを足す → 見るだけで始まる。やめると、そのチームのデータだけが端末から消える', async () => {
  const { A, B, x } = await setup();
  x.run(`store.settings.teams=[]`); await x.run(`dropTeamData('s1')`);
  assert.equal(x.run(`store.ents.member.has('b0')`), false);
  B.files.set('team-clock.json', { text: JSON.stringify({ app: 'TaskClockTeam', teamId: 'TB' }), v: 1 });
  const before = files(B).length, sid = await x.run(`addTeamDir(__b)`);
  assert.ok(sid); assert.equal(x.run(`meIn('${sid}')`), ''); assert.equal(x.run(`within('${sid}',()=>members().length)`), 2); assert.equal(files(B).length, before);
  await assert.rejects(x.run('addTeamDir(__b)'), /すでに/); assert.equal(x.run('store.settings.teams.length'), 1);
  await x.run(`removeTeam('${sid}')`);
  assert.equal(x.run('teamList().length'), 1); assert.equal(x.run(`store.ents.member.has('b0')`), false); assert.equal(x.run(`tasks().length`), 2); assert.equal(files(B).length, before); assert.ok(A);
});
test('2つのフォルダに同じIDのデータがあっても、混ぜない', async () => {
  const { B, b, x, sync } = await setup();
  b.run(`createEnt('task',{title:'混ざった控え'},'ta'); commit()`); await b.sync(); await sync();
  assert.equal(x.run(`getTask('ta').title`), '甲の作業'); assert.equal(x.run(`clashes.get('s1').size`), 1); assert.ok(B);
});
test('負荷は、チームごとの割合と設定で計算する', async () => {
  const { x } = await setup();
  assert.equal(x.run(`memberLoad('a1').capWin`), 480 * 5); assert.equal(x.run(`memberLoad('b9').capWin`), 210 * 5);
  x.run(`store.settings.curSid='s1'; _memo.clear()`); assert.equal(x.run(`memberLoad('a1').capWin`), 480 * 5);
  assert.deepEqual(x.j(`[...new Set(myAlerts().map(a=>a.sp))].sort()`).filter(s => !['', 's1'].includes(s)), []);
});

/* ---------- お試しデータ ---------- */
let demo = null;
function demoDev() {
  if (demo) return demo;
  const d = device('dDemo');
  for (const f of ['demo-teams', 'demo']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8'), d.ctx, { filename: f });
  d.run('buildDemo(); commit()'); return demo = d;
}
const as = (d, id) => d.run(`Object.assign(store.settings, demoTeams('${id}')); _memo.clear()`);
test('お試し：3チームに約1年分の記録があり、チームをまたいでも同じ人の時間が重ならない', () => {
  const d = demoDev();
  const n = d.j(`['','dhyu','dyam'].map(s=>{const l=[...store.recs.values()].filter(r=>(r.sp||'')===s), m=[...store.ents.member.values()].filter(x=>(x.sp||'')===s); return [m.length,l.length,(Math.max(...l.map(r=>r.endedAt))-Math.min(...l.map(r=>r.startedAt)))/DAY_MS];})`);
  for (const [m, r, span] of n) { assert.ok(m >= 7 && r > 2000 && span > 340, JSON.stringify(n)); }
  const bad = d.j(`(()=>{const by={},bad=[]; for(const r of store.recs.values()){const k=getMember(r.memberId).name;(by[k]||=[]).push(r);} for(const k in by){by[k].sort((a,b)=>a.startedAt-b.startedAt); for(let i=1;i<by[k].length;i++) if(by[k][i].startedAt<by[k][i-1].endedAt-1000) bad.push([k,new Date(by[k][i].startedAt).toString()]);} return bad;})()`);
  assert.deepEqual(bad, []);
  assert.deepEqual(d.j(`[...store.recs.values()].filter(r=>r.taskId&&(getTask(r.taskId)?.sp||'')!==(r.sp||'')||(getMember(r.memberId).sp||'')!==(r.sp||'')).length`), 0);
  assert.equal(d.run(`[...store.recs.values()].some(r=>r.endedAt>now())`), false);
});
test('お試し：兼務の人の割合が、1年の記録とだいたい合う', () => {
  const d = demoDev();
  const share = ids => { const h = ids.map(id => d.run(`recordsInRange(0,now(),{member:'${id}'}).filter(r=>!getTask(r.taskId)?.outside).reduce((a,r)=>a+r.durationSec,0)/3600`)), s = h.reduce((a, b) => a + b, 0); return h.map(x => Math.round(x / s * 100)); };
  const near = (a, b) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) <= 10, `${a} / ${b}`));
  near(share(['m_furu', 'h_furu', 'y_furu']), [40, 30, 30]); near(share(['h_hiei', 'y_hiei']), [50, 50]); near(share(['m_taka', 'h_taka', 'y_taka']), [70, 15, 15]); near(share(['m_maya', 'h_maya']), [50, 50]);
});
test('お試し：視点ごとのつなぎ方（1・2・3チーム、見るだけ、どこから見てもチーム外）', () => {
  const d = demoDev();
  as(d, 'm_chok'); assert.equal(d.run('isMulti()'), false);
  as(d, 'h_hagu'); assert.deepEqual(d.j('[isMulti(),me(),cfg().name]'), [false, 'h_hagu', '日向チーム']);
  as(d, 'm_furu'); assert.deepEqual(d.j('myTeams().map(t=>t.me)'), ['m_furu', 'h_furu', 'y_furu']); assert.ok(d.run(`eachMine(()=>openTasks().filter(isMine).length).every(n=>n>0)`));
  as(d, 'm_atag'); assert.deepEqual(d.j('[isMulti(),myTeams().length]'), [true, 1]);
  as(d, 'h_hiei'); const id = d.run(`allTasks().find(t=>t.outside&&t.assigneeId==='h_hiei').id`); assert.equal(d.run(`outsideHidden(getTask('${id}'))`), false);
  for (const v of ['h_hagu', 'm_taka', 'm_furu']) { as(d, v); assert.equal(d.run(`outsideHidden(getTask('${id}'))`), true); }
  as(d, 'm_taka'); assert.deepEqual(d.j(`teamList().map(t=>within(t.sid,()=>listConflicts().length>0))`), [true, true, false]);
  const loads = d.j(`teamList().flatMap(t=>within(t.sid,()=>members().filter(m=>m.to>todayKey()).map(m=>[m.name,memberLoad(m.id).pct])))`); console.log(loads.map(x => x.join(' ')).join(' / '));
  assert.ok(loads.every(([, p]) => p < 400));
});
