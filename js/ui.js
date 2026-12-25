'use strict';
/* 画面：共通部品・計測バー・ホーム・タスク・案件・記録 */

const ui = { view: 'home', taskState: 'today', lastStopped: null, installPrompt: null, openGroups: null, teamTab: 'overview', issueCat: '', conflictHeld: false, own: true };
const ACTIONS = {}; // data-act="名前" を押した時の処理

const STATE_HELP = {
  today: '今日やると決めたもの。☆ を付けた印はこの端末だけのものです。', inbox: 'まず捕まえた依頼・思いつき。1日1回、Next などへ振り分けます。', next: '次に実行できる具体的な行動。▶ で計測を始められます。',
  waiting: '他の人の回答待ち。確認日を入れると当日に知らせます。', calendar: '日時が決まっている予定。', later: '今は着手しない候補・中断中のもの。負荷の計算には入りません。', all: '未完了のタスクすべて。', done: '完了したタスク（新しい順）。'
};

/* ================= 共通 ================= */
let toastTimer = null;
function toast(msg, action = null, ms = 4000) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(msg)}</span>${action ? `<button class="toast-act">${esc(action.label)}</button>` : ''}<button class="toast-x" aria-label="閉じる">×</button>`;
  // 開いているダイアログの裏に隠れないよう、一番手前のダイアログの中へ移す
  ([...$$('dialog[open]:not(#busyDialog)')].pop() || document.body).appendChild(el);
  el.hidden = false;
  if (action) el.querySelector('.toast-act').onclick = () => { el.hidden = true; action.fn(); };
  el.querySelector('.toast-x').onclick = () => { el.hidden = true; };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, action ? Math.max(ms, 7000) : ms);
}
const projColor = id => { const p = getProject(id); return p ? `var(--p${p.color})` : 'var(--line)'; };
function applyTheme() {
  const s = store.settings, th = ['light', 'middle', 'dark'].includes(s.theme) ? s.theme : 'middle';
  document.documentElement.dataset.theme = th;
  $('meta[name="theme-color"]').content = { light: '#e9f0f6', middle: '#1f252d', dark: '#111418' }[th];
  document.body.classList.toggle('compact', s.density === 'compact');
  document.body.classList.toggle('simple', s.viewMode !== 'full');
  applyNav();
}
function applyNav() {
  const pos = store.settings.navPosition;
  document.body.classList.toggle('nav-bottom', pos === 'bottom' || (pos !== 'top' && matchMedia('(max-width: 760px)').matches));
  document.documentElement.style.setProperty('--nav-h', (document.body.classList.contains('nav-bottom') ? $('#tabs').offsetHeight : 0) + 'px');
}
/* ---------- 処理中の表示 ----------
 * 押した後に待ち時間が出る処理を包む。終わるまで画面を覆い、二重に押せないようにする。
 * delay を渡すと、それより長くかかった時だけ出す。長引いた時は、閉じて裏で続けることもできる */
const busyUi = { n: 0, at: 0, timer: null };
async function withBusy(text, fn, { delay = 0 } = {}) {
  const d = $('#busyDialog'), wait = ms => new Promise(r => setTimeout(r, ms)), prev = $('#busyText').textContent;
  const tick = () => {
    const sec = Math.floor((Date.now() - busyUi.at) / 1000);
    $('#busySub').textContent = [syncStep(), sec >= 3 ? `${sec}秒` : ''].filter(Boolean).join('　');
    $('#busyLong').hidden = sec < 10;
  };
  const show = () => { if (d.open) return; busyUi.at = Date.now(); tick(); clearInterval(busyUi.timer); busyUi.timer = setInterval(tick, 250); d.showModal(); };
  busyUi.n++; $('#busyText').textContent = text;
  const later = delay ? setTimeout(show, delay) : show();
  try { await wait(30); return await fn(); } // 先に画面へ出してから始める
  finally {
    clearTimeout(later);
    const rest = 500 - (Date.now() - busyUi.at); if (d.open && busyUi.n === 1 && rest > 0) await wait(rest); // 一瞬だけ光って消えないように
    if (--busyUi.n) $('#busyText').textContent = prev; else { clearInterval(busyUi.timer); if (d.open) d.close(); }
  }
}
whileBusy = withBusy;
function openDlg(id) { const d = $('#' + id); if (!d.open) d.showModal(); }
function closeDlg(id) { const d = $('#' + id); if (d.open) d.close(); }
function stat(label, value, sub = '', cls = '', act = '') {
  return `<${act ? 'button' : 'div'} class="stat ${cls} ${act ? 'clickable' : ''}" ${act}><span class="label">${esc(label)}</span><span class="value">${esc(value)}</span><span class="sub">${esc(sub)}</span></${act ? 'button' : 'div'}>`;
}
const options = (list, cur) => list.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(cur) ? 'selected' : ''}>${esc(l)}</option>`).join('');
/* 中身が変わっていない時は触らない（選択中の値やスクロール位置を守る） */
function setHtml(el, html) { if (el._html !== html) { el._html = html; el.innerHTML = html; } }
function setOptions(sel, html) { const el = $(sel), cur = el.value; if (el._html === html) return; setHtml(el, html); el.value = cur; if (el.selectedIndex < 0) el.selectedIndex = 0; }

/* ================= 入力の解釈 ================= */
const REPEAT_WORDS = { daily: 'daily', 毎日: 'daily', weekday: 'weekday', 平日: 'weekday', 勤務日: 'weekday', weekly: 'weekly', 毎週: 'weekly', monthly: 'monthly', 毎月: 'monthly' };
function parseDue(s) {
  if (/^(today|今日)$/i.test(s)) return todayKey();
  if (/^(tomorrow|明日)$/i.test(s)) return addDaysKey(todayKey(), 1);
  let m;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  if ((m = /^(\d{1,2})\/(\d{1,2})$/.exec(s))) {
    const y = new Date().getFullYear(); let d = `${y}-${pad(m[1])}-${pad(m[2])}`;
    if (parseDateKey(d) < dayStart() - 60 * DAY_MS) d = `${y + 1}-${pad(m[1])}-${pad(m[2])}`;
    return d;
  }
  return '';
}
/* 「外部設計 @A案件 #資料 ~3h ^12/18 %案件 >佐藤 =50ページ !next」→ タスクの項目 */
function parseCapture(text) {
  const out = { title: '', tags: [], state: 'inbox', assigneeId: me() }; let today = false, rw, first = '';
  const words = [];
  for (const w of nfkc(text).split(/\s+/)) {
    const v = w.slice(1); let m;
    if (!w) continue;
    if (w[0] === '@' && v) out.projectId = findOrCreateProject(v);
    else if (w[0] === '#' && v) out.tags.push(v);
    else if (w[0] === '~' && parseEstimate(v)) out.estimateMin = parseEstimate(v);
    else if (w[0] === '^' && parseDue(v)) out.due = parseDue(v);
    else if (w[0] === '*' && REPEAT_WORDS[v.toLowerCase()]) out.repeat = REPEAT_WORDS[v.toLowerCase()];
    else if (w[0] === '*' && (rw = repeatFromWord(v))) { out.repeat = rw.repeat; out.repeatDays = rw.repeatDays; first = rw.first; }
    else if (w[0] === '%' && cfg().kinds.find(k => cmpKey(k) === cmpKey(v))) out.kind = cfg().kinds.find(k => cmpKey(k) === cmpKey(v));
    else if (w[0] === '=' && (m = /^(\d+(?:\.\d+)?)(\D+)$/.exec(v))) out.quants = [{ id: uid('q'), unit: m[2], plan: +m[1], done: 0 }];
    else if (w[0] === '>' && v) {
      const g = groups().find(x => cmpKey(x.name).startsWith(cmpKey(v))), mm = members().find(x => cmpKey(x.name).startsWith(cmpKey(v)));
      if (mm && canAssignTo(mm.id)) out.assigneeId = mm.id;
      else if (mm || g) { out.assigneeId = ''; out.groupId = mm ? bpGroupsOf(mm.id)[0] : g.id; }
      else words.push(w);
    } else if (/^!(today|今日)$/i.test(w)) today = true;
    else if (/^!(outside|チーム外)$/i.test(w)) out.outside = true;
    else if ((m = /^!(next|wait|waiting|later|cal|calendar)$/i.exec(w))) out.state = { next: 'next', wait: 'waiting', waiting: 'waiting', later: 'later', cal: 'calendar', calendar: 'calendar' }[m[1].toLowerCase()];
    else words.push(w);
  }
  out.title = words.join(' ');
  if (out.repeat && !out.due) out.due = out.repeatDays && first || todayKey();
  if (!out.kind && !out.projectId) out.kind = out.state === 'calendar' && cfg().kinds.includes('打ち合わせ') ? '打ち合わせ' : cfg().kinds.includes('その他') ? 'その他' : cfg().kinds[0];
  out.tags = uniqTags(out.tags);
  return { fields: out, today };
}

