'use strict';
/* お試しモード（?demo=1）の架空データ。本番とは別の場所に保存し、NASには書かない。
 * ウォーターフォール開発の現場で約1年記録した伊勢チーム（今日から逆算して日付を作る）。ほかの2チームは demo-teams.js。
 * 名前は旧海軍の艦名の付け方にならい、人は山（重巡洋艦）、会社は川（軽巡洋艦）、チームは旧国名（戦艦）の名前。
 * 実在の人物・会社とは関係ありません。
 * 途中参画（赤城・摩耶・鈴谷）、退場（那智→赤城へ引継ぎ）、解散したグループ（第1期 移行タスクフォース）、
 * 兼務（高雄70%・妙高80%・摩耶50%。高雄・摩耶の兼務先の仕事は、日向・山城チームの記録にする）、50%参画のBP（鈴谷：他社案件の分は記録しない）を含む。
 *
 * 作り方：案件の工程ごとに作業（想定時間つき）を割り当て、1日ずつ「定例・総務・割り込み」を先に置き、
 * 空いた時間で各自が期限の早い作業から進める。実際にかかる時間は工程ごとの事情（要件追加・不具合多発など）で
 * 想定からずれ、遅れれば期限を見直し、詰まれば時間外で吸収する。障害が来れば最優先で割り込む。 */
