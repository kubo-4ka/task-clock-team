'use strict';
/* ダイアログ：タスク・割当の調停・案件・メンバー・グループ・記録・選択 */

const dlg = { taskId: null, projectId: null, memberId: null, groupId: null, recordId: null, color: 0, triage: null, sp: '' };
/* 入力画面が開いている間は、その画面のチームを「今のチーム」として扱う */
const TEAM_DLGS = ['taskDialog', 'triageDialog', 'projectDialog', 'memberDialog', 'groupDialog', 'recordDialog'];
store.dialogScope = () => TEAM_DLGS.some(id => document.getElementById(id)?.open) ? dlg.sp : null;
/* 入力画面をそのチームで組み立てる。見るだけのチームなら、保存などのボタンを出さない */
function inDlg(formId, sid, fn) {
  dlg.sp = sid;
  const f = $('#' + formId); f.classList.toggle('ro', !canWriteTo(sid)); $('header', f).dataset.team = isMulti() ? teamName(sid) : '';
  return within(sid, fn);
}

/* ---------- 行の追加・削除ができる欄 ---------- */
const ROW_DEFS = {
  quants: { box: '#quantRows', html: q => { const cum = dlg.taskId && q.id ? qtyCum(getTask(dlg.taskId) || { id: '' }, q) : 0; return `<label class="mini-field"><small>予定の数</small><input data-f="plan" type="number" min="0" step="any" value="${esc(q.plan || '')}" placeholder="例: 300"></label><label class="mini-field"><small>単位</small><input data-f="unit" list="unitNames" value="${esc(q.unit || '')}" placeholder="ステップ・ページ等"></label><label class="mini-field"><small>実績${cum ? `（記録の累計 ${esc(fmtQty(cum))}）` : '（完了時に確定）'}</small><input data-f="done" type="number" min="0" step="any" value="${esc(q.done || '')}" placeholder="${cum ? esc(fmtQty(cum)) : '完了時に入力'}"></label>`; } },
  inputs: { box: '#inputRows', html: q => fileRow(q) }, outputs: { box: '#outputRows', html: q => fileRow(q) },
  skills: { box: '#skillRows', html: s => `<input data-f="name" list="skillNames" value="${esc(s.name || '')}" placeholder="分野（Java、DB設計 等）" aria-label="分野"><input data-f="years" type="number" min="0" step="any" value="${esc(s.years || '')}" placeholder="年数" aria-label="年数" class="w-s">` }
};
function fileRow(q) {
  return `<input data-f="name" value="${esc(q.name || '')}" placeholder="名前" aria-label="名前" class="w-m"><input data-f="value" value="${esc(q.value || '')}" placeholder="パス・URL" aria-label="パスまたはURL"><button type="button" class="mini-btn" data-row-open title="URLは開く・パスはコピー">${/^https?:/i.test(q.value || '') ? '開く' : 'コピー'}</button>`;
}
function setRows(kind, list) { $(ROW_DEFS[kind].box).innerHTML = ''; list.forEach(x => addRow(kind, x)); }
function addRow(kind, x = {}) {
  const d = document.createElement('div');
  d.className = 'edit-row'; d.dataset.id = x.id || uid('i');
  d.innerHTML = ROW_DEFS[kind].html(x) + '<button type="button" class="mini-btn" data-row-del aria-label="この行を消す">×</button>';
  $(ROW_DEFS[kind].box).appendChild(d); return d;
}
function getRows(kind) {
  return $$('.edit-row', $(ROW_DEFS[kind].box)).map(d => { const o = { id: d.dataset.id }; $$('[data-f]', d).forEach(i => { o[i.dataset.f] = i.type === 'number' ? num(i.value) : i.value.trim(); }); return o; })
    .filter(o => Object.entries(o).some(([k, v]) => k !== 'id' && k !== 'done' && v));
}

/* ---------- 担当の選択肢 ---------- */
function whoOptions(cur) {
  const ms = members().filter(m => canAssignTo(m.id)), bp = groups().filter(g => g.kind === 'bp'), other = groups().filter(g => g.kind !== 'bp');
  const extra = cur.startsWith('m:') && !ms.some(m => 'm:' + m.id === cur) ? `<option value="${esc(cur)}" selected>${esc(assigneeLabel({ assigneeId: cur.slice(2) }))}（社内で担当決定済み）</option>` : '';
  return `<option value="">（担当なし）</option>${extra}<optgroup label="メンバー">${options(ms.map(m => ['m:' + m.id, m.id === me() ? `${m.name}（自分）` : m.name]), cur)}</optgroup>`
    + (bp.length ? `<optgroup label="BP会社（会社宛て）">${options(bp.map(g => ['g:' + g.id, g.name]), cur)}</optgroup>` : '') + (other.length ? `<optgroup label="グループ宛て">${options(other.map(g => ['g:' + g.id, g.name]), cur)}</optgroup>` : '');
}
const whoOf = t => t.assigneeId ? 'm:' + t.assigneeId : t.groupId ? 'g:' + t.groupId : '';
function whoFields(v, t = null) {
  if (v.startsWith('g:')) return { assigneeId: '', groupId: v.slice(2) };
  if (!v) return { assigneeId: '', groupId: '' };
  const id = v.slice(2), bp = bpGroupsOf(id);
  return { assigneeId: id, groupId: t?.groupId && inGroup(id, t.groupId) ? t.groupId : bp[0] || '' };
}