/* ================= タイマー ================= */
function startForTask(id) {
  if (store.timer.running && store.timer.taskId === id) { doStop(); return; }
  if (store.timer.running) stopTimer();
  const t = getTask(id); if (t && !canWriteTo(spOf(t))) return;
  startTimer({ taskId: id });
  // 着手したら Inbox・中断から Next へ。グループ宛てなら自分の担当にする
  if (t && isMyGroupTask(t) && !t.outside && !t.groupOk) updateTask(id, { assigneeId: meIn(spOf(t)) }); // グループ共有のチーム外タスクは担当を決めない
  if (t && isMine(t) && ['inbox', 'later'].includes(t.state)) updateTask(id, { state: 'next' });
  reopenDay(); commit();
  toast(`計測開始: ${t ? t.title : ''}`);
}
function quickStart() {
  if (store.timer.running) stopTimer();
  startTimer({}); reopenDay(); commit();
  toast('分類なしで計測を開始しました。あとでタスクを割り当てできます', { label: '今すぐ割当', fn: () => timerMenuAct('assign') });
}
function reopenDay() { if (store.settings.closedDay === todayKey()) { store.settings.closedDay = ''; saveSettings(); } }
function interrupt() {
  const tm = store.timer;
  const resume = tm.running ? { taskId: tm.taskId, levels: tm.levels, tags: tm.tags.filter(t => t !== INTERRUPT_TAG) } : null;
  if (tm.running) stopTimer();
  startTimer({ levels: [INTERRUPT_TAG, '割り込み対応'], tags: [INTERRUPT_TAG], resume }); commit();
  toast('割り込みを計測中。「終了して戻る」で元の作業を再開します', { label: '内容を割当', fn: () => timerMenuAct('assign') });
}
async function doStop({ complete = false, at = 0 } = {}) {
  if (!store.timer.running) return;
  const tm = { ...store.timer };
  let endAt = now();
  if (timerElapsedSec() > num(store.settings.longTimerHours, 4) * 3600) {
    const r = await promptDialog({ title: '終了時刻の確認', text: `${fmtDur(timerElapsedSec())} 計測しています。止め忘れていた場合は実際の終了時刻に直してください。`, fields: [{ name: 'date', type: 'date', value: dateKey(endAt) }, { name: 'time', type: 'time', value: toTimeInput(endAt) }], ok: 'この時刻で記録' });
    if (!r) return;
    const e = new Date(`${r.date}T${r.time}`).getTime();
    if (Number.isFinite(e) && e > tm.startedAt) endAt = Math.min(e, now());
  }
  const res = stopTimer({ endAt });
  commit();
  if (complete && tm.taskId) await completeTask(tm.taskId, { quiet: true, at });
  ui.lastStopped = { taskId: tm.taskId, levels: tm.levels, tags: tm.tags };
  if (res?.resume) {
    startTimer(res.resume); commit();
    toast('割り込みを記録し、元の作業の計測を再開しました', res.rec && !res.rec.taskId ? { label: '割り込みに割当', fn: () => assignRecord(res.rec.id) } : null);
  } else if (res?.rec && !res.rec.taskId) toast(`${fmtDur(res.rec.durationSec)} を記録（未割当）`, { label: 'タスクを割当', fn: () => assignRecord(res.rec.id) });
  else if (res?.rec) { toast(`${fmtDur(res.rec.durationSec)} を記録しました${complete && getTask(tm.taskId)?.doneAt ? '・タスク完了' : ''}`); if (!complete) await askRecordQty(res.rec); }
  else if (res?.tooShort) toast(`${fmtSec(res.minSec)}未満のため記録しませんでした（設定で変更可）`);
}
/* 完了。数量があれば実績の数を聞く（生産性の集計に必要） */
async function completeTask(id, { quiet = false, at = 0 } = {}) {
  const t = getTask(id); if (!t) return;
  const f = { doneAt: at || now() };
  const ask = t.quants.filter(q => q.unit);
  if (ask.length) {
    const r = await promptDialog({ title: '完了した数量', text: `「${t.title}」の最終的な実績の数です。記録ごとに入れた数の累計を入れてあります。違っていれば直してください（生産性の集計に使います）。`, fields: ask.map((q, i) => ({ name: 'q' + i, label: `${q.unit}（予定 ${fmtQty(num(q.plan))}${qtyCum(t, q) ? `・記録の累計 ${fmtQty(qtyCum(t, q))}` : ''}）`, type: 'number', value: num(q.done) || qtyCum(t, q) || q.plan || '' })), ok: '完了にする', alt: '数量なしで完了' });
    if (!r) return;
    if (r !== 'alt') f.quants = t.quants.map(q => { const i = ask.indexOf(q); return i >= 0 ? { ...q, done: num(r['q' + i]) } : q; });
  }
  const before = { quants: t.quants, issue: t.issue, progress: t.progress };
  const { spawnedId } = updateTask(id, f); commit();
  if (!quiet) toast(`完了: ${t.title}${spawnedId ? `（次回 ${fmtDue(getTask(spawnedId)?.due)} を作成）` : ''}`, { label: '元に戻す', fn: () => { updateTask(id, { doneAt: 0, ...before }); if (spawnedId) removeEnt('task', spawnedId); commit(); } });
}
function toggleDone(id) {
  const t = getTask(id); if (!t) return;
  if (t.doneAt) { updateTask(id, { doneAt: 0 }); commit(); return; }
  finishTask(id);
}
/* 完了にする。計測中のタスクなら、計測を止めて記録してから。at を渡すとその日時を完了日にする */
const finishTask = (id, at = 0) => store.timer.running && store.timer.taskId === id ? doStop({ complete: true, at }) : completeTask(id, { at });
async function reportIssue(id) {
  const t = getTask(id); if (!t) return;
  if (t.issue) { updateTask(id, { issue: null }); commit(); toast('詰まりを解消しました'); return; }
  const r = await promptDialog({ title: '⛔ 詰まっていることを知らせる', text: `「${t.title}」— チームの俯瞰画面にすぐ出ます。`, fields: [{ name: 'kind', label: '種類', options: ISSUE_KINDS }, { name: 'text', label: '内容', placeholder: '誰の何を待っているか・困っていること' }], ok: '知らせる' });
  if (r) { updateTask(id, { issue: { kind: r.kind, text: r.text, at: now(), by: meIn(spOf(t)) } }); commit(); toast('チームに共有しました'); }
}
async function timerMenuAct(act) {
  $('#timerMenu').hidden = true;
  if (!store.timer.running) return;
  if (act === 'issue') { if (store.timer.taskId) reportIssue(store.timer.taskId); else toast('先にタスクを割り当ててください'); }
  else if (act === 'assign') pickTask({
    title: '計測中の作業にタスクを割り当て', sub: '選んだタスクの案件・工程・タグが記録に入ります',
    onPick: id => { const t = getTask(id); store.timer.taskId = id; store.timer.levels = levelsForTask(t); store.timer.tags = uniqTags([...tagsForTask(t), ...store.timer.tags.filter(x => x === INTERRUPT_TAG)]); saveTimer(); store.onTimerChange?.(); commit(); }
  });
  else if (act === 'note') { const r = await promptDialog({ title: 'メモ', fields: [{ name: 'note', value: store.timer.note, placeholder: '例: 〇〇さんから電話' }] }); if (r) { store.timer.note = r.note; saveTimer(); renderTimerBar(); } }
  else if (act === 'adjust') {
    const r = await promptDialog({ title: '開始時刻を修正', text: 'ボタンを押し忘れた場合に、実際の開始時刻へ戻せます。', fields: [{ name: 'date', type: 'date', value: dateKey(store.timer.startedAt) }, { name: 'time', type: 'time', value: toTimeInput(store.timer.startedAt) }] });
    let s = r && new Date(`${r.date}T${r.time}`).getTime();
    if (s && s < now()) {
      while (store.recs.has(stopId(store.dev, s))) s++; // 前に代わりに止められた計測と、同じ開始時刻にしない
      store.timer.startedAt = s; saveTimer(); store.onTimerChange?.(); commit(); }
  } else if (act === 'cancel' && confirm('この計測を記録せずに破棄しますか？')) { stopTimer({ discard: true }); commit(); toast('計測を取り消しました'); }
}
/* 同じ人の別のPC（自席と自宅など）で計測中のもの。閉じたPCで止め忘れた計測も、開いた時に記録されるので知らせる */
const otherPcTimer = () => [...store.live.values()].find(l => l.dev !== store.dev && isMe(l.memberId) && l.timer && !isStopped(l) && now() - l.timer.startedAt < DAY_MS);
function renderTimerBar() {
  const tm = store.timer, bar = $('#timerBar'), running = tm.running;
  const isInt = running && (tm.resume || (tm.tags.includes(INTERRUPT_TAG) && !tm.taskId));
  bar.classList.toggle('idle', !running); bar.classList.toggle('running', running && !isInt); bar.classList.toggle('interrupt', !!isInt);
  $('#quickStartBtn').hidden = running; $('#interruptBtn').hidden = !running || !!tm.resume; $('#stopBtn').hidden = !running;
  $('#stopLbl').textContent = tm.resume ? ' 終了して戻る' : ' 停止';
  $('#doneStopBtn').hidden = !running || !tm.taskId; $('#timerMenuBtn').hidden = !running;
  if (!running) {
    $('#timerPath').textContent = '計測していません';
    const op = otherPcTimer();
    $('#timerSub').textContent = op ? `⚠ 別のPCで「${op.timer.label || '作業'}」を ${fmtTime(op.timer.startedAt)} から計測中です（そのPCで止めてください）` : ui.lastStopped ? 'Space で直前の作業を再開 / タスクの ▶ で計測開始' : 'タスクの ▶ で計測開始。分類は自動で入ります';
    $('#timerElapsed').textContent = ''; document.title = 'Task Clock Team'; return;
  }
  const t = getTask(tm.taskId), lv = t ? levelsForTask(t) : tm.levels;
  $('#timerPath').textContent = timerName();
  const sub = [t ? [isMulti() && teamName(spOf(t)), ...lv.slice(0, 2)].filter(Boolean).join(' › ') : '未割当 — 「…」から後でタスクを割り当てできます', `${fmtTime(tm.startedAt)}～`];
  const op = otherPcTimer(); if (op) sub.unshift(`⚠ 別のPCでも「${op.timer.label || '作業'}」を計測中（時間が二重に記録されます）`);
  if (t && estMinOf(t)) sub.push(`想定 ${fmtMin(estMinOf(t))} / 累計 ${fmtDur(taskActualSec(t.id))}`);
  if (tm.note) sub.push('📝 ' + tm.note);
  if (tm.resume) sub.push('割り込み中');
  $('#timerSub').textContent = sub.join('　');
  updateElapsed();
}
function updateElapsed() {
  if (!store.timer.running) return;
  const s = fmtClock(timerElapsedSec());
  $('#timerElapsed').innerHTML = clockHtml(s); document.title = `${s} ${$('#timerPath').textContent} - Task Clock Team`;
}

