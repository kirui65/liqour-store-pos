import { describe, expect, it } from 'vitest';
import { calculateExpectedTillCash, calculateGrossProfit, suggestedReorderQuantity } from './posMetrics';

describe('POS operations metrics', () => {
  it('reconciles float, cash sales, deposits, and withdrawals', () => {
    expect(calculateExpectedTillCash(500, 3250, 200, 150)).toBe(3800);
  });

  it('calculates gross profit and margin from net sales and cost', () => {
    expect(calculateGrossProfit(1000, 650)).toEqual({ grossProfit: 350, grossMargin: 35 });
  });

  it('returns a zero margin when there are no net sales', () => {
    expect(calculateGrossProfit(0, 0)).toEqual({ grossProfit: 0, grossMargin: 0 });
  });

  it('suggests stock to reach twice the minimum level', () => {
    expect(suggestedReorderQuantity(3, 10)).toBe(17);
    expect(suggestedReorderQuantity(12, 10)).toBe(0);
  });

  it('suggests at least one unit for an out-of-stock product with no minimum', () => {
    expect(suggestedReorderQuantity(0, 0)).toBe(1);
  });
});