/* 「グループ宛てで問題なし」：宛先はグループ、担当（任意）はファシリテーター等 */
function whoOk(f, t) {
  const w = whoFields(f.who.value, t); if (!f.groupOk.checked) return { ...w, groupOk: false };
  const g = f.okGroup.value || w.groupId; return g ? { assigneeId: w.assigneeId, groupId: g, groupOk: true } : { ...w, groupOk: false };
}
/* ================= タスク ================= */
/* 開いた時から変えていれば、コピー・分割の前に保存してもらう（打ちかけの内容を黙って捨てない） */
const taskFormSnap = () => [...$('#taskForm').elements].filter(i => i.matches('input, select, textarea')).map(i => i.type === 'checkbox' ? i.checked : i.value).join('\u0001');
function taskFormDirty(what) {
  if (!$('#taskDialog').open || taskFormSnap() === dlg.taskSnap) return false;
  toast(`変更がまだ保存されていません。保存してから${what}してください`); return true;
}
function openTaskDialog(id = null, defaults = {}, sid = null) {
  const t = id ? getTask(id) : null; if (id && !t) return;
  if (!t && !meIn(sid ?? scope())) sid = mainSid(); // 見るだけのチームには作れない
  inDlg('taskForm', t ? spOf(t) : sid ?? scope(), () => openTaskDialogIn(id, defaults));
}
function openTaskDialogIn(id, defaults) {
  dlg.taskId = id; dlg.kindBefore = ''; dlg.kindPicked = false; renderDatalists();
  const t = id ? getTask(id) : normEnt('task', { state: 'next', assigneeId: me(), kind: cfg().kinds[0], ...defaults });
  if (!t) return;
  if (id && !canEditTask(t) && (canWriteTo(dlg.sp) || outsideHidden(t))) { toast(outsideHidden(t) ? 'チーム外タスクの中身は、登録した本人だけが見られます' : 'チーム外タスクは、登録した本人だけが編集できます'); return; }
  const f = $('#taskForm').elements;
  $('#taskTeamField').hidden = !!id || myTeams().length < 2; f.team.innerHTML = options(myTeams().map(x => [spKey(x.sid), teamName(x.sid)]), spKey(dlg.sp));
  const kinds = [...new Set([...cfg().kinds, t.kind])].filter(Boolean);
  f.kind.innerHTML = options(kinds.map(k => [k, k]), t.kind);
  f.title.value = t.title; f.project.value = projectTitle(t.projectId); f.category.value = t.category;
  f.who.innerHTML = whoOptions(whoOf(t)); f.who.value = whoOf(t);
  f.dueDate.value = dueKey(t); f.dueTime.value = t.due.length > 10 ? t.due.slice(11, 16) : '';
  $('#doneRow').hidden = !id; f.done.checked = !!t.doneAt; $('#doneDateField').hidden = !t.doneAt; f.doneDate.max = todayKey(); f.doneDate.value = t.doneAt ? bizDayKey(t.doneAt) : '';
  f.state.value = t.state; f.estimate.value = estText(t.estimateMin); f.estDays.value = t.estDays || ''; f.progress.value = t.progress || '';
  f.groupOk.checked = !!t.groupOk; f.okGroup.innerHTML = options(allGroups().filter(g => activeOn(g) || g.id === t.groupId).map(g => [g.id, g.name]), t.groupId); f.okGroup.value = t.groupId || (whoOf(t).startsWith('g:') ? whoOf(t).slice(2) : myGroups()[0] || '');
  f.interrupt.checked = !id && !!defaults.interrupt; f.today.checked = isToday(t); f.outside.checked = !!t.outside;
  f.issueKind.innerHTML = '<option value="">なし</option>' + options(ISSUE_KINDS.map(k => [k, k]), t.issue?.kind || ''); f.issueText.value = t.issue?.text || '';
  f.start.value = t.start; f.priority.value = t.priority; openRepeat(t, !!id); f.tags.value = t.tags.join(' '); f.review.value = t.review; f.note.value = t.note;
  setRows('quants', t.quants); setRows('inputs', t.inputs); setRows('outputs', t.outputs);
  openTaskSections(t, !id);
  $('#taskDlgTitle').textContent = id ? 'タスクを編集' : 'タスクを追加';
  $('#taskDeleteBtn').hidden = !id || !canDelete(t);
  $('#taskCopyBtn').hidden = !id; $('#taskSplitBtn').hidden = !id || !!t.doneAt;
  const al = id ? taskAlerts(t) : [];
  const cf = id ? listConflicts().filter(c => c.id === id) : [];
  $('#taskDlgAlerts').innerHTML = (cf.length ? `<div class="inline-alert critical">🔀 ${esc(cf.map(c => FIELD_LABELS[c.field] || c.field).join('・'))} が競合しています。<button type="button" class="btn small" data-act="goto" data-view="team" data-team="conflicts">選ぶ</button></div>` : '') + al.map(a => `<div class="inline-alert ${a.sev}">${CATS[a.cat].icon} <strong>${esc(a.label)}</strong> ${esc(a.detail)}</div>`).join('');
  updateTaskHints(); updateTaskSums(); placeCalFields();
  if (id) {
    const recs = [...store.recs.values()].filter(r => !r.del && r.taskId === id).sort((a, b) => b.startedAt - a.startedAt);
    $('#taskDlgRecords').innerHTML = `<h4>実績 ${fmtDur(taskActualSec(id))}（${recs.length}件）</h4>${recs.slice(0, 6).map(r => `<div class="muted">${fmtDay(r.startedAt)} ${fmtTime(r.startedAt)}–${fmtTime(r.endedAt)}　${fmtDur(r.durationSec)}　${esc(personLabel(r.memberId))}${r.note ? '　📝' + esc(r.note) : ''}</div>`).join('')}
      ${t.dueLog.length ? `<h4>期日の変更</h4>${t.dueLog.map(d => `<div class="muted">${esc(fmtDue(d.from))} → ${esc(d.to ? fmtDue(d.to) : 'なし')}　${esc(memberName(d.by))}${d.reason ? '　' + esc(d.reason) : ''}</div>`).join('')}` : ''}
      <p class="muted">登録 ${esc(memberName(t.createdBy) || '—')}　${t.assignedBy ? `割当 ${esc(memberName(t.assignedBy))} ${fmtDay(t.assignedAt)}` : ''}</p>`;
  } else $('#taskDlgRecords').innerHTML = '';
  openDlg('taskDialog');
  dlg.taskSnap = taskFormSnap();
  if (!id) setTimeout(() => f.title.focus(), 30);
}
/* 新しいタスクの登録先を変えた：担当・大分類・グループの候補をそのチームのものに入れ替える（案件は名前で探し直す） */
function changeTaskTeam(sid) {
  const f = $('#taskForm').elements, kind = f.kind.value;
  inDlg('taskForm', sid, () => {
    const ks = cfg().kinds; f.kind.innerHTML = options(ks.map(k => [k, k]), ks.includes(kind) ? kind : ks[0]);
    f.who.innerHTML = whoOptions('m:' + me()); f.who.value = 'm:' + me();
    f.groupOk.checked = false; f.okGroup.innerHTML = options(groups().map(g => [g.id, g.name]), myGroups()[0] || '');
    renderDatalists(); updateTaskHints(); updateTaskSums(); placeCalFields();
  });
}
const personLabel = id => maskBp(id) ? groupName(bpGroupsOf(id)[0]) || 'BP' : memberName(id) || '—';
ACTIONS['edit-task'] = (el, id) => { if (!getTask(id)) return; closeDlg('projectDialog'); openTaskDialog(id); };
ACTIONS['new-task'] = () => openTaskDialog(null, {}, ui.view === 'tasks' && !taskOwn() ? viewSid() : mainSid());
ACTIONS['copy-task'] = (el, id) => {
  const t = getTask(id); if (!t || !canEditTask(t) || taskFormDirty('コピー')) return;
  openTaskDialog(null, copyFields(t), spOf(t));
  $('#taskDlgTitle').textContent = 'コピーして作成';
  $('#taskDlgAlerts').innerHTML = `<div class="inline-alert">「${esc(t.title)}」をコピーしました。期限・繰り返し・今日やる・進捗・アウトプットは空にしてあります。担当と中身を直して「保存」すると、新しいタスクになります（元のタスクは変わりません）。</div>`;
  setTimeout(() => $('#taskForm').elements.title.select(), 40);
};
const EST_SAME = 'そのまま（どれも同じ値）', EST_EVEN = '等分する（合計が変わらない）';
ACTIONS['split-task'] = async (el, id) => {
  const t = getTask(id); if (!t || t.doneAt || !canEditTask(t) || taskFormDirty('分割')) return;
  const amount = [estMinOf(t) && `想定 ${fmtMin(estMinOf(t))}`, ...t.quants.filter(q => q.unit && num(q.plan)).map(q => fmtQty(num(q.plan)) + q.unit)].filter(Boolean);
  const r = await promptDialog({
    title: 'タスクを分割', ok: '分割する',
    text: `「${t.title}」を「${t.title}_1」「${t.title}_2」…と連番を付けて分けます。中身はどれも同じものが入るので、あとでタスクごとに書き直してください。\nこれまでの実績・進捗・詰まりと「今日やる」は _1 に残ります。${t.repeat ? '\n⚠ 繰り返しのタスクなので、分けたタスクもそれぞれ繰り返します。' : ''}${amount.length ? '\n想定時間を「そのまま」にすると、書き直すまで負荷が分割数の分だけ増えて見えます。' : ''}`,
    fields: [{ name: 'n', label: '分割数', options: ['2', '3', '4', '5', '6', '7', '8', '9', '10'] }, ...(amount.length ? [{ name: 'est', label: `想定時間・数量（いま ${amount.join('・')}）`, options: [EST_SAME, EST_EVEN] }] : [])]
  });
  if (!r) return;
  const s = splitTask(id, +r.n, { even: r.est === EST_EVEN }); if (!s) return;
  commit(); closeDlg('taskDialog');
  toast(`${r.n}つに分けました（${s.before.title}_1 ～ _${r.n}）。中身は同じなので、タスクごとに書き直してください`, {
    label: '元に戻す', fn: () => { s.ids.forEach(x => removeEnt('task', x)); updateTask(id, s.before); commit(); }
  }, 12000);
};
/* 案件を入れたら、大分類を「その他」から「案件」へ仮に動かす（案件を消せば戻す）。大分類を自分で選んだ後と「その他」以外は動かさない */
function followProjectKind() {
  const f = $('#taskForm').elements, has = !!f.project.value.trim();
  if (dlg.kindPicked) return;
  if (has && f.kind.value === 'その他' && [...f.kind.options].some(o => o.value === '案件')) { dlg.kindBefore = f.kind.value; f.kind.value = '案件'; }
  else if (!has && dlg.kindBefore) { f.kind.value = dlg.kindBefore; dlg.kindBefore = ''; }
}
/* 想定時間の目安と、担当者の負荷の見え方を入力中に知らせる */
function updateTaskHints() {
  const f = $('#taskForm').elements, q = getRows('quants').find(x => x.unit && x.plan);
  const pid = projects().find(p => cmpKey(p.title) === cmpKey(f.project.value))?.id || '';
  const s = q ? suggestEstimate(pid, f.category.value.trim(), q.unit, q.plan) : null;
  $('#estSuggest').innerHTML = s ? `過去の実績（${esc(s.label)}・${s.n}件、${esc(fmtQty(s.rate))}${esc(q.unit)}/時）からの目安 <strong>${fmtMin(s.min)}</strong> <button type="button" class="btn small ghost" data-est="${s.min}">想定時間に入れる</button>` : '';
  const w = f.who.value, l = w.startsWith('m:') ? (maskBp(w.slice(2)) ? null : memberLoad(w.slice(2))) : w ? groupLoad(w.slice(2)) : null;
  $('#whoHint').textContent = l ? `${w.startsWith('m:') ? memberName(w.slice(2)) : groupName(w.slice(2))} の今後${cfg().windowDays}勤務日の負荷 ${l.pct}%・空き ${fmtMin(Math.max(0, l.capWin - l.minWin))}${l.short ? `・すでに ${fmtDay(l.short.due)} までに ${fmtMin(l.short.min)} 不足` : ''}` : '';
}
/* ---------- タスクの画面：繰り返しの曜日と時刻 ----------
 * repState.days は 曜日→時刻。'' は「開始時刻と同じ」で、開始時刻を直すと一緒に変わる */
