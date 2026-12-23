'use strict';
/* お試しの、ほかの2チーム（日向：在庫・生産管理のアジャイル開発／山城：インフラ・ヘルプデスク）と、チームをまたぐ人。
 * 伊勢チーム（demo.js）と合わせて、次の入り方が試せる。実在の人物・会社とは関係ありません。
 *   1チームだけ100%：愛宕・鳥海・羽黒・足柄・霧島・葛城・天城 など
 *   2チーム兼務：摩耶（伊勢50%・日向50%）
 *   3チーム兼務：高雄（管理職。伊勢70%・日向15%・山城15%）、古鷹（月・火 伊勢／水～木の午前 日向／木の午後・金 山城）
 *   2チーム＋どのチームから見てもチーム外：比叡（月・火 日向／水・木 山城／金 社内DX推進室）
 *   1チーム＋どのチームから見てもチーム外：妙高（品質保証委員会）、榛名（金曜は営業支援）
 *   見るだけ：愛宕が日向チームの状況を見る */
const DEMO_SIDS = ['dhyu', 'dyam'];
/* 視点ごとの、つないでいるチームと自分の番号（'' は見るだけ） */
const DEMO_JOIN = {
  m_taka: { '': 'm_taka', dhyu: 'h_taka', dyam: 'y_taka' }, m_furu: { '': 'm_furu', dhyu: 'h_furu', dyam: 'y_furu' }, m_maya: { '': 'm_maya', dhyu: 'h_maya' },
  m_atag: { '': 'm_atag', dhyu: '' }, h_hiei: { dhyu: 'h_hiei', dyam: 'y_hiei' }, h_hagu: { dhyu: 'h_hagu' }
};
function demoTeams(id) {
  const j = DEMO_JOIN[id] || { '': id }, first = '' in j ? '' : 'dhyu';
  return { me: j[''] || '', baseOff: first !== '', teams: DEMO_SIDS.filter(s => s in j).map(s => ({ sid: s, teamId: 'demo-' + s, me: j[s], alias: '', dirName: s === 'dhyu' ? '日向チーム共有' : '山城チーム共有', since: 0 })), mainSid: first, curSid: first };
}

