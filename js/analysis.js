'use strict';
/* 分析：残り時間・負荷・時間外不可避・問題検出・生産性・案件の状況 */

/* ---------- 残り時間 ---------- */
/* 想定時間がなければ「想定日数 × 1日の稼働」を想定時間とみなす */
function estMinOf(t) { return t.estimateMin || Math.round(t.estDays * cfgOf(t).baseMinutes); }
/* 進捗(%)を入れていればそれを優先し、なければ 想定 − 実績 */
function remainMin(t) {
  if (t.doneAt) return 0;
  const est = estMinOf(t); if (!est) return 0;
  return Math.round(t.progress > 0 ? est * (1 - Math.min(100, t.progress) / 100) : Math.max(0, est - taskActualSec(t.id) / 60));
}
const dueKey = t => t.due ? t.due.slice(0, 10) : '';
function isOverdue(t) {
  if (t.doneAt || !t.due) return false;
  if (t.state === 'calendar') return dueKey(t) < todayKey(); // 予定は開始日時なので、その日のうちは超過にしない（翌日以降は完了忘れ）
  return t.due.length > 10 ? parseLocalDateTime(t.due) < now() : t.due < todayKey();
}
/* from～to の勤務日数（両端を含む） */
function workdaysBetween(from, to, isOn = isWorkday) {
  let n = 0;
  for (let k = from, i = 0; k <= to && i < 400; k = addDaysKey(k, 1), i++) if (isOn(k)) n++;
  return n;
}
/* 放置・未割当などの経過日数。暦日か勤務日かはチームの設定による（勤務日は起点の日を0日目とし、翌日以降の勤務日だけ数える） */
const AGE_MODES = { calendar: '暦日（土日祝も数える）', work: '勤務日（休日を数えない）' };
const ageUnit = () => cfg().ageMode === 'work' ? '勤務日' : '日';
function ageDays(fromTs) {
  if (cfg().ageMode !== 'work') return daysBetween(fromTs);
  const from = dateKey(fromTs), today = todayKey();
  return memo('age:' + from + ':' + today, () => {
    let n = 0;
    for (let k = today, i = 0; k > from && i < 4000; k = addDaysKey(k, -1), i++) if (isWorkday(k)) n++;
    return n;
  });
}
function addWorkdays(key, n) {
  let k = key, guard = 0;
  while (n > 0 && guard++ < 800) { k = addDaysKey(k, 1); if (isWorkday(k)) n--; }
  return k;
}
/* 自分の次の勤務日（休日と自分の休暇を飛ばす） */
function myNextWorkKey(key = todayKey()) {
  const off = myTeams().flatMap(t => getMember(t.me)?.daysOff || []); let k = key;
  for (let i = 0; i < 90; i++) { k = addDaysKey(k, 1); if (isWorkday(k) && !off.includes(k)) break; }
  return k;
}

/* ---------- 負荷 ---------- */
/* ts: 未完了タスク / capOn(日付): その日の稼働(分) / usedToday: 今日すでに使った分
 * 1) 各タスクの残りを「着手予定～期限」の勤務日に均等に割り付けて日ごとの負荷を出す
 * 2) 期限の早い順に積み上げ、「その日までに必要な時間 > その日までの稼働」なら時間外は避けられない */
