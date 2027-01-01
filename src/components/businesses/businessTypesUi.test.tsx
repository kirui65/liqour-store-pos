import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BusinessType } from '../../lib/businessTypes';
import { BUSINESS_PROFILES } from '../../lib/businessTypes';
import { ProductModal } from '../inventory/ProductModal';
import { ProductGrid } from '../pos/ProductGrid';
import { SalesTabManager } from '../pos/SalesTabManager';
import { BusinessOnboardingManager } from './BusinessOnboardingManager';
import { ProductQuantityDialog } from '../pos/ProductQuantityDialog';
import type { CartItem, Product, SalesTab } from '../../types';

const app = vi.hoisted(() => ({
  profile: { id: 'manager', name: 'Manager', email: 'manager@example.com', role: 'manager', isPlatformOwner: false },
  state: {
    settings: { businessType: 'retail' as BusinessType, currency: 'KSh', interfaceMode: 'touch' },
    products: [] as Product[], salesTabs: [] as SalesTab[], users: [], cart: [] as CartItem[], activeSalesTab: '',
  },
}));

vi.mock('../../context/SupabaseAppContext', () => ({
  useApp: () => ({ state: app.state, dispatch: vi.fn() }),
}));
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    profile: app.profile,
    user: { id: 'owner' }, signOut: vi.fn(), updateProfile: vi.fn(),
  }),
}));
vi.mock('../../lib/supabase', () => ({ supabase: { functions: { invoke: vi.fn() } } }));
vi.mock('../../lib/services', () => ({ usersService: {}, salesTabsService: {} }));

function renderProductForm() {
  return renderToStaticMarkup(createElement(ProductModal, { isOpen: true, onClose: vi.fn(), product: null }));
}

describe('business-specific screens', () => {
  beforeEach(() => { app.state.settings.businessType = 'retail'; app.profile.role = 'manager'; app.profile.isPlatformOwner = false; app.state.products = []; app.state.salesTabs = []; app.state.cart = []; app.state.activeSalesTab = ''; });

  it('offers all six business types during owner onboarding', () => {
    app.profile.isPlatformOwner = true;
    const markup = renderToStaticMarkup(createElement(BusinessOnboardingManager));
    expect(markup).toContain('Business type');
    for (const businessType of Object.keys(BUSINESS_PROFILES)) {
      expect(markup).toContain('<option value="' + businessType + '"');
    }
  });

  it.each(['admin', 'manager'])('allows a business %s to enter buying and selling prices', role => {
    app.profile.role = role;
    const markup = renderProductForm();
    expect(markup).toContain('Buying / cost price (KSh)');
    expect(markup).toContain('Selling price (KSh)');
  });

  it('hides product entry from cashiers and platform owners', () => {
    app.profile.role = 'cashier';
    expect(renderProductForm()).toBe('');
    app.profile.role = 'manager';
    app.profile.isPlatformOwner = true;
    expect(renderProductForm()).toBe('');
  });

  it.each(['retail', 'butchery', 'cosmetics', 'veterinary'] as const)('does not default %s products to alcohol restrictions', businessType => {
    app.state.settings.businessType = businessType;
    const markup = renderProductForm();
    expect(markup).not.toContain('Alcohol by volume');
    expect(markup).not.toMatch(/name="ageRestricted"[^>]*checked/);
    expect(markup).toContain('Require age verification');
  });

  it.each(['liquor_store', 'bar'] as const)('retains bottle fields and age restrictions for %s', businessType => {
    app.state.settings.businessType = businessType;
    const markup = renderProductForm();
    expect(markup).toContain('Alcohol by volume');
    expect(markup).toMatch(/name="ageRestricted"[^>]*checked/);
  });

  it('defaults butchery products to weight pricing and accepts fractional stock', () => {
    app.state.settings.businessType = 'butchery';
    const markup = renderProductForm();
    expect(markup).toMatch(/name="isWeightBased"[^>]*checked/);
    expect(markup).toContain('Current Stock (kg)');
    expect(markup).toContain('step="0.001"');
  });

  it.each(['cosmetics', 'veterinary'] as const)('shows relevant batch management for %s', businessType => {
    app.state.settings.businessType = businessType;
    expect(renderProductForm()).toContain(businessType === 'cosmetics' ? 'Beauty Product Batches' : 'Medicine &amp; Feed Batches');
  });

  it.each(Object.keys(BUSINESS_PROFILES) as BusinessType[])('shows the %s profile in the terminal', businessType => {
    app.state.settings.businessType = businessType;
    const markup = renderToStaticMarkup(createElement(ProductGrid, { onAddToCart: vi.fn() }));
    expect(markup).toContain(BUSINESS_PROFILES[businessType].label);
    expect(markup).toContain(BUSINESS_PROFILES[businessType].workspaceTitle.replace(/&/g, '&amp;'));
    const tabs = renderToStaticMarkup(createElement(SalesTabManager));
    expect(tabs).toContain(businessType === 'bar' ? 'Open a new table bill' : 'Open a new sale bill');
  });

  it.each(Object.keys(BUSINESS_PROFILES) as BusinessType[])('shows the configured %s catalog fields', businessType => {
    app.state.settings.businessType = businessType;
    const markup = renderProductForm();
    for (const field of BUSINESS_PROFILES[businessType].productFields) expect(markup).toContain(`id="business-detail-${field.key}"`);
    if (businessType !== 'cosmetics') expect(markup).not.toContain('id="business-detail-shade"');
    if (businessType !== 'veterinary') expect(markup).not.toContain('id="business-detail-animalSpecies"');
  });

  it('shows animal-species filtering for veterinary and brand filtering for cosmetics', () => {
    app.state.settings.businessType = 'veterinary';
    expect(renderToStaticMarkup(createElement(ProductGrid, { onAddToCart: vi.fn() }))).toContain('All animal species');
    app.state.settings.businessType = 'cosmetics';
    expect(renderToStaticMarkup(createElement(ProductGrid, { onAddToCart: vi.fn() }))).toContain('All brands');
  });

  it('renders a table board with unpaid amounts only for bars', () => {
    app.state.settings.businessType = 'bar';
    app.state.salesTabs = [{ id: 'table-1', name: 'Garden 1', cart: [], selectedCustomer: null, createdAt: new Date() }];
    const markup = renderToStaticMarkup(createElement(SalesTabManager));
    expect(markup).toContain('Table board');
    expect(markup).toContain('Empty table');
    expect(markup).toContain('open bills');
    app.state.settings.businessType = 'retail';
    expect(renderToStaticMarkup(createElement(SalesTabManager))).not.toContain('Table board');
  });

  it('offers tare and customer-budget tools for butchery products', () => {
    const product = { id: 'beef', name: 'Beef', isWeightBased: true, pricePerUnit: 800, unit: 'kg' } as Product;
    const markup = renderToStaticMarkup(createElement(ProductQuantityDialog, { product, businessType: 'butchery', currency: 'KSh', availableStock: 10, onClose: vi.fn(), onConfirm: vi.fn() }));
    expect(markup).toContain('Tare / packaging');
    expect(markup).toContain('By amount (KSh)');
  });

  it('offers full case quantities for configured liquor products', () => {
    const product = { id: 'beer', name: 'Beer', price: 250, businessDetails: { packSize: '12' } } as Product;
    const markup = renderToStaticMarkup(createElement(ProductQuantityDialog, { product, businessType: 'liquor_store', currency: 'KSh', availableStock: 24, onClose: vi.fn(), onConfirm: vi.fn() }));
    expect(markup).toContain('Case of 12');
    expect(markup).toContain('Single item');
  });
});
