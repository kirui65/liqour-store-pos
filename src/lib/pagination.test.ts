import { describe, expect, it, vi } from 'vitest';
import { fetchAllRows } from './pagination';

describe('complete database lists', () => {
  it.each([0, 1, 500, 1000, 1253])('loads all %i records, including exact page boundaries', async count => {
    const rows = Array.from({ length: count }, (_, id) => ({ id }));
    const page = vi.fn(async (from: number, to: number) => ({ data: rows.slice(from, to + 1), error: null }));
    expect(await fetchAllRows(page)).toEqual(rows);
    expect(page).toHaveBeenCalledTimes(Math.floor(count / 500) + 1);
    expect(page.mock.calls.every(([from, to]) => to - from === 499)).toBe(true);
  });

  it('rejects a failed later page instead of returning incomplete reports', async () => {
    const error = new Error('Connection lost');
    const page = vi.fn().mockResolvedValueOnce({ data: Array(500).fill({ id: 1 }), error: null })
      .mockResolvedValueOnce({ data: null, error });
    await expect(fetchAllRows(page)).rejects.toBe(error);
  });

  it('does not treat an invalid response as an empty inventory', async () => {
    await expect(fetchAllRows(async () => ({ data: null, error: null }))).rejects.toThrow('no list data');
  });
});