function computeLoad(ts, capOn, usedToday, { horizon = 15, windowDays = cfg().windowDays } = {}) {
  const today = todayKey();
  const active = ts.filter(t => !t.doneAt && t.state !== 'later');
  const days = [];
  for (let k = today, i = 0; days.length < Math.max(horizon, windowDays) && i < 120; k = addDaysKey(k, 1), i++) {
    const cap = k === today ? Math.max(0, capOn(k) - usedToday) : capOn(k);
    if (capOn(k) > 0) days.push({ key: k, cap, fullCap: capOn(k), min: 0, tasks: [] });
  }
  let unscheduled = 0, noEst = 0, noEstAny = 0, noDue = 0;
  const dated = [];
  for (const t of active) {
    const est = estMinOf(t);
    if (!est) { noEstAny++; if (t.state !== 'calendar') noEst++; } // 件数は直してほしいものだけ（予定は除く）。「手が空いている」の判定では予定も見る
    if (!t.due) noDue++;
    const rem = remainMin(t); if (!rem) continue;
    let end = dueKey(t);
    if (!end && t.start && t.estDays) end = addWorkdays(t.start, Math.max(0, Math.ceil(t.estDays) - 1));
    if (!end) { unscheduled += rem; continue; }
    dated.push({ t, rem, end });
    const from = t.start && t.start > today ? (t.start <= end ? t.start : end) : today;
    const target = [];
    let count = 0;
    for (let k = from, i = 0; k <= end && i < 400; k = addDaysKey(k, 1), i++) if (capOn(k) > 0) { count++; const d = days.find(x => x.key === k); if (d) target.push(d); }
    if (!count) { const d = days.find(x => x.key >= end) || days[0]; if (d) { d.min += rem; d.tasks.push(t); } continue; }
    for (const d of target) { d.min += rem / count; d.tasks.push(t); }
  }
  // 時間外不可避：期限超過ぶんは「先に片付ける仕事」として積むが、判定は未来の期限だけで行う
  dated.sort((a, b) => a.end < b.end ? -1 : a.end > b.end ? 1 : 0);
  let need = 0, avail = 0, k = today, short = null;
  for (let i = 0; i < dated.length; i++) {
    need += dated[i].rem;
    if (dated[i].end < today || dated[i + 1]?.end === dated[i].end) continue;
    for (let g = 0; k <= dated[i].end && g < 400; k = addDaysKey(k, 1), g++) avail += k === today ? Math.max(0, capOn(k) - usedToday) : capOn(k);
    if (need - avail > 15 && (!short || need - avail > short.min)) short = { min: Math.round(need - avail), due: dated[i].end, need: Math.round(need), avail: Math.round(avail) };
  }
  const win = days.slice(0, windowDays);
  const capWin = win.reduce((a, d) => a + d.cap, 0), minWin = win.reduce((a, d) => a + d.min, 0);
  return { days, win, capWin, minWin: Math.round(minWin), unscheduled: Math.round(unscheduled), noEst, noEstAny, noDue, open: active.length, short,
    pct: capWin ? Math.round(minWin / capWin * 100) : 0, fillPct: capWin ? Math.round((minWin + unscheduled) / capWin * 100) : 0 };
}
function judgeLoad(l, over, under) {
  if (l.short || (l.capWin && l.pct > over)) return 'over';
  if (l.capWin && l.fillPct < under && !l.noEstAny) return 'under';
  return 'ok';
}
/* 想定時間のない未完了のタスク（予定・中断や保留・チーム外は除く） */
const noEstTasks = () => openTasks().filter(t => !t.outside && !['calendar', 'later'].includes(t.state) && !estMinOf(t));
function actualTodayMin(memberId) {
  const t0 = bizDayStartOfKey(todayKey());
  return recordsInRange(t0, t0 + DAY_MS - 1, { member: memberId, team: true }).reduce((a, r) => a + r.durationSec, 0) / 60;
}
/* override: 割当の調停画面で「こう変えたら」を試すためのタスク一覧 */
function memberLoad(id, override = null) {
  const calc = () => {
    const m = getMember(id); if (!m) return null;
    const c = cfg(), ts = override || openTasks().filter(t => t.assigneeId === id && !t.outside);
    const l = computeLoad(ts, k => memberCapOn(m, k), actualTodayMin(id));
    return { ...l, status: judgeLoad(l, m.overPct || c.overPct, m.underPct || c.underPct), overPct: m.overPct || c.overPct, underPct: m.underPct || c.underPct };
  };
  return within(spMember(id), () => override ? calc() : memo('ml:' + id, calc));
}
function groupLoad(id, override = null) {
  const calc = () => {
    const ms = members().filter(m => m.groups.includes(id)), c = cfg();
    const ts = override || openTasks().filter(t => !t.outside).filter(t => t.groupId === id || (t.assigneeId && ms.some(m => m.id === t.assigneeId)));
    const used = ms.reduce((a, m) => a + Math.min(memberCapOn(m, todayKey()), actualTodayMin(m.id)), 0);
    const l = computeLoad(ts, k => ms.reduce((a, m) => a + memberCapOn(m, k), 0), used);
    return { ...l, status: ms.length ? judgeLoad(l, c.overPct, c.underPct) : 'ok', overPct: c.overPct, underPct: c.underPct, size: ms.length };
  };
  return within(spOf(store.ents.group.get(id)), () => override ? calc() : memo('gl:' + id, calc));
}
/* 負荷を見る単位の一覧：自分から個人を見てよい人は個人、他社のBPは会社単位 */
function loadUnits() {
  const out = [], bps = new Set();
  for (const m of members()) {
    if (maskBp(m.id)) { bpGroupsOf(m.id).forEach(g => bps.add(g)); continue; }
    out.push({ type: 'member', id: m.id, name: m.name, sub: m.groups.map(groupName).filter(Boolean).join('・') + (teamPctOf(m) < 100 ? `・兼務 ${teamPctOf(m)}%` : ''), load: memberLoad(m.id) });
  }
  for (const g of groups()) if (g.kind === 'bp' && (bps.has(g.id) || !members().some(m => m.groups.includes(g.id)))) out.push({ type: 'group', id: g.id, name: g.name, sub: `BP会社・${members().filter(m => m.groups.includes(g.id)).length}名`, load: groupLoad(g.id) });
  return out;
}
const tasksOfUnit = u => openTasks().filter(t => u.type === 'member' ? t.assigneeId === u.id : t.groupId === u.id || bpGroupsOf(t.assigneeId).includes(u.id));