let repState = { days: new Map(), usual: '', from: '', skipSet: false };
const repF = () => $('#taskForm').elements;
const repOnce = () => !$('#repOnceRow').hidden && repF().repOnce.checked;
const repBase = () => repOnce() ? repState.usual : repF().dueTime.value;
const repWd = () => { const v = repF().dueDate.value; return v ? new Date(parseDateKey(v)).getDay() : -1; };
/* 開始時刻に連れて変わらないよう、いまの時刻で固定する */
function repPin(except = -1) { const b = repBase(); if (b) for (const [w, v] of repState.days) if (!v && w !== except) repState.days.set(w, b); }
function openRepeat(t, isEdit) {
  const f = repF(), { days, skip } = repeatDaysOf(t), once = isEdit ? onceUsual(t) : '', known = !days.size || days.has(repWd());
  f.repeat.value = t.repeat; f.repSkip.checked = skip; f.repOnce.checked = !!once;
  repState = { days, usual: known ? once || f.dueTime.value : '', from: isEdit ? t.repeat : '', skipSet: days.size > 0 };
  if (repState.usual) for (const [w, v] of days) if (v === repState.usual) days.set(w, '');
  renderRepeat();
}
function renderRepeat() {
  const f = repF(), weekly = f.repeat.value === 'weekly', wd = repWd(), days = repState.days;
  if (weekly && !days.size) {
    if (repState.from === 'weekday') { const off = cfg().offWeekdays || []; WEEK_ORDER.filter(w => !off.includes(w)).forEach(w => days.set(w, '')); f.repSkip.checked = repState.skipSet = true; } // 勤務日ごと → 曜日を選ぶ
    if (!days.size && wd >= 0) days.set(wd, '');
  }
  $('#repeatMore').hidden = !f.repeat.value; $('#repeatBox').hidden = !weekly;
  $('#repOnceRow').hidden = !(repState.from && f.repeat.value && repState.usual && f.dueTime.value && f.dueTime.value !== repState.usual && (!weekly || days.has(wd)));
  $('#repUsual').textContent = repState.usual;
  const base = repBase(), times = !!base && days.size > 1, box = $('#repDays'), key = [...days.keys()].sort().join() + times;
  if (box.dataset.key !== key) { // 時刻を打っている間は作り直さない（入力が途切れる）
    box.dataset.key = key;
    box.innerHTML = WEEK_ORDER.map(w => `<div class="rep-day ${days.has(w) ? 'on' : ''}"><label class="check"><input type="checkbox" data-rep-day="${w}" ${days.has(w) ? 'checked' : ''}> ${WEEKDAYS[w]}</label>${times && days.has(w) ? `<input type="time" data-rep-time="${w}" aria-label="${WEEKDAYS[w]}曜の開始時刻">` : ''}</div>`).join('');
  }
  $$('[data-rep-time]', box).forEach(i => { const w = +i.dataset.repTime, v = days.get(w) || base; if (i !== document.activeElement) i.value = v; i.classList.toggle('diff', v !== base); });
  const due = f.dueDate.value + (f.dueTime.value ? 'T' + f.dueTime.value : '');
  $('#repeatHint').textContent = !f.repeat.value ? '' : !f.dueDate.value ? '繰り返しには期限（開始日）が必要です。'
    : `${weekly && !days.has(wd) ? `この回（${fmtDue(due)}）は選んだ曜日ではないので、今回だけの日程になります。` : ''}次回は ${fmtDue(nextOccurrence({ due, ...repeatFields(due) }))}。完了すると自動で作ります。${f.state.value === 'calendar' ? 'Calendar は、完了しなくても日付が過ぎれば次回へ送ります。' : ''}`;
}
/* 日付を変えた：曜日が1つなら曜日も付いていく。時刻の違う曜日へ移したら、開始時刻をその曜日のものにする */
function repDateChanged() {
  const f = repF(), wd = repWd(), days = repState.days; if (f.repeat.value !== 'weekly' || wd < 0 || !days.size) return;
  if (!days.has(wd)) { if (days.size === 1) { const v = [...days.values()][0]; days.clear(); days.set(wd, v); } else repPin(); return; }
  const v = days.get(wd); if (!v || repOnce()) return;
  repPin(wd); days.set(wd, ''); f.dueTime.value = repState.usual = v;
}
function repDayToggled(w, on) {
  const f = repF(), days = repState.days;
  if (on) { days.set(w, ''); if (days.size === 2 && !repState.skipSet) f.repSkip.checked = true; return; }
  if (days.size === 1) { $(`[data-rep-day="${w}"]`).checked = true; toast('曜日は1つ以上選んでください'); return; }
  const once = repOnce(); days.delete(w); if (w !== repWd()) return;
  if (once) { f.dueTime.value = repState.usual; f.repOnce.checked = false; }
  let d = parseDateKey(f.dueDate.value); do d = addDays(d, 1); while (!days.has(new Date(d).getDay())); // 外した曜日の回だったので、次に選んである曜日へ動かす
  f.dueDate.value = dateKey(d); repDateChanged();
}
function repTimeChanged(w, v) {
  if (!v) return;
  if (w === repWd() && !repOnce()) { repPin(w); repState.days.set(w, ''); repF().dueTime.value = repState.usual = v; } // この回の曜日を直したら、開始日時も合わせる
  else repState.days.set(w, v === repBase() ? '' : v);
}
function repeatFields(due) {
  const f = repF(), repeat = due ? f.repeat.value : '', out = { repeat, repeatDays: '', usualTime: '' }; if (!repeat) return out;
  const b = repBase(), timed = !!f.dueTime.value, days = repState.days, skip = f.repSkip.checked;
  if (repeat === 'weekly' && days.size && (days.size > 1 || skip || !days.has(new Date(parseDateKey(due.slice(0, 10))).getDay())))
    out.repeatDays = formatRepeatDays({ days: new Map([...days].map(([w, v]) => [w, timed ? v || b : ''])), skip });
  else if (repOnce()) out.usualTime = repState.usual;
  return out;
}
function bindRepeat() {
  $('#taskForm').addEventListener('change', e => {
    const el = e.target, f = repF();
    if (el.dataset.repDay) repDayToggled(+el.dataset.repDay, el.checked);
    else if (el.dataset.repTime) repTimeChanged(+el.dataset.repTime, el.value);
    else if (el === f.repSkip) repState.skipSet = true;
    else if (el === f.dueDate) repDateChanged();
    else if (![f.repeat, f.dueTime, f.repOnce, f.state].includes(el)) return;
    within(dlg.sp, renderRepeat);
  });
}

