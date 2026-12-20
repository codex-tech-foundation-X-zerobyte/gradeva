// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { FeeData } from './useFeeData';

vi.mock('../lib/supabase', () => ({ supabase: {} }));
vi.mock('../auth/SchoolContext', () => ({ useSchool: () => ({ school: { id: 's1' } }) }));
afterEach(cleanup);

const mk = (n: number): FeeData => {
  const kids = Array.from({ length: n }, (_, i) => ({ id: `k${i}`, full_name: `Pupil ${String(i).padStart(3, '0')}`, class_name: i % 2 ? 'Primary 5' : 'Primary 4', section: 'primary' as const, parents: [{ id: `p${i}`, full_name: `Parent ${i}`, phone: `0803${String(1000000 + i)}` }] }));
  return { info: { name: 'Greenfield' } as never, items: [], kids, pays: [], currentPays: [], rows: kids.map((k, i) => ({ id: k.id, due: 100000, paid: 0, balance: 1000 * (i + 1) })), adjs: [], parts: [], snaps: [] };
};

it('a bursar can narrow 250 debtors to a class and to a name, and sees what the shown ones owe', async () => {
  const { Debtors } = await import('./BursarPages');
  render(<Debtors data={mk(250)} />);
  expect(screen.getByText(/250 pupils owe/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Class'), { target: { value: 'Primary 5' } });
  expect(screen.getByText(/125 of 250 pupils shown/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Search debtors'), { target: { value: 'Pupil 249' } });
  expect(screen.getByText(/1 of 250 pupils shown, owing/)).toBeTruthy();
  expect(screen.getAllByRole('row')).toHaveLength(2); // header and the one match
});

it('says so when nothing matches, and says nobody owes when that is true', async () => {
  const { Debtors } = await import('./BursarPages');
  render(<Debtors data={mk(3)} />);
  fireEvent.change(screen.getByLabelText('Search debtors'), { target: { value: 'zzzz' } });
  expect(screen.getByText('No debtor matches that search.')).toBeTruthy();
  cleanup();
  const none = mk(3); none.rows = none.rows.map((r) => ({ ...r, balance: 0 }));
  render(<Debtors data={none} />);
  expect(screen.getByText('No one owes anything this term.')).toBeTruthy();
  expect(screen.queryByLabelText('Search debtors')).toBeNull(); // no filter row when there is no one to filter
});
