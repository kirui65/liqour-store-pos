import { afterEach, describe, expect, it, vi } from 'vitest';
import { appReducer, checkDiscountEligibility, initialState } from './SupabaseAppContext';
import type { CartItem, Discount, User } from '../types';

vi.mock('../lib/supabase', () => ({ supabase: {} }));
const user = { id: 'a', name: 'Cashier', role: 'cashier', businessId: 'business-a' } as User;
const item = { product: { id: 'product', price: 50 }, quantity: 1, discount: 0, subtotal: 50 } as CartItem;

describe('account and cart state', () => {
  it('clears every business field, including settings, when switching accounts', () => {
    const previous = { ...initialState, currentUser: user, products: [item.product], cart: [item],
      salesTabs: [{ id: 'tab', name: 'Sale', cart: [item], selectedCustomer: null, createdAt: new Date() }], activeSalesTab: 'tab',
      settings: { ...initialState.settings, storeName: 'Previous business', taxRate: 16 } };
    expect(appReducer(previous, { type: 'RESET_ACCOUNT', payload: null })).toEqual(initialState);
  });
  it('sets the next verified profile while removing the previous tenant data', () => {
    expect(appReducer({ ...initialState, cart: [item] }, { type: 'RESET_ACCOUNT', payload: user }))
      .toEqual({ ...initialState, currentUser: user });
  });
  it('preserves a pending cart across ordinary auth profile refreshes', () => {
    const state = { ...initialState, cart: [item], currentUser: user };
    const updated = appReducer(state, { type: 'SET_CURRENT_USER', payload: { ...user } });
    expect(updated.cart).toBe(state.cart);
  });
});

describe('discount eligibility', () => {
  const discount = { active: true, validFrom: new Date('2026-01-01'), validTo: new Date('2027-12-31'), conditions: [] } as unknown as Discount;
  afterEach(() => vi.useRealTimers());
  it('enforces the minimum-spend field', () => {
    vi.useFakeTimers().setSystemTime(new Date('2026-12-30T12:00:00Z'));
    expect(checkDiscountEligibility({ ...discount, minAmount: 100 }, [item], null, 'cash', 50)).toBe(false);
    expect(checkDiscountEligibility({ ...discount, minAmount: 100 }, [item], null, 'cash', 100)).toBe(true);
  });
  it('combines quantities across split product lines', () => {
    vi.useFakeTimers().setSystemTime(new Date('2026-12-30T12:00:00Z'));
    const rule = { ...discount, conditions: [{ type: 'specific_products' as const, value: ['product'], minQuantity: 2 }] };
    expect(checkDiscountEligibility(rule, [item, item], null, 'cash', 100)).toBe(true);
    expect(checkDiscountEligibility(rule, [item], null, 'cash', 50)).toBe(false);
  });
  it('uses the Nairobi business day near UTC midnight', () => {
    vi.useFakeTimers().setSystemTime(new Date('2026-12-29T22:00:00Z'));
    expect(checkDiscountEligibility({ ...discount, validDays: [3] }, [item], null, 'cash', 50)).toBe(true);
    expect(checkDiscountEligibility({ ...discount, validDays: [2] }, [item], null, 'cash', 50)).toBe(false);
  });
});