function taskFormFields() {
  const f = $('#taskForm').elements, t = dlg.taskId ? getTask(dlg.taskId) : null;
  const date = f.dueDate.value || (f.repeat.value ? todayKey() : ''); // 繰り返しだけ選んで日付が空なら今日から
  const due = date ? date + (f.dueTime.value ? 'T' + f.dueTime.value : '') : '';
  const ik = f.issueKind.value, it = f.issueText.value.trim();
  const issue = !ik && !it ? null : t?.issue && t.issue.kind === (ik || 'その他') && t.issue.text === it ? t.issue : { kind: ik || 'その他', text: it, at: t?.issue?.at || now(), by: t?.issue?.by || me() };
  return {
    title: f.title.value.trim(), kind: f.kind.value, projectId: f.project.value.trim() ? findOrCreateProject(f.project.value) : '', category: f.category.value.trim(), ...whoOk(f, t),
    due, state: f.state.value, estimateMin: parseEstimate(f.estimate.value), estDays: Math.max(0, num(f.estDays.value)), progress: Math.min(100, Math.max(0, num(f.progress.value))),
    quants: getRows('quants'), inputs: getRows('inputs'), outputs: getRows('outputs'), issue, start: f.start.value, priority: f.priority.value, ...repeatFields(due), tags: parseTagText(f.tags.value), review: f.review.value, note: f.note.value, outside: f.outside.checked
  };
}
async function submitTask() {
  const f = $('#taskForm').elements;
  if (!f.title.value.trim()) return;
  if (f.estimate.value.trim() && !parseEstimate(f.estimate.value)) { toast('想定時間は 30m / 1.5h / 15h のように入力してください'); f.estimate.focus(); return; }
  const id = dlg.taskId, fields = taskFormFields(), today = f.today.checked, force = f.interrupt.checked;
  if (force) fields.interrupt = true;
  // 完了：印を付けたら保存の後に完了にする（数量の確認・次回の作成は ✓ と同じ）。印を外したら未完了に戻す。完了日は実際に終わった日に直せる
  const cur = id ? getTask(id) : null, done = !!cur && f.done.checked, finish = done && !cur.doneAt, dd = f.doneDate.value;
  if (done && dd > todayKey()) { toast('完了日に先の日付は入れられません'); f.doneDate.focus(); return; }
  const doneAt = dd && dd !== todayKey() ? Math.min(now(), parseDateKey(dd) + 12 * HOUR_MS) : now();
  if (cur?.doneAt && !done) fields.doneAt = 0;
  else if (cur?.doneAt && dd && dd !== bizDayKey(cur.doneAt)) fields.doneAt = doneAt;
  const save = (extra = []) => {
    const tid = id || addTask(fields).id;
    if (id) updateTask(id, fields);
    setToday(tid, today);
    extra.forEach(fn => fn(tid));
    commit(); closeDlg('taskDialog');
    if (finish) finishTask(tid, doneAt).then(() => { if (!getTask(tid)?.doneAt) toast('ほかの変更は保存しました（完了にはしていません）'); });
    else toast(id ? fields.doneAt === 0 ? '保存し、未完了に戻しました' : '保存しました' : `追加しました: ${fields.title}`);
  };
  if (!finish && needsTriage(id, fields, force)) openTriage({ taskId: id, fields, force, save }); else save();
}

/* ================= 割当の調停 =================
 * 割り込み、または割り当てると無理が出る場合に「何を止める・後回しにする・期日を見直すか」を決めてもらう */
const PREVIEW = '__new';
const unitOfFields = f => f.assigneeId && !maskBp(f.assigneeId) ? { type: 'member', id: f.assigneeId } : f.groupId ? { type: 'group', id: f.groupId } : f.assigneeId ? { type: 'member', id: f.assigneeId } : null;
const unitName = u => u.type === 'member' ? memberName(u.id) : groupName(u.id);
function tasksForUnit(u) {
  return openTasks().filter(t => u.type === 'member' ? t.assigneeId === u.id : t.groupId === u.id || inGroup(t.assigneeId, u.id));
}
const loadFor = (u, list) => u.type === 'member' ? memberLoad(u.id, list) : groupLoad(u.id, list);
const isOver = l => !!l && (!!l.short || l.pct > l.overPct);
/* しきい値を超え、かつ元より悪くなるなら true */
function worse(a, b) { return isOver(b) && (!isOver(a) || (b.short?.min || 0) > (a.short?.min || 0) + 5 || b.pct > a.pct + 2); }
function previewTask(taskId, fields) { const cur = taskId ? getTask(taskId) : null; return normEnt('task', { ...(cur || {}), ...structuredClone(fields), id: taskId || PREVIEW, m: cur?.m || { vv: {}, d: {}, x: {} } }); }
function needsTriage(taskId, fields, force) {
  const u = unitOfFields(fields);
  if (!u || fields.state === 'later') return false;
  if (force) return true;
  const list = tasksForUnit(u).filter(t => t.id !== taskId);
  return worse(loadFor(u, tasksForUnit(u)), loadFor(u, [...list, previewTask(taskId, fields)]));
}
function openTriage(ctx) { inDlg('triageForm', ctx.sp ?? dlg.sp, () => openTriageIn(ctx)); }
function openTriageIn(ctx) {
  const u = unitOfFields(ctx.fields);
  dlg.triage = { ...ctx, u, others: tasksForUnit(u).filter(t => t.id !== ctx.taskId && t.state !== 'later').sort(taskSort), acts: new Map(), task: previewTask(ctx.taskId, ctx.fields) };
  const T = dlg.triage, day = dueKey(T.task) || todayKey();
  $('#triageTitle').textContent = T.force ? '⚡ 割り込みの調整' : '割り当てると無理が出ます';
  $('#triageForm').elements.reason.value = '';
  const live = u.type === 'member' ? liveOf(u.id) : null;
  T.nowText = live?.timer ? `いま「${live.timer.label || getTask(live.timer.taskId)?.title || '作業'}」を計測中（${fmtMin((now() - live.timer.startedAt) / MIN_MS)}）` : '';
  $('#triageRows').innerHTML = T.others.length ? T.others.map(t => {
    const id = esc(t.id), next = addWorkdays(day > todayKey() ? day : todayKey(), 1), base = dueKey(t) > next ? dueKey(t) : next;
    return `<div class="tri-row" data-tri="${id}"><div class="tri-name"><strong>${esc(t.title)}</strong><div class="small muted">${[projectTitle(t.projectId), t.due ? `期限 ${fmtDue(t.due)}` : '期限なし', remainMin(t) ? `残り ${fmtMin(remainMin(t))}` : '想定時間なし', live?.timer?.taskId === t.id ? '計測中' : ''].filter(Boolean).map(esc).join('　')}</div></div>
      <div class="seg small tri-seg"><button type="button" class="active" data-tact="">そのまま</button><button type="button" data-tact="stop">止める</button><button type="button" data-tact="later">後回し</button><button type="button" data-tact="due">期日見直し</button><button type="button" data-tact="move">他の人へ</button></div>
      <div class="tri-opt"><span data-opt="later" hidden>着手 <input type="date" data-v="later" value="${next}" aria-label="着手日"></span><span data-opt="due" hidden>新しい期限 <input type="date" data-v="due" value="${addWorkdays(base, dueKey(t) > next ? 2 : 0)}" aria-label="新しい期限"></span><span data-opt="move" hidden>→ <select data-v="move" aria-label="新しい担当">${whoOptions('').replace('（担当なし）', '選択…')}</select></span></div></div>`;
  }).join('') : '<div class="empty">ほかに未完了のタスクはありません。期限や想定時間の見直し、または別の担当を検討してください</div>';
  updateTriage();
  openDlg('triageDialog');
}
function triageResult() {
  const T = dlg.triage, changes = [];
  for (const [id, act] of T.acts) {
    const row = $(`[data-tri="${CSS.escape(id)}"]`), v = $(`[data-v="${act}"]`, row)?.value || '', t = getTask(id);
    if (act === 'stop') changes.push({ id, act, patch: { state: 'later', held: { at: now(), by: me(), reason: `「${T.task.title}」を優先`, forTask: T.taskId || '' } } });
    if (act === 'later' && v) changes.push({ id, act, to: v, patch: { start: v, priority: 'low' } });
    if (act === 'due' && v) changes.push({ id, act, to: v, patch: { due: v + (t.due.length > 10 ? t.due.slice(10) : '') } });
    if (act === 'move' && v) changes.push({ id, act, to: v.slice(2), patch: whoFields(v, t) });
  }
  const list = T.others.map(t => { const c = changes.find(x => x.id === t.id); return c ? normEnt('task', { ...t, ...c.patch }) : t; })
    .filter(t => T.u.type === 'member' ? t.assigneeId === T.u.id : t.groupId === T.u.id || inGroup(t.assigneeId, T.u.id));
  const bad = changes.filter(c => c.act === 'later' && getTask(c.id).due && c.to > dueKey(getTask(c.id)));
  return { changes, after: loadFor(T.u, [...list, T.task]), bad };
}
function updateTriage() {
  const T = dlg.triage, base = loadFor(T.u, tasksForUnit(T.u)), r = triageResult();
  const all = loadFor(T.u, [...T.others, T.task]);
  const bar = (label, l) => `<div class="tri-gauge"><span>${label}</span>${gauge(l)}<span class="small ${isOver(l) ? 'danger-text' : 'muted'}">${l.short ? `⚠ ${fmtDay(l.short.due)} までに ${fmtMin(l.short.min)} 時間外になる` : isOver(l) ? '⚠ 閾値超過' : '✓ 収まる'}</span></div>`;
  $('#triageHead').innerHTML = `<p><strong>${esc(unitName(T.u))}</strong> に <strong>「${esc(T.task.title)}」</strong>（${T.task.due ? '期限 ' + esc(fmtDue(T.task.due)) : '期限なし'}・${estMinOf(T.task) ? '残り ' + fmtMin(remainMin(T.task)) : '<span class="warn-text">想定時間なし：負荷に入りません</span>'}）を割り当てます。${T.nowText ? `<br><span class="muted small">${esc(T.nowText)}</span>` : ''}</p>
    <div class="tri-gauges">${bar('いま', base)}${bar('そのまま足すと', all)}${bar('調整後', r.after)}</div><p class="muted small">代わりに何を止める・後回しにする・期日を見直すかを選んでください。調整後が収まらないまま割り当てるには、理由が必要です。</p>`;
  const reason = $('#triageForm').elements.reason.value.trim();
  const need = r.bad.length ? '後回しの着手日が期限より後です。「期日見直し」を選ぶか、日付を直してください'
    : T.acts.size > r.changes.length ? '「他の人へ」の相手や日付を選んでください'
      : !reason && isOver(r.after) ? '無理が残っています。調整を増やすか、承知で割り当てる理由を書いてください'
        : !reason && T.force && T.others.length && !r.changes.length ? '何かを調整するか、調整が不要な理由を書いてください' : '';
  $('#triageNeed').textContent = need; $('#triageOk').disabled = !!need;
  $('#triageOk').textContent = isOver(r.after) ? '無理を承知で割り当てる' : 'この内容で割り当てる';
}
function submitTriage() {
  const T = dlg.triage, r = triageResult(), reason = $('#triageForm').elements.reason.value.trim();
  const before = loadFor(T.u, tasksForUnit(T.u)).pct;
  T.save([tid => {
    for (const c of r.changes) updateTask(c.id, c.patch, reason || `「${T.task.title}」を優先`);
    createEnt('decision', { taskId: tid, memberId: T.u.type === 'member' ? T.u.id : '', groupId: T.u.type === 'group' ? T.u.id : '', by: me(), at: now(), reason, before, after: r.after.pct, overAccepted: isOver(r.after), actions: r.changes.map(c => ({ taskId: c.id, act: c.act, to: c.to || '', from: c.act === 'due' ? getTask(c.id)?.dueLog.at(-1)?.from || '' : '' })) });
  }]);
  closeDlg('triageDialog'); dlg.triage = null;
}
function gauge(l) {
  const p = l.pct, cls = isOver(l) ? 'over' : l.status === 'under' ? 'under' : 'ok';
  return `<span class="gauge ${cls}" title="今後${cfg().windowDays}勤務日：残り ${fmtMin(l.minWin)} / 稼働 ${fmtMin(l.capWin)}"><span class="gauge-track"><b style="width:${Math.min(100, p / 1.5)}%"></b><i style="left:${Math.min(100, l.overPct / 1.5)}%"></i></span><em>${p}%</em></span>`;
}

