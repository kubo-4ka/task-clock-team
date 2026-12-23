'use strict';
/* 通知：画面内メッセージ＋OS通知（許可時）。アプリを開いている間だけ動作 */

/* その業務日の勤務状況 */
function workSession(recs = null) {
  const s = store.settings, key = todayKey(), d0 = bizDayStartOfKey(key);
  const list = (recs || recordsInRange(d0, d0 + DAY_MS - 1, { member: '*' })).slice().sort((a, b) => a.startedAt - b.startedAt);
  let planned = null;
  if (eachMine(x => getMember(x.me) ? memberCapOn(getMember(x.me), key) : 0).some(v => v > 0)) { planned = parseDateKey(key) + minutesFromHHMM(s.workStart, 540) * MIN_MS; if (planned < d0) planned += DAY_MS; }
  const fixed = s.workStartMode === 'fixed' ? planned : null, first = list.length ? list[0].startedAt : null;
  const start = fixed != null ? Math.min(fixed, first ?? Infinity) : first;
  const lastEnd = list.length ? Math.max(...list.map(r => r.endedAt)) : null;
  const closed = s.closedDay === key, idleLimit = Math.max(1, num(s.sessionIdleHours, 3)) * HOUR_MS;
  return { key, start, planned, lastEnd, closed, idleLimit, list, open: start != null && !closed && now() >= start && now() - (lastEnd ?? start) <= idleLimit };
}
function sessionGaps(ws) {
  const min = num(store.settings.gapMinMinutes, 10) * MIN_MS, gaps = [];
  if (ws.start == null) return gaps;
  let cur = ws.start;
  for (const r of ws.list) { if (r.startedAt - cur >= min) gaps.push([cur, r.startedAt]); cur = Math.max(cur, r.endedAt); }
  if (!store.timer.running && ws.open && now() - cur >= min) gaps.push([cur, now()]);
  return gaps;
}
async function osNotify(title, body, tag) {
  const s = store.settings;
  if (!s.osNotify || !('Notification' in window) || Notification.permission !== 'granted') return;
  if (!(document.hidden || !document.hasFocus() || s.osNotifyAlways)) return;
  const opt = { body, tag, icon: 'icons/icon-team-192.png', renotify: true };
  try { const reg = await navigator.serviceWorker?.getRegistration(); if (reg) await reg.showNotification(title, opt); else new Notification(title, opt); } catch { /* 出せなくても動作に支障なし */ }
}
function notifyUser(title, body, { tag = 'tct', action = null } = {}) { toast(`${title}${body ? ' — ' + body : ''}`, action, 9000); osNotify(title, body, tag); }
const goAct = (team, cat = '', sid = viewSid()) => ({ label: '見る', fn: () => { setViewTeam(sid); ui.teamTab = team; ui.issueCat = cat; setView('team'); } });
const allConflicts = () => eachMine(listConflicts);

/* 他の人の更新を取り込んだ直後 */
let _lastNoticeKeys = null, _lastConflicts = 0;
function primeNotices() { _lastNoticeKeys = new Set(myNotices().map(n => n.k)); _lastConflicts = allConflicts().length; }
function onPulled(n, first, sid) {
  const ns = myNotices(), fresh = _lastNoticeKeys ? ns.filter(x => !_lastNoticeKeys.has(x.k)) : [], cf = allConflicts().length;
  if (fresh.length) notifyUser(fresh.length === 1 ? 'チームからのお知らせ' : `チームからのお知らせ ${fresh.length}件`, fresh[0].text, { tag: 'assign', action: { label: '見る', fn: () => setView('home') } });
  else if (cf > _lastConflicts) notifyUser(`更新の競合が ${cf}件 あります`, 'どちらを採用するか選んでください', { tag: 'conflict', action: goAct('conflicts', '', sid) });
  else if (!first && n) toast(`${isMulti() ? teamName(sid) : 'チーム'}の更新を取り込みました（${n}件）`, null, 2000);
  _lastNoticeKeys = new Set(ns.map(x => x.k)); _lastConflicts = cf;
}
function onLivePulled() { if (ui.view === 'team') renderTeam(); }

