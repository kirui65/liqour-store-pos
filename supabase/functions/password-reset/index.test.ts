import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';

const accountId = '11111111-1111-4111-8111-111111111111';
const email = 'admin@example.com';
const password = 'A new test password 2027';
const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source.replace(/^import .*$/gm, ''), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
}).outputText;

type Challenge = { id: string; user_id: string; code_hash: string; expires_at: string; attempts: number; consumed: boolean };
type Query = { table: string; operation: string; filters: Record<string, unknown>; value?: Record<string, unknown> };
type Options = {
  role?: 'admin' | 'manager' | 'cashier' | 'platform_owner';
  active?: boolean;
  membershipActive?: boolean;
  missingAccount?: boolean;
  authEmail?: string;
  missingSecret?: string;
  mailFails?: boolean;
  mailThrows?: boolean;
  databaseError?: boolean;
  limitError?: boolean;
  rateLimited?: boolean;
  verifyError?: boolean;
  updateError?: boolean;
};

function setup(options: Options = {}) {
  const challenges = new Map<string, Challenge>();
  const queries: Query[] = [];
  const role = options.role ?? 'admin';
  const from = (table: string) => {
    const operation: Query = { table, operation: 'select', filters: {} };
    const result = () => {
      queries.push({ ...operation, filters: { ...operation.filters } });
      if (options.databaseError) return { data: null, error: { message: 'Unavailable' } };
      if (table === 'users') return {
        data: options.missingAccount ? null : { id: accountId, email, active: options.active ?? true, is_platform_owner: role === 'platform_owner' }, error: null,
      };
      if (table === 'business_memberships') return {
        data: role !== 'cashier' && options.membershipActive !== false ? [{ role }] : [], error: null,
      };
      if (table === 'password_reset_challenges' && operation.operation === 'insert') {
        const value = operation.value as unknown as Challenge;
        challenges.set(value.id, { ...value, attempts: 0, consumed: false });
      }
      if (table === 'password_reset_challenges' && operation.operation === 'delete') {
        for (const [challengeId, challenge] of challenges) {
          if (Object.entries(operation.filters).every(([key, value]) => challenge[key as keyof Challenge] === value)) challenges.delete(challengeId);
        }
      }
      return { data: null, error: null };
    };
    const query = {
      select: vi.fn(() => query),
      eq: vi.fn((key: string, value: unknown) => { operation.filters[key] = value; return query; }),
      ilike: vi.fn((key: string, value: unknown) => { operation.filters[key] = value; return query; }),
      in: vi.fn((key: string, value: unknown) => { operation.filters[key] = value; return query; }),
      limit: vi.fn(() => query),
      insert: vi.fn((value: Record<string, unknown>) => { operation.operation = 'insert'; operation.value = value; return query; }),
      delete: vi.fn(() => { operation.operation = 'delete'; return query; }),
      maybeSingle: vi.fn(async () => result()),
      then: (resolve: (value: ReturnType<typeof result>) => unknown) => Promise.resolve(result()).then(resolve),
    };
    return query;
  };
  const rpc = vi.fn(async (name: string, args: Record<string, string>) => {
    if (name === 'consume_platform_owner_login_otp_limit') {
      return { data: !options.rateLimited, error: options.limitError ? { message: 'Unavailable' } : null };
    }
    if (options.verifyError) return { data: null, error: { message: 'Unavailable' } };
    const challenge = challenges.get(args.p_challenge_id);
    if (!challenge || challenge.user_id !== args.p_user_id || challenge.consumed || Date.parse(challenge.expires_at) <= Date.now() || challenge.attempts >= 5) {
      return { data: false, error: null };
    }
    challenge.attempts += 1;
    challenge.consumed = challenge.code_hash === args.p_code_hash;
    return { data: challenge.consumed, error: null };
  });
  const updateUserById = vi.fn().mockResolvedValue({ error: options.updateError ? { message: 'Rejected' } : null });
  const getUserById = vi.fn().mockResolvedValue({ data: { user: { id: accountId, email: options.authEmail ?? email } }, error: null });
  const fetchEmail = vi.fn(async () => {
    if (options.mailThrows) throw new Error('Network error');
    return new Response('{}', { status: options.mailFails ? 502 : 200 });
  });
  let handler!: (request: Request) => Promise<Response>;
  runInNewContext(compiled, {
    Deno: { serve: (callback: typeof handler) => { handler = callback; }, env: { get: (name: string) => options.missingSecret === name ? undefined : 'test-config' } },
    createClient: () => ({ from, rpc, auth: { admin: { getUserById, updateUserById } } }),
    crypto: webcrypto, TextEncoder, Uint8Array, Uint32Array, Response, fetch: fetchEmail,
  });
  const invoke = (body: unknown = { action: 'send', email }) => handler(new Request('http://localhost/password-reset', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }));
  const send = async () => {
    const response = await invoke();
    const body = await response.json();
    const emailBody = JSON.parse((fetchEmail.mock.calls[0] as unknown as [string, { body: string }])[1].body);
    const code = emailBody.text.match(/code is: (\d{6})/)[1] as string;
    return { response, body, emailBody, code };
  };
  return { handler, invoke, send, queries, challenges, rpc, getUserById, updateUserById, fetchEmail };
}

