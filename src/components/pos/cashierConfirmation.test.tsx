import { isValidElement, useEffect } from 'react';
import type { ComponentProps, ReactElement, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CartItem, Product, User } from '../../types';
import { POSTerminal } from './POSTerminal';
import { CheckoutModal } from './CheckoutModal';
import { ProductGrid } from './ProductGrid';
import { Cart } from './Cart';
import { BillPrint } from './BillPrint';
import { CashierPinModal } from '../auth/CashierPinModal';

const fixture = vi.hoisted(() => ({
  hooks: [] as unknown[], index: 0,
  user: { id: 'signed-in-user' } as { id: string } | null,
  profile: { id: 'signed-in-user', name: 'Signed-in staff', role: 'admin' } as Pick<User, 'id' | 'name' | 'role' | 'phone'> | null,
  cart: [] as CartItem[],
  activeSalesTab: 'sale-tab',
  loading: false,
  dispatch: vi.fn(), confirm: vi.fn(), warning: vi.fn(), updateTab: vi.fn(), getShift: vi.fn(), createSale: vi.fn(),
}));

// Keep hook state between explicit renders to exercise actual event handlers.
// Effects and network boundaries are stubbed; these tests make no live sales.
vi.mock('react', async importOriginal => ({
  ...await importOriginal<typeof import('react')>(),
  useEffect: vi.fn(),
  useCallback: (callback: unknown) => callback,
  useRef: (initial: unknown) => {
    const index = fixture.index++;
    if (!(index in fixture.hooks)) fixture.hooks[index] = { current: initial };
    return fixture.hooks[index];
  },
  useState: (initial: unknown) => {
    const index = fixture.index++;
    if (!(index in fixture.hooks)) fixture.hooks[index] = initial;
    return [fixture.hooks[index], (next: unknown) => {
      fixture.hooks[index] = typeof next === 'function' ? next(fixture.hooks[index]) : next;
    }];
  },
}));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: fixture.user, profile: fixture.profile }) }));
vi.mock('../../context/SupabaseAppContext', () => ({
  useApp: () => ({
    state: {
      cart: fixture.cart, settings: { businessType: 'retail', taxRate: 0, currency: 'KSh', interfaceMode: 'touch' },
      salesTabs: [{ id: fixture.activeSalesTab || 'sale-tab', name: 'Sale 1' }], activeSalesTab: fixture.activeSalesTab, loading: fixture.loading,
      users: [], currentUser: fixture.profile, selectedCustomer: null, products: [], discounts: [],
    }, dispatch: fixture.dispatch,
  }),
  useInvoiceGeneration: () => async () => 'INV-1001', checkDiscountEligibility: vi.fn(),
}));
vi.mock('../../lib/services', () => ({
  cashierShiftsService: { getActive: fixture.getShift }, salesTabsService: { update: fixture.updateTab },
  salesService: { create: fixture.createSale },
  customersService: { getAll: async () => [] }, productsService: { getAll: async () => [] },
}));
vi.mock('../../lib/sweetAlert', () => ({ swalConfig: { confirm: fixture.confirm, warning: fixture.warning, error: vi.fn(), success: vi.fn() } }));
vi.mock('../../lib/paymentSound', () => ({ preparePaymentSound: () => vi.fn() }));
vi.mock('../../lib/supabase', () => ({ supabase: { functions: { invoke: vi.fn() } } }));
vi.mock('./ProductGrid', () => ({ ProductGrid: () => null }));
vi.mock('./Cart', () => ({ Cart: () => null }));
vi.mock('./SalesTabManager', () => ({ SalesTabManager: () => null }));
vi.mock('./BillPrint', () => ({ BillPrint: () => null }));
vi.mock('./ReceiptPrint', () => ({ ReceiptPrint: () => null }));

const product: Product = {
  id: 'lemonade', name: 'Lemonade', sku: 'LM1', price: 50, cost: 20, stock: 50, minStock: 1,
  category: 'Beverages', description: '', taxable: false, active: true, createdAt: new Date(), updatedAt: new Date(),
};

function elements(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<{ children?: ReactNode }>(node)) return [];
  return [node as ReactElement<Record<string, unknown>>, ...elements(node.props.children)];
}
function renderTerminal() { fixture.index = 0; return POSTerminal(); }
function renderCheckout() {
  fixture.index = 0;
  return CheckoutModal({ isOpen: true, onClose: vi.fn(), onComplete: vi.fn() });
}
function terminalPart<T>(tree: ReactNode, type: unknown) {
  const element = elements(tree).find(element => element.type === type);
  expect(element).toBeDefined();
  return element as ReactElement<T>;
}
function text(node: ReactNode): string {
  if (Array.isArray(node)) return node.map(text).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) return text(node.props.children);
  return typeof node === 'string' || typeof node === 'number' ? String(node) : '';
}
function button(tree: ReactNode, label: string) {
  const element = elements(tree).find(element => element.type === 'button' && text(element.props.children as ReactNode) === label);
  expect(element).toBeDefined();
  return element as ReactElement<{ onClick: () => void | Promise<void>; disabled: boolean }>;
}
function hasPin(tree: ReactNode) { return elements(tree).some(element => element.type === CashierPinModal); }

