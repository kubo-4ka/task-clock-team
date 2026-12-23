'use strict';
/* 起動・画面切替・イベント */

const VIEWS = ['home', 'tasks', 'team', 'projects', 'records', 'report', 'settings'];
function renderView() { ({ home: renderHome, tasks: renderTasks, team: renderTeam, projects: renderProjects, records: renderRecords, report: renderReport, settings: renderSettings })[ui.view](); }
function renderAll() {
  if (!hasMe()) return;
  renderTimerBar(); renderOptionLists();
  $('#tabCountTasks').textContent = allOpenTasks().filter(t => isMine(t) && t.state === 'inbox').length || '';
  const crit = within(viewSid(), visibleAlerts).filter(a => a.sev === 'critical').length, cf = allConflicts().filter(c => !store.settings.heldConflicts[c.key]).length;
  $('#tabCountTeam').textContent = crit || '';
  $('#conflictBadge').hidden = !cf; $('#conflictBadge').textContent = `🔀 競合 ${cf}`;
  renderSyncChip(); renderView(); updNavBack();
}
/* 今のタブ（シンプル表示ではホーム・タスク・設定だけ） */
const shownViews = () => $$('#tabs button[data-view]').filter(b => !(document.body.classList.contains('simple') && b.hasAttribute('data-full'))).map(b => b.dataset.view);
function setView(v) {
  ui.view = v;
  $$('dialog[open]:not(#busyDialog)').forEach(d => d.close());
  $$('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.view === v));
  $$('.view').forEach(s => s.classList.toggle('active', s.id === 'view-' + v));
  renderAll(); $('#main').scrollTo({ top: 0 }); pushNav();
}
/* 画面の移動をブラウザの履歴に残す：Alt+← ・マウスの戻るボタン・ヘッダーの ← で前の画面に戻れる */
const navKey = () => ui.view === 'team' ? `team/${ui.teamTab}` : ui.view === 'tasks' ? `tasks/${ui.taskState}` : ui.view;
let navRestoring = false;
function pushNav() {
  if (navRestoring || !hasMe()) return;
  const k = navKey(), cur = history.state; if (cur?.k === k) return;
  const st = { k, v: ui.view, team: ui.teamTab, ts: ui.taskState, cat: ui.issueCat, i: cur?.k ? (cur.i || 0) + 1 : 0 }, url = location.pathname + location.search + '#' + k;
  if (cur?.k) history.pushState(st, '', url); else history.replaceState(st, '', url);
  updNavBack();
}
function updNavBack() { $('#navBack').hidden = !history.state?.i || store.settings.showNavBack === false; }
window.addEventListener('popstate', e => {
  const s = e.state; if (!s?.v || !hasMe()) return;
  navRestoring = true; ui.teamTab = s.team || ui.teamTab; ui.taskState = s.ts || ui.taskState; ui.issueCat = s.cat ?? '';
  setView(shownViews().includes(s.v) ? s.v : 'home'); navRestoring = false; updNavBack();
});
function tickClock() {
  const el = $('#headerClock'), d = new Date();
  el.hidden = store.settings.clockEnabled === false;
  el.textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
async function endOfDay() {
  const ws = workSession(), gaps = sessionGaps(ws), un = ws.list.filter(r => !getTask(r.taskId) && r.id !== '__running').length;
  const lines = [`今日の実績: ${fmtDur(ws.list.reduce((a, r) => a + r.durationSec, 0))}`];
  if (store.timer.running) lines.push('⚠ まだ計測中です（停止してから終業します）');
  if (gaps.length) lines.push(`未記録のすき間: ${gaps.length}か所（${fmtDur(gaps.reduce((a, [s, e]) => a + (e - s) / 1000, 0))}）`);
  if (un) lines.push(`タスク未割当の記録: ${un}件`);
  lines.push('終業すると共有フォルダへ書き出し、今日はこれ以降「計測なし」の通知をしません（再び計測すると再開）。');
  const r = await promptDialog({ title: '作業終了', text: lines.join('\n'), ok: '終業する', alt: gaps.length || un ? '先に記録を整える' : '' });
  if (!r) return;
  if (r === 'alt') { setView(gaps.length ? 'home' : 'records'); return; }
  if (store.timer.running) { await doStop(); if (store.timer.running) await doStop(); if (store.timer.running) return; }
  store.settings.closedDay = todayKey(); saveSettings(); markLive();
  await withBusy('終業の処理をしています…', async () => { await Promise.all(activeSyncs().map(y => y.S.busy)); await syncAll({ request: true }); });
  const ss = activeSyncs().filter(y => meIn(y.sid)).map(y => y.S);
  toast(ss.every(S => S.status === 'ok') ? 'お疲れさまでした。同期も済みました' : ss.some(S => S.dir) ? 'お疲れさまでした。共有フォルダにつながらないため、次回の起動時に同期します' : 'お疲れさまでした');
  renderAll();
}
function bindEvents() {
  bindDialogs(); bindSettings(); bindCsv();
  $('#busyHide').onclick = () => $('#busyDialog').close(); $('#busyDialog').addEventListener('cancel', e => e.preventDefault());
  $('#tabs').addEventListener('click', e => { const b = e.target.closest('button[data-view]'); if (b) setView(b.dataset.view); });
  $('#quickStartBtn').onclick = quickStart; $('#interruptBtn').onclick = interrupt; $('#stopBtn').onclick = () => doStop(); $('#doneStopBtn').onclick = () => doStop({ complete: true });
  $('#timerMenuBtn').onclick = e => { e.stopPropagation(); $('#timerMenu').hidden = !$('#timerMenu').hidden; };
  $('#timerMenu').addEventListener('click', e => { const b = e.target.closest('[data-timer-act]'); if (b) timerMenuAct(b.dataset.timerAct); });
  document.addEventListener('click', e => { if (!e.target.closest('#timerMenu')) $('#timerMenu').hidden = true; });
  $('#endDayBtn').onclick = endOfDay; $('#syncChip').onclick = () => DEMO ? showDemoPicker(true) : ACTIONS['sync-now']();
  $('#conflictBadge').onclick = () => { const open = () => listConflicts().some(c => !store.settings.heldConflicts[c.key]); if (!within(viewSid(), open)) setViewTeam(myTeams().find(x => within(x.sid, open))?.sid ?? viewSid()); ui.teamTab = 'conflicts'; ui.conflictHeld = false; setView('team'); };
  $$('[data-capture]').forEach(form => form.addEventListener('submit', e => {
    e.preventDefault();
    const text = form.q.value.trim(); if (!text) return;
    const sid = isMulti() ? spFrom(form.elements.team.value) : mainSid();
    within(sid, () => {
    const { fields, today } = parseCapture(text);
    if (!fields.title) { toast('タスク名を入力してください'); return; }
    if (needsTriage(null, fields, false)) { // 割り当てると無理が出る → 調整してもらう
      openTriage({ sp: sid, taskId: null, fields, force: false, save: extra => { const t = addTask(fields); if (today) setToday(t.id, true); extra.forEach(fn => fn(t.id)); form.q.value = ''; commit(); toast(`追加: ${t.title}`); } });
      return;
    }
    const t = addTask(fields); if (today) setToday(t.id, true); commit(); form.q.value = '';
    toast(`${isMulti() ? teamName(sid) + ' の ' : ''}${isMine(t) ? STATE_LABELS[t.state] : assigneeLabel(t)} に追加: ${t.title}`, isMine(t) ? { label: '▶ すぐ計測', fn: () => startForTask(t.id) } : null);
    });
  }));
  document.addEventListener('click', e => { const el = e.target.closest('[data-act]'); if (el && !el.disabled) runAction(el); });
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('[role="button"][data-act]')) e.target.click(); });
  document.addEventListener('change', e => { const el = e.target.closest('[data-state-of]'); if (el && !canWriteTo(spOf(getTask(el.dataset.stateOf)))) { toast(RO_MSG); renderTasks(); } else if (el) { updateTask(el.dataset.stateOf, { state: el.value }); commit(); toast(`${STATE_LABELS[el.value]} へ移動しました`); } });
  $('#stateFilter').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { ui.taskState = b.dataset.state; renderTasks(); pushNav(); } });
  bindNoEst();
  $('#teamTabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { ui.teamTab = b.dataset.team; renderTeam(); pushNav(); } });
  $('#navBack').onclick = () => history.back();
  $('#brandHome').onclick = () => setView('home'); $('#brandHome').onkeydown = e => { if (e.key === 'Enter') setView('home'); };
  ['#taskKindFilter', '#taskProjectFilter', '#taskTeamFilter'].forEach(s => { $(s).onchange = renderTasks; }); $('#taskScope').onchange = () => { renderOptionLists(); renderTasks(); };
  $('#taskSearch').oninput = renderTasks; $('#showArchived').onchange = renderProjects;
  ['#recRange', '#recUnassigned', '#recWho'].forEach(s => { $(s).onchange = () => { ui.openGroups = null; renderRecords(); }; });
  $('#recSearch').oninput = renderRecords;
  $('#recordList').addEventListener('toggle', e => { const d = e.target.closest('details[data-group]'); if (!d || ui.openGroups.has(d.dataset.group) === d.open) return; if (d.open) ui.openGroups.add(d.dataset.group); else ui.openGroups.delete(d.dataset.group); renderRecords(); }, true);
  $('#rPeriod').onchange = () => { $('#customRange').hidden = $('#rPeriod').value !== 'custom'; if (!$('#rFrom').value) { $('#rFrom').value = dateKey(monthStart()); $('#rTo').value = todayKey(); } renderReport(); };
  ['#rFrom', '#rTo', '#rWho', '#rProject', '#rKind', '#rUnit', '#rAxis', '#pAxis'].forEach(s => { $(s).onchange = renderReport; });
  $('#rPName').onchange = () => { store.settings.reportProjName = $('#rPName').value; saveSettings(); renderReport(); };
  document.addEventListener('keydown', e => {
    if (!hasMe() || e.target.closest('input, textarea, select, dialog, button, [role="button"], .overlay') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^n$/i.test(e.key)) { if (!['home', 'tasks'].includes(ui.view)) setView('home'); e.preventDefault(); $(`#view-${ui.view} [data-capture] input`).focus(); }
    else if (e.key === ' ') { e.preventDefault(); const l = ui.lastStopped; if (store.timer.running) doStop(); else if (l) { if (getTask(l.taskId)) startForTask(l.taskId); else { startTimer({ levels: l.levels, tags: l.tags }); commit(); } } }
    else if (/^[1-7]$/.test(e.key)) { const v = shownViews()[+e.key - 1]; if (v) setView(v); }
  });
  new ResizeObserver(() => document.documentElement.style.setProperty('--nav-h', (document.body.classList.contains('nav-bottom') ? $('#tabs').offsetHeight : 0) + 'px')).observe($('#tabs'));
  matchMedia('(max-width: 760px)').addEventListener('change', applyNav);
  window.addEventListener('beforeunload', e => { if (!DEMO && syncUnsaved()) { syncAll(); e.preventDefault(); e.returnValue = ''; } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { renderAll(); checkNotifications(); syncAll(); } });
}
function setupPwa() {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('service-worker.js').catch(err => console.warn('SW登録失敗', err));
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); ui.installPrompt = e; $('#installBtn').hidden = false; });
  $('#installBtn').onclick = async () => { if (!ui.installPrompt) return; ui.installPrompt.prompt(); await ui.installPrompt.userChoice; ui.installPrompt = null; $('#installBtn').hidden = true; };
}
/* 同じPCで2つ開くとデータが食い違うため、動かすのは1つだけにする */
function singleTab() {
  if (!navigator.locks) return Promise.resolve();
  return new Promise(ready => {
    const hold = () => { ready(); return new Promise(() => {}); };
    const lost = () => { const o = $('#overlay'); o.hidden = false; o.innerHTML = '<div class="onboard panel"><h2>別の画面で開いています</h2><p class="muted">データの食い違いを防ぐため、1つの画面だけで動かします。</p><button class="btn primary" id="takeOver">この画面で使う</button></div>'; $('#takeOver').onclick = () => { sessionStorage.setItem(NS + '.take', '1'); location.reload(); }; };
    const steal = sessionStorage.getItem(NS + '.take'); sessionStorage.removeItem(NS + '.take');
    navigator.locks.request(NS, steal ? { steal: true } : { ifAvailable: true }, lock => lock ? hold() : lost()).catch(() => { store.frozen = true; lost(); });
  });
}

