import { useEffect, type RefObject } from 'react';

/**
 * Lists such as Students, Parents and Debtors have 4 or 5 columns, which on a 390px phone means sideways scrolling and cut-off phone numbers.
 * This labels every cell with its column heading (data-label) and marks suitable tables data-stack, and the stylesheet turns those into one card per row on a phone.
 * A table is suitable when it has 3 to 7 columns and nothing to type in. Wide grids (broadsheet), editable score sheets and the timetable keep scrolling,
 * because comparing across a row is the point of them.
 */
const MIN_COLS = 3;
const MAX_COLS = 7;

export function prepareTable(table: HTMLTableElement): void {
  const heads = table.tHead?.rows[0] ? [...table.tHead.rows[0].cells].map((c) => (c.textContent ?? '').trim()) : [];
  const suitable = heads.length >= MIN_COLS && heads.length <= MAX_COLS && !table.classList.contains('timetable') && !table.hasAttribute('data-no-stack')
    && !table.querySelector('tbody input, tbody select, tbody textarea');
  if (!suitable) { table.removeAttribute('data-stack'); return; }
  table.setAttribute('data-stack', '');
  for (const body of table.tBodies) {
    for (const row of body.rows) {
      const cells = [...row.cells];
      // A row with a cell spanning columns ("No pupils yet") is a message, not a record: leave it as a plain row.
      if (cells.some((c) => c.colSpan > 1)) { row.setAttribute('data-message', ''); continue; }
      row.removeAttribute('data-message');
      cells.forEach((cell, i) => { const label = heads[i] ?? ''; if (cell.getAttribute('data-label') !== label) cell.setAttribute('data-label', label); });
    }
  }
}

/** Keeps every list table under `ref` prepared, including rows that arrive later (search results, data that loads). Attribute changes are not watched, so it cannot loop. */
export function useStackTables(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    let frame = 0;
    const run = () => { frame = 0; root.querySelectorAll<HTMLTableElement>('table.table').forEach(prepareTable); };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(run); };
    run();
    const watcher = new MutationObserver(schedule);
    watcher.observe(root, { childList: true, subtree: true, characterData: true });
    return () => { watcher.disconnect(); if (frame) cancelAnimationFrame(frame); };
  }, [ref]);
}
