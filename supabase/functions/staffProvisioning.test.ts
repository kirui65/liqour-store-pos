import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { BUSINESS_PROFILES, CURRENCY, isBusinessType } from './_shared/businessTypes';

const businessId = '11111111-1111-4111-8111-111111111111';
const staffId = '22222222-2222-4222-8222-222222222222';
const ownerId = '33333333-3333-4333-8333-333333333333';
const manager = {
  business_name: 'Test Shop', business_type: 'retail', manager_name: 'Manager',
  name: 'Manager', username: 'shop_manager', email: 'manager@example.com', password: 'test-password',
  business_id: businessId, role: 'manager', active: true,
};

type Query = { table: string; operation: string; filters: Record<string, unknown>; value?: unknown };
function setup(entrypoint: 'create-business' | 'create-user', options: { duplicate?: boolean; lookupError?: boolean; owner?: boolean } = {}) {
  const queries: Query[] = [];
  const createUser = vi.fn().mockResolvedValue({ data: { user: { id: staffId } }, error: null });
  const deleteUser = vi.fn().mockResolvedValue({ error: null });
  const from = (table: string) => {
    const operation: Query = { table, operation: 'select', filters: {} };
    const result = () => {
      queries.push({ ...operation, filters: { ...operation.filters } });
      if (table === 'users' && operation.operation === 'select') {
        if ('username' in operation.filters) return {
          data: options.duplicate ? { id: 'existing-staff' } : null,
          error: options.lookupError ? { message: 'Unavailable' } : null,
        };
        return { data: { active: true, is_platform_owner: options.owner ?? true }, error: null };
      }
      if (table === 'businesses') return { data: { id: businessId, name: 'Test Shop', status: 'active', billing_exempt: true }, error: null };
      if (table === 'business_memberships' && operation.operation === 'select') return { data: null, error: null };
      return { data: { id: staffId, username: manager.username, role: 'manager' }, error: null };
    };
    const query = {
      select: vi.fn(() => query),
      eq: vi.fn((key: string, value: unknown) => { operation.filters[key] = value; return query; }),
      insert: vi.fn((value: unknown) => { operation.operation = 'insert'; operation.value = value; return query; }),
      update: vi.fn((value: unknown) => { operation.operation = 'update'; operation.value = value; return query; }),
      delete: vi.fn(() => { operation.operation = 'delete'; return query; }),
      maybeSingle: vi.fn(async () => result()),
      single: vi.fn(async () => result()),
      then: (resolve: (value: ReturnType<typeof result>) => unknown) => Promise.resolve(result()).then(resolve),
    };
    return query;
  };
  const source = readFileSync(new URL(`./${entrypoint}/index.ts`, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source.replace(/^import .*$/gm, ''), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
  let handler!: (request: Request) => Promise<Response>;
  runInNewContext(compiled, {
    Deno: { serve: (callback: typeof handler) => { handler = callback; }, env: { get: () => 'test-config' } },
    createClient: () => ({
      from, auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { id: ownerId } }, error: null }),
        admin: { createUser, deleteUser },
      },
    }),
    BUSINESS_PROFILES, CURRENCY, isBusinessType, crypto: webcrypto, Response,
  });
  const invoke = (body: Record<string, unknown> = manager) => handler(new Request(`http://localhost/${entrypoint}`, {
    method: 'POST', headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }));
  return { invoke, queries, createUser, deleteUser };
}

describe('staff provisioning username conflicts', () => {
  it.each(['create-business', 'create-user'] as const)('%s explains duplicate usernames before creating any records', async entrypoint => {
    const { invoke, queries, createUser, deleteUser } = setup(entrypoint, { duplicate: true });
    // A new business uses business_name instead of business_id.
    const body = { ...manager } as Record<string, unknown>;
    if (entrypoint === 'create-business') delete body.business_id;
    const response = await invoke(body);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining('username is already in use') });
    expect(queries).toContainEqual(expect.objectContaining({ table: 'users', filters: { username: 'shop_manager' } }));
    expect(queries.every(query => query.operation === 'select')).toBe(true);
    expect(createUser).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it.each(['create-business', 'create-user'] as const)('%s stops safely when username lookup fails', async entrypoint => {
    const { invoke, createUser, queries } = setup(entrypoint, { lookupError: true });
    expect((await invoke()).status).toBe(500);
    expect(createUser).not.toHaveBeenCalled();
    expect(queries.every(query => query.operation === 'select')).toBe(true);
  });

  it.each(['create-business', 'create-user'] as const)('%s still provisions a manager with an unused username', async entrypoint => {
    const { invoke, queries, createUser } = setup(entrypoint);
    const body = { ...manager } as Record<string, unknown>;
    if (entrypoint === 'create-business') delete body.business_id;
    expect((await invoke(body)).status).toBe(201);
    expect(createUser).toHaveBeenCalledWith(expect.objectContaining({ user_metadata: { name: 'Manager', username: 'shop_manager' } }));
    expect(queries).toContainEqual(expect.objectContaining({
      table: 'business_memberships', operation: 'insert',
      value: { business_id: businessId, user_id: staffId, role: 'manager', active: true },
    }));
  });

  it('explains duplicate cashier phone usernames using the normalized phone number', async () => {
    const { invoke, queries, createUser } = setup('create-user', { duplicate: true });
    const response = await invoke({ ...manager, role: 'cashier', phone: '0712 345 678', pin: '194826' });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining('cashier phone number') });
    expect(queries).toContainEqual(expect.objectContaining({ table: 'users', filters: { username: 'cashier_254712345678' } }));
    expect(createUser).not.toHaveBeenCalled();
  });

  it.each(['create-business', 'create-user'] as const)('%s checks authorization before revealing username conflicts', async entrypoint => {
    const { invoke, queries } = setup(entrypoint, { duplicate: true, owner: false });
    expect((await invoke()).status).toBe(403);
    expect(queries.some(query => 'username' in query.filters)).toBe(false);
  });
});