/* ================= タスクカード ================= */
function estBar(t) {
  const act = taskActualSec(t.id), est = estMinOf(t) * 60;
  if (!est) return act > 0 ? `<span class="est-bar">⏱ ${fmtDur(act)}</span>` : '';
  return `<span class="est-bar ${act > est ? 'over' : ''}" title="実績 / 想定"><i><b style="width:${Math.min(100, pct(act, est))}%"></b></i>${fmtDur(act)}/${fmtDur(est)}</span>`;
}
function taskCard(t, { stateSelect = false, showWho = false } = {}) {
  if (outsideHidden(t)) return `<article class="task outside-hidden ${t.doneAt ? 'done' : ''}"><span class="task-check" aria-hidden="true">${t.doneAt ? '✓' : ''}</span><div class="task-body"><div class="task-title muted">${OUTSIDE_LABEL}</div><div class="task-meta"><span class="chip outside">チーム外</span><span class="chip who">👤 ${esc(assigneeLabel(t))}</span></div></div></article>`;
  const running = store.timer.running && store.timer.taskId === t.id;
  const alerts = taskAlerts(t).filter(a => a.sev !== 'info');
  const chips = [teamMark(t)];
  if (t.outside) chips.push('<span class="chip outside" title="チームの集計・負荷に含めません">チーム外</span>');
  if (t.interrupt) chips.push('<span class="chip warn">⚡割り込み</span>');
  if (t.priority === 'high') chips.push('<span class="chip danger">優先 高</span>');
  if (t.projectId) chips.push(`<span class="chip proj" style="--pc:${projColor(t.projectId)}">${esc(projectTitle(t.projectId))}</span>`);
  if (t.kind && !(t.kind === '案件' && t.projectId)) chips.push(`<span class="chip">${esc(t.kind)}</span>`);
  if (t.category) chips.push(`<span class="chip">${esc(t.category)}</span>`);
  if (t.groupOk && t.groupId) chips.push(`<span class="chip who" title="グループ宛て（担当者を決めなくて問題なし）">👥 ${esc(groupName(t.groupId))}${t.assigneeId ? `・進行 ${esc(assigneeLabel(t))}` : ''}</span>`);
  else if (showWho || !isMine(t)) chips.push(`<span class="chip who">👤 ${esc(assigneeLabel(t))}</span>`);
  if (!stateSelect && !t.doneAt) chips.push(`<span class="chip">${t.held ? '中断中' : STATE_LABELS[t.state]}</span>`);
  t.tags.forEach(x => chips.push(`<span class="chip">#${esc(x)}</span>`));
  t.quants.filter(q => q.unit).forEach(q => { const d = qtyDone(t, q), p = num(q.plan); chips.push(`<span class="chip qty" title="実績の累計 / 予定">${d || !p ? `${esc(fmtQty(d))}${p ? '/' + esc(fmtQty(p)) : ''}` : esc(fmtQty(p))}${esc(q.unit)}</span>`); });
  if (t.due) chips.push(`<span class="chip ${isOverdue(t) ? 'danger' : ''}">${t.state === 'calendar' ? '📅' : '期限'} ${esc(fmtDue(t.due))}${t.repeat ? ` ↻${repeatText(t)}${onceUsual(t) ? `（いつもは ${onceUsual(t)}）` : ''}` : ''}</span>`);
  alerts.filter(a => a.label !== '期限超過').slice(0, 2).forEach(a => chips.push(`<span class="chip ${a.sev === 'critical' ? 'danger' : 'warn'}" title="${esc(a.detail)}">${CATS[a.cat].icon} ${esc(a.label)}</span>`));
  const n = t.inputs.length + t.outputs.length; if (n) chips.push(`<span class="chip">📎${n}</span>`);
  if (t.progress && !t.doneAt) chips.push(`<span class="chip">${num(t.progress)}%</span>`);
  chips.push(estBar(t));
  const id = esc(t.id), mine = isMine(t) || isMyGroupTask(t);
  const sel = stateSelect && !t.doneAt ? `<select class="state-select" data-state-of="${id}" title="状態を移動">${options(STATES.map(s => [s, STATE_LABELS[s]]), t.state)}</select>` : '';
  const take = isMyGroupTask(t) && !t.doneAt && !t.outside && !t.groupOk ? `<button class="mini-btn" data-act="take" data-id="${id}">引き受ける</button>` : '';
  return `<article class="task ${t.doneAt ? 'done' : ''} ${running ? 'running' : ''}" style="--pc:${projColor(t.projectId)}">
    <button class="task-check" data-act="done" data-id="${id}" title="${t.doneAt ? '未完了に戻す' : '完了'}" aria-label="${t.doneAt ? '未完了に戻す' : '完了'}">${t.doneAt ? '✓' : ''}</button>
    <div class="task-body" data-act="edit-task" data-id="${id}" tabindex="0" role="button"><div class="task-title">${esc(t.title)}</div><div class="task-meta">${chips.join('')}</div></div>
    <div class="task-actions">${take}${sel}
      ${t.doneAt && canEditTask(t) ? `<button class="mini-btn" data-act="copy-task" data-id="${id}" title="このタスクをコピーして、新しいタスクを作る">コピー</button>` : ''}
      ${t.doneAt ? '' : `<button class="mini-btn ${t.issue ? 'stuck' : ''}" data-act="issue" data-id="${id}" title="${t.issue ? '詰まりを解消' : '詰まっていることを知らせる'}" aria-label="詰まり">⛔</button>`}
      ${t.doneAt || !mine ? '' : `<button class="mini-btn ${isToday(t) ? 'on' : ''}" data-act="today" data-id="${id}" title="今日やる" aria-label="今日やる">${isToday(t) ? '★' : '☆'}</button><button class="play ${running ? 'on' : ''}" data-act="play" data-id="${id}" title="${running ? '停止' : '計測開始'}" aria-label="${running ? '停止' : '計測開始'}">${running ? '■' : '▶'}</button>`}
    </div></article>`;
}
const PRI = { high: 0, mid: 1, low: 2 };
const taskSort = (a, b) => (a.due || '9') < (b.due || '9') ? -1 : (a.due || '9') > (b.due || '9') ? 1 : PRI[a.priority] - PRI[b.priority] || a.createdAt - b.createdAt;
ACTIONS.play = (el, id) => startForTask(id);
ACTIONS.stop = () => doStop();
ACTIONS.done = (el, id) => toggleDone(id);
ACTIONS.today = (el, id) => { setToday(id, !isToday(getTask(id))); renderAll(); };
ACTIONS.issue = (el, id) => reportIssue(id);
ACTIONS.take = (el, id) => { updateTask(id, { assigneeId: meIn(spOf(getTask(id))), state: getTask(id).state === 'inbox' ? 'next' : getTask(id).state }); commit(); toast('自分の担当にしました'); };
ACTIONS.goto = el => { if (el.dataset.state) ui.taskState = el.dataset.state; if (el.dataset.team) ui.teamTab = el.dataset.team; if (el.dataset.cat !== undefined) ui.issueCat = el.dataset.cat; setView(el.dataset.view); };

