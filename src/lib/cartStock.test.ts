import { describe, expect, it } from 'vitest';
import { cartStockQuantity } from './cartStock';
import type { CartItem } from '../types';

describe('stock across cart lines', () => {
  const items = [
    { product: { id: 'weight', isWeightBased: true }, quantity: 2, weight: 0.25, cashierId: 'a' },
    { product: { id: 'weight', isWeightBased: true }, quantity: 1, weight: 0.5, cashierId: 'b' },
    { product: { id: 'unit' }, quantity: 3 },
  ] as CartItem[];
  it('sums weight and quantities across separate cashier lines', () => {
    expect(cartStockQuantity(items, 'weight')).toBe(1);
    expect(cartStockQuantity(items, 'unit')).toBe(3);
  });
  it('excludes a replaced line when checking quantity changes', () => {
    expect(cartStockQuantity(items, 'weight', 0)).toBe(0.5);
    expect(cartStockQuantity(items, 'missing')).toBe(0);
  });
});
