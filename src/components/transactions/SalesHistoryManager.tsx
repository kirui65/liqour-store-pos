import { useCallback, useEffect, useMemo, useState } from 'react';
import { Banknote, CalendarDays, CreditCard, Eye, FileText, Landmark, RefreshCw, Receipt, Search, Smartphone } from 'lucide-react';
import { format, startOfDay } from 'date-fns';
import { useApp } from '../../context/SupabaseAppContext';
import { salesService } from '../../lib/services';
import { formatPaymentMethod } from '../../lib/paymentMethods';
import { Sale } from '../../types';
import { ReceiptPrint } from '../pos/ReceiptPrint';

function isDraftSale(sale: Sale) {
  return sale.invoiceNumber.startsWith('DRAFT-') || sale.notes?.includes('DRAFT_SALE') || sale.notes?.includes('Draft sale');
}

function getPaymentIcon(method: string) {
  if (method === 'cash') return <Banknote className="h-4 w-4" />;
  if (method === 'mpesa' || method === 'digital') return <Smartphone className="h-4 w-4" />;
  if (method === 'bank') return <Landmark className="h-4 w-4" />;
  if (method === 'credit') return <Receipt className="h-4 w-4" />;
  return <CreditCard className="h-4 w-4" />;
}

function saleStatusClass(status: string) {
  if (status === 'completed') return 'bg-emerald-50 text-emerald-700';
  if (status === 'credit') return 'bg-amber-50 text-amber-800';
  if (status === 'refunded') return 'bg-rose-50 text-rose-700';
  if (status === 'pending') return 'bg-sky-50 text-sky-700';
  return 'bg-gray-100 text-gray-700';
}