function alertRow(a, { who = false } = {}) {
  const t = a.taskId ? getTask(a.taskId) : null;
  const sub = [ui.own && isMulti() && a.sp !== undefined && teamName(a.sp), a.label, t && projectTitle(t.projectId), who && t && assigneeLabel(t)].filter(Boolean).join(' ・ ');
  const open = a.timer ? '<button class="btn ghost small" data-act="stop">停止</button>' : a.running && canProxyFor(a.memberId) ? `<button class="btn ghost small" data-act="stop-for" data-id="${esc(a.memberId)}">停止</button>` : a.taskId ? `<button class="btn ghost small" data-act="edit-task" data-id="${esc(a.taskId)}">開く</button>`
    : a.projectId ? `<button class="btn ghost small" data-act="edit-project" data-id="${esc(a.projectId)}">開く</button>` : a.unit && a.cat === 'plan' ? `<button class="btn ghost small" data-act="noest" data-id="${esc(a.memberId)}">一覧</button>` : a.unit ? `<button class="btn ghost small" data-act="unit-tasks" data-id="${esc(a.memberId || a.groupId)}">タスク</button>` : '';
  return `<div class="alert-row ${a.sev}"><span class="alert-mark" title="${CATS[a.cat].label}">${CATS[a.cat].icon}</span>
    <div><div class="small muted">${esc(sub)}</div><div class="alert-title">${esc(a.title)}</div><div class="small muted">${esc(a.detail)}</div></div>
    <span class="row-gap nowrap">${open}<button class="mini-btn" data-act="snooze" data-id="${esc(a.id)}" title="明日まで隠す（この端末だけ）">${isSnoozed(a) ? '戻す' : '明日まで隠す'}</button></span></div>`;
}
ACTIONS.snooze = (el, id) => { const s = store.settings.snooze; if (num(s[id]) > now()) delete s[id]; else s[id] = bizDayStartOfKey(addDaysKey(todayKey(), 1)); saveSettings(); renderAll(); };

/* ================= ホーム ================= */
function myNotices() { return eachMine(t => noticesIn(Math.max(store.settings.seenSince, num(t.since))).map(n => isMulti() ? { ...n, text: `［${teamName(t.sid)}］${n.text}` } : n)).sort((a, b) => b.at - a.at); }
function noticesIn(since) {
  const s = store.settings, out = [];
  for (const t of openTasks()) if ((isMine(t) || isMyGroupTask(t)) && t.assignedBy && t.assignedBy !== me() && t.assignedAt > since) {
    const k = 'a:' + t.id + ':' + t.assignedAt; if (!s.seen[k]) out.push({ k, at: t.assignedAt, taskId: t.id, text: `${memberName(t.assignedBy) || '誰か'} から${t.assigneeId ? '' : `（${groupName(t.groupId)} 宛て）`}割り当て：「${t.title}」${t.due ? `　期限 ${fmtDue(t.due)}` : ''}${estMinOf(t) ? `　想定 ${fmtMin(estMinOf(t))}` : ''}` });
  }
  for (const d of listEnt('decision')) if (d.by !== me() && d.at > since && (d.memberId === me() || (d.groupId && myGroups().includes(d.groupId)) || d.actions.some(a => isMine(getTask(a.taskId) || {})))) {
    const k = 'd:' + d.id; if (!s.seen[k]) out.push({ k, at: d.at, taskId: d.taskId, text: `⚡ ${memberName(d.by)} が割り込みの調整：${decisionText(d)}` });
  }
  for (const r of store.recs.values()) if ((r.source === 'stop-outside' || (r.source === 'stopped' && !r.del)) && r.memberId === me() && r.proxyBy && r.updatedAt > since) {
    const k = 'st:' + r.id; if (!s.seen[k]) out.push({ k, at: r.updatedAt, taskId: r.taskId, text: `⏹ ${memberName(r.proxyBy) || '誰か'} が、止め忘れの計測を代わりに停止：${fmtDay(r.startedAt)} ${fmtTime(r.startedAt)}–${fmtTime(r.endedAt)}${r.taskId ? `「${taskTitle(getTask(r.taskId))}」` : ''}　時刻が違えば「記録」で直してください` });
  }
  return out;
}
const ACT_LABELS = { stop: '止める', later: '後回し', due: '期日見直し', move: '担当替え' };
function decisionText(d) {
  const t = store.ents.task.get(d.taskId);
  const acts = d.actions.map(a => `「${store.ents.task.get(a.taskId)?.title || '?'}」→ ${ACT_LABELS[a.act] || ''}${a.to ? `（${a.act === 'move' ? memberName(a.to) || groupName(a.to) : fmtDue(a.to)}）` : ''}`);
  return `「${t?.title || '?'}」を優先。${acts.join('、') || 'ほかの変更なし'}${d.reason ? `　理由：${d.reason}` : ''}`;
}
ACTIONS.seen = (el, k) => { store.settings.seen[k] = now(); trimSeen(); saveSettings(); renderAll(); };
ACTIONS['seen-all'] = () => { myNotices().forEach(n => { store.settings.seen[n.k] = now(); }); trimSeen(); saveSettings(); renderAll(); };
function trimSeen() { const e = Object.entries(store.settings.seen); if (e.length > 400) { store.settings.seen = Object.fromEntries(e.sort((a, b) => b[1] - a[1]).slice(0, 300)); } }

