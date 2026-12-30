import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BILLING_FEES, validateManualPayment } from '../_shared/businessBilling';

// Execute the real Deno entrypoint with network boundaries stubbed. No payment
// provider, Auth user, or live database is contacted by these tests.
const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source.replace(/^import .*$/gm, ''), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
}).outputText;
const valid = {
  business_id: '11111111-1111-4111-8111-111111111111',
  request_id: '22222222-2222-4222-8222-222222222222',
  fee_type: 'onboarding_and_monthly',
  payment_method: 'cash',
  payment_reference: '',
  note: '',
};
const ownerId = '33333333-3333-4333-8333-333333333333';

function setup(options: { active?: boolean; owner?: boolean; authError?: boolean; profileError?: boolean; missingConfig?: boolean } = {}) {
  const rpc = vi.fn().mockResolvedValue({ data: { id: valid.business_id }, error: null });
  const getUser = vi.fn().mockResolvedValue({
    data: { user: options.authError ? null : { id: ownerId } }, error: options.authError ? { message: 'Expired' } : null,
  });
  const maybeSingle = vi.fn().mockResolvedValue({
    data: { active: options.active ?? true, is_platform_owner: options.owner ?? true },
    error: options.profileError ? { message: 'Unavailable' } : null,
  });
  const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle };
  let handler!: (request: Request) => Promise<Response>;
  runInNewContext(compiled, {
    Deno: { serve: (callback: typeof handler) => { handler = callback; }, env: { get: () => options.missingConfig ? undefined : 'test-config' } },
    createClient: () => ({ auth: { getUser }, from: vi.fn().mockReturnValue(query), rpc }),
    BILLING_FEES, validateManualPayment, Response,
  });
  const invoke = (body: unknown = valid, authorization: string | null = 'Bearer test-token', method = 'POST') => handler(new Request('http://localhost/record-business-payment', {
    method,
    headers: { ...(authorization ? { Authorization: authorization } : {}), 'Content-Type': 'application/json' },
    ...(method === 'POST' ? { body: JSON.stringify(body) } : {}),
  }));
  return { rpc, getUser, handler, invoke };
}

describe('record-business-payment Edge handler', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('handles CORS and rejects unsupported methods without recording a payment', async () => {
    const { invoke, rpc } = setup();
    const preflight = await invoke(null, null, 'OPTIONS');
    expect(preflight.status).toBe(200);
    expect(preflight.headers.get('Access-Control-Allow-Methods')).toBe('POST, OPTIONS');
    expect((await invoke(null, null, 'GET')).status).toBe(405);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('requires a valid signed-in owner before calling the service RPC', async () => {
    for (const options of [{ active: false }, { owner: false }]) {
      const { invoke, rpc } = setup(options);
      expect((await invoke()).status).toBe(403);
      expect(rpc).not.toHaveBeenCalled();
    }
    const missing = setup();
    expect((await missing.invoke(valid, null)).status).toBe(401);
    expect(missing.getUser).not.toHaveBeenCalled();
    const expired = setup({ authError: true });
    expect((await expired.invoke()).status).toBe(401);
    expect(expired.rpc).not.toHaveBeenCalled();
  });

  it('fails closed when configuration or owner lookup is unavailable', async () => {
    for (const options of [{ missingConfig: true }, { profileError: true }]) {
      const { invoke, rpc } = setup(options);
      expect((await invoke()).status).toBe(500);
      expect(rpc).not.toHaveBeenCalled();
    }
  });

  it('rejects malformed JSON and invalid payment details', async () => {
    const { handler, invoke, rpc } = setup();
    expect((await handler(new Request('http://localhost', { method: 'POST', headers: { Authorization: 'Bearer test-token' }, body: '{' }))).status).toBe(400);
    for (const body of [null, [], 'invalid', { ...valid, payment_method: 'bank' }, { ...valid, request_id: 'invalid' }]) {
      expect((await invoke(body)).status).toBe(400);
    }
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each(['cash', 'bank', 'mpesa', 'other'])('records %s using the authenticated owner identity', async payment_method => {
    const { invoke, rpc } = setup();
    const response = await invoke({ ...valid, payment_method, payment_reference: ' TXN123456 ', note: ' Received directly ', recorded_by: 'forged-owner', amount_kes: 1 });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ recorded: true, amount_kes: 4200 });
    expect(rpc).toHaveBeenCalledWith('record_manual_business_payment', {
      p_business_id: valid.business_id, p_fee_type: valid.fee_type, p_payment_method: payment_method,
      p_payment_reference: 'TXN123456', p_note: 'Received directly', p_request_id: valid.request_id, p_recorded_by: ownerId,
    });
  });

  it.each([['23505', 409], ['42501', 403], ['P0001', 409], ['XX000', 500]])('maps database rejection %s to HTTP %s', async (code, status) => {
    const { invoke, rpc } = setup();
    rpc.mockResolvedValue({ data: null, error: { code, message: 'Payment rejected' } });
    const response = await invoke();
    expect(response.status).toBe(status);
    expect(await response.json()).not.toHaveProperty('recorded');
  });

  it('preserves legacy M-Pesa recording and normalizes the receipt', async () => {
    const { invoke, rpc } = setup();
    const response = await invoke({ business_id: valid.business_id, fee_type: 'monthly', mpesa_receipt: ' legacy123 ' });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ recorded: true, amount_kes: 1700 });
    expect(rpc).toHaveBeenCalledWith('record_business_payment', expect.objectContaining({ p_mpesa_receipt: 'LEGACY123', p_recorded_by: ownerId }));
  });
});
