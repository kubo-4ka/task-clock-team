'use strict';
/* CSV の取り込み・書き出し（メンバー・所属・案件・タスク）
 * - 書き出しは UTF-8（BOM付き）。Excel でそのまま開ける
 * - 取り込みは UTF-8 / Shift_JIS を自動で判別。見出しは別名も受け付ける（WBS の列名をそのまま使えるように）
 * - 1行ずつ確かめ、おかしい行だけを理由付きで外す。取り込む前に確認画面を出す
 * - ID 列があればその行を更新、なければ 名前（案件は識別コード→通称、タスクは 案件＋タスク名）で探し、なければ追加
 * - 空欄のセルは「変えない」（更新のとき）。列ごと無いものも変えない */

const CSV_TYPES = {
  group: { label: '所属', file: '所属' },
  member: { label: 'メンバー', file: 'メンバー' },
  project: { label: '案件', file: '案件' },
  task: { label: 'タスク', file: 'タスク' }
};
const CSV_ORDER = ['group', 'member', 'project', 'task']; // 参照される側から取り込む
const GROUP_KIND_LABELS = { team: 'チーム', dept: '自社・部署', bp: 'BP会社' };

/* 見出し：[項目, 書き出す見出し, 受け付ける別名…]（比較は空白・記号・括弧内を除いて行う） */
const CSV_COLS = {
  group: [['id', 'ID'], ['name', '名前', '所属名', 'グループ名', '会社名', 'チーム名'], ['kind', '種類', '区分'], ['from', '開始日', '開始'], ['to', '終了日', '終了'], ['note', 'メモ', '備考']],
  member: [['id', 'ID'], ['no', '番号', '社員番号'], ['name', '名前', '氏名', 'メンバー', '担当者名'], ['role', '役割', 'ロール'], ['groups', '所属', 'グループ', '会社', 'チーム'],
    ['mainWork', 'メイン担当', '主担当'], ['skills', '経験分野', 'スキル'], ['certs', '資格'], ['cap', '1日の作業時間(h)', '作業時間', '稼働時間'], ['teamPct', 'チームに関わる割合(%)', '割合', '参画率', '兼務割合'],
    ['from', '参画開始日', '参画日', '開始日'], ['to', '退場日', '終了日', '参画終了日'], ['note', 'メモ', '備考']],
  project: [['id', 'ID'], ['title', '案件名', '通称', '案件', 'プロジェクト名', 'プロジェクト'], ['code', '識別コード', 'コード', '案件コード', 'プロジェクトコード'], ['formal', '正式名称', '正式名'],
    ['due', '期限', '納期', '終了予定'], ['budget', '予算工数(h)', '予算工数', '予算'], ['leader', '責任者', 'PM', 'リーダー'], ['tags', '既定のタグ', 'タグ'], ['archived', 'アーカイブ', '完了'], ['note', 'メモ', '備考']],
  task: [['id', 'ID'], ['project', '案件', '案件名', 'プロジェクト', '案件コード', '識別コード'], ['wbs', 'WBS番号', 'WBS', 'No', '項番'], ['title', 'タスク名', 'タスク', '作業名', '作業項目', '項目名', '件名', '作業内容'],
    ['kind', '大分類', '分類'], ['category', '工程', 'フェーズ', 'カテゴリ'], ['who', '担当', '担当者', 'アサイン'], ['state', '状態', 'ステータス'], ['priority', '優先度'],
    ['start', '着手予定', '開始予定', '開始日', '予定開始', '開始予定日'], ['due', '期限', '終了予定', '終了日', '予定終了', '期日', '終了予定日', '納期'],
    ['estimate', '想定時間(h)', '想定時間', '予定工数(h)', '予定工数', '見積工数', '見積', '工数(h)', '工数'], ['estDays', '想定工数(人日)', '人日', '予定工数(人日)', '工数(人日)'],
    ['progress', '進捗(%)', '進捗', '進捗率'], ['repeat', '繰り返し'], ['outside', 'チーム外'], ['groupOk', 'グループ宛てで問題なし'], ['tags', 'タグ'], ['note', 'メモ', '備考']]
};
const colKey = s => nfkc(String(s || '')).toLowerCase().replace(/[（(][^）)]*[）)]/g, '').replace(/[\s_\-・:：.。]/g, '');
function mapHeader(type, header) {
  const idx = {};
  header.forEach((h, i) => {
    const k = colKey(h), raw = nfkc(String(h || '')).replace(/\s/g, '');
    for (const [f, ...names] of CSV_COLS[type]) {
      if (idx[f] !== undefined) continue;
      if (names.some(n => colKey(n) === k)) { idx[f] = i; break; }
    }
    if (type === 'task' && /人日/.test(raw) && idx.estDays === undefined && idx.estimate === i) { idx.estDays = i; delete idx.estimate; } // 「工数（人日）」は人日として読む
  });
  return idx;
}
/* 見出しから種類を当てる（ファイル名も手がかりにする） */
function guessType(name, header) {
  for (const t of CSV_ORDER) if (name.includes(CSV_TYPES[t].file)) return t;
  const score = t => { const m = mapHeader(t, header); return Object.keys(m).length + (t === 'task' && m.title !== undefined ? 3 : 0) + (t === 'member' && m.role !== undefined ? 2 : 0) + (t === 'project' && m.code !== undefined ? 2 : 0) + (t === 'group' && m.kind !== undefined ? 2 : 0); };
  return CSV_ORDER.reduce((a, t) => score(t) > score(a) ? t : a, 'task');
}