/* ================= 案件 ================= */
function openProjectDialog(id = null) { const p = id ? getProject(id) : null; inDlg('projectForm', p ? spOf(p) : scope(), () => openProjectDialogIn(id)); }
function openProjectDialogIn(id) {
  renderDatalists();
  dlg.projectId = id || null;
  const p = id ? getProject(id) : normEnt('project', { color: listEnt('project').length % 8 }); if (!p) return;
  const f = $('#projectForm').elements;
  f.title.value = p.title; f.code.value = p.code; f.formal.value = p.formal; f.due.value = p.due; f.budget.value = p.budgetMin ? p.budgetMin / 60 : ''; f.tags.value = p.tags.join(' '); f.note.value = p.note; f.archived.checked = p.archived;
  f.leader.innerHTML = '<option value="">（なし）</option>' + options(members().filter(m => !maskBp(m.id)).map(m => [m.id, m.name]), p.leaderId);
  dlg.color = p.color;
  $('#colorPick').innerHTML = Array.from({ length: 8 }, (_, i) => `<button type="button" data-color="${i}" aria-label="色${i + 1}" class="${i === p.color ? 'active' : ''}" style="background:var(--p${i})"></button>`).join('');
  $('#projectAddTaskBtn').hidden = !id; $('#projectDeleteBtn').hidden = !id || !canDelete(p);
  const ts = id ? openTasks().filter(t => t.projectId === id).sort(taskSort) : [];
  $('#projectDlgTasks').innerHTML = id ? `<h4 class="small muted">未完了タスク ${ts.length}件</h4><div class="task-list">${ts.map(t => taskCard(t, { showWho: true })).join('') || '<div class="empty">タスクがありません</div>'}</div>` : '';
  openDlg('projectDialog');
}
ACTIONS['edit-project'] = (el, id) => openProjectDialog(id || null);
function submitProject() {
  const f = $('#projectForm').elements, title = f.title.value.trim(); if (!title) return;
  const old = getProject(dlg.projectId), code = f.code.value.trim();
  const others = listEnt('project').filter(p => p.id !== dlg.projectId), dupT = others.find(p => cmpKey(p.title) === cmpKey(title)), dupC = code && others.find(p => p.code && cmpKey(p.code) === cmpKey(code));
  if (dupT || dupC) { toast(dupC ? `識別コード「${code}」は「${dupC.title}」で使われています` : `案件名（通称）「${title}」は登録済みです`); return; }
  const fields = { title, code: f.code.value.trim(), formal: f.formal.value.trim(), due: f.due.value, budgetMin: Math.round(num(f.budget.value) * 60), leaderId: f.leader.value || (old && maskBp(old.leaderId) ? old.leaderId : ''), tags: parseTagText(f.tags.value), note: f.note.value, archived: f.archived.checked, color: dlg.color };
  if (old) patchEnt('project', old.id, fields); else createEnt('project', fields);
  commit(); closeDlg('projectDialog');
}