/* ---------- 基準超過（時間外） ---------- */
function dailyTotals(records) {
  const m = new Map();
  for (const r of records) {
    const k = bizDayKey(r.startedAt);
    const v = m.get(k) || { actual: 0, projects: new Set(), count: 0, short: 0 };
    v.actual += r.durationSec; v.projects.add(levelsOf(r)[0]); v.count++;
    if (r.durationSec < 1800) v.short++;
    m.set(k, v);
  }
  return m;
}
/* 時間外は働き過ぎを防ぐためのものなので、チーム外の作業も含めた勤務全体で見る */
function monthOvertime(memberId, monthTs = now() - dayOffsetMs()) {
  return memo(`ot:${memberId}:${monthStart(monthTs)}`, () => {
    const o = dayOffsetMs(), from = monthStart(monthTs) + o, to = monthEnd(monthTs) + o;
    const days = dailyTotals(recordsInRange(from, to, { member: memberId }));
    let over = 0, holiday = 0, workOver = 0;
    for (const [k, v] of days) { const x = Math.max(0, v.actual - baseSecOf(k)); over += x; if (isWorkday(k)) workOver += x; else holiday += v.actual; }
    const today = todayKey(); let elapsed = 0, remain = 0;
    for (let t = monthStart(monthTs); t <= monthEnd(monthTs); t = addDays(t, 1)) { const k = dateKey(t); if (isWorkday(k)) (k <= today ? elapsed++ : remain++); }
    return { over, holiday, forecast: over + (elapsed ? workOver / elapsed : 0) * remain, elapsed, remain };
  });
}

