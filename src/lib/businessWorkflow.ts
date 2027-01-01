import { getBusinessProfile } from './businessTypes';
import type { BusinessType, ProductBusinessDetails } from './businessTypes';
import type { Product } from '../types';

const detailKeys: (keyof ProductBusinessDetails)[] = ['packSize', 'cut', 'storage', 'servingSize', 'shade', 'skinType', 'animalSpecies', 'registrationNumber'];

export function normalizeBusinessDetails(value: unknown): ProductBusinessDetails {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const details = value as Record<string, unknown>;
  return Object.fromEntries(detailKeys.flatMap(key => {
    const entry = details[key];
    return typeof entry === 'string' && entry.trim() ? [[key, entry.trim().slice(0, 160)]] : [];
  }));
}

export function getPackSize(product: Product): number {
  const size = Number(product.businessDetails?.packSize);
  return !product.isWeightBased && Number.isInteger(size) && size >= 2 && size <= 1000 ? size : 1;
}

export function matchesProductSearch(product: Product, search: string): boolean {
  const query = search.trim().toLocaleLowerCase();
  return [product.name, product.sku, product.barcode, product.brand, ...Object.values(normalizeBusinessDetails(product.businessDetails))]
    .some(value => value?.toLocaleLowerCase().includes(query));
}

export function getProductDetailLabels(product: Product, businessType: BusinessType): string[] {
  return getBusinessProfile(businessType).productFields.flatMap(field => {
    const value = normalizeBusinessDetails(product.businessDetails)[field.key];
    if (!value) return [];
    return [field.key === 'packSize' ? `${getPackSize(product)} per pack` : `${field.label}: ${value}`];
  });
}

export function getCatalogFilterValues(product: Product, businessType: BusinessType): string[] {
  const filter = getBusinessProfile(businessType).catalogFilter;
  const value = filter === 'brand' ? product.brand : filter === 'animalSpecies' ? product.businessDetails?.animalSpecies : '';
  return [...new Set((value || '').split(',').map(entry => entry.trim()).filter(Boolean))];
}

export function getExpiryStatus(product: Product, warningDays: number, now = new Date()): 'expired' | 'expiring' | null {
  if (product.trackInventory === false || product.stock <= 0) return null;
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const dates = (product.batches || []).filter(batch => batch.quantity > 0 && batch.expiryDate)
    .map(batch => batch.expiryDate!.getTime()).filter(Number.isFinite);
  if (dates.some(date => date < today)) return 'expired';
  if (dates.some(date => date < today + (warningDays + 1) * 86400000)) return 'expiring';
  return null;
}

export function calculateWeighedSale(pricePerUnit: number, gross: string, tare: string, amount: string, mode: 'weight' | 'amount') {
  const grossWeight = Number(gross);
  const tareWeight = Number(tare);
  const budget = Number(amount);
  if (!Number.isFinite(pricePerUnit) || pricePerUnit <= 0) return { weight: 0, total: 0 };
  if (mode === 'weight' && (!gross.trim() || !Number.isFinite(grossWeight) || !Number.isFinite(tareWeight) || tareWeight < 0 || grossWeight <= tareWeight)) return { weight: 0, total: 0 };
  if (mode === 'amount' && (!amount.trim() || !Number.isFinite(budget) || budget <= 0)) return { weight: 0, total: 0 };
  const rawWeight = mode === 'amount' ? budget / pricePerUnit : grossWeight - tareWeight;
  const weight = Math.floor((rawWeight + 1e-10) * 1000) / 1000;
  return { weight, total: Math.round(weight * pricePerUnit * 100) / 100 };
}
