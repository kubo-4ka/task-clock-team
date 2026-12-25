'use strict';
/* 設定・はじめての画面・同期の表示 */

const OPEN_KEY = NS + '.openSettings';
const openPanels = new Set(readJSON(localStorage.getItem(OPEN_KEY)) || ['共有フォルダ']);
const panel = (key, body, cls = '') => `<details class="panel set-panel ${cls}" data-key="${key}" ${openPanels.has(key) ? 'open' : ''}><summary><h2>${key}</h2></summary>${body}</details>`;
const inNum = (attr, key, label, v, extra = '') => `<label class="field">${label}<input type="number" ${attr}="${key}" value="${esc(v)}" ${extra}></label>`;
const inChk = (attr, key, label, v) => `<label class="check"><input type="checkbox" ${attr}="${key}" ${v ? 'checked' : ''}> ${label}</label>`;
const inText = (attr, key, label, v, extra = '') => `<label class="field">${label}<input ${attr}="${key}" value="${esc(v)}" ${extra} autocomplete="off"></label>`;
const inSel = (attr, key, label, v, opts) => `<label class="field">${label}<select ${attr}="${key}">${options(opts, v)}</select></label>`;

function renderSettings() { ui.own = false; within(viewSid(), renderSettingsIn); }
function renderSettingsIn() {
  // 入力中に作り直すと書きかけが消えるので、フォーカスがある間は触らない
  if ($('#settingsBody').contains(document.activeElement) && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName) && !['checkbox', 'radio'].includes(document.activeElement.type)) return;
  const s = store.settings, c = cfg(), multi = isMulti(), tn = multi ? `<p class="small">対象：<b>${esc(teamName(scope()))}</b>（上の切り替えで変えられます）</p>` : '';
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';
  const full = s.viewMode === 'full';
  const modeOpt = (v, title, sub) => `<label><input type="radio" name="viewMode" data-set="viewMode" value="${v}" ${s.viewMode === v ? 'checked' : ''}><b>${title}</b><small>${sub}</small></label>`;
  setHtml($('#settingsBody'), [
    panel('共有フォルダ', `${DEMO ? '<p class="warn-text">お試しモードです。NASとは同期しません。</p>' : ''}<div class="sync-status">${syncChips()}</div>
      <p class="muted small">チーム全員が読み書きできるNASのフォルダを選びます。変更は数秒後に書き出し、他の人の更新は自動で取り込みます（既定60秒ごと）。書き込むのは自分のファイルだけです。</p>
      ${multi ? teamRows() : ''}<div class="btn-row">${multi ? '' : `<button class="btn primary" data-act="choose-dir">${syncOf(scope()).S.dir ? '共有フォルダを選び直す' : '共有フォルダを選ぶ'}</button>`}<button class="btn ghost" data-act="sync-now">今すぐ同期</button>${DEMO ? '' : '<button class="btn ghost" data-act="team-add">＋ ほかのチームもつなぐ…</button>'}</div>
      ${multi ? '' : '<p class="muted small">兼務などでほかのチームの仕事もする人は、そのチームの共有フォルダもつなぐと、自分のタスクと記録を1つの画面で扱えます。ほかのチームの状況を見るだけの接続もできます。</p>'}
      ${inNum('data-set', 'syncSec', '同期の間隔（秒、15以上）', s.syncSec, 'min="15" max="600"')}${inText('data-set', 'syncPathNote', '共有フォルダの場所（メモ）', s.syncPathNote, 'placeholder="例: \\\\nas01\\share\\team-clock"')}
      <h3 class="sub-h">フォルダが使えない場合（手渡し）</h3>${tn}<div class="btn-row"><button class="btn ghost" data-act="export-file">ファイルに書き出す</button><label class="btn ghost file-btn">ファイルを取り込む<input type="file" id="importFile" accept=".json" multiple></label></div>`),
    panel('自分', `${myTeams().map(t => { const m = getMember(t.me); return `<div class="notice-row"><span>${multi ? teamTag(t.sid) + ' ' : ''}${m ? `${memberNo(m)} <strong>${esc(m.name)}</strong>（${ROLE_LABELS[m.role]}）${multi ? ` <span class="muted small">チームに関わる割合 ${teamPctOf(m)}%</span>` : ''}` : '未設定'}</span><button class="btn ghost small" data-act="edit-member" data-id="${esc(t.me)}">自分の情報を編集</button></div>`; }).join('')}${multi ? '<p class="muted small">休暇の予定と「チームに関わる割合」は、チームごとに登録します。</p>' : ''}
      <h3 class="sub-h">個人版 Task Clock からの移行</h3><p class="muted small">個人版で書き出した JSON を取り込むと、タスク・案件・実績が自分のものとして${multi ? `「${esc(teamName(mainSid()))}」に` : ''}入ります。<b>内容はチーム全員から見えるようになります。</b></p><label class="btn ghost file-btn">個人版の JSON を取り込む<input type="file" id="importPersonal" accept=".json"></label>`),
    panel('表示', `<div class="grid-2">${inSel('data-set', 'theme', 'テーマ', s.theme, [['light', 'ライト'], ['middle', 'ミドル'], ['dark', 'ダーク']])}${inSel('data-set', 'density', '表示密度', s.density, [['normal', '標準'], ['compact', 'コンパクト']])}${inSel('data-set', 'navPosition', 'タブの位置', s.navPosition, [['auto', '自動（狭い画面は下）'], ['top', '上'], ['bottom', '下']])}</div>${inChk('data-set', 'clockEnabled', 'ヘッダーに時計を表示', s.clockEnabled)}${inChk('data-set', 'showNavBack', 'ヘッダーに「← 戻る」を表示（Alt+← ・マウスの戻るボタンでも戻れます）', s.showNavBack !== false)}`),
    panel('自分の勤務と記録', `<div class="grid-2"><label class="field">勤務日の始業時刻<input type="time" data-set="workStart" value="${esc(s.workStart)}"></label><label class="field">日付の区切り時刻<input type="time" data-set="dayBoundary" value="${esc(s.dayBoundary)}"></label>${inSel('data-set', 'workStartMode', '始業の判定', s.workStartMode, [['first', 'その日の最初の記録から'], ['fixed', '勤務日は始業時刻から']])}${inNum('data-set', 'gapMinMinutes', '未記録とみなす空き（分）', s.gapMinMinutes, 'min="1"')}${inNum('data-set', 'minRecordSec', '記録しない短い計測（秒未満）', s.minRecordSec, 'min="0"')}${inNum('data-set', 'longTimerHours', '停止時に終了時刻を確認（時間超）', s.longTimerHours, 'min="1"')}${inNum('data-set', 'sessionIdleHours', '勤務終了とみなす無記録（時間）', s.sessionIdleHours, 'min="1"')}</div>`),
    panel('通知', `${inChk('data-set', 'osNotify', `OSの通知を使う <span class="chip">${{ granted: '許可済み', denied: 'ブロック中', default: '未許可', unsupported: '非対応' }[perm]}</span>`, s.osNotify)}${inChk('data-set', 'osNotifyAlways', '画面を見ている時もOS通知を出す', s.osNotifyAlways)}${inChk('data-set', 'alertEnabled', '問題を定期的に知らせる', s.alertEnabled)}
      <div class="grid-2">${inSel('data-set', 'alertIntervalMinutes', '知らせる間隔', s.alertIntervalMinutes, [[30, '30分'], [60, '1時間'], [120, '2時間'], [240, '4時間']])}${inNum('data-set', 'idleNotifyMin', '計測なしの通知（分、0で無効）', s.idleNotifyMin, 'min="0"')}${inNum('data-set', 'runNotifyMin', '計測中の経過通知（分ごと、0で無効）', s.runNotifyMin, 'min="0"')}${inNum('data-set', 'remindBeforeMin', '予定の事前通知（分前、0で無効）', s.remindBeforeMin, 'min="0"')}${inNum('data-set', 'inboxStaleDays', 'Inbox放置とみなす日数', s.inboxStaleDays, 'min="1"')}${inNum('data-set', 'waitingStaleDays', '回答待ち長期化の日数', s.waitingStaleDays, 'min="1"')}</div><p class="muted small">通知はアプリを開いている間だけ動きます（最小化していても可）。</p>`),
    !full || !isManager() ? '' : panel('チームの設定', `${tn}<p class="muted small">ここの変更は、チーム全員に反映されます。</p>${inText('data-cfg', 'name', 'チーム名（複数のチームをつなぐ人の画面で、見分けるために出します）', c.name, 'placeholder="例: 伊勢チーム"')}<div class="grid-2">${inNum('data-cfg', 'overPct', '過負荷とみなす負荷（%超）', c.overPct, 'min="1"')}${inNum('data-cfg', 'underPct', 'タスク不足とみなす負荷（%未満）', c.underPct, 'min="0"')}${inNum('data-cfg', 'windowDays', '負荷を見る期間（勤務日）', c.windowDays, 'min="1" max="15"')}<label class="field">1日の基準時間<input type="time" data-cfg-time="baseMinutes" value="${hhmmFromMinutes(c.baseMinutes)}"></label>${inNum('data-cfg', 'monthOverLimitHours', '月の時間外の上限目安（時間）', c.monthOverLimitHours, 'min="0"')}${inSel('data-cfg', 'ageMode', '放置・未割当などの日数の数え方', c.ageMode, Object.entries(AGE_MODES))}${inNum('data-cfg', 'staleDays', '放置とみなす日数', c.staleDays, 'min="1"')}${inNum('data-cfg', 'issueDays', '課題・詰まりを緊急にする日数', c.issueDays, 'min="0"')}${inNum('data-cfg', 'groupWaitDays', 'グループ内未割当を知らせる日数', c.groupWaitDays, 'min="0"')}${inNum('data-cfg', 'silentHours', '更新なしを知らせる時間', c.silentHours, 'min="1"')}</div><p class="muted small">「日数の数え方」は、放置・中断したまま・グループ内未割当・課題の緊急化と、各自の「通知」にある Inbox放置・回答待ち長期化に効きます。登録した日などを0日目とし、勤務日の時は「休日」の設定で休みの日を数えません（個人の休暇の日は、勤務日として数えます）。</p>
      ${inChk('data-cfg', 'bpAggregate', 'BP会社は会社単位で表示する（他社の個人名・個人の負荷を出さない）', c.bpAggregate)}
      <div class="grid-2">${inSel('data-cfg-process', 'process', '開発の進め方（工程の候補）', c.process, Object.entries(PROCESS_PRESETS).map(([k, p]) => [k, p.label]))}<p class="muted small">選ぶと、工程の候補をその進め方の一般的な工程に入れ替えます。入れ替えた後も自由に書き換えられます。</p></div>
      <label class="field">大分類（1行に1つ）<textarea data-cfg-list="kinds" rows="5">${esc(c.kinds.join('\n'))}</textarea></label><div class="grid-2 top"><label class="field">工程の候補<textarea data-cfg-list="categories" rows="5">${esc(c.categories.join('\n'))}</textarea></label><label class="field">数量の単位の候補<textarea data-cfg-list="units" rows="5">${esc(c.units.join('\n'))}</textarea></label></div>`),
    !isManager() ? '' : panel('休日', `${tn}<div class="weekday-pick"><span class="muted small">休みの曜日</span>${WEEKDAYS.map((w, i) => `<label class="check"><input type="checkbox" data-wd="${i}" ${c.offWeekdays.includes(i) ? 'checked' : ''}>${w}</label>`).join('')}</div>${inChk('data-cfg', 'nationalHolidays', '日本の祝日を休日にする（自動計算）', c.nationalHolidays)}
      <h3 class="sub-h">会社の休日・出勤日</h3><div class="row-gap"><input type="date" id="holDate" aria-label="日付"><input id="holName" placeholder="名前（年末休暇など）" class="grow" aria-label="名前"><select id="holWork" aria-label="種類"><option value="">休日</option><option value="1">出勤日</option></select><button class="btn ghost small" data-act="add-hol">追加</button></div>
      <div class="hol-list">${c.holidays.map(h => `<div class="hol-row ${h.work ? 'work' : ''}"><span class="d">${esc(h.date)}</span><span>${esc(h.name)}${h.work ? ' <span class="chip">出勤日</span>' : ''}</span><button class="mini-btn" data-act="del-hol" data-id="${esc(h.date)}">削除</button></div>`).join('')}</div><p class="muted small">祝日の移動など、計算と違う日はここで登録した内容が優先されます。チーム全員に反映されます。</p>`),
    !isManager() ? '' : panel('CSVの取り込み・書き出し', `${tn}<p class="muted small">メンバー・所属・案件・タスクを CSV（Excel で開ける形式）で書き出し・取り込みできます。大量の登録は、書き出した CSV（または ひな形）を Excel で編集して取り込むのが楽です。既存の WBS も、列の見出しを合わせればそのまま取り込めます。</p>
      <p>CSVのフォルダ：<b>${s.csvCustom ? esc(s.csvDirName || '選んだフォルダ') : '共有フォルダの中の csv フォルダ'}</b></p>
      <div class="btn-row"><button class="btn primary" data-act="csv-import">取り込む…</button><button class="btn ghost" data-act="csv-export">今のデータを書き出す</button><button class="btn ghost" data-act="csv-template">ひな形を書き出す</button></div>
      <div class="btn-row"><button class="btn ghost small" data-act="csv-choose">別のフォルダを選ぶ</button>${s.csvCustom ? '<button class="btn ghost small" data-act="csv-reset">共有フォルダの csv に戻す</button>' : ''}</div>
      <details class="small"><summary>取り込みのきまり</summary><ul class="tips">
        <li>1行目は見出し。列の順番は自由で、使わない列は無視します。見出しは別名も使えます（例：タスク名＝作業名・作業項目、担当＝担当者、着手予定＝開始日・予定開始、期限＝終了日・予定終了、想定時間＝予定工数・見積工数、人日の列は 1人日＝基準の作業時間 で換算）</li>
        <li>文字コードは UTF-8・Shift_JIS のどちらでも可（自動判別）。書き出しは UTF-8（BOM付き）</li>
        <li><b>埋める列</b>：所属＝名前、メンバー＝名前、案件＝通称か識別コード、タスク＝タスク名（ひな形の見出しに「必須」と付いています）。ほかの列は任意で、空欄なら既定値（更新の時は今の値のまま）</li>
        <li><b>アプリが付ける列</b>：ID と メンバーの番号。<b>新しく登録する行は空欄のまま</b>にします（適当な値を書いても使われません）。ID は「今のデータを書き出す」で出てくるので、更新したい時はそのまま残してください</li>
        <li>ID の列があればその行を更新、なければ 名前（案件は識別コード→通称、タスクは 案件＋タスク名）で探し、無ければ追加します。空欄のセルは今の値のまま</li>
        <li>ファイル名に「メンバー」「所属」「案件」「タスク」が入っていれば種類を判別します（確認画面で変更可）。複数のファイルをまとめて選ぶと、所属→メンバー→案件→タスク の順に取り込みます</li>
        <li>タスクの案件は 識別コード・通称・正式名称のどれでも可。無い案件は新しく作ります。WBS番号の列はタスク名の頭に付けます</li>
        <li>状態：Inbox／Next／Waiting／Calendar／Later／完了（「進行中」「未着手」「済」なども可）。日付は 2026/12/14・2026-12-14・12/14・Excel の日付のどれでも</li>
        <li>おかしい行は、行番号と理由を出してその行だけ外します。直してもう一度取り込めば、同じものは更新になります</li></ul></details>`),
    !isManager() ? '' : panel('バックアップ', `<p class="muted small">チームの全データ（タスク・案件・メンバー・実績）を1つのファイルに書き出します。${multi ? '複数のチームをつないでいる時は、サブリーダー以上として入っているチームの分を、チームごとに書き出します。' : ''}この端末を開いている間に、周期を過ぎていれば自動で書き出します（サブリーダー以上の端末で設定）。</p>
      <div class="grid-2">${inSel('data-set', 'backupEvery', '周期', s.backupEvery, [['off', 'しない'], ['daily', '毎日'], ['weekly', '毎週'], ['monthly', '毎月']])}${inNum('data-set', 'backupKeep', '残す数（古いものから消す）', s.backupKeep, 'min="1" max="200"')}</div>
      <p>保存先：<b>${s.backupCustom ? esc(s.backupDirName || '選んだフォルダ') : '共有フォルダの中の backup フォルダ'}</b></p>
      <div class="btn-row"><button class="btn primary" data-act="backup-now">今すぐバックアップ</button><button class="btn ghost" data-act="backup-choose">別のフォルダを選ぶ</button>${s.backupCustom ? '<button class="btn ghost" data-act="backup-reset">共有フォルダの backup に戻す</button>' : ''}</div>
      <p class="small ${s.backupError ? 'danger-text' : 'muted'}">${s.backupError ? '前回失敗：' + esc(s.backupError) : s.backupLastAt ? `前回 ${fmtDay(s.backupLastAt)} ${fmtTime(s.backupLastAt)}` : 'まだバックアップしていません'}${BACKUP_MS[s.backupEvery] && s.backupLastAt ? `・次回 ${fmtDay(s.backupLastAt + BACKUP_MS[s.backupEvery])} 以降` : ''}</p>
      <p class="muted small">戻すとき：共有フォルダ ›「ファイルを取り込む」でバックアップのファイルを選ぶと、今のデータに足し合わせます（新しい変更は残ります）。誤って削除したものは チーム › 履歴 の「削除したもの」から戻せます。</p>`),
    panel('使い方のコツ', `<ul class="tips"><li>毎日やることは <b>▶ と ■ だけ</b>。別のタスクの ▶ で切り替わります。</li><li>困ったら ⛔。チームの俯瞰画面にすぐ出ます。</li><li>入力欄の記法：<code>@案件</code> <code>#タグ</code> <code>~3h</code>（想定）<code>^12/18</code>（期限）<code>%障害</code>（大分類）<code>&gt;佐藤</code>（担当）<code>=300ステップ</code>（数量）<code>!today</code> <code>!next</code> <code>!チーム外</code> <code>*毎週</code></li><li>ショートカット：<kbd>N</kbd> 入力欄 / <kbd>Space</kbd> 停止・再開 / <kbd>1</kbd>～ 画面切替（左のタブから順に）</li><li>${DEMO ? '<button class="btn ghost small" data-act="demo-reset">サンプルを作り直す</button> <a href="' + esc(location.pathname) + '">お試しを終わる</a>' : isManager() ? '<a href="?demo=1" target="_blank" rel="noopener">サンプルデータで試す</a>（本番のデータとは別に開きます。サブリーダー以上に表示）' : ''}</li></ul>`),
    panel('表示モード', `<p class="muted small">この端末だけの設定です。ふだんはシンプルのままで大丈夫です。</p><div class="view-mode">
      ${modeOpt('simple', 'シンプル', 'ホーム・タスク・設定だけ。毎日の ▶ と ■、インプット・成果物・数量の入力に集中します')}
      ${modeOpt('full', '多機能', 'チームの俯瞰・負荷・案件・記録・集計も表示。リーダーや定例ミーティング向け')}</div>`),
    `<p class="muted small app-version">Task Clock Team ${APP_VERSION}</p>`,
    panel('危険な操作', `<p class="muted small">このPCのデータを消して、最初からやり直します。共有フォルダの内容は消えません（つなぎ直せば戻ります）。<b>まだ同期していない変更は失われます。</b></p><button class="btn danger" data-act="wipe">このPCのデータを消去…</button>`, 'danger-zone')
  ].join(''));
}
function syncChips(sid = isMulti() ? null : teamList()[0].sid) {
  if (sid === null) return ''; // 複数のチームの時は、チームごとの行に出す
  const S = syncOf(sid).S, out = [], dup = clashes.get(sid)?.size;
  if (dup) out.push(`<span class="chip danger" title="以前に2つのチームのデータが混ざった可能性があります">ほかのチームと同じIDのデータ ${dup}件 は取り込んでいません</span>`);
  out.push(S.dir ? `<span class="chip ${S.status === 'ok' ? 'ok' : 'warn'}">フォルダ: ${esc(S.dir.name)}</span>` : '<span class="chip warn">共有フォルダ未設定</span>');
  if (S.lastAt) out.push(`<span class="chip">最終同期 ${new Date(S.lastAt).toLocaleTimeString('ja-JP')}</span>`);
  if (S.error) out.push(`<span class="chip danger">${esc(S.error)}</span>`);
  for (const [f, n] of S.bad) if (n >= 3) out.push(`<span class="chip danger">読めないファイル: ${esc(f)}</span>`);
  out.push(within(sid, () => `<span class="chip">タスク ${tasks().length}・メンバー ${members().length}・実績 ${idx.bySp.get(sid)?.length || 0}</span>`));
  return out.join('');
}
/* ヘッダーの同期表示と、つなぎ直しの案内 */
function renderSyncChip() {
  const ys = activeSyncs(), worst = ['error', 'ask', 'none', 'ok'].map(k => ys.find(y => y.S.status === k)).find(Boolean) || ys[0], S = worst.S, el = $('#syncChip'); // 複数のチームなら、いちばん悪い状態を出す
  const names = k => isMulti() ? `「${ys.filter(y => y.S.status === k).map(y => teamName(y.sid)).join('」「')}」の` : '', my = meIn(mainSid());
  const [txt, cls] = DEMO ? [`お試し：${memberName(my)}（${(DEMO_VIEWS.find(v => v[0] === my) || [])[1] || ROLE_LABELS[getMember(my)?.role] || ''}）`, ''] : !S.dir ? ['共有なし', 'warn'] : S.status === 'ask' ? ['要接続', 'warn'] : S.status === 'error' ? ['同期エラー', 'danger'] : S.busy && !S.lastAt ? ['読み込み中…', ''] : [`同期 ${S.lastAt ? fmtTime(S.lastAt) : ''}`, 'ok'];
  const busy = ys.some(y => y.S.busy && y.S.dir), first = ys.some(y => y.S.busy && y.S.dir && y.S.first);
  // 印の場所はいつも空けておく（同期のたびに幅が変わると、隣のボタンが動いてちらつく）
  setHtml(el, `<span class="sync-mark" aria-hidden="true">${busy ? '<i class="spinner"></i>' : cls === 'ok' ? '✓' : cls ? '!' : '•'}</span><span>${esc(txt)}</span>`); el.className = 'chip chip-btn ' + cls; el.title = DEMO ? 'クリックで視点を切り替え' : S.error || 'クリックで今すぐ同期';
  const b = $('#banner');
  const html = S.status === 'ask' ? `<span>📁 ${esc(names('ask'))}共有フォルダへの接続が切れています。チームの更新が届かず、自分の実績も共有されません。</span><button class="btn primary small" data-act="sync-now">つなぐ</button>`
    : S.status === 'error' ? `<span>⚠ ${esc(names('error'))}同期ができません：${esc(S.error)}　記録はこのPCに保存されているので、作業は続けられます。</span><button class="btn small" data-act="sync-now">再試行</button>`
    : first && !DEMO ? '<i class="spinner" aria-hidden="true"></i><span>共有フォルダから最新の状態を読み込んでいます…　待たずに ▶ で始められます。</span>' : '';
  b.classList.toggle('info', first && !!html && !['ask', 'error'].includes(S.status));
  b.hidden = !html; setHtml(b, html);
  const bad = $('#settingsBody .sync-status'); if (ui.view === 'settings' && bad) { bad.innerHTML = syncChips(); $$('[data-sync-of]').forEach(x => { x.innerHTML = syncChips(spFrom(x.dataset.syncOf)); }); }
}
ACTIONS['sync-now'] = async () => {
  if (!activeSyncs().some(y => y.S.dir)) { setView('settings'); return; }
  const n = await withBusy('共有フォルダと同期しています…', () => syncAll({ request: true })), ng = activeSyncs().filter(y => y.S.status !== 'ok'), pre = y => isMulti() ? teamName(y.sid) + '：' : '';
  toast(ng.length ? ng.map(y => pre(y) + (y.S.error || (y.S.dir ? 'アクセスが許可されませんでした' : '共有フォルダが未設定です'))).join(' / ') : `同期しました${n ? `（${n}件の更新）` : ''}`); renderAll();
};
ACTIONS['choose-dir'] = async el => {
  const sid = el?.dataset?.sid !== undefined ? spFrom(el.dataset.sid) : teamList()[0].sid;
  try { const n = await chooseSharedDir(sid); if (n) toast(`共有フォルダ「${n}」につなぎました`); }
  catch (e) { if (e.code === 'other') await offerAddTeam(e); else if (e.name !== 'AbortError') toast(e.message, null, 9000); }
  renderSyncChip(); renderAll();
};
ACTIONS['export-file'] = () => downloadText(`team_clock_${stamp()}.json`, JSON.stringify(bundle()));
ACTIONS['add-hol'] = () => { const d = $('#holDate').value; if (!d) { toast('日付を入れてください'); return; } const work = !!$('#holWork').value; setCfg({ holidays: [...cfg().holidays.filter(h => h.date !== d), { date: d, name: $('#holName').value.trim() || (work ? '出勤日' : '休日'), work }].sort((a, b) => a.date < b.date ? -1 : 1) }); document.activeElement.blur(); commit(); };
ACTIONS['del-hol'] = (el, d) => { setCfg({ holidays: cfg().holidays.filter(h => h.date !== d) }); commit(); };
ACTIONS.wipe = async () => { const r = await promptDialog({ title: '最終確認', text: 'このPCのデータを消去します。確認のため「消去」と入力してください。', fields: [{ name: 'w', placeholder: '消去' }], ok: '消去する' }); if (r?.w === '消去') { await withBusy('消去しています…', wipeAll); location.reload(); } else if (r) toast('中止しました'); };
ACTIONS['demo-reset'] = () => withBusy('お試しのデータを作り直しています…', async () => { await wipeAll(); try { await (await navigator.storage.getDirectory()).removeEntry('team-demo', { recursive: true }); } catch { /* なければよい */ } for (const s of DEMO_SIDS) { try { await (await navigator.storage.getDirectory()).removeEntry('team-demo-' + s, { recursive: true }); } catch { /* なければよい */ } } location.reload(); });