/* ---------- 問題の検出 ---------- */
const CATS = {
  delay: { label: '遅延', icon: '⏰' }, block: { label: '課題・詰まり', icon: '⛔' }, load: { label: '負荷', icon: '⚖' },
  stale: { label: '放置', icon: '💤' }, plan: { label: '計画の抜け', icon: '📝' }, data: { label: '記録・同期', icon: '🔄' }
};
const SEV_RANK = { critical: 0, warning: 1, info: 2 };
function taskAlerts(t) { return within(spOf(t), () => taskAlertsIn(t)); }
function taskAlertsIn(t) {
  const out = [], c = cfg(), s = store.settings, today = todayKey(), du = ageUnit();
  const add = (cat, sev, label, detail) => out.push({ id: `${cat}:${label}:${t.id}`, cat, sev, label, detail, title: t.title, taskId: t.id, projectId: t.projectId, memberId: t.assigneeId, groupId: t.groupId });
  if (t.doneAt) return out;
  const rem = remainMin(t), est = estMinOf(t), actMin = taskActualSec(t.id) / 60;
  const last = Math.max(idx.taskLast.get(t.id) || 0, CRDT.updatedAt(t), t.createdAt);
  const held = t.state === 'later';

  // 課題・詰まり
  if (t.issue) {
    const age = ageDays(t.issue.at);
    add('block', age >= c.issueDays ? 'critical' : 'warning', t.issue.kind || '課題あり', `${t.issue.text || '内容の記載なし'}（${age ? age + du + '経過' : '本日から'}）`);
  }
  if (t.state === 'waiting') {
    if (t.review && t.review <= today) add('block', 'warning', '確認日到来', `回答待ちの確認日 ${fmtDue(t.review)}`);
    else if (!t.review && ageDays(last) >= s.waitingStaleDays) add('block', 'warning', '回答待ち長期化', `${ageDays(last)}${du}動きなし・確認日なし`);
  }
  // 遅延
  if (isOverdue(t) && t.state === 'calendar') add('stale', 'warning', '完了忘れ', `予定 ${fmtDue(t.due)} のまま完了になっていません（終わっていれば ✓、まだなら日時を変更）`);
  else if (isOverdue(t)) {
    const n = daysBetween(parseLocalDateTime(t.due));
    add('delay', 'critical', '期限超過', `期限 ${fmtDue(t.due)}${n ? `・${n}日超過` : ''}${rem ? `・残り ${fmtMin(rem)}` : ''}`);
  } else if (t.due && !held) {
    const left = workdaysBetween(today, dueKey(t));
    const need = t.estDays ? t.estDays * (1 - Math.min(100, t.progress) / 100) : 0;
    if (need && left < Math.ceil(need)) add('delay', 'critical', '期限に間に合わない見込み', `あと ${Math.ceil(need)}日 必要・期限まで残り ${left}勤務日`);
    else if (need && left === Math.ceil(need) && !actMin) add('delay', 'warning', '今日着手が必要', `想定 ${t.estDays}日・期限まで残り ${left}勤務日・未着手`);
    else if (dueKey(t) === today) add('delay', 'info', '本日期限', rem ? `残り ${fmtMin(rem)}` : fmtDue(t.due));
  }
  if (t.start && t.start < today && !actMin && !held && !isOverdue(t) && t.kind !== '打ち合わせ') add('delay', 'warning', '着手遅れ', `着手予定 ${fmtDue(t.start)}・実績なし`);
  if (est && actMin - est >= 30 && actMin > est * 1.2) add('delay', actMin > est * 1.5 ? 'critical' : 'warning', '想定時間超過', `想定 ${fmtMin(est)} → 実績 ${fmtMin(actMin)}（${Math.round(actMin / est * 100)}%）`);
  if (t.dueLog.length >= 2) add('delay', 'warning', `期日変更 ${t.dueLog.length}回`, t.dueLog.slice(-3).map(d => `${fmtDue(d.from)}→${d.to ? fmtDue(d.to) : 'なし'}`).join('、'));
  // 放置
  if (held && t.held && ageDays(t.held.at) >= c.staleDays) add('stale', 'warning', '中断したまま', `${ageDays(t.held.at)}${du}前に中断（${t.held.reason || '理由の記載なし'}）`);
  else if (!t.issue && !held && t.state !== 'waiting' && t.state !== 'calendar' && !isOverdue(t)) {
    const age = ageDays(last);
    if (t.state === 'inbox' && ageDays(t.createdAt) >= s.inboxStaleDays && age >= s.inboxStaleDays) add('stale', 'info', 'Inbox放置', `${age}${du} 振り分けられていません`);
    else if (t.state === 'next' && age >= c.staleDays && !(t.start && t.start > today)) add('stale', 'warning', '長期間動きなし', `${age}${du} 記録も更新もありません`);
  }
  // 計画の抜け
  if (t.groupOk && t.groupId) { /* グループ宛てで問題なし */ }
  else if (!t.assigneeId && !t.groupId) add('plan', 'warning', '担当なし', '担当者・グループが決まっていません');
  else if (!t.assigneeId && t.groupId && !t.outside && ageDays(t.assignedAt || t.createdAt) >= c.groupWaitDays) add('plan', 'warning', 'グループ内で担当未割当', `${groupName(t.groupId)} 宛てのまま ${ageDays(t.assignedAt || t.createdAt)}${du}`);
  return out;
}
/* チーム全体の問題一覧 */
function teamAlerts() {
  return memo('alerts', () => {
    const out = [], c = cfg(), today = todayKey();
    for (const t of openTasks()) out.push(...taskAlerts(t).map(a => t.outside ? { ...a, outside: true } : a)); // チーム外は本人のホームだけに出す
    for (const u of loadUnits()) {
      const l = u.load; if (!l) continue;
      const ref = u.type === 'member' ? { memberId: u.id } : { groupId: u.id };
      const add = (cat, sev, label, detail) => out.push({ id: `${cat}:${label}:${u.id}`, cat, sev, label, detail, title: u.name, unit: true, ...ref });
      if (l.short) add('load', 'critical', '時間外が避けられない', `${fmtDay(l.short.due)} までに ${fmtMin(l.short.need)} 必要・空き ${fmtMin(l.short.avail)} → ${fmtMin(l.short.min)} 不足`);
      else if (l.status === 'over') add('load', 'warning', '過負荷', `今後${c.windowDays}勤務日の負荷 ${l.pct}%（閾値 ${l.overPct}%）`);
      else if (l.status === 'under') add('load', 'info', '手が空いている', `今後${c.windowDays}勤務日の負荷 ${l.fillPct}%（閾値 ${l.underPct}%）`);
      if (u.type !== 'member') continue;
      if (l.noEst >= 1) add('plan', 'info', `想定時間なし ${l.noEst}件`, '負荷の計算に入っていません');
      const ot = monthOvertime(u.id), lim = c.monthOverLimitHours * 3600;
      if (lim && ot.over >= lim) add('load', 'critical', '月の時間外が上限超過', `今月 ${fmtDur(ot.over)}（上限目安 ${c.monthOverLimitHours}時間）`);
      else if (lim && ot.elapsed >= 5 && ot.forecast >= lim) add('load', 'warning', '月の時間外が上限に届く見込み', `現在 ${fmtDur(ot.over)} → 月末 ${fmtDur(ot.forecast)}`);
      if (u.id === me()) continue;
      const lv = liveOf(u.id);
      if (lv && isWorkday(today) && now() - lv.at > c.silentHours * HOUR_MS && workdaysBetween(dateKey(lv.at), today) >= 2) add('data', 'info', '更新が届いていない', `最終 ${new Date(lv.at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`);
      const run = runningLive(u.id), offNow = !!getMember(u.id)?.daysOff.includes(today);
      if (run && (offNow || isLongRun(run.timer))) { add('data', 'warning', '計測の止め忘れ？', `${fmtMin((now() - run.timer.startedAt) / MIN_MS)} 計測中のまま${offNow ? '（本日休暇）' : ''}`); out[out.length - 1].running = true; }
    }
    if (store.timer.running && timerSid() === scope() && timerElapsedSec() > store.settings.longTimerHours * 3600) out.push({ id: 'data:timer', cat: 'data', sev: 'critical', label: '計測しっぱなし？', title: timerName(), detail: `${fmtDur(timerElapsedSec())} 計測中です`, memberId: me(), timer: true });
    for (const p of projects()) {
      if (p.archived) continue;
      const st = projectStatus(p);
      const add = (cat, sev, label, detail) => out.push({ id: `${cat}:${label}:${p.id}`, cat, sev, label, detail, title: p.title, projectId: p.id, projectLevel: true });
      if (p.due && p.due < today && st.open) add('delay', 'critical', '案件の期限超過', `期限 ${fmtDue(p.due)}・未完了 ${st.open}件`);
      if (p.budgetMin && st.forecastMin > p.budgetMin * 1.05) add('delay', st.actualMin > p.budgetMin ? 'critical' : 'warning', '予算工数を超える見込み', `予算 ${fmtMin(p.budgetMin)} → 見込み ${fmtMin(st.forecastMin)}`);
    }
    out.forEach(a => { a.sp = scope(); });
    return out.sort((a, b) => SEV_RANK[a.sev] - SEV_RANK[b.sev] || Object.keys(CATS).indexOf(a.cat) - Object.keys(CATS).indexOf(b.cat) || a.title.localeCompare(b.title, 'ja'));
  });
}
const isLongRun = tm => now() - tm.startedAt > store.settings.longTimerHours * HOUR_MS;
function timerName() { const t = getTask(store.timer.taskId); return t ? t.title : store.timer.levels.filter(Boolean).join(' › '); }
/* 共有フォルダに書く「今なにをしているか」。チーム外の作業は名前を伏せる */
function sharedTimerName() { const t = getTask(store.timer.taskId); return t?.outside ? OUTSIDE_LABEL : timerName(); }
function myAlerts() {
  const l = eachMine(() => teamAlerts().filter(a => (a.taskId ? (isMine(getTask(a.taskId)) || isMyGroupTask(getTask(a.taskId))) : a.memberId === me()) || a.timer));
  return isMulti() ? l.sort((a, b) => SEV_RANK[a.sev] - SEV_RANK[b.sev]) : l;
}
const isSnoozed = a => num(store.settings.snooze[a.id]) > now();

