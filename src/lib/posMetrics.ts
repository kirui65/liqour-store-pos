export function calculateExpectedTillCash(
  openingFloat: number,
  cashSales: number,
  cashIn: number,
  cashOut: number
): number {
  return openingFloat + cashSales + cashIn - cashOut;
}

export function calculateGrossProfit(netSales: number, costOfGoods: number): {
  grossProfit: number;
  grossMargin: number;
} {
  const grossProfit = netSales - costOfGoods;
  return {
    grossProfit,
    grossMargin: netSales > 0 ? (grossProfit / netSales) * 100 : 0,
  };
}

export function suggestedReorderQuantity(stock: number, minimumStock: number, targetMultiple = 2): number {
  if (stock > minimumStock) return 0;
  return Math.max(Math.ceil(minimumStock * targetMultiple - stock), 1);
}
