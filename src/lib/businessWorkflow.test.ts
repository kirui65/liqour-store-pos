import { describe, expect, it } from 'vitest';
import { calculateWeighedSale, getCatalogFilterValues, getExpiryStatus, getPackSize, getProductDetailLabels, matchesProductSearch, normalizeBusinessDetails } from './businessWorkflow';
import type { Product } from '../types';

const product = { id: 'product', name: 'Product', sku: 'P1', price: 200, stock: 20, active: true } as Product;

describe('business workflow calculations', () => {
  it('subtracts packaging and preserves three decimal places', () => {
    expect(calculateWeighedSale(800, '1.255', '0.125', '', 'weight')).toEqual({ weight: 1.13, total: 904 });
    expect(calculateWeighedSale(800, '0.333', '', '', 'weight')).toEqual({ weight: 0.333, total: 266.4 });
  });

  it('converts a budget to sellable weight without exceeding the budget', () => {
    expect(calculateWeighedSale(800, '', '', '200', 'amount')).toEqual({ weight: 0.25, total: 200 });
    expect(calculateWeighedSale(700, '', '', '100', 'amount')).toEqual({ weight: 0.142, total: 99.4 });
  });

  it.each([['0', '0'], ['0.1', '0.2'], ['1', '-1'], ['Infinity', '0'], ['bad', '0']])('rejects invalid gross/tare weights %s/%s', (gross, tare) => {
    expect(calculateWeighedSale(800, gross, tare, '', 'weight').weight).toBe(0);
  });

  it('rejects missing prices, invalid budgets, and sub-gram quantities', () => {
    expect(calculateWeighedSale(0, '1', '', '', 'weight').weight).toBe(0);
    expect(calculateWeighedSale(800, '', '', 'bad', 'amount').weight).toBe(0);
    expect(calculateWeighedSale(800, '', '', '0.01', 'amount').weight).toBe(0);
  });

  it('supports full cases only for a valid single-item pack size', () => {
    expect(getPackSize({ ...product, businessDetails: { packSize: '12' } })).toBe(12);
    for (const packSize of ['1', '0', '-12', '1.5', '1001', 'bad']) expect(getPackSize({ ...product, businessDetails: { packSize } })).toBe(1);
    expect(getPackSize({ ...product, isWeightBased: true, businessDetails: { packSize: '12' } })).toBe(1);
  });

  it('searches persisted shade, skin type, animal species, registration, and bar portion details', () => {
    for (const businessDetails of [{ shade: 'Ruby Red' }, { skinType: 'Oily' }, { animalSpecies: 'Cattle' }, { registrationNumber: 'REG-123' }, { servingSize: 'Small plate' }]) {
      const value = Object.values(businessDetails)[0]!;
      expect(matchesProductSearch({ ...product, businessDetails }, value.toUpperCase())).toBe(true);
    }
    expect(matchesProductSearch(product, 'not present')).toBe(false);
  });

  it('offers species separately and keeps veterinary-only attributes off retail sales cards', () => {
    const veterinaryProduct = { ...product, businessDetails: { animalSpecies: 'Cattle, Poultry, Cattle', registrationNumber: 'REG-123' } };
    expect(getCatalogFilterValues(veterinaryProduct, 'veterinary')).toEqual(['Cattle', 'Poultry']);
    expect(getProductDetailLabels(veterinaryProduct, 'veterinary')).toContain('Product registration number: REG-123');
    expect(getProductDetailLabels(veterinaryProduct, 'retail')).toEqual([]);
  });

  it('normalizes known attributes and ignores invalid or excessive data', () => {
    expect(normalizeBusinessDetails({ shade: ' Red ', storage: 123, unsupported: 'value', skinType: '' })).toEqual({ shade: 'Red' });
    expect(normalizeBusinessDetails(['not', 'details'])).toEqual({});
    expect(normalizeBusinessDetails({ shade: 'a'.repeat(200) }).shade).toHaveLength(160);
  });
});

describe('batch expiry watch', () => {
  const now = new Date(2027, 0, 1, 15, 0);
  const stocked = (expiry: string, quantity = 5) => ({ ...product, batches: [{ id: 'batch', batchNumber: 'B1', costPrice: 10, quantity, expiryDate: new Date(expiry) }] });

  it('includes the entire warning date and treats today as due rather than expired', () => {
    expect(getExpiryStatus(stocked('2027-01-01'), 3, now)).toBe('expiring');
    expect(getExpiryStatus(stocked('2027-01-04'), 3, now)).toBe('expiring');
    expect(getExpiryStatus(stocked('2027-01-05'), 3, now)).toBeNull();
    expect(getExpiryStatus(stocked('2026-12-31'), 3, now)).toBe('expired');
  });

  it('ignores depleted batches, non-stock products, and invalid dates', () => {
    expect(getExpiryStatus(stocked('2026-12-31', 0), 30, now)).toBeNull();
    expect(getExpiryStatus({ ...stocked('2026-12-31'), stock: 0 }, 30, now)).toBeNull();
    expect(getExpiryStatus({ ...stocked('2026-12-31'), trackInventory: false }, 30, now)).toBeNull();
    expect(getExpiryStatus(stocked('invalid'), 30, now)).toBeNull();
  });
});