describe('password reset email codes', () => {
  it.each(['admin', 'manager', 'platform_owner'] as const)('lets an active %s reset with the emailed code without returning a session or link', async role => {
    const { send, invoke, queries, challenges, updateUserById } = setup({ role });
    const { response, body, emailBody, code } = await send();
    expect(response.status).toBe(200);
    expect(body).toEqual({ sent: true, challenge_id: expect.any(String) });
    expect(emailBody.to).toEqual([email]);
    expect(emailBody.html).not.toContain('href=');
    expect(emailBody.text).not.toContain('https://');
    expect(emailBody.text).toContain('10 minutes');
    expect(challenges.get(body.challenge_id)?.code_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(challenges.get(body.challenge_id)?.code_hash).not.toBe(code);
    if (role !== 'platform_owner') expect(queries).toContainEqual(expect.objectContaining({
      table: 'business_memberships', filters: { user_id: accountId, active: true, role: ['admin', 'manager'] },
    }));
    const resetBody = { action: 'reset', email, challenge_id: body.challenge_id, code, password };
    const reset = await invoke(resetBody);
    expect(reset.status).toBe(200);
    expect(await reset.json()).toEqual({ reset: true });
    expect(updateUserById).toHaveBeenCalledExactlyOnceWith(accountId, { password });
    expect((await invoke(resetBody)).status).toBe(400);
    expect(updateUserById).toHaveBeenCalledTimes(1);
  });

  it.each([{ role: 'cashier' as const }, { active: false }, { missingAccount: true }, { membershipActive: false }, { authEmail: 'someone-else@example.com' }])('hides ineligible accounts and never updates their passwords: %j', async options => {
    const { invoke, fetchEmail, updateUserById } = setup(options);
    const response = await invoke();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({ sent: true, challenge_id: expect.any(String) });
    expect(fetchEmail).not.toHaveBeenCalled();
    expect((await invoke({ action: 'reset', email, challenge_id: body.challenge_id, code: '123456', password })).status).toBe(400);
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it('locks out the code after five failed attempts', async () => {
    const { send, invoke, updateUserById } = setup();
    const { body, code } = await send();
    const wrongCode = code === '000000' ? '111111' : '000000';
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await invoke({ action: 'reset', email, challenge_id: body.challenge_id, code: wrongCode, password })).status).toBe(400);
    }
    expect((await invoke({ action: 'reset', email, challenge_id: body.challenge_id, code, password })).status).toBe(400);
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it('rejects expired codes and replaces the previous challenge on resend', async () => {
    const { send, invoke, challenges, updateUserById } = setup();
    const first = await send();
    challenges.get(first.body.challenge_id)!.expires_at = new Date(Date.now() - 1000).toISOString();
    expect((await invoke({ action: 'reset', email, challenge_id: first.body.challenge_id, code: first.code, password })).status).toBe(400);
    const secondResponse = await invoke();
    const second = await secondResponse.json();
    expect(second.challenge_id).not.toBe(first.body.challenge_id);
    expect(challenges.has(first.body.challenge_id)).toBe(false);
    expect(challenges.size).toBe(1);
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it('normalizes email addresses and uses a separate reset delivery limit', async () => {
    const { invoke, queries, rpc } = setup();
    expect((await invoke({ action: 'send', email: ' Admin@Example.COM ' })).status).toBe(200);
    expect(rpc).toHaveBeenCalledWith('consume_platform_owner_login_otp_limit', { p_email: `password-reset:${email}` });
    expect(queries).toContainEqual(expect.objectContaining({ table: 'users', filters: { email } }));
  });

  it('treats underscores and percent signs in email addresses as literal characters', async () => {
    const { invoke, queries } = setup();
    await invoke({ action: 'send', email: 'test_name%tag@example.com' });
    expect(queries).toContainEqual(expect.objectContaining({ table: 'users', filters: { email: 'test\\_name\\%tag@example.com' } }));
  });

  it.each([{ mailFails: true }, { mailThrows: true }])('removes the undelivered code when sending fails: %j', async options => {
    const { invoke, challenges, updateUserById } = setup(options);
    expect((await invoke()).status).toBe(502);
    expect(challenges.size).toBe(0);
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it.each([
    { options: { databaseError: true }, status: 500 },
    { options: { limitError: true }, status: 500 },
    { options: { rateLimited: true }, status: 429 },
    { options: { missingSecret: 'SUPABASE_SERVICE_ROLE_KEY' }, status: 500 },
    { options: { missingSecret: 'RESEND_API_KEY' }, status: 500 },
  ])('stops safely when delivery prerequisites fail: $options', async ({ options, status }) => {
    const { invoke, fetchEmail, updateUserById } = setup(options);
    expect((await invoke()).status).toBe(status);
    expect(fetchEmail).not.toHaveBeenCalled();
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it.each([{ verifyError: true }, { updateError: true }])('does not report a reset when verification or Auth fails: %j', async options => {
    const { send, invoke, updateUserById } = setup(options);
    const { body, code } = await send();
    const response = await invoke({ action: 'reset', email, challenge_id: body.challenge_id, code, password });
    expect(response.status).toBe(options.verifyError ? 500 : 400);
    expect(await response.json()).not.toHaveProperty('reset');
    if (options.verifyError) expect(updateUserById).not.toHaveBeenCalled();
  });

  it('rejects malformed input before sending email or consuming a code', async () => {
    const { handler, invoke, rpc, fetchEmail, updateUserById } = setup();
    expect((await handler(new Request('http://localhost', { method: 'POST', body: '{' }))).status).toBe(400);
    for (const body of [null, [], 'bad', {}, { action: 'other', email }, { action: 'send', email: 'invalid' },
      { action: 'reset', email, challenge_id: accountId, code: '12345', password },
      { action: 'reset', email, challenge_id: 'invalid', code: '123456', password },
      { action: 'reset', email, challenge_id: accountId, code: '123456', password: 'short' }]) {
      expect((await invoke(body)).status).toBe(400);
    }
    expect(rpc).not.toHaveBeenCalled();
    expect(fetchEmail).not.toHaveBeenCalled();
    expect(updateUserById).not.toHaveBeenCalled();
  });

  it('supports preflight and rejects other methods', async () => {
    const { handler, rpc } = setup();
    expect((await handler(new Request('http://localhost', { method: 'OPTIONS' }))).status).toBe(200);
    expect((await handler(new Request('http://localhost', { method: 'GET' }))).status).toBe(405);
    expect(rpc).not.toHaveBeenCalled();
  });
});
