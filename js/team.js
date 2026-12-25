'use strict';
/* チーム画面：俯瞰・負荷・問題一覧・メンバー・競合・履歴 */

const agoText = at => { const m = (now() - at) / MIN_MS; return m < 2 ? 'たった今' : m < 60 ? `${Math.floor(m)}分前` : m < 1440 ? `${Math.floor(m / 60)}時間前` : `${Math.floor(m / 1440)}日前`; };
const visibleAlerts = () => teamAlerts().filter(a => !isSnoozed(a) && !a.outside);
const alertsOfUnit = (u, list) => list.filter(a => u.type === 'member' ? a.memberId === u.id || (a.taskId && getTask(a.taskId)?.assigneeId === u.id) : a.groupId === u.id || (a.taskId && bpGroupsOf(getTask(a.taskId)?.assigneeId).includes(u.id)));

function renderTeam() { ui.own = false; within(viewSid(), renderTeamIn); }
function renderTeamIn() {
  const cf = listConflicts().filter(c => !store.settings.heldConflicts[c.key]).length, al = visibleAlerts().filter(a => a.sev === 'critical').length;
  $$('#teamTabs button').forEach(b => {
    b.classList.toggle('active', b.dataset.team === ui.teamTab);
    const s = b.querySelector('span'); if (s) s.textContent = (b.dataset.team === 'conflicts' ? cf : al) || '';
  });
  ({ overview: renderOverview, standup: renderStandup, load: renderLoad, issues: renderIssues, members: renderMembers, conflicts: renderConflicts, history: renderHistory })[ui.teamTab]();
}

/* ================= 計測を代わりに止める ================= */
const stopForBtn = id => canProxyFor(id) ? `<button class="mini-btn" data-act="stop-for" data-id="${esc(id)}" title="止め忘れた計測を、代わりに止めて記録する">停止</button>` : '';
ACTIONS['stop-for'] = async (el, id) => {
  if (!canProxyFor(id)) return;
  const y = syncOf(spMember(id)), name = memberName(id);
  if (y.S.dir) await withBusy('最新の状況を確認しています…', () => y.run()); // 本人がもう止めているかもしれない
  const l = runningLive(id), gone = () => { toast(`${name}さんの計測は、すでに止まっています`); renderAll(); };
  if (!l) return gone();
  /* 終わりの時刻の初期値：PCが閉じていれば最後に届いた更新、今日始めたものなら今。前の日からでPCも動いていれば分からないので空けておく */
  const s = l.timer.startedAt, silent = now() - l.at > 15 * MIN_MS && l.at > s, sameDay = bizDayKey(s) === todayKey(), end = silent ? l.at : sameDay ? now() : 0;
  const v = { date: dateKey(end || s), time: end ? toTimeInput(end) : '' }; let err = '', e = 0;
  for (;;) {
    const r = await promptDialog({ title: `${name}さんの計測を代わりに止める`, ok: 'この時刻で止める',
      text: `${err ? `⚠ ${err}\n\n` : ''}「${l.timer.label || '作業'}」を ${fmtDay(s)} ${fmtTime(s)} から ${fmtMin((now() - s) / MIN_MS)} 計測中です。\n実際に終わった時刻を入れてください${silent ? '（最後に更新が届いた時刻を入れてあります）' : ''}。\n\nここまでを${name}さんの実績として記録します（あとから直せます）。本人の画面の計測は、本人のPCが次に同期した時に止まります。`,
      fields: [{ name: 'date', label: '終わった日', type: 'date', value: v.date }, { name: 'time', label: '終わった時刻', type: 'time', value: v.time }] });
    if (!r) return;
    v.date = r.date; v.time = r.time; e = new Date(`${r.date}T${r.time}`).getTime();
    if (e < s && toTimeInput(s) === r.time && dateKey(s) === r.date) e = s; // 秒の端数
    err = !Number.isFinite(e) ? '終わった日と時刻を入れてください' : e <= s ? `開始（${fmtDay(s)} ${fmtTime(s)}）より後の時刻にしてください` : e > now() ? '今より前の時刻にしてください' : e - s > DAY_MS ? '24時間を超えています。実際に終わった時刻を入れてください' : '';
    if (!err) break;
  }
  const cur = livesOf(id).find(x => x.dev === l.dev); if (cur?.timer?.startedAt !== s) return gone(); // 入力している間に本人が止めた
  const rec = stopFor(cur, e); if (!rec) return;
  commit();
  if (rec.del) toast(`${name}さんの計測を止めました。チーム外タスクなので、時間は本人のPCが記録します`);
  else toast(`${name}さんの計測を止め、${fmtTime(s)}–${fmtTime(e)}（${fmtDur(rec.durationSec)}）を記録しました`, { label: '記録を直す', fn: () => openRecordDialog(rec.id) });
};

/* ================= 朝会 =================
 * 日次の定例用：人（他社のBPは会社）ごとに「前の勤務日にやったこと」「今日やること」「詰まり」を並べる。
 * ☆（今日やる）は各自のPCごとなので、今日やることは 今日の予定・期限が近いもの・前日の続き から出す */