/* ================= メンバー・グループ ================= */
function parseDaysOff(text) {
  const out = new Set(), norm = s => { const m = /(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(s); return m ? `${m[1]}-${pad(m[2])}-${pad(m[3])}` : ''; };
  for (const line of nfkc(text).split(/[\n,、]+/)) {
    const [a, b] = line.split(/[~〜～]/).map(norm); if (!a) continue;
    for (let k = a, i = 0; k <= (b || a) && i < 120; k = addDaysKey(k, 1), i++) out.add(k);
  }
  return [...out].sort();
}
function fmtDaysOff(list) {
  const out = []; let s = '', p = '';
  for (const k of [...list].sort()) { if (p && addDaysKey(p, 1) === k) { p = k; continue; } if (s) out.push(s === p ? s : `${s}～${p}`); s = p = k; }
  if (s) out.push(s === p ? s : `${s}～${p}`);
  return out.join('\n');
}
function openMemberDialog(id = null) { const m = id ? getMember(id) : null; inDlg('memberForm', m ? spOf(m) : scope(), () => openMemberDialogIn(id)); }
function openMemberDialogIn(id) {
  renderDatalists();
  dlg.memberId = id || null;
  const m = id ? getMember(id) : normEnt('member', {}); if (!m) return;
  const f = $('#memberForm').elements, c = cfg();
  $('#memberDlgTitle').textContent = id ? `${memberNo(m)} ${m.name}` : `メンバーを登録（番号は自動：M${String(nextMemberNo()).padStart(3, '0')}）`;
  f.name.value = m.name; f.role.value = m.role; f.mainWork.value = m.mainWork; f.certs.value = m.certs.join('、'); f.note.value = m.note; f.from.value = id ? spanFrom(m) : ''; f.to.value = id && spanTo(m) !== MAX_DAY ? spanTo(m) : '';
  f.teamPct.value = teamPctOf(m) === 100 ? '' : teamPctOf(m); f.cap.value = m.capMin ? m.capMin / 60 : ''; f.cap.placeholder = c.baseMinutes / 60; f.overPct.value = m.overPct || ''; f.overPct.placeholder = c.overPct; f.underPct.value = m.underPct || ''; f.underPct.placeholder = c.underPct;
  f.daysOff.value = fmtDaysOff(m.daysOff.filter(k => k >= addDaysKey(todayKey(), -31)));
  $('#memberGroups').innerHTML = allGroups().filter(g => activeOn(g) || m.groups.includes(g.id)).map(g => `<label class="check chip"><input type="checkbox" value="${esc(g.id)}" ${m.groups.includes(g.id) ? 'checked' : ''}>${esc(g.name)}</label>`).join('') || '<span class="muted">グループが未登録です（チーム › メンバー で登録できます）</span>';
  setRows('skills', m.skills);
  $('#memberDeleteBtn').hidden = !id || isMe(id) || !canDelete(m);
  openDlg('memberDialog');
}
ACTIONS['edit-member'] = (el, id) => openMemberDialog(id || null);
function submitMember() {
  const f = $('#memberForm').elements, name = f.name.value.trim(); if (!name) return;
  const old = getMember(dlg.memberId);
  const dup = listEnt('member').find(m => m.id !== dlg.memberId && cmpKey(m.name) === cmpKey(name));
  if (dup && !confirm(`同じ名前の「${memberNo(dup)} ${dup.name}」が登録済みです${activeOn(dup) ? '' : '（退場済み）'}。\n同姓の別の人として、もう1人登録しますか？\n（同じ人なら「キャンセル」して、その人を開いて直してください）`)) return;
  const fields = { name, role: f.role.value, groups: $$('#memberGroups input:checked').map(i => i.value), mainWork: f.mainWork.value.trim(), skills: getRows('skills'), certs: f.certs.value.split(/[\n、,]+/).map(s => s.trim()).filter(Boolean), capMin: Math.round(num(f.cap.value) * 60), teamPct: f.teamPct.value === '' ? 100 : Math.min(100, Math.max(0, num(f.teamPct.value, 100))), overPct: num(f.overPct.value), underPct: num(f.underPct.value),
    daysOff: [...(old?.daysOff || []).filter(k => k < addDaysKey(todayKey(), -31)), ...parseDaysOff(f.daysOff.value)], note: f.note.value, from: f.from.value || (old ? spanFrom(old) : todayKey()), to: f.to.value || MAX_DAY, active: true };
  if (old) patchEnt('member', old.id, fields); else createEnt('member', { ...fields, no: nextMemberNo(), createdBy: me() });
  commit(); closeDlg('memberDialog');
}
function openGroupDialog(id = null) { const g = id ? getGroup(id) : null; inDlg('groupForm', g ? spOf(g) : scope(), () => openGroupDialogIn(id)); }
function openGroupDialogIn(id) {
  dlg.groupId = id || null;
  const g = id ? getGroup(id) : normEnt('group', {}); if (!g) return;
  const f = $('#groupForm').elements; f.name.value = g.name; f.kind.value = g.kind; f.note.value = g.note; f.from.value = id ? spanFrom(g) : ''; f.to.value = id && spanTo(g) !== MAX_DAY ? spanTo(g) : '';
  $('#groupDeleteBtn').hidden = !id || !canDelete(g);
  openDlg('groupDialog');
}
ACTIONS['edit-group'] = (el, id) => openGroupDialog(id || null);
function submitGroup() {
  const f = $('#groupForm').elements, name = f.name.value.trim(); if (!name) return;
  const dupG = allGroups().find(g => g.id !== dlg.groupId && cmpKey(g.name) === cmpKey(name));
  if (dupG) { toast(`「${dupG.name}」は登録済みです（所属の名前は重ねられません）`); return; }
  const fields = { name, kind: f.kind.value, note: f.note.value, from: f.from.value || (dlg.groupId ? spanFrom(getGroup(dlg.groupId)) : todayKey()), to: f.to.value || MAX_DAY };
  if (dlg.groupId) patchEnt('group', dlg.groupId, fields); else createEnt('group', fields);
  commit(); closeDlg('groupDialog');
}

/* ================= 記録 ================= */
function openRecordDialog(id = null, defaults = {}) {
  const r = id ? getRecord(id) : null, mid = defaults.memberId; if (id && !r) return;
  inDlg('recordForm', r ? spOf(r) : mid && !isMe(mid) ? spMember(mid) : mainSid(), () => openRecordDialogIn(id, defaults));
}
function openRecordDialogIn(id, defaults) {
  renderDatalists();
  const r = id ? getRecord(id) : { taskId: '', levels: [], tags: [], startedAt: now() - HOUR_MS, endedAt: now(), note: '', memberId: me(), ...defaults };
  if (!r) return;
  if (id ? !canEditRecord(r) : (!isMe(r.memberId) && !canProxyFor(r.memberId))) { toast(isOutsideRec(r) ? 'チーム外タスクの記録は、本人だけが直せます' : '他の人の記録は、本人（または代理できるサブリーダー以上・同じ会社のBP責任者）だけが直せます'); return; }
  dlg.recordId = id; const mid = dlg.recMember = r.memberId || me(), isProxy = !isMe(mid), tn = t => !isProxy && isMulti() ? `［${teamName(spOf(t))}］` : '';
  const f = $('#recordForm').elements;
  f.taskId.innerHTML = '<option value="">（未割当）</option>' + recTaskGroups(mid, r.taskId).map(([label, ts]) => `<optgroup label="${esc(label)}">${options(ts.map(t => [t.id, `${tn(t)}${projectTitle(t.projectId) ? projectTitle(t.projectId) + ' › ' : ''}${taskTitle(t)}${label.startsWith('ほか') ? `（${assigneeLabel(t)}）` : ''}`]), r.taskId)}</optgroup>`).join('');
  f.label.value = getTask(r.taskId) ? '' : r.levels.filter(Boolean).join(' › '); f.tags.value = r.tags.join(' ');
  f.date.value = dateKey(r.startedAt); f.start.value = toTimeInput(r.startedAt); f.end.value = toTimeInput(r.endedAt); f.note.value = r.note;
  $('#recordDlgTitle').textContent = (id ? '記録を編集' : '記録を手入力') + (isProxy ? `（代理：${memberName(mid)}さんの分）` : ''); $('#recordDeleteBtn').hidden = !id;
  dlg.recQty = r.qty || {}; $('#recQty').innerHTML = recQtyHtml(r.taskId, dlg.recQty);
  updateRecDur(); openDlg('recordDialog');
}
ACTIONS['edit-record'] = (el, id) => { if (id !== '__running') openRecordDialog(id); };
ACTIONS['new-record'] = el => openRecordDialog(null, el?.dataset?.member ? { memberId: el.dataset.member } : {});
function recFormTimes() {
  const f = $('#recordForm').elements, s = new Date(`${f.date.value}T${f.start.value}`).getTime(); let e = new Date(`${f.date.value}T${f.end.value}`).getTime();
  if (e <= s) e = addDays(e, 1);
  return [s, e];
}
function updateRecDur() { const tid = $('#recordForm').elements.taskId.value; if ($('#recQty').dataset.tid !== tid) { $('#recQty').innerHTML = recQtyHtml(tid, dlg.recQty || {}); $('#recQty').dataset.tid = tid; } const [s, e] = recFormTimes(); $('#recDurOut').textContent = Number.isFinite(e - s) ? `= ${fmtMin((e - s) / MIN_MS)}` : ''; $('#recLabelField').hidden = !!$('#recordForm').elements.taskId.value; }
function submitRecord() {
  const f = $('#recordForm').elements, [s, e] = recFormTimes(); if (!Number.isFinite(e - s)) return;
  const fields = { taskId: f.taskId.value, levels: f.taskId.value ? [] : [f.label.value.trim() || QUICK_LEVEL], tags: parseTagText(f.tags.value), startedAt: s, endedAt: e, note: f.note.value, qty: readQty($('#recQty')) };
  const mid = dlg.recMember || me(), proxyBy = isMe(mid) ? '' : me();
  if (dlg.recordId) { const old = getRecord(dlg.recordId); store.onRecordChange?.(old); updateRecord(dlg.recordId, { ...fields, proxyBy: proxyBy || old.proxyBy }); } else putRecord({ ...fields, memberId: mid, source: proxyBy ? 'proxy' : 'manual', proxyBy });
  if (proxyBy) toast(`${memberName(mid)}さんの記録を代理で保存しました`);
  commit(); closeDlg('recordDialog');
}

/* ================= タスク選択 ================= */
let pickCtx = null;
function pickTask(ctx) {
  pickCtx = ctx;
  $('#pickTitle').textContent = ctx.title;
  $('#pickSub').innerHTML = esc(ctx.sub || '') + (ctx.extra ? ` <button type="button" class="btn ghost small" id="pickExtra">${esc(ctx.extra.label)}</button>` : '');
  if (ctx.extra) $('#pickExtra').onclick = () => { closeDlg('pickDialog'); ctx.extra.fn(); };
  $('#pickSearch').value = ''; renderPickList(); openDlg('pickDialog'); setTimeout(() => $('#pickSearch').focus(), 30);
}
function renderPickList() {
  const q = $('#pickSearch').value.trim(), k = cmpKey(q);
  const match = t => t && !t.doneAt && (!k || cmpKey([t.title, t.category, t.kind, projectTitle(t.projectId), ...t.tags].join(' ')).includes(k));
  const open = allOpenTasks(), mine = open.filter(t => isMine(t) || isMyGroupTask(t));
  const recent = [...new Set(recsOfMember('*').slice().sort((a, b) => b.startedAt - a.startedAt).slice(0, 60).map(r => r.taskId))].slice(0, 8).map(getTask);
  const sections = [['最近の記録', recent.filter(match)], ['Today', mine.filter(t => isToday(t) && match(t))], ['Next', mine.filter(t => t.state === 'next' && match(t))], ['自分のその他', mine.filter(match)], ['チームのタスク', k ? open.filter(match) : []]];
  const seen = new Set(); let html = '';
  for (const [label, list] of sections) {
    const items = list.filter(t => !seen.has(t.id)).slice(0, 15); items.forEach(t => seen.add(t.id));
    if (items.length) html += `<h4>${label}</h4>` + items.map(t => `<button type="button" data-pick="${esc(t.id)}" style="--pc:${projColor(t.projectId)}">${esc(t.title)}<small>${esc([isMulti() && teamName(spOf(t)), projectTitle(t.projectId), t.category, isMine(t) ? '' : assigneeLabel(t)].filter(Boolean).join(' › '))}</small></button>`).join('');
  }
  $('#pickList').innerHTML = html + (q ? `<button type="button" class="pick-new" data-pick-new>＋ 新しいタスク「${esc(q)}」を作って割り当て<small>${isMulti() ? `${esc(teamName(mainSid()))} に作ります　` : ''}@案件 #タグ %大分類 も使えます</small></button>` : '') || '<div class="empty">タスクがありません。上に名前を入力すると新規作成できます</div>';
}
function choosePick(id) { const c = pickCtx; pickCtx = null; closeDlg('pickDialog'); c?.onPick(id); }

/* ================= 汎用の入力 ================= */
let promptResolve = null;
function promptDialog({ title, text = '', fields = [], ok = 'OK', alt = '' }) {
  $('#promptTitle').textContent = title;
  $('#promptText').innerHTML = esc(text).replace(/\n/g, '<br>'); $('#promptText').hidden = !text;
  $('#promptFields').innerHTML = fields.map(f => `<label class="field">${esc(f.label || '')}${f.options ? `<select name="${f.name}">${options(f.options.map(o => [o, o]), f.value)}</select>` : `<input name="${f.name}" type="${f.type || 'text'}" ${f.type === 'number' ? 'step="any" min="0"' : ''} value="${esc(f.value ?? '')}" placeholder="${esc(f.placeholder || '')}" autocomplete="off">`}</label>`).join('');
  $('#promptOk').textContent = ok; $('#promptAlt').hidden = !alt; $('#promptAlt').textContent = alt;
  openDlg('promptDialog');
  return new Promise(res => { promptResolve = res; });
}
function settlePrompt(v) { const r = promptResolve; promptResolve = null; r?.(v); }

/* ================= 結線 ================= */
function bindDialogs() {
  document.addEventListener('click', e => { const c = e.target.closest('[data-close]'); if (c) c.closest('dialog').close(); });
  const submit = (id, fn) => $('#' + id).addEventListener('submit', e => { e.preventDefault(); if (e.target.classList.contains('ro')) { toast(RO_MSG); return; } fn(); });
  submit('taskForm', submitTask); submit('triageForm', submitTriage); submit('projectForm', submitProject); submit('memberForm', submitMember); submit('groupForm', submitGroup); submit('recordForm', submitRecord);
  // 行
  document.addEventListener('click', e => {
    const add = e.target.closest('[data-row-add]'), del = e.target.closest('[data-row-del]'), open = e.target.closest('[data-row-open]'), est = e.target.closest('[data-est]');
    if (add) addRow(add.dataset.rowAdd).querySelector('input').focus();
    if (del) { del.closest('.edit-row').remove(); updateTaskHints(); }
    if (open) { const v = $('[data-f="value"]', open.closest('.edit-row')).value.trim(); if (/^https?:\/\//i.test(v)) window.open(v, '_blank', 'noopener'); else if (v) copyText(v); }
    if (est) { $('#taskForm').elements.estimate.value = estText(+est.dataset.est); }
  });
  $('#taskForm').addEventListener('input', e => {
    const f = $('#taskForm').elements;
    if (e.target === f.kind) dlg.kindPicked = true; else if (e.target === f.project) followProjectKind();
  });
  $('#taskForm').addEventListener('change', e => {
    const f = $('#taskForm').elements; if (e.target === f.team) { changeTaskTeam(spFrom(f.team.value)); return; } // 繰り返しは日付が無いと保存できないので、空なら今日を入れる
    if (e.target === f.repeat && f.repeat.value && !f.dueDate.value) { f.dueDate.value = todayKey(); toast(`繰り返しには${f.state.value === 'calendar' ? '開始日' : '期限'}が要るので、今日を入れました`); }
    if (e.target === f.done) { $('#doneDateField').hidden = !f.done.checked; if (f.done.checked && !f.doneDate.value) f.doneDate.value = todayKey(); }
    updateTaskHints(); updateTaskSums(); placeCalFields();
  });
  bindRepeat();

  $('#taskCopyBtn').onclick = e => ACTIONS['copy-task'](e.target, dlg.taskId);
  $('#taskSplitBtn').onclick = e => ACTIONS['split-task'](e.target, dlg.taskId);
  $('#taskDeleteBtn').onclick = () => { const t = getTask(dlg.taskId); if (t && confirm(`「${t.title}」を削除しますか？（実績の時間は残ります）`)) { removeEnt('task', t.id); if (store.timer.taskId === t.id) { store.timer.levels = levelsForTask(t); store.timer.taskId = ''; saveTimer(); } commit(); closeDlg('taskDialog'); undoDelete('task', t.id, t.title); } };
  // 調停
  $('#triageRows').addEventListener('click', e => {
    const b = e.target.closest('[data-tact]'); if (!b) return;
    const row = b.closest('[data-tri]'), act = b.dataset.tact;
    $$('[data-tact]', row).forEach(x => x.classList.toggle('active', x === b));
    $$('[data-opt]', row).forEach(x => { x.hidden = x.dataset.opt !== act; });
    if (act) dlg.triage.acts.set(row.dataset.tri, act); else dlg.triage.acts.delete(row.dataset.tri);
    updateTriage();
  });
  $('#triageForm').addEventListener('input', () => updateTriage());
  // 案件
  $('#colorPick').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { dlg.color = +b.dataset.color; $$('#colorPick button').forEach(x => x.classList.toggle('active', x === b)); } });
  $('#projectDeleteBtn').onclick = () => { const p = getProject(dlg.projectId); if (p && confirm(`案件「${p.title}」を削除しますか？（タスクと実績は残り、案件なしになります）`)) { removeEnt('project', p.id); commit(); closeDlg('projectDialog'); undoDelete('project', p.id, p.title); } };
  $('#projectAddTaskBtn').onclick = () => { const projectId = dlg.projectId, sp = dlg.sp; closeDlg('projectDialog'); openTaskDialog(null, { projectId }, sp); };
  $('#memberDeleteBtn').onclick = () => { const m = getMember(dlg.memberId); if (m && confirm(`${m.name} を削除しますか？\n実績は残ります。チームを離れる場合は、削除せず「退場日」を入れることをおすすめします。`)) { removeEnt('member', m.id); commit(); closeDlg('memberDialog'); undoDelete('member', m.id, m.name); } };
  $('#groupDeleteBtn').onclick = () => { const g = getGroup(dlg.groupId); if (g && confirm(`「${g.name}」を削除しますか？`)) { removeEnt('group', g.id); commit(); closeDlg('groupDialog'); undoDelete('group', g.id, g.name); } };
  $('#recordForm').addEventListener('input', updateRecDur);
  $('#recordDeleteBtn').onclick = () => { if (confirm('この記録を削除しますか？')) { deleteRecord(dlg.recordId); commit(); closeDlg('recordDialog'); } };
  // 選択
  $('#pickSearch').oninput = renderPickList;
  $('#pickSearch').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ($('#pickList [data-pick]') || $('#pickList [data-pick-new]'))?.click(); } });
  $('#pickList').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-pick-new')) { const t = within(mainSid(), () => { const c = parseCapture($('#pickSearch').value); return addTask({ ...c.fields, title: c.fields.title || $('#pickSearch').value.trim() }); }); commit(); choosePick(t.id); }
    else choosePick(b.dataset.pick);
  });
  // 汎用
  $('#promptForm').addEventListener('submit', e => { e.preventDefault(); const data = {}; $$('#promptFields [name]').forEach(i => { data[i.name] = i.value; }); settlePrompt(data); closeDlg('promptDialog'); });
  $('#promptAlt').onclick = () => { settlePrompt('alt'); closeDlg('promptDialog'); };
  // close は描画に合わせて遅れて届く。続けて次の入力を開いていたら、そちらを取り消さない
  $('#promptDialog').addEventListener('close', () => { if (!$('#promptDialog').open) settlePrompt(null); });
}
async function copyText(v) { try { await navigator.clipboard.writeText(v); toast('コピーしました'); } catch { toast('コピーできませんでした'); } }

