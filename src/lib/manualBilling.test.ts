import { describe, expect, it } from 'vitest';
import { BILLING_FEES, validateManualPayment } from '../../supabase/functions/_shared/businessBilling';

const valid = { business_id: '11111111-1111-4111-8111-111111111111', request_id: '22222222-2222-4222-8222-222222222222', fee_type: 'onboarding_and_monthly', payment_method: 'cash', payment_reference: '', note: '' };

describe('manual business payment validation', () => {
  it('accepts cash without inventing an M-Pesa receipt', () => {
    expect(validateManualPayment(valid)).toBeNull();
    expect(BILLING_FEES.onboarding_and_monthly).toBe(4200);
  });
  it.each(['bank', 'mpesa', 'other'])('requires a reference for %s', payment_method => {
    expect(validateManualPayment({ ...valid, payment_method })).not.toBeNull();
  });
  it.each(['bank', 'mpesa', 'other'])('accepts a referenced %s payment', payment_method => {
    expect(validateManualPayment({ ...valid, payment_method, payment_reference: 'TXN123456', note: 'Payment received directly' })).toBeNull();
  });
  it.each(['business_id', 'request_id'])('rejects an invalid %s', field => {
    expect(validateManualPayment({ ...valid, [field]: 'invalid' })).not.toBeNull();
  });
  it.each(['__proto__', 'constructor', 'credit', null])('rejects unsupported method %s', payment_method => {
    expect(validateManualPayment({ ...valid, payment_method })).not.toBeNull();
  });
  it('rejects invalid fees, oversized details, and unstructured references', () => {
    expect(validateManualPayment({ ...valid, fee_type: 'waive_all' })).not.toBeNull();
    expect(validateManualPayment({ ...valid, payment_reference: 'x'.repeat(101) })).not.toBeNull();
    expect(validateManualPayment({ ...valid, note: 'x'.repeat(501) })).not.toBeNull();
    expect(validateManualPayment({ ...valid, payment_reference: {} })).not.toBeNull();
    expect(validateManualPayment({ ...valid, payment_method: 'other', payment_reference: '123456' })).not.toBeNull();
  });
});
