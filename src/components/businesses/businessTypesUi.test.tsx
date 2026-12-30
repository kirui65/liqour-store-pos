import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BusinessType } from '../../lib/businessTypes';
import { BUSINESS_PROFILES } from '../../lib/businessTypes';
import { ProductModal } from '../inventory/ProductModal';
import { ProductGrid } from '../pos/ProductGrid';
import { SalesTabManager } from '../pos/SalesTabManager';
import { BusinessOnboardingManager } from './BusinessOnboardingManager';

const app = vi.hoisted(() => ({
  profile: { id: 'manager', name: 'Manager', email: 'manager@example.com', role: 'manager', isPlatformOwner: false },
  state: {
    settings: { businessType: 'retail' as BusinessType, currency: 'KSh', interfaceMode: 'touch' },
    products: [], salesTabs: [], users: [], cart: [],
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
  beforeEach(() => { app.state.settings.businessType = 'retail'; app.profile.role = 'manager'; app.profile.isPlatformOwner = false; });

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
    const tabs = renderToStaticMarkup(createElement(SalesTabManager));
    expect(tabs).toContain(businessType === 'bar' ? 'Open a new table bill' : 'Open a new sale bill');
  });
});