/* 自分の画面（ホーム・タスク・自分の記録）は、入っている全チームの自分の分を合わせて出す */
function renderHome() { ui.own = true; within(mainSid(), renderHomeIn); }
function renderHomeIn() {
  const key = todayKey(), t0 = bizDayStartOfKey(key), t1 = t0 + DAY_MS - 1;
  const recs = recordsInRange(t0, t1, { member: '*' }), open = allOpenTasks();
  const actSec = recs.reduce((a, r) => a + r.durationSec, 0);
  const ws = workSession(recs), gaps = sessionGaps(ws), gapSec = gaps.reduce((a, [s, e]) => a + (e - s) / 1000, 0);
  const mine = open.filter(t => isMine(t)), grp = open.filter(t => isMyGroupTask(t) && !isMine(t));
  // グループ宛て：担当が決まっていないもの（お見合いはすぐ解消したいので日付に関係なく出す）と、問題なしの定例などは今日の分だけ
  const grpOpen = grp.filter(t => !t.assigneeId && !t.groupOk), grpToday = grp.filter(t => !grpOpen.includes(t) && dueKey(t) === key);
  const today = mine.filter(isToday), doneToday = allTasks().filter(t => t.doneAt >= t0 && isMine(t));
  const alerts = myAlerts().filter(a => a.sev !== 'info' && !isSnoozed(a));
  const base = baseSecOf(key), hol = holidayName(key), loads = myTeams().map(t => ({ t, l: memberLoad(t.me) })).filter(x => x.l), l = loads.length === 1 ? loads[0].l : null, ot = monthOvertime('*');
  const notices = myNotices();
  $('#homeNotices').innerHTML = notices.length ? `<section class="panel notice-panel"><div class="panel-head"><h2>チームからのお知らせ（${notices.length}）</h2><button class="btn ghost small" data-act="seen-all">すべて確認した</button></div>${notices.slice(0, 6).map(n => `<div class="notice-row"><span>${esc(n.text)}</span><span class="row-gap nowrap">${getTask(n.taskId) ? `<button class="btn ghost small" data-act="edit-task" data-id="${esc(n.taskId)}">開く</button>` : ''}<button class="btn ghost small" data-act="seen" data-id="${esc(n.k)}">確認した</button></span></div>`).join('')}</section>` : '';
  $('#homeStats').innerHTML = [
    stat('今日の実績', fmtDur(actSec), hol ? `休日（${hol}）・すべて休日作業` : `基準 ${fmtDur(base)}${actSec > base ? `・超過 ${fmtDur(actSec - base)}` : `・残り ${fmtDur(base - actSec)}`}`, actSec > base && actSec ? 'warn' : ''),
    stat('未記録のすき間', fmtDur(gapSec), gaps.length ? `${gaps.length}か所 — タイムラインで割当` : ws.start == null ? '本日はまだ記録がありません' : '記録の抜けはありません', gapSec > 1800 ? 'warn' : ''),
    l ? stat(`今後${cfg().windowDays}勤務日の負荷`, l.pct + '%', l.short ? `${fmtDay(l.short.due)}までに ${fmtMin(l.short.min)} 不足` : `残り ${fmtMin(l.minWin)} / 空き ${fmtMin(l.capWin)}`, l.status === 'over' ? 'danger' : '') : loads.length ? stat(`今後${cfg().windowDays}勤務日の負荷（最大）`, Math.max(...loads.map(x => x.l.pct)) + '%', loads.map(x => `${teamName(x.t.sid)} ${x.l.pct}%${x.l.short ? '⚠' : ''}`).join('・'), loads.some(x => x.l.status === 'over') ? 'danger' : '') : '',
    stat('要対応', `${alerts.length}件`, alerts.length ? alerts.slice(0, 2).map(a => a.label).join('・') : '問題はありません', alerts.some(a => a.sev === 'critical') ? 'danger' : alerts.length ? 'warn' : ''),
    stat('今月の時間外', fmtDur(ot.over), `上限目安 ${cfg().monthOverLimitHours}時間・月末見込み ${fmtDur(ot.forecast)}`, ot.forecast >= cfg().monthOverLimitHours * 3600 ? 'danger' : '')
  ].join('');
  const cal = mine.filter(t => !isToday(t) && dueKey(t) === key);
  const carry = mine.filter(t => store.settings.today[t.id] && store.settings.today[t.id] < key);
  const list = [...today, ...cal].sort(taskSort);
  const rem = list.reduce((a, t) => a + remainMin(t), 0), th = $('#todayHint');
  th.textContent = rem ? `タスク全体の残り ${fmtMin(rem)}` : '';
  th.title = rem ? `ここに並んだタスクの、残りの想定時間の合計です（今日1日分の量ではありません）。\nタスクごとに 想定時間×(100%−進捗%)、進捗が無ければ 想定時間−実績 で出します。\n${list.filter(t => remainMin(t)).map(t => `・${taskTitle(t)}：${fmtMin(remainMin(t))}`).join('\n')}` : '';
  $('#todayList').innerHTML = (carry.length ? `<div class="empty">前日までの Today に未完了が ${carry.length}件 <button class="btn small primary" data-act="carry">今日に引き継ぐ</button> <button class="btn small ghost" data-act="carry-clear">外す</button></div>` : '')
    + (list.length ? list.map(t => taskCard(t)).join('') : '<div class="empty">Next などの ☆ で今日やることを選びます</div>')
    + (grpOpen.length ? `<h3 class="sub-h">所属グループ宛て（担当が決まっていません）</h3>${grpOpen.sort(taskSort).slice(0, 5).map(t => taskCard(t)).join('')}${grpOpen.length > 5 ? `<p class="muted small">ほか ${grpOpen.length - 5}件</p>` : ''}` : '')
    + (grpToday.length ? `<h3 class="sub-h">今日の定例など（所属グループ宛て）</h3>${grpToday.sort(taskSort).map(t => taskCard(t)).join('')}` : '')
    + (doneToday.length ? `<details><summary>今日完了 ${doneToday.length}件</summary><div class="task-list">${doneToday.map(t => taskCard(t)).join('')}</div></details>` : '');
  $('#alertList').innerHTML = alerts.length ? alerts.slice(0, 10).map(a => alertRow(a)).join('') + (alerts.length > 10 ? `<p class="muted small">ほか ${alerts.length - 10}件</p>` : '') : '<div class="empty">問題はありません 👍</div>';
  renderTimeline(recs, gaps, ws);
  // 翌勤務日が期日：休日・自分の休暇をはさむ時は、その間の日付の分も出す。所属グループ宛ても含む
  const nextKey = myNextWorkKey(key), soon = [...mine, ...grp].filter(t => dueKey(t) > key && dueKey(t) <= nextKey).sort(taskSort);
  $('#nextDayHint').textContent = `${fmtDayFull(nextKey)}${addDaysKey(key, 1) < nextKey ? ' まで（間の休みを含む）' : ''}`;
  $('#nextDayList').innerHTML = soon.length ? soon.map(t => taskCard(t)).join('') : '<div class="empty">翌勤務日が期日のタスクはありません</div>';
  const next = mine.filter(t => t.state === 'next' && !isToday(t)).sort(taskSort);
  $('#nextList').innerHTML = next.length ? next.slice(0, 10).map(t => taskCard(t)).join('') + (next.length > 10 ? `<p class="muted small">ほか ${next.length - 10}件</p>` : '') : '<div class="empty">Next はありません。Inbox を振り分けましょう</div>';
}
ACTIONS.carry = () => { for (const [id, d] of Object.entries(store.settings.today)) if (d < todayKey() && getTask(id) && !getTask(id).doneAt) store.settings.today[id] = todayKey(); saveSettings(); renderAll(); };
ACTIONS['carry-clear'] = () => { for (const [id, d] of Object.entries(store.settings.today)) if (d < todayKey()) delete store.settings.today[id]; saveSettings(); renderAll(); };
function renderTimeline(items, gaps, ws) {
  // 1日（24時間）を横に並べ、はみ出す分はスクロール（◀ ▶・ドラッグ）で見る。最初は始業か今の少し前を左端に
  const key = todayKey(), d0 = bizDayStartOfKey(key), from = d0, to = d0 + DAY_MS;
  const span = to - from, x = t => ((Math.max(from, Math.min(to, t)) - from) / span) * 100, html = [];
  for (let h = from; h < to; h += HOUR_MS) html.push(`<span class="tl-tick" style="left:${x(h)}%">${new Date(h).getHours()}</span>`);
  for (const [s, e] of gaps) html.push(`<span class="tl-gap" data-act="gap" data-s="${s}" data-e="${e}" style="left:${x(s)}%;width:${x(e) - x(s)}%" title="未記録 ${fmtTime(s)}–${fmtTime(e)}"></span>`);
  for (const r of items) html.push(`<span class="tl-seg actual" data-act="edit-record" data-id="${esc(r.id)}" style="--pc:${recColor(r)};left:${x(r.startedAt)}%;width:${x(r.endedAt) - x(r.startedAt)}%" title="${esc(`${fmtTime(r.startedAt)}–${fmtTime(r.endedAt)} ${levelsOf(r).filter(Boolean).join(' › ')} (${fmtDur(r.durationSec)})`)}"></span>`);
  html.push(`<span class="tl-now" style="left:${x(now())}%"></span>`);
  $('#timeline').innerHTML = html.join('');
  const sc = $('#timelineScroll');
  if (sc._day !== key && sc.clientWidth) { // 見えている時に1回だけ：今が右寄りに入り、できるだけ始業から見える位置へ
    sc._day = key; const first = Math.min(ws.start ?? Infinity, ...items.map(r => r.startedAt), now() - 2 * HOUR_MS), vis = sc.clientWidth / sc.scrollWidth * span;
    const left = Math.max(first - HOUR_MS, Math.min(now(), to) + HOUR_MS - vis);
    sc.scrollLeft = Math.max(0, (left - from) / span * sc.scrollWidth); updateHs(sc);
  }
  $('#timelineHint').textContent = `${ws.start == null ? '最初の計測で始業' : `始業 ${fmtTime(ws.start)}`}${ws.closed ? '・終業済み' : ''}　${store.settings.gapMinMinutes}分以上の空きを未記録として表示`;
  $('#gapList').innerHTML = gaps.map(([s, e]) => `<button class="gap-btn" data-act="gap" data-s="${s}" data-e="${e}">未記録 ${fmtTime(s)}–${fmtTime(e)}（${fmtDur((e - s) / 1000)}）を割当</button>`).join('');
}
const recColor = r => { const t = r.taskId ? store.ents.task.get(r.taskId) : null; return t && getProject(t.projectId) ? projColor(t.projectId) : 'var(--muted)'; };

