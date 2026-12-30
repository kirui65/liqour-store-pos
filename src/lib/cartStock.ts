import type { CartItem } from '../types';

export function cartStockQuantity(items: CartItem[], productId: string, excludeIndex = -1): number {
  return items.reduce((sum, item, index) => {
    if (index === excludeIndex || item.product.id !== productId) return sum;
    return sum + item.quantity * (item.product.isWeightBased ? item.weight ?? 1 : 1);
  }, 0);
}