/* ---------- 値の読み取り ---------- */
const raw = s => String(s ?? '').trim(); // 自由記述（名前・メモ等）は入力のまま
const cell = s => nfkc(raw(s)); // 日付・数・区分の読み取り用
function parseDateCell(s) {
  s = cell(s); if (!s) return '';
  let m;
  if (/^\d{5}(\.\d+)?$/.test(s)) { const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(+s) * DAY_MS); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; } // Excel のシリアル値
  if ((m = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?/.exec(s))) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  if ((m = /^(\d{1,2})[/月](\d{1,2})日?/.exec(s))) return `${new Date().getFullYear()}-${pad(+m[1])}-${pad(+m[2])}`;
  return null;
}
function parseDueCell(s) {
  const d = parseDateCell(s); if (!d) return d;
  const m = /(\d{1,2}):(\d{2})\s*$/.exec(cell(s)); return m ? `${d}T${pad(+m[1])}:${m[2]}` : d;
}
function parseHoursCell(s) { // 時間（h）。1.5 / 1:30 / 90分 / 1.5h / 2時間
  s = cell(s).toLowerCase(); if (!s) return '';
  let m;
  if ((m = /^(\d+):(\d{1,2})$/.exec(s))) return +m[1] * 60 + +m[2];
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(parseFloat(s) * 60);
  const e = parseEstimate(s.replace(/hours?|時間/, 'h').replace(/mins?|minutes?/, 'm')); return e || null;
}
function parsePctCell(s) { s = cell(s).replace('%', ''); if (!s) return ''; const n = parseFloat(s); if (!Number.isFinite(n)) return null; return Math.round(n <= 1 && s.includes('.') ? n * 100 : n); }
const parseBool = s => /^(1|true|yes|y|はい|○|〇|◯|✓|✔|済|完了|on|する)$/i.test(cell(s));
const splitList = s => raw(s).split(/[;；、,，/／\n]+/).map(x => x.trim()).filter(Boolean);
const byLabel = (labels, s) => { const v = cell(s), k = colKey(v); return Object.keys(labels).find(x => x === v || colKey(labels[x]) === k || colKey(x) === k); };
const STATE_ALIASES = { inbox: ['inbox', '受信箱', '未振り分け'], next: ['next', '未着手', '新規', '着手', '進行中', '作業中', '対応中', '実施中', 'todo', '未対応'], waiting: ['waiting', '待ち', '回答待ち', '確認待ち', '保留中'], calendar: ['calendar', '予定', '日時固定'], later: ['later', '後で', '保留', '凍結', 'いつか'], done: ['done', '完了', '済', '終了', 'クローズ', 'closed', '完'] };
const parseState = s => { const k = colKey(s); return Object.keys(STATE_ALIASES).find(st => STATE_ALIASES[st].some(a => colKey(a) === k)); };

/* ---------- 文字コード ---------- */
async function readCsvFile(file) {
  const buf = await file.arrayBuffer(), u8 = new Uint8Array(buf);
  let text, enc = 'UTF-8';
  if (u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF) text = new TextDecoder('utf-8').decode(u8.subarray(3));
  else if (u8[0] === 0xFF && u8[1] === 0xFE) { text = new TextDecoder('utf-16le').decode(u8.subarray(2)); enc = 'UTF-16'; }
  else { try { text = new TextDecoder('utf-8', { fatal: true }).decode(u8); } catch { text = new TextDecoder('shift_jis').decode(u8); enc = 'Shift_JIS'; } }
  const sep = text.split('\n', 1)[0].includes('\t') && !text.split('\n', 1)[0].includes(',') ? '\t' : ','; // Excel の「テキスト（タブ区切り）」も受ける
  const rows = (sep === '\t' ? text.split(/\r?\n/).map(l => l.split('\t')) : parseCsv(text)).filter(r => r.some(c => cell(c)));
  return { rows, enc };
}

