import { beforeEach, describe, expect, it, vi } from 'vitest';
import { requestPasswordReset, resetPassword } from './passwordReset';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('./supabase', () => ({ supabase: { functions: { invoke } } }));

describe('password reset requests', () => {
  beforeEach(() => invoke.mockReset());

  it('requests a code for the normalized email', async () => {
    invoke.mockResolvedValue({ data: { sent: true, challenge_id: 'challenge-id' }, error: null });
    expect(await requestPasswordReset(' Manager@Example.COM ')).toBe('challenge-id');
    expect(invoke).toHaveBeenCalledWith('password-reset', { body: { action: 'send', email: 'manager@example.com' } });
  });

  it('submits the code and new password without trimming the password', async () => {
    invoke.mockResolvedValue({ data: { reset: true }, error: null });
    await resetPassword(' Admin@Example.COM ', 'challenge-id', ' 123456 ', ' keep my spaces ');
    expect(invoke).toHaveBeenCalledWith('password-reset', { body: { action: 'reset', email: 'admin@example.com', challenge_id: 'challenge-id', code: '123456', password: ' keep my spaces ' } });
  });

  it('shows the server error for invalid codes and throttled resends', async () => {
    invoke.mockResolvedValue({ data: null, error: { context: new Response(JSON.stringify({ error: 'Wait before requesting another code.' }), { status: 429 }) } });
    await expect(requestPasswordReset('admin@example.com')).rejects.toThrow('Wait before requesting another code.');
  });

  it('rejects incomplete responses and network failures', async () => {
    invoke.mockResolvedValue({ data: {}, error: null });
    await expect(requestPasswordReset('admin@example.com')).rejects.toThrow('Could not request');
    await expect(resetPassword('admin@example.com', 'challenge-id', '123456', 'new password')).rejects.toThrow('Could not reset');
    invoke.mockResolvedValue({ data: null, error: new Error('Network failed') });
    await expect(requestPasswordReset('admin@example.com')).rejects.toThrow('Could not complete');
  });
});