export function SalesHistoryManager() {
  const { state } = useApp();
  const canReviewBusinessSales = state.currentUser?.role === 'admin' || state.currentUser?.role === 'manager';
  const [sales, setSales] = useState<Sale[]>([]);
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null);
  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'week' | 'month'>('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setSales(await salesService.getRecent(100));
    } catch (loadError) {
      console.error('Unable to load recent sales:', loadError);
      setError(loadError instanceof Error ? loadError.message : 'Could not load recent sales.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const filteredSales = useMemo(() => {
    const normalizedSearch = search.trim().replace(/^#+/, '').toLowerCase();
    const today = startOfDay(new Date());
    return sales.filter(sale => {
      const receipt = (sale.receiptNumber || '').replace(/^#+/, '').toLowerCase();
      const matchesSearch = !normalizedSearch || receipt.includes(normalizedSearch)
        || sale.customerName?.toLowerCase().includes(normalizedSearch)
        || (canReviewBusinessSales && sale.cashier.toLowerCase().includes(normalizedSearch));
      const currentStatus = isDraftSale(sale) ? 'draft' : sale.status;
      const matchesStatus = statusFilter === 'all' || currentStatus === statusFilter;
      const ageInDays = Math.floor((today.getTime() - startOfDay(new Date(sale.timestamp)).getTime()) / 86_400_000);
      const matchesDate = dateFilter === 'all'
        || (dateFilter === 'today' && ageInDays === 0)
        || (dateFilter === 'week' && ageInDays >= 0 && ageInDays <= 7)
        || (dateFilter === 'month' && ageInDays >= 0 && ageInDays <= 30);
      return matchesSearch && matchesStatus && matchesDate;
    }).sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }, [dateFilter, canReviewBusinessSales, sales, search, statusFilter]);

  const total = filteredSales.reduce((sum, sale) => sum + sale.total, 0);
  const money = (amount: number) => `${state.settings.currency} ${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  return (
    <div className="h-full overflow-y-auto bg-slate-50 px-4 py-6 lg:px-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.14em] text-amber-700">Receipts and references</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-gray-950">Sales history</h1>
            <p className="mt-1 text-sm text-gray-600">Find recent receipts, review sale details, or print a customer copy.</p>
          </div>
          <button onClick={() => void refresh()} disabled={loading} className="inline-flex items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 shadow-sm transition hover:bg-gray-50 disabled:opacity-60">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh history
          </button>
        </header>

        {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <p className="text-sm font-medium text-gray-500">Recent sales shown</p>
            <p className="mt-2 text-2xl font-bold text-gray-950">{filteredSales.length}</p>
            <p className="mt-1 text-xs text-gray-500">Latest 100 receipts{canReviewBusinessSales ? ' across this business' : ' from your cashier shifts'}</p>
          </div>
          <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <p className="text-sm font-medium text-gray-500">Total in this view</p>
            <p className="mt-2 text-2xl font-bold text-gray-950">{money(total)}</p>
            <p className="mt-1 text-xs text-gray-500">Based on the selected date and status filters</p>
          </div>
        </div>

        <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
          <div className="grid gap-3 border-b border-gray-100 p-4 md:grid-cols-[minmax(0,1fr)_12rem_12rem] md:p-5">
            <label className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input value={search} onChange={event => setSearch(event.target.value)} placeholder={canReviewBusinessSales ? 'Search receipt, customer, or cashier' : 'Search by receipt or customer'} className="w-full rounded-xl border border-gray-200 bg-gray-50 py-2.5 pl-9 pr-3 text-sm outline-none transition focus:border-amber-500 focus:bg-white focus:ring-2 focus:ring-amber-100" />
            </label>
            <label className="relative">
              <CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <select value={dateFilter} onChange={event => setDateFilter(event.target.value as typeof dateFilter)} className="w-full appearance-none rounded-xl border border-gray-200 bg-white py-2.5 pl-9 pr-3 text-sm text-gray-700 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100">
                <option value="all">All recent dates</option><option value="today">Today</option><option value="week">Last 7 days</option><option value="month">Last 30 days</option>
              </select>
            </label>
            <select value={statusFilter} onChange={event => setStatusFilter(event.target.value)} className="w-full appearance-none rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-700 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100">
              <option value="all">All statuses</option><option value="completed">Completed</option><option value="credit">Credit</option><option value="refunded">Refunded</option><option value="pending">Pending</option><option value="draft">Drafts</option>
            </select>
          </div>

          {loading ? (
            <div className="flex min-h-64 items-center justify-center"><div className="h-9 w-9 animate-spin rounded-full border-4 border-amber-500 border-t-transparent" /></div>
          ) : filteredSales.length === 0 ? (
            <div className="px-6 py-16 text-center">
              <Receipt className="mx-auto h-10 w-10 text-gray-300" />
              <h2 className="mt-4 font-semibold text-gray-900">No sales found</h2>
              <p className="mt-1 text-sm text-gray-500">Try a different search or date filter.</p>
            </div>
          ) : (
            <>
              <div className="divide-y divide-gray-100 md:hidden">
                {filteredSales.map(sale => {
                  const draft = isDraftSale(sale);
                  const canPrint = Boolean(sale.receiptNumber) && !draft;
                  return (
                    <article key={sale.id} className="space-y-3 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div><p className="font-semibold text-gray-950">#{sale.receiptNumber || sale.invoiceNumber || 'No receipt'}</p><p className="mt-1 text-xs text-gray-500">{format(new Date(sale.timestamp), 'MMM dd, yyyy · HH:mm')}</p></div>
                        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${saleStatusClass(draft ? 'draft' : sale.status)}`}>{draft ? 'draft' : sale.status}</span>
                      </div>
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="min-w-0 truncate text-gray-600">{sale.customerName || 'Walk-in customer'} · {sale.items.length} items</span>
                        <span className="shrink-0 font-semibold text-gray-900">{money(sale.total)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <span className="inline-flex items-center gap-2 text-xs text-gray-500">{getPaymentIcon(sale.paymentMethod)} {formatPaymentMethod(sale.paymentMethod)}</span>
                        <button disabled={!canPrint} onClick={() => setSelectedSale(sale)} className="inline-flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-40"><Eye className="h-4 w-4" /> View / reprint</button>
                      </div>
                    </article>
                  );
                })}
              </div>
              <div className="hidden overflow-x-auto md:block">
                <table className="min-w-full divide-y divide-gray-100">
                  <thead className="bg-gray-50"><tr>
                    <th className="px-5 py-3.5 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">Receipt</th>
                    <th className="px-5 py-3.5 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">Date and time</th>
                    <th className="px-5 py-3.5 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">Customer</th>
                    {canReviewBusinessSales && <th className="px-5 py-3.5 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">Cashier</th>}
                    <th className="px-5 py-3.5 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">Items</th>
                    <th className="px-5 py-3.5 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">Payment</th>
                    <th className="px-5 py-3.5 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">Total</th>
                    <th className="px-5 py-3.5 text-right text-xs font-semibold uppercase tracking-wide text-gray-500">Receipt</th>
                  </tr></thead>
                  <tbody className="divide-y divide-gray-100">
                    {filteredSales.map(sale => {
                      const draft = isDraftSale(sale);
                      const canPrint = Boolean(sale.receiptNumber) && !draft;
                      return (
                        <tr key={sale.id} className="transition hover:bg-gray-50/80">
                          <td className="whitespace-nowrap px-5 py-4"><div className="flex items-center gap-2"><FileText className="h-4 w-4 text-gray-400" /><span className="text-sm font-semibold text-gray-900">#{sale.receiptNumber || sale.invoiceNumber || 'N/A'}</span></div><span className={`ml-6 mt-1 inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ${saleStatusClass(draft ? 'draft' : sale.status)}`}>{draft ? 'draft' : sale.status}</span></td>
                          <td className="whitespace-nowrap px-5 py-4 text-sm text-gray-600">{format(new Date(sale.timestamp), 'MMM dd, yyyy · HH:mm')}</td>
                          <td className="max-w-40 truncate px-5 py-4 text-sm text-gray-700">{sale.customerName || 'Walk-in customer'}</td>
                          {canReviewBusinessSales && <td className="max-w-36 truncate px-5 py-4 text-sm text-gray-700">{sale.cashier || '—'}</td>}
                          <td className="whitespace-nowrap px-5 py-4 text-sm text-gray-700">{sale.items.length} items</td>
                          <td className="whitespace-nowrap px-5 py-4"><span className="inline-flex items-center gap-2 text-sm text-gray-700">{getPaymentIcon(sale.paymentMethod)}{formatPaymentMethod(sale.paymentMethod)}</span></td>
                          <td className="whitespace-nowrap px-5 py-4 text-sm font-semibold text-gray-900">{money(sale.total)}</td>
                          <td className="whitespace-nowrap px-5 py-4 text-right"><button disabled={!canPrint} onClick={() => setSelectedSale(sale)} className="inline-flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800 transition hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-40"><Eye className="h-4 w-4" /> View / reprint</button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
        <p className="text-xs text-gray-500">{canReviewBusinessSales ? 'Managers and admins can review sales across this business.' : 'Cashier history is restricted to sales from your own shifts.'} Select a receipt to view it and print another copy.</p>
      </div>
      {selectedSale && <ReceiptPrint sale={selectedSale} onClose={() => setSelectedSale(null)} isReprint />}
    </div>
  );
}