/* 繰り返しの欄：「毎週 月・水10:00・金（休日を除く）」も受ける（書き出しと同じ形） */
function parseRepeatCell(s) {
  const v = nfkc(s); if (/^(なし|-)$/.test(v)) return { repeat: '', repeatDays: '' };
  if (/^毎週/.test(v)) {
    const body = v.slice(2).replace(/\(?\s*(休日|祝日)[^)]*\)?/, ''), re = /([日月火水木金土])(?:曜日?)?\s*(\d{1,2}:\d{2})?/g;
    const days = new Map([...body.matchAll(re)].map(m => [WEEKDAYS.indexOf(m[1]), (m[2] || '').padStart(m[2] ? 5 : 0, '0')]));
    return body.replace(re, '').replace(/[\s・、,()]/g, '') ? null : { repeat: 'weekly', repeatDays: formatRepeatDays({ days, skip: /休日|祝日/.test(v) }) };
  }
  const k = byLabel(REPEAT_LABELS, v); return k ? { repeat: k, repeatDays: '' } : null;
}

/* ---------- 1行ずつ確かめて、変更内容を作る ---------- */
const findGroup = name => { const k = cmpKey(name); return allGroups().find(g => cmpKey(g.name) === k); };
const findMember = name => { const k = cmpKey(name), n = cell(name).toUpperCase(); return listEnt('member').find(m => cmpKey(m.name) === k || memberNo(m) === n); };
const findProjectBy = s => { const k = cmpKey(s); return k ? projects().find(p => (p.code && cmpKey(p.code) === k) || cmpKey(p.title) === k || (p.formal && cmpKey(p.formal) === k)) : null; };

