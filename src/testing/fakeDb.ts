/* A tiny in-memory stand-in for the Supabase client, for screen tests. Supports select, eq, in, not, order, range, single, maybeSingle, insert, upsert, update, delete.
   Like the real server it returns at most 1000 rows to one request (MAX_ROWS), so a screen that forgets to page through a big table fails its test. */
export const MAX_ROWS = 1000;
type Row = Record<string, unknown>;
export interface Fake { store: Record<string, Row[]>; calls: { table: string; op: string; payload?: unknown; filters?: Record<string, unknown> }[]; fail: Record<string, string>; client: { from: (t: string) => unknown; rpc: (n: string, a: unknown) => Promise<unknown> } }

export function fakeDb(initial: Record<string, Row[]> = {}): Fake {
  const f: Fake = { store: JSON.parse(JSON.stringify(initial)), calls: [], fail: {}, client: { from: () => null, rpc: async () => ({ data: null, error: null }) } };
  let n = 0;
  f.client.from = (table: string) => {
    const filters: ((r: Row) => boolean)[] = []; const eqs: Record<string, unknown> = {};
    let window: [number, number] | null = null; let op: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select'; let payload: unknown; let conflict: string[] = []; let patch: Row = {}; let touched: Row[] = [];
    const exec = () => {
      const all = f.store[table] ?? (f.store[table] = []); const keyFail = f.fail[`${table}.${op}`];
      if (op !== 'select') f.calls.push({ table, op, payload: op === 'update' ? patch : payload, filters: { ...eqs } });
      if (keyFail && op !== 'select') return { data: null, error: { message: keyFail } };
      if (op === 'select') { const hits = all.filter((r) => filters.every((x) => x(r))); const page = window ? hits.slice(window[0], window[1] + 1) : hits; return { data: page.slice(0, MAX_ROWS).map((r) => ({ ...r })), error: null }; }
      if (op === 'delete') { f.store[table] = all.filter((r) => !filters.every((x) => x(r))); return { data: null, error: null }; }
      if (op === 'update') { all.filter((r) => filters.every((x) => x(r))).forEach((r) => Object.assign(r, patch)); return { data: null, error: null }; }
      touched = [];
      for (const p of (Array.isArray(payload) ? payload : [payload]) as Row[]) {
        const hit = op === 'upsert' ? all.find((r) => conflict.length && conflict.every((k) => r[k] === p[k])) : undefined;
        if (hit) { Object.assign(hit, p); touched.push(hit); } else { const row = { id: `id${++n}`, ...p }; all.push(row); touched.push(row); }
      }
      return { data: touched.map((r) => ({ ...r })), error: null };
    };
    const b: Record<string, unknown> = {
      select: () => b, order: () => b, limit: () => b, range: (from: number, to: number) => { window = [from, to]; return b; },
      not: (k: string, o: string, v: unknown) => { filters.push((r) => (o === 'is' ? (v === null ? r[k] !== null && r[k] !== undefined : String(r[k]) !== String(v)) : String(r[k]) !== String(v))); return b; },
      eq: (k: string, v: unknown) => { eqs[k] = v; filters.push((r) => r[k] === v); return b; },
      lt: (k: string, v: unknown) => { filters.push((r) => String(r[k]) < String(v)); return b; },
      lte: (k: string, v: unknown) => { filters.push((r) => String(r[k]) <= String(v)); return b; },
      gte: (k: string, v: unknown) => { filters.push((r) => String(r[k]) >= String(v)); return b; },
      in: (k: string, vs: unknown[]) => { filters.push((r) => vs.includes(r[k])); return b; },
      insert: (p: unknown) => { op = 'insert'; payload = p; return b; },
      upsert: (p: unknown, o?: { onConflict?: string }) => { op = 'upsert'; payload = p; conflict = (o?.onConflict ?? '').split(',').filter(Boolean); return b; },
      update: (p: Row) => { op = 'update'; patch = p; return b; }, delete: () => { op = 'delete'; return b; },
      single: () => { const r = exec(); return Promise.resolve({ ...r, data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data }); },
      maybeSingle: () => { const r = exec(); return Promise.resolve({ ...r, data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data }); },
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(exec()).then(res, rej),
    };
    return b;
  };
  return f;
}
