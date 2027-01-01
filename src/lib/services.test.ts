import { beforeEach, describe, expect, it, vi } from 'vitest';
import { productsService, salesService } from './services';
import type { Product, Sale } from '../types';

const db = vi.hoisted(() => ({
  rpc: vi.fn(), from: vi.fn(), insert: vi.fn(), lookup: vi.fn(), single: vi.fn(),
  product: { id: 'product-id', name: 'Service', sku: 'S1', category: 'General', price: 100, track_inventory: false, age_restricted: false, product_batches: [] },
}));
vi.mock('./supabase', () => ({ supabase: { from: db.from, rpc: db.rpc } }));

beforeEach(() => {
  vi.clearAllMocks();
  db.rpc.mockResolvedValue({ data: 'product-id', error: null });
  db.lookup.mockResolvedValue({ data: null, error: null });
  db.single.mockResolvedValue({ data: db.product, error: null });
  db.from.mockImplementation(() => {
    const query = {
      select: vi.fn(() => query), eq: vi.fn(() => query),
      insert: db.insert.mockImplementation(() => query),
      single: db.single, maybeSingle: db.lookup,
    };
    return query;
  });
});

describe('product persistence', () => {
  it('preserves non-stock and unrestricted settings when reloading an edited product', async () => {
    expect(await productsService.getById('product-id')).toMatchObject({ trackInventory: false, ageRestricted: false });
  });
  it('does not add an age restriction or clear batches during a partial update', async () => {
    await productsService.update('product-id', { price: 120 });
    expect(db.rpc).toHaveBeenCalledWith('save_product', { p_product: { price: 120 }, p_product_id: 'product-id', p_batches: undefined });
  });
  it('saves business-specific details through the atomic product RPC', async () => {
    await productsService.update('product-id', { businessDetails: { shade: ' Ruby Red ', skinType: 'Dry' } });
    expect(db.rpc).toHaveBeenCalledWith('save_product', expect.objectContaining({ p_product: { business_details: { shade: 'Ruby Red', skinType: 'Dry' } } }));
  });
  it('loads the saved business-specific product details', async () => {
    db.single.mockResolvedValue({ data: { ...db.product, business_details: { animalSpecies: 'Cattle', registrationNumber: 'REG-1' } }, error: null });
    expect(await productsService.getById('product-id')).toMatchObject({ businessDetails: { animalSpecies: 'Cattle', registrationNumber: 'REG-1' } });
  });
  it('saves products and batches together and retains existing batch IDs', async () => {
    const id = '00000000-0000-4000-8000-000000000001';
    await productsService.update('product-id', { barcode: undefined, brand: undefined, batches: [
      { id, batchNumber: 'LOT', quantity: 3, costPrice: 10, supplierInfo: '' },
      { id: 'new-123', batchNumber: 'NEW', quantity: 2, costPrice: 11, supplierInfo: '' },
    ] });
    expect(db.rpc).toHaveBeenCalledWith('save_product', expect.objectContaining({
      p_product: { barcode: null, brand: null },
      p_batches: [expect.objectContaining({ id, batch_number: 'LOT' }), expect.objectContaining({ id: null, batch_number: 'NEW' })],
    }));
  });
  it('propagates a batch save error without reporting success', async () => {
    const error = new Error('Invalid batch quantity');
    db.rpc.mockResolvedValue({ data: null, error });
    await expect(productsService.create({ name: 'Product' } as Product)).rejects.toBe(error);
    expect(db.from).not.toHaveBeenCalled();
  });
});

describe('checkout retry recovery', () => {
  const sale = { invoiceNumber: 'INV-1', cashierId: 'cashier', paymentMethod: 'cash', status: 'completed',
    items: [{ product: { id: 'product-id', cost: 10 }, quantity: 1, discount: 0 }],
    subtotal: 100, total: 100, taxAmount: 0, discountAmount: 0,
  } as Omit<Sale, 'id'>;
  const row = { id: 'sale-id', invoice_number: 'INV-1', cashier_id: 'cashier', payment_method: 'cash', status: 'completed',
    items: sale.items, total: 100, subtotal: 100, tax_amount: 0, discount_amount: 0, created_at: '2026-12-30T12:00:00Z' };

  it('returns an already committed sale without inserting or deducting stock again', async () => {
    db.lookup.mockResolvedValue({ data: row, error: null });
    expect((await salesService.create(sale)).id).toBe('sale-id');
    expect(db.insert).not.toHaveBeenCalled();
  });
  it('recovers when a sale committed but the insert response was lost', async () => {
    db.lookup.mockResolvedValueOnce({ data: null, error: null }).mockResolvedValueOnce({ data: row, error: null });
    db.single.mockResolvedValue({ data: null, error: new Error('Network response lost') });
    expect((await salesService.create(sale)).id).toBe('sale-id');
    expect(db.insert).toHaveBeenCalledOnce();
  });
  it('reports a rejected sale if no committed invoice exists', async () => {
    const error = new Error('Insufficient stock');
    db.single.mockResolvedValue({ data: null, error });
    await expect(salesService.create(sale)).rejects.toBe(error);
  });
  it('refuses to reuse a saved invoice after the order details changed', async () => {
    db.lookup.mockResolvedValue({ data: row, error: null });
    await expect(salesService.create({ ...sale, total: 120 })).rejects.toThrow('already saved with different details');
    expect(db.insert).not.toHaveBeenCalled();
  });
  it('does not insert if the existing-invoice lookup fails', async () => {
    const error = new Error('Offline');
    db.lookup.mockResolvedValue({ data: null, error });
    await expect(salesService.create(sale)).rejects.toBe(error);
    expect(db.insert).not.toHaveBeenCalled();
  });
});