const suClosed = new Set(); // 折り畳んだ見出し（この画面を開いている間だけ）
function renderStandup() {
  const today = todayKey(), prevWd = k => { k = addDaysKey(k, -1); for (let i = 0; i < 30 && !isWorkday(k); i++) k = addDaysKey(k, -1); return k; };
  const prev = prevWd(today), soon = addWorkdays(today, 1);
  const grp = ui.standupGroup || '';
  /* 兼務：グループで絞ったときも、BP会社のカードはそのグループに入っている人だけで出す */
  const unitMembers = u => u.type === 'member' ? [u.id] : members().filter(m => m.groups.includes(u.id) && (!grp || m.groups.includes(grp))).map(m => m.id);
  const units = loadUnits().filter(u => !grp || (u.type === 'member' ? inGroup(u.id, grp) : unitMembers(u).length));
  const all = recordsInRange(bizDayStartOfKey(addDaysKey(today, -21)), bizDayStartOfKey(today) - 1, { includeRunning: false });
  const off = members().filter(m => m.daysOff.includes(today) && !maskBp(m.id) && (!grp || inGroup(m.id, grp))).map(m => m.name);
  const li = (t, extra = '') => `<li><button class="link ${t.doneAt ? 'su-done' : ''}" data-act="edit-task" data-id="${esc(t.id)}"${t.doneAt ? ' title="完了"' : ''}>${esc(taskTitle(t))}</button>${extra}</li>`; // 完了は Done の一覧と同じ見た目
  /* 前回の実績は「完了」と「時間」に分けて折り畳める。開閉は描き直しても保つ */
  const fold = (u, kind, label, items) => { const k = `${u.id}:${kind}`; return `<details class="su-fold" data-fold="${esc(k)}" ${suClosed.has(k) ? '' : 'open'}><summary>${label}</summary>${items}</details>`; };
  /* 案件ごとにまとめる。並びは渡した順（案件なしは最後）。rows は { pid, name, html, sec, rest }、rest は名前を出さずに件数だけ数える行 */
  const byProject = rows => {
    const g = new Map();
    for (const r of rows) { const k = r.pid || r.name || ''; if (!g.has(k)) g.set(k, { pid: r.pid, name: r.pid ? projectTitle(r.pid) : r.name || NO_PROJECT, none: !k, html: [], sec: 0, n: 0, restSec: 0 }); const x = g.get(k); x.sec += r.sec || 0; if (r.rest) { x.n++; x.restSec += r.sec; } else x.html.push(r.html); }
    const only = g.size === 1 && g.has(''); // 案件なしだけなら見出しは出さない
    return [...g.values()].sort((a, b) => a.none - b.none || b.sec - a.sec).map(x => `<div class="su-proj" style="--pc:${projColor(x.pid)}">${only ? '' : `<div class="su-proj-h"><b>${esc(x.name)}</b>${x.sec ? `<span class="muted small">${fmtDur(x.sec)}</span>` : ''}</div>`}<ul class="su-list">${x.html.join('')}${x.n ? `<li class="muted">${x.html.length ? 'ほか ' : ''}${x.n}件 <span class="small">${fmtDur(x.restSec)}</span></li>` : ''}</ul></div>`).join('');
  };
  const pidOf = t => getProject(t.projectId) ? t.projectId : '';
  const cards = units.map(u => {
    const ids = new Set(unitMembers(u)), mine = all.filter(r => ids.has(r.memberId));
    /* 前回＝その人が最後に記録した勤務日（兼務先の日・休みの日はとばす）。記録がなければチームの前の勤務日 */
    const lastTeam = mine.filter(r => !isOutsideRec(r)).reduce((a, r) => Math.max(a, r.startedAt), 0);
    const pk = lastTeam ? bizDayKey(lastTeam) : prev, p0 = bizDayStartOfKey(pk), p1 = bizDayStartOfKey(addDaysKey(pk, 1));
    const day = mine.filter(r => r.startedAt >= p0 && r.startedAt < p1), ys = day.filter(r => !isOutsideRec(r));
    const teamSec = ys.reduce((a, r) => a + r.durationSec, 0), outSec = day.filter(isOutsideRec).reduce((a, r) => a + r.durationSec, 0);
    const by = new Map(), lv0 = new Map(); for (const r of ys) { const lv = levelsOf(r).filter(Boolean), k = r.taskId || lv.join(' › '); by.set(k, (by.get(k) || 0) + r.durationSec); lv0.set(k, lv[0] || ''); }
    const sorted = [...by].sort((a, b) => b[1] - a[1]); // 名前を出すのは長い順に5件。残りは案件ごとに「ほか ○件」
    const timeRows = sorted.map(([k, sec], i) => { const t = getTask(k), at = ` <span class="muted small">${fmtDur(sec)}</span>`, name = lv0.get(k); return { pid: t ? pidOf(t) : projects().find(p => p.title === name)?.id || '', name: t || name === NO_PROJECT ? '' : name, sec, rest: i >= 5, html: t ? li(t, at) : `<li>${esc(k)}${at}</li>` }; });
    const taskRows = (list, extra = () => '') => byProject(list.map(t => ({ pid: pidOf(t), html: li(t, extra(t)) })));
    const taskIn = t => u.type === 'member' ? t.assigneeId === u.id || (t.groupOk && inGroup(u.id, t.groupId)) : t.groupId === u.id || ids.has(t.assigneeId);
    const doneY = tasks().filter(t => t.doneAt >= p0 && t.doneAt < p1 && taskIn(t) && !t.outside);
    const open = openTasks().filter(t => taskIn(t) && !t.outside), yIds = new Set(ys.map(r => r.taskId));
    const plan = open.filter(t => t.state !== 'later' && (t.state === 'calendar' ? dueKey(t) === today : (t.due && dueKey(t) <= soon) || yIds.has(t.id))).sort(taskSort).slice(0, 6);
    const stuck = open.filter(t => t.issue || t.state === 'waiting');
    /* 今日のチーム外の予定（兼務先の会議など）。中身を見せてよい人以外には時刻だけ */
    const outToday = openTasks().filter(t => t.outside && t.state === 'calendar' && dueKey(t) === today && (ids.has(t.assigneeId) || (!t.assigneeId && t.groupId && [...ids].some(id => inGroup(id, t.groupId)))));
    const m = u.type === 'member' ? getMember(u.id) : null, pct = m ? teamPctOf(m) : 100;
    const isOff = m?.daysOff.includes(today);
    const lv = m ? (m.id === me() ? (store.timer.running ? { label: timerName(), startedAt: store.timer.startedAt } : null) : runningLive(m.id)?.timer) : null;
    const held = openTasks().filter(t => (u.type === 'member' ? t.assigneeId === u.id : t.groupId === u.id || ids.has(t.assigneeId)) && !t.outside && t.state !== 'calendar' && !t.groupOk);
    const heldMin = held.reduce((a, t) => a + remainMin(t), 0);
    const share = teamSec + outSec ? Math.round(teamSec * 100 / (teamSec + outSec)) : 0;
    return `<article class="panel standup-card ${isOff ? 'archived' : ''}"><div class="panel-head"><h3>${esc(u.name)}</h3><span class="muted small">${esc(u.sub || '')}</span></div>
      <div class="task-meta">${isOff ? '<span class="chip danger">本日休暇</span>' : ''}${held.length ? `<span class="chip" title="担当している未完了のタスク（予定・定例を除く）">持ちタスク ${held.length}件${heldMin ? `・残り ${fmtMin(heldMin)}` : ''}</span>` : '<span class="chip warn" title="予定・定例以外に担当している未完了のタスクがありません">持ちタスクなし</span>'}${pct < 100 ? `<span class="chip outside" title="チームに関わる割合">兼務 チーム${pct}%</span>` : ''}${u.load ? `<span class="chip ${u.load.status === 'over' || u.load.status === 'short' ? 'danger' : u.load.status === 'under' ? 'warn' : ''}">負荷 ${u.load.pct}%</span>` : ''}${lv ? `<span class="chip ok"><span class="live-dot"></span>計測中：${esc(lv.label || '作業中')}</span>${m && (isOff || isLongRun(lv)) ? stopForBtn(m.id) : ''}` : ''}</div>
      <h4>前回（${fmtDay(pk)}）<span class="muted small">${teamSec ? `チーム ${fmtDur(teamSec)}` : '記録なし'}${outSec ? `／チーム外 ${fmtDur(outSec)}（チーム ${share}%）` : ''}</span></h4>
      ${doneY.length ? fold(u, 'done', `✓ 完了（${doneY.length}件）`, taskRows(doneY)) : ''}
      ${sorted.length ? fold(u, 'time', `時間（${by.size}件・${fmtDur(teamSec)}）`, byProject(timeRows)) : ''}
      <h4>今日</h4>${plan.length ? taskRows(plan, t => ` <span class="muted small">${t.state === 'calendar' ? '📅 ' + esc(fmtDue(t.due)) : t.due ? '期限 ' + esc(fmtDue(t.due)) : '前回の続き'}${t.progress ? `・${num(t.progress)}%` : ''}</span>`) : '<ul class="su-list"><li class="muted">期限が近いもの・予定はありません</li></ul>'}
      ${outToday.length ? `<ul class="su-list">${outToday.map(t => `<li class="muted">🔒 ${esc(fmtDue(t.due).replace(/^.*?(\d+:\d+)$/, '$1'))} ${esc(outsideHidden(t) ? OUTSIDE_LABEL : t.title)}（チーム外）</li>`).join('')}</ul>` : ''}
      ${stuck.length ? `<h4 class="danger-text">⛔ 詰まり・回答待ち</h4>${taskRows(stuck, t => ` <span class="muted small">${esc(t.issue ? `${t.issue.kind}：${t.issue.text}` : 'Waiting（回答待ち）')}</span>`)}` : ''}</article>`;
  });
  const gs = groups().filter(g => members().some(m => m.groups.includes(g.id)));
  setHtml($('#teamBody'), `<div class="toolbar"><label>グループ <select data-act-change="standup-group"><option value="">全員</option>${options(gs.map(g => [g.id, g.name]), grp)}</select></label><span class="muted small">前回＝その人が最後にチームの記録をつけた勤務日（兼務先の日はとばします）。今日やることは、今日の予定・期限が ${fmtDay(soon)} までのもの・前回の続きです。</span></div>
    ${off.length ? `<p class="small">本日休暇：${esc(off.join('、'))}</p>` : ''}<div class="project-grid standup-grid">${cards.join('') || '<div class="empty">メンバーがいません</div>'}</div>`);
  $$('#teamBody .su-fold').forEach(d => { d.ontoggle = () => d.open ? suClosed.delete(d.dataset.fold) : suClosed.add(d.dataset.fold); });
  const sel = $('#teamBody [data-act-change="standup-group"]'); if (sel) sel.onchange = () => { ui.standupGroup = sel.value; renderTeam(); };
}