/* ================= タスク一覧 ================= */
function taskScopeFilter() {
  const v = $('#taskScope').value || 'me';
  if (v === 'me') return t => isMine(t) || isMyGroupTask(t);
  if (v === 'all') return () => true;
  if (v === 'none') return t => !t.assigneeId && !t.groupId;
  if (v === 'byme') return t => (isMe(t.createdBy) || isMe(t.assignedBy)) && !isMine(t); // 自分が登録した・自分が割り当てた（自分の担当分は除く）
  if (v.startsWith('g:')) return t => t.groupId === v.slice(2) || inGroup(t.assigneeId, v.slice(2));
  return t => t.assigneeId === v.slice(2);
}
const taskOwn = () => ['me', 'byme'].includes($('#taskScope').value || 'me'); // 自分の分（全チーム）を見ているか、1つのチームを見ているか
function renderTasks() { ui.own = taskOwn(); renderTeamBar(); within(ui.own ? mainSid() : viewSid(), renderTasksIn); }
function renderTasksIn() {
  const st = ui.taskState, pf = $('#taskProjectFilter').value, kf = $('#taskKindFilter').value, q = cmpKey($('#taskSearch').value), scope = taskScopeFilter();
  const tf = ui.own && isMulti() ? $('#taskTeamFilter').value : '';
  let all = (ui.own ? allTasks() : tasks()).filter(scope); if (tf) all = all.filter(t => spKey(spOf(t)) === tf);
  if (pf) all = all.filter(t => pf === '__none' ? !t.projectId : t.projectId === pf);
  if (kf) all = all.filter(t => t.kind === kf);
  if (q) all = all.filter(t => cmpKey(outsideHidden(t) ? [OUTSIDE_LABEL, assigneeLabel(t)].join(' ') : [t.title, t.note, t.category, projectTitle(t.projectId), getProject(t.projectId)?.code || '', assigneeLabel(t), ...t.tags].join(' ')).includes(q));
  const match = s => t => s === 'done' ? !!t.doneAt : !t.doneAt && (s === 'all' || (s === 'today' ? isToday(t) || dueKey(t) === todayKey() : t.state === s));
  $$('#stateFilter button').forEach(b => { b.classList.toggle('active', b.dataset.state === st); b.querySelector('span').textContent = all.filter(match(b.dataset.state)).length || ''; });
  $('#stateHelp').textContent = STATE_HELP[st];
  let list = all.filter(match(st));
  list = st === 'done' ? list.sort((a, b) => b.doneAt - a.doneAt).slice(0, 200) : list.sort(taskSort);
  const showWho = ($('#taskScope').value || 'me') !== 'me';
  $('#taskList').innerHTML = list.length ? list.map(t => taskCard(t, { stateSelect: true, showWho })).join('') : '<div class="empty">該当するタスクはありません</div>';
}
function renderOptionLists() { within(viewSid(), renderOptionListsIn); renderDatalists(); renderTeamBar(); }
function renderOptionListsIn() {
  const kindsIn = () => [...cfg().kinds, ...tasks().map(t => t.kind)], live = () => projects().filter(p => !p.archived).map(p => [p.id, p.title]);
  const merged = isMulti() && taskOwn();
  setOptions('#taskProjectFilter', '<option value="">全案件</option><option value="__none">案件なし</option>' + (merged ? eachMine(t => [`<optgroup label="${esc(teamName(t.sid))}">${options(live())}</optgroup>`]).join('') : options(live())));
  const kinds = [...new Set(kindsIn())].filter(Boolean), kindsT = merged ? [...new Set(eachMine(kindsIn))].filter(Boolean) : kinds;
  setOptions('#taskKindFilter', '<option value="">全分類</option>' + options(kindsT.map(k => [k, k])));
  const ms = members().filter(m => !maskBp(m.id)), formerMs = listEnt('member').filter(m => !activeOn(m) && !maskBp(m.id)).sort((a, b) => a.no - b.no);
  setOptions('#taskScope', `<option value="me">自分${isMulti() ? '（全チーム）' : ''}</option><option value="all">チーム全員</option><option value="none">担当なし</option><option value="byme">自分が依頼した</option><optgroup label="グループ">${options(groups().map(g => ['g:' + g.id, g.name]))}</optgroup><optgroup label="メンバー">${options(ms.map(m => ['m:' + m.id, m.name]))}</optgroup>`);
  setOptions('#rProject', '<option value="">すべて</option>' + options(projects().map(p => [p.id, p.title + (p.code ? `（${p.code}）` : '')])));
  setOptions('#rPName', options(PROJ_NAME_MODES)); if ($('#rPName').value !== store.settings.reportProjName) $('#rPName').value = store.settings.reportProjName || 'short';
  setOptions('#rKind', '<option value="">すべて</option>' + options(kinds.map(k => [k, k])));
  setOptions('#rWho', `<option value="">チーム全体</option>${me() ? `<option value="m:${esc(me())}">自分</option>` : ''}<optgroup label="グループ">${options(groups().map(g => ['g:' + g.id, g.name]))}</optgroup><optgroup label="メンバー">${options(ms.filter(m => m.id !== me()).map(m => ['m:' + m.id, m.name]))}</optgroup>${formerMs.length ? `<optgroup label="退場した人・参画前の人">${options(formerMs.map(m => ['m:' + m.id, `${m.name}（${spanLabel(m)}）`]))}</optgroup>` : ''}`);
  // サブリーダー以上（と自社の分だけBP責任者）は、各自の記録を見て代理で入力できる
  const viewable = ms.filter(m => m.id !== me() && canViewMember(m.id)), formerV = formerMs.filter(m => canViewMember(m.id)), rw = $('#recWho'); rw.hidden = !viewable.length && !formerV.length;
  if (!rw.hidden) setOptions('#recWho', `<option value="">自分の記録${isMulti() ? '（全チーム）' : ''}</option><optgroup label="メンバー">${options(viewable.map(m => [m.id, m.name]))}</optgroup>${formerV.length ? `<optgroup label="退場した人など">${options(formerV.map(m => [m.id, m.name]))}</optgroup>` : ''}`);
}
/* 入力の候補：開いている入力画面のチームに合わせる */
function renderDatalists() {
  const ps = projects().filter(p => !p.archived), c = cfg();
  const dl = (id, vals) => setHtml($(id), [...new Set(vals.filter(Boolean))].map(v => `<option value="${esc(v)}">`).join(''));
  dl('#projectNames', ps.map(p => p.title));
  dl('#categoryNames', [...c.categories, ...tasks().map(t => t.category)]);
  dl('#tagNames', [...tasks(), ...projects()].flatMap(x => x.tags));
  dl('#unitNames', [...c.units, ...tasks().flatMap(t => t.quants.map(q => String(q.unit || '')))]);
  dl('#skillNames', members().flatMap(m => m.skills.map(s => String(s.name || ''))));
}

