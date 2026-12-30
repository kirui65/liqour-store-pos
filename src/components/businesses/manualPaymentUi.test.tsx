import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ManualPaymentDialog } from './ManualPaymentDialog';

const auth = vi.hoisted(() => ({ isPlatformOwner: true }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ profile: auth }) }));
vi.mock('../../lib/supabase', () => ({ supabase: { functions: { invoke: vi.fn() } } }));

const props = { business: { id: 'business-a', name: 'Business A' }, onboardingPaid: false, onClose: vi.fn(), onRecorded: vi.fn() };

describe('manual payment dialog', () => {
  beforeEach(() => { auth.isPlatformOwner = true; });
  it('offers an owner one action for onboarding and the first month', () => {
    const markup = renderToStaticMarkup(createElement(ManualPaymentDialog, props));
    expect(markup).toContain('Onboarding + first month · KSh 4,200');
    expect(markup).toContain('Cash');
    expect(markup).toContain('Bank transfer / deposit');
    expect(markup).toContain('M-Pesa paid directly');
    expect(markup).toContain('Other payment method');
    expect(markup).toContain('already been received for Business A');
    expect(markup).toContain('disabled=""');
  });
  it('only offers a monthly renewal after onboarding is paid', () => {
    const markup = renderToStaticMarkup(createElement(ManualPaymentDialog, { ...props, onboardingPaid: true }));
    expect(markup).toContain('Monthly subscription · KSh 1,700');
    expect(markup).not.toContain('value="onboarding_and_monthly"');
    expect(markup).not.toContain('value="onboarding"');
  });
  it('hides manual billing from business staff', () => {
    auth.isPlatformOwner = false;
    expect(renderToStaticMarkup(createElement(ManualPaymentDialog, props))).toBe('');
  });
});
