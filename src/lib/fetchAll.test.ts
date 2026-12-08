import { describe, expect, it } from 'vitest';
import { fetchAll } from './fetchAll';

const source = (n: number) => (from: number, to: number) => Promise.resolve({ data: Array.from({ length: n }, (_, i) => i).slice(from, to + 1), error: null });

describe('fetchAll', () => {
  it('reads past the 1000 row limit', async () => { expect(await fetchAll(source(2500))).toHaveLength(2500); });
  it('handles an exact multiple of the page size and an empty list', async () => {
    expect(await fetchAll(source(2000))).toHaveLength(2000);
    expect(await fetchAll(source(0))).toEqual([]);
  });
  it('throws when a page fails', async () => { await expect(fetchAll(() => Promise.resolve({ data: null, error: { message: 'x' } }))).rejects.toThrow(); });
});