function bindSettings() {
  const root = $('#settingsBody');
  root.addEventListener('toggle', e => { const d = e.target.closest('.set-panel'); if (!d || d !== e.target) return; if (d.open) openPanels.add(d.dataset.key); else openPanels.delete(d.dataset.key); localStorage.setItem(OPEN_KEY, JSON.stringify([...openPanels])); root._html = null; }, true);
  root.addEventListener('change', async e => {
    const el = e.target, s = store.settings;
    if (el.id === 'importFile' || el.id === 'importPersonal') { await withBusy('ファイルを取り込んでいます…', () => importFiles(el)); return; }
    const val = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Math.max(num(el.min, -1e9), Math.min(num(el.max, 1e9), num(el.value, NaN))) : el.value;
    if (el.type === 'number' && !Number.isFinite(val)) { el.blur(); root._html = null; renderSettings(); return; }
    if (el.dataset.set) {
      const k = el.dataset.set;
      if (k === 'osNotify' && val && 'Notification' in window && Notification.permission !== 'granted' && await Notification.requestPermission() !== 'granted') { el.checked = false; toast('通知が許可されませんでした。ブラウザのサイト設定で許可してください'); return; }
      s[k] = typeof LOCAL_DEFAULTS[k] === 'number' ? num(val, LOCAL_DEFAULTS[k]) : val;
      saveSettings(); applyTheme(); tickClock(); if (k === 'syncSec') startSyncLoop(); renderAll();
      if (k === 'viewMode') toast(val === 'full' ? '多機能表示にしました。チーム・案件・記録・集計が使えます' : 'シンプル表示にしました');
    } else if (el.dataset.cfg) { setCfg({ [el.dataset.cfg]: val }); commit(); }
    else if (el.dataset.cfgProcess) {
      const p = PROCESS_PRESETS[val];
      if (!p || !confirm(`工程の候補を「${p.label}」の一般的な工程に入れ替えます。\n\n${p.categories.join('・')}\n\nこれまでのタスクや記録の工程名は変わりません。`)) { root._html = null; renderSettings(); return; }
      setCfg({ process: val, categories: [...p.categories], units: [...new Set([...p.units, ...cfg().units])] }); commit(); toast(`工程の候補を「${p.label}」にしました`);
    }
    else if (el.dataset.cfgTime) { setCfg({ [el.dataset.cfgTime]: minutesFromHHMM(el.value, 480) || 480 }); commit(); }
    else if (el.dataset.cfgList) { const l = [...new Set(el.value.split('\n').map(x => x.trim()).filter(Boolean))]; if (l.length) { setCfg({ [el.dataset.cfgList]: l }); commit(); } }
    else if (el.dataset.wd) { setCfg({ offWeekdays: $$('[data-wd]:checked', root).map(i => +i.dataset.wd) }); commit(); }
  });
}
async function importFiles(input) {
  for (const file of input.files) {
    try {
      const x = JSON.parse(await file.text());
      if (input.id === 'importPersonal') {
        if (x?.app !== 'TaskClock' || !x.data) throw new Error('個人版 Task Clock の書き出しファイルではありません');
        const d = x.data;
        if (!confirm(`個人版のデータを取り込みます（タスク ${d.tasks?.length || 0}・案件 ${d.projects?.length || 0}・記録 ${d.records?.length || 0}）。\n\n個人的なメモやタスクも、チーム全員から見えるようになります。よろしいですか？`)) break;
        const r = within(mainSid(), () => importTaskClock(d)); commit(); toast(`取り込みました：タスク ${r.t}・案件 ${r.p}・記録 ${r.r}`);
      } else {
        if (x?.app !== 'TaskClockTeam') throw new Error('チーム版の書き出しファイルではありません');
        const to = x.teamId ? teamList().find(t => t.teamId === x.teamId) : null, sid = to ? to.sid : viewSid(); // つないでいるチームのファイルなら、そのチームへ入れる
        if (!to && x.teamId && teamIdOf(sid)) throw new Error('つないでいないチームの書き出しファイルです。データが混ざるため、取り込みません');
        const r = mergeBundle(x, sid); syncOf(sid).markAll(); commit({ local: false }); schedulePush(); toast(`取り込みました：${r.ents}件の更新・実績 ${r.recs}件`);
      }
    } catch (e) { toast(`${file.name}: ${e.message}`, null, 8000); }
  }
  input.value = '';
}

