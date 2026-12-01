import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { CashierPinModal } from './CashierPinModal';
import { LoginPage } from './LoginPage';
import { UserModal } from '../users/UserModal';

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    loading: false,
    signIn: vi.fn(),
    signInWithPin: vi.fn(),
  }),
}));

vi.mock('../../context/SupabaseAppContext', () => ({
  useApp: () => ({ state: { users: [], currentUser: { id: 'admin' } }, dispatch: vi.fn() }),
}));

vi.mock('../../lib/services', () => ({
  usersService: { update: vi.fn(), delete: vi.fn(), create: vi.fn() },
}));

vi.mock('../../lib/supabase', () => ({
  supabase: { functions: { invoke: vi.fn() } },
}));

describe('cashier code UI', () => {
  it('asks for a cashier code and PIN instead of an email in the quick sign-in dialog', () => {
    const markup = renderToStaticMarkup(createElement(CashierPinModal, {
      onClose: vi.fn(),
      onSuccess: vi.fn(),
    }));

    expect(markup).toContain('Cashier phone number');
    expect(markup).toContain('Six-digit PIN');
    expect(markup).toContain('placeholder="e.g. 0712 345 678"');
    expect(markup).not.toContain('Cashier name or code');
    expect(markup).not.toContain('type="email"');
  });

  it('makes phone and PIN the cashier sign-in and removes public sign-up', () => {
    const markup = renderToStaticMarkup(createElement(LoginPage));

    expect(markup).toContain('Phone number');
    expect(markup).toContain('Sign in with PIN');
    expect(markup).toContain('Admin / manager');
    expect(markup).not.toContain('Sign up');
  });

  it('lets the administrator create a cashier with a phone and PIN instead of email and password', () => {
    const markup = renderToStaticMarkup(createElement(UserModal, { isOpen: true, onClose: vi.fn() }));

    expect(markup).toContain('Cashier phone number');
    expect(markup).toContain('Six-digit cashier PIN');
    expect(markup).not.toContain('Email *');
    expect(markup).not.toContain('Account password');
  });
});
