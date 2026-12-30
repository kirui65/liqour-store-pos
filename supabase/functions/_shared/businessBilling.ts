export const BILLING_FEES = { onboarding: 2500, monthly: 1700, onboarding_and_monthly: 4200 };
export const MANUAL_PAYMENT_METHODS = { cash: 'Cash', bank: 'Bank transfer / deposit', mpesa: 'M-Pesa paid directly', other: 'Other payment method' };
export type ManualFeeType = keyof typeof BILLING_FEES;
export type ManualPaymentMethod = keyof typeof MANUAL_PAYMENT_METHODS;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function validateManualPayment(body: Record<string, unknown>): string | null {
  if (typeof body.business_id !== 'string' || !UUID_PATTERN.test(body.business_id)) return 'Choose a valid business.';
  if (typeof body.request_id !== 'string' || !UUID_PATTERN.test(body.request_id)) return 'A valid payment request is required.';
  if (typeof body.fee_type !== 'string' || !Object.prototype.hasOwnProperty.call(BILLING_FEES, body.fee_type)) return 'Choose an onboarding or monthly payment.';
  if (typeof body.payment_method !== 'string' || !Object.prototype.hasOwnProperty.call(MANUAL_PAYMENT_METHODS, body.payment_method)) return 'Choose a valid payment method.';
  if (body.payment_reference != null && typeof body.payment_reference !== 'string') return 'Enter a valid payment reference.';
  if (body.note != null && typeof body.note !== 'string') return 'Enter a valid payment note.';
  const reference = typeof body.payment_reference === 'string' ? body.payment_reference.trim() : '';
  const note = typeof body.note === 'string' ? body.note.trim() : '';
  if ((body.payment_method !== 'cash' && !reference) || reference.length > 100) return 'Enter a payment reference of at most 100 characters.';
  if (body.payment_method === 'mpesa' && !/^[A-Z0-9]{6,20}$/i.test(reference)) return 'Enter the M-Pesa receipt code shown in the confirmation message.';
  if (note.length > 500 || (body.payment_method === 'other' && !note)) return 'Describe the payment method in a note of at most 500 characters.';
  return null;
}