/* ================= 案件 ================= */
function signal(v) { return `<span class="signal ${v.level}" title="${esc(v.text)}">${{ red: '●', yellow: '▲', green: '✓' }[v.level]} ${esc(v.text)}</span>`; }
function renderProjects() { ui.own = false; within(viewSid(), renderProjectsIn); }
function renderProjectsIn() {
  const alerts = teamAlerts(), showArc = $('#showArchived').checked;
  const ps = projects().filter(p => showArc || !p.archived).sort((a, b) => a.archived - b.archived);
  $('#projectList').innerHTML = ps.length ? ps.map(p => {
    const s = projectStatus(p), v = verdict(alerts.filter(a => a.projectId === p.id));
    return `<article class="panel project-card ${p.archived ? 'archived' : ''}" style="--pc:var(--p${p.color})" data-act="edit-project" data-id="${esc(p.id)}" tabindex="0" role="button">
      <div class="panel-head"><h3>${esc(p.title)}</h3>${signal(v)}</div>${p.code || p.formal ? `<p class="muted small proj-formal">${esc([p.code, p.formal].filter(Boolean).join('　'))}</p>` : ''}${progressBar(s)}
      <dl class="kv"><dt>未完了</dt><dd>${s.open} / ${s.total}件</dd><dt>実績 / 残り</dt><dd>${fmtMin(s.actualMin)} / ${fmtMin(s.remainMin)}</dd>${p.budgetMin ? `<dt>予算 → 見込み</dt><dd>${fmtMin(p.budgetMin)} → ${fmtMin(s.forecastMin)}</dd>` : ''}${p.due ? `<dt>期限</dt><dd>${esc(fmtDue(p.due))}</dd>` : ''}${p.leaderId ? `<dt>責任者</dt><dd>${esc(maskBp(p.leaderId) ? groupName(bpGroupsOf(p.leaderId)[0]) : memberName(p.leaderId))}</dd>` : ''}</dl></article>`;
  }).join('') : '<div class="empty">案件はまだありません。タスクに @案件名 を付けると自動で作られます</div>';
}
function progressBar(s) {
  return `<div class="prog" title="完了 ${s.donePct}%　本日までの予定 ${s.planPct}%"><span class="prog-track"><b style="width:${Math.min(100, s.donePct)}%"></b>${s.planPct ? `<i style="left:${Math.min(100, s.planPct)}%"></i>` : ''}</span><small>完了 ${s.donePct}%${s.planPct ? `・予定 ${s.planPct}%` : ''}</small></div>`;
}

