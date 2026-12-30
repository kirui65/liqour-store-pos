// Keep requests below PostgREST's default row cap. A stable unique order must
// be supplied by the caller so records with equal names/dates are not skipped.
export async function fetchAllRows<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const pageSize = 500;
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await page(from, from + pageSize - 1);
    if (error) throw error;
    if (!data) throw new Error('The database returned no list data.');
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}
