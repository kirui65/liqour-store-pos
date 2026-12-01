const PAYMENT_METHOD_LABELS: Record<string, string> = {
  mpesa: 'M-Pesa',
  cash: 'Cash',
  bank: 'Bank',
  card: 'Card',
  digital: 'Digital',
  credit: 'Credit',
};

export function formatPaymentMethod(method: string): string {
  return PAYMENT_METHOD_LABELS[method] || method.replace(/\b\w/g, character => character.toUpperCase());
}