/* c：demo.js の日付の道具と、伊勢チームで「ほかのチームの仕事」に使っていた時間（高雄・摩耶） */
function buildDemoTeams(c) {
  const { at, dow, wdAdd, wdBack, H, START, D, mk, monthNo, monthOf, today, nowT, nowMin, leave, busy, hol, joinMaya } = c;
  let seed = 40507;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647, ri = (a, b) => a + Math.floor(rnd() * (b - a + 1)), pick = a => a[Math.floor(rnd() * a.length)];
  const AM = [H(9), H(12)], PM = [H(13), H(17, 45)], FULL = [AM, PM], days = n => d => n[dow(d)] || [];
  const monday = addDaysKey(START, -((dow(START) + 6) % 7));
  const ord = d => Math.round((parseDateKey(d) - parseDateKey(monday)) / DAY_MS);
  /* 休暇は人ごと（兼務先でも同じ日に休む） */
  const off = { 高雄: leave.get('m_taka'), 摩耶: leave.get('m_maya') };
  const offOf = name => {
    if (off[name]) return off[name];
    const L = off[name] = new Set();
    for (let j = ri(9, 14); j > 0; j--) { const k = addDaysKey(START, ri(0, ord(today))); if (isWorkday(k) && k < today) L.add(k); }
    if (rnd() < 0.6) L.add(wdAdd(today, ri(3, 12)));
    return L;
  };
  /* 高雄：空いている時間の枠を、1日ごとに交互のチームで使う */
  const takaWin = odd => d => ord(d) % 2 === odd ? busy.m_taka.get(d) || [] : [];

  /* 期間（2週間のスプリント、または月） */
  const sprints = [], months = [];
  for (let k = monday, n = 1; k <= addDaysKey(today, 16); k = addDaysKey(k, 14), n++) { const from = k < START ? START : k; sprints.push({ n, from, to: wdBack(addDaysKey(k, 11)), label: `S${n}`, mi: monthOf(from) }); }
  for (let i = 0; i <= 13; i++) months.push({ n: i + 1, from: D(i, 1), to: wdBack(addDaysKey(mk(i + 1), -1)), label: `${monthNo(i)}月`, mi: i });

  function side(def) {
    const { pre } = def, TK = [], recs = [], decisions = [], lead = def.lead; let tn = 0;
    const task = f => { const t = { id: `${pre}t${++tn}`, kind: '案件', state: 'next', priority: 'mid', tags: [], quants: [], dueLog: [], estimateMin: 0, rem: 0, act: 0, prio: 2, order: tn, ...f }; TK.push(t); return t; };
    const MB = def.members.map(m => ({ win: () => FULL, pct: 100, cap: 435, role: 'member', skills: [], certs: [], ...m, joinKey: m.join || START, off: offOf(m.name) }));
    const rec = (m, d, s, e, t) => {
      if (e - s < 1) return;
      const l = m.last, a = at(d, s), b = at(d, e);
      if (l && l.taskId === t.id && l.endedAt === a) l.endedAt = b;
      else recs.push(m.last = { memberId: m.id, taskId: t.id, startedAt: a, endedAt: b, tags: t.interrupt ? [INTERRUPT_TAG] : [] });
      t.act += e - s; t.lastEnd = b;
    };
    const capOn = (m, d) => !isWorkday(d) || d < m.joinKey || m.off.has(d) || m.out?.dow === dow(d) ? 0 : m.slots ? 460 * m.pct / 100 : m.win(d).reduce((a, [s, e]) => a + e - s, 0);

    /* 作業：期間ごとに、その人が使える時間を重みで分ける。実際にかかる時間は 0.8～1.3 倍にばらつく */
    for (const p of def.periods) for (const m of MB) {
      const list = def.work(p, m.id) || [];
      let cap = 0; for (let d = p.from; d <= p.to; d = addDaysKey(d, 1)) cap += capOn(m, d);
      if (!list.length || cap < 120) continue;
      const sum = list.reduce((a, x) => a + x[3], 0), W = Math.max(1, workdaysBetween(p.from, p.to));
      let cum = 0, st = p.from < m.joinKey ? m.joinKey : p.from;
      for (const [title, projectId, category, w, unit, perH, kind] of list) {
        cum += w;
        const est = Math.max(60, Math.round(cap * (def.fill || 0.74) * w / sum / 30) * 30), ad = at(p.from > today ? wdAdd(today, -4) : wdAdd(p.from, -1), H(16));
        const due0 = cum >= sum - 0.001 ? p.to : wdAdd(p.from, Math.max(0, Math.ceil(cum / sum * W) - 1)), due = due0 < st ? st : due0;
        task({ title, projectId, category, kind: kind || '案件', assigneeId: m.id, groupId: m.bp || '', start: st, due, estimateMin: est, rem: est * (0.8 + rnd() * 0.5),
          quants: unit ? [{ id: 'q1', unit, plan: Math.max(1, Math.round(est / 60 * perH)), done: 0 }] : [],
          outputs: projectId ? [{ id: 'o1', name: '成果物', value: `\\\\nas01\\share\\${def.name}\\${title}` }] : [], createdAt: ad, createdBy: lead, assignedAt: ad, assignedBy: lead });
        st = due;
      }
    }
    /* 障害：その日から最優先で対応する */
    for (const [day, hm, title, projectId, who, reason] of def.incidents || []) Object.entries(who).forEach(([id, h], n) => {
      const t = task({ title: n ? `${title}（対応支援）` : title, kind: '障害', projectId, assigneeId: id, groupId: MB.find(m => m.id === id).bp || '', priority: 'high', interrupt: true, tags: [INTERRUPT_TAG], prio: 0,
        start: day, due: wdAdd(day, 2), avail: at(day, hm), estimateMin: h * 60, rem: h * 66, createdAt: at(day, hm - 5), createdBy: lead, assignedAt: at(day, hm - 5), assignedBy: lead, note: n ? '' : reason });
      const a = TK.find(x => x.assigneeId === id && x.prio === 2 && x.start <= day && x.due >= day); let actions = [];
      if (a) { const to = wdAdd(a.due, 2); actions = [{ taskId: a.id, act: 'due', from: a.due, to }]; a.dueLog.push({ from: a.due, to, by: lead, at: t.createdAt, reason: `「${title}」の対応のため（割り込みの調整）` }); a.due = to; }
      decisions.push({ taskId: t.id, memberId: id, groupId: '', by: lead, at: t.createdAt, reason, before: ri(75, 98), after: ri(120, 160), overAccepted: true, actions });
    });
    /* 定例は月ごとに1件（今月の分は次回の予定として残す） */
    const RTC = new Map();
    const RT = (x, i) => {
      const k = x.key + i;
      if (!RTC.has(k)) RTC.set(k, task({ title: `${x.title}・${monthNo(i)}月`, kind: '打ち合わせ', state: 'calendar', assigneeId: x.by, groupId: x.who ? '' : def.team, groupOk: !x.who, projectId: x.pid || '', category: x.cat || '', estimateMin: 60, createdAt: at(D(i, 1), H(8, 45)), createdBy: x.by, mt: x, mi: i }));
      return RTC.get(k);
    };
    const free = {}, outT = {};
    for (const m of MB) {
      free[m.id] = task({ title: m.free || '手順書・資料の整備', kind: m.role === 'manager' ? '事務総務' : 'その他', assigneeId: m.id, state: 'later', createdAt: at(m.joinKey, H(9)) });
      if (m.out) outT[m.id] = task({ title: m.out.title, kind: 'その他', assigneeId: m.id, createdBy: m.id, state: 'later', outside: true, createdAt: at(m.joinKey, H(9)) });
    }

    const Q = new Map(MB.map(m => [m.id, TK.filter(t => t.assigneeId === m.id && t.rem > 0)]));
    const cmp = (a, b) => a.prio - b.prio || (a.due < b.due ? -1 : a.due > b.due ? 1 : 0) || a.order - b.order;
    for (let d = START; d <= today; d = addDaysKey(d, 1)) {
      if (!isWorkday(d)) continue;
      for (const m of MB) {
        if (d < m.joinKey || m.off.has(d)) continue;
        const lim = d === today ? Math.floor(nowMin) : 1440, q = Q.get(m.id);
        if (m.out?.dow === dow(d)) { for (const [s, e] of FULL) rec(m, d, s, Math.min(e, lim), outT[m.id]); continue; }
        for (const t of q) if (!t.doneAt && t.prio === 2 && t.due < d && t.dueLog.length < 2) {
          const to = wdAdd(d, Math.ceil(t.rem / 300) + 1), why = ['想定より作業量が多かったため', '仕様の確認待ちがあったため', ...(m.pct < 100 ? ['ほかのチームの仕事と重なったため'] : [])];
          t.dueLog.push({ from: t.due, to, by: lead, at: at(d, H(9, 30)), reason: pick(why) }); t.due = to;
        }
        const wins = m.win(d).map(w => [...w]); if (!wins.length) continue;
        const lastW = wins[wins.length - 1];
        if (!m.slots && lastW[1] >= H(17)) lastW[1] += q.some(t => !t.doneAt && t.start <= d && (t.prio === 0 || t.due < d)) ? ri(45, 130) : rnd() < 0.3 ? ri(15, 70) : 0;
        /* 出られる時間に収まる定例と、問い合わせを先に置く */
        const evs = [];
        for (const x of def.meetings) if ((!x.dw || x.dw === dow(d)) && (!x.every || Math.floor(ord(d) / 7) % x.every === (x.phase || 0)) && (!x.who || x.who.includes(m.id)) && wins.some(([s, e]) => s <= x.s && e >= x.e)) evs.push([x.s, x.e, RT(x, monthOf(d))]);
        const ask = def.asks?.[m.id];
        if (ask && rnd() < ask) {
          const len = pick([20, 30, 30, 45, 60, 90]), w = pick(wins), s = w[0] + ri(2, 8) * 15;
          if (s + len <= w[1] && s + len <= lim && !evs.some(([a, b]) => s < b && s + len > a)) {
            const t = task({ title: pick(def.askList), kind: '問い合わせ', projectId: def.askPid, assigneeId: m.id, groupId: m.bp || '', interrupt: true, tags: [INTERRUPT_TAG], estimateMin: 30, start: d, due: d, createdAt: at(d, s - 5), createdBy: m.id, assignedAt: at(d, s - 5), assignedBy: m.id, doneAt: at(d, s + len) });
            evs.push([s, s + len, t]);
          }
        }
        evs.sort((a, b) => a[0] - b[0]);
        for (const [w0, w1] of wins) {
          let a = w0;
          const work = end => {
            while (end - a >= 5 && a < lim) {
              const ts = at(d, a), t = q.filter(x => !x.doneAt && x.start <= wdAdd(d, 2) && (!x.avail || x.avail <= ts)).sort(cmp)[0], len = Math.min(end - a, lim - a, t ? Math.ceil(t.rem) : 1440);
              if (len < 1) break;
              rec(m, d, a, a + len, t || free[m.id]); a += len;
              if (t) { t.rem -= len; if (t.rem <= 0.5) { t.doneAt = at(d, a); t.quants.forEach(x => { x.done = Math.round(x.plan * (0.9 + rnd() * 0.25)); }); } }
            }
            a = end;
          };
          for (const [s, e, t] of evs) if (s >= w0 && e <= w1 && s >= a) { work(s); if (e <= lim) rec(m, d, s, e, t); a = e; }
          if (a < w1) work(w1);
        }
      }
    }

    /* 数量は、記録ごとに「今回こなした数」を入れている想定 */
    const recsOf = new Map(); for (const r of recs) { if (!recsOf.has(r.taskId)) recsOf.set(r.taskId, []); recsOf.get(r.taskId).push(r); }
    for (const t of TK) for (const q of t.quants) {
      const rl = recsOf.get(t.id); if (!rl) continue;
      const goal = t.doneAt ? q.done : Math.round(q.plan * t.act / (t.act + Math.max(0, t.rem))), tot = rl.reduce((a, r) => a + r.endedAt - r.startedAt, 0) || 1; let left = goal;
      rl.forEach((r, i) => { const v = i === rl.length - 1 ? left : Math.min(left, Math.round(goal * (r.endedAt - r.startedAt) / tot)); left -= v; if (v) r.qty = { [q.id]: v }; });
    }
    for (const t of TK) {
      if (t.mt) {
        if (t.act) t.estimateMin = Math.max(t.estimateMin, Math.ceil(t.act / 30) * 30);
        if (t.mi < 12) { if (t.lastEnd) t.doneAt = t.lastEnd; else t.skip = true; }
        else {
          let k = isWorkday(today) && nowMin < t.mt.s ? today : wdAdd(today, 1); if (t.mt.dw) while (dow(k) !== t.mt.dw || !isWorkday(k)) k = addDaysKey(k, 1);
          t.due = `${k}T${pad(Math.floor(t.mt.s / 60))}:${pad(t.mt.s % 60)}`; t.repeat = t.mt.dw ? 'weekly' : 'weekday';
        }
      } else if (!t.doneAt && t.act > 0 && t.rem > 0) t.progress = Math.min(95, Math.round(t.act / (t.act + t.rem) * 20) * 5);
      if (t.doneAt) t.progress = 100;
    }
    def.finish?.({ TK, task });

    /* 登録 */
    (def.groups || []).forEach(([id, name, kind, note]) => createEnt('group', { name, kind, note, from: START, createdAt: at(START, H(9)) }, id));
    MB.forEach((m, i) => createEnt('member', { name: m.name, role: m.role, groups: m.groups, mainWork: m.mainWork, skills: m.skills.map(([n, y], j) => ({ id: 's' + j, name: n, years: y })), certs: m.certs, capMin: m.cap, teamPct: m.pct, from: m.joinKey, no: (def.noFrom || 1) + i, daysOff: [...m.off].sort(), createdAt: at(m.joinKey, H(9)), createdBy: lead }, m.id));
    (def.projects || []).forEach(([id, title, color, leaderId, due, archived, note, code, formal]) => createEnt('project', { title, code, formal, color, leaderId, due, archived, note, budgetMin: Math.round(TK.filter(t => t.projectId === id && !t.mt).reduce((a, t) => a + t.estimateMin, 0) * 1.08 / 600) * 600, createdAt: at(START, H(9)) }, id));
    const keys = Object.keys(DEFAULTS.task).filter(k => k !== 'del');
    for (const t of TK) {
      if (t.skip) continue;
      t.createdBy ||= lead;
      if (t.assigneeId && !t.assignedAt) { t.assignedAt = t.createdAt; t.assignedBy = t.createdBy; }
      createEnt('task', Object.fromEntries(keys.filter(k => t[k] !== undefined).map(k => [k, t[k]])), t.id);
    }
    decisions.forEach((x, i) => createEnt('decision', { ...x, createdAt: x.at }, `${pre}x${i + 1}`));
    for (const r of recs) putRecord({ ...r, source: 'timer' });
  }

  const sched = [{ 1: FULL, 2: FULL }, { 3: FULL, 4: [AM] }, { 4: [PM], 5: FULL }]; // 古鷹：伊勢・日向・山城
  const infra = { skills: [['サーバー・ネットワーク', 9], ['クラウド', 4]], certs: ['ネットワークスペシャリスト'] }, hiei = { skills: [['業務改善', 5], ['SQL', 4]], certs: ['基本情報'] };
  const taka = { role: 'manager', skills: [['プロジェクト管理', 18], ['予算・契約', 10]], certs: ['PMP', 'ITストラテジスト'], cap: 420, pct: 15, slots: true, free: '部の管理業務（予算・要員）' };

  /* ---------- 伊勢チームに、3チーム兼務の古鷹を足す ---------- */
  const envs = [['p_sales', '開発環境の保守（販売管理）'], ['p_mnt', 'ジョブ監視の改善'], ['p_sales', 'テスト環境の整備（販売管理）'], ['p_mnt', 'バックアップ運用の見直し'], ['p_logi2', '物流連携の接続環境の整備']];
  within('', () => side({ pre: 'mf_', name: '伊勢チーム', lead: 'm_atag', noFrom: 14, periods: months, meetings: [], fill: 0.8,
    members: [{ id: 'm_furu', name: '古鷹', groups: ['g_own', 'g_dev'], mainWork: '開発・テスト環境（山城チーム所属。月・火が伊勢チーム）', ...infra, pct: 40, win: days(sched[0]), free: '環境の問い合わせ対応' }],
    work: p => [0, 1, 2].map(j => { const [pid, t] = envs[(p.n + j) % envs.length]; return [`${t}（${p.label}）`, pid, pid === 'p_sales' ? 'IT' : '', 3 - j * 0.6, j === 1 ? '件' : '', 0.4]; }) }));

  store.settings.teams = DEMO_SIDS.map(s => ({ sid: s, teamId: 'demo-' + s, me: s === 'dhyu' ? 'h_taka' : 'y_taka', alias: '', dirName: '', since: 0 }));

  /* ---------- 日向チーム ---------- */
  const F1 = ['ロット別在庫照会', '棚卸差異リスト', '発注点アラート', '入庫バーコード読取', '在庫引当の優先順', '倉庫間移動', '在庫の締め処理', '賞味期限の管理', '棚番の一括変更', '在庫推移グラフ', '入出庫履歴の検索', '引当解除の一括操作', '滞留在庫の一覧', '在庫評価額の照会', '返品在庫の区分'];
  const F2 = ['製造指図の登録', '工程進捗の見える化', '部品表の版管理', '材料所要量の計算', '設備の稼働実績', '不良率の集計', '作業日報の入力', '外注指図の発行', '製造ロットの追跡', '日程計画のドラッグ操作', '完成入庫の連携', '原価の集計', '製造指図の分割', '検査結果の登録', '治具の管理'];
  const feat = (p, k) => { const n = p.n + k, [l, pid] = n % 2 ? [F2, 'h_prod'] : [F1, 'h_stock']; return [l[Math.floor(n / 2) % l.length], pid]; };
  within('dhyu', () => {
    setCfg({ name: '日向チーム', process: 'agile', categories: [...PROCESS_PRESETS.agile.categories], units: [...PROCESS_PRESETS.agile.units], holidays: hol });
    side({ pre: 'h_', name: '日向チーム', lead: 'h_hagu', team: 'h_gteam', periods: sprints,
      groups: [['h_gteam', '日向チーム', 'team', '在庫・生産管理の開発チーム'], ['h_gown', '長良システム', 'dept', '自社'], ['h_gbp', '大淀テック', 'bp', '生産管理の実装・テスト。窓口は金剛さん']],
      projects: [
        ['h_stock', '在庫管理システム 継続開発', 0, 'h_hagu', '', false, '2週間ごとにリリースする継続開発。', 'HY-2025-001', '在庫管理システム機能強化（継続）'],
        ['h_prod', '生産管理システム 新規開発', 2, 'h_ashi', mk(16, 28), false, '工場の生産管理を段階的に置き換える。', 'HY-2025-004', '生産管理システム構築プロジェクト'],
        ['h_ops', '在庫・生産管理の運用', 6, 'h_ashi', '', false, '', 'HY-2025-009', '在庫・生産管理システム運用支援']],
      members: [
        { id: 'h_hagu', name: '羽黒', role: 'leader', groups: ['h_gown', 'h_gteam'], mainWork: 'プロダクト責任者・在庫管理', skills: [['アジャイル開発', 7], ['在庫管理', 9]], certs: ['認定スクラムマスター'], cap: 420 },
        { id: 'h_taka', name: '高雄', groups: ['h_gown', 'h_gteam'], mainWork: '部の統括（伊勢・日向・山城を兼務）', ...taka, win: takaWin(0) },
        { id: 'h_ashi', name: '足柄', role: 'subleader', groups: ['h_gown', 'h_gteam'], mainWork: '生産管理の設計・レビュー', skills: [['TypeScript', 6], ['生産管理', 5]], certs: ['応用情報'] },
        { id: 'h_kiri', name: '霧島', groups: ['h_gown', 'h_gteam'], mainWork: '在庫管理の実装', skills: [['TypeScript', 3]], certs: ['基本情報'] },
        { id: 'h_maya', name: '摩耶', groups: ['h_gown', 'h_gteam'], mainWork: '在庫の締め・会計連携（伊勢チームと兼務）', skills: [['会計', 6], ['Java', 5]], certs: ['基本情報', '簿記2級'], pct: 50, slots: true, win: d => busy.m_maya.get(d) || [], join: joinMaya },
        { id: 'h_furu', name: '古鷹', groups: ['h_gown', 'h_gteam'], mainWork: '配信基盤（山城チーム所属。水～木の午前が日向チーム）', ...infra, pct: 30, win: days(sched[1]) },
        { id: 'h_hiei', name: '比叡', groups: ['h_gown', 'h_gteam'], mainWork: 'データ分析（月・火が日向、水・木が山城、金は社内DX推進室）', ...hiei, pct: 40, win: days({ 1: FULL, 2: FULL }), out: { dow: 5, title: '社内DX推進室の仕事' } },
        { id: 'h_haru', name: '榛名', groups: ['h_gown', 'h_gteam'], mainWork: 'テスト自動化（金曜は営業部の支援）', skills: [['テスト自動化', 4]], pct: 80, out: { dow: 5, title: '営業部の提案支援' } },
        { id: 'h_kong', name: '金剛', role: 'bplead', groups: ['h_gbp', 'h_gteam'], bp: 'h_gbp', mainWork: '生産管理の実装（大淀テックの取りまとめ）', skills: [['TypeScript', 8]], certs: ['応用情報'] },
        { id: 'h_ikom', name: '生駒', groups: ['h_gbp', 'h_gteam'], bp: 'h_gbp', mainWork: '生産管理の実装・テスト（途中から参画）', skills: [['TypeScript', 2]], join: D(6, 1) }
      ],
      meetings: [
        { key: 'as', title: '朝会（日向）', by: 'h_hagu', s: H(9), e: H(9, 15) },
        { key: 'pl', title: 'スプリント計画', by: 'h_hagu', dw: 1, every: 2, phase: 0, s: H(10), e: H(12), cat: 'スプリント計画', pid: 'h_stock' },
        { key: 'rv', title: 'スプリントレビュー・ふりかえり', by: 'h_hagu', dw: 4, every: 2, phase: 1, s: H(10), e: H(12), cat: 'スプリントレビュー', pid: 'h_stock' },
        { key: 'kw', title: '在庫・会計連携の打ち合わせ', by: 'h_maya', dw: 5, s: H(14), e: H(14, 30), who: ['h_maya', 'h_hagu'], pid: 'h_stock' }],
      work(p, id) {
        const [a, pa] = feat(p, 0), [b, pb] = feat(p, 1), [n, pn] = feat(p, 2);
        return {
          h_hagu: [[`${a}：受け入れ確認`, pa, 'スプリントレビュー', 2], [`${n}：バックログ整備`, pn, 'バックログ整備', 4, 'ストーリー', 0.5], [`${a}：コードレビュー`, pa, 'コードレビュー', 3]],
          h_taka: [[`予算と要員の確認（${p.label}）`, '', '', 1, '', 0, '事務総務']],
          h_ashi: [[`${b}：設計`, pb, '設計', 4, 'ページ', 0.7], [`${b}：コードレビュー`, pb, 'コードレビュー', 3], [`${n}：技術検証`, pn, '設計', 2]],
          h_kiri: [[`${a}：画面の実装`, pa, '実装', 5, 'ステップ', 28], [`${a}：単体テスト`, pa, 'テスト', 3, '項目', 4]],
          h_maya: [[`${a}：会計連携の実装`, pa, '実装', 3, 'ステップ', 22], [`${a}：締め処理の確認`, pa, 'テスト', 2, '項目', 4]],
          h_furu: [[`リリース作業（${p.label}）`, 'h_ops', 'リリース', 2], [`配信基盤の改善（${p.label}）`, 'h_ops', '運用改善', 3, '件', 0.3]],
          h_hiei: [[`${a}：利用状況の分析`, pa, '運用改善', 2, '件', 0.5], [`${b}：集計SQLの実装`, pb, '実装', 3, 'ステップ', 18]],
          h_haru: [[`${a}：自動テストの作成`, pa, 'テスト', 3, '項目', 5], [`${b}：自動テストの作成`, pb, 'テスト', 3, '項目', 5]],
          h_kong: [[`${b}：APIの実装`, pb, '実装', 5, 'ステップ', 30], [`${b}：結合テスト`, pb, 'テスト', 3, '項目', 4]],
          h_ikom: [[`${b}：画面の実装`, pb, '実装', 5, 'ステップ', 20], [`${b}：画面のテスト`, pb, 'テスト', 3, '項目', 4]]
        }[id];
      },
      incidents: [
        [D(7, 8), H(10, 30), 'リリース後の在庫数不一致', 'h_stock', { h_kiri: 14, h_hagu: 8, h_maya: 5 }, '出荷判断に使う数字のため、スプリントの作業を止めて対応'],
        [wdAdd(today, -1), H(13, 30), '製造指図が二重に登録される', 'h_prod', { h_kong: 12, h_ashi: 5 }, '工場の指示に影響するため最優先']],
      asks: { h_ashi: 0.12, h_kiri: 0.1, h_haru: 0.1 }, askPid: 'h_ops', askList: ['倉庫：棚番が見つからない', '工場：日報の入力を戻したい', '倉庫：在庫数の確認依頼', '購買部：発注点の変更方法', '工場：指図の印刷ができない'],
      finish({ TK, task }) {
        const w = TK.find(t => t.assigneeId === 'h_haru' && !t.doneAt && t.rem > 0 && t.start <= today); if (w) w.issue = { kind: '環境・権限', text: 'テスト用の工場データの閲覧権限が下りない', at: at(wdAdd(today, -4), H(11)), by: 'h_haru' };
        task({ title: '原価の集計ルールの確認（経理部）', projectId: 'h_prod', category: 'バックログ整備', assigneeId: 'h_maya', state: 'waiting', review: wdAdd(today, 1), estimateMin: 60, createdAt: at(wdAdd(today, -5), H(14)), createdBy: 'h_hagu', note: '経理部の回答待ち' });
        task({ title: '在庫APIの負荷試験', projectId: 'h_stock', category: 'テスト', groupId: 'h_gteam', due: wdAdd(today, 7), estimateMin: 6 * 60, createdAt: at(wdAdd(today, -3), H(15)), createdBy: 'h_hagu' });
        const a1 = at(wdAdd(today, -1), H(16)), from = by => ({ state: 'inbox', createdAt: a1, createdBy: by, assignedAt: a1, assignedBy: by });
        task({ title: '次期の開発計画の確認', assigneeId: 'h_taka', kind: '事務総務', due: wdAdd(today, 4), estimateMin: 60, ...from('h_hagu') });
        task({ title: '配信基盤の証明書更新', projectId: 'h_ops', category: '運用改善', assigneeId: 'h_furu', due: wdAdd(today, 3), estimateMin: 90, ...from('h_ashi') });
      } });
    /* 羽黒さんのPCと互いの変更を見ずに直した → 競合（日向チームにつないでいる人に見える） */
    const t = listEnt('task').find(x => x.title === '在庫APIの負荷試験'), b = structuredClone(t);
    CRDT.write(b, { due: wdAdd(today, 5) }, { dev: 'dDemoHaguro', by: 'h_hagu', at: nowT - 50 * MIN_MS }); patchEnt('task', t.id, { due: wdAdd(today, 9) }); mergeEnt('task', b, 'dhyu');
  });

  /* ---------- 山城チーム ---------- */
  within('dyam', () => {
    setCfg({ name: '山城チーム', categories: ['計画', '設計', '構築', 'テスト', '移行・切替', '運用', 'プロジェクト管理'], units: ['件', '台', 'ページ', '項目', '本'], holidays: hol });
    const PHASE = i => i < 3 ? '設計' : i < 7 ? '構築' : i < 9 ? 'テスト' : '移行・切替';
    side({ pre: 'y_', name: '山城チーム', lead: 'y_katu', team: 'y_gteam', periods: months,
      groups: [['y_gteam', '山城チーム', 'team', '社内インフラとヘルプデスク'], ['y_gown', '長良システム', 'dept', '自社'], ['y_gbp', '能代サービス', 'bp', '運用監視・ヘルプデスク。窓口は伊吹さん']],
      projects: [
        ['y_srv', 'ファイルサーバー更改', 1, 'y_katu', mk(14, 28), false, '保守切れの機器を更改する。', 'YM-2025-002', '全社ファイルサーバー更改'],
        ['y_net', '拠点ネットワーク見直し', 3, 'y_furu', mk(15, 28), false, '', 'YM-2025-006', '拠点間ネットワーク再構築'],
        ['y_ops', 'インフラ運用', 6, 'y_ibuk', '', false, '毎月の更新・監視・棚卸', 'YM-2025-001', '社内インフラ運用業務'],
        ['y_desk', 'ヘルプデスク', 5, 'y_amag', '', false, '社内からの問い合わせ', 'YM-2025-003', '社内ヘルプデスク業務']],
      members: [
        { id: 'y_katu', name: '葛城', role: 'leader', groups: ['y_gown', 'y_gteam'], mainWork: 'サーバー更改・チームの取りまとめ', skills: [['サーバー', 13]], certs: ['情報処理安全確保支援士'], cap: 420 },
        { id: 'y_taka', name: '高雄', groups: ['y_gown', 'y_gteam'], mainWork: '部の統括（伊勢・日向・山城を兼務）', ...taka, win: takaWin(1) },
        { id: 'y_furu', name: '古鷹', role: 'subleader', groups: ['y_gown', 'y_gteam'], mainWork: 'ネットワーク（木の午後・金。ほかの日は伊勢・日向チーム）', ...infra, pct: 30, win: days(sched[2]) },
        { id: 'y_hiei', name: '比叡', groups: ['y_gown', 'y_gteam'], mainWork: '運用の自動化（水・木が山城チーム）', ...hiei, pct: 40, win: days({ 3: FULL, 4: FULL }) },
        { id: 'y_amag', name: '天城', groups: ['y_gown', 'y_gteam'], mainWork: 'ヘルプデスク・端末の管理', skills: [['ヘルプデスク', 6]], certs: ['ITパスポート'] },
        { id: 'y_ibuk', name: '伊吹', role: 'bplead', groups: ['y_gbp', 'y_gteam'], bp: 'y_gbp', mainWork: '運用監視（能代サービスの取りまとめ）', skills: [['運用監視', 11]], certs: ['LPIC-2'] },
        { id: 'y_kura', name: '鞍馬', groups: ['y_gbp', 'y_gteam'], bp: 'y_gbp', mainWork: '運用監視・問い合わせ', skills: [['運用監視', 2]] }
      ],
      meetings: [
        { key: 'as', title: '朝会（山城）', by: 'y_katu', s: H(9), e: H(9, 15) },
        { key: 'op', title: '運用定例', by: 'y_katu', dw: 4, s: H(13, 30), e: H(14, 30), pid: 'y_ops', cat: '運用' },
        { key: 'nw', title: 'ネットワーク見直しの検討会', by: 'y_furu', dw: 5, s: H(10), e: H(11), who: ['y_furu', 'y_katu', 'y_ibuk'], pid: 'y_net' }],
      work(p, id) {
        const l = `（${p.label}）`, ph = PHASE(p.mi);
        return {
          y_katu: [[`サーバー更改の${ph}${l}`, 'y_srv', ph, 5, ph === '設計' ? 'ページ' : '台', ph === '設計' ? 0.6 : 0.1], [`運用報告書の作成${l}`, 'y_ops', '運用', 1, 'ページ', 1], [`ベンダーとの調整${l}`, 'y_srv', 'プロジェクト管理', 2]],
          y_taka: [[`設備投資の確認${l}`, '', '', 1, '', 0, '事務総務']],
          y_furu: [[`拠点ネットワークの${ph}${l}`, 'y_net', ph, 4, '件', 0.3], [`通信量の確認${l}`, 'y_ops', '運用', 1]],
          y_hiei: [[`アカウント棚卸の自動化${l}`, 'y_ops', '運用', 3, '本', 0.1], [`運用データの集計${l}`, 'y_ops', '運用', 2, '件', 0.5]],
          y_amag: [[`端末の入れ替え${l}`, 'y_desk', '運用', 4, '台', 0.5], [`FAQの更新${l}`, 'y_desk', '運用', 1, '件', 0.8], [`データ移行の案内と支援${l}`, 'y_srv', ph, 2]],
          y_ibuk: [[`セキュリティ更新の適用${l}`, 'y_ops', '運用', 3, '台', 1.2, '定例作業'], [`新サーバーの${ph}${l}`, 'y_srv', ph, 4, '項目', 2], [`監視設定の見直し${l}`, 'y_ops', '運用', 2, '件', 0.6]],
          y_kura: [[`バックアップの確認${l}`, 'y_ops', '運用', 2, '件', 2, '定例作業'], [`手順書の更新${l}`, 'y_ops', '運用', 3, 'ページ', 0.8], [`ログの点検${l}`, 'y_ops', '運用', 2, '件', 1.5, '定例作業']]
        }[id];
      },
      incidents: [
        [D(3, 15), H(9, 45), 'ファイルサーバーに接続できない', 'y_srv', { y_katu: 10, y_ibuk: 12 }, '全社の業務が止まるため最優先'],
        [wdAdd(today, -2), H(14), '拠点間の通信が不安定', 'y_net', { y_furu: 9, y_ibuk: 6 }, '拠点の受発注に影響するため最優先']],
      asks: { y_amag: 0.85, y_kura: 0.55, y_ibuk: 0.15 }, askPid: 'y_desk', askList: ['パスワードの再設定', '共有フォルダの権限の追加', 'プリンターから印刷できない', 'VPNにつながらない', 'PCの動作が遅い', 'メールが届かない', 'ソフトの導入の申請', '会議室の画面が映らない', '退職者アカウントの停止'],
      finish({ TK, task }) {
        const w = TK.find(t => t.title === '拠点間の通信が不安定'), a1 = at(wdAdd(today, -1), H(11)), a4 = at(wdAdd(today, -4), H(10));
        if (!w.doneAt) w.issue = { kind: '回答待ち', text: '回線業者の調査結果待ち', at: at(wdAdd(today, -1), H(16)), by: w.assigneeId };
        task({ title: '回線契約の更新の承認', assigneeId: 'y_taka', kind: '事務総務', state: 'inbox', due: wdAdd(today, 3), estimateMin: 30, createdAt: a1, createdBy: 'y_katu', assignedAt: a1, assignedBy: 'y_katu' });
        task({ title: '年末年始の監視体制の案', projectId: 'y_ops', category: '運用', groupId: 'y_gbp', due: wdAdd(today, 5), estimateMin: 120, createdAt: a4, createdBy: 'y_katu', assignedAt: a4, assignedBy: 'y_katu' });
        task({ title: '社内DX推進室への運用データの提供', projectId: 'y_ops', category: '運用', assigneeId: 'y_hiei', due: wdAdd(today, 4), estimateMin: 120, createdAt: a4, createdBy: 'y_katu' });
      } });
  });
}