/* ================= はじめての画面 ================= */
/* はじめての画面：チームに参加する／新しくチームを始める／サンプルで試す */
let obMode = '';
function showOnboard(mode = obMode) {
  obMode = mode;
  const el = $('#overlay'), ms = members();
  el.hidden = false;
  const dirBtn = label => `<div class="row-gap"><button class="btn ${sync.S.dir ? 'ghost' : 'primary'}" id="obDir">${sync.S.dir ? `✓ ${esc(sync.S.dir.name)}（選び直す）` : label}</button>${canUseDir() ? '' : '<span class="warn-text small">このブラウザでは使えません（Edge か Chrome で開いてください）</span>'}</div>`;
  const list = ms.length ? `<div class="ob-members">${ms.map(m => `<button class="btn ghost" data-ob="${esc(m.id)}">${memberNo(m)} ${esc(m.name)} <small class="muted">${esc(ROLE_LABELS[m.role] || '')}</small></button>`).join('')}</div>` : '';
  const form = (role, roles) => `<form id="obForm" class="row-gap"><input name="name" placeholder="名前（あだ名でも可）" required class="grow" autocomplete="off" aria-label="名前"><select name="role" aria-label="役割">${options(Object.entries(ROLE_LABELS).filter(([k]) => roles.includes(k)), role)}</select><button class="btn primary">登録して始める</button></form>`;
  const back = '<div class="row-gap mt"><button type="button" class="btn ghost small" data-ob-mode="">← 始め方の選択に戻る</button></div>';
  let body;
  if (obMode === 'join') body = `<h2>チームに参加する</h2>
    <h3>1. 共有フォルダを選ぶ</h3><p class="muted small">リーダーから伝えられた共有フォルダ（例 \\\\nas01\\share\\team-clock）を選びます。フォルダへのアクセスを聞かれたら「アクセスのたびに許可」を選ぶと、次回から聞かれにくくなります。</p>${dirBtn('共有フォルダを選ぶ')}
    <h3>2. 一覧から自分を選ぶ</h3>${sync.S.dir ? `${list || '<p class="warn-text small">まだメンバーが登録されていません。リーダーに登録を頼むか、下で自分を登録してください。</p>'}<details class="mt"><summary class="small">一覧に自分がいない場合（自分で登録する）</summary>${form('member', ['member', 'bplead'])}</details>` : '<p class="muted small">共有フォルダを選ぶと、リーダーが登録したメンバーの一覧が出ます。</p>'}${back}`;
  else if (obMode === 'new') body = `<h2>新しくチームを始める</h2><p class="muted small">チームで最初の1人（サブリーダー以上）が行います。</p>
    <h3>1. 共有フォルダを用意する</h3><p class="muted small">NASに空のフォルダを作り、メンバー全員に読み書きの権限を付けてから選びます。後からでも設定できます。</p>${dirBtn('空の共有フォルダを選ぶ')}
    <h3>2. 自分を登録する</h3>${form('manager', ['manager', 'leader', 'subleader'])}
    <p class="muted small">この後、メンバー・グループ（BP会社）・案件を登録します。登録した内容は共有フォルダに自動で書き出されるので、書き出しの操作は要りません。メンバーには、アプリのURLと共有フォルダの場所を伝えて「チームに参加する」で始めてもらいます。</p>${back}`;
  else body = `<h2>Task Clock Team へようこそ</h2><p class="muted">今していることを ▶ で計測するだけで、チームの状況が見えるようになります。始め方を選んでください。</p>
    <div class="demo-views">
      <button type="button" class="demo-view" data-ob-mode="join"><b>チームに参加する</b><span>共有フォルダが用意されている</span><small>リーダーが共有フォルダとメンバーを準備済みの場合。フォルダを選んで、一覧から自分を選ぶだけです。</small></button>
      <button type="button" class="demo-view" data-ob-mode="new"><b>新しくチームを始める</b><span>最初の1人（サブリーダー以上）</span><small>共有フォルダを用意して自分を登録し、メンバー・グループ・案件を登録します。</small></button>
    </div>`;
  el.innerHTML = `<div class="onboard panel">${body}</div>`;
  const done = id => {
    store.settings.me = id; if (!store.settings.seenSince) store.settings.seenSince = now();
    const isNew = obMode === 'new'; if (isNew) store.settings.viewMode = 'full';
    obMode = ''; saveSettings(); sync.markAll(); el.hidden = true; commit(); schedulePush(500);
    if (isNew) { applyTheme(); ui.teamTab = 'members'; setView('team'); toast('次は「＋ メンバー」「＋ グループ・会社」で登録し、案件の画面で案件を登録してください', null, 12000); }
  };
  if ($('#obDir')) $('#obDir').onclick = async () => { await ACTIONS['choose-dir'](); showOnboard(); };
  $$('[data-ob-mode]', el).forEach(b => { b.onclick = () => showOnboard(b.dataset.obMode); });
  // 押し間違いのまま始まらないよう、どのフォルダの誰として使うかを確かめてから始める
  const sure = async (who, extra = '') => !!await promptDialog({ title: 'この内容で始めますか？', ok: 'この人として始める',
    text: `共有フォルダ：${sync.S.dir ? sync.S.dir.name : '未設定（後から設定できます）'}\n利用者：${who}\n\n${extra}これ以降、このPCでつけた記録はこの人のものになります。始めた後は、利用者を変えられません。間違えた時は、設定 ›「危険な操作」でこのPCのデータを消去して、最初からやり直してください。` });
  $$('[data-ob]', el).forEach(b => { b.onclick = async () => { const m = getMember(b.dataset.ob); if (m && await sure(`${memberNo(m)} ${m.name}（${ROLE_LABELS[m.role] || ''}）`)) done(m.id); }; });
  if ($('#obForm')) $('#obForm').onsubmit = async e => {
    e.preventDefault();
    const f = e.target.elements, id = uid('m');
    if (!await sure(`${f.name.value.trim() || '名前なし'}（${ROLE_LABELS[f.role.value]}）`, '新しいメンバーとして登録します。')) return;
    store.settings.me = id;
    createEnt('member', { name: f.name.value.trim() || '名前なし', role: f.role.value, no: nextMemberNo(), createdBy: id }, id);
    const no = memberNo(getMember(id)); done(id); toast(`${no} で登録しました`);
  };
}