/* 削除の取り消し（削除は「消した」という印なので、後からでも戻せる。サブリーダー以上は チーム › 履歴 の「削除したもの」からも戻せる） */
function undoDelete(type, id, name) { toast(`「${name}」を削除しました`, { label: '元に戻す', fn: () => { restoreEnt(type, id); commit(); } }, 8000); }

/* ---------- タスク画面の折り畳み ----------
 * 最初に見えるのは タスク名・状態・期限・担当 だけ。ほかの欄は毎回すべて折り畳み、見出しに中身の要約を出す */
function openTaskSections() { $$('#taskForm .dlg-sec').forEach(d => { d.open = false; }); }
function updateTaskSums() {
  const f = $('#taskForm').elements, t = dlg.taskId ? getTask(dlg.taskId) : null;
  const qs = getRows('quants').filter(q => q.unit), ins = getRows('inputs').length, outs = getRows('outputs').length;
  const j = a => a.filter(Boolean).join('・');
  $('#sumWork').textContent = j([qs.map(q => `${t ? fmtQty(num(q.done) || qtyCum(t, q)) + '/' : ''}${fmtQty(num(q.plan))}${q.unit}`).join(' '), ins && `インプット ${ins}`, outs && `アウトプット ${outs}`]);
  $('#sumPlan').textContent = j([f.project.value.trim(), f.category.value.trim(), f.estimate.value.trim() && '想定 ' + f.estimate.value.trim(), num(f.progress.value) ? `進捗 ${num(f.progress.value)}%` : '']);
  $('#sumIssue').textContent = f.issueKind.value || f.issueText.value.trim() ? j([f.issueKind.value, f.issueText.value.trim()]) : 'なし';
  $('#sumMore').textContent = j([f.today.checked && '今日やる', f.outside.checked && 'チーム外', f.groupOk.checked && 'グループ宛て', f.priority.value === 'high' && '優先 高', f.repeat.value && '繰り返し', f.tags.value.trim() && '#' + f.tags.value.trim().split(/\s+/).join(' #'), f.note.value.trim() && 'メモあり']);
}

