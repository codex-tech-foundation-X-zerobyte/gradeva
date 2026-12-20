// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { useRef, useState } from 'react';
import { prepareTable, useStackTables } from './stackTables';

afterEach(cleanup);
const table = (html: string, cls = 'table') => { const t = document.createElement('table'); t.className = cls; t.innerHTML = html; document.body.appendChild(t); return t; };
const head = (...h: string[]) => `<thead><tr>${h.map((x) => `<th>${x}</th>`).join('')}</tr></thead>`;

it('a list table is marked for cards and every cell is labelled by its column heading', () => {
  const t = table(`${head('Pupil', 'Class', 'Balance', '')}<tbody><tr><td>Amaka</td><td>Primary 4</td><td>₦5,000</td><td><button>Remind</button></td></tr></tbody>`);
  prepareTable(t);
  expect(t.hasAttribute('data-stack')).toBe(true);
  const cells = [...t.querySelectorAll('td')].map((c) => c.getAttribute('data-label'));
  expect(cells).toEqual(['Pupil', 'Class', 'Balance', '']); // the button column has no heading, so no label
});

it('a row with a cell spanning columns ("No pupils yet") is a message and keeps its plain look', () => {
  const t = table(`${head('Pupil', 'Class', 'Balance')}<tbody><tr><td colspan="3">No one owes anything.</td></tr></tbody>`);
  prepareTable(t);
  const row = t.querySelector('tbody tr')!;
  expect(row.hasAttribute('data-message')).toBe(true);
  expect(row.querySelector('td')!.hasAttribute('data-label')).toBe(false);
});

it('leaves tables that must be compared across a row, or typed into, as scrolling tables', () => {
  const two = table(`${head('A', 'B')}<tbody><tr><td>1</td><td>2</td></tr></tbody>`); prepareTable(two); expect(two.hasAttribute('data-stack')).toBe(false); // too few columns to be worth it
  const wide = table(`${head('1', '2', '3', '4', '5', '6', '7', '8')}<tbody><tr>${'<td>x</td>'.repeat(8)}</tr></tbody>`); prepareTable(wide); expect(wide.hasAttribute('data-stack')).toBe(false); // a broadsheet
  const editable = table(`${head('Pupil', 'CA', 'Exam')}<tbody><tr><td>Amaka</td><td><input /></td><td><input /></td></tr></tbody>`); prepareTable(editable); expect(editable.hasAttribute('data-stack')).toBe(false); // a score sheet
  const tt = table(`${head('Period', 'Mon', 'Tue')}<tbody><tr><td>1</td><td>x</td><td>y</td></tr></tbody>`, 'table timetable'); prepareTable(tt); expect(tt.hasAttribute('data-stack')).toBe(false);
  const opt = table(`${head('A', 'B', 'C')}<tbody><tr><td>1</td><td>2</td><td>3</td></tr></tbody>`); opt.setAttribute('data-no-stack', ''); prepareTable(opt); expect(opt.hasAttribute('data-stack')).toBe(false);
});

it('a table that becomes editable stops being stacked, and preparing twice changes nothing', () => {
  const t = table(`${head('A', 'B', 'C')}<tbody><tr><td>1</td><td>2</td><td>3</td></tr></tbody>`);
  prepareTable(t); const once = t.outerHTML; prepareTable(t); expect(t.outerHTML).toBe(once);
  t.querySelector('td')!.innerHTML = '<input />'; prepareTable(t); expect(t.hasAttribute('data-stack')).toBe(false);
});

it('rows that arrive later (a search, data that loads) are labelled too, without anyone calling it', async () => {
  function Screen() {
    const ref = useRef<HTMLElement>(null); const [rows, setRows] = useState<string[]>([]);
    useStackTables(ref);
    return <main ref={ref}><button onClick={() => setRows(['Amaka', 'Chidi'])}>load</button><table className="table"><thead><tr><th>Pupil</th><th>Class</th><th>Balance</th></tr></thead><tbody>{rows.map((r) => <tr key={r}><td>{r}</td><td>P4</td><td>₦1</td></tr>)}</tbody></table></main>;
  }
  const { container, getByText } = render(<Screen />);
  expect(container.querySelector('table')!.hasAttribute('data-stack')).toBe(true);
  getByText('load').click();
  await waitFor(() => expect([...container.querySelectorAll('td')].map((c) => c.getAttribute('data-label'))).toEqual(['Pupil', 'Class', 'Balance', 'Pupil', 'Class', 'Balance']));
});
