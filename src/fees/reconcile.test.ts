import { expect, it } from 'vitest';
import { parseBankCsv, parseBankDay, reconcile, splitLine, toKobo, type AwaitingPay, type BankCredit } from './reconcile';

const pay = (id: string, naira: number, day: string, pupil: string, parents: string[] = []): AwaitingPay => ({ id, kobo: naira * 100, day, pupil, parents });
const cr = (row: number, day: string, naira: number, text = ''): BankCredit => ({ row, day, kobo: naira * 100, text });

it('amounts and dates are read the way Nigerian banks write them, and never guessed', () => {
  expect(toKobo('₦12,500.50')).toBe(1250050); expect(toKobo('85,000')).toBe(8500000); expect(toKobo('abc')).toBeNull(); expect(toKobo('')).toBeNull();
  expect(parseBankDay('05/12/2026')).toBe('2026-12-05'); expect(parseBankDay('2026-12-05')).toBe('2026-12-05'); expect(parseBankDay('05 Dec 2026')).toBe('2026-12-05'); expect(parseBankDay('5-Sep-26')).toBe('2026-09-05');
  expect(parseBankDay('05/12/2026 10:31:07')).toBe('2026-12-05'); expect(parseBankDay('31/02/2026')).toBeNull(); expect(parseBankDay('13/13/2026')).toBeNull(); expect(parseBankDay('hello')).toBeNull();
  expect(splitLine('a,"b, c",d')).toEqual(['a', 'b, c', 'd']);
});

it('a statement with account details above the headings and separate debit and credit columns keeps only money in', () => {
  const csv = ['Account name,GREENFIELD SCHOOL', 'Account no,0123456789', '', 'Date,Description,Debit,Credit,Balance', '04/12/2026,TRF FROM AMAKA EZE,,"85,000.00","900,000.00"', '04/12/2026,POS CHARGE,"50.00",,"899,950.00"', '05/12/2026,NIP/CHIOMA OKAFOR/Fees,,40000,"939,950.00"', 'Closing balance,,,,'].join('\n');
  const r = parseBankCsv(csv);
  expect(r.error).toBeNull(); expect(r.credits.map((c) => [c.day, c.kobo, c.row])).toEqual([['2026-12-04', 8500000, 4], ['2026-12-05', 4000000, 6]]); expect(r.skipped).toBe(1);
  expect(r.credits[0].text).toBe('TRF FROM AMAKA EZE');
});

it('a single Amount column with a Type column keeps only credits; one without a type keeps positive amounts', () => {
  expect(parseBankCsv('Date,Narration,Amount,Type\n2026-12-01,Fees,5000,CR\n2026-12-01,Charge,50,DR').credits).toHaveLength(1);
  expect(parseBankCsv('Date,Narration,Amount\n2026-12-01,Fees,5000\n2026-12-02,Charge,-50').credits).toHaveLength(1);
});

it('a file that is not a bank statement says so plainly instead of showing nothing', () => {
  expect(parseBankCsv('Name,Class\nAda,P3').error).toMatch(/Could not find the Date and Credit/); expect(parseBankCsv('Date,Credit\n2026-12-01,').error).toMatch(/No money-in/);
});

it('same amount within 3 days matches; 4 days apart or a different amount does not', () => {
  const v = reconcile([cr(1, '2026-12-05', 85000), cr(2, '2026-12-09', 85000), cr(3, '2026-12-05', 84999)], [pay('p1', 85000, '2026-12-04', 'Amaka Eze')]);
  expect(v[0]).toMatchObject({ kind: 'matched', payId: 'p1', byName: false }); expect(v[1].kind).toBe('unmatched'); expect(v[2].kind).toBe('unmatched');
  expect(reconcile([cr(1, '2026-12-07', 85000)], [pay('p1', 85000, '2026-12-04', 'A B')])[0].kind).toBe('matched'); // exactly 3 days
});

it('two payments of the same amount: the narration decides, and if it cannot, it is left for a person', () => {
  const pays = [pay('p1', 40000, '2026-12-04', 'Amaka Eze', ['Mrs Eze']), pay('p2', 40000, '2026-12-04', 'Chioma Okafor', ['Mr Okafor'])];
  const v = reconcile([cr(1, '2026-12-05', 40000, 'NIP/CHIOMA OKAFOR/fees')], pays);
  expect(v[0]).toMatchObject({ kind: 'matched', payId: 'p2', byName: true });
  const w = reconcile([cr(1, '2026-12-05', 40000, 'TRANSFER 99812')], pays);
  expect(w[0]).toMatchObject({ kind: 'ambiguous', payIds: ['p1', 'p2'] });
  expect(reconcile([cr(1, '2026-12-05', 40000, 'EZE OKAFOR')], pays)[0].kind).toBe('ambiguous'); // both names appear: a tie is not guessed
});

it('a payment is never claimed by two credits', () => {
  const v = reconcile([cr(1, '2026-12-05', 40000, 'TRF'), cr(2, '2026-12-05', 40000, 'TRF')], [pay('p1', 40000, '2026-12-04', 'Amaka Eze')]);
  expect(v.filter((x) => x.kind === 'matched')).toHaveLength(0); expect(v.every((x) => x.kind === 'ambiguous')).toBe(true);
  const w = reconcile([cr(1, '2026-12-05', 40000, 'TRF'), cr(2, '2026-12-05', 40000, 'AMAKA EZE')], [pay('p1', 40000, '2026-12-04', 'Amaka Eze')]);
  expect(w[1]).toMatchObject({ kind: 'matched', payId: 'p1' }); expect(w[0].kind).toBe('unmatched');
});

it('a unique match frees the other payment for the next credit', () => {
  const pays = [pay('p1', 40000, '2026-12-04', 'Amaka Eze'), pay('p2', 40000, '2026-12-05', 'Chioma Okafor')];
  const v = reconcile([cr(1, '2026-12-01', 40000, 'x'), cr(2, '2026-12-08', 40000, 'y')], pays);
  expect(v.map((x) => x.kind === 'matched' && x.payId)).toEqual(['p1', 'p2']);
});
