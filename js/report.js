'use strict';
/* 集計：生産性・時間の内訳・日別・予実・工数表・報告テキスト */

const rep = {};
function periodRange(p) {
  const t = now() - dayOffsetMs(), o = dayOffsetMs();
  const [a, b, label] = {
    today: () => [dayStart(t), dayEnd(t), '今日'], week: () => [weekStart(t), addDays(weekStart(t), 7) - 1, '今週'], lastweek: () => [addDays(weekStart(t), -7), weekStart(t) - 1, '先週'],
    month: () => [monthStart(t), monthEnd(t), '今月'], lastmonth: () => { const s = monthStart(monthStart(t) - 1); return [s, monthEnd(s), '先月']; }, quarter: () => [dayStart(addDays(t, -91)), dayEnd(t), '直近3か月'],
    fy: () => { const d = new Date(t), y = d.getMonth() < 3 ? d.getFullYear() - 1 : d.getFullYear(); return [new Date(y, 3, 1).getTime(), dayEnd(t), `${y}年度`]; },
    year: () => [monthStart(new Date(new Date(t).getFullYear(), new Date(t).getMonth() - 11, 1).getTime()), dayEnd(t), '直近1年'],
    custom: () => { const f = parseDateKey($('#rFrom').value), e = parseDateKey($('#rTo').value), x = Number.isNaN(f) ? monthStart(t) : f, y = Number.isNaN(e) ? t : e; return [dayStart(Math.min(x, y)), dayEnd(Math.max(x, y)), '任意期間']; }
  }[p]();
  return [a + o, b + o, label];
}
function reportFilter(from, to) {
  const who = $('#rWho').value, proj = $('#rProject').value, kind = $('#rKind').value;
  const person = who.startsWith('m:') ? id => id === who.slice(2) : who.startsWith('g:') ? id => inGroup(id, who.slice(2)) : () => true;
  const taskOk = t => (!proj || t?.projectId === proj) && (!kind || t?.kind === kind);
  // 期間中に参画していた人（途中参画・退場はその日数だけ基準に入れる）
  const a = dateKey(from - dayOffsetMs()), b = dateKey(to - dayOffsetMs()), ms = listEnt('member').filter(m => person(m.id) && overlaps(m, a, b));
  const headsOn = k => ms.reduce((s, m) => s + (activeOn(m, k) ? teamPctOf(m) / 100 : 0), 0);
  return {
    rec: r => person(r.memberId) && !isOutsideRec(r) && ((!proj && !kind) || taskOk(store.ents.task.get(r.taskId))), task: t => !t.outside && taskOk(t) && (!who || (t.assigneeId && person(t.assigneeId)) || (who.startsWith('g:') && t.groupId === who.slice(2))),
    label: [who && $('#rWho').selectedOptions[0]?.text, proj && RP(proj), kind].filter(Boolean).join('・'), who, person, heads: ms.length, headsOn
  };
}
const D = s => fmtDur(s, $('#rUnit').value);
/* 集計での案件の表し方（通称／識別コード／正式名称） */
const RP = id => projName(id, $('#rPName').value || 'short');
const recProj = r => { const t = store.ents.task.get(r.taskId); return t?.projectId && !outsideHidden(t) ? RP(t.projectId) : levelsOf(r)[0]; };
const P_AXES = {
  pc: t => [RP(t.projectId) || NO_PROJECT, t.category || '（工程なし）'], c: t => [t.category || '（工程なし）'], p: t => [RP(t.projectId) || NO_PROJECT],
  m: t => [assigneeLabel(t), t.category || '（工程なし）'], k: t => [t.kind || '（なし）'], month: t => [dateKey(t.doneAt).slice(0, 7), t.category || '（工程なし）']
};
function axisPath(r, axis) {
  const t = store.ents.task.get(r.taskId), lv = levelsOf(r);
  if (axis === 'project') return [[recProj(r)]];
  if (axis === 'project2') return [[recProj(r), lv[1] || '（工程なし）']];
  if (axis === 'kind') return [[t?.kind || '（未割当）']];
  if (axis === 'member') return [[personLabel(r.memberId), recProj(r)]];
  if (axis === 'group') return (getMember(r.memberId)?.groups.map(groupName).filter(Boolean) || []).map(g => [g, t?.kind || '（未割当）']).concat(getMember(r.memberId)?.groups.length ? [] : [['（所属なし）', t?.kind || '（未割当）']]);
  if (axis === 'tag') return r.tags.length ? r.tags.map(x => [x]) : [['（タグなし）']];
  return [[lv.filter(Boolean).join(' › ')]];
}
function buildTree(recs, axis) {
  const root = { kids: new Map(), sec: 0 };
  for (const r of recs) {
    root.sec += r.durationSec;
    for (const path of axisPath(r, axis)) { let n = root; for (const name of path) { if (!n.kids.has(name)) n.kids.set(name, { name, sec: 0, kids: new Map(), color: recColor(r) }); n = n.kids.get(name); n.sec += r.durationSec; } }
  }
  return root;
}
const sortedKids = n => [...n.kids.values()].sort((a, b) => b.sec - a.sec);

