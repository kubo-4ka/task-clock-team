'use strict';
/* 共有データの併合（項目単位の競合検出）
 *
 * データ1件（タスクなど）は、値のほかに m（版情報）を持つ。
 *   m.vv : { 端末ID: 通し番号 }       … この版が「どの端末の何番目の変更まで見ているか」
 *   m.d  : { 項目: [端末, 番号, 時刻, メンバーID] } … 各項目を最後に書いた変更
 *   m.x  : { 項目: [{v,dev,n,at,by}, …] }  … 競合中の候補（互いの変更を見ずに同じ項目を変えた場合だけ）
 *
 * 併合の規則：
 *   ・相手が自分の変更を見た上で書き換えていれば、相手の値（逆も同じ）
 *   ・別々の項目の変更は、両方そのまま活かす
 *   ・互いを見ずに同じ項目を違う値に変えた場合だけ「競合」。候補を全部残し、誰かが選ぶまで待つ
 * どの順番で何度取り込んでも、全端末が同じ結果になる。
 */
const CRDT = (() => {
  const sortKeys = v => Array.isArray(v) ? v.map(sortKeys)
    : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sortKeys(v[k])])) : v;
  const key = v => JSON.stringify(sortKeys(v)) ?? 'undefined';
  const same = (a, b) => a === b || key(a) === key(b);
  const covers = (vv, s) => (vv[s.dev] || 0) >= s.n;
  const meta = () => ({ vv: {}, d: {}, x: {} });

  function write(e, patch, { dev, by, at }) {
    const m = e.m || (e.m = meta());
    const fields = Object.keys(patch).filter(f => f !== 'id' && f !== 'm' && (m.x[f] || !same(e[f], patch[f])));
    if (!fields.length) return [];
    const n = (m.vv[dev] || 0) + 1;
    m.vv[dev] = n;
    for (const f of fields) { e[f] = patch[f]; m.d[f] = [dev, n, at, by]; delete m.x[f]; }
    return fields;
  }
  function siblings(e, f) {
    if (e.m.x[f]) return e.m.x[f];
    const d = e.m.d[f];
    return d ? [{ v: e[f], dev: d[0], n: d[1], at: d[2], by: d[3] }] : [];
  }
  const newer = (a, b) => b.at - a.at || (a.dev < b.dev ? 1 : a.dev > b.dev ? -1 : b.n - a.n);

  /* a と b を併合した新しい1件を返す */
  function merge(a, b) {
    const out = { ...b, ...a, m: meta() };
    for (const vv of [a.m.vv, b.m.vv]) for (const k in vv) out.m.vv[k] = Math.max(out.m.vv[k] || 0, vv[k]);
    for (const f of new Set([...Object.keys(a.m.d), ...Object.keys(b.m.d)])) {
      const sa = siblings(a, f), sb = siblings(b, f);
      const has = (list, s) => list.some(x => x.dev === s.dev && x.n === s.n);
      const keep = sa.filter(s => has(sb, s) || !covers(b.m.vv, s)).concat(sb.filter(s => !has(sa, s) && !covers(a.m.vv, s)));
      if (!keep.length) keep.push(...sa, ...sb);
      keep.sort(newer);
      const win = keep[0];
      out[f] = win.v;
      out.m.d[f] = [win.dev, win.n, win.at, win.by];
      // 候補は（同じ値でも）全部残す。ここで間引くと、取り込む順番によって端末間の結果が食い違う
      if (keep.length > 1) out.m.x[f] = keep;
    }
    return out;
  }
  const distinct = list => list.filter((s, i) => list.findIndex(t => same(t.v, s.v)) === i);
  /* 人に選んでもらう必要がある項目。同じ値を別々に書いただけのものと、lww（新しい方を採る項目）は除く */
  const conflictFields = (e, lww = new Set()) => Object.keys(e.m.x).filter(f => !lww.has(f) && distinct(e.m.x[f]).length > 1);
  /* 削除した人が見ていなかった変更があるか（削除と編集の競合） */
  function editedAfterDelete(e) {
    if (!e.del || !e.del.vv) return [];
    return Object.entries(e.m.d).filter(([f, d]) => f !== 'del' && (e.del.vv[d[0]] || 0) < d[1]).map(([f]) => f);
  }
  function updatedAt(e) { let t = 0; for (const f in e.m.d) t = Math.max(t, e.m.d[f][2]); return t; }
  function valid(e) {
    return !!e && typeof e === 'object' && /^[\w-]{1,64}$/.test(e.id || '') && !!e.m && ['vv', 'd', 'x'].every(k => e.m[k] && typeof e.m[k] === 'object')
      && Object.values(e.m.d).every(d => Array.isArray(d) && d.length === 4 && Number.isFinite(d[1]) && Number.isFinite(d[2]))
      && Object.values(e.m.x).every(l => Array.isArray(l) && l.every(s => s && Number.isFinite(s.n)));
  }
  return { write, merge, siblings, distinct, conflictFields, editedAfterDelete, updatedAt, valid, same, key };
})();
if (typeof module !== 'undefined') module.exports = CRDT;
