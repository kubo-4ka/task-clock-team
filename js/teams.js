'use strict';
/* 複数のチーム：チームの印・表示するチームの切り替え・つなぐ／やめる。1チームだけの人には何も出さない */

const RO_MSG = 'このチームは「見るだけ」でつないでいるため、変更できません';
/* 最初のチームの sid は空文字なので、選択肢の値・data 属性では ~ で表す */
const spKey = sid => sid || '~';
const spFrom = v => v === '~' ? '' : v;
const safeName = s => s.replace(/[\\/:*?"<>|\s]+/g, '_');
/* 自分が決まっていて、その情報も手元にある */
const meKnown = () => myTeams().some(t => getMember(t.me));

const TEAM_COLORS = [0, 2, 5, 6, 3, 1, 4, 7];
const teamColor = sid => `var(--p${TEAM_COLORS[Math.max(0, teamList().findIndex(t => t.sid === sid)) % 8]})`;
const teamTag = sid => `<span class="chip team-tag" style="--pc:${teamColor(sid)}" title="チーム">${esc(teamName(sid))}</span>`;
/* 自分の画面（全チームの合算）でだけ、どのチームのものかを付ける */
const teamMark = e => ui.own && isMulti() ? teamTag(spOf(e)) : '';

/* ---------- 表示するチームの切り替え ---------- */
function setViewTeam(sid) {
  if (sid === viewSid() || !teamList().some(t => t.sid === sid)) return;
  store.settings.curSid = sid; saveSettings();
  Object.assign(ui, { standupGroup: '', memberGroup: '', openGroups: null }); $('#recWho').value = '';
}
function renderTeamBar() {
  const multi = isMulti(), v = ui.view, el = $('#teamBar'), cur = viewSid();
  const show = multi && (['team', 'projects', 'report'].includes(v) || (v === 'records' && teamList().some(t => canSeeOthers(t.sid)))
    || (v === 'tasks' && !taskOwn()) || (v === 'settings' && eachMine(() => isManager()).some(Boolean)));
  el.hidden = !show;
  if (show) setHtml(el, `<span class="muted small">${v === 'records' ? 'メンバーを選ぶチーム' : v === 'settings' ? '設定するチーム' : '表示するチーム'}</span><div class="seg scroll-x">${teamList().filter(t => v !== 'records' || canSeeOthers(t.sid)).map(t => `<button data-act="view-team" data-sid="${esc(spKey(t.sid))}" class="${t.sid === cur ? 'active' : ''}" style="--pc:${teamColor(t.sid)}"><i class="team-dot"></i>${esc(teamName(t.sid))}${t.me ? '' : '<small class="muted"> 見るだけ</small>'}</button>`).join('')}</div>`);
  // タスクの追加先・絞り込み
  const list = myTeams(), opts = options(list.map(t => [spKey(t.sid), teamName(t.sid)]), spKey(mainSid()));
  $$('[data-capture] select[name=team]').forEach(s => { s.hidden = list.length < 2; if (s._html === opts) return; const c = s.value; setHtml(s, opts); if (c && list.some(t => spKey(t.sid) === c)) s.value = c; });
  const tf = $('#taskTeamFilter'); setOptions('#taskTeamFilter', '<option value="">すべてのチーム</option>' + options(list.map(t => [spKey(t.sid), teamName(t.sid)])));
  tf.hidden = list.length < 2 || !taskOwn();
}
const canSeeOthers = sid => !!meIn(sid) && within(sid, () => isManager() || isBpLead());
ACTIONS['view-team'] = el => { setViewTeam(spFrom(el.dataset.sid)); renderAll(); };

/* ---------- ボタンの処理を、そのデータのチームの中で動かす ---------- */
const RO_BLOCK = new Set(['new-task', 'take', 'done', 'issue', 'play', 'copy-task', 'split-task', 'rebalance', 'restore-ent', 'cf-pick', 'cf-union', 'cf-all', 'add-hol', 'del-hol', 'csv-import']);
function sidOfId(id) {
  if (!id) return null;
  for (const type of ['task', 'member', 'project', 'group']) { const e = store.ents[type].get(id); if (e) return spOf(e); }
  const r = store.recs.get(id); return r ? spOf(r) : null;
}
function runAction(el) {
  const act = el.dataset.act, id = el.dataset.id, sid = sidOfId(id) ?? scope();
  const adds = ['edit-member', 'edit-group', 'edit-project'].includes(act) && !id; // 「＋ メンバー」など
  if (!canWriteTo(sid) && (adds || (RO_BLOCK.has(act) && act !== 'new-task'))) { toast(RO_MSG); return; }
  return within(sid, () => ACTIONS[act]?.(el, id));
}

/* ---------- 設定 › 共有フォルダ の、チームごとの行 ---------- */
function teamRows() {
  const main = mainSid();
  return `<div class="team-rows">${teamList().map(t => { const m = getMember(t.me), k = esc(spKey(t.sid)); return `<div class="team-row">
    <div class="row-gap">${teamTag(t.sid)}${t.me ? `<span>${m ? `${esc(m.name)}（${ROLE_LABELS[m.role]}）` : ''}</span>${t.sid === main ? '<span class="chip ok" title="新しいタスクと、タスクを決めずに計測した記録の入り先">メイン</span>' : ''}` : '<span class="chip">見るだけ</span>'}<span class="spacer"></span>
      ${t.me && t.sid !== main ? `<button class="btn ghost small" data-act="team-main" data-sid="${k}">メインにする</button>` : ''}${t.me ? '' : `<button class="btn ghost small" data-act="team-join" data-sid="${k}">メンバーとして入る…</button>`}
      ${DEMO ? '' : `<button class="btn ghost small" data-act="choose-dir" data-sid="${k}">フォルダを選び直す</button><button class="btn ghost small" data-act="team-leave" data-sid="${k}">接続をやめる…</button>`}</div>
    <div class="sync-status-one" data-sync-of="${k}">${syncChips(t.sid)}</div>
    <label class="small muted">この端末での呼び名（空欄ならチーム名） <input data-team-alias="${k}" value="${esc(t.alias || '')}" placeholder="${esc(store.ents.config.get(cfgKey(t.sid))?.name || t.dirName || '')}" autocomplete="off"></label></div>`; }).join('')}</div>
    <p class="muted small">ホーム・タスク・自分の記録には、メンバーとして入っている全チームの自分の分が出ます。タスクの実績は、そのタスクのあるチームのフォルダだけに書きます。</p>`;
}
document.addEventListener('change', e => { const i = e.target.closest('[data-team-alias]'); if (i) { patchTeam(spFrom(i.dataset.teamAlias), { alias: i.value.trim() }); i.blur(); renderAll(); } });
ACTIONS['team-main'] = el => { store.settings.mainSid = spFrom(el.dataset.sid); saveSettings(); toast(`メインのチームを「${teamName(mainSid())}」にしました`); renderAll(); };
ACTIONS['team-join'] = el => showJoinTeam(spFrom(el.dataset.sid));
ACTIONS['team-add'] = async () => {
  try { const sid = await addTeamDir(); if (sid) showJoinTeam(sid, true); } catch (e) { if (e.name !== 'AbortError') toast(e.message, null, 9000); }
  renderSyncChip(); renderAll();
};
/* 選び直しで別のチームのフォルダを選んだ時：つなぎ替えずに、チームを足すかを聞く */
async function offerAddTeam(e) {
  if (!hasMe()) { toast(e.message, null, 9000); return; }
  if (!confirm(`${e.message}。\nデータが混ざるため、今のチームとのつなぎ替えはできません。\n\nもう1つのチームとして追加しますか？（今のチームはそのまま残ります）`)) return;
  try { const sid = await addTeamDir(e.dir); if (sid) showJoinTeam(sid, true); } catch (x) { toast(x.message, null, 9000); }
}
ACTIONS['team-leave'] = async el => {
  const sid = spFrom(el.dataset.sid), name = teamName(sid), y = syncOf(sid);
  if (!myTeams().some(t => t.sid !== sid)) { toast('メンバーとして入っているチームが1つも無くなるため、やめられません。すべてやめる時は「危険な操作」から消去してください', null, 9000); return; }
  if (store.timer.running && timerSid() === sid) { toast(`「${name}」の作業を計測中です。先に停止してください`); return; }
  if (meIn(sid)) await withBusy('最後の変更を書き出しています…', () => y.run({ request: true }));
  const unsaved = meIn(sid) && (!y.S.dir || y.S.status !== 'ok' || y.S.dirty.state || y.S.dirty.months.size);
  if (!confirm(`「${name}」との接続をやめます。\nこのPCにある「${name}」のデータを消します。共有フォルダの中身は残ります（つなぎ直せば戻ります）。${unsaved ? '\n\n⚠ まだ共有フォルダに書き出せていない変更があり、それは失われます。' : ''}\n\nよろしいですか？`)) return;
  await withBusy('接続をやめています…', () => removeTeam(sid)); toast(`「${name}」との接続をやめました`); renderSyncChip(); renderAll();
};

/* ---------- 足したチームで、自分はどの人か ---------- */
function showJoinTeam(sid, fresh = false) {
  const el = $('#overlay'), myNames = new Set(eachMine(t => [cmpKey(memberName(t.me))]));
  const ms = within(sid, members).sort((a, b) => myNames.has(cmpKey(b.name)) - myNames.has(cmpKey(a.name)));
  el.hidden = false;
  el.innerHTML = `<div class="onboard panel"><h2>「${esc(teamName(sid))}」での自分を選ぶ</h2>
    <p class="muted small">このチームの仕事もする人は、一覧から自分を選びます。番号や役割がチームごとに違っていても、この端末では同じ「自分」として扱います。状況を見るだけなら「見るだけにする」を選んでください。</p>
    ${ms.length ? `<div class="ob-members">${ms.map(m => `<button class="btn ${myNames.has(cmpKey(m.name)) ? 'primary' : 'ghost'}" data-jt="${esc(m.id)}">${memberNo(m)} ${esc(m.name)} <small>${esc(ROLE_LABELS[m.role] || '')}</small></button>`).join('')}</div>` : '<p class="warn-text small">まだメンバーが登録されていません。</p>'}
    <details class="mt" ${ms.length ? '' : 'open'}><summary class="small">一覧に自分がいない場合（自分で登録する）</summary><form id="jtForm" class="row-gap"><input name="name" required class="grow" autocomplete="off" aria-label="名前" value="${esc(memberName(meIn(mainSid())))}"><select name="role" aria-label="役割">${options(Object.entries(ROLE_LABELS).filter(([k]) => !ms.length || ['member', 'bplead'].includes(k)), 'member')}</select><button class="btn primary">登録して入る</button></form></details>
    <div class="row-gap mt"><button class="btn ghost" id="jtView">見るだけにする</button>${fresh ? '<button class="btn ghost" id="jtCancel">つなぐのをやめる</button>' : ''}</div></div>`;
  const close = () => { el.hidden = true; renderSyncChip(); renderAll(); };
  const join = id => { patchTeam(sid, { me: id, since: now() }); syncOf(sid).markAll(); schedulePush(500); };
  const sure = who => promptDialog({ title: 'この人として入りますか？', ok: 'この人として入る', text: `チーム：${teamName(sid)}\n利用者：${who}\n\nこのチームのタスクにつけた記録は、この人のものになります。間違えた時は、設定 › 共有フォルダ で接続をやめて、つなぎ直してください。` });
  $$('[data-jt]', el).forEach(b => { b.onclick = async () => { const m = getMember(b.dataset.jt); if (m && await sure(`${memberNo(m)} ${m.name}（${ROLE_LABELS[m.role] || ''}）`)) { join(m.id); close(); toast(`「${teamName(sid)}」に ${m.name} さんとして入りました`); } }; });
  $('#jtForm').onsubmit = async e => {
    e.preventDefault(); const f = e.target.elements, name = f.name.value.trim(), role = f.role.value, id = uid('m');
    if (!name || !await sure(`${name}（${ROLE_LABELS[role]}・新しく登録）`)) return;
    join(id); within(sid, () => { createEnt('member', { name, role, no: nextMemberNo(), createdBy: id, from: todayKey() }, id); commit(); }); close(); toast(`「${teamName(sid)}」に登録しました`);
  };
  $('#jtView').onclick = close;
  if (fresh) $('#jtCancel').onclick = async () => { await withBusy('つなぐのをやめています…', () => removeTeam(sid)); close(); };
}
