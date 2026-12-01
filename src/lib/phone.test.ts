import { describe, expect, it } from 'vitest';
import { isValidCashierPin, normalizePhoneNumber } from './phone';

describe('cashier phone and PIN validation', () => {
  it('normalizes common Kenyan phone formats to E.164', () => {
    expect(normalizePhoneNumber('0712 345 678')).toBe('+254712345678');
    expect(normalizePhoneNumber('254712345678')).toBe('+254712345678');
    expect(normalizePhoneNumber('+254 712 345 678')).toBe('+254712345678');
  });

  it('accepts valid international phone numbers and rejects incomplete values', () => {
    expect(normalizePhoneNumber('+14155552671')).toBe('+14155552671');
    expect(normalizePhoneNumber('0712 345')).toBeNull();
    expect(normalizePhoneNumber('cashier')).toBeNull();
  });

  it('requires a six-digit PIN that is not repeated or sequential', () => {
    expect(isValidCashierPin('482951')).toBe(true);
    expect(isValidCashierPin('111111')).toBe(false);
    expect(isValidCashierPin('123456')).toBe(false);
    expect(isValidCashierPin('12345')).toBe(false);
  });
});