function checkNotifications() {
  if (!hasMe()) return;
  const s = store.settings, mk = s.notifyMarks, t = now(); let changed = false;

  // 1) 計測中の経過・想定時間の超過
  if (store.timer.running) {
    const task = getTask(store.timer.taskId), runMin = num(s.runNotifyMin), k = runMin ? Math.floor(timerElapsedSec() / (runMin * 60)) : 0, key = store.timer.startedAt + ':' + k;
    const est = task ? estMinOf(task) * 60 : 0, act = task ? taskActualSec(task.id) : 0;
    const overKey = task && `${task.id}:${est}`;
    if (est && act >= est && mk.over !== overKey && act - timerElapsedSec() < est) {
      mk.over = overKey; changed = true;
      notifyUser(`「${task.title}」が想定時間を超えました`, `想定 ${fmtMin(est / 60)}`, { tag: 'over', action: { label: '見直す', fn: () => openTaskDialog(task.id) } });
    } else if (k >= 1 && mk.run !== key) {
      mk.run = key; changed = true;
      notifyUser(`「${timerName()}」が ${fmtMin(k * runMin)} 経過`, est ? `想定 ${fmtMin(est / 60)} / 累計 ${fmtDur(act)}` : '', { tag: 'run', action: { label: '■ 停止', fn: () => doStop() } });
    }
  }
  // 2) 勤務中なのに計測していない
  const idleMin = num(s.idleNotifyMin);
  if (!store.timer.running && idleMin > 0) {
    const ws = workSession(), before = ws.start == null && ws.planned != null && !ws.closed && t >= ws.planned && t - ws.planned <= ws.idleLimit;
    if (ws.open || before) {
      const since = ws.lastEnd ?? ws.start ?? ws.planned, n = Math.floor((t - since) / (idleMin * MIN_MS)), key = since + ':' + n;
      if (n >= 1 && mk.idle !== key) { mk.idle = key; changed = true; notifyUser(`計測なしで ${fmtMin(n * idleMin)} 経過`, `${fmtTime(since)} 以降の作業が未記録です`, { tag: 'idle', action: { label: 'タスクを選んで開始', fn: () => pickTask({ title: '計測を開始', sub: '今している作業を選んでください', onPick: id => startForTask(id) }) } }); }
    }
  }
  // 3) 日時つきの予定の事前通知
  const lead = num(s.remindBeforeMin);
  if (lead > 0) {
    mk.reminded = Array.isArray(mk.reminded) ? mk.reminded : [];
    for (const task of allOpenTasks()) {
      if (!isMine(task) || task.due.length <= 10) continue;
      const at = parseLocalDateTime(task.due), stage = t > at + 10 * MIN_MS ? '' : t >= at ? 'start' : t >= at - lead * MIN_MS ? 'pre' : '', key = `${task.id}:${task.due}:${stage}`;
      if (!stage || mk.reminded.includes(key)) continue;
      mk.reminded.push(key); changed = true;
      notifyUser(stage === 'pre' ? `${task.title} の ${Math.round((at - t) / MIN_MS)}分前です` : `${task.title} の時刻です`, fmtTime(at), { tag: key, action: { label: '▶ 計測開始', fn: () => startForTask(task.id) } });
    }
    mk.reminded = mk.reminded.slice(-200);
  }
  // 4) 新しく起きた緊急の問題。管理者はチーム全体、メンバーは自分の分
  if (s.alertEnabled) {
    const own = myAlerts(), list = eachMine(x => isManager() ? visibleAlerts() : own.filter(a => a.sp === x.sid)).filter(a => a.sev === 'critical' && !isSnoozed(a)), ids = list.map(a => a.id);
    const fresh = Array.isArray(s.knownAlerts) ? list.filter(a => !s.knownAlerts.includes(a.id)) : [];
    if (CRDT.key(ids) !== CRDT.key(s.knownAlerts)) { s.knownAlerts = ids; changed = true; }
    if (fresh.length) { s.lastAlertAt = t; changed = true; notifyUser(`新しい問題 ${fresh.length}件`, fresh.slice(0, 3).map(a => `${a.title}：${a.label}`).join(' / '), { tag: 'alert', action: goAct('issues', '', fresh[0].sp) }); }
    else if (t - num(s.lastAlertAt) >= num(s.alertIntervalMinutes, 120) * MIN_MS) { s.lastAlertAt = t; changed = true; if (list.length) notifyUser(`対応が必要な問題 ${list.length}件`, list.slice(0, 3).map(a => `${a.title}：${a.label}`).join(' / '), { tag: 'alert', action: goAct('issues', '', list[0].sp) }); }
  }
  if (changed) saveSettings();
}
