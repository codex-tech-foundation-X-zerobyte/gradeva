// A tiny stand-in for Supabase (PostgREST + auth) so the real app can be run and screenshotted without a project.
// Development only: node scripts/mock/server.mjs  (listens on :54321). Reads are real; writes are accepted and kept in memory.
import http from 'node:http';
import { DB, RPC, USERS } from './seed.mjs';

// Parents see only their own children, and a pupil only themselves (the real database enforces this with row-level security).
function scoped(table, rows, user) {
  if (!user) return rows;
  let ids = null;
  if (user.sub === USERS.parent) { const pids = DB.parents.filter((p) => p.user_id === user.sub).map((p) => p.id); ids = new Set(DB.student_parents.filter((l) => pids.includes(l.parent_id)).map((l) => l.student_id)); }
  else if (user.sub === USERS.student) ids = new Set(DB.students.filter((s) => s.user_id === user.sub).map((s) => s.id));
  if (!ids) return rows;
  if (table === 'students') return rows.filter((r) => ids.has(r.id));
  if (['student_parents', 'payments', 'scores', 'attendance', 'fee_adjustments', 'instalments'].includes(table)) return rows.filter((r) => ids.has(r.student_id));
  return rows;
}

const PORT = Number(process.env.MOCK_PORT || 54321);
const unknown = new Set();
const sing = (t) => (/ses$/.test(t) ? t.slice(0, -2) : /ies$/.test(t) ? t.slice(0, -3) + 'y' : t.replace(/s$/, ''));

function parseSelect(sel) {
  const out = []; let i = 0; let depth = 0; let cur = '';
  const parts = [];
  for (const ch of sel) { if (ch === '(') depth++; if (ch === ')') depth--; if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch; }
  if (cur) parts.push(cur);
  for (const p of parts) { const m = p.match(/^(?:(\w+):)?(\w+)(?:!\w+)?\((.*)\)$/s); if (m) out.push({ alias: m[1] || m[2], rel: m[2], inner: m[3] }); }
  return out;
}
function embed(table, row, sel) {
  const copy = { ...row };
  for (const e of parseSelect(sel)) {
    const target = DB[e.rel] ?? [];
    let val;
    const fk = `${sing(e.rel)}_id`;
    if (fk in row) val = target.find((r) => r.id === row[fk]) ?? null;
    else val = target.filter((r) => r[`${sing(table)}_id`] === row.id);
    copy[e.alias] = Array.isArray(val) ? val.map((v) => embed(e.rel, v, e.inner)) : val ? embed(e.rel, val, e.inner) : null;
  }
  return copy;
}
const test = (row, col, op, val) => {
  const v = row[col]; const s = v === null || v === undefined ? null : String(v);
  switch (op) {
    case 'eq': return s === val; case 'neq': return s !== val; case 'gt': return s > val; case 'gte': return s >= val; case 'lt': return s < val; case 'lte': return s <= val;
    case 'in': return val.replace(/^\(|\)$/g, '').split(',').map((x) => x.replace(/^"|"$/g, '')).includes(s);
    case 'is': return val === 'null' ? s === null : String(v) === val; case 'like': case 'ilike': return new RegExp('^' + val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$', 'i').test(s ?? '');
    case 'cs': return true; default: return true;
  }
};
function filterRows(rows, params) {
  let out = rows;
  for (const [k, raw] of params) {
    if (['select', 'order', 'limit', 'offset', 'columns', 'on_conflict'].includes(k)) continue;
    if (k === 'or') { const conds = raw.replace(/^\(|\)$/g, '').split(',').map((c) => c.split('.')); out = out.filter((r) => conds.some(([col, op, ...rest]) => test(r, col, op, rest.join('.')))); continue; }
    const neg = raw.startsWith('not.'); const body = neg ? raw.slice(4) : raw; const dot = body.indexOf('.'); const op = body.slice(0, dot); const val = body.slice(dot + 1);
    out = out.filter((r) => (neg ? !test(r, k, op, val) : test(r, k, op, val)));
  }
  return out;
}
const send = (res, code, body, extra = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Expose-Headers': 'Content-Range', ...extra }); res.end(body === undefined ? '' : JSON.stringify(body)); };
const body = (req) => new Promise((r) => { let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => { try { r(d ? JSON.parse(d) : {}); } catch { r({}); } }); });
const userFromToken = (req) => { const t = (req.headers.authorization || '').replace('Bearer ', ''); try { return JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString()); } catch { return null; } };

