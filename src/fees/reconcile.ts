/** Bank reconciliation: match credits on a bank statement to transfer payments that parents sent proof for. Nothing here confirms anything. */

export interface BankCredit { row: number; day: string; text: string; kobo: number }
export interface AwaitingPay { id: string; kobo: number; day: string; pupil: string; parents: string[] }
export type Verdict =
  | { kind: 'matched'; credit: BankCredit; payId: string; byName: boolean }
  | { kind: 'ambiguous'; credit: BankCredit; payIds: string[] }
  | { kind: 'unmatched'; credit: BankCredit };

const WINDOW_DAYS = 3;

/** Splits one CSV line, keeping commas inside quotes. */
export function splitLine(line: string): string[] {
  const out: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { out.push(cur.trim()); cur = ''; } else cur += c;
  }
  out.push(cur.trim()); return out;
}

/** "₦12,500.50", "12 500", "(1,000)" to kobo. Returns null when it is not an amount. */
export function toKobo(s: string): number | null {
  const t = s.replace(/[₦\s]|NGN/gi, '').replace(/,/g, '');
  if (!/^-?\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** Dates as banks write them: dd/mm/yyyy, dd-mm-yyyy, yyyy-mm-dd, "05 Dec 2026", "05-Dec-26". Never guesses mm/dd. */
export function parseBankDay(s: string): string | null {
  const t = s.trim().replace(/[T ]\d{1,2}:\d{2}(:\d{2})?.*$/, '');
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  const ok = (y: number, mo: number, d: number) => { const x = new Date(Date.UTC(y, mo - 1, d)); return x.getUTCFullYear() === y && x.getUTCMonth() === mo - 1 && x.getUTCDate() === d ? `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null; };
  if (m) return ok(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if (m) return ok(+m[3], +m[2], +m[1]);
  m = /^(\d{1,2})[\s/-]([A-Za-z]{3})[A-Za-z]*[\s/,-]+(\d{2}|\d{4})$/.exec(t);
  if (m) { const mo = MONTHS.indexOf(m[2].toLowerCase()) + 1; if (!mo) return null; return ok(m[3].length === 2 ? 2000 + +m[3] : +m[3], mo, +m[1]); }
  return null;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const isDate = (h: string) => /date/.test(h) && !/value/.test(h) || h === 'valuedate';
const CREDIT = /^(credit|credits|cr|deposit|deposits|moneyin|amountcredited|creditamount|paidin)$/;
const DEBIT = /^(debit|debits|dr|withdrawal|withdrawals|moneyout|debitamount|paidout)$/;
const TEXT = /^(description|narration|narrative|details|transactiondetails|remarks|particulars|reference|transactiondescription)$/;
const AMOUNT = /^(amount|transactionamount)$/;
const TYPE = /^(type|drcr|crdr|transactiontype)$/;

export interface Parsed { credits: BankCredit[]; skipped: number; error: string | null }
/** Reads a bank statement saved as CSV. Finds the heading row by itself (banks put account details above it). Only money in is kept. */
export function parseBankCsv(csv: string): Parsed {
  const lines = csv.replace(/^\ufeff/, '').split(/\r?\n/).filter((l) => l.trim());
  let hi = -1; let cols: { date: number; credit: number; debit: number; amount: number; type: number; text: number[] } | null = null;
  for (let i = 0; i < Math.min(lines.length, 40) && !cols; i++) {
    const h = splitLine(lines[i]).map(norm);
    const date = h.findIndex(isDate), credit = h.findIndex((x) => CREDIT.test(x)), amount = h.findIndex((x) => AMOUNT.test(x));
    if (date >= 0 && (credit >= 0 || amount >= 0)) { hi = i; cols = { date, credit, debit: h.findIndex((x) => DEBIT.test(x)), amount, type: h.findIndex((x) => TYPE.test(x)), text: h.map((x, k) => (TEXT.test(x) ? k : -1)).filter((k) => k >= 0) }; }
  }
  if (!cols) return { credits: [], skipped: 0, error: 'Could not find the Date and Credit (or Amount) columns. Download the statement as CSV from your bank and try again.' };
  const credits: BankCredit[] = []; let skipped = 0;
  for (let i = hi + 1; i < lines.length; i++) {
    const c = splitLine(lines[i]); const day = parseBankDay(c[cols.date] ?? '');
    if (!day) { skipped++; continue; }
    let kobo: number | null = null;
    if (cols.credit >= 0) { const v = toKobo(c[cols.credit] ?? ''); kobo = v && v > 0 ? v : null; }
    else {
      const v = toKobo(c[cols.amount] ?? ''); const kind = cols.type >= 0 ? norm(c[cols.type] ?? '') : '';
      if (v !== null && cols.debit < 0) kobo = kind ? (/^(cr|credit)/.test(kind) ? Math.abs(v) : null) : (v > 0 ? v : null);
    }
    if (kobo === null) continue; // a debit or an empty line: not money in
    credits.push({ row: i + 1, day, text: cols.text.map((k) => c[k] ?? '').join(' ').trim(), kobo });
  }
  return { credits, skipped, error: credits.length === 0 ? 'No money-in lines were found in this file.' : null };
}

const dayNum = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000;

/** Name words (3 letters or more) of a pupil and their parents that appear in the narration. */
export function nameHits(text: string, p: AwaitingPay): number {
  const hay = text.toLowerCase();
  const words = new Set([p.pupil, ...p.parents].flatMap((n) => n.toLowerCase().split(/[^a-z]+/)).filter((w) => w.length >= 3));
  return [...words].filter((w) => hay.includes(w)).length;
}

/** Same amount, statement date within 3 days of the day the proof was sent. If two payments could match, names in the narration decide; if names do not settle it, it stays ambiguous. A payment is never claimed twice. */
export function reconcile(credits: BankCredit[], pays: AwaitingPay[]): Verdict[] {
  const claimed = new Set<string>(); const out = new Map<number, Verdict>();
  const cands = (c: BankCredit) => pays.filter((p) => !claimed.has(p.id) && p.kobo === c.kobo && Math.abs(dayNum(p.day) - dayNum(c.day)) <= WINDOW_DAYS);
  let progress = true;
  while (progress) {
    progress = false;
    for (const c of credits) {
      if (out.has(c.row)) continue;
      const list = cands(c); let pick: AwaitingPay | null = null; let byName = false;
      if (list.length === 1) {
        // two credits may want the same payment: only claim when no other open credit competes for it
        const rivals = credits.filter((o) => o !== c && !out.has(o.row) && cands(o).some((p) => p.id === list[0].id));
        if (rivals.length === 0) pick = list[0];
        else { const mine = nameHits(c.text, list[0]); if (mine > 0 && rivals.every((r) => nameHits(r.text, list[0]) < mine)) { pick = list[0]; byName = true; } }
      } else if (list.length > 1) {
        const scored = list.map((p) => ({ p, n: nameHits(c.text, p) })).sort((a, b) => b.n - a.n);
        if (scored[0].n > 0 && scored[0].n > scored[1].n) { pick = scored[0].p; byName = true; }
      }
      if (pick) { claimed.add(pick.id); out.set(c.row, { kind: 'matched', credit: c, payId: pick.id, byName }); progress = true; }
    }
  }
  return credits.map((c) => {
    const done = out.get(c.row); if (done) return done;
    const list = cands(c);
    return list.length > 0 ? { kind: 'ambiguous', credit: c, payIds: list.map((p) => p.id) } : { kind: 'unmatched', credit: c };
  });
}
