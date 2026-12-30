import { describe, expect, it } from 'vitest';
import { calculateSaleTotals, roundMoney } from './saleTotals';
import type { CartItem } from '../types';

const line = (price: number, taxable: boolean, discount = 0): CartItem => ({
  product: { id: String(price), price, taxable } as CartItem['product'],
  quantity: 1, discount, discountType: 'fixed', subtotal: price - discount,
});

describe('sale totals', () => {
  it('exempts non-taxable items', () => {
    expect(calculateSaleTotals([line(100, false)], 16)).toMatchObject({ taxAmount: 0, total: 100 });
  });
  it('taxes only the taxable share after line and order discounts', () => {
    expect(calculateSaleTotals([line(100, true, 20), line(100, false)], 16, 18))
      .toEqual({ subtotal: 200, manualDiscount: 20, discountAmount: 38, taxAmount: 11.52, total: 173.52 });
  });
  it('keeps ordinary taxable orders unchanged', () => {
    expect(calculateSaleTotals([line(100, true), line(50, true)], 16, 15))
      .toMatchObject({ taxAmount: 21.6, total: 156.6 });
  });
  it('handles zero-value and fully discounted carts without invalid arithmetic', () => {
    expect(calculateSaleTotals([], 16).total).toBe(0);
    expect(calculateSaleTotals([line(100, true, 100)], 16).taxAmount).toBe(0);
  });
  it('rounds fractional weight prices and tax to cents before payment', () => {
    const item = line(0, true);
    Object.assign(item.product, { isWeightBased: true, pricePerUnit: 100.25 });
    item.weight = 0.333;
    expect(calculateSaleTotals([item], 16)).toMatchObject({ subtotal: 33.38, taxAmount: 5.34, total: 38.72 });
    expect(roundMoney(1.005)).toBe(1.01);
  });
});