function buildDemo() {
  let seed = 20261;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const pick = a => a[Math.floor(rnd() * a.length)];
  const nowT = now(), today = todayKey(), T0 = new Date(parseDateKey(today));
  const Y = T0.getFullYear(), M0 = T0.getMonth() - 12; // 1年前の月を 0 とする月番号
  const mk = (i, d = 1) => dateKey(new Date(Y, M0 + i, d).getTime());
  const monthNo = i => new Date(Y, M0 + i, 1).getMonth() + 1;
  const monthOf = k => { const x = new Date(parseDateKey(k)); return (x.getFullYear() - Y) * 12 + x.getMonth() - M0; };
  const H = (h, m = 0) => h * 60 + m;
  const at = (k, min) => parseDateKey(k) + min * MIN_MS;
  const dow = k => new Date(parseDateKey(k)).getDay();
  const wdFrom = k => { for (let i = 0; i < 30 && !isWorkday(k); i++) k = addDaysKey(k, 1); return k; };
  const wdBack = k => { for (let i = 0; i < 30 && !isWorkday(k); i++) k = addDaysKey(k, -1); return k; };
  const wdAdd = (k, n) => { let x = k; while (n > 0) { x = addDaysKey(x, 1); if (isWorkday(x)) n--; } while (n < 0) { x = addDaysKey(x, -1); if (isWorkday(x)) n++; } return x; };
  const D = (i, d) => wdFrom(mk(i, d)), lastWd = i => wdBack(addDaysKey(mk(i + 1), -1)), nthWd = (i, n) => wdAdd(wdFrom(mk(i)), n - 1);
  const START = mk(0), nowMin = (nowT - parseDateKey(today)) / MIN_MS;
  const monthIdx = n => [...Array(13).keys()].filter(i => monthNo(i) === n);

  /* ---------- チームの設定・休日 ---------- */
  Object.assign(store.settings, { teams: [], baseOff: false, mainSid: '', curSid: '' });
  store.settings.me = 'm_taka'; store.settings.viewMode = 'full'; store.settings.seenSince = addDays(nowT, -2); store.settings.idleNotifyMin = 0;
  const hol = [];
  for (const y of [Y - 1, Y]) { ['12-29', '12-30', '12-31'].forEach(d => hol.push({ date: `${y}-${d}`, name: '年末休暇', work: false })); ['01-02', '01-03'].forEach(d => hol.push({ date: `${y + 1}-${d}`, name: '年始休暇', work: false })); }
  setCfg({ name: '伊勢チーム', process: 'waterfall', holidays: hol });
  rebuildIndex();

  /* ---------- 会社・メンバー ---------- */
  const G = [['g_tf', '第1期 移行タスクフォース', 'team', '第1期の移行・稼働を乗り切るための臨時の体制（稼働後に解散）', D(4, 1), D(5, 28)], ['g_dev', '伊勢チーム', 'team', '開発チーム（自社＋BP 2社）'], ['g_own', '長良システム', 'dept', '自社'], ['g_ten', '天龍ソフト', 'bp', '販売管理の製造・テストを請負。窓口は赤城さん'], ['g_aga', '阿賀野テック', 'bp', '物流連携を請負。窓口は最上さん']];
  const groupName2 = g => G.find(x => x[0] === g)[1];
  const MB = [
    { id: 'm_taka', name: '高雄', role: 'manager', groups: ['g_own', 'g_dev'], mainWork: '全体統括・顧客折衝・予算（部の管理業務と兼務）', skills: [['プロジェクト管理', 18], ['予算・契約', 10]], certs: ['PMP', 'ITストラテジスト'], capMin: 420, teamPct: 70 },
    { id: 'm_atag', name: '愛宕', role: 'leader', groups: ['g_own', 'g_dev'], mainWork: '販売管理システム刷新', skills: [['Java', 12], ['業務設計', 9]], certs: ['プロジェクトマネージャ', '応用情報'], capMin: 390 },
    { id: 'm_myok', name: '妙高', role: 'subleader', groups: ['g_own', 'g_dev', 'g_tf'], mainWork: '物流倉庫連携・会計VUP（全社品質保証委員と兼務）', skills: [['DB設計', 10], ['バッチ', 8]], certs: ['データベーススペシャリスト'], capMin: 420, teamPct: 80 },
    { id: 'm_chok', name: '鳥海', role: 'member', groups: ['g_own', 'g_dev'], mainWork: '帳票・保守・サポート案件', skills: [['帳票', 5], ['Java', 4]], certs: ['基本情報'], capMin: 435 },
    { id: 'm_aka', name: '赤城', role: 'bplead', groups: ['g_ten', 'g_dev'], mainWork: '販売管理（天龍ソフトの取りまとめ）', skills: [['Java', 9], ['IF設計', 6]], certs: ['応用情報'], capMin: 435, join: mk(2, 9) },
    { id: 'm_aoba', name: '青葉', role: 'member', groups: ['g_ten', 'g_dev'], mainWork: '販売管理（請求・バッチ）', skills: [['Java', 5], ['バッチ', 4]], certs: ['基本情報'], capMin: 435, join: mk(3, 1) },
    { id: 'm_kinu', name: '衣笠', role: 'member', groups: ['g_ten', 'g_dev'], mainWork: '販売管理（入金・共通）', skills: [['Java', 3], ['テスト', 3]], certs: [], capMin: 435, join: mk(1, 8) },
    { id: 'm_nach', name: '那智', role: 'member', groups: ['g_ten', 'g_dev'], mainWork: '販売管理の現行調査（赤城さんへ引継いで退場）', skills: [['COBOL', 16], ['業務分析', 8]], certs: ['応用情報'], capMin: 435, left: mk(2, 13) },
    { id: 'm_maya', name: '摩耶', role: 'member', groups: ['g_own', 'g_dev'], mainWork: '会計VUP・保守（日向チームと兼務。火・金と水曜午後は日向チーム）', skills: [['会計', 6], ['Java', 5]], certs: ['基本情報', '簿記2級'], capMin: 435, teamPct: 50, join: mk(5, 1) },
    { id: 'm_suzu', name: '鈴谷', role: 'member', groups: ['g_aga', 'g_dev'], mainWork: '物流連携 第2期（照会・帳票）。阿賀野テックの他案件と半々', skills: [['Java', 7], ['帳票', 5]], certs: ['基本情報'], capMin: 435, teamPct: 50, join: mk(7, 1), half: true },
    { id: 'm_mogm', name: '最上', role: 'bplead', groups: ['g_aga', 'g_dev', 'g_tf'], mainWork: '物流連携（阿賀野テックの取りまとめ）', skills: [['COBOL', 14], ['IF設計', 8]], certs: ['応用情報'], capMin: 435 },
    { id: 'm_kmno', name: '熊野', role: 'member', groups: ['g_aga', 'g_dev', 'g_tf'], mainWork: '物流連携（在庫・棚卸）', skills: [['Java', 6], ['SQL', 6]], certs: ['基本情報'], capMin: 435 },
    { id: 'm_tone', name: '利根', role: 'member', groups: ['g_aga', 'g_dev'], mainWork: '物流連携（テスト・運用）', skills: [['テスト', 4], ['運用設計', 2]], certs: [], capMin: 435 }
  ];
  const MBI = Object.fromEntries(MB.map(m => [m.id, m]));
  MB.forEach(m => { m.joinKey = m.join ? wdFrom(m.join) : START; m.leftKey = m.left ? wdBack(m.left) : MAX_DAY; });
  const OWN = ['m_taka', 'm_atag', 'm_myok', 'm_chok', 'm_maya'], BPOF = { m_nach: 'g_ten', m_suzu: 'g_aga',  m_aka: 'g_ten', m_aoba: 'g_ten', m_kinu: 'g_ten', m_mogm: 'g_aga', m_kmno: 'g_aga', m_tone: 'g_aga' };
  const joined = (id, d) => d >= MBI[id].joinKey && d <= MBI[id].leftKey;
  const weekNo = d => Math.floor((parseDateKey(d) - parseDateKey(START)) / (7 * DAY_MS));
  const teamDay = (m, d) => !m.half || [1, 3].includes(dow(d)) || (dow(d) === 5 && weekNo(d) % 2 === 0); // 50%参画のBP：月・水と隔週金だけチームの仕事

  /* ---------- 休暇（有休・夏季休暇・病欠・これからの予定） ---------- */
  const leave = new Map(MB.map(m => [m.id, new Set()]));
  const span = Math.round((parseDateKey(today) - parseDateKey(START)) / DAY_MS);
  MB.forEach((m, n) => {
    const L = leave.get(m.id);
    for (const i of monthIdx(8)) if (i < 12) { let k = D(i, 3 + (n % 4) * 5); for (let j = 0; j < 3; j++) { L.add(k); k = wdAdd(k, 1); } }
    for (let j = ri(7, 11); j > 0; j--) { const k = wdFrom(addDaysKey(START, ri(0, span))); if (k >= m.joinKey && k <= m.leftKey && k < today) L.add(k); }
  });
  { let k = D(3, 9); for (let j = 0; j < 3; j++) { leave.get('m_kinu').add(k); k = wdAdd(k, 1); } } // インフルエンザ
  [['m_atag', 6], ['m_chok', 8], ['m_chok', 9], ['m_aka', 4], ['m_kmno', 11], ['m_taka', 9]].forEach(([id, n]) => leave.get(id).add(wdAdd(today, n)));
  [...leave.values()].forEach(L => L.delete(today));

  /* ---------- 案件 ---------- */
  const PJ = [
    ['p_sales', '販売管理システム刷新', 0, 'm_atag', mk(17, 28), false, '基幹の販売管理をWeb化する1年半の案件。製造・テストは天龍ソフトに請負。'],
    ['p_logi', '物流倉庫連携基盤（第1期）', 1, 'm_myok', '', false, '倉庫管理システムとの入出荷・在庫連携。本番稼働済み（稼働後の障害対応もここに記録）。'],
    ['p_logi2', '物流倉庫連携基盤（第2期：返品・棚卸）', 2, 'm_myok', mk(15, 28), false, '第1期の稼働後に追加された返品・棚卸の連携。'],
    ['p_inv', 'インボイス対応 帳票改修', 3, 'm_atag', mk(3, 28), true, '適格請求書の様式に合わせた帳票改修（3か月のサポート案件）。'],
    ['p_hr', '人事システム データ移行支援', 4, 'm_myok', mk(6, 10), true, '人事部の新システム導入に伴うデータ移行の支援。'],
    ['p_acc', '会計パッケージ バージョンアップ対応', 5, 'm_myok', mk(10, 28), true, '会計パッケージのVUPに伴うアドオン改修と回帰テスト。'],
    ['p_mnt', '既存システム保守', 6, 'm_chok', '', false, '業務部門からの問い合わせ・不備修正・障害対応。'],
    ['p_bi', 'BI基盤 PoC', 7, 'm_taka', mk(15, 28), false, '来期提案に向けた売上分析基盤の検証。']
  ];
  const LEAD = Object.fromEntries(PJ.map(p => [p[0], p[3]]));
  const FOLDER = { p_sales: '販売管理刷新', p_logi: '物流連携', p_logi2: '物流連携_第2期', p_inv: 'インボイス帳票', p_hr: '人事データ移行', p_acc: '会計VUP', p_mnt: '保守', p_bi: 'BI基盤PoC' };
  const PH_DIR = { プロジェクト管理: '00_管理', 要件定義: '10_要件定義', 外部設計: '20_外部設計', 内部設計: '30_内部設計', CD: '40_製造', UT: '50_単体テスト', IT: '60_結合テスト', ST: '70_総合テスト', '移行・リリース': '80_移行' };
  const PH_ORDER = Object.keys(PH_DIR).slice(1);
  const dir = (pid, cat) => `\\\\nas01\\share\\PJ\\${FOLDER[pid]}\\${PH_DIR[cat] || '90_その他'}`;

  /* ---------- タスク（ここでは素のオブジェクトで扱い、最後にまとめて登録する） ---------- */
  const TK = []; let tn = 0;
  const task = f => { const t = { id: 't' + (++tn), kind: '案件', state: 'next', priority: 'mid', tags: [], inputs: [], outputs: [], quants: [], dueLog: [], estimateMin: 0, rem: 0, prio: 2, act: 0, ...f }; t.order = tn; TK.push(t); return t; };
  const fb = {}; // 手が空いた時の作業（Later にして負荷の計算には入れない）
  fb.m_taka = task({ title: 'メール・社内調整', kind: '事務総務', assigneeId: 'm_taka', state: 'later', createdAt: at(START, H(9)), fbk: true });
  fb.m_atag = task({ title: 'メンバー支援・技術相談', kind: 'その他', assigneeId: 'm_atag', state: 'later', createdAt: at(START, H(9)), fbk: true });
  fb.m_myok = task({ title: 'メンバー支援・技術相談', kind: 'その他', assigneeId: 'm_myok', state: 'later', createdAt: at(START, H(9)), fbk: true });
  fb.m_chok = task({ title: '保守手順書の整備', kind: 'その他', projectId: 'p_mnt', assigneeId: 'm_chok', state: 'later', createdAt: at(START, H(9)), fbk: true });
  const fbOut = { m_taka: [0.5, task({ title: '部の管理業務（日向チーム・山城チーム）', kind: '事務総務', assigneeId: 'm_taka', state: 'later', outside: true, createdAt: at(START, H(9)), fbk: true })], m_myok: [0.35, task({ title: '品質保証委員会の作業', kind: 'その他', assigneeId: 'm_myok', state: 'later', outside: true, createdAt: at(START, H(9)), fbk: true })] };
  fb.m_maya = task({ title: '保守手順書の整備（会計）', kind: 'その他', projectId: 'p_mnt', assigneeId: 'm_maya', state: 'later', createdAt: at(MBI.m_maya.joinKey, H(9)), fbk: true });
  const mayaOut = task({ title: '日向チーム：在庫管理システムの保守（兼務先）', assigneeId: 'm_maya', state: 'later', outside: true, createdAt: at(MBI.m_maya.joinKey, H(9)), fbk: true });
  for (const id of Object.keys(BPOF)) fb[id] = task({ title: '自社業務・スキルアップ', kind: 'その他', assigneeId: id, groupId: BPOF[id], state: 'later', createdAt: at(MBI[id].joinKey, H(9)), fbk: true });

  const SPECIAL = new Map(); // 日付 → 決まった予定
  const special = (d, s, e, who, t, x = {}) => { if (!SPECIAL.has(d)) SPECIAL.set(d, []); SPECIAL.get(d).push({ s, e, who, task: t, ...x }); };
  const meetTask = (title, f) => task({ title, kind: '打ち合わせ', state: 'calendar', estimateMin: 60, ev: true, ...f });

  /* 工程：作業ごとに想定時間を置き、担当ごとに工程の期間へ順番に並べる。factor は「実際はどれだけかかったか」 */
  /* 見積の大きさ：BPは工程の期間を1日 fill 時間で埋める量、自社の人は掛け目（複数案件を掛け持ちするため） */
  const MUL = { m_atag: 2.8, m_chok: 1.75, m_myok: 3.0, m_maya: 1.1 };
  function phase(pid, cat, [fi, fd], [ti, tdd], factor, reason, pk, { report = true, fill = 6.3 } = {}) {
    const from = D(fi, fd), to = wdBack(mk(ti, tdd)), lead = LEAD[pid], byWho = new Map();
    pk.forEach(p => { if (!byWho.has(p[1])) byWho.set(p[1], []); byWho.get(p[1]).push(p); });
    const prev = PH_ORDER[PH_ORDER.indexOf(cat) - 1];
    for (const [who, list] of byWho) {
      const s0 = from < MBI[who].joinKey ? MBI[who].joinKey : from, W = Math.max(1, workdaysBetween(s0, to)), E = list.reduce((a, p) => a + p[2], 0);
      const k = BPOF[who] ? fill * W * (MBI[who].teamPct || 100) / 100 / E : MUL[who] || 1.8;
      let cum = 0, st = s0;
      for (const [title, , estH0, unit, qty, x = {}] of list) {
        const estH = Math.max(2, Math.round(estH0 * k));
        cum += estH0;
        const due = wdAdd(s0, Math.max(0, Math.ceil(cum / E * W) - 1)), ad = at(wdAdd(from, -4), H(17));
        const out = cat === 'CD' ? { id: 'o1', name: 'ソース（Git）', value: `https://git.example.com/${pid.slice(2)}/${encodeURIComponent(title)}` } : { id: 'o1', name: title + '.xlsx', value: `${dir(pid, cat)}\\${title}.xlsx` };
        task({ title, projectId: pid, category: cat, assigneeId: who, groupId: BPOF[who] || '', start: st, due, estimateMin: estH * 60, rem: estH * 60 * factor * (0.85 + rnd() * 0.35), quants: unit ? [{ id: 'q1', unit, plan: qty, done: 0 }] : [], reason,
          inputs: prev ? [{ id: 'i1', name: `${prev}の成果物`, value: dir(pid, prev) }] : [{ id: 'i1', name: '提案書・見積書', value: `${dir(pid, 'プロジェクト管理')}\\提案書.pdf` }], outputs: [out], createdAt: ad, createdBy: lead, assignedAt: ad, assignedBy: lead, ...x });
        st = due;
      }
    }
    if (!report) return;
    // 工程の終わりには所定の報告：工程完了報告書の作成 → 工程完了判定会
    const rd = wdAdd(to, 2), bpLead = pid.startsWith('p_logi') ? 'm_mogm' : 'm_aka', sub = lead === 'm_atag' ? 'm_myok' : 'm_atag';
    task({ title: `【工程完了報告】${cat}`, projectId: pid, category: cat, assigneeId: lead, start: wdAdd(to, -3), due: rd, estimateMin: 6 * 60, rem: 6 * 60 * (0.9 + rnd() * 0.6), prio: 1, tags: ['工程完了報告'], quants: [{ id: 'q1', unit: 'ページ', plan: 12, done: 0 }],
      inputs: [{ id: 'i1', name: `${cat}の成果物`, value: dir(pid, cat) }], outputs: [{ id: 'o1', name: '工程完了報告書', value: `${dir(pid, cat)}\\工程完了報告書_${cat}.xlsx` }], createdAt: at(wdAdd(to, -5), H(10)), createdBy: lead });
    const jd = wdAdd(rd, 1), mt = meetTask(`工程完了判定会（${cat}）`, { projectId: pid, category: cat, assigneeId: lead, day: jd, hm: '15:00', once: true, tags: ['工程完了報告'], estimateMin: 90, createdAt: at(wdAdd(to, -5), H(10)), createdBy: lead });
    special(jd, H(15), H(16, 30), ['m_taka', lead, sub, bpLead].filter(id => joined(id, jd)), mt);
  }

  /* 販売管理システム刷新（1年半・天龍ソフト）：外部設計で要件追加、ITで不具合多発と脆弱性対応が重なって遅れる */
  phase('p_sales', '要件定義', [0, 2], [1, 28], 1.1, '業務ヒアリングの追加', [['現行業務ヒアリング（営業部）', 'm_atag', 36, '件', 12], ['要件定義書（受注・出荷）', 'm_atag', 56, 'ページ', 45], ['非機能要件の整理', 'm_atag', 22, 'ページ', 15], ['現行帳票の棚卸し', 'm_chok', 18, '件', 85], ['要件定義書（請求・入金）', 'm_chok', 50, 'ページ', 38], ['To-Be業務フロー', 'm_chok', 28, 'ページ', 24], ['現行システム調査（受注・出荷）', 'm_nach', 50, '件', 40], ['現行DB・IFの調査', 'm_nach', 40, 'ページ', 30]]);
  task({ title: '引継ぎ資料の作成（那智さん→赤城さん）', kind: 'その他', projectId: 'p_sales', category: '要件定義', assigneeId: 'm_nach', groupId: 'g_ten', start: D(2, 2), due: D(2, 12), estimateMin: 12 * 60, rem: 13 * 60, quants: [{ id: 'q1', unit: 'ページ', plan: 20, done: 0 }], outputs: [{ id: 'o1', name: '引継ぎ資料', value: `${dir('p_sales', '要件定義')}\\引継ぎ_現行調査.xlsx` }], createdAt: at(D(1, 20), H(10)), createdBy: 'm_atag' });
  phase('p_sales', '外部設計', [2, 2], [4, 20], 1.35, '営業部からの要件追加（受注の一括入力）', [['画面設計（受注）', 'm_atag', 64, 'ページ', 60], ['外部設計書のレビュー', 'm_atag', 18, 'ページ', 120], ['画面設計（請求・入金）', 'm_chok', 58, 'ページ', 52], ['帳票設計', 'm_chok', 36, 'ページ', 30], ['IF設計（物流連携）', 'm_aka', 46, 'ページ', 36], ['DB論理設計', 'm_aka', 52, 'ページ', 40], ['バッチ設計（請求締め）', 'm_aoba', 40, 'ページ', 28], ['メッセージ・コード設計', 'm_kinu', 22, 'ページ', 20]]);
  phase('p_sales', '内部設計', [4, 21], [6, 10], 1.05, 'レビュー指摘の反映', [['内部設計（受注）', 'm_aka', 78, 'ページ', 70], ['内部設計（請求）', 'm_aoba', 74, 'ページ', 64], ['内部設計（入金・共通）', 'm_kinu', 68, 'ページ', 58], ['内部設計（帳票）', 'm_chok', 44, 'ページ', 36], ['内部設計のレビュー', 'm_atag', 28, 'ページ', 228]]);
  phase('p_sales', 'CD', [6, 11], [8, 20], 0.95, '共通部品の仕様変更', [['受注登録・変更のCD', 'm_aka', 118, 'ステップ', 4200], ['受注一括取込のCD', 'm_aka', 68, 'ステップ', 2300], ['請求締めバッチのCD', 'm_aoba', 108, 'ステップ', 3600], ['請求書発行のCD', 'm_aoba', 78, 'ステップ', 2600], ['共通部品のCD', 'm_kinu', 58, 'ステップ', 1800], ['入金消込のCD', 'm_kinu', 98, 'ステップ', 3100], ['帳票（請求書・納品書）のCD', 'm_chok', 86, 'ステップ', 2800], ['コードレビュー', 'm_atag', 40, 'ステップ', 20400]], { fill: 4.6 });
  phase('p_sales', 'UT', [7, 15], [9, 10], 1.15, 'テスト仕様の見直し', [['受注のUT', 'm_aka', 78, '項目', 420], ['請求のUT', 'm_aoba', 74, '項目', 380], ['入金・共通のUT', 'm_kinu', 68, '項目', 350], ['帳票のUT', 'm_chok', 38, '項目', 160]], { fill: 2.8 });
  phase('p_sales', 'IT', [9, 11], [12, 5], 1.5, '結合テストで不具合が多発（物流IFの仕様差異）', [['IT環境の構築', 'm_kinu', 28, '', 0], ['IT（受注～出荷連携）', 'm_aka', 136, '項目', 260], ['IT（請求・入金）', 'm_aoba', 126, '項目', 240], ['IT（月次・帳票）', 'm_kinu', 104, '項目', 200], ['IT不具合の修正（帳票）', 'm_chok', 56, '件', 35], ['IT計画・進捗管理', 'm_atag', 48, '', 0]]);
  phase('p_sales', 'ST', [12, 14], [14, 26], 1.0, '', [['ST計画書', 'm_atag', 24, 'ページ', 18, { start: D(11, 20) }], ['STシナリオ（受注・出荷）', 'm_aka', 40, '項目', 120], ['ST実施（受注・出荷）', 'm_aka', 90, '項目', 120], ['STシナリオ（請求・入金）', 'm_aoba', 36, '項目', 100], ['ST実施（請求・入金）', 'm_aoba', 80, '項目', 100], ['ST実施（月次・帳票）', 'm_kinu', 70, '項目', 90], ['ST（帳票・照会）', 'm_maya', 40, '項目', 80]]);
  /* 物流倉庫連携（第1期・阿賀野テック）：移行でデータ品質の問題が出て、稼働直後に障害 */
  phase('p_logi', 'UT', [0, 1], [0, 25], 1.1, '', [['入荷IFのUT', 'm_mogm', 48, '項目', 220], ['在庫照会のUT', 'm_kmno', 42, '項目', 200], ['出荷指示のUT', 'm_tone', 44, '項目', 210]]);
  phase('p_logi', 'IT', [1, 5], [2, 27], 1.2, '倉庫側システムとの接続確認が遅延', [['IT（入荷・在庫）', 'm_mogm', 96, '項目', 180], ['IT（出荷）', 'm_kmno', 86, '項目', 160], ['IT環境・テストデータ準備', 'm_tone', 58, '', 0], ['IT管理・倉庫ベンダー調整', 'm_myok', 46, '', 0]]);
  phase('p_logi', 'ST', [3, 1], [4, 10], 1.15, '業務シナリオの追加', [['ST（業務シナリオ）', 'm_mogm', 86, '項目', 140], ['ST（性能・障害）', 'm_kmno', 66, '項目', 90], ['ST（運用手順）', 'm_tone', 48, '項目', 60], ['ST結果の取りまとめ', 'm_myok', 20, 'ページ', 16]]);
  phase('p_logi', '移行・リリース', [4, 11], [5, 12], 1.5, '本番データの品質問題で移行リハーサルを追加', [['移行計画・リハーサル', 'm_myok', 46, '', 0], ['移行ツールの作成・実行', 'm_mogm', 56, 'ステップ', 1800], ['本番リリース作業', 'm_kmno', 28, '', 0], ['運用引継ぎ資料', 'm_tone', 28, 'ページ', 40]]);
  /* 第2期：返品・棚卸 */
  phase('p_logi2', '要件定義', [6, 1], [6, 28], 1.0, '', [['要件定義（返品）', 'm_myok', 38, 'ページ', 30], ['要件定義（棚卸）', 'm_mogm', 34, 'ページ', 26]]);
  phase('p_logi2', '外部設計', [7, 1], [8, 20], 1.0, '', [['外部設計（返品）', 'm_mogm', 50, 'ページ', 42], ['外部設計（棚卸）', 'm_kmno', 48, 'ページ', 40], ['外部設計（共通・IF）', 'm_tone', 36, 'ページ', 28], ['外部設計（照会・帳票）', 'm_suzu', 30, 'ページ', 22]]);
  phase('p_logi2', '内部設計', [8, 21], [9, 28], 0.9, '', [['内部設計（返品）', 'm_mogm', 48, 'ページ', 44], ['内部設計（棚卸）', 'm_kmno', 46, 'ページ', 40], ['内部設計（共通・IF）', 'm_tone', 30, 'ページ', 26], ['内部設計（照会・帳票）', 'm_suzu', 28, 'ページ', 24]]);
  phase('p_logi2', 'CD', [10, 1], [11, 25], 1.05, 'IF仕様の確定待ち', [['返品処理のCD', 'm_mogm', 88, 'ステップ', 2900], ['棚卸のCD', 'm_kmno', 80, 'ステップ', 2600], ['共通・IFのCD', 'm_tone', 40, 'ステップ', 1200], ['照会・帳票のCD', 'm_suzu', 40, 'ステップ', 1300]], { fill: 5.8 });
  phase('p_logi2', 'UT', [11, 26], [12, 24], 1.1, '', [['返品のUT', 'm_mogm', 58, '項目', 280], ['棚卸のUT', 'm_kmno', 54, '項目', 250]], { report: false, fill: 6.0 });
  phase('p_logi2', 'UT', [11, 26], [12, 24], 1.0, '', [['共通・IFのUT', 'm_tone', 18, '項目', 100]], { report: false, fill: 2.5 });
  phase('p_logi2', 'UT', [11, 26], [12, 24], 1.05, '', [['照会・帳票のUT', 'm_suzu', 20, '項目', 110]], { report: false, fill: 6.0 });
  phase('p_logi2', 'IT', [13, 5], [14, 20], 1.0, '', [['IT（返品）', 'm_mogm', 70, '項目', 150], ['IT（棚卸）', 'm_kmno', 64, '項目', 140], ['IT環境の準備', 'm_tone', 24, '', 0], ['IT（照会・帳票）', 'm_suzu', 30, '項目', 60]], { report: false });
  for (let i = 6; i <= 12; i++) task({ title: `進捗管理・ベンダー調整（${monthNo(i)}月）`, projectId: 'p_logi2', category: 'プロジェクト管理', assigneeId: 'm_myok', start: D(i, 1), due: lastWd(i), estimateMin: 12 * 60, rem: 12 * 60 * (0.9 + rnd() * 0.4), createdAt: at(D(i, 1), H(9)), createdBy: 'm_myok' });
  /* サポート案件（数か月） */
  phase('p_inv', '外部設計', [1, 10], [1, 28], 1.1, '', [['帳票改修の外部設計', 'm_chok', 28, 'ページ', 24]], { report: false });
  phase('p_inv', 'CD', [2, 1], [2, 27], 1.25, '端数処理の仕様確認', [['請求書・領収書のCD', 'm_chok', 48, 'ステップ', 1400], ['インボイス共通部品のCD', 'm_kinu', 30, 'ステップ', 900]], { report: false, fill: 4.5 });
  phase('p_inv', 'UT', [3, 1], [3, 24], 1.2, '', [['インボイス帳票のテスト', 'm_chok', 38, '項目', 180], ['共通部品のテスト', 'm_kinu', 18, '項目', 80], ['リリース・本番確認', 'm_chok', 8, '', 0]], { report: false, fill: 4 });
  phase('p_hr', '外部設計', [4, 15], [5, 8], 1.4, '人事部のデータ定義が想定と違った', [['データ移行設計', 'm_chok', 28, 'ページ', 20]], { report: false });
  phase('p_hr', 'CD', [5, 9], [6, 10], 1.4, '移行元データの不備対応', [['移行プログラムの作成', 'm_chok', 38, 'ステップ', 1100], ['データ移行の検証', 'm_myok', 28, '件', 40], ['移行データの検証支援', 'm_maya', 20, '件', 30]], { report: false });
  phase('p_acc', '外部設計', [7, 1], [7, 28], 0.9, '', [['VUP影響調査', 'm_myok', 38, '件', 60], ['検証計画', 'm_myok', 14, 'ページ', 12]], { report: false });
  phase('p_acc', 'CD', [8, 1], [9, 15], 0.9, '', [['アドオン改修', 'm_chok', 56, 'ステップ', 1600], ['アドオン改修（仕訳連携）', 'm_maya', 40, 'ステップ', 1100]], { report: false });
  phase('p_acc', 'IT', [9, 16], [10, 28], 0.95, '', [['回帰テスト', 'm_chok', 46, '項目', 300], ['回帰テスト（仕訳連携）', 'm_maya', 30, '項目', 180], ['本番切替', 'm_myok', 12, '', 0]], { report: false });

  /* マネージャ・リーダーの月次業務と大きめの仕事 */
  for (let i = 0; i <= 12; i++) {
    const pm = monthNo(i - 1);
    task({ title: `月次報告資料の作成（${pm}月分）`, kind: '事務総務', assigneeId: 'm_taka', start: nthWd(i, 1), due: nthWd(i, 3), estimateMin: 4 * 60, rem: 4 * 60 * (0.9 + rnd() * 0.5), prio: 1, quants: [{ id: 'q1', unit: 'ページ', plan: 10, done: 0 }], outputs: [{ id: 'o1', name: '月次報告', value: `\\\\nas01\\share\\管理\\月次報告\\${pm}月.pptx` }] });
    task({ title: `工数集計・原価管理（${pm}月分）`, kind: '事務総務', assigneeId: 'm_taka', start: nthWd(i, 3), due: nthWd(i, 6), estimateMin: 3 * 60, rem: 3 * 60 * (0.8 + rnd() * 0.6) });
    task({ title: `BP注文書・検収の手続き（${monthNo(i)}月）`, kind: '事務総務', assigneeId: 'm_taka', start: wdAdd(lastWd(i), -4), due: lastWd(i), estimateMin: 2 * 60, rem: 2 * 60 * (0.9 + rnd() * 0.5) });
    for (const id of ['m_atag', 'm_myok']) task({ title: `月次報告（担当案件・${pm}月分）`, kind: '事務総務', assigneeId: id, start: nthWd(i, 1), due: nthWd(i, 2), estimateMin: 2 * 60, rem: 2 * 60 * (0.9 + rnd() * 0.5), prio: 1 });
  }
  const big = (title, who, [fi, fd], [ti, tdd], h, f = 1, x = {}) => task({ title, kind: '事務総務', assigneeId: who, start: D(fi, fd), due: D(ti, tdd), estimateMin: h * 60, rem: h * 60 * f, ...x });
  for (const i of monthIdx(2)) if (i < 12) big('次年度予算・要員計画', 'm_taka', [i, 1], [i, 25], 24, 1.3);
  for (const i of monthIdx(4)) big('新年度の体制・目標設定', 'm_taka', [i, 1], [i, 14], 12, 1.1);
  for (const i of monthIdx(9)) big('下期計画の見直し', 'm_taka', [i, 1], [i, 20], 14, 1.0);
  big('来期提案書（BI基盤）', 'm_taka', [11, 10], [12, 22], 30, 1.1, { projectId: 'p_bi', kind: '案件', category: '要件定義', quants: [{ id: 'q1', unit: 'ページ', plan: 40, done: 0 }] });
  big('BP契約更新の調整（来期）', 'm_taka', [12, 1], [12, 24], 10, 1.0);
  big('ST体制とBP追加要員の相談', 'm_atag', [12, 2], [12, 19], 6, 1.0, { projectId: 'p_sales', kind: '案件', category: 'プロジェクト管理' });
  /* 兼務先の仕事（チーム外：チームの集計・負荷には入れない） */
  for (const i of [1, 4, 7, 10]) big(`他部署の品質監査（${monthNo(i)}月）`, 'm_myok', [i, 5], [i, 25], 10, 1.1, { kind: 'その他', outside: true });
  big('全社 品質基準の改訂案', 'm_myok', [11, 1], [12, 20], 12, 1.0, { kind: 'その他', outside: true });

  /* ---------- 定例・総務・研修 ---------- */
  /* 繰り返しの定例は月ごとに1件（月末に完了。今月の分は次回の予定として残す） */
  const tpl = (title, f) => ({ title, ...f }), RTC = new Map();
  const RT = (key, i) => { const k = key + i; if (!RTC.has(k)) { const { dw, hm, repeat, ...f } = T[key]; RTC.set(k, meetTask(`${T[key].title}・${monthNo(i)}月`, { ...f, mi: i, rkey: key, dw, hm, rep: repeat, createdAt: at(D(i, 1), H(8, 30)) })); } return RTC.get(k); };
  const T = {
    asakai: tpl('朝会（チーム）', { assigneeId: 'm_atag', groupId: 'g_dev', groupOk: true, repeat: 'weekday', estimateMin: 15, dw: 0, hm: '09:00', createdAt: at(START, H(9)) }),
    teamwk: tpl('チーム定例（週次）', { assigneeId: 'm_taka', groupId: 'g_dev', groupOk: true, repeat: 'weekly', dw: 1, hm: '16:00', createdAt: at(START, H(9)) }),
    tenmt: tpl('天龍ソフト 社内定例（週次）', { groupId: 'g_ten', groupOk: true, outside: true, createdBy: 'm_aka', repeat: 'weekly', estimateMin: 30, dw: 1, hm: '17:00', createdAt: at(START, H(9)) }),
    salesmt: tpl('販売管理 案件定例', { assigneeId: 'm_atag', projectId: 'p_sales', category: 'プロジェクト管理', repeat: 'weekly', dw: 3, hm: '13:30', createdAt: at(START, H(9)) }),
    logimt: tpl('物流連携 案件定例', { assigneeId: 'm_myok', projectId: 'p_logi2', category: 'プロジェクト管理', repeat: 'weekly', dw: 4, hm: '13:30', createdAt: at(START, H(9)) }),
    bunai: tpl('部内会議', { assigneeId: 'm_taka', repeat: 'weekly', dw: 2, hm: '10:00', createdAt: at(START, H(9)) }),
    custmt: tpl('顧客月次報告会', { assigneeId: 'm_taka', repeat: 'monthly', estimateMin: 90, hm: '15:00', createdAt: at(START, H(9)) }),
    other: tpl('日向・山城チームの進捗確認会（部長代理）', { assigneeId: 'm_taka', repeat: 'weekly', outside: true, estimateMin: 90, dw: 3, hm: '10:00', createdAt: at(START, H(9)) }),
    budget: tpl('部門予算会議', { assigneeId: 'm_taka', repeat: 'monthly', outside: true, estimateMin: 120, hm: '13:00', createdAt: at(START, H(9)) }),
    qa: tpl('全社 品質保証委員会', { assigneeId: 'm_myok', repeat: 'weekly', outside: true, estimateMin: 120, dw: 5, hm: '15:00', createdAt: at(START, H(9)) })
  };
  const SUPPORT_MT = [
    { from: D(1, 10), to: D(3, 28), who: ['m_atag', 'm_chok'], task: meetTask('インボイス帳票 定例', { assigneeId: 'm_atag', projectId: 'p_inv', category: 'プロジェクト管理', estimateMin: 30, day: D(3, 28), once: true }) },
    { from: D(4, 15), to: D(6, 10), who: ['m_myok', 'm_chok'], task: meetTask('人事データ移行 定例', { assigneeId: 'm_myok', projectId: 'p_hr', category: 'プロジェクト管理', estimateMin: 30, day: D(6, 10), once: true }) },
    { from: D(7, 1), to: D(10, 28), who: ['m_myok', 'm_chok'], task: meetTask('会計VUP 定例', { assigneeId: 'm_myok', projectId: 'p_acc', category: 'プロジェクト管理', estimateMin: 30, day: D(10, 28), once: true }) }
  ];
  const monthly = new Map();
  const monthTask = (key, i, f) => { const k = key + i; if (!monthly.has(k)) monthly.set(k, task({ kind: '事務総務', state: 'calendar', estimateMin: 30, ev: true, once: true, createdAt: at(D(i, 1), H(9)), ...f })); return monthly.get(k); };
  const once = (title, f) => task({ title, kind: '事務総務', state: 'calendar', estimateMin: 60, ev: true, once: true, ...f });
  const lastFri = i => { let k = lastWd(i); for (let j = 0; j < 10 && dow(k) !== 5; j++) k = wdAdd(k, -1); return k; };
  for (let i = 0; i <= 12; i++) {
    const mn = monthNo(i);
    if ([1, 4, 7, 10].includes(mn)) { const t = once(`情報セキュリティ研修（e-learning・${mn}月）`, { groupId: 'g_dev', day: nthWd(i, 15) }); MB.forEach((m, n) => { const d = nthWd(i, 6 + (n % 6)); if (joined(m.id, d)) special(d, H(14), H(15), [m.id], t); }); }
    if (mn === 6) { const t = once('健康診断', { groupId: 'g_own', day: nthWd(i, 12), estimateMin: 165 }); OWN.forEach((id, n) => special(nthWd(i, 4 + n * 2), H(9, 15), H(12), [id], t)); }
    if (mn === 4 || mn === 10) {
      const half = mn === 4 ? '上期' : '下期', k = nthWd(i, mn === 4 ? 2 : 1);
      special(k, mn === 4 ? H(13) : H(15), H(17), OWN, once(mn === 4 ? '全社キックオフ（新年度）' : '下期キックオフ', { groupId: 'g_own', day: k, estimateMin: mn === 4 ? 240 : 120 }));
      special(nthWd(i, 10), H(16), H(17, 30), ['m_atag', 'm_myok', 'm_chok'], once(`セルフ評価シートの作成（${half}）`, { groupId: 'g_own', day: nthWd(i, 10), estimateMin: 90 }));
      const iv = once(`評価面談（${half}）`, { assigneeId: 'm_taka', day: nthWd(i, 13) }); ['m_atag', 'm_myok', 'm_chok'].forEach((id, n) => special(nthWd(i, 13), H(14 + n), H(15 + n), ['m_taka', id], iv));
    }
    if (mn === 11) { const k = nthWd(i, 8); special(k, H(16, 30), H(17), OWN, once('年末調整の書類提出', { groupId: 'g_own', day: k, estimateMin: 30 })); }
    if (mn === 9) { const k = nthWd(i, 4); special(k, H(11, 30), H(11, 50), OWN, once('ストレスチェック', { groupId: 'g_own', day: k, estimateMin: 20 })); }
    if (mn === 7 && i < 12) { const t = once('外部研修（クラウド設計の基礎）', { assigneeId: 'm_chok', day: nthWd(i, 12), estimateMin: 900 }); [11, 12].forEach(n => special(nthWd(i, n), H(9), H(17, 30), ['m_chok'], t, { full: true })); }
    if (mn === 10) { const t = once('天龍ソフト 社内研修', { groupId: 'g_ten', assigneeId: 'm_aoba', day: nthWd(i, 8), estimateMin: 450 }); special(nthWd(i, 8), H(9), H(17, 30), ['m_aoba'], t, { full: true }); }
    if (mn === 12 && i < 12) { const k = lastWd(i); special(k, H(16), H(17, 30), MB.map(m => m.id), once('大掃除・納会', { groupId: 'g_dev', day: k, estimateMin: 90 })); }
  }

  { const k = D(2, 10); special(k, H(13), H(15), ['m_nach', 'm_aka', 'm_atag'], once('業務引継ぎ（那智さん→赤城さん）', { groupId: 'g_ten', projectId: 'p_sales', category: '要件定義', day: k, estimateMin: 120 })); }

  /* 1日の決まった予定（重なったら先に入れた方を残す） */
  const EVC = new Map(), INQ = new Map();
  const firstWdOfWeek = d => { for (let j = 1; j < dow(d); j++) if (isWorkday(addDaysKey(d, -j))) return false; return true; };
  function dayEvents(mid, d) {
    const key = mid + '|' + d; if (EVC.has(key)) return EVC.get(key);
    const out = [], i = monthOf(d), w = dow(d), wn = Math.floor((parseDateKey(d) - parseDateKey(START)) / (7 * DAY_MS)), fw = firstWdOfWeek(d), add = (s, e, t, x = {}) => out.push({ s, e, task: t, ...x });
    for (const e of SPECIAL.get(d) || []) if (e.who.includes(mid)) add(e.s, e.e, e.task, e);
    for (const e of INQ.get(key) || []) add(e.s, e.e, e.task, { tags: [INTERRUPT_TAG] });
    if (mid === 'm_maya' && (w === 2 || w === 5)) add(H(9), H(17, 30), mayaOut, { full: true }); // 兼務先の日
    if (mid === 'm_maya' && w === 3) add(H(13), H(17, 30), mayaOut);
    if (!out.some(e => e.full)) {
      if (mid !== 'm_taka' || fw) add(H(9), H(9, 15), RT('asakai', i));
      if (['m_taka', 'm_atag', 'm_myok'].includes(mid)) add(H(9, 15), H(9, mid === 'm_taka' ? 50 : 35), fb.m_taka);
      if (fw && ['m_taka', 'm_atag', 'm_myok', 'm_chok', 'm_aka', 'm_mogm'].includes(mid)) add(H(16), H(17), RT('teamwk', i));
      if (w === 3 && (['m_atag', 'm_chok', 'm_aka'].includes(mid) || (mid === 'm_taka' && wn % 2 === 0))) add(H(13, 30), H(14, 30), RT('salesmt', i));
      if (w === 4 && (['m_myok', 'm_mogm'].includes(mid) || (mid === 'm_taka' && wn % 2 === 1))) add(H(13, 30), H(14, 30), RT('logimt', i));
      if (w === 2 && mid === 'm_taka') add(H(10), H(11), RT('bunai', i));
      if (w === 3 && mid === 'm_taka') add(H(10), H(11, 30), RT('other', i));
      if (w === 5 && mid === 'm_myok' && wn % 2 === 0) add(H(15), H(17), RT('qa', i));
      if (d === nthWd(i, 2) && mid === 'm_taka') add(H(13), H(15), RT('budget', i));
      if (w === 5) for (const sp of SUPPORT_MT) if (d >= sp.from && d <= sp.to && sp.who.includes(mid)) add(H(10), H(10, 30), sp.task);
      if (d === nthWd(i, 3) && ['m_taka', 'm_atag', 'm_myok'].includes(mid)) add(H(15), H(16, 30), RT('custmt', i));
      if (w === 1 && BPOF[mid] === 'g_ten') add(H(17), H(17, 30), RT('tenmt', i)); // BP社内の定例（グループ共有のチーム外）
      if (d === lastWd(i) && OWN.includes(mid)) add(H(17), H(17, 20), monthTask('kintai', i, { title: `勤怠・経費の月次締め（${monthNo(i)}月）`, groupId: 'g_own', day: d }));
      if (BPOF[mid] && d === lastFri(i)) { const g = BPOF[mid]; add(H(16), H(18), monthTask('kisha' + g, i, { title: `${groupName2(g)} 帰社日（社内会議・面談）`, groupId: g, day: d, estimateMin: 120 })); }
    }
    out.sort((a, b) => a.s - b.s);
    const keep = []; for (const e of out) if (!keep.length || e.s >= keep[keep.length - 1].e) keep.push(e);
    EVC.set(key, keep); return keep;
  }

  /* ---------- 障害（最優先の割り込み） ---------- */
  const satAfter = k => { let x = addDaysKey(k, 1); while (dow(x) !== 6) x = addDaysKey(x, 1); return x; };
  const INC = [
    { day: D(2, 12), h: H(10, 20), title: '夜間バッチ異常終了（売上集計）', pid: 'p_mnt', kind: '障害', by: 'm_taka', who: { m_chok: 12, m_atag: 5 }, est: 8, reason: '本番障害。翌朝の売上報告に間に合わせるため最優先' },
    { day: D(5, 13), h: H(9, 30), title: '出荷データの欠損（第1期 本番稼働後）', pid: 'p_logi', cat: '移行・リリース', kind: '障害', by: 'm_myok', who: { m_mogm: 36, m_kmno: 22, m_myok: 20, m_tone: 8 }, est: 24, reason: '稼働直後の本番障害。倉庫の出荷が止まるため全員で対応', satWork: ['m_mogm', 'm_myok'] },
    { day: D(8, 6), h: H(14), title: '本番DBのディスク逼迫', pid: 'p_mnt', kind: '障害', by: 'm_myok', who: { m_myok: 8, m_chok: 4 }, est: 6, reason: '夜間バッチが止まる前に領域を確保する' },
    { day: D(9, 16), h: H(10), title: '利用ライブラリの脆弱性 緊急パッチ適用', pid: 'p_mnt', kind: '障害', by: 'm_taka', who: { m_atag: 14, m_aka: 20, m_aoba: 12, m_kinu: 8 }, est: 30, reason: '全社のセキュリティ指示（期限1週間）。ITの開始を遅らせて対応' },
    { day: D(11, 6), h: H(13), title: 'インボイス帳票 消費税端数の不具合', pid: 'p_inv', kind: '不備', by: 'm_atag', who: { m_chok: 10, m_kinu: 4 }, est: 8, reason: '顧客への請求書に影響するため優先' },
    { day: wdAdd(today, -3), h: H(9, 40), title: '受注データ連携の夜間遅延', pid: 'p_logi', kind: '障害', by: 'm_myok', who: { m_mogm: 34, m_myok: 6 }, est: 16, reason: '翌朝の出荷に間に合わないため最優先' }
  ];
  const decisions = [], satWork = new Set();
  for (const inc of INC) {
    inc.tasks = Object.entries(inc.who).map(([id, h], n) => task({ title: n ? `${inc.title}（${BPOF[id] ? '修正対応' : '調査支援'}）` : inc.title, kind: inc.kind, projectId: inc.pid, category: inc.cat || '', assigneeId: id, groupId: BPOF[id] || '', priority: 'high', interrupt: true, prio: 0, tags: [INTERRUPT_TAG],
      start: inc.day, due: wdAdd(inc.day, Math.max(1, Math.ceil(h / 8))), avail: at(inc.day, inc.h), estimateMin: Math.round(n ? h * 0.7 : inc.est) * 60, rem: h * 60, createdAt: at(inc.day, inc.h - 5), createdBy: inc.by, assignedAt: at(inc.day, inc.h - 5), assignedBy: inc.by,
      note: n ? '' : inc.reason, outputs: n ? [] : [{ id: 'o1', name: '障害報告書', value: `${dir(inc.pid, '')}\\障害報告\\${inc.day}_${inc.title}.docx` }] }));
    for (const id of inc.satWork || []) satWork.add(id + '|' + satAfter(inc.day));
  }
  /* 問い合わせ（業務部門から。2～3日に1件くらい）。2割は不備として後日修正する */
  const ASK = [
    ['営業部', '売上照会画面の金額が帳票と合わない', ['m_chok', 'm_atag']], ['営業部', '得意先マスタの一括更新の方法', ['m_chok']], ['営業部', '受注取消の操作ミスを戻したい', ['m_chok', 'm_atag']],
    ['経理部', '月次売上帳票の再出力', ['m_chok', 'm_maya']], ['経理部', '仕訳連携のエラー確認', ['m_maya', 'm_myok']], ['経理部', '請求書の宛名変更の手順', ['m_maya', 'm_chok']], ['経理部', '登録番号の印字位置の確認', ['m_chok', 'm_kinu']],
    ['物流部', '出荷指示の再送方法', ['m_mogm', 'm_myok']], ['物流部', '在庫数のずれの調査', ['m_kmno', 'm_myok']], ['物流部', '倉庫コード追加の影響確認', ['m_myok', 'm_mogm']],
    ['情報システム部', 'アカウント棚卸の回答', ['m_myok', 'm_chok']], ['監査室', 'アクセスログの提出', ['m_myok']], ['総務部', '組織変更に伴うマスタ更新', ['m_chok', 'm_myok']]
  ];
  const freeAt = (id, d, len) => { const ev = dayEvents(id, d); for (let k = 0; k < 12; k++) { const s = pick([H(10), H(10, 30), H(11), H(13), H(14, 30), H(15), H(15, 30), H(16)]); if (s + len <= H(18) && !ev.some(e => s < e.e && s + len > e.s) && !(s < H(13) && s + len > H(12))) return s; } return -1; };
  for (let d = START; d <= today; d = addDaysKey(d, 1)) {
    if (!isWorkday(d)) continue;
    for (let n = rnd() < 0.42 ? (rnd() < 0.2 ? 2 : 1) : 0; n > 0; n--) {
      const [dept, what, cands] = pick(ASK), id = cands.find(x => joined(x, d) && !leave.get(x).has(d)); if (!id) continue;
      const len = pick([30, 30, 45, 60, 60, 90, 120]), s = freeAt(id, d, len); if (s < 0 || (d === today && s + len > nowMin)) continue;
      const t = task({ title: `${dept}：${what}`, kind: '問い合わせ', projectId: 'p_mnt', assigneeId: id, groupId: BPOF[id] || '', interrupt: true, tags: [INTERRUPT_TAG], estimateMin: 60, start: d, due: d, createdAt: at(d, s - 10), createdBy: id, assignedAt: at(d, s - 10), assignedBy: id, doneAt: at(d, s + len), once: true, ev: true, day: d });
      if (!INQ.has(id + '|' + d)) INQ.set(id + '|' + d, []);
      INQ.get(id + '|' + d).push({ s, e: s + len, task: t }); EVC.delete(id + '|' + d);
      if (rnd() < 0.2) { const h = ri(3, 9); task({ title: `不備修正：${what}`, kind: '不備', projectId: 'p_mnt', assigneeId: id, groupId: BPOF[id] || '', prio: 1, start: wdAdd(d, 1), due: wdAdd(d, 5), avail: at(wdAdd(d, 1), H(9)), estimateMin: h * 60, rem: h * 60 * (0.8 + rnd() * 0.7), createdAt: at(d, s + len), createdBy: id, note: `${dept}からの問い合わせで判明` }); }
    }
  }

  /* ---------- 1日ずつ進める ---------- */
  const Q = new Map(MB.map(m => [m.id, []]));
  for (const t of TK) if (t.assigneeId && t.rem > 0 && !t.ev && !t.fbk) Q.get(t.assigneeId).push(t);
  const cmp = (a, b) => a.prio - b.prio || (a.due < b.due ? -1 : a.due > b.due ? 1 : 0) || a.order - b.order;
  const recs = [], lastRec = {}, incOf = new Map(); // 割り込みを受けた期間（期限見直しの理由に使う）
  const addRec = (mid, d, s, e, t, tags = []) => {
    if (e - s < 1) return;
    const a = at(d, s), b = at(d, e), l = lastRec[mid];
    if (l && l.taskId === t.id && l.endedAt === a) l.endedAt = b;
    else { lastRec[mid] = { memberId: mid, taskId: t.id, startedAt: a, endedAt: b, tags: t.tags.includes(INTERRUPT_TAG) ? [INTERRUPT_TAG] : tags || [] }; recs.push(lastRec[mid]); }
    t.lastEnd = b; t.act += e - s;
  };
  const finish = (t, ts) => { t.doneAt = ts; t.quants = t.quants.map(q => ({ ...q, done: Math.round(q.plan * (0.92 + rnd() * 0.2)) })); };
  for (let d = START; d <= today; d = addDaysKey(d, 1)) {
    const work = isWorkday(d);
    // 障害が来た日：担当者の手持ちの期限を見直す（割り込みの調整）
    for (const inc of INC) if (inc.day === d) for (const t0 of inc.tasks) {
      const q = Q.get(t0.assigneeId).filter(t => !t.doneAt && t.prio === 2 && !t.outside && t.start <= wdAdd(d, 5)).sort(cmp).slice(0, 2), push = Math.max(1, Math.ceil(inc.who[t0.assigneeId] / 7));
      const actions = q.map(t => { const to = wdAdd(t.due < d ? d : t.due, push), a = { taskId: t.id, act: 'due', from: t.due, to }; t.dueLog.push({ from: t.due, to, by: inc.by, at: t0.avail - 5 * MIN_MS, reason: `「${inc.title}」の対応のため（割り込みの調整）` }); t.due = to; return a; });
      decisions.push({ taskId: t0.id, memberId: t0.assigneeId, groupId: t0.groupId, by: inc.by, at: t0.avail - 5 * MIN_MS, reason: inc.reason, before: ri(78, 102), after: ri(125, 175), overAccepted: true, actions });
      incOf.set(t0.assigneeId, { until: wdAdd(d, 8), title: inc.title });
    }
    for (const m of MB) {
      const mid = m.id;
      if (d < m.joinKey || d > m.leftKey || !teamDay(m, d) || leave.get(mid).has(d)) continue;
      const hw = satWork.has(mid + '|' + d);
      if (!work && !hw) continue;
      const q = Q.get(mid);
      // 期限を過ぎた作業は、リーダーが期限を見直す（2回まで。その先は時間外で取り返す）
      for (const t of q) if (!t.doneAt && t.prio === 2 && t.due < d && t.dueLog.length < 2) {
        const ic = incOf.get(mid), to = wdAdd(d, Math.ceil(t.rem / 330) + 1);
        t.dueLog.push({ from: t.due, to, by: LEAD[t.projectId] || mid, at: at(d, H(9, 40)), reason: ic && d <= ic.until ? `「${ic.title}」の対応で遅れたため` : t.reason || '想定より作業量が多かったため' }); t.due = to;
      }
      const evs = work ? dayEvents(mid, d) : [], live = q.filter(t => !t.doneAt && t.start <= d);
      let end = H(18);
      if (live.some(t => t.prio === 0 && t.avail <= at(d, H(17)))) end += ri(90, 200);
      else if (live.some(t => t.prio > 0 && t.due < d) || live.some(t => t.due <= wdAdd(d, 1) && t.rem > 240)) end += ri(40, 130);
      else if (live.some(t => !t.fbk) && rnd() < 0.35) end += ri(20, 90);
      else if (rnd() < 0.1) end += ri(15, 40);
      end = Math.min(end, H(21, 30));
      for (const e of evs) if (d !== today || e.e <= nowMin) addRec(mid, d, e.s, e.e, e.task, e.tags);
      const slots = !work ? [[H(10), H(12)], [H(13), H(16)]] : evs.some(e => e.full) ? [] : [[H(9), H(12)], [H(13), end]].flatMap(([a, b]) => { const r = []; let x = a; for (const e of evs) { if (e.e <= x || e.s >= b) continue; if (e.s > x) r.push([x, e.s]); x = Math.max(x, e.e); } if (x < b) r.push([x, b]); return r; });
      outer: for (const [a0, b] of slots) {
        let a = a0;
        while (b - a >= 5) {
          if (d === today && a >= nowMin) break outer;
          const ts = at(d, a), soon = wdAdd(d, 3);
          const cand = q.filter(t => !t.doneAt && t.start <= soon && (!t.avail || t.avail <= ts) && (work || t.prio === 0)).sort(cmp)[0];
          const nextAv = Math.min(b, ...q.filter(t => !t.doneAt && t.avail > ts && t.avail < at(d, b)).map(t => (t.avail - parseDateKey(d)) / MIN_MS));
          const stop = d === today ? Math.min(nextAv, nowMin) : nextAv;
          if (!cand) {
            if (!work) break;
            const lim = Math.min(stop, Math.max(a, H(17, 30)));
            if (lim - a >= 5 && fb[mid]) addRec(mid, d, a, lim, fbOut[mid] && rnd() < fbOut[mid][0] ? fbOut[mid][1] : fb[mid]);
            if (nextAv < b && nextAv > a) { a = Math.max(lim, nextAv); continue; }
            break;
          }
          const len = Math.min(stop - a, Math.ceil(cand.rem));
          if (len < 1) break;
          addRec(mid, d, a, a + len, cand);
          cand.rem -= len;
          if (cand.rem <= 0.5) finish(cand, at(d, a + len));
          a += len;
        }
      }
    }
  }

  /* 数量は、記録を止めるたびに「今回こなした数」を入れている想定。完了したものは最終値、途中のものは進み具合に応じた数 */
  const recsOf = new Map(); for (const r of recs) if (r.taskId) { if (!recsOf.has(r.taskId)) recsOf.set(r.taskId, []); recsOf.get(r.taskId).push(r); }
  for (const t of TK) {
    const qs = t.quants.filter(q => q.unit && q.plan), rl = recsOf.get(t.id); if (!qs.length || !rl || t.ev) continue;
    const tot = rl.reduce((a, r) => a + (r.endedAt - r.startedAt), 0) || 1;
    for (const q of qs) {
      let left = t.doneAt ? num(q.done) : Math.round(q.plan * t.act / (t.act + Math.max(0, t.rem)));
      const goal = left;
      rl.forEach((r, i) => { const v = Math.max(0, Math.min(left, i === rl.length - 1 ? left : Math.round(goal * (r.endedAt - r.startedAt) / tot))); left -= v; if (v) (r.qty ||= {})[q.id] = v; });
    }
  }

  /* 高雄・摩耶が「ほかのチームの仕事」に使っていた時間は、日向・山城チームの記録に置き換える（demo-teams.js） */
  const busy = { m_taka: new Map(), m_maya: new Map() }, awayT = new Set([mayaOut, fbOut.m_taka[1], ...TK.filter(t => t.rkey === 'other')]), awayId = new Set([...awayT].map(t => t.id));
  awayT.forEach(t => { t.skip = true; });
  for (let i = recs.length - 1; i >= 0; i--) if (awayId.has(recs[i].taskId)) {
    const r = recs[i], k = dateKey(r.startedAt), z = parseDateKey(k), b = busy[r.memberId]; if (!b.has(k)) b.set(k, []);
    b.get(k).unshift([(r.startedAt - z) / MIN_MS, (r.endedAt - z) / MIN_MS]); recs.splice(i, 1);
  }

  /* ---------- 今の状態を整える ---------- */
  const yest = wdAdd(today, -1);
  for (const t of TK) {
    if (t.fbk && !t.doneAt && MBI[t.assigneeId]?.leftKey < today) t.doneAt = t.lastEnd || at(MBI[t.assigneeId].leftKey, H(18)); // 退場した人の手空き作業は閉じる
    if (t.ev && t.once && !t.doneAt) { if (t.day < today) { if (t.lastEnd) t.doneAt = t.lastEnd; else t.skip = true; } else t.due = (t.day || today) + 'T' + (t.hm || '15:00'); }
    if (t.rkey && !t.skip) { // 定例：過ぎた月は完了、今月の分は次回の予定（繰り返し）にする
      if (t.mi < 12 || t.rep === 'monthly') { if (t.lastEnd) t.doneAt = t.lastEnd; else t.skip = true; }
      else {
        const hm = +t.hm.slice(0, 2) * 60 + +t.hm.slice(3, 5); // 今日のこれからの回があれば今日
        let k = isWorkday(today) && nowMin < hm ? today : wdAdd(today, 1); if (t.dw) while (dow(k) !== t.dw || !isWorkday(k)) k = addDaysKey(k, 1);
        t.due = k + 'T' + t.hm; t.repeat = t.rep;
      }
    }
    if (t.ev) { // 予定の想定時間は、出席者の合計（実績）に合わせる。今月の定例は月末までの見込み
      const elapsed = t.mi === 12 && !t.doneAt ? Math.max(1, workdaysBetween(mk(12), today)) / workdaysBetween(mk(12), lastWd(12)) : 1;
      if (t.act) t.estimateMin = Math.max(t.estimateMin, Math.ceil(t.act / elapsed / 30) * 30);
    }
  }
  // 最近の割り当ては Inbox。いくつか課題・回答待ち・中断・グループ宛てを置く
  const find = (title, who) => TK.find(t => t.title === title && (!who || t.assigneeId === who));
  const itAka = find('IT（受注～出荷連携）', 'm_aka'), inc6 = INC[5].tasks[0];
  if (itAka && !itAka.doneAt) itAka.issue = { kind: '回答待ち', text: '物流IFのテストデータが倉庫ベンダーから届かない（督促済み）', at: at(wdAdd(today, -3), H(11)), by: 'm_aka' };
  if (inc6 && !inc6.doneAt) inc6.issue = { kind: '回答待ち', text: '倉庫側ベンダーのサーバーログ提供待ち', at: at(yest, H(16)), by: 'm_mogm' };
  task({ title: '営業部への仕様確認（返品時の与信戻し）', projectId: 'p_sales', category: 'ST', assigneeId: 'm_atag', state: 'waiting', review: yest, estimateMin: 60, createdAt: at(wdAdd(today, -6), H(11)), createdBy: 'm_atag', note: '営業部の課長に確認中' });
  const rule = task({ title: 'コーディング規約の改訂', kind: 'その他', projectId: 'p_sales', category: 'プロジェクト管理', assigneeId: 'm_atag', state: 'later', estimateMin: 8 * 60, createdAt: at(D(10, 1), H(10)), createdBy: 'm_atag' });
  if (itAka) rule.held = { at: at(wdAdd(today, -10), H(10)), by: 'm_taka', reason: '「IT（受注～出荷連携）」の遅れの挽回を優先', forTask: itAka.id };
  [['監査対応：アクセス権限一覧の作成', 3], ['帳票サーバーの証明書更新の確認', 1]].forEach(([title, h]) => task({ title, kind: '事務総務', assigneeId: 'm_chok', state: 'inbox', due: wdAdd(today, 6), estimateMin: h * 60, createdAt: at(yest, H(17)), createdBy: 'm_taka', assignedAt: at(yest, H(17)), assignedBy: 'm_taka' }));
  task({ title: '工程完了判定会（IT）の日程調整', kind: '事務総務', projectId: 'p_sales', category: 'IT', assigneeId: 'm_taka', due: wdAdd(today, 2), estimateMin: 30, createdAt: at(yest, H(17, 30)), createdBy: 'm_atag', assignedAt: at(yest, H(17, 30)), assignedBy: 'm_atag' });
  task({ title: 'PoC環境の構築（BI基盤）', projectId: 'p_bi', category: '要件定義', groupId: 'g_aga', start: wdAdd(today, 5), due: wdAdd(today, 20), estimateMin: 24 * 60, createdAt: at(wdAdd(today, -4), H(15)), createdBy: 'm_taka', assignedAt: at(wdAdd(today, -4), H(15)), assignedBy: 'm_taka' });
  task({ title: 'BI基盤の要件ヒアリング日程の調整', projectId: 'p_bi', category: '要件定義', assigneeId: 'm_taka', state: 'inbox', estimateMin: 30, createdAt: at(today, H(8, 50)), createdBy: 'm_taka' });
  task({ title: 'データ移行設計（販売管理）', projectId: 'p_sales', category: '移行・リリース', assigneeId: 'm_myok', start: D(13, 6), due: D(14, 10), estimateMin: 40 * 60, createdAt: at(wdAdd(today, -2), H(10)), createdBy: 'm_atag', assignedAt: at(wdAdd(today, -2), H(10)), assignedBy: 'm_atag', inputs: [{ id: 'i1', name: '第1期の移行計画', value: `${dir('p_logi', '移行・リリース')}\\移行計画・リハーサル.xlsx` }] });
  for (const t of TK) if (!t.doneAt && t.state === 'next' && t.assignedAt > at(wdAdd(today, -2), 0) && t.assigneeId && t.assigneeId !== t.assignedBy) t.state = 'inbox';

  /* ---------- 登録 ---------- */
  G.forEach(([id, name, kind, note, from = START, to = MAX_DAY]) => createEnt('group', { name, kind, note, from, to, createdAt: at(from, H(9)) }, id));
  MB.forEach((m, i) => createEnt('member', { name: m.name, role: m.role, groups: m.groups, mainWork: m.mainWork, skills: m.skills.map(([n, y], j) => ({ id: 's' + j, name: n, years: y })), certs: m.certs, capMin: m.capMin, teamPct: m.teamPct || 100, from: m.joinKey, to: m.leftKey, no: i + 1, daysOff: [...leave.get(m.id)].sort(), createdAt: at(m.joinKey, H(9)), createdBy: 'm_taka' }, m.id));
  const estOf = pid => TK.filter(t => t.projectId === pid && !t.ev).reduce((a, t) => a + t.estimateMin, 0);
  const PJX = { p_sales: ['PJ-2025-014', '基幹販売管理システム再構築プロジェクト'], p_logi: ['PJ-2024-031', '物流倉庫管理システム連携基盤構築（第1期）'], p_logi2: ['PJ-2025-022', '物流倉庫管理システム連携基盤構築（第2期 返品・棚卸対応）'],
    p_inv: ['SP-2025-003', '適格請求書等保存方式対応に伴う帳票改修'], p_hr: ['SP-2025-007', '人事給与システム更改に伴うデータ移行支援'], p_acc: ['SP-2025-011', '会計パッケージ バージョンアップ対応'], p_mnt: ['MT-2025-001', '既存業務システム保守・運用支援'], p_bi: ['RD-2025-002', '売上分析基盤（BI）導入に向けた技術検証'] };
  PJ.forEach(([id, title, color, leaderId, due, archived, note]) => createEnt('project', { title, code: PJX[id][0], formal: PJX[id][1], color, leaderId, due, archived, note, budgetMin: id === 'p_mnt' ? 700 * 60 : Math.round(estOf(id) * (['p_sales', 'p_logi', 'p_logi2'].includes(id) ? 1.08 : 1.05) / 600) * 600, createdAt: at(START, H(9)) }, id));
  const keys = Object.keys(DEFAULTS.task).filter(k => k !== 'del');
  for (const t of TK) {
    if (!t.createdAt) t.createdAt = at(t.start || START, H(9));
    if (!t.createdBy) t.createdBy = t.assigneeId || 'm_taka';
    if (t.assigneeId && !t.assignedAt) { t.assignedAt = t.createdAt; t.assignedBy = t.createdBy; }
    if (t.skip) continue;
    if (t.doneAt) t.progress = 100;
    else if (t.act > 0 && t.rem > 0 && !t.ev && !t.fbk) t.progress = Math.min(95, Math.round(t.act / (t.act + t.rem) * 20) * 5); // 進捗%を入れている想定（残りの見積に使う）
    createEnt('task', Object.fromEntries(keys.filter(k => t[k] !== undefined).map(k => [k, t[k]])), t.id);
  }
  decisions.forEach((x, i) => createEnt('decision', { ...x, createdAt: x.at }, 'x' + (i + 1)));
  for (const r of recs) putRecord({ ...r, source: 'timer' });
  store.settings.today = Object.fromEntries(TK.filter(t => t.assigneeId === 'm_taka' && !t.doneAt && !t.fbk && !t.ev && t.due && t.due.slice(0, 10) <= wdAdd(today, 2)).map(t => [t.id, today]));

  // 愛宕さんのPCで、互いの変更を見ずに同じ項目を直した → 競合（解決の練習用）
  const clash = (id, mine, theirs) => {
    if (!store.ents.task.has(id)) return;
    const base = structuredClone(store.ents.task.get(id)); CRDT.write(base, theirs, { dev: 'dDemoTate', by: 'm_atag', at: now() - 40 * MIN_MS });
    patchEnt('task', id, mine); mergeEnt('task', base);
  };
  const stp = find('ST計画書', 'm_atag'), bi = find('来期提案書（BI基盤）', 'm_taka');
  if (stp) clash(stp.id, { due: wdAdd(stp.due.slice(0, 10), 3) }, { due: wdAdd(stp.due.slice(0, 10), 1) });
  if (bi) clash(bi.id, { title: '来期提案書（BI基盤・役員会向け）' }, { title: 'BI基盤 提案書（来期）' });
  buildDemoTeams({ at, dow, wdAdd, wdBack, H, START, D, mk, monthNo, monthOf, today, nowT, nowMin, leave, busy, hol, joinMaya: MBI.m_maya.joinKey });
  Object.assign(store.settings, demoTeams('m_taka'));
  saveSettings();
}
/* 他のメンバーの「今なにをしているか」：今日の最後の記録の続きを計測中として見せる */
function demoLive() { teamList().forEach(t => within(t.sid, () => demoLiveIn(t.sid))); }
function demoLiveIn(sid) {
  const t0 = bizDayStartOfKey(todayKey()), h = new Date().getHours();
  for (const m of members()) {
    if (m.id === me()) continue;
    const last = (idx.byMember.get(m.id) || []).filter(r => r.startedAt >= t0).sort((a, b) => b.endedAt - a.endedAt)[0];
    const on = !!last && h >= 9 && h < 20 && now() - last.endedAt < 90 * MIN_MS;
    store.live.set(sid + '|demo' + m.id, { sp: sid, dev: 'demo' + m.id, memberId: m.id, timer: on ? { taskId: last.taskId, label: getTask(last.taskId)?.title || '', startedAt: last.endedAt } : null, at: now() - 2 * MIN_MS, closed: !on && h >= 18 });
  }
}