function planRows(type, rows, ctx) {
  const [header, ...body] = rows, idx = mapHeader(type, header), out = [];
  const keyCol = { group: 'name', member: 'name', project: 'title', task: 'title' }[type];
  if (idx[keyCol] === undefined && idx.id === undefined) return { idx, header, out, fatal: `「${CSV_COLS[type].find(c => c[0] === keyCol)[1]}」の列が見つかりません（1行目は見出しにしてください）` };
  body.forEach((r, i) => {
    const line = i + 2, errs = [], f = {}, get = k => { if (idx[k] === undefined) return undefined; const v = raw(r[idx[k]]); return /^'[=+\-@]/.test(v) ? v.slice(1) : v; };
    ctx.line = line;
    try { planRow(type, get, f, errs, ctx); } catch (e) { errs.push(e.message); }
    let target = f._target; delete f._target;
    if (!errs.length && !target && !f._create) errs.push('名前（タスク名）が空です');
    const same = target && !errs.length && Object.keys(f).filter(k => !k.startsWith('_')).every(k => k !== 'doneAt' && JSON.stringify(f[k]) === JSON.stringify(target[k])) && !f._newProject;
    out.push({ line, cells: r, fields: f, target, errs, act: errs.length ? 'error' : same ? 'same' : target ? 'update' : 'create' });
  });
  return { idx, header, out };
}
function planRow(type, get, f, errs, ctx) {
  const id = get('id'), set = (k, v, bad) => { if (v === undefined || v === '') return; if (v === null) errs.push(bad); else f[k] = v; };
  if (type === 'group') {
    const name = get('name'); if (!id && name && ctx.newGroups.has(cmpKey(name))) { errs.push('同じ所属が上の行にもあります'); return; }
    f._target = (id && getGroup(id)) || (name && findGroup(name));
    if (f._target?.del) errs.push('削除済みのものです');
    if (name) f.name = name; if (!f._target) f._create = !!name;
    const kind = get('kind'); if (kind) { const k = byLabel(GROUP_KIND_LABELS, kind) || (/bp|協力|パートナー/i.test(kind) ? 'bp' : /部|課|自社/.test(kind) ? 'dept' : null); set('kind', k, `種類「${kind}」が分かりません（チーム／自社・部署／BP会社）`); }
    set('from', parseDateCell(get('from')), `開始日「${get('from')}」が日付ではありません`); set('to', parseDateCell(get('to')), `終了日「${get('to')}」が日付ではありません`);
    if (get('note') !== undefined && get('note') !== '') f.note = get('note');
    if (f._create) ctx.newGroups.set(cmpKey(name), { id: '(new)', name });
  } else if (type === 'member') {
    const name = get('name'); f._target = (id && getMember(id)) || (name && findMember(name));
    if (!f._target && name) { if (ctx.newMembers.has(cmpKey(name))) { errs.push(`同じ名前の人が ${ctx.newMembers.get(cmpKey(name))}行目にもあります`); return; } ctx.newMembers.set(cmpKey(name), ctx.line); }
    if (f._target?.del) errs.push('削除済みのものです');
    if (name) f.name = name; if (!f._target) f._create = !!name;
    const role = get('role'); if (role) set('role', byLabel(ROLE_LABELS, role) || null, `役割「${role}」が分かりません（${Object.values(ROLE_LABELS).join('／')}）`);
    const gs = get('groups'); if (gs) { const ids = [], miss = []; for (const n of splitList(gs)) { const g = findGroup(n) || ctx.newGroups.get(cmpKey(n)); g ? ids.push(g.id === '(new)' ? 'new:' + n : g.id) : miss.push(n); } if (miss.length) errs.push(`所属「${miss.join('、')}」がありません（先に所属を取り込むか、登録してください）`); else f.groups = ids; }
    if (get('mainWork')) f.mainWork = get('mainWork');
    const sk = get('skills'); if (sk) f.skills = splitList(sk).map(x => { const m = /^(.+?)[:：]?\s*(\d+(?:\.\d+)?)\s*年?$/.exec(nfkc(x)); return m ? { name: m[1].trim(), years: +m[2] } : { name: x, years: '' }; }).map((x, i) => ({ id: 's' + i, ...x }));
    const ce = get('certs'); if (ce) f.certs = splitList(ce);
    const cap = get('cap'); if (cap) set('capMin', parseHoursCell(cap), `1日の作業時間「${cap}」が時間ではありません`);
    const tp = get('teamPct'); if (tp) { const v = parsePctCell(tp); set('teamPct', v === null || v < 0 || v > 100 ? null : v, `チームに関わる割合「${tp}」は 0～100 で入れてください`); }
    set('from', parseDateCell(get('from')), `参画開始日「${get('from')}」が日付ではありません`); set('to', parseDateCell(get('to')), `退場日「${get('to')}」が日付ではありません`);
    if (get('note')) f.note = get('note');
  } else if (type === 'project') {
    const title = get('title'), code = get('code');
    f._target = (id && getProject(id)) || (code && findProjectBy(code)) || (title && findProjectBy(title)) || (code && ctx.newProjects.get(cmpKey(code))) || (title && ctx.newProjects.get(cmpKey(title)));
    if (f._target?.id === '(new)') { errs.push('同じ案件が上の行にもあります'); return; }
    if (f._target?.del) errs.push('削除済みのものです');
    if (title) f.title = title; else if (!f._target && code) f.title = code;
    if (!f._target) f._create = !!(title || code);
    if (code) f.code = code; if (get('formal')) f.formal = get('formal');
    set('due', parseDateCell(get('due')), `期限「${get('due')}」が日付ではありません`);
    const b = get('budget'); if (b) set('budgetMin', parseHoursCell(b), `予算工数「${b}」が時間ではありません`);
    const ld = get('leader'); if (ld) { const m = findMember(ld); m ? f.leaderId = m.id : errs.push(`責任者「${ld}」がメンバーにいません`); }
    if (get('tags')) f.tags = parseTagText(get('tags'));
    if (get('archived')) f.archived = parseBool(get('archived'));
    if (get('note')) f.note = get('note');
    if (f._create) { if (code) ctx.newProjects.set(cmpKey(code), { id: '(new)' }); if (title) ctx.newProjects.set(cmpKey(title), { id: '(new)' }); }
  } else {
    const wbs = get('wbs'); let title = get('title');
    if (title && wbs && !title.startsWith(wbs)) title = `${wbs} ${title}`; // WBS番号はタスク名の頭に付ける
    const pj = get('project'); let projectId;
    if (pj) { const p = findProjectBy(pj); if (p) projectId = p.id; else if (ctx.newProjects.has(cmpKey(pj))) projectId = 'new:' + pj; else { projectId = 'create:' + pj; f._newProject = pj; } }
    f._target = (id && getTask(id)) || (title && tasks().find(t => cmpKey(t.title) === cmpKey(title) && (projectId === undefined ? true : t.projectId === projectId)));
    if (f._target && (f._target.del || outsideHidden(f._target))) { errs.push(f._target.del ? '削除済みのものです' : 'チーム外タスクは取り込めません'); return; }
    if (title) f.title = title; if (projectId !== undefined) f.projectId = projectId;
    if (!f._target) f._create = !!title;
    if (f._create) { const k = `${projectId || ''}\u0000${cmpKey(title)}`; if (ctx.newTasks.has(k)) { errs.push(`同じ案件・タスク名が ${ctx.newTasks.get(k)}行目にもあります`); return; } ctx.newTasks.set(k, ctx.line); }
    const kind = get('kind'); if (kind) f.kind = kind;
    if (get('category')) f.category = get('category');
    const who = get('who');
    if (who && !(f._target && who === assigneeLabel(f._target))) {
      if (/^(なし|未定|-|－|—)$/.test(who)) Object.assign(f, { assigneeId: '', groupId: '' });
      else { const m = findMember(who), g = !m && findGroup(who); m ? Object.assign(f, { assigneeId: m.id, groupId: f._target?.groupId && inGroup(m.id, f._target.groupId) ? f._target.groupId : bpGroupsOf(m.id)[0] || '' }) : g ? Object.assign(f, { assigneeId: '', groupId: g.id }) : errs.push(`担当「${who}」がメンバー・所属にいません`); }
    }
    const st = get('state'); if (st) { const s = parseState(st); if (!s) errs.push(`状態「${st}」が分かりません（Inbox／Next／Waiting／Calendar／Later／完了）`); else if (s === 'done') { if (!f._target?.doneAt) f.doneAt = now(); } else { f.state = s; if (f._target?.doneAt) f.doneAt = 0; } }
    const pr = get('priority'); if (pr) set('priority', byLabel(PRIORITY_LABELS, pr) || null, `優先度「${pr}」が分かりません（高／中／低）`);
    set('start', parseDateCell(get('start')), `着手予定「${get('start')}」が日付ではありません`);
    set('due', parseDueCell(get('due')), `期限「${get('due')}」が日付ではありません`);
    const es = get('estimate'); if (es) set('estimateMin', parseHoursCell(es), `想定時間「${es}」が時間ではありません（1.5 や 1:30）`);
    const ed = get('estDays'); if (ed) { const d = parseFloat(ed); Number.isFinite(d) ? (f.estimateMin = Math.round(d * cfg().baseMinutes)) : errs.push(`想定工数（人日）「${ed}」が数ではありません`); }
    const pg = get('progress'); if (pg) { const v = parsePctCell(pg); set('progress', v === null || v < 0 || v > 100 ? null : v, `進捗「${pg}」は 0～100 で入れてください`); }
    const rp = get('repeat'); if (rp) { const r = parseRepeatCell(rp); r ? Object.assign(f, r) : errs.push(`繰り返し「${rp}」が分かりません（毎日／勤務日ごと／毎週／毎週 月・水10:00／毎月）`); };
    if (get('outside')) f.outside = parseBool(get('outside'));
    if (get('groupOk')) f.groupOk = parseBool(get('groupOk'));
    if (get('tags')) f.tags = parseTagText(get('tags'));
    if (get('note')) f.note = get('note');
    if (f._create && !f.state && !f.doneAt) f.state = f.due || f.start ? 'next' : 'inbox';
  }
}

/* ---------- 書き出し ---------- */
const csvText = rows => '﻿' + rows.map(r => r.map(v => csvEscape(csvSafe(v))).join(',')).join('\r\n') + '\r\n';
const hoursOut = min => min ? String(+(min / 60).toFixed(2)) : '';
function csvRowsOf(type) {
  const head = CSV_COLS[type].filter(c => !(type === 'task' && ['wbs', 'estDays'].includes(c[0]))).map(c => c[1]);
  if (type === 'group') return [head, ...allGroups().map(g => [g.id, g.name, GROUP_KIND_LABELS[g.kind] || g.kind, g.from, g.to === MAX_DAY ? '' : g.to, g.note])];
  if (type === 'member') return [head, ...listEnt('member').sort((a, b) => a.no - b.no).map(m => [m.id, memberNo(m), m.name, ROLE_LABELS[m.role] || m.role, m.groups.map(groupName).filter(Boolean).join(';'), m.mainWork, m.skills.map(s => s.years ? `${s.name}:${s.years}` : s.name).join(';'), m.certs.join(';'), hoursOut(m.capMin), m.teamPct, m.from, m.to === MAX_DAY ? '' : m.to, m.note])];
  if (type === 'project') return [head, ...projects().map(p => [p.id, p.title, p.code, p.formal, p.due, hoursOut(p.budgetMin), memberName(p.leaderId), p.tags.join(' '), p.archived ? '○' : '', p.note])];
  return [head, ...tasks().filter(t => !outsideHidden(t)).sort((a, b) => projectTitle(a.projectId).localeCompare(projectTitle(b.projectId), 'ja') || (a.start || a.due || '9').localeCompare(b.start || b.due || '9')).map(t => [t.id, getProject(t.projectId)?.code || projectTitle(t.projectId), t.title, t.kind, t.category, t.assigneeId || t.groupId ? (t.assigneeId ? assigneeLabel(t) : groupName(t.groupId)) : '', t.doneAt ? '完了' : STATE_LABELS[t.state], PRIORITY_LABELS[t.priority], t.start, t.due, hoursOut(t.estimateMin), t.progress || '', repeatText(t, true), t.outside ? '○' : '', t.groupOk ? '○' : '', t.tags.join(' '), t.note])];
}
/* ひな形：見出しと記入例 */
/* 列の区分：埋めてほしい列と、アプリが入れる列（ひな形の見出しに付ける。括弧の中は取り込みで無視される） */
const CSV_REQ = { group: { name: '必須' }, member: { name: '必須' }, project: { title: '通称か識別コードのどちらかは必須', code: '通称か識別コードのどちらかは必須' }, task: { title: '必須' } };
const CSV_AUTO = { group: ['id'], member: ['id', 'no'], project: ['id'], task: ['id'] };
const csvMark = (type, key) => CSV_REQ[type][key] || (CSV_AUTO[type].includes(key) ? '空欄でよい・アプリが付ける' : '');
function csvTemplate(type) {
  const head = CSV_COLS[type].filter(c => !(type === 'task' && c[0] === 'estDays')).map(c => c[1] + (csvMark(type, c[0]) ? `（${csvMark(type, c[0])}）` : ''));
  const ex = {
    group: [['', '伊勢チーム', 'チーム', '2026-04-01', '', ''], ['', '天龍ソフト', 'BP会社', '', '', '協力会社']],
    member: [['', '', '高雄', 'マネージャ', '伊勢チーム', '全体管理', 'Java:10;DB設計:5', '情報処理安全確保支援士', '7.5', '70', '2026-04-01', '', ''], ['', '', '青葉', 'メンバー', '天龍ソフト;伊勢チーム', '販売管理 設計', '', '', '', '100', '', '', '']],
    project: [['', '販売管理刷新', 'PJ-2025-014', '基幹販売管理システム再構築プロジェクト', '2027-03-31', '2400', '高雄', '', '', '']],
    task: [['', 'PJ-2025-014', '1.1', '要件定義書の作成', '案件', '要件定義', '高雄', 'Next', '中', '2026-12-14', '2026-12-25', '16', '', '', '', '', '', ''], ['', 'PJ-2025-014', '1.2', '画面一覧の作成', '案件', '基本設計', '天龍ソフト', '', '', '2026-12-21', '2027-01-08', '24', '', '', '', '', '', ''], ['', '', '', '朝会', '打ち合わせ', '', '伊勢チーム', 'Calendar', '', '', '2026-12-15 09:30', '0.25', '', '勤務日ごと', '', '○', '', '']]
  }[type];
  return [head, ...ex];
}

/* ---------- フォルダ ---------- */
let csvDirH = null;
async function csvFolder(create = true) {
  if (store.settings.csvCustom) {
    csvDirH = csvDirH || await kvGet('csvDir').catch(() => null);
    if (!csvDirH) throw new Error('CSVのフォルダが見つかりません。選び直してください');
    if (csvDirH.queryPermission && await csvDirH.queryPermission({ mode: 'readwrite' }) !== 'granted' && await csvDirH.requestPermission({ mode: 'readwrite' }) !== 'granted') throw new Error('CSVのフォルダへの書き込みが許可されませんでした');
    return csvDirH;
  }
  const d = syncOf(scope()).S.dir; if (!d) return null;
  return d.getDirectoryHandle('csv', { create });
}
async function writeCsvFiles(list) { // list: [[ファイル名, rows]]
  if (isMulti() && store.settings.csvCustom) { const n = safeName(teamName(scope())); list = list.map(([f, r]) => [`${n}_${f}`, r]); } // 同じフォルダに複数のチームの分を出しても重ならないように
  let dir = null; try { dir = await csvFolder(); } catch (e) { toast(e.message); }
  if (!dir) { list.forEach(([n, rows]) => downloadText(n, csvText(rows), 'text/csv;charset=utf-8')); toast('ダウンロードしました（CSVのフォルダが未設定のため）'); return; }
  for (const [n, rows] of list) { const w = await (await dir.getFileHandle(n, { create: true })).createWritable(); try { await w.write(csvText(rows)); await w.close(); } catch (e) { try { await w.abort(); } catch { /* 中断済み */ } throw e; } }
  toast(`「${dir.name}」フォルダに ${list.length}個 書き出しました：${list.map(x => x[0]).join('、')}`, null, 9000);
}
ACTIONS['csv-export'] = async () => { const sid = scope(); try { await withBusy('CSVを書き出しています…', () => writeCsvFiles(within(sid, () => CSV_ORDER.map(t => [`${CSV_TYPES[t].file}.csv`, csvRowsOf(t)])))); } catch (e) { toast('書き出せませんでした：' + e.message); } };
ACTIONS['csv-template'] = async () => { try { await withBusy('ひな形を書き出しています…', () => writeCsvFiles(CSV_ORDER.map(t => [`ひな形_${CSV_TYPES[t].file}.csv`, csvTemplate(t)]))); } catch (e) { toast('書き出せませんでした：' + e.message); } };
ACTIONS['csv-choose'] = async () => {
  if (!canUseDir()) { toast('このブラウザではフォルダを選べません（Edge か Chrome で開いてください）'); return; }
  try { const d = await window.showDirectoryPicker({ id: 'task-clock-csv', mode: 'readwrite' }); await kvSet('csvDir', d); csvDirH = d; Object.assign(store.settings, { csvCustom: true, csvDirName: d.name }); saveSettings(); renderSettings(); toast(`CSVのフォルダを「${d.name}」にしました`); }
  catch (e) { if (e.name !== 'AbortError') toast(e.message); }
};
ACTIONS['csv-reset'] = () => { Object.assign(store.settings, { csvCustom: false, csvDirName: '' }); saveSettings(); renderSettings(); };
ACTIONS['csv-import'] = async () => {
  if (window.showOpenFilePicker) {
    let startIn; try { startIn = await csvFolder(false); } catch { /* 既定の場所から */ }
    try { const hs = await window.showOpenFilePicker({ id: 'task-clock-csv-open', multiple: true, ...(startIn ? { startIn } : {}), types: [{ description: 'CSV', accept: { 'text/csv': ['.csv', '.txt', '.tsv'] } }] }); await previewCsv(await Promise.all(hs.map(h => h.getFile()))); }
    catch (e) { if (e.name !== 'AbortError') toast(e.message); }
  } else $('#csvFile').click();
};

/* ---------- 取り込みの確認と実行 ---------- */
let csvPlan = null;
async function previewCsv(files) {
  const items = [];
  for (const file of files) { const { rows, enc } = await readCsvFile(file); if (!rows.length) { toast(`${file.name} は空です`); continue; } items.push({ name: file.name, rows, enc, type: guessType(file.name, rows[0]) }); }
  if (!items.length) return;
  items.sort((a, b) => CSV_ORDER.indexOf(a.type) - CSV_ORDER.indexOf(b.type));
  csvPlan = { items }; buildCsvPlan(); openDlg('csvDialog');
}
function buildCsvPlan() {
  const ctx = { newGroups: new Map(), newMembers: new Map(), newProjects: new Map(), newTasks: new Map() };
  for (const it of csvPlan.items) {
    const p = planRows(it.type, it.rows, ctx);
    it.plan = p;
  }
  renderCsvPlan();
}
function renderCsvPlan() {
  const body = csvPlan.items.map((it, n) => {
    const p = it.plan, c = k => p.out.filter(r => r.act === k).length, errs = p.out.filter(r => r.errs.length);
    const used = Object.keys(p.idx).map(f => CSV_COLS[it.type].find(x => x[0] === f)?.[1]).filter(Boolean), ignored = it.rows[0].filter((h, i) => cell(h) && !Object.values(p.idx).includes(i));
    const newPj = [...new Set(p.out.filter(r => r.fields._newProject && !r.errs.length).map(r => r.fields._newProject))];
    return `<section class="panel"><div class="panel-head"><h3>${esc(it.name)}</h3><label>種類 <select data-csv-type="${n}">${options(CSV_ORDER.map(t => [t, CSV_TYPES[t].label]), it.type)}</select></label></div>
      ${p.fatal ? `<p class="danger-text">${esc(p.fatal)}</p>` : `<p><span class="chip ok">追加 ${c('create')}</span> <span class="chip">更新 ${c('update')}</span> ${c('same') ? `<span class="chip">変更なし ${c('same')}</span> ` : ''}${errs.length ? `<span class="chip danger">取り込まない ${errs.length}</span>` : ''} <span class="muted small">文字コード ${esc(it.enc)}</span></p>
      <p class="muted small">使う列：${esc(used.join('・'))}${ignored.length ? `<br>使わない列：${esc(ignored.join('・'))}` : ''}</p>
      ${newPj.length ? `<p class="small">新しく作る案件：${esc(newPj.join('、'))}</p>` : ''}
      ${errs.length ? `<div class="x-scroll"><table class="grid"><thead><tr><th class="num">行</th><th>理由</th><th>内容</th></tr></thead><tbody>${errs.slice(0, 200).map(r => `<tr><td class="num">${r.line}</td><td class="danger-text">${esc(r.errs.join(' / '))}</td><td class="muted small">${esc(r.cells.filter(Boolean).join(' | ').slice(0, 80))}</td></tr>`).join('')}</tbody></table></div>${errs.length > 200 ? `<p class="muted small">ほか ${errs.length - 200}行</p>` : ''}` : ''}`}</section>`;
  }).join('');
  const total = csvPlan.items.reduce((a, it) => a + (it.plan.fatal ? 0 : it.plan.out.filter(r => r.act === 'create' || r.act === 'update').length), 0);
  $('#csvBody').innerHTML = `<p class="muted small">空欄のセルは今の値のまま変えません。理由の出た行だけを外して取り込みます（直して、もう一度取り込めます）。</p>${body}`;
  $('#csvApplyBtn').textContent = `${total}行を取り込む`; $('#csvApplyBtn').disabled = !total;
}
function applyCsvPlan() {
  const newGroupIds = new Map(), newPjIds = new Map(), cnt = { create: 0, update: 0 };
  const fixRef = (v, map) => typeof v === 'string' && v.startsWith('new:') ? map.get(cmpKey(v.slice(4))) || '' : v;
  for (const it of csvPlan.items) {
    if (it.plan.fatal) continue;
    for (const r of it.plan.out) {
      if (r.act !== 'create' && r.act !== 'update') continue;
      const f = { ...r.fields }; delete f._create;
      if (it.type === 'group') { if (r.target) patchEnt('group', r.target.id, f); else { const g = createEnt('group', { kind: 'team', from: todayKey(), ...f }); newGroupIds.set(cmpKey(f.name), g.id); } }
      else if (it.type === 'member') { if (f.groups) f.groups = f.groups.map(g => fixRef(g, newGroupIds)).filter(Boolean); if (r.target) patchEnt('member', r.target.id, f); else createEnt('member', { from: todayKey(), ...f, no: nextMemberNo(), createdBy: me() }); }
      else if (it.type === 'project') { if (r.target) patchEnt('project', r.target.id, f); else { const p = createEnt('project', { color: listEnt('project').length % 8, ...f }); [f.code, f.title].filter(Boolean).forEach(k => newPjIds.set(cmpKey(k), p.id)); } }
      else {
        if (f._newProject) { const k = cmpKey(f._newProject); if (!newPjIds.has(k)) newPjIds.set(k, findOrCreateProject(f._newProject)); f.projectId = newPjIds.get(k); delete f._newProject; }
        else if (typeof f.projectId === 'string' && f.projectId.startsWith('new:')) f.projectId = fixRef(f.projectId, newPjIds);
        if (r.target) updateTask(r.target.id, f, 'CSVの取り込み'); else addTask(f);
      }
      cnt[r.target ? 'update' : 'create']++;
    }
  }
  commit(); closeDlg('csvDialog'); csvPlan = null;
  toast(`取り込みました：追加 ${cnt.create}件・更新 ${cnt.update}件`, null, 9000);
}
function bindCsv() {
  $('#csvBody').addEventListener('change', e => { const s = e.target.closest('[data-csv-type]'); if (s) { csvPlan.items[+s.dataset.csvType].type = s.value; csvPlan.items.sort((a, b) => CSV_ORDER.indexOf(a.type) - CSV_ORDER.indexOf(b.type)); buildCsvPlan(); } });
  $('#csvApplyBtn').onclick = () => withBusy('取り込んでいます…', async () => applyCsvPlan());
  $('#csvFile').onchange = async e => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) await previewCsv(fs); };
}