describe('cashier-only automatic confirmations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fixture.hooks = []; fixture.index = 0;
    fixture.user = { id: 'signed-in-user' };
    fixture.profile = { id: 'signed-in-user', name: 'Signed-in staff', role: 'admin' };
    fixture.cart = [{ product, quantity: 1, discount: 0, discountType: 'fixed', subtotal: 50 }];
    fixture.activeSalesTab = 'sale-tab';
    fixture.loading = false;
    fixture.confirm.mockResolvedValue({ isConfirmed: true });
    fixture.getShift.mockResolvedValue({ id: 'staff-shift' });
    fixture.createSale.mockImplementation(async sale => sale);
  });

  it.each(['admin', 'manager'] as const)('lets a signed-in %s add products and print bills directly', role => {
    fixture.profile!.role = role;
    const terminal = renderTerminal();
    terminalPart<ComponentProps<typeof ProductGrid>>(terminal, ProductGrid).props.onAddToCart(product);
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: 'ADD_TO_CART', payload: expect.objectContaining({
      product, cashierId: 'signed-in-user', cashierName: 'Signed-in staff',
    }) });
    terminalPart<ComponentProps<typeof Cart>>(terminal, Cart).props.onPrintBill();
    const updated = renderTerminal();
    expect(hasPin(updated)).toBe(false);
    expect(terminalPart<ComponentProps<typeof BillPrint>>(updated, BillPrint).props.cashierName).toBe('Signed-in staff');
  });

  it('continues to require a cashier PIN before ordering', () => {
    fixture.profile!.role = 'cashier';
    terminalPart<ComponentProps<typeof ProductGrid>>(renderTerminal(), ProductGrid).props.onAddToCart(product);
    expect(fixture.dispatch).not.toHaveBeenCalled();
    const pin = terminalPart<ComponentProps<typeof CashierPinModal>>(renderTerminal(), CashierPinModal);
    expect(pin.props.title).toBe('Confirm cashier before ordering');
    pin.props.onClose();
    expect(hasPin(renderTerminal())).toBe(false);
  });

  it('continues to require a cashier PIN before printing an unconfirmed bill', () => {
    fixture.profile!.role = 'cashier';
    terminalPart<ComponentProps<typeof Cart>>(renderTerminal(), Cart).props.onPrintBill();
    expect(terminalPart<ComponentProps<typeof CashierPinModal>>(renderTerminal(), CashierPinModal).props.title).toBe('Confirm cashier before printing');
  });

  it.each(['admin', 'manager'] as const)('lets a %s save an order without a cashier confirmation', async role => {
    fixture.profile!.role = role;
    await terminalPart<ComponentProps<typeof Cart>>(renderTerminal(), Cart).props.onSaveOrder();
    expect(fixture.confirm).not.toHaveBeenCalled();
    expect(fixture.updateTab).toHaveBeenCalledWith('sale-tab', { cart: fixture.cart, selectedCustomer: null });
  });

  it('preserves the cashier save confirmation and respects cancellation', async () => {
    fixture.profile!.role = 'cashier';
    fixture.confirm.mockResolvedValue({ isConfirmed: false });
    await terminalPart<ComponentProps<typeof Cart>>(renderTerminal(), Cart).props.onSaveOrder();
    expect(fixture.confirm).toHaveBeenCalledOnce();
    expect(fixture.updateTab).not.toHaveBeenCalled();
  });

  it.each(['admin', 'manager', 'cashier'] as const)('uses the %s role when deciding whether payment needs a PIN', async role => {
    fixture.profile!.role = role;
    button(renderCheckout(), 'Confirm order & continue to payment').props.onClick();
    button(renderCheckout(), 'Bank').props.onClick();
    const payment = button(renderCheckout(), role === 'cashier' ? 'Confirm cashier PIN' : 'Complete payment');
    expect(payment.props.disabled).toBe(false);
    await payment.props.onClick();
    expect(hasPin(renderCheckout())).toBe(role === 'cashier');
    if (role === 'cashier') {
      expect(fixture.createSale).not.toHaveBeenCalled();
      expect(fixture.getShift).not.toHaveBeenCalled();
    } else {
      expect(fixture.getShift).toHaveBeenCalledWith('signed-in-user');
      expect(fixture.createSale).toHaveBeenCalledWith(expect.objectContaining({ cashierId: 'signed-in-user', cashier: 'Signed-in staff' }));
    }
  });

  it('does not add products while the signed-in profile is still switching', () => {
    fixture.profile!.id = 'previous-user';
    terminalPart<ComponentProps<typeof ProductGrid>>(renderTerminal(), ProductGrid).props.onAddToCart(product);
    expect(fixture.dispatch).not.toHaveBeenCalled();
    expect(hasPin(renderTerminal())).toBe(false);
  });

  it('keeps the payment and PIN confirmation through a same-cashier profile refresh', async () => {
    const cashier = { id: 'signed-in-user', name: 'Cashier', role: 'cashier' as const, phone: '+254712345678' };
    fixture.profile = cashier;
    renderCheckout();
    vi.mocked(useEffect).mock.calls[0][0]();
    button(renderCheckout(), 'Confirm order & continue to payment').props.onClick();
    button(renderCheckout(), 'Bank').props.onClick();
    await button(renderCheckout(), 'Confirm cashier PIN').props.onClick();
    terminalPart<ComponentProps<typeof CashierPinModal>>(renderCheckout(), CashierPinModal).props.onSuccess(cashier.id);
    for (const profile of [null, cashier]) {
      fixture.profile = profile;
      vi.mocked(useEffect).mockClear();
      renderCheckout();
      vi.mocked(useEffect).mock.calls[0][0]();
    }
    const completed = button(renderCheckout(), 'Complete payment');
    expect(completed.props.disabled).toBe(false);
    await completed.props.onClick();
    expect(fixture.createSale).toHaveBeenCalledWith(expect.objectContaining({
      paymentMethod: 'bank', cashierId: cashier.id, shiftId: 'staff-shift', total: 50,
    }));
  });

  it('serializes rapid payment clicks so only one sale is submitted', async () => {
    let releaseShift!: (value: { id: string }) => void;
    fixture.getShift.mockReturnValue(new Promise(resolve => { releaseShift = resolve; }));
    button(renderCheckout(), 'Confirm order & continue to payment').props.onClick();
    button(renderCheckout(), 'Bank').props.onClick();
    const payment = button(renderCheckout(), 'Complete payment');
    const first = payment.props.onClick();
    const second = payment.props.onClick();
    expect(fixture.getShift).toHaveBeenCalledOnce();
    releaseShift({ id: 'staff-shift' });
    await Promise.all([first, second]);
    expect(fixture.createSale).toHaveBeenCalledOnce();
  });

  it('keeps the same invoice when retrying a failed payment record', async () => {
    fixture.createSale.mockRejectedValueOnce(new Error('Network response lost'));
    button(renderCheckout(), 'Confirm order & continue to payment').props.onClick();
    button(renderCheckout(), 'Bank').props.onClick();
    await button(renderCheckout(), 'Complete payment').props.onClick();
    expect(fixture.dispatch).not.toHaveBeenCalledWith({ type: 'CLEAR_CART' });
    await button(renderCheckout(), 'Complete payment').props.onClick();
    expect(fixture.createSale).toHaveBeenCalledTimes(2);
    expect(fixture.createSale.mock.calls[0][0].invoiceNumber).toBe(fixture.createSale.mock.calls[1][0].invoiceNumber);
  });

  it('checks all weighted cart lines before adding more of the same product', () => {
    const weighed = { ...product, isWeightBased: true, stock: 1, pricePerUnit: 100, trackInventory: true };
    fixture.cart = [{ product: weighed, quantity: 1, weight: 0.75, discount: 0, discountType: 'fixed', subtotal: 75 }];
    terminalPart<ComponentProps<typeof ProductGrid>>(renderTerminal(), ProductGrid).props.onAddToCart(weighed, 0.5);
    expect(fixture.dispatch).not.toHaveBeenCalled();
    expect(fixture.warning).toHaveBeenCalled();
  });

  it('adds a full pack as its single-item quantity and price', () => {
    fixture.cart = [];
    terminalPart<ComponentProps<typeof ProductGrid>>(renderTerminal(), ProductGrid).props.onAddToCart(product, undefined, 12);
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: 'ADD_TO_CART', payload: expect.objectContaining({ quantity: 12, subtotal: 600, product }) });
  });

  it('merges a pack into an existing cart line and checks the whole pack against stock', () => {
    fixture.cart[0].cashierId = 'signed-in-user';
    terminalPart<ComponentProps<typeof ProductGrid>>(renderTerminal(), ProductGrid).props.onAddToCart(product, undefined, 12);
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: 'UPDATE_CART_ITEM', payload: { index: 0, item: expect.objectContaining({ quantity: 13, subtotal: 650 }) } });
    fixture.dispatch.mockClear();
    terminalPart<ComponentProps<typeof ProductGrid>>(renderTerminal(), ProductGrid).props.onAddToCart({ ...product, stock: 10 }, undefined, 12);
    expect(fixture.dispatch).not.toHaveBeenCalled();
    expect(fixture.warning).toHaveBeenCalled();
  });

  it('keeps the cart and never records a sale if the shift is closed at payment', async () => {
    fixture.getShift.mockResolvedValue(null);
    button(renderCheckout(), 'Confirm order & continue to payment').props.onClick();
    button(renderCheckout(), 'Bank').props.onClick();
    await button(renderCheckout(), 'Complete payment').props.onClick();
    expect(fixture.createSale).not.toHaveBeenCalled();
    expect(fixture.dispatch).not.toHaveBeenCalledWith({ type: 'CLEAR_CART' });
    expect(fixture.warning).toHaveBeenCalledWith('This sale cannot be completed without an open cashier shift.');
  });

  it('keeps the payment step and PIN confirmation when another cashier confirms checkout', async () => {
    const firstCashier = { id: 'cashier-1', name: 'Cashier 1', role: 'cashier' as const, phone: '+254712345678' };
    const secondCashier = { id: 'cashier-2', name: 'Cashier 2', role: 'cashier' as const, phone: '+254712345679' };
    fixture.user = { id: firstCashier.id };
    fixture.profile = firstCashier;
    renderCheckout();
    vi.mocked(useEffect).mock.calls[0][0]();
    button(renderCheckout(), 'Confirm order & continue to payment').props.onClick();
    button(renderCheckout(), 'Bank').props.onClick();
    await button(renderCheckout(), 'Confirm cashier PIN').props.onClick();
    terminalPart<ComponentProps<typeof CashierPinModal>>(renderCheckout(), CashierPinModal).props.onSuccess(secondCashier.id);

    fixture.user = { id: secondCashier.id };
    fixture.profile = secondCashier;
    vi.mocked(useEffect).mockClear();
    renderCheckout();
    vi.mocked(useEffect).mock.calls[0][0]();

    const completed = button(renderCheckout(), 'Complete payment');
    expect(completed.props.disabled).toBe(false);
    await completed.props.onClick();
    expect(fixture.createSale).toHaveBeenCalledWith(expect.objectContaining({
      paymentMethod: 'bank', cashierId: secondCashier.id, cashier: secondCashier.name, shiftId: 'staff-shift', total: 50,
    }));
  });

  it('adds a pending product after a cashier PIN switch reloads the active sales tab', () => {
    const firstCashier = { id: 'cashier-1', name: 'Cashier 1', role: 'cashier' as const, phone: '+254712345678' };
    const secondCashier = { id: 'cashier-2', name: 'Cashier 2', role: 'cashier' as const, phone: '+254712345679' };
    fixture.user = { id: firstCashier.id };
    fixture.profile = firstCashier;
    fixture.cart = [];

    terminalPart<ComponentProps<typeof ProductGrid>>(renderTerminal(), ProductGrid).props.onAddToCart(product, undefined, 12);
    terminalPart<ComponentProps<typeof CashierPinModal>>(renderTerminal(), CashierPinModal).props.onSuccess(secondCashier.id);

    // Simulate account reset clearing activeSalesTab while loading the second cashier's data
    fixture.user = { id: secondCashier.id };
    fixture.profile = null;
    fixture.activeSalesTab = '';
    fixture.loading = true;
    vi.mocked(useEffect).mockClear();
    renderTerminal();
    vi.mocked(useEffect).mock.calls.forEach(([effect]) => effect());
    expect(fixture.dispatch).not.toHaveBeenCalled();

    // Once the second cashier's profile and active sales tab finish loading, add the pending product
    fixture.profile = secondCashier;
    fixture.activeSalesTab = 'cashier-2-tab';
    fixture.loading = false;
    vi.mocked(useEffect).mockClear();
    renderTerminal();
    vi.mocked(useEffect).mock.calls.forEach(([effect]) => effect());

    expect(fixture.dispatch).toHaveBeenCalledWith({
      type: 'ADD_TO_CART',
      payload: expect.objectContaining({
        product,
        cashierId: secondCashier.id,
        cashierName: secondCashier.name,
        quantity: 12,
      }),
    });
  });
});
