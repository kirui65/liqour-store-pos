const KENYAN_PHONE_DIGITS = /^254[17]\d{8}$/;

export function normalizePhoneNumber(value: string): string | null {
  const input = value.trim().replace(/[\s()-]/g, '');
  if (/^\+[1-9]\d{7,14}$/.test(input)) return input;

  const digits = input.replace(/\D/g, '');
  if (KENYAN_PHONE_DIGITS.test(digits)) return `+${digits}`;
  if (/^0[17]\d{8}$/.test(digits)) return `+254${digits.slice(1)}`;
  return null;
}

export function isValidCashierPin(pin: string): boolean {
  if (!/^\d{6}$/.test(pin)) return false;
  if (/^(\d)\1{5}$/.test(pin)) return false;
  return !['012345', '123456', '234567', '345678', '456789', '987654', '876543', '765432', '654321', '543210'].includes(pin);
}
