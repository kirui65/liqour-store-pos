import { beforeEach, describe, expect, it, vi } from 'vitest';
import { manageDemoEntity } from './demoManagement';

const database = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('./supabase', () => ({ supabase: database }));

describe('demo management', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    database.rpc.mockResolvedValue({ error: null });
  });

  it.each(['mark_demo', 'mark_live'] as const)('sends %s to the authorized database operation', async action => {
    await manageDemoEntity('business', 'shop-id', action);
    expect(database.rpc).toHaveBeenCalledWith('manage_demo_entity', {
      p_kind: 'business', p_id: 'shop-id', p_action: action,
    });
  });

  it('sends the exact typed confirmation when deleting an account', async () => {
    await manageDemoEntity('account', 'staff-id', 'delete', 'Demo Person');
    expect(database.rpc).toHaveBeenCalledWith('manage_demo_entity', {
      p_kind: 'account', p_id: 'staff-id', p_action: 'delete', p_confirmation: 'Demo Person',
    });
  });

  it('surfaces database safety errors rather than claiming a deletion succeeded', async () => {
    database.rpc.mockResolvedValue({ error: { message: 'Mark this as a demo before deleting it.' } });
    await expect(manageDemoEntity('account', 'staff-id', 'delete', 'Name')).rejects.toThrow('Mark this as a demo');
  });
});