/* ---------- 案件の状況 ---------- */
function projectStatus(p) {
  return memo('ps:' + p.id, () => {
    const ts = tasks().filter(t => t.projectId === p.id), open = ts.filter(t => !t.doneAt), today = todayKey();
    let est = 0, earned = 0, planned = 0, act = 0, rem = 0;
    for (const t of ts) {
      const e = estMinOf(t), a = taskActualSec(t.id) / 60;
      est += e; act += a; rem += remainMin(t);
      earned += t.doneAt ? e : e * (t.progress > 0 ? t.progress / 100 : Math.min(0.9, e ? a / e : 0));
      if (t.due && dueKey(t) <= today) planned += e;
      else if (t.doneAt) planned += e;
    }
    return { total: ts.length, open: open.length, estMin: est, actualMin: act, remainMin: rem, forecastMin: act + rem,
      donePct: est ? Math.round(earned / est * 100) : ts.length ? Math.round((ts.length - open.length) / ts.length * 100) : 0,
      planPct: est ? Math.round(planned / est * 100) : 0 };
  });
}

/* 問題の一覧から、その対象（人・案件）の信号を決める */
function verdict(alerts) {
  const crit = alerts.filter(a => a.sev === 'critical'), warn = alerts.filter(a => a.sev === 'warning');
  const order = ['delay', 'block', 'load', 'stale', 'plan', 'data'];
  const main = list => order.find(c => list.some(a => a.cat === c));
  if (crit.length) return { level: 'red', cat: main(crit), text: CATS[main(crit)].label };
  if (warn.length) return { level: 'yellow', cat: main(warn), text: CATS[main(warn)].label };
  return { level: 'green', cat: '', text: '順調' };
}