/* ---------- 記録ごとの数量 ---------- */
function recQtyHtml(taskId, qty = {}) {
  const t = getTask(taskId), qs = t ? t.quants.filter(q => q.unit) : [];
  return qs.length ? `<fieldset class="box"><legend>この記録でこなした数量（任意）</legend><div class="grid-3">${qs.map(q => `<label class="field">${esc(q.unit)} <small class="muted">予定 ${esc(fmtQty(num(q.plan)))}・累計 ${esc(fmtQty(qtyCum(t, q)))}</small><input type="number" min="0" step="any" data-qty="${esc(q.id)}" value="${esc(qty[q.id] || '')}"></label>`).join('')}</div></fieldset>` : '';
}
const readQty = root => Object.fromEntries($$('[data-qty]', root).map(i => [i.dataset.qty, num(i.value)]).filter(([, v]) => v > 0));
/* 記録を止めた後に「今回こなした数」を聞く（入れなくてもよい） */
async function askRecordQty(rec) {
  const t = rec && getTask(rec.taskId), qs = t ? t.quants.filter(q => q.unit) : [];
  if (!qs.length || t.doneAt) return;
  const r = await promptDialog({ title: '今回こなした数量', text: `「${t.title}」${fmtDur(rec.durationSec)} の記録です。こなした数を入れると、実績に累計されます（空欄のままでも構いません）。`,
    fields: qs.map((q, i) => ({ name: 'q' + i, label: `${q.unit}（予定 ${fmtQty(num(q.plan))}・これまで ${fmtQty(qtyCum(t, q))}）`, type: 'number', value: '' })), ok: '記録する', alt: '入れない' });
  if (!r || r === 'alt') return;
  const qty = Object.fromEntries(qs.map((q, i) => [q.id, num(r['q' + i])]).filter(([, v]) => v > 0));
  if (Object.keys(qty).length) { updateRecord(rec.id, { qty }); commit(); toast('数量を記録しました'); }
}

/* Calendar（日時固定）のときは「期限」を「開始日時」と呼び、繰り返しを上に出す（折り畳みの中に隠さない） */
function placeCalFields() {
  $('#okGroupField').hidden = !$('#taskForm').elements.groupOk.checked;
  const cal = $('#taskForm').elements.state.value === 'calendar', rf = $('#repeatField');
  $('#dueLbl').textContent = cal ? '開始日時' : '期限';
  $('#repeatLbl').textContent = cal ? '繰り返し' : '繰り返し（期限から）';
  const to = cal ? $('#taskTopGrid') : $('#taskMoreGrid');
  if (rf.parentElement !== to) { if (cal) to.appendChild(rf); else to.insertBefore(rf, to.children[2] || null); rf.after($('#repeatMore')); }
}