/* ---------- お試しの視点 ---------- */
/* 開くたびに視点を選ぶ。選ぶと、この端末だけの設定（表示モード・折り畳み・☆・通知の既読・計測）を初期化して開き直す */
const DEMO_VIEWS = [
  ['m_taka', 'マネージャ', '高雄', '3チームを兼務（伊勢70%・日向15%・山城15%）。上の切り替えでチームごとの俯瞰・負荷・集計、ホームは全チームの自分の分', 'full'],
  ['m_atag', 'リーダー', '愛宕', '販売管理の責任者。遅れている結合テストの調整、割り込みの判断、各自の記録の確認。日向チームは「見るだけ」でつないでいる', 'full'],
  ['m_myok', 'サブリーダー', '妙高', '物流連携の責任者。兼務（チーム80%）で、品質保証委員会の仕事はチーム外', 'full'],
  ['m_chok', 'プロパーメンバー', '鳥海', '自社のメンバー。シンプルな画面で ▶ と ■、インプット・成果物・数量の入力', 'simple'],
  ['m_aka', 'BP責任者', '赤城', '天龍ソフトの責任者。会社宛ての仕事を社内で振り分け、自社のメンバーの記録・集計を個人単位で見る（記録・集計は設定 › 表示モード を多機能にすると出ます）', 'simple'],
  ['m_aoba', 'BPメンバー', '青葉', '天龍ソフトの担当者。自分の仕事に集中する画面', 'simple'],
  ['m_maya', '2チーム兼務', '摩耶', '伊勢50%・日向50%。2つのチームのタスクと記録を1つの画面で扱う', 'simple'],
  ['m_furu', '3チーム兼務', '古鷹', 'インフラ担当。月・火は伊勢、水～木の午前は日向、木の午後と金は山城（山城ではサブリーダー）', 'full'],
  ['h_hiei', '2チーム＋チーム外', '比叡', '日向と山城を兼務し、金曜は社内DX推進室。DX推進室の仕事は、どのチームから見てもチーム外', 'simple'],
  ['h_hagu', '別チームのリーダー', '羽黒', '日向チーム（アジャイル）だけに入っている人。1チームだけなので、切り替えは出ない', 'full']
];
const DEMO_PICKED = NS + '.picked';
function showDemoPicker(canCancel = false) {
  const el = $('#overlay'); el.hidden = false;
  el.innerHTML = `<div class="onboard panel"><h2>お試し：誰の視点で見ますか？</h2>
    <p class="muted small">約1年記録した、架空の3チームのデータです（伊勢：ウォーターフォール開発、日向：アジャイル開発、山城：インフラ・ヘルプデスク。共有フォルダは3つ）。選ぶと、表示の設定・折り畳みなどを初期化して開きます（データはそのまま）。ヘッダーの「お試し」から、いつでも切り替えられます。</p>
    <div class="demo-views">${DEMO_VIEWS.filter(v => getMember(v[0])).map(([id, role, name, sub, mode]) => `<button class="demo-view" data-demo-view="${id}"><b>${esc(role)}</b><span>${esc(name)}さん・${mode === 'full' ? '多機能' : 'シンプル'}表示</span><small>${esc(sub)}</small></button>`).join('')}</div>
    <div class="row-gap mt">${canCancel ? '<button class="btn ghost" id="demoCancel">やめる</button>' : ''}<button class="btn ghost small" data-act="demo-reset">データも作り直す</button><a href="${esc(location.pathname)}" class="small">お試しを終わる</a></div></div>`;
  $$('[data-demo-view]', el).forEach(b => { b.onclick = () => demoPick(b.dataset.demoView); });
  if ($('#demoCancel')) $('#demoCancel').onclick = () => { el.hidden = true; };
}
const demoPick = id => withBusy('視点を切り替えています…', () => demoPickIn(id));
async function demoPickIn(id) {
  if (store.timer.running) stopTimer({ discard: true }); // お試しの計測は残さない
  const v = DEMO_VIEWS.find(x => x[0] === id), today = todayKey(), lim = addDaysKey(today, 3);
  const s = { ...structuredClone(LOCAL_DEFAULTS), ...demoTeams(id), viewMode: v[4], seenSince: now() - 2 * DAY_MS, idleNotifyMin: 0 };
  // 今日やること：期限が近いもの。なければ期限の早い順に3件まで（☆は端末ごとの印）
  const ids = Object.values(DEMO_JOIN[id] || { '': id }).filter(Boolean);
  const mine = [...store.ents.task.values()].filter(t => !t.del && !t.doneAt && !t.outside && ids.includes(t.assigneeId) && !['later', 'calendar', 'waiting', 'inbox'].includes(t.state) && (t.start || '') <= today).sort((a, b) => (a.due || '9') < (b.due || '9') ? -1 : 1);
  const soon = mine.filter(t => t.due && t.due.slice(0, 10) <= lim);
  s.today = Object.fromEntries((soon.length ? soon : mine.slice(0, 3)).map(t => [t.id, today]));
  commit(); await flush(); // 保存の途中で開き直すとデータが失われ、作り直しでマネージャの視点に戻ってしまう
  localStorage.setItem(LS_SETTINGS, JSON.stringify(s));
  localStorage.setItem(LS_TIMER, JSON.stringify(emptyTimer()));
  localStorage.setItem(OPEN_KEY, JSON.stringify(['共有フォルダ']));
  sessionStorage.setItem(DEMO_PICKED, '1');
  location.reload();
}
/* 自分も、今日の最後の記録の続きを計測中にしておく */
function demoMyTimer() {
  if (store.timer.running || !hasMe()) return;
  const t0 = bizDayStartOfKey(todayKey()), h = new Date().getHours();
  const last = recsOfMember('*').filter(r => r.startedAt >= t0).sort((a, b) => b.endedAt - a.endedAt)[0];
  if (!last || h < 9 || h >= 20 || now() - last.endedAt > 90 * MIN_MS) return;
  const t = getTask(last.taskId);
  store.timer = { running: true, startedAt: last.endedAt, taskId: t ? t.id : '', levels: t ? levelsForTask(t) : last.levels, tags: last.tags, note: '', resume: null };
  saveTimer();
}