/* ---------- 振替の候補：過負荷の人の未着手タスク → 余裕のある人 ---------- */
function rebalanceIdeas() {
  return memo('rebalance', () => {
    const us = loadUnits().filter(u => u.load), out = [];
    const free = us.filter(u => u.load.status !== 'over' && u.load.capWin - u.load.minWin - u.load.unscheduled > 60)
      .map(u => ({ u, room: u.load.capWin - u.load.minWin - u.load.unscheduled }));
    for (const from of us.filter(u => u.load.status === 'over')) {
      const movable = tasksOfUnit(from).filter(t => t.state !== 'later' && t.due && remainMin(t) >= 30 && !taskActualSec(t.id) && !t.repeat)
        .sort((a, b) => remainMin(b) - remainMin(a)).slice(0, 6);
      for (const t of movable) {
        const rem = remainMin(t), p = projectTitle(t.projectId);
        const cand = free.filter(f => f.u.id !== from.id && f.room >= rem).map(f => {
          const m = f.u.type === 'member' ? getMember(f.u.id) : null;
          const reasons = [];
          if (m && p && cmpKey(m.mainWork).includes(cmpKey(p))) reasons.push('担当案件');
          const sk = m?.skills.find(s => s.name && cmpKey([t.title, t.category, p, ...t.tags].join(' ')).includes(cmpKey(s.name)));
          if (sk) reasons.push(`${sk.name}${sk.years ? sk.years + '年' : ''}`);
          if (openTasks().some(x => x.projectId && x.projectId === t.projectId && x.assigneeId === f.u.id)) reasons.push('同じ案件を担当中');
          return { f, reasons, score: reasons.length * 1e6 + f.room };
        }).sort((a, b) => b.score - a.score)[0];
        if (!cand) continue;
        cand.f.room -= rem;
        out.push({ task: t, from, to: cand.f.u, rem, reasons: cand.reasons });
        if (out.filter(x => x.from === from).length >= 3) break;
      }
    }
    return out;
  });
}