/* ================= 記録（年→月→日の折り畳み。代理できる人は他の人の分も扱える） ================= */
function renderRecords() { within(viewSid(), renderRecordsIn); }
function renderRecordsIn() {
  const range = $('#recRange').value, onlyUn = $('#recUnassigned').checked, q = cmpKey($('#recSearch').value), d0 = bizDayStartOfKey(todayKey());
  const from = range === 'all' ? 0 : addDays(d0, -(+range - 1));
  const who = $('#recWho').value && canViewMember($('#recWho').value) ? $('#recWho').value : '*', other = who !== '*'; ui.own = !other;
  const proxy = other && canProxyFor(who), nb = $('#view-records [data-act="new-record"]');
  nb.hidden = other && !proxy; nb.textContent = proxy ? `＋ ${memberName(who)}さんの分を代理で入力` : '＋ 手入力'; nb.dataset.member = proxy ? who : '';
  let recs = recsOfMember(who).filter(r => r.startedAt >= from);
  if (onlyUn) recs = recs.filter(r => !getTask(r.taskId));
  if (q) recs = recs.filter(r => cmpKey([...levelsOf(r), ...r.tags, r.note].join(' ')).includes(q));
  recs.sort((a, b) => b.startedAt - a.startedAt);
  if (!recs.length) { $('#recordList').innerHTML = `<div class="empty">${other ? esc(memberName(who)) + 'さんの' : ''}記録はありません</div>`; return; }
  if (!ui.openGroups) { const k = bizDayKey(recs[0].startedAt); ui.openGroups = new Set(['m:' + k.slice(0, 7), 'd:' + k]); }
  const months = new Map();
  for (const r of recs) { const dk = bizDayKey(r.startedAt), mk = dk.slice(0, 7); if (!months.has(mk)) months.set(mk, new Map()); const days = months.get(mk); if (!days.has(dk)) days.set(dk, []); days.get(dk).push(r); }
  const sum = l => fmtDur(l.reduce((a, r) => a + r.durationSec, 0)), isOpen = k => ui.openGroups.has(k);
  $('#recordList').innerHTML = [...months].map(([mk, days]) => `<details class="rec-month" data-group="m:${mk}" ${isOpen('m:' + mk) ? 'open' : ''}><summary><strong>${mk.slice(0, 4)}年${+mk.slice(5)}月</strong><span class="muted small">${days.size}日・${sum([...days.values()].flat())}</span></summary>
    ${!isOpen('m:' + mk) ? '' : [...days].map(([dk, list]) => { const hol = holidayName(dk), un = list.filter(r => !getTask(r.taskId)).length; return `<details class="rec-day" data-group="d:${dk}" ${isOpen('d:' + dk) ? 'open' : ''}><summary><strong class="${hol ? 'holiday' : ''}">${fmtDayFull(dk)}</strong><span class="muted small">${list.length}件・${sum(list)}${un ? `・<span class="warn-text">未割当${un}</span>` : ''}</span></summary>${isOpen('d:' + dk) ? taskTotalsHtml(list) + list.map(r => recordRow(r, other ? (proxy ? 'proxy' : 'ro') : 'own')).join('') : ''}</details>`; }).join('')}</details>`).join('');
  if (other) $('#recordList').insertAdjacentHTML('afterbegin', `<p class="muted small">${esc(memberName(who))}さんの記録です（${proxy ? '代理で入力・修正できます。誰が代理したかは記録と履歴に残ります' : '見るだけ。直すのは本人です'}）</p>`);
}
/* その日のタスク別合計（同じタスクを何回かに分けて作業した時に、合計と回数・こなした数がひと目で分かるように） */
function taskTotalsHtml(list) {
  const m = new Map();
  for (const r of list) {
    const t = getTask(r.taskId), lv = levelsOf(r).filter(Boolean), k = t ? 't:' + t.id : 'l:' + lv.join(' › ');
    if (!m.has(k)) m.set(k, { t, lv, color: recColor(r), sec: 0, n: 0, qty: {} });
    const g = m.get(k); g.sec += r.durationSec; g.n++;
    for (const [q, v] of Object.entries(r.qty || {})) g.qty[q] = (g.qty[q] || 0) + v;
  }
  const rows = [...m.values()].sort((a, b) => b.sec - a.sec);
  if (rows.length < 2 && !rows.some(g => g.n > 1)) return '';
  const per = new Map(); if (ui.own && isMulti()) for (const r of list) per.set(spOf(r), (per.get(spOf(r)) || 0) + r.durationSec);
  const perText = per.size > 1 ? `　${[...per].map(([s, v]) => `${esc(teamName(s))} ${fmtDur(v)}`).join('・')}` : '';
  const qtyText = g => g.t && !outsideHidden(g.t) ? (g.t.quants || []).filter(q => q.unit && g.qty[q.id]).map(q => fmtQty(g.qty[q.id]) + q.unit).join(' ') : '';
  return `<div class="rec-sum"><div class="rec-sum-h muted small">タスク別の合計${perText}</div>${rows.map(g => `<div class="rec-sum-row" style="--pc:${g.color}">
      <span class="rec-sum-name">${g.t ? `${esc(taskTitle(g.t))}${!outsideHidden(g.t) && g.lv[0] ? ` <small class="muted">${esc(g.lv[0])}</small>` : ''}` : `${esc(g.lv.join(' › ')) || '（未設定）'} <span class="chip warn">未割当</span>`}</span>
      <span class="muted small">${[qtyText(g), g.n > 1 ? `${g.n}回` : ''].filter(Boolean).join('・')}</span>
      <span class="rec-sum-dur">${fmtDur(g.sec)}</span>
    </div>`).join('')}</div>`;
}
function recordRow(r, mode = 'own') {
  const t = getTask(r.taskId), lv = levelsOf(r).filter(Boolean), id = esc(r.id), readOnly = mode === 'ro', proxy = mode === 'proxy';
  const mark = teamMark(r);
  if (outsideHidden(t)) r = { ...r, tags: [], note: '' }; // チーム外：他の人にはタグ・メモも見せない
  return `<div class="rec actual" style="--pc:${recColor(r)}"><span class="rec-time">${fmtTime(r.startedAt)}–${fmtTime(r.endedAt)}</span><span class="rec-dur">${fmtDur(r.durationSec)}</span>
    <span class="rec-path">${mark}${r.proxyBy ? `<span class="chip outside" title="代理で入力・修正">代理 ${esc(memberName(r.proxyBy))}</span> ` : ''}${t ? `<strong>${esc(taskTitle(t))}</strong> <small>${esc(lv.slice(0, 2).join(' › '))}</small>` : `${esc(lv.join(' › '))} <span class="chip warn">未割当</span>`} ${r.tags.map(x => `<span class="chip">#${esc(x)}</span>`).join(' ')} ${r.note ? `<small>📝 ${esc(r.note)}</small>` : ''}</span>
    <span class="rec-actions">${readOnly || (proxy && !canEditRecord(r)) ? '' : proxy ? `<button class="mini-btn" data-act="edit-record" data-id="${id}">編集</button><button class="mini-btn" data-act="del-record" data-id="${id}">削除</button>` : `${t ? '' : `<button class="mini-btn" data-act="assign-record" data-id="${id}">割当</button>`}<button class="mini-btn" data-act="resume-record" data-id="${id}" title="同じ内容で計測開始">▶</button><button class="mini-btn" data-act="edit-record" data-id="${id}">編集</button><button class="mini-btn" data-act="del-record" data-id="${id}">削除</button>`}</span></div>`;
}
ACTIONS['resume-record'] = (el, id) => { const r = getRecord(id); if (!r) return; if (getTask(r.taskId)) startForTask(r.taskId); else { if (store.timer.running) stopTimer(); startTimer({ levels: r.levels, tags: r.tags }); commit(); } };
ACTIONS['del-record'] = (el, id) => { const r0 = getRecord(id); if (!canEditRecord(r0)) return; if (!isMe(r0.memberId)) updateRecord(id, { proxyBy: meIn(spOf(r0)) }); deleteRecord(id); commit(); toast('記録を削除しました', { label: '元に戻す', fn: () => { updateRecord(id, { del: false }); commit(); } }); };
ACTIONS['assign-record'] = (el, id) => assignRecord(id);
ACTIONS.gap = el => fillGap(+el.dataset.s, +el.dataset.e);
function assignRecord(id) {
  const r = getRecord(id); if (!r) return;
  pickTask({ title: '記録にタスクを割り当て', sub: `${fmtDay(r.startedAt)} ${fmtTime(r.startedAt)}–${fmtTime(r.endedAt)}（${fmtDur(r.durationSec)}）${r.note ? ' 📝' + r.note : ''}`, onPick: tid => { const t = getTask(tid); updateRecord(id, { taskId: tid, tags: uniqTags([...tagsForTask(t), ...r.tags.filter(x => x === INTERRUPT_TAG)]) }); commit(); toast(`「${t.title}」に割り当てました`); } });
}
function fillGap(s, e) {
  pickTask({ title: '未記録の時間を割り当て', sub: `${fmtTime(s)}–${fmtTime(e)}（${fmtDur((e - s) / 1000)}）に何をしていましたか？`, extra: { label: '時間を調整して手入力', fn: () => openRecordDialog(null, { startedAt: s, endedAt: e }) }, onPick: id => { const t = getTask(id); putRecord({ taskId: id, tags: tagsForTask(t), startedAt: s, endedAt: e, source: 'gap' }); commit(); toast(`「${t.title}」として記録しました`); } });
}

/* ---------- 横にはみ出す帯（タブ・タイムライン）に ◀ ▶ を出す ---------- */
function setupHScroll(el, { drag = false } = {}) {
  if (!el || el._hs) return; el._hs = true;
  let wrap = el.parentElement;
  if (!wrap.classList.contains('hs-wrap')) { wrap = document.createElement('div'); wrap.className = 'hs-wrap'; el.replaceWith(wrap); wrap.appendChild(el); }
  wrap.insertAdjacentHTML('beforeend', '<button type="button" class="hs-btn l" aria-label="左へ送る" tabindex="-1">◀</button><button type="button" class="hs-btn r" aria-label="右へ送る" tabindex="-1">▶</button>');
  const go = d => el.scrollBy({ left: d * Math.max(80, el.clientWidth * 0.7), behavior: 'smooth' });
  wrap.querySelector('.hs-btn.l').onclick = () => go(-1); wrap.querySelector('.hs-btn.r').onclick = () => go(1);
  const upd = () => updateHs(el);
  el.addEventListener('scroll', upd, { passive: true });
  new ResizeObserver(upd).observe(el); new MutationObserver(upd).observe(el, { childList: true, subtree: true, characterData: true });
  if (drag) { // マウスでつかんで横に動かせる（少しでも動かしたらクリックとはみなさない）
    let sx = 0, sl = 0, moved = false, down = false;
    el.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse' || e.button) return; down = true; moved = false; sx = e.clientX; sl = el.scrollLeft; });
    window.addEventListener('pointermove', e => { if (!down) return; const dx = e.clientX - sx; if (Math.abs(dx) > 4) moved = true; if (moved) el.scrollLeft = sl - dx; });
    window.addEventListener('pointerup', () => { down = false; });
    el.addEventListener('click', e => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
  }
  upd();
}
function updateHs(el) { const w = el.parentElement; if (!w?.classList.contains('hs-wrap')) return; w.classList.toggle('more-l', el.scrollLeft > 2); w.classList.toggle('more-r', el.scrollLeft + el.clientWidth < el.scrollWidth - 2); }
