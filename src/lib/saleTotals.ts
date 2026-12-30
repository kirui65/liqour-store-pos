import type { CartItem } from '../types';

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON * Math.max(1, Math.abs(value))) * 100) / 100;
}

export function calculateSaleTotals(items: CartItem[], taxRate: number, automaticDiscount = 0) {
  let gross = 0;
  let manualDiscount = 0;
  let taxableAfterManual = 0;
  for (const item of items) {
    const unitPrice = item.product.isWeightBased
      ? (item.product.pricePerUnit ?? 0) * (item.weight ?? 1)
      : item.product.price;
    const lineTotal = unitPrice * item.quantity;
    gross += lineTotal;
    manualDiscount += item.discount || 0;
    if (item.product.taxable !== false) taxableAfterManual += lineTotal - (item.discount || 0);
  }
  const subtotal = roundMoney(gross);
  const discountAmount = roundMoney(manualDiscount + automaticDiscount);
  const net = subtotal - discountAmount;
  const afterManual = gross - manualDiscount;
  // Allocate order discounts across taxable and exempt lines after line discounts.
  const taxableBase = afterManual > 0 ? taxableAfterManual * net / afterManual : 0;
  const taxAmount = roundMoney(taxableBase * taxRate / 100);
  return { subtotal, manualDiscount, discountAmount, taxAmount, total: roundMoney(net + taxAmount) };
}