/* ---------- 生産性 ---------- */
/* 期間内に完了したタスクの数量と実績時間を、案件×工程×単位でまとめる。
 * 時間はタスクの全実績（全期間・全員）。数量が未入力のタスクは数えない */
function productivity(from, to, filter = () => true, by = t => [projectTitle(t.projectId) || NO_PROJECT, t.category || '（工程なし）']) {
  const map = new Map(); let noQty = 0;
  for (const t of tasks()) {
    if (!t.doneAt || t.doneAt < from || t.doneAt > to || t.outside || !filter(t)) continue;
    const qs = t.quants.filter(q => q.unit && num(q.done) > 0);
    if (!qs.length) { if (t.quants.length) noQty++; continue; }
    const sec = taskActualSec(t.id);
    for (const q of qs) {
      const path = by(t), k = [...path, q.unit].join('\u0000');
      const v = map.get(k) || { path, unit: q.unit, qty: 0, plan: 0, sec: 0, estMin: 0, tasks: 0, noTime: 0 };
      v.tasks++; v.plan += num(q.plan); v.estMin += estMinOf(t);
      if (sec >= 60) { v.qty += num(q.done); v.sec += sec; } else v.noTime++;
      map.set(k, v);
    }
  }
  const rows = [...map.values()].map(v => ({ ...v, rate: v.sec ? v.qty / (v.sec / 3600) : 0 })).sort((a, b) => b.sec - a.sec);
  return { rows, noQty };
}
const fmtQty = n => (Math.round(n * 10) / 10).toLocaleString('ja-JP');
const productivityLine = r => `${(r.sec / 3600).toFixed(1)}時間で ${r.path.filter(x => x && !/^（/.test(x)).join('の')} ${fmtQty(r.qty)}${r.unit}（${fmtQty(r.rate)}${r.unit}/時）`;
/* 過去1年の実績から想定時間の目安を出す。同じ案件・工程 → 同じ工程 の順に探す */
function suggestEstimate(projectId, category, unit, qty) {
  if (!unit || !qty) return null;
  const from = addDays(now(), -365);
  for (const [same, label] of [[t => t.projectId === projectId && t.category === category, '同じ案件・工程'], [t => t.category === category, '同じ工程']]) {
    if (!category) break;
    const r = productivity(from, now(), same, () => ['x']).rows.find(x => x.unit === unit && x.rate > 0);
    if (r) return { min: Math.round(qty / r.rate * 60), label, rate: r.rate, n: r.tasks - r.noTime };
  }
  return null;
}
