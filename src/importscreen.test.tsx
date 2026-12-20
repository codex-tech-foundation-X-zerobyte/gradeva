// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { fakeDb } from './testing/fakeDb';
const db = fakeDb({ classes: [{ school_id: 's1', id: 'c4', name: 'Primary 4' }, { school_id: 's1', id: 'c5', name: 'Primary 5' }, { school_id: 's1', id: 'j1', name: 'JSS 1' }], students: [{ school_id: 's1', admission_no: 'ADM/2026/001' }] });
vi.mock('./lib/supabase', () => ({ supabase: { from: (t: string) => (db.client.from as (t: string) => unknown)(t) } }));
vi.mock('./people/api', () => ({ makeLogins: vi.fn() }));
afterEach(cleanup);

it('choosing a real Excel file shows what is ready, what needs fixing, and a repeated admission number', async () => {
  const { ImportPupils } = await import('./people/ImportPupils');
  render(<ImportPupils school={{ id: 's1' }} />);
  const buf = readFileSync(join(process.cwd(), 'src/lib/fixtures/standard.xlsx'));
  const file = new File([new Uint8Array(buf)], 'class-list.xlsx');
  fireEvent.change(screen.getByLabelText(/Excel \(\.xlsx\) or CSV file/), { target: { files: [file] } });
  await waitFor(() => expect(document.querySelector('.notice')?.textContent).toMatch(/4\s*ready,\s*0\s*need fixing/));
  expect(document.querySelector('.notice')?.textContent).toMatch(/ADM\/2026\/001 is repeated or already used/); // already in the school
  expect((screen.getByRole('button', { name: /Import 4 pupils/ }) as HTMLButtonElement).disabled).toBe(true); // blocked until fixed
});

it('a file whose headings we cannot read asks you to match the columns, then imports', async () => {
  const { ImportPupils } = await import('./people/ImportPupils');
  render(<ImportPupils school={{ id: 's1' }} />);
  const file = new File([new Uint8Array(readFileSync(join(process.cwd(), 'src/lib/fixtures/oddheadings.xlsx')))], 'forms.xlsx');
  fireEvent.change(screen.getByLabelText(/Excel \(\.xlsx\) or CSV file/), { target: { files: [file] } });
  await waitFor(() => screen.getByRole('group', { name: 'Match your columns' }));
  expect(document.querySelector('.notice')).toBeNull(); // nothing is guessed
  fireEvent.change(screen.getByLabelText('Pupil name'), { target: { value: '0' } });
  fireEvent.change(screen.getByLabelText('Class'), { target: { value: '1' } });
  expect(document.querySelector('.notice')).toBeNull(); // still needs the phone column
  fireEvent.change(screen.getByLabelText('Parent phone'), { target: { value: '3' } });
  fireEvent.change(screen.getByLabelText('Parent name'), { target: { value: '2' } });
  await waitFor(() => expect(document.querySelector('.notice')?.textContent).toMatch(/2\s*ready,\s*0\s*need fixing/));
  expect((screen.getByRole('button', { name: /Import 2 pupils/ }) as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(screen.getByLabelText(/first row holds headings/i)); // untick: the heading row is now read as a pupil
  await waitFor(() => expect(document.querySelector('.notice')?.textContent).toMatch(/1 need fixing/));
});

it('a plain pasted list in the template order needs no matching', async () => {
  const { ImportPupils } = await import('./people/ImportPupils');
  render(<ImportPupils school={{ id: 's1' }} />);
  fireEvent.change(screen.getByLabelText('Or paste your list'), { target: { value: 'Chidi Okafor,Primary 4,Mrs Okafor,08031234567\nAmaka Eze,Primary 5,Mr Eze,08031234568' } });
  await waitFor(() => expect(document.querySelector('.notice')?.textContent).toMatch(/2\s*ready,\s*0\s*need fixing/));
  expect(screen.queryByRole('group', { name: 'Match your columns' })).toBeNull();
});
