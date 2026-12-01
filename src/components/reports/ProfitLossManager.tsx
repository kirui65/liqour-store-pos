import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import { format } from 'date-fns';
import { useApp } from '../../context/SupabaseAppContext';
import { cashierShiftsService } from '../../lib/services';
import { CashierShift, Sale } from '../../types';
import { exportTableAsPdf } from '../../lib/pdfExport';

function storeDateInput(date: Date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(date);
}

function shiftCost(sale: Sale) {
  return sale.items.reduce((sum, item) => {
    const quantity = item.product.isWeightBased ? (item.weight || item.quantity) : item.quantity;
    return sum + (item.product.cost || 0) * quantity;
  }, 0);
}

function money(amount: number, currency: string) {
  return `${currency} ${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function ProfitLossManager() {
  const { state } = useApp();
  const [shifts, setShifts] = useState<CashierShift[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [fromDate, setFromDate] = useState(() => {
    const from = new Date();
    from.setDate(from.getDate() - 30);
    return storeDateInput(from);
  });
  const [toDate, setToDate] = useState(() => storeDateInput(new Date()));

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setShifts(await cashierShiftsService.getClosedRecent(500));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load closed shifts.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const rows = useMemo(() => shifts
    .filter(shift => shift.closedAt && storeDateInput(shift.closedAt) >= fromDate && storeDateInput(shift.closedAt) <= toDate)
    .map(shift => {
      const shiftSales = state.sales.filter(sale => sale.shiftId === shift.id && (sale.status === 'completed' || sale.status === 'credit'));
      const netSales = shiftSales.reduce((sum, sale) => sum + sale.subtotal - sale.discountAmount, 0);
      const costOfGoods = shiftSales.reduce((sum, sale) => sum + shiftCost(sale), 0);
      return {
        shift,
        transactions: shiftSales.length,
        netSales,
        costOfGoods,
        grossProfit: netSales - costOfGoods,
      };
    }), [shifts, state.sales, fromDate, toDate]);

  const totals = rows.reduce((sum, row) => ({
    sales: sum.sales + row.netSales,
    cost: sum.cost + row.costOfGoods,
    profit: sum.profit + row.grossProfit,
  }), { sales: 0, cost: 0, profit: 0 });
  const margin = totals.sales > 0 ? (totals.profit / totals.sales) * 100 : 0;

  const exportPdf = () => {
    exportTableAsPdf({
      title: 'Closed shift profit & loss',
      fileName: `closed-shift-profit-loss-${fromDate}-${toDate}.pdf`,
      subtitle: `Closed from ${fromDate} through ${toDate} · ${state.settings.currency}`,
      columns: [
        { header: 'Cashier' },
        { header: 'Shift closed' },
        { header: 'Transactions', align: 'right' },
        { header: 'Net sales', align: 'right' },
        { header: 'Cost of goods', align: 'right' },
        { header: 'Gross profit or loss', align: 'right' },
        { header: 'Cash variance', align: 'right' },
      ],
      rows: rows.map(({ shift, transactions, netSales, costOfGoods, grossProfit }) => [
        shift.cashierName,
        shift.closedAt ? format(shift.closedAt, 'yyyy-MM-dd HH:mm') : '',
        transactions,
        money(netSales, state.settings.currency),
        money(costOfGoods, state.settings.currency),
        `${grossProfit < 0 ? 'Loss ' : 'Profit '}${money(Math.abs(grossProfit), state.settings.currency)}`,
        shift.variance === undefined ? '—' : money(shift.variance, state.settings.currency),
      ]),
      summary: [
        { label: 'Net sales', value: money(totals.sales, state.settings.currency) },
        { label: 'Cost of goods', value: money(totals.cost, state.settings.currency) },
        { label: totals.profit < 0 ? 'Gross loss' : 'Gross profit', value: money(Math.abs(totals.profit), state.settings.currency) },
        { label: 'Gross margin', value: `${margin.toFixed(1)}%` },
      ],
      note: 'Gross profit/loss subtracts recorded product cost from net sales. It excludes wages, rent, utilities, and other operating expenses.',
    });
  };

  return (
    <div className="min-h-full space-y-6 bg-gray-50 p-4 lg:p-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-amber-700">Management report</p>
          <h1 className="mt-1 text-2xl font-bold text-gray-950 lg:text-3xl">Closed shift profit &amp; loss</h1>
          <p className="mt-1 text-sm text-gray-600">Gross result for completed shifts, calculated from net sales less recorded product cost.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => void refresh()} disabled={loading} className="btn btn-secondary btn-md"><RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Refresh</button>
          <button onClick={exportPdf} disabled={rows.length === 0} className="btn btn-primary btn-md disabled:opacity-50"><Download className="mr-2 h-4 w-4" />Export PDF</button>
        </div>
      </header>

      <section className="card flex flex-wrap items-end gap-4 p-4 lg:p-5">
        <label className="text-sm font-medium text-gray-700">Closed from<input type="date" value={fromDate} max={toDate} onChange={event => setFromDate(event.target.value)} className="input mt-1.5 block w-full sm:w-48" /></label>
        <label className="text-sm font-medium text-gray-700">Through<input type="date" value={toDate} min={fromDate} onChange={event => setToDate(event.target.value)} className="input mt-1.5 block w-full sm:w-48" /></label>
        <p className="pb-2 text-xs text-gray-500">Only shifts closed within this date range are included.</p>
      </section>

      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</p>}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Net sales" value={money(totals.sales, state.settings.currency)} />
        <Metric label="Cost of goods" value={money(totals.cost, state.settings.currency)} />
        <Metric label={totals.profit < 0 ? 'Gross loss' : 'Gross profit'} value={money(Math.abs(totals.profit), state.settings.currency)} negative={totals.profit < 0} />
        <Metric label="Gross margin" value={`${margin.toFixed(1)}%`} negative={totals.profit < 0} />
      </section>

      <section className="card overflow-hidden">
        <div className="border-b border-gray-100 px-5 py-4"><h2 className="font-bold text-gray-950">Closed shifts</h2><p className="mt-1 text-xs text-gray-500">{rows.length} shifts in this period · cash over/short is shown separately from product profit.</p></div>
        {loading ? <div className="p-10 text-center text-sm text-gray-500">Loading closed shifts…</div> : rows.length === 0 ? <div className="p-10 text-center text-sm text-gray-500">No closed shifts in this date range.</div> : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-100 text-sm">
              <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500"><tr><th className="px-5 py-3">Cashier / closed</th><th className="px-5 py-3 text-right">Checks</th><th className="px-5 py-3 text-right">Net sales</th><th className="px-5 py-3 text-right">Cost</th><th className="px-5 py-3 text-right">Profit / loss</th><th className="px-5 py-3 text-right">Cash over / short</th></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {rows.map(({ shift, transactions, netSales, costOfGoods, grossProfit }) => (
                  <tr key={shift.id}>
                    <td className="whitespace-nowrap px-5 py-4"><p className="font-semibold text-gray-900">{shift.cashierName}</p><p className="mt-0.5 text-xs text-gray-500">{shift.closedAt ? format(shift.closedAt, 'MMM d, yyyy · h:mm a') : 'Closed time unavailable'}</p></td>
                    <td className="px-5 py-4 text-right tabular-nums">{transactions}</td>
                    <td className="px-5 py-4 text-right tabular-nums">{money(netSales, state.settings.currency)}</td>
                    <td className="px-5 py-4 text-right tabular-nums">{money(costOfGoods, state.settings.currency)}</td>
                    <td className={`px-5 py-4 text-right font-semibold tabular-nums ${grossProfit < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>{grossProfit < 0 ? 'Loss ' : 'Profit '}{money(Math.abs(grossProfit), state.settings.currency)}</td>
                    <td className={`px-5 py-4 text-right tabular-nums ${(shift.variance || 0) < 0 ? 'text-rose-700' : 'text-gray-700'}`}>{shift.variance === undefined ? '—' : `${shift.variance > 0 ? '+' : ''}${money(shift.variance, state.settings.currency)}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="text-xs leading-5 text-gray-500">This is gross profit/loss, not net business profit. It subtracts recorded product cost from sales before tax and does not include wages, rent, utilities, or other operating expenses.</p>
    </div>
  );
}

function Metric({ label, value, negative = false }: { label: string; value: string; negative?: boolean }) {
  const Icon = negative ? TrendingDown : TrendingUp;
  return <div className={`card border-l-4 p-5 ${negative ? 'border-l-rose-600' : 'border-l-emerald-600'}`}><div className="flex items-center justify-between gap-3"><div><p className="text-sm text-gray-500">{label}</p><p className={`mt-1 text-xl font-bold ${negative ? 'text-rose-700' : 'text-gray-950'}`}>{value}</p></div><Icon className={`h-6 w-6 ${negative ? 'text-rose-600' : 'text-emerald-600'}`} /></div></div>;
}