/* ================= 俯瞰 ================= */
function headline(alerts, units) {
  const n = c => alerts.filter(a => a.cat === c && a.sev !== 'info').length, out = [];
  const red = alerts.filter(a => a.sev === 'critical');
  const shorts = units.filter(u => u.load?.short);
  if (!red.length) out.push('<strong class="ok-text">大きな問題はありません。</strong>');
  else out.push(`<strong class="danger-text">すぐ対応したい問題が ${red.length}件</strong>あります（${['delay', 'block', 'load'].map(c => [c, red.filter(a => a.cat === c).length]).filter(x => x[1]).map(([c, k]) => `${CATS[c].label} ${k}`).join('・') || 'その他'}）。`);
  shorts.slice(0, 3).forEach(u => out.push(`<b>${esc(u.name)}</b>は ${fmtDay(u.load.short.due)} までに <b>${fmtMin(u.load.short.min)}</b> の時間外が避けられません。`));
  const free = units.filter(u => u.load?.status === 'under').map(u => u.name);
  if (free.length) out.push(`手が空いているのは <b>${esc(free.slice(0, 4).join('、'))}</b>${free.length > 4 ? ' ほか' : ''}。`);
  if (n('block')) out.push(`詰まり・課題は ${n('block')}件。`);
  return out.join(' ');
}
function renderOverview() {
  const alerts = visibleAlerts(), units = loadUnits(), c = cfg();
  const cf = listConflicts().length;
  const tile = cat => {
    const l = alerts.filter(a => a.cat === cat), cr = l.filter(a => a.sev === 'critical').length, w = l.filter(a => a.sev === 'warning').length;
    return stat(`${CATS[cat].icon} ${CATS[cat].label}`, `${cr + w}件`, cr ? `緊急 ${cr}・注意 ${w}` : w ? `注意 ${w}` : 'なし', cr ? 'danger' : w ? 'warn' : 'good', `data-act="goto" data-view="team" data-team="issues" data-cat="${cat}"`);
  };
  const rows = units.map(u => {
    const al = alertsOfUnit(u, alerts), v = verdict(al), l = u.load, lv = u.type === 'member' ? (!isMe(u.id) && runningLive(u.id)) || liveOf(u.id) : null;
    const cnt = cat => al.filter(a => a.cat === cat && a.sev !== 'info').length;
    const next = tasksOfUnit(u).filter(t => t.due && t.state !== 'later').sort(taskSort)[0];
    const running = u.type === 'group' ? members().filter(m => m.groups.includes(u.id) && liveOf(m.id)?.timer).length : 0;
    const nowTxt = u.type === 'group' ? (running ? `<span class="live-dot"></span>${running}名が作業中` : '<span class="muted">—</span>')
      : lv?.timer ? `<span class="live-dot"></span>${esc(lv.timer.label || (u.id === me() ? timerName() : taskTitle(getTask(lv.timer.taskId))) || '作業中')} <span class="muted small">${fmtMin((now() - lv.timer.startedAt) / MIN_MS)}</span> ${stopForBtn(u.id)}`
        : `<span class="muted">${lv ? (lv.closed ? '終業' : `計測なし${u.id === me() ? '' : '・' + agoText(lv.at)}`) : '未接続'}</span>`;
    return { rank: { red: 0, yellow: 1, green: 2 }[v.level], pct: l?.pct || 0, html: `<tr><td>${signal(v)}</td><td><button class="link" data-act="unit-tasks" data-id="${esc(u.id)}">${esc(u.name)}</button><div class="muted small">${esc(u.sub)}</div></td><td class="cell-now">${nowTxt}</td><td>${l ? gauge(l) : ''}${l?.short ? `<div class="small danger-text">${fmtDay(l.short.due)}までに ${fmtMin(l.short.min)} 不足</div>` : l?.status === 'under' ? '<div class="small accent-text">余裕あり</div>' : ''}</td>
      <td class="num ${cnt('delay') ? 'danger-text' : 'muted'}">${cnt('delay') || '—'}</td><td class="num ${cnt('block') ? 'danger-text' : 'muted'}">${cnt('block') || '—'}</td><td>${next ? `<span class="${isOverdue(next) ? 'danger-text' : ''}">${esc(fmtDue(next.due))}</span> <span class="muted small clip">${esc(next.title)}</span>` : '<span class="muted">—</span>'}</td></tr>` };
  }).sort((a, b) => a.rank - b.rank || b.pct - a.pct);
  const ps = projects().filter(p => !p.archived).map(p => { const s = projectStatus(p), al = alerts.filter(a => a.projectId === p.id), v = verdict(al); return { p, s, v, al }; }).filter(x => x.s.open || x.v.level !== 'green')
    .sort((a, b) => ['red', 'yellow', 'green'].indexOf(a.v.level) - ['red', 'yellow', 'green'].indexOf(b.v.level) || (a.p.due || '9').localeCompare(b.p.due || '9'));
  const top = alerts.filter(a => a.sev === 'critical').concat(alerts.filter(a => a.sev === 'warning' && a.cat === 'block')).slice(0, 8);
  const ideas = rebalanceIdeas();
  setHtml($('#teamBody'), `
    <div class="headline">${headline(alerts, units)}</div>
    <div class="stat-row six">${['delay', 'block', 'load', 'stale', 'plan'].map(tile).join('')}${stat('🔀 競合', cf + '件', cf ? '選んでください' : 'なし', cf ? 'warn' : 'good', 'data-act="goto" data-view="team" data-team="conflicts"')}</div>
    <div class="over-grid">
      <section class="panel"><div class="panel-head"><h2>メンバーの状況</h2><span class="muted small">負荷は今後${c.windowDays}勤務日</span></div>
        <div class="x-scroll"><table class="grid"><thead><tr><th>判定</th><th>名前</th><th>いま</th><th>負荷</th><th class="num">遅延</th><th class="num">詰まり</th><th>直近の期限</th></tr></thead><tbody>${rows.map(r => r.html).join('')}</tbody></table></div></section>
      <section class="panel"><div class="panel-head"><h2>すぐ見たい問題</h2><button class="btn ghost small" data-act="goto" data-view="team" data-team="issues" data-cat="">すべて</button></div>${top.length ? top.map(a => alertRow(a, { who: true })).join('') : '<div class="empty">緊急の問題はありません 👍</div>'}</section>
      <section class="panel"><div class="panel-head"><h2>案件の状況</h2><span class="muted small">縦線＝本日までに終わっている予定</span></div>
        ${ps.length ? `<div class="x-scroll"><table class="grid"><thead><tr><th>判定</th><th>案件</th><th>進み</th><th>残り</th><th>期限</th><th class="num">遅延</th><th class="num">詰まり</th></tr></thead><tbody>${ps.map(({ p, s, v, al }) => `<tr><td>${signal(v)}</td><td><button class="link" data-act="edit-project" data-id="${esc(p.id)}">${esc(p.title)}</button></td><td>${progressBar(s)}</td><td class="nowrap">${s.open}件・${fmtMin(s.remainMin)}</td><td class="nowrap ${p.due && p.due < todayKey() ? 'danger-text' : ''}">${p.due ? esc(fmtDue(p.due)) : '—'}</td><td class="num">${al.filter(a => a.cat === 'delay' && a.sev !== 'info').length || '—'}</td><td class="num">${al.filter(a => a.cat === 'block').length || '—'}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">進行中の案件はありません</div>'}</section>
      <section class="panel"><div class="panel-head"><h2>仕事の種類ごと（横断）</h2></div>${kindTable(alerts)}</section>
      ${ideas.length ? `<section class="panel span-2"><div class="panel-head"><h2>振替の候補</h2><span class="muted small">過負荷の人の未着手タスクを、余裕のある人へ</span></div>${ideas.map(i => `<div class="notice-row"><span><b>${esc(i.from.name)}</b> → <b>${esc(i.to.name)}</b>　${esc(i.task.title)} <span class="muted small">残り ${fmtMin(i.rem)}・期限 ${esc(fmtDue(i.task.due))}${i.reasons.length ? `・${esc(i.reasons.join('・'))}` : ''}</span></span><button class="btn ghost small" data-act="rebalance" data-id="${esc(i.task.id)}" data-to="${i.to.type === 'member' ? 'm:' : 'g:'}${esc(i.to.id)}">この内容で開く</button></div>`).join('')}</section>` : ''}
    </div>`);
}
ACTIONS.rebalance = (el, id) => { openTaskDialog(id); $('#taskForm').elements.who.value = el.dataset.to; updateTaskHints(); };
ACTIONS['unit-tasks'] = (el, id) => {
  const v = getMember(id) ? (id === me() ? 'me' : 'm:' + id) : 'g:' + id;
  ui.taskState = 'all'; setView('tasks'); const s = $('#taskScope'); s.value = v; if (s.selectedIndex < 0) s.value = 'all'; renderTasks();
};
function kindTable(alerts) {
  const open = openTasks().filter(t => !t.outside), w0 = weekStart(now() - dayOffsetMs()) + dayOffsetMs(), sec = new Map();
  for (const r of recordsInRange(w0, now(), { team: true })) { const k = (r.taskId && store.ents.task.get(r.taskId)?.kind) || '（未割当）'; sec.set(k, (sec.get(k) || 0) + r.durationSec); }
  const kinds = [...new Set([...cfg().kinds, ...open.map(t => t.kind), ...sec.keys()])].map(k => ({ k, n: open.filter(t => t.kind === k), sec: sec.get(k) || 0 })).filter(x => x.n.length || x.sec);
  const max = Math.max(1, ...kinds.map(x => x.sec)), total = kinds.reduce((a, x) => a + x.sec, 0);
  if (!kinds.length) return '<div class="empty">まだデータがありません</div>';
  return `<div class="x-scroll"><table class="grid"><thead><tr><th>種類</th><th class="num">未完了</th><th class="num">遅延</th><th class="num">詰まり</th><th class="num">残り</th><th>今週の実績</th></tr></thead><tbody>${kinds.map(({ k, n, sec: s }) => {
    const ids = new Set(n.map(t => t.id)), cnt = c => new Set(alerts.filter(a => a.cat === c && a.sev !== 'info' && ids.has(a.taskId)).map(a => a.taskId)).size, d = cnt('delay'), b = cnt('block');
    return `<tr><td><button class="link" data-act="kind-tasks" data-id="${esc(k)}">${esc(k)}</button></td><td class="num">${n.length || '—'}</td><td class="num ${d ? 'danger-text' : 'muted'}">${d || '—'}</td><td class="num ${b ? 'danger-text' : 'muted'}">${b || '—'}</td><td class="num nowrap">${fmtMin(n.reduce((a, t) => a + remainMin(t), 0))}</td><td><span class="mini-bar"><b style="width:${s / max * 100}%"></b></span> <span class="small nowrap">${fmtDur(s)}（${pct(s, total)}%）</span></td></tr>`;
  }).join('')}</tbody></table></div>`;
}
ACTIONS['kind-tasks'] = (el, k) => { ui.taskState = 'all'; $('#taskScope').value = 'all'; $('#taskKindFilter').value = k; setView('tasks'); };

/* ================= 負荷 ================= */
function renderLoad() {
  const units = loadUnits(), c = cfg(), days = [];
  for (let k = todayKey(), i = 0; days.length < 10 && i < 60; k = addDaysKey(k, 1), i++) if (isWorkday(k)) days.push(k);
  const cell = (u, k) => {
    const d = u.load.days.find(x => x.key === k);
    if (!d) return '<td class="heat off">休</td>';
    const p = d.cap ? Math.round(d.min / d.cap * 100) : d.min > 0 ? 999 : 0, over = p > u.load.overPct;
    const tip = `${u.name} ${fmtDay(k)}：予定 ${fmtMin(d.min)} / 空き ${fmtMin(d.cap)}\n${d.tasks.slice(0, 8).map(t => '・' + t.title).join('\n')}`;
    return `<td class="heat ${over ? 'over' : ''}" style="--h:${Math.min(100, p)}%" title="${esc(tip)}">${p >= 999 ? '超過' : p ? p + '%' : ''}</td>`;
  };
  setHtml($('#teamBody'), `<section class="panel"><div class="panel-head"><h2>今後10勤務日の負荷</h2><span class="muted small">残り時間を「着手予定～期限」に均等に割り付けた見込み。マスに触れると内訳が出ます</span></div>
    <div class="x-scroll"><table class="grid heat-table"><thead><tr><th>名前</th>${days.map(k => `<th class="num">${fmtDay(k)}</th>`).join('')}<th>今後${c.windowDays}勤務日</th><th class="num">期限なし</th><th class="num">想定なし</th></tr></thead>
    <tbody>${units.filter(u => u.load).map(u => `<tr><td><button class="link" data-act="unit-tasks" data-id="${esc(u.id)}">${esc(u.name)}</button></td>${days.map(k => cell(u, k)).join('')}<td>${gauge(u.load)}</td><td class="num nowrap">${u.load.unscheduled ? fmtMin(u.load.unscheduled) : '—'}</td><td class="num ${u.load.noEst ? 'warn-text' : ''}">${u.load.noEst ? `<button class="link" data-act="noest" data-id="${esc(u.id)}" title="想定時間のないタスクの一覧を開く">${u.load.noEst}</button>` : '—'}</td></tr>`).join('')}</tbody></table></div>
    <p class="muted small">過負荷 ${c.overPct}% 超・タスク不足 ${c.underPct}% 未満で知らせます（設定 › チームの設定、メンバーごとにも変更可）。想定時間のないタスクは負荷に入りません（「想定なし」の数を押すと一覧が開きます。予定は数えません）。</p></section>
    <section class="panel mt"><div class="panel-head"><h2>時間外が避けられない見込み</h2></div>${units.filter(u => u.load?.short).map(u => `<div class="notice-row"><span><b>${esc(u.name)}</b>：${fmtDay(u.load.short.due)} までに終える仕事が ${fmtMin(u.load.short.need)}、それまでの空きは ${fmtMin(u.load.short.avail)}。<b class="danger-text">${fmtMin(u.load.short.min)} 不足</b></span><button class="btn ghost small" data-act="unit-tasks" data-id="${esc(u.id)}">タスクを見直す</button></div>`).join('') || '<div class="empty">ありません 👍</div>'}</section>`);
}

/* ================= 問題一覧 ================= */
/* 想定時間なしの一覧：担当ごとに並べ、その場で時間を入れられる */
let noEstHold = 0; // 保存した直後は描き直さない（次に押した所や、移った先の欄が消えないように）
const noEstBusy = () => !!$('#noEstList') && (now() < noEstHold || !!document.activeElement?.matches?.('#noEstList [data-noest]'));
function noEstRow(t) {
  const act = taskActualSec(t.id), q = t.quants.find(x => x.unit && num(x.plan)), s = q ? suggestEstimate(t.projectId, t.category, q.unit, num(q.plan)) : null;
  const sub = [projectTitle(t.projectId) || t.kind, t.category, STATE_LABELS[t.state], t.due ? `期限 ${fmtDue(t.due)}` : '期限なし', q && `${fmtQty(num(q.plan))}${q.unit}`, act ? `実績 ${fmtDur(act)}` : ''].filter(Boolean).map(esc).join('・');
  return `<div class="noest-row"><div><button class="link" data-act="edit-task" data-id="${esc(t.id)}">${esc(t.title)}</button><div class="small muted">${sub}</div></div>
    <span class="row-gap">${canEditTask(t) ? `${s?.min ? `<button class="mini-btn" data-noest-fill="${s.min}" title="過去の実績（${esc(s.label)}・${s.n}件）からの目安">目安 ${fmtMin(s.min)}</button>` : ''}<input data-noest="${esc(t.id)}" class="w-s" placeholder="30m / 1.5h" autocomplete="off" aria-label="${esc(t.title)} の想定時間"><span class="noest-ok" role="status"></span>` : ''}</span></div>`;
}
function noEstHtml() {
  const by = new Map();
  for (const t of noEstTasks().sort(taskSort)) { const g = t.assigneeId && maskBp(t.assigneeId) ? bpGroupsOf(t.assigneeId)[0] : t.assigneeId || t.groupId || ''; if (!by.has(g)) by.set(g, { name: assigneeLabel(t), list: [] }); by.get(g).list.push(t); }
  const order = [...members().map(m => m.id), ...groups().map(g => g.id)], pos = id => { const i = order.indexOf(id); return i < 0 ? 999 : i; };
  return `<div id="noEstList"><p class="muted small">想定時間（または想定日数）が入っていない未完了のタスクです。負荷の計算に入っていません。時間を入れて Enter で次へ進みます。予定（Calendar）・中断や保留（Later）・チーム外のタスクは除いています。</p>
    ${[...by].sort((a, b) => pos(a[0]) - pos(b[0])).map(([id, g]) => `<section class="panel mt" data-noest-who="${esc(id)}"><div class="panel-head"><h2>${esc(g.name)}（${g.list.length}）</h2></div>${g.list.map(noEstRow).join('')}</section>`).join('') || '<div class="empty mt">想定時間のないタスクはありません 👍</div>'}</div>`;
}
/* 入れた後も行は残して印を出す（次の欄へ移る間に並びが動かないように）。次に描き直した時に消える */
function saveNoEst(el) {
  const v = el.value.trim(), ok = $('.noest-ok', el.parentElement); if (!v || v === el.dataset.saved) return true;
  const min = parseEstimate(v); if (!min) { toast('想定時間は 30m / 1.5h / 15h のように入力してください'); return false; }
  el.dataset.saved = v; noEstHold = now() + 500; setTimeout(() => { if (ui.view === 'team' && ui.teamTab === 'issues') renderTeam(); }, 600);
  updateTask(el.dataset.noest, { estimateMin: min }); commit(); ok.textContent = `✓ ${fmtMin(min)}`; return true;
}
function bindNoEst() {
  const root = $('#teamBody');
  root.addEventListener('change', e => { if (e.target.matches('[data-noest]')) saveNoEst(e.target); });
  root.addEventListener('keydown', e => {
    if (!(e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) || e.isComposing || !e.target.matches('[data-noest]')) return;
    const all = $$('#noEstList [data-noest]'), next = all[all.indexOf(e.target) + 1]; if (e.key === 'Tab' && !next) return;
    e.preventDefault(); if (!saveNoEst(e.target)) return;
    if (next) next.focus(); else { e.target.blur(); noEstHold = 0; renderTeam(); }
  });
  root.addEventListener('click', e => { const b = e.target.closest('[data-noest-fill]'); if (!b) return; const i = $('[data-noest]', b.parentElement); i.value = estText(+b.dataset.noestFill); i.focus(); saveNoEst(i); });
}
ACTIONS.noest = (el, id) => { ui.teamTab = 'issues'; ui.issueCat = 'noest'; setView('team'); $(`[data-noest-who="${CSS.escape(id || '')}"]`)?.scrollIntoView({ block: 'center' }); };
function renderIssues() {
  if (ui.issueCat === 'noest' && noEstBusy()) return; // 入力している間は描き直さない（打ちかけの文字が消える）
  const all = teamAlerts().filter(a => !a.outside && (ui.showSnoozed ? true : !isSnoozed(a))), noest = ui.issueCat === 'noest', list = ui.issueCat ? all.filter(a => a.cat === ui.issueCat) : all;
  const hid = teamAlerts().filter(a => !a.outside && isSnoozed(a)).length;
  const sec = (sev, label) => { const l = list.filter(a => a.sev === sev); return l.length ? `<section class="panel mt"><div class="panel-head"><h2>${label}（${l.length}）</h2></div>${l.map(a => alertRow(a, { who: true })).join('')}</section>` : ''; };
  setHtml($('#teamBody'), `<div class="row-gap"><div class="seg" id="issueCats">${[['', 'すべて'], ...Object.entries(CATS).map(([k, v]) => [k, `${v.icon} ${v.label}`])].map(([k, l]) => `<button data-act="issue-cat" data-id="${k}" class="${ui.issueCat === k ? 'active' : ''}">${l}<span>${(k ? all.filter(a => a.cat === k) : all).length || ''}</span></button>`).join('')}<button data-act="issue-cat" data-id="noest" class="${noest ? 'active' : ''}">⏱ 想定時間なし<span>${noEstTasks().length || ''}</span></button></div>${hid && !noest ? `<button class="btn ghost small" data-act="show-snoozed">${ui.showSnoozed ? '隠した分を戻す' : `隠している ${hid}件 も表示`}</button>` : ''}</div>
    ${noest ? noEstHtml() : `${sec('critical', '🔴 緊急')}${sec('warning', '🟡 注意')}${sec('info', 'ℹ 参考')}${list.length ? '' : '<div class="empty mt">該当する問題はありません 👍</div>'}`}`);
}
ACTIONS['restore-ent'] = el => { restoreEnt(el.dataset.type, el.dataset.id); commit(); toast('元に戻しました'); };
ACTIONS['toggle-past'] = () => { ui.showPast = !ui.showPast; renderTeam(); };
ACTIONS['issue-cat'] = (el, id) => { ui.issueCat = id; renderTeam(); };
ACTIONS['show-snoozed'] = () => { ui.showSnoozed = !ui.showSnoozed; renderTeam(); };

/* ================= メンバー ================= */
/* 会社（自社が先、BP各社は登録順）→ 役割（マネージャ→リーダー→サブリーダー→BP責任者→メンバー）→ 番号 */
const ROLE_ORDER = { manager: 0, leader: 1, subleader: 2, bplead: 3, member: 4 };
const companyOf = m => bpGroupsOf(m.id)[0] || '';
function renderMembers() {
  const past = m => spanTo(m) < todayKey(), nPast = listEnt('member').filter(past).length + allGroups().filter(past).length;
  const grp = ui.memberGroup || '', mode = store.settings.memberSort || 'company';
  const gOrder = new Map(allGroups().map((g, i) => [g.id, i]));
  const all = listEnt('member').filter(m => (ui.showPast || !past(m)) && (!grp || m.groups.includes(grp)))
    .sort((a, b) => past(a) - past(b) || (mode === 'company' ? (companyOf(a) ? 1 + gOrder.get(companyOf(a)) : 0) - (companyOf(b) ? 1 + gOrder.get(companyOf(b)) : 0) || (ROLE_ORDER[a.role] ?? 9) - (ROLE_ORDER[b.role] ?? 9) : 0) || a.no - b.no);
  const own = allGroups().filter(g => g.kind === 'dept').map(g => g.name).join('・');
  const sections = [];
  for (const m of all) {
    const key = past(m) ? 'past' : mode === 'company' ? companyOf(m) || 'own' : 'all';
    if (sections.at(-1)?.key !== key) sections.push({ key, title: key === 'past' ? '退場した人' : key === 'own' ? `自社${own ? `（${own}）` : ''}` : key === 'all' ? '' : `BP：${groupName(key)}`, list: [] });
    sections.at(-1).list.push(m);
  }
  const card = m => `<article class="panel member-card ${activeOn(m) ? '' : 'archived'}" data-act="edit-member" data-id="${esc(m.id)}" tabindex="0" role="button"><div class="panel-head"><h3>${esc(m.name)} ${m.id === me() ? '<span class="chip ok">自分</span>' : ''}</h3><span class="muted small">${memberNo(m)}・${ROLE_LABELS[m.role] || ''}</span></div>
      <div class="task-meta">${m.groups.map(getGroup).filter(Boolean).map(g => `<span class="chip ${g.kind === 'bp' ? 'warn' : ''}">${esc(g.name)}</span>`).join('')}${teamPctOf(m) < 100 ? `<span class="chip outside">兼務・チーム ${teamPctOf(m)}%</span>` : ''}${m.daysOff.includes(todayKey()) ? '<span class="chip danger">本日休暇</span>' : ''}${spanLabel(m) ? `<span class="chip">${past(m) ? '退場 ' : spanFrom(m) > todayKey() ? '参画 ' : '退場予定 '}${esc(spanLabel(m))}</span>` : ''}</div>
      <dl class="kv">${m.mainWork ? `<dt>メイン担当</dt><dd>${esc(m.mainWork)}</dd>` : ''}${m.skills.length ? `<dt>経験</dt><dd>${m.skills.map(s => `${esc(s.name)}${num(s.years) ? ` ${num(s.years)}年` : ''}`).join('、')}</dd>` : ''}${m.certs.length ? `<dt>資格</dt><dd>${esc(m.certs.join('、'))}</dd>` : ''}</dl></article>`;
  const gs = allGroups().filter(g => ui.showPast || !past(g));
  setHtml($('#teamBody'), `<div class="toolbar"><button class="btn primary" data-act="edit-member" data-id="">＋ メンバー</button><button class="btn ghost" data-act="edit-group" data-id="">＋ グループ・会社</button>
    <label>所属 <select data-member-filter><option value="">全員</option>${options(gs.map(g => [g.id, g.name]), grp)}</select></label>
    <label>並び <select data-member-sort>${options([['company', '会社・役割ごと'], ['no', '番号順']], mode)}</select></label>
    ${nPast ? `<label class="check"><input type="checkbox" data-act="toggle-past" ${ui.showPast ? 'checked' : ''}> 退場・解散した分も表示（${nPast}）</label>` : ''}</div>
    <div class="group-chips">${allGroups().filter(g => ui.showPast || !past(g)).map(g => `<button class="chip chip-btn ${g.kind === 'bp' ? 'warn' : ''} ${past(g) ? 'past' : ''}" data-act="edit-group" data-id="${esc(g.id)}">${GROUP_LABELS[g.kind] || ''}：${esc(g.name)}（${members().filter(m => m.groups.includes(g.id)).length}名）${spanLabel(g) ? ` ${esc(spanLabel(g))}` : ''}</button>`).join('')}</div>
    ${all.length ? sections.map(sec => `${sec.title ? `<h3 class="member-sec">${esc(sec.title)} <span class="muted small">${sec.list.length}名</span></h3>` : ''}<div class="project-grid">${sec.list.map(card).join('')}</div>`).join('') : '<div class="empty">この所属のメンバーはいません</div>'}`);
  const fs = $('#teamBody [data-member-filter]'); if (fs) fs.onchange = () => { ui.memberGroup = fs.value; renderTeam(); };
  const ss = $('#teamBody [data-member-sort]'); if (ss) ss.onchange = () => { store.settings.memberSort = ss.value; saveSettings(); renderTeam(); };
}

/* ================= 競合 ================= */
function fmtValue(field, v) {
  if (field === 'ageMode') return AGE_MODES[v] || String(v);
  if (v === '' || v == null || v === 0) return field === 'doneAt' ? '未完了' : '（なし）';
  if (field === 'assigneeId' || field === 'leaderId' || field === 'createdBy') return personLabel(v);
  if (field === 'groupId') return groupName(v) || String(v);
  if (field === 'projectId') return projectTitle(v) || '（削除された案件）';
  if (['due', 'start', 'review'].includes(field)) return fmtDue(String(v));
  if (['estimateMin', 'budgetMin', 'capMin', 'baseMinutes'].includes(field)) return fmtMin(v);
  if (field === 'role') return ROLE_LABELS[v] || v; if (field === 'priority') return PRIORITY_LABELS[v] || v; if (field === 'repeat') return REPEAT_LABELS[v] || v; if (field === 'repeatDays') return repeatText({ repeat: 'weekly', repeatDays: v }, true);
  if (field === 'issue') return `${v.kind || ''}：${v.text || ''}`;
  if (field === 'groups') return v.map(groupName).join('、') || '（なし）';
  if (field === 'offWeekdays') return v.map(i => WEEKDAYS[i]).join('・');
  if (Array.isArray(v)) return v.map(x => x && typeof x === 'object' ? (x.unit ? `${x.unit} ${x.plan || ''}${x.done ? `（実績 ${x.done}）` : ''}` : x.date ? `${x.date} ${x.name}` : [x.name, x.value ?? x.years].filter(Boolean).join(' ')) : x).join('、') || '（なし）';
  if (typeof v === 'boolean') return v ? 'はい' : 'いいえ';
  return String(v);
}
const entTitle = c => c.type === 'task' ? c.e.title : c.type === 'project' ? c.e.title : c.type === 'config' ? 'チームの設定' : c.e.name || '';
const TYPE_LABELS = { task: 'タスク', project: '案件', member: 'メンバー', group: 'グループ', config: '設定', decision: '調停' };
function unionValues(c) {
  const out = [], seen = new Set();
  for (const o of c.options) for (const x of o.v || []) { const k = x && typeof x === 'object' ? x.id || x.date || CRDT.key(x) : x; if (!seen.has(k)) { seen.add(k); out.push(x); } }
  return out;
}
function renderConflicts() {
  const held = store.settings.heldConflicts, all = listConflicts(), list = all.filter(c => !!held[c.key] === ui.conflictHeld);
  const mineN = list.filter(c => c.options.some(o => o.by === me()) && c.options.some(o => o.by !== me())).length;
  const nHeld = all.filter(c => held[c.key]).length;
  setHtml($('#teamBody'), `<section class="panel"><div class="panel-head"><h2>競合：どちらを採用しますか</h2><div class="seg"><button data-act="cf-tab" data-id="" class="${ui.conflictHeld ? '' : 'active'}">未対応<span>${all.length - nHeld || ''}</span></button><button data-act="cf-tab" data-id="1" class="${ui.conflictHeld ? 'active' : ''}">保留<span>${nHeld || ''}</span></button></div></div>
    <p class="muted small">互いの変更を知らないまま、同じ項目を違う値に変えた場合だけここに並びます。選ばれるまでは新しい方の値で動きます。誰か1人が選べば、全員の画面から消えます。</p>
    ${list.length ? `<div class="btn-row"><button class="btn ghost" data-act="cf-all" data-id="win" ${mineN ? '' : 'disabled'}>🏆 全勝（すべて自分の値）</button><button class="btn ghost" data-act="cf-all" data-id="lose" ${mineN ? '' : 'disabled'}>🏳 全面降伏（すべて相手の値）</button><button class="btn ghost" data-act="cf-all" data-id="new">🕒 すべて新しい方</button>${ui.conflictHeld ? '<button class="btn ghost" data-act="cf-all" data-id="unhold">保留をすべて解除</button>' : '<button class="btn ghost" data-act="cf-all" data-id="hold">⏸ すべて保留</button>'}</div>` : `<div class="empty">${ui.conflictHeld ? '保留中の競合はありません' : '競合はありません 👍'}</div>`}</section>
    ${list.map(c => `<section class="panel mt conflict"><div class="panel-head"><h3>${esc(entTitle(c))} <span class="muted small">${TYPE_LABELS[c.type]}</span></h3><span class="chip">${esc(FIELD_LABELS[c.field] || c.field)}</span></div>
      <div class="cf-options">${c.options.map((o, i) => `<button class="cf-opt ${o.by === me() ? 'mine' : ''}" data-act="cf-pick" data-id="${esc(c.key)}" data-i="${i}"><span class="cf-val">${esc(o.text || fmtValue(c.field, o.v))}</span><span class="muted small">${o.by === me() ? '自分' : esc(personLabel(o.by))}・${new Date(o.at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}${i === 0 && c.field !== 'del' ? '・新しい方' : ''}</span><span class="cf-go">これを採用</span></button>`).join('')}</div>
      <div class="row-gap">${c.field !== 'del' && c.options.every(o => Array.isArray(o.v)) ? `<button class="btn ghost small" data-act="cf-union" data-id="${esc(c.key)}">両方を合わせる</button>` : ''}<button class="btn ghost small" data-act="cf-hold" data-id="${esc(c.key)}">${held[c.key] ? '保留を解除' : '⏸ 保留'}</button>${c.type === 'task' && !c.e.del ? `<button class="btn ghost small" data-act="edit-task" data-id="${esc(c.id)}">タスクを開く</button>` : ''}</div></section>`).join('')}`);
}
const findConflict = key => listConflicts().find(c => c.key === key);
ACTIONS['cf-tab'] = (el, id) => { ui.conflictHeld = !!id; renderTeam(); };
ACTIONS['cf-pick'] = (el, key) => { const c = findConflict(key); if (!c) return; resolveConflict(c, c.options[+el.dataset.i].v); delete store.settings.heldConflicts[key]; saveSettings(); commit(); toast('採用しました'); };
ACTIONS['cf-union'] = (el, key) => { const c = findConflict(key); if (!c) return; resolveConflict(c, unionValues(c)); delete store.settings.heldConflicts[key]; saveSettings(); commit(); toast('両方を合わせました'); };
ACTIONS['cf-hold'] = (el, key) => { const h = store.settings.heldConflicts; if (h[key]) delete h[key]; else h[key] = now(); saveSettings(); renderAll(); };
ACTIONS['cf-all'] = (el, how) => {
  const h = store.settings.heldConflicts, list = listConflicts().filter(c => !!h[c.key] === ui.conflictHeld);
  if (how === 'hold' || how === 'unhold') { list.forEach(c => { if (how === 'hold') h[c.key] = now(); else delete h[c.key]; }); saveSettings(); renderAll(); return; }
  const pick = c => {
    if (how === 'new') return c.options.slice().sort((a, b) => b.at - a.at)[0];
    const mine = c.options.filter(o => o.by === me()), other = c.options.filter(o => o.by !== me()).sort((a, b) => b.at - a.at);
    return mine.length && other.length ? (how === 'win' ? mine[0] : other[0]) : null; // 自分が当事者でない競合には触らない
  };
  const targets = list.map(c => [c, pick(c)]).filter(x => x[1]), skip = list.length - targets.length;
  const label = { win: 'すべて自分の値を採用', lose: 'すべて相手の値を採用', new: 'すべて新しい方を採用' }[how];
  if (!targets.length || !confirm(`${label}します（${targets.length}件）。よろしいですか？${skip ? `\n自分が当事者でない ${skip}件 はそのまま残します。` : ''}`)) return;
  targets.forEach(([c, o]) => { resolveConflict(c, o.v); delete h[c.key]; });
  saveSettings(); commit(); toast(`${targets.length}件を解決しました`);
};

/* ================= 履歴 ================= */
function renderHistory() {
  const from = addDays(now(), -14), ev = [];
  for (const d of listEnt('decision')) if (d.at > from) ev.push({ at: d.at, by: d.by, icon: '⚡', text: decisionText(d) + `　負荷 ${d.before}% → ${d.after}%`, warn: d.overAccepted });
  for (const t of tasks()) {
    if (t.doneAt > from) ev.push({ at: t.doneAt, by: t.m.d.doneAt?.[3], icon: '✅', text: `完了「${taskTitle(t)}」${outsideHidden(t) ? '' : t.quants.filter(q => num(q.done)).map(q => ` ${fmtQty(num(q.done))}${q.unit}`).join('')}` });
    if (t.assignedAt > from && t.assignedBy && t.assignedBy !== t.assigneeId) ev.push({ at: t.assignedAt, by: t.assignedBy, icon: '👤', text: `「${taskTitle(t)}」を ${assigneeLabel(t)} に割り当て` });
    for (const d of t.dueLog) if (d.at > from) ev.push({ at: d.at, by: d.by, icon: '📅', text: `「${taskTitle(t)}」の期日 ${fmtDue(d.from)} → ${d.to ? fmtDue(d.to) : 'なし'}${d.reason ? `（${d.reason}）` : ''}` });
    if (t.issue?.at > from) ev.push({ at: t.issue.at, by: t.issue.by, icon: '⛔', text: outsideHidden(t) ? `「${OUTSIDE_LABEL}」${t.issue.kind}` : `「${t.title}」${t.issue.kind}：${t.issue.text}` });
  }
  for (const r of store.recs.values()) if (spOf(r) === scope() && r.proxyBy && r.updatedAt > from) ev.push({ at: r.updatedAt, by: r.proxyBy, icon: '✍', text: `${personLabel(r.memberId)}さんの${r.source === 'stop-outside' || (r.source === 'stopped' && !r.del) ? '計測を代わりに停止' : `実績を代理で${r.del ? '削除' : '入力・修正'}`}（${fmtDay(r.startedAt)} ${fmtTime(r.startedAt)}–${fmtTime(r.endedAt)}）` });
  ev.sort((a, b) => b.at - a.at);
  const ds = listEnt('decision').filter(d => d.at > addDays(now(), -28));
  const intSec = recordsInRange(addDays(now(), -28), now(), { team: true }).filter(r => r.tags.includes(INTERRUPT_TAG) || store.ents.task.get(r.taskId)?.interrupt).reduce((a, r) => a + r.durationSec, 0);
  const byDay = new Map(); ev.slice(0, 150).forEach(e => { const k = dateKey(e.at); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(e); });
  const trash = isManager() ? ['task', 'project', 'member', 'group'].flatMap(type => [...store.ents[type].values()].filter(e => spOf(e) === scope() && e.del && e.m?.d?.del).map(e => ({ type, e, at: e.m.d.del[2], by: e.m.d.del[3] }))).sort((a, b) => b.at - a.at).slice(0, 40) : [];
  const TL = { task: 'タスク', project: '案件', member: 'メンバー', group: 'グループ' };
  const trashHtml = trash.length ? `<details class="panel mb trash"><summary><h2>🗑 削除したもの（${trash.length}）</h2><span class="muted small">誤って消したものは、ここから元に戻せます（サブリーダー以上）</span></summary>${trash.map(x => `<div class="trash-row"><span class="muted small">${fmtDay(x.at)} ${fmtTime(x.at)}</span><span class="chip">${TL[x.type]}</span><span class="trash-name">${esc(x.e.title || x.e.name || '')} <span class="muted small">${esc(x.by ? personLabel(x.by) : '')}が削除</span></span><button class="mini-btn" data-act="restore-ent" data-type="${x.type}" data-id="${esc(x.e.id)}">元に戻す</button></div>`).join('')}</details>` : '';
  setHtml($('#teamBody'), `${trashHtml}<div class="stat-row">${stat('割り込みの調整', ds.length + '件', '直近4週間')}${stat('無理を承知の割当', ds.filter(d => d.overAccepted).length + '件', '直近4週間', ds.some(d => d.overAccepted) ? 'warn' : '')}${stat('割り込みに使った時間', fmtDur(intSec), '直近4週間')}</div>
    ${[...byDay].map(([k, l]) => `<section class="panel mt"><h2>${fmtDay(k)}</h2>${l.map(e => `<div class="hist-row ${e.warn ? 'warn-text' : ''}"><span class="muted small">${fmtTime(e.at)}</span><span>${e.icon}</span><span>${esc(e.text)} <span class="muted small">${esc(e.by ? personLabel(e.by) : '')}</span></span></div>`).join('')}</section>`).join('') || '<div class="empty">直近2週間の動きはありません</div>'}`);
}