http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204);
  const url = new URL(req.url, 'http://x'); const p = url.pathname;
  if (p === '/auth/v1/user') { const u = userFromToken(req); return u ? send(res, 200, { id: u.sub, email: u.email, aud: 'authenticated', role: 'authenticated' }) : send(res, 401, { message: 'no' }); }
  if (p.startsWith('/auth/v1/')) return send(res, 200, {});
  if (p.startsWith('/rest/v1/rpc/')) {
    const fn = p.split('/').pop(); const args = await body(req);
    const h = RPC[fn]; if (!h) { unknown.add(`rpc:${fn}`); return send(res, 200, null); }
    return send(res, 200, h(args, userFromToken(req)));
  }
  if (p.startsWith('/rest/v1/')) {
    const table = p.split('/').pop(); const rows = DB[table];
    if (!rows) { unknown.add(`table:${table}`); return send(res, req.method === 'GET' ? 200 : 201, []); }
    const params = [...url.searchParams.entries()];
    if (req.method === 'GET' || req.method === 'HEAD') {
      let out = filterRows(scoped(table, rows, userFromToken(req)), params);
      const order = url.searchParams.get('order');
      if (order) for (const spec of order.split(',').reverse()) { const [col, dir = 'asc'] = spec.split('.'); out = [...out].sort((a, b) => (a[col] > b[col] ? 1 : a[col] < b[col] ? -1 : 0) * (dir === 'desc' ? -1 : 1)); }
      const total = out.length; const off = Number(url.searchParams.get('offset')) || 0; const lim = Number(url.searchParams.get('limit')); if (off || lim) out = out.slice(off, lim ? off + lim : undefined);  // paging like PostgREST: fetchAll reads 1000 at a time
      const sel = url.searchParams.get('select') || '*';
      out = out.map((r) => embed(table, r, sel));
      const range = { 'Content-Range': `0-${Math.max(0, total - 1)}/${total}` };
      if (req.method === 'HEAD') return send(res, 200, undefined, range);
      if ((req.headers.accept || '').includes('vnd.pgrst.object')) return out.length === 1 ? send(res, 200, out[0], range) : send(res, 406, { message: 'JSON object requested, multiple (or no) rows returned' });
      return send(res, 200, out, range);
    }
    const payload = await body(req);
    if (req.method === 'POST') {
      const list = Array.isArray(payload) ? payload : [payload];
      const keys = (url.searchParams.get('on_conflict') || '').split(',').filter(Boolean);
      const merge = /resolution=merge-duplicates/.test(String(req.headers.prefer || ''));
      list.forEach((r, i) => {  // an upsert updates the row that has the same key, as PostgREST does; anything else adds a row
        const hit = merge && keys.length ? rows.find((x) => keys.every((k) => x[k] === r[k])) : null;
        if (hit) Object.assign(hit, r); else rows.push({ id: `new-${rows.length + i}`, ...r });
      });
      return send(res, 201, list);
    }
    if (req.method === 'PATCH') { filterRows(rows, params).forEach((r) => Object.assign(r, payload)); return send(res, 200, []); }
    if (req.method === 'DELETE') return send(res, 204);
  }
  return send(res, 404, { message: 'not found' });
}).listen(PORT, () => console.log(`mock supabase on :${PORT}`));
process.on('SIGINT', () => { if (unknown.size) console.log('unhandled:', [...unknown].join(', ')); process.exit(0); });
setInterval(() => { if (unknown.size) { console.log('unhandled so far:', [...unknown].join(', ')); unknown.clear(); } }, 4000).unref();