/* ================= 定期バックアップ（サブリーダー以上の端末で） ================= */
const BACKUP_MS = { daily: DAY_MS, weekly: 7 * DAY_MS, monthly: 30 * DAY_MS };
let backupDir = null, backupBusy = false;
async function backupTarget(manual, sid) {
  if (store.settings.backupCustom) {
    backupDir = backupDir || await kvGet('backupDir').catch(() => null);
    if (!backupDir) throw new Error('バックアップ先のフォルダが見つかりません。選び直してください');
    if (backupDir.queryPermission && await backupDir.queryPermission({ mode: 'readwrite' }) !== 'granted' && !(manual && await backupDir.requestPermission({ mode: 'readwrite' }) === 'granted')) throw new Error('バックアップ先への書き込みの許可が必要です（「今すぐバックアップ」を押してください）');
    return backupDir;
  }
  const d = syncOf(sid).S.dir; if (!d) throw new Error('共有フォルダが未設定です');
  return d.getDirectoryHandle('backup', { create: true });
}
async function runBackup({ manual = false } = {}) {
  if (backupBusy) return; backupBusy = true;
  const s = store.settings, sids = myTeams().filter(t => within(t.sid, isManager)).map(t => t.sid), names = [];
  try {
    for (const sid of sids) await backupOne(sid);
    s.backupLastAt = now(); s.backupError = ''; saveSettings(); if (manual) toast(`バックアップしました（${names.join('、')}）`);
  } catch (e) { s.backupError = e.message || String(e); saveSettings(); if (manual) toast('バックアップできませんでした：' + s.backupError, null, 9000); }
  finally { backupBusy = false; }
  async function backupOne(sid) {
    const dir = await backupTarget(manual, sid), pre = `team-clock-backup_${sids.length > 1 && s.backupCustom ? safeName(teamName(sid)) + '_' : ''}`, name = `${pre}${stamp()}.json`;
    const fh = await dir.getFileHandle(name, { create: true }), w = await fh.createWritable();
    try { await w.write(JSON.stringify(bundle(sid))); await w.close(); } catch (e) { try { await w.abort(); } catch { /* 中断済み */ } throw e; }
    const files = []; // 古いものを消す（このアプリが作ったバックアップだけ）
    for await (const [n, h] of dir.entries()) if (h.kind === 'file' && n.startsWith(pre) && /^\d[\d_-]*\.json$/.test(n.slice(pre.length))) files.push(n);
    files.sort(); for (const n of files.slice(0, Math.max(0, files.length - Math.max(1, num(s.backupKeep, 10))))) await dir.removeEntry(n);
    names.push(name);
  }
  if (ui.view === 'settings') { $('#settingsBody')._html = null; renderSettings(); }
}
function checkBackup() { const s = store.settings, every = BACKUP_MS[s.backupEvery]; if (every && eachMine(() => isManager()).some(Boolean) && !store.frozen && now() - num(s.backupLastAt) >= every) runBackup(); }
ACTIONS['backup-now'] = () => withBusy('バックアップしています…', () => runBackup({ manual: true }));
ACTIONS['backup-choose'] = async () => {
  if (!canUseDir()) { toast('このブラウザではフォルダを選べません（Edge か Chrome で開いてください）'); return; }
  try { const d = await window.showDirectoryPicker({ id: 'task-clock-backup', mode: 'readwrite' }); await kvSet('backupDir', d); backupDir = d; Object.assign(store.settings, { backupCustom: true, backupDirName: d.name, backupError: '' }); saveSettings(); renderSettings(); toast(`バックアップ先を「${d.name}」にしました`); }
  catch (e) { if (e.name !== 'AbortError') toast(e.message); }
};
ACTIONS['backup-reset'] = () => { Object.assign(store.settings, { backupCustom: false, backupDirName: '', backupError: '' }); saveSettings(); renderSettings(); };