(async function init() {
  try {
    await singleTab();
    await withBusy('データを読み込んでいます…', loadStore, { delay: 400 });
    applyTheme();
    const picked = DEMO && !!sessionStorage.getItem(DEMO_PICKED); if (picked) sessionStorage.removeItem(DEMO_PICKED);
    if (DEMO) { if (!store.ents.member.has('h_hagu')) { await withBusy('お試しのデータを作っています…', async () => { if (store.ents.member.size) await dropTeamData(''); /* 1.2.0 までの1チームのデータは作り直す */ buildDemo(); }); commit({ local: false }); applyTheme(); } if (!meKnown()) Object.assign(store.settings, demoTeams(DEMO_VIEWS[0][0])); demoLive(); if (picked) demoMyTimer(); }
    $('#rUnit').value = store.settings.durUnit;
    store.listeners.push(renderAll);
    bindEvents(); setupPwa(); tickClock();
    ['#stateFilter', '#teamTabs'].forEach(s => setupHScroll($(s))); setupHScroll($('#timelineScroll'), { drag: true });
    if (rollRecurring()) commit({ local: false });
    if (meKnown()) renderAll();
    await setupSync();
    if (!meKnown()) { Object.assign(store.settings, { me: '', baseOff: false, teams: [] }); showOnboard(); } else renderAll();
    primeNotices();
    if (DEMO) { setView(store.settings.viewMode === 'full' ? 'team' : 'home'); if (!picked) showDemoPicker(); }
    setInterval(() => { if (store.frozen) return; tickClock(); updateElapsed(); }, 1000);
    let lastDay = todayKey();
    setInterval(() => {
      if (!hasMe() || store.frozen) return;
      if (todayKey() !== lastDay) { lastDay = todayKey(); if (rollRecurring()) commit(); else renderAll(); }
      else if (ui.view === 'home') renderHome(); else if (ui.view === 'team') renderTeam();
      renderTimerBar(); checkNotifications(); checkBackup();
    }, 20000);
  } catch (e) {
    console.error(e);
    const o = $('#overlay'); o.hidden = false; o.innerHTML = `<div class="onboard panel"><h2>起動できませんでした</h2><p>${esc(e.message || e)}</p><p class="muted small">ブラウザの保存領域が使えない設定（シークレットウインドウなど）の可能性があります。</p></div>`;
  }
})();
