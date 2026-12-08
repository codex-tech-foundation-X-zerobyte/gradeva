const PAGE = 1000; // the most rows Supabase returns in one request

/** Reads every row, a page at a time. `page` must order by a unique column last so pages never overlap. */
export async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw error instanceof Error ? error : new Error('Could not load the list.');
    all.push(...(data ?? []));
    if (!data || data.length < PAGE) return all;
  }
}