function renderReport() {
  const [from, to, label] = periodRange($('#rPeriod').value), F = reportFilter(from, to), axis = $('#rAxis').value, unit = $('#rUnit').value;
  if (store.settings.durUnit !== unit) { store.settings.durUnit = unit; saveSettings(); }
  const recs = recordsInRange(from, to).filter(F.rec), sec = recs.reduce((a, r) => a + r.durationSec, 0);
  const done = tasks().filter(t => t.doneAt >= from && t.doneAt <= to && F.task(t));
  const prod = productivity(from, to, F.task, P_AXES[$('#pAxis').value]);
  // 時間外は働き過ぎを見るため、チーム外の作業も含めた勤務全体で数える
  let over = 0;
  const allRecs = recordsInRange(from, to).filter(r => F.person(r.memberId)), outSec = allRecs.filter(isOutsideRec).reduce((a, r) => a + r.durationSec, 0);
  const byM = new Map(); for (const r of recs) { if (!byM.has(r.memberId)) byM.set(r.memberId, []); byM.get(r.memberId).push(r); }
  const byAll = new Map(); for (const r of allRecs) { if (!byAll.has(r.memberId)) byAll.set(r.memberId, []); byAll.get(r.memberId).push(r); }
  for (const l of byAll.values()) for (const [k, v] of dailyTotals(l)) over += Math.max(0, v.actual - baseSecOf(k));
  const dueIn = tasks().filter(t => t.due && F.task(t) && parseDateKey(dueKey(t)) >= dayStart(from) && parseDateKey(dueKey(t)) <= Math.min(to, now()));
  const onTime = dueIn.filter(t => t.doneAt && dateKey(t.doneAt) <= dueKey(t)).length;
  Object.assign(rep, { from, to, label, F, recs, sec, done, prod, over, axis });
  $('#reportStats').innerHTML = [stat('実績合計', D(sec), `${label}${F.label ? '・' + F.label : ''}`), stat('完了', done.length + '件', `未完了 ${openTasks().filter(F.task).length}件`), stat('期限を守れた割合', dueIn.length ? Math.round(onTime / dueIn.length * 100) + '%' : '—', `期限が来た ${dueIn.length}件中 ${onTime}件`, dueIn.length && onTime / dueIn.length < .7 ? 'warn' : ''), stat('時間外', D(over), '基準時間の超過＋休日作業（チーム外も含む勤務全体）', over > 0 ? 'warn' : ''), stat('チーム外', D(outSec), '兼務先などの時間。上の集計には含めません'), stat('タスク未割当', D(recs.filter(r => !store.ents.task.has(r.taskId)).reduce((a, r) => a + r.durationSec, 0)), '実績のうち')].join('');

  // 生産性
  $('#productivity').innerHTML = prod.rows.length ? `<div class="x-scroll"><table class="grid"><thead><tr><th>内容</th><th class="num">数量</th><th class="num">実績時間</th><th class="num">生産性</th><th class="num">予定比</th><th class="num">タスク</th></tr></thead><tbody>${prod.rows.map(r => `<tr><td>${esc(r.path.join(' › '))}</td><td class="num nowrap"><b>${fmtQty(r.qty)}</b> ${esc(r.unit)}</td><td class="num">${D(r.sec)}</td><td class="num nowrap"><b>${r.rate ? fmtQty(r.rate) : '—'}</b> ${esc(r.unit)}/時</td><td class="num ${r.estMin && r.sec / 60 > r.estMin * 1.2 ? 'danger-text' : ''}">${r.estMin && r.sec ? Math.round(r.sec / 60 / r.estMin * 100) + '%' : '—'}</td><td class="num">${r.tasks}${r.noTime ? ` <span class="muted small" title="実績時間の記録がないため計算から除外">（時間なし ${r.noTime}）</span>` : ''}</td></tr>`).join('')}</tbody></table></div><p class="muted small">期間内に完了したタスクが対象です。時間は、期間の外も含むそのタスクの全実績。1つのタスクに複数の単位がある場合は、それぞれに同じ時間を使います。予定比は「実績時間 ÷ 想定時間」。</p>` : `<div class="empty">この期間に完了した、数量つきのタスクはありません。タスクの「数量」（例：300 ステップ）を入れて完了すると自動で集計されます</div>`;
  if (prod.noQty) $('#productivity').innerHTML += `<p class="warn-text small">数量の実績が未入力の完了タスクが ${prod.noQty}件 あります。</p>`;

  // 内訳
  const tree = buildTree(recs, axis), tops = sortedKids(tree), max = Math.max(1, ...tops.map(n => n.sec));
  const row = (n, s) => `<div class="bar-row"><span class="name ${s ? 'sub' : ''}" title="${esc(n.name)}">${esc(n.name)}</span><span class="bar-track" style="--pc:${['project', 'project2'].includes(axis) ? n.color : 'var(--accent)'}"><b style="width:${pct(n.sec, max)}%"></b></span><span class="bar-val">${D(n.sec)} <small>${pct(n.sec, tree.sec)}%</small></span></div>`;
  $('#breakdown').innerHTML = tops.length ? tops.slice(0, 40).map(n => row(n) + sortedKids(n).slice(0, 8).map(k => row(k, true)).join('')).join('') + (['tag', 'group'].includes(axis) ? '<p class="muted small">1件が複数に入るため、合計は100%を超えることがあります</p>' : '') : '<div class="empty">この条件の記録はありません</div>';

  // 日別（2か月を超える期間は月別）
  const days = dailyTotals(recs), keys = []; const one = byM.size === 1 && F.who.startsWith('m:');
  for (let k = dateKey(from - dayOffsetMs()); k <= dateKey(Math.min(to, now()) - dayOffsetMs()) && keys.length < 400; k = addDaysKey(k, 1)) keys.push(k);
  const baseOf = k => isWorkday(k) ? cfg().baseMinutes * 60 * F.headsOn(k) : 0, wk = keys.filter(isWorkday), avgHeads = wk.length ? wk.reduce((s, k) => s + F.headsOn(k), 0) / wk.length : 0;
  const headsTxt = one ? '' : `（${F.heads}名・兼務の割合と参画期間を反映して 平均${Math.round(avgHeads * 10) / 10}人分）`;
  $('#dailyChart').closest('.panel').querySelector('h2').textContent = keys.length > 62 ? '月別' : '日別';
  if (keys.length > 62) {
    const months = new Map();
    for (const k of keys) { const mk = k.slice(0, 7), v = months.get(mk) || { act: 0, base: 0, over: 0 }; const a = days.get(k)?.actual || 0, b = baseOf(k); v.act += a; v.base += b; v.over += Math.max(0, a - b); months.set(mk, v); }
    const mmax = Math.max(1, ...[...months.values()].map(v => Math.max(v.act, v.base * 1.1)));
    $('#dailyHint').textContent = `縦線＝チームでの基準${headsTxt}・赤＝基準を超えた時間と休日作業の合計`;
    $('#dailyChart').innerHTML = [...months].map(([mk, v]) => `<div class="daily-row"><span class="d">${+mk.slice(5)}月</span><span class="daily-track"><b style="width:${pct(v.act - v.over, mmax)}%"></b><b class="over" style="width:${pct(v.over, mmax)}%"></b>${v.base ? `<i class="base" style="left:${pct(v.base, mmax)}%"></i>` : ''}</span><span class="v">${v.act ? D(v.act) : ''}</span></div>`).join('');
  } else {
  const dmax = Math.max(...keys.map(k => baseOf(k) * 1.15), ...[...days.values()].map(v => v.actual));
  $('#dailyHint').textContent = `縦線＝チームでの基準${one ? '時間' : headsTxt}・赤い日付＝休日`;
  $('#dailyChart').innerHTML = keys.map(k => { const v = days.get(k)?.actual || 0, hol = holidayName(k), b = hol ? 0 : baseOf(k); return `<div class="daily-row ${hol ? 'weekend' : ''}" title="${esc(hol)}"><span class="d">${fmtDay(k)}</span><span class="daily-track"><b style="width:${pct(Math.min(v, b), dmax)}%"></b><b class="over" style="width:${pct(Math.max(0, v - b), dmax)}%"></b>${b ? `<i class="base" style="left:${pct(b, dmax)}%"></i>` : ''}</span><span class="v">${v ? D(v) : ''}</span></div>`; }).join('');
  }

  // 予実
  const touched = new Set(recs.map(r => r.taskId)); done.forEach(t => touched.add(t.id));
  const est = [...touched].map(getTask).filter(t => t && estMinOf(t)).map(t => ({ t, est: estMinOf(t) * 60, act: taskActualSec(t.id), rem: remainMin(t) * 60 })).sort((a, b) => (b.act + b.rem - b.est) - (a.act + a.rem - a.est));
  renderPhaseTable(est);
  const dn = est.filter(x => x.t.doneAt), sumE = dn.reduce((a, x) => a + x.est, 0), ratio = sumE ? dn.reduce((a, x) => a + x.act, 0) / sumE : 0;
  $('#estimateTable').innerHTML = est.length ? `${dn.length ? `<p class="small">完了 ${dn.length}件の 実績÷想定 ＝ <b>${ratio.toFixed(2)}倍</b>。${ratio > 1.2 ? '想定はこの倍率を掛けると現実に近づきます。' : ratio < .8 ? '想定に余裕があります。' : '想定の精度は良好です。'}</p>` : ''}<div class="x-scroll"><table class="grid"><thead><tr><th>タスク</th><th>担当</th><th>期限</th><th class="num">想定</th><th class="num">実績</th><th class="num">残り</th><th class="num">見込みとの差</th></tr></thead><tbody>${est.slice(0, 40).map(x => { const d = x.act + x.rem - x.est; return `<tr><td>${x.t.doneAt ? '✓ ' : ''}<button class="link" data-act="edit-task" data-id="${esc(x.t.id)}">${esc(x.t.title)}</button> <span class="muted small">${esc(RP(x.t.projectId))}</span></td><td class="nowrap">${esc(assigneeLabel(x.t))}</td><td class="nowrap ${isOverdue(x.t) ? 'danger-text' : ''}">${esc(fmtDue(x.t.due))}</td><td class="num">${D(x.est)}</td><td class="num">${D(x.act)}</td><td class="num">${x.rem ? D(x.rem) : '—'}</td><td class="num ${d > 60 ? 'danger-text' : 'muted'}">${d > 60 ? '+' : d < -60 ? '-' : ''}${D(Math.abs(d))}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="empty">想定時間を入れたタスクを計測すると、ここに予実が出ます</div>';
  renderMatrix(); $('#reportText').textContent = reportText();
}
/* 案件 × 工程ごとに 想定・実績・残り をまとめる（工程ごとの見積の当たり外れを見る） */
function renderPhaseTable(est) {
  const g = new Map();
  for (const x of est) {
    const p = RP(x.t.projectId); if (!p) continue;
    const k = p + '\u0000' + (x.t.category || '（工程なし）'), v = g.get(k) || { p, c: x.t.category || '（工程なし）', color: x.t.projectId, est: 0, act: 0, rem: 0, n: 0, done: 0, estDone: 0, actDone: 0 };
    v.est += x.est; v.act += x.act; v.rem += x.rem; v.n++; if (x.t.doneAt) { v.done++; v.estDone += x.est; v.actDone += x.act; } g.set(k, v);
  }
  const order = cfg().categories, ci = c => { const i = order.indexOf(c); return i < 0 ? 99 : i; };
  const rows = [...g.values()].sort((a, b) => a.p.localeCompare(b.p, 'ja') || ci(a.c) - ci(b.c));
  if (!rows.length) { $('#phaseTable').innerHTML = '<div class="empty">案件・工程・想定時間のあるタスクが対象です</div>'; return; }
  let last = '';
  $('#phaseTable').innerHTML = `<div class="x-scroll"><table class="grid"><thead><tr><th>案件</th><th>工程</th><th class="num">タスク</th><th class="num">想定</th><th class="num">実績</th><th class="num">残り</th><th class="num">見込み ÷ 想定</th><th class="num">完了分の 実績 ÷ 想定</th></tr></thead><tbody>${rows.map(v => {
    const r = v.est ? (v.act + v.rem) / v.est : 0, rd = v.estDone ? v.actDone / v.estDone : 0, head = v.p !== last; last = v.p;
    const cls = x => x > 1.2 ? 'danger-text' : x && x < .85 ? 'ok-text' : '';
    return `<tr class="${head ? 'grp-top' : ''}"><td class="nowrap">${head ? `<span class="chip proj" style="--pc:${projColor(v.color)}">${esc(v.p)}</span>` : ''}</td><td>${esc(v.c)}</td><td class="num">${v.done}/${v.n}</td><td class="num">${D(v.est)}</td><td class="num">${D(v.act)}</td><td class="num">${v.rem ? D(v.rem) : '—'}</td><td class="num ${cls(r)}"><b>${r ? Math.round(r * 100) + '%' : '—'}</b></td><td class="num ${cls(rd)}">${rd ? Math.round(rd * 100) + '%' : '—'}</td></tr>`;
  }).join('')}</tbody></table></div><p class="muted small">見込み ＝ 実績 ＋ 残り。120%を超える工程は赤、85%未満は緑。</p>`;
}
function matrixData() {
  const rows = new Map(), cols = new Map();
  for (const r of rep.recs) { const p = personLabel(r.memberId), c = recProj(r) || NO_PROJECT; if (!rows.has(p)) rows.set(p, new Map()); const m = rows.get(p); m.set(c, (m.get(c) || 0) + r.durationSec); cols.set(c, (cols.get(c) || 0) + r.durationSec); }
  return { rows, cols: [...cols].sort((a, b) => b[1] - a[1]).map(x => x[0]), colSum: cols };
}
function renderMatrix() {
  const { rows, cols, colSum } = matrixData();
  $('#matrix').innerHTML = rows.size ? `<table class="grid"><thead><tr><th>名前</th>${cols.map(c => `<th class="num">${esc(c)}</th>`).join('')}<th class="num">合計</th></tr></thead><tbody>${[...rows].map(([p, m]) => `<tr><td class="nowrap">${esc(p)}</td>${cols.map(c => `<td class="num">${m.has(c) ? D(m.get(c)) : ''}</td>`).join('')}<td class="num"><b>${D([...m.values()].reduce((a, b) => a + b, 0))}</b></td></tr>`).join('')}</tbody><tfoot><tr><th>合計</th>${cols.map(c => `<th class="num">${D(colSum.get(c))}</th>`).join('')}<th class="num">${D(rep.sec)}</th></tr></tfoot></table>` : '<div class="empty">記録がありません</div>';
}
function reportText() {
  const { from, to, label, F, sec, done, over, recs } = rep, L = [];
  const al = visibleAlerts().filter(a => a.sev !== 'info' && a.cat !== 'data' && (a.taskId ? F.task(getTask(a.taskId)) : !F.who && !$('#rProject').value && !$('#rKind').value));
  L.push(`■ 状況報告 ${label}（${fmtDayFull(from)}～${fmtDayFull(Math.min(to, now()))}）${F.label ? ` ${F.label}` : ''}`, `実績 ${D(sec)} / 完了 ${done.length}件${over ? ` / 時間外 ${D(over)}` : ''}`);
  const prod = productivity(from, to, F.task).rows.filter(r => r.sec);
  if (prod.length) { L.push('', '■ 生産性'); prod.slice(0, 15).forEach(r => L.push('・' + productivityLine(r))); }
  const tree = buildTree(recs, 'project');
  if (tree.sec) { L.push('', '■ 時間の内訳'); sortedKids(tree).slice(0, 12).forEach(n => L.push(`・${n.name}  ${D(n.sec)}（${pct(n.sec, tree.sec)}%）`)); }
  if (done.length) { L.push('', `■ 完了（${done.length}件）`); done.sort((a, b) => a.doneAt - b.doneAt).slice(0, 40).forEach(t => L.push(`・${RP(t.projectId) ? `[${RP(t.projectId)}] ` : ''}${t.title}（${assigneeLabel(t)}）`)); }
  const sec2 = (cat, title) => { const l = al.filter(a => a.cat === cat); if (l.length) { L.push('', `■ ${title}（${l.length}件）`); l.slice(0, 20).forEach(a => L.push(`・${a.title}${a.taskId ? `（${assigneeLabel(getTask(a.taskId))}）` : ''}：${a.label} ${a.detail}`)); } };
  sec2('delay', '遅延'); sec2('block', '課題・詰まり'); sec2('load', '負荷');
  const nx = openTasks().filter(t => t.due && F.task(t) && dueKey(t) >= todayKey() && dueKey(t) <= addDaysKey(todayKey(), 7)).sort(taskSort);
  if (nx.length) { L.push('', `■ 今後7日の予定（${nx.length}件）`); nx.slice(0, 30).forEach(t => L.push(`・${fmtDue(t.due)} ${t.title}（${assigneeLabel(t)}）`)); }
  return L.join('\n');
}
const saveCsv = (name, rows) => downloadText(`${name}_${stamp()}.csv`, '﻿' + rows.map(r => r.map(v => csvEscape(csvSafe(v))).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
/* 表計算ソフトで数式として実行されないようにする */
const csvSafe = v => typeof v === 'string' && /^[=+\-@\t]/.test(v) ? "'" + v : v;
const h2 = s => (s / 3600).toFixed(2);
ACTIONS['csv-productivity'] = () => saveCsv('生産性_' + rep.label, [['内容', '数量', '単位', '実績時間(h)', '1時間あたり', '想定時間(h)', 'タスク数'], ...rep.prod.rows.map(r => [r.path.join(' > '), r.qty, r.unit, h2(r.sec), r.rate.toFixed(2), (r.estMin / 60).toFixed(2), r.tasks])]);
ACTIONS['csv-matrix'] = () => { const { rows, cols } = matrixData(); saveCsv('工数表_' + rep.label, [['名前', ...cols, '合計'], ...[...rows].map(([p, m]) => [p, ...cols.map(c => h2(m.get(c) || 0)), h2([...m.values()].reduce((a, b) => a + b, 0))])]); };
ACTIONS['csv-records'] = () => saveCsv('実績明細_' + rep.label, [['日付', '開始', '終了', '時間(h)', 'メンバー', '所属', '大分類', '案件', '案件の識別コード', '案件の正式名称', '工程', 'タスク', 'タグ', 'メモ'], ...rep.recs.filter(r => r.id !== '__running').sort((a, b) => a.startedAt - b.startedAt).map(r => { const t = store.ents.task.get(r.taskId), lv = levelsOf(r), p = t && !outsideHidden(t) ? getProject(t.projectId) : null; return [bizDayKey(r.startedAt), fmtTime(r.startedAt), fmtTime(r.endedAt), h2(r.durationSec), personLabel(r.memberId), (getMember(r.memberId)?.groups || []).map(groupName).join(' '), t?.kind || '', recProj(r) || '', p?.code || '', p?.formal || '', lv[1] || '', lv[2] || '', r.tags.join(' '), r.note]; })]);
ACTIONS['copy-report'] = () => copyText($('#reportText').textContent);
