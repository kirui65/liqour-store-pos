import type { FormEvent } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from '../../types';
import { UserModal } from './UserModal';

const fixture = vi.hoisted(() => ({
  invoke: vi.fn(), dispatch: vi.fn(), error: vi.fn(),
  form: { username: '', name: '', email: '', phone: '', pin: '', password: '', role: 'manager', active: true, avatar: '' },
  users: [] as User[],
}));

// Exercise the real form submit handler and usersService together. Hooks supply
// the loaded edit form without a DOM; the Edge Function is the network boundary.
vi.mock('react', async importOriginal => {
  const react = await importOriginal<typeof import('react')>();
  return {
    ...react,
    useEffect: vi.fn(),
    useState: (initial: unknown) => [typeof initial === 'object' ? fixture.form : initial, vi.fn()],
  };
});
vi.mock('../../context/SupabaseAppContext', () => ({
  useApp: () => ({
    state: { currentUser: { id: 'owner', role: 'platform_owner' }, users: fixture.users },
    dispatch: fixture.dispatch,
  }),
}));
vi.mock('../../lib/supabase', () => ({ supabase: { functions: { invoke: fixture.invoke } } }));
vi.mock('../../lib/sweetAlert', () => ({ swalConfig: { error: fixture.error } }));

const manager: User = {
  id: 'staff', username: 'shop_manager', name: 'Manager', email: 'manager@example.com',
  role: 'manager', active: true, permissions: [], businessId: 'staff-business', businessName: 'Staff Shop',
};

async function submit(user: User) {
  fixture.users = [user];
  const onSaved = vi.fn();
  const onClose = vi.fn();
  const element = UserModal({ isOpen: true, user, callerRole: 'platform_owner', onSaved, onClose });
  const form = element!.props.children.props.children[1];
  expect(form.type).toBe('form');
  await form.props.onSubmit({ preventDefault: vi.fn() } as unknown as FormEvent<HTMLFormElement>);
  return { onSaved, onClose };
}

describe('staff account edits', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fixture.form = {
      username: manager.username, name: 'Updated name', email: manager.email, phone: '',
      pin: '', password: '', role: 'manager', active: true, avatar: '',
    };
    fixture.invoke.mockImplementation(async (_name, { body }) => ({
      data: { user: { id: manager.id, ...body, email: body.email || null, phone: body.phone || null, permissions: [] } },
      error: null,
    }));
  });

  it.each(['manager', 'admin', 'cashier'] as const)('sends the edited %s account’s business even though the owner has no business', async role => {
    const user = { ...manager, role, ...(role === 'cashier' ? { email: '', phone: '+254712345678' } : {}) };
    fixture.form = { ...fixture.form, role, email: user.email, phone: user.phone || '' };
    const { onSaved, onClose } = await submit(user);
    expect(fixture.invoke).toHaveBeenCalledWith('update-user', { body: expect.objectContaining({
      user_id: user.id, business_id: 'staff-business', name: 'Updated name', role,
    }) });
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: 'SET_USERS', payload: [expect.objectContaining({
      id: user.id, name: 'Updated name', businessId: 'staff-business', businessName: 'Staff Shop',
    })] });
    expect(onSaved).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
    expect(fixture.error).not.toHaveBeenCalled();
  });

  it('retains the business when changing role and deactivating an account', async () => {
    fixture.form = { ...fixture.form, role: 'admin', active: false };
    await submit(manager);
    expect(fixture.invoke).toHaveBeenCalledWith('update-user', { body: expect.objectContaining({
      business_id: manager.businessId, role: 'admin', active: false, password: undefined, pin: undefined,
    }) });
  });

  it('preserves a demo label while editing an account', async () => {
    await submit({ ...manager, isDemo: true });
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: 'SET_USERS', payload: [expect.objectContaining({
      id: manager.id, isDemo: true,
    })] });
  });

  it('keeps the form open and reports server errors without updating local staff', async () => {
    const error = Object.assign(new Error('Edge Function error'), {
      context: new Response(JSON.stringify({ error: 'This account does not belong to your business.' })),
    });
    fixture.invoke.mockResolvedValue({ data: null, error });
    const { onSaved, onClose } = await submit(manager);
    expect(fixture.error).toHaveBeenCalledWith('Error updating user: This account does not belong to your business.');
    expect(fixture.dispatch).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
