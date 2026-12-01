import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle, AlertTriangle, ArrowRight, Check, CheckCircle2, ClipboardCheck, Clock3,
  Search, ShieldCheck
} from 'lucide-react';
import { useApp } from '../../context/SupabaseAppContext';
import { spotchecksService } from '../../lib/services';
import { Spotcheck, SpotcheckStatus } from '../../types';
import { swalConfig } from '../../lib/sweetAlert';

interface SpotcheckManagerProps {
  onViewChange: (view: string) => void;
}

const statusStyles: Record<SpotcheckStatus, { label: string; className: string }> = {
  counting: { label: 'Counting', className: 'bg-sky-50 text-sky-700 ring-sky-200' },
  recount_required: { label: 'Recount required', className: 'bg-amber-50 text-amber-800 ring-amber-200' },
  pending_receipt: { label: 'Receipt required', className: 'bg-orange-50 text-orange-800 ring-orange-200' },
  manager_review: { label: 'Manager review', className: 'bg-violet-50 text-violet-800 ring-violet-200' },
  completed: { label: 'Completed', className: 'bg-emerald-50 text-emerald-800 ring-emerald-200' }
};

function businessDateLabel(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'full' }).format(new Date(`${value}T00:00:00`));
}

function currentStoreDate() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date());
  const value = (type: string) => parts.find(part => part.type === type)?.value || '';
  return `${value('year')}-${value('month')}-${value('day')}`;
}

function errorMessage(error: unknown, fallback: string) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') return error.message;
  return fallback;
}

function QuantityBadge({ value, unit }: { value: number; unit: string }) {
  return <span className="font-semibold tabular-nums text-gray-900">{value.toLocaleString()} <span className="font-normal text-gray-500">{unit}</span></span>;
}

function StatusBadge({ status, label }: { status: SpotcheckStatus; label?: string }) {
  const style = statusStyles[status];
  return <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${style.className}`}>{label || style.label}</span>;
}

export function SpotcheckManager({ onViewChange }: SpotcheckManagerProps) {
  const { state } = useApp();
  const isManager = state.currentUser?.role === 'manager';
  const isReviewer = isManager || state.currentUser?.role === 'admin';
  const [todayCheck, setTodayCheck] = useState<Spotcheck | null>(null);
  const [records, setRecords] = useState<Spotcheck[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [receiptNumber, setReceiptNumber] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [pageError, setPageError] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    setPageError('');
    try {
      if (isReviewer) {
        const result = await spotchecksService.list();
        setRecords(result);
        setSelectedId(current => current && result.some(check => check.id === current) ? current : result[0]?.id || null);
      } else {
        setTodayCheck(await spotchecksService.getToday());
      }
    } catch (error) {
      console.error('Unable to load stock spotchecks:', error);
      setPageError(error instanceof Error ? error.message : 'Unable to load spotchecks.');
    } finally {
      setLoading(false);
    }
  }, [isReviewer]);

  useEffect(() => { void refresh(); }, [refresh]);

  const selectedCheck = records.find(check => check.id === selectedId) || null;
  const selectedCheckIsToday = selectedCheck?.businessDate === currentStoreDate();
  const visibleProducts = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term || !todayCheck) return todayCheck?.items || [];
    return todayCheck.items.filter(item => `${item.productName} ${item.sku} ${item.category}`.toLowerCase().includes(term));
  }, [search, todayCheck]);
  const enteredCount = todayCheck?.items.filter(item => counts[item.productId]?.trim() !== undefined && counts[item.productId]?.trim() !== '').length || 0;

  const handleStart = async () => {
    setSaving(true);
    setPageError('');
    try {
      setTodayCheck(await spotchecksService.start());
      setCounts({});
    } catch (error) {
      console.error('Unable to start stock spotcheck:', error);
      setPageError(error instanceof Error ? error.message : 'Unable to start the spotcheck.');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitCount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!todayCheck) return;
    const missing = todayCheck.items.find(item => counts[item.productId]?.trim() === undefined || counts[item.productId]?.trim() === '');
    if (missing) {
      swalConfig.warning(`Enter a count for ${missing.productName} before submitting.`);
      return;
    }
    const submitted = todayCheck.items.map(item => ({ productId: item.productId, quantity: Number(counts[item.productId]) }));
    if (submitted.some(item => !Number.isInteger(item.quantity) || item.quantity < 0)) {
      swalConfig.warning('Counts must be whole numbers and cannot be negative.');
      return;
    }

    setSaving(true);
    setPageError('');
    try {
      const result = await spotchecksService.submit(todayCheck.id, submitted);
      setTodayCheck(result);
      setCounts({});
      if (result.status === 'completed') swalConfig.success('Spotcheck completed. All stock counts matched.');
    } catch (error) {
      console.error('Unable to submit stock spotcheck:', error);
      setPageError(error instanceof Error ? error.message : 'Unable to submit the count.');
    } finally {
      setSaving(false);
    }
  };

  const handleReceipt = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!todayCheck || !receiptNumber.trim()) {
      swalConfig.warning('Enter the receipt number from the completed POS sale.');
      return;
    }
    setSaving(true);
    setPageError('');
    try {
      const result = await spotchecksService.reconcileReceipt(todayCheck.id, receiptNumber.trim());
      setTodayCheck(result);
      setReceiptNumber('');
      if (result.status === 'completed') swalConfig.success('Receipt verified. The shortage has been cleared.');
    } catch (error) {
      console.error('Unable to reconcile spotcheck receipt:', error);
      setPageError(errorMessage(error, 'This receipt could not be verified.'));
    } finally {
      setSaving(false);
    }
  };

  const handleApprove = async (check: Spotcheck) => {
    const confirmation = await swalConfig.confirm(
      'Approve excess stock',
      `Apply the verified excess quantities from ${check.cashierName}'s spotcheck to inventory?`,
      'Approve stock adjustment'
    );
    if (!confirmation.isConfirmed) return;
    setSaving(true);
    try {
      const approved = await spotchecksService.approveExcess(check.id);
      setRecords(current => current.map(record => record.id === check.id ? approved : record));
      swalConfig.success('Excess stock approved and inventory updated.');
    } catch (error) {
      console.error('Unable to approve excess stock:', error);
      swalConfig.error(error instanceof Error ? error.message : 'Unable to approve this stock adjustment.');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async (check: Spotcheck) => {
    const confirmation = await swalConfig.confirm(
      'Reset this spotcheck?',
      'The current count and receipt will be saved to admin history. A fresh snapshot of current inventory will start a new three-attempt count. Any completed POS sale remains recorded and stock will not be restored.',
      'Reset and reopen'
    );
    if (!confirmation.isConfirmed) return;
    setSaving(true);
    try {
      const reset = await spotchecksService.reset(check.id);
      setRecords(current => current.map(record => record.id === check.id ? reset : record));
      swalConfig.success('Spotcheck reset. The cashier can begin a new count.');
    } catch (error) {
      console.error('Unable to reset stock spotcheck:', error);
      swalConfig.error(error instanceof Error ? error.message : 'Unable to reset this spotcheck.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="flex h-full min-h-96 items-center justify-center"><div className="h-10 w-10 animate-spin rounded-full border-4 border-amber-500 border-t-transparent" /></div>;
  }

  if (isReviewer) {
    return (
      <div className="h-full overflow-y-auto bg-slate-50 px-4 py-6 lg:px-8">
        <div className="mx-auto max-w-7xl space-y-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.14em] text-amber-700">Inventory control</p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-gray-950">Stock spotchecks</h1>
              <p className="mt-1 text-sm text-gray-600">Review daily counts and verified shortages. Managers approve excess stock adjustments.</p>
            </div>
            <button onClick={() => void refresh()} className="inline-flex items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 shadow-sm hover:bg-gray-50">
              <Clock3 className="h-4 w-4" /> Refresh records
            </button>
          </div>

          {pageError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{pageError}</div>}

          {records.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-gray-300 bg-white px-6 py-14 text-center">
              <ClipboardCheck className="mx-auto h-10 w-10 text-gray-400" />
              <h2 className="mt-4 text-lg font-semibold text-gray-900">No spotchecks yet</h2>
              <p className="mt-1 text-sm text-gray-500">Cashier morning counts will appear here when submitted.</p>
            </div>
          ) : (
            <div className="grid gap-5 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.4fr)]">
              <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
                <div className="border-b border-gray-100 px-5 py-4">
                  <h2 className="font-semibold text-gray-900">Recent counts</h2>
                  <p className="mt-1 text-xs text-gray-500">Showing the latest 100 spotchecks.</p>
                </div>
                <div className="divide-y divide-gray-100">
                  {records.map(check => (
                    <button key={check.id} onClick={() => setSelectedId(check.id)} className={`block w-full px-5 py-4 text-left transition-colors ${selectedId === check.id ? 'bg-amber-50/70' : 'hover:bg-gray-50'}`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-gray-900">{check.cashierName}</p>
                          <p className="mt-1 text-xs text-gray-500">{businessDateLabel(check.businessDate)} · {check.attempts}/3 counts</p>
                        </div>
                        <StatusBadge status={check.status} />
                      </div>
                      {check.receiptNumber && <p className="mt-2 text-xs text-gray-500">Receipt: <span className="font-medium text-gray-700">{check.receiptNumber}</span></p>}
                    </button>
                  ))}
                </div>
              </section>

              {selectedCheck ? (
                <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
                  <div className="flex flex-col gap-3 border-b border-gray-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-sm text-gray-500">{businessDateLabel(selectedCheck.businessDate)}</p>
                      <h2 className="mt-0.5 text-lg font-semibold text-gray-900">{selectedCheck.cashierName}'s count</h2>
                    </div>
                    <StatusBadge status={selectedCheck.status} />
                  </div>
                  {selectedCheck.status === 'manager_review' && !isManager && (
                    <div className="m-5 flex gap-3 rounded-xl border border-violet-200 bg-violet-50 p-4 text-sm text-violet-900">
                      <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" />
                      <p>This count needs manager approval before it can be closed.</p>
                    </div>
                  )}
                  {selectedCheck.items.length > 0 ? (
                    <div className="divide-y divide-gray-100">
                      {selectedCheck.items.map(item => (
                        <div key={item.productId} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-5 py-4">
                          <div className="min-w-0">
                            <p className="truncate font-medium text-gray-900">{item.productName}</p>
                            <p className="mt-0.5 text-xs text-gray-500">{item.sku} · {item.category}</p>
                          </div>
                          {item.expectedQuantity !== undefined && item.countedQuantity !== null ? (
                            <div className="text-right">
                              <p className="text-xs text-gray-500">System <span className="font-semibold text-gray-700">{item.expectedQuantity}</span> · Counted <span className="font-semibold text-gray-700">{item.countedQuantity}</span></p>
                              {item.varianceType === 'shortage' && <p className="mt-1 text-xs font-semibold text-rose-700">Short by {Math.abs(item.variance || 0)} {item.unit}</p>}
                              {item.varianceType === 'excess' && isManager && <p className="mt-1 text-xs font-semibold text-violet-700">Excess {item.variance} {item.unit}</p>}
                              {item.varianceType === 'matched' && <p className="mt-1 text-xs font-semibold text-emerald-700">Matched</p>}
                            </div>
                          ) : <span className="text-xs text-gray-400">Not counted</span>}
                        </div>
                      ))}
                    </div>
                  ) : selectedCheck.status === 'manager_review' ? null : (
                    <p className="px-5 py-8 text-sm text-gray-500">No product lines are available for this spotcheck.</p>
                  )}
                  {isManager && (selectedCheck.resetHistory?.length || 0) > 0 && (
                    <details className="border-t border-gray-100 px-5 py-4">
                      <summary className="cursor-pointer text-sm font-semibold text-gray-700">Manager reset history ({selectedCheck.resetHistory?.length})</summary>
                      <div className="mt-4 space-y-4">
                        {selectedCheck.resetHistory?.map((reset, index) => (
                          <div key={`${reset.resetAt}-${index}`} className="rounded-xl border border-gray-200 bg-gray-50 p-4">
                            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                              <p className="text-sm font-semibold text-gray-900">Reset by {reset.resetByName}</p>
                              <p className="text-xs text-gray-500">{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(reset.resetAt))}</p>
                            </div>
                            <p className="mt-1 text-xs text-gray-500">Previous state: {statusStyles[reset.previousStatus].label} · {reset.previousAttempts}/3 counts{reset.previousReceiptNumber ? ` · Receipt ${reset.previousReceiptNumber}` : ''}</p>
                            <div className="mt-3 divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white">
                              {reset.previousItems.map(item => (
                                <div key={item.productId} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                                  <span className="min-w-0 truncate font-medium text-gray-800">{item.productName} <span className="font-normal text-gray-400">{item.sku}</span></span>
                                  <span className="shrink-0 tabular-nums text-gray-600">System {item.expectedQuantity} · Count {item.countedQuantity ?? '—'} · Variance {item.variance ?? '—'}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                  {isManager && selectedCheck.status === 'manager_review' && (
                    <div className="border-t border-gray-100 bg-violet-50/60 p-5">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <p className="max-w-lg text-sm text-violet-900">Review the excess quantities above, then approve the inventory adjustment to close this spotcheck.</p>
                        <button disabled={saving} onClick={() => void handleApprove(selectedCheck)} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-violet-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-violet-800 disabled:cursor-not-allowed disabled:opacity-60">
                          <Check className="h-4 w-4" /> Approve excess stock
                        </button>
                      </div>
                    </div>
                  )}
                  {isManager && (
                    <>
                      <div className="flex flex-col gap-3 border-t border-gray-100 bg-gray-50 p-5 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <p className="text-sm font-semibold text-gray-800">Restart this cashier’s count</p>
                          <p className="mt-0.5 text-xs text-gray-500">The previous count is archived and a new stock snapshot is created.</p>
                        </div>
                        <button disabled={saving || !selectedCheckIsToday} onClick={() => void handleReset(selectedCheck)} title={selectedCheckIsToday ? undefined : 'Only today’s spotcheck can be reset'} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 shadow-sm hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-60">
                          <ClipboardCheck className="h-4 w-4" /> Reset count
                        </button>
                      </div>
                      {!selectedCheckIsToday && <p className="border-t border-gray-100 bg-gray-50 px-5 pb-4 text-xs text-gray-500">Only today’s spotcheck can be reset.</p>}
                    </>
                  )}
                </section>
              ) : <div className="rounded-2xl border border-gray-200 bg-white p-8 text-center text-sm text-gray-500">Select a spotcheck to review.</div>}
            </div>
          )}
        </div>
      </div>
    );
  }

  const status = todayCheck?.status;
  const isCounting = status === 'counting' || status === 'recount_required';
  const shrinkageIdentified = todayCheck?.shrinkageIdentified === true;
  const shrinkageCleared = shrinkageIdentified && Boolean(todayCheck?.receiptNumber);
  const shortages = todayCheck?.items.filter(item => (item.shortageQuantity || 0) > 0) || [];

  return (
    <div className="h-full overflow-y-auto bg-slate-50 px-4 py-6 lg:px-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.14em] text-amber-700">Daily inventory task</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-gray-950">Morning stock spotcheck</h1>
            <p className="mt-1 text-sm text-gray-600">Count each tracked product on the shelf. Submit up to three careful counts.</p>
          </div>
          {todayCheck && <div className="rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-right shadow-sm"><p className="text-xs font-medium text-gray-500">Store date</p><p className="mt-0.5 text-sm font-semibold text-gray-900">{businessDateLabel(todayCheck.businessDate)}</p></div>}
        </header>

        {pageError && <div role="alert" className="flex gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><AlertCircle className="h-5 w-5 shrink-0" />{pageError}</div>}

        {!todayCheck ? (
          <section className="rounded-3xl border border-gray-200 bg-white px-6 py-12 text-center shadow-sm sm:px-12">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-50 text-amber-700"><ClipboardCheck className="h-8 w-8" /></div>
            <h2 className="mt-5 text-xl font-bold text-gray-950">Ready for today's count?</h2>
            <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-gray-600">The system will create a fixed list of active tracked products for you to count. Your count is compared privately, and any mismatch must be recounted before it can be resolved.</p>
            <button disabled={saving} onClick={() => void handleStart()} className="mt-6 inline-flex items-center gap-2 rounded-xl bg-amber-600 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-amber-700 disabled:opacity-60">
              <ClipboardCheck className="h-4 w-4" /> {saving ? 'Preparing count…' : 'Start morning spotcheck'}
            </button>
          </section>
        ) : (
          <>
            <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  {status === 'completed' ? <CheckCircle2 className="mt-0.5 h-6 w-6 text-emerald-600" /> : status === 'manager_review' ? <ShieldCheck className="mt-0.5 h-6 w-6 text-violet-600" /> : <ClipboardCheck className="mt-0.5 h-6 w-6 text-amber-600" />}
                  <div>
                    <h2 className="font-semibold text-gray-950">
                      {status === 'completed' ? (shrinkageCleared ? 'Shrinkage cleared' : 'Count correct')
                        : status === 'pending_receipt' ? 'Shrinkage identified · POS receipt required'
                          : status === 'manager_review' ? (shrinkageCleared ? 'Shrinkage cleared · Review pending' : 'Count sent for review')
                            : status === 'recount_required' && shrinkageIdentified ? 'Possible shrinkage identified'
                              : 'Count each product carefully'}
                    </h2>
                    <p className="mt-1 text-sm text-gray-600">
                      {status === 'completed' ? (shrinkageCleared ? 'A completed POS receipt matched the missing quantities.' : 'All counted quantities matched the system stock.')
                        : status === 'pending_receipt' ? 'Ring the missing quantities through POS as a completed sale, then enter that receipt number here.'
                          : status === 'manager_review' ? (shrinkageCleared ? 'The POS receipt cleared the shortage. A manager will review the remaining count and follow up.' : 'A manager will review the submitted count and follow up.')
                            : `Count attempt ${todayCheck.attempts + 1} of 3. A mismatch will ask you to recount.`}
                    </p>
                  </div>
                </div>
                <StatusBadge status={todayCheck.status} label={status === 'manager_review' ? 'Review needed' : undefined} />
              </div>

              {status === 'recount_required' && <div className="mt-5 flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" /><p>{shrinkageIdentified ? 'Your count is below system stock for at least one product. Recount all items carefully; confirmed missing quantities will be shown after the final count.' : 'Your count does not match the system yet. Please recount all products carefully.'}</p></div>}

              {status === 'pending_receipt' && (
                <div className="mt-5 rounded-xl border border-orange-200 bg-orange-50/70 p-4 sm:p-5">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-orange-700" />
                    <div className="min-w-0 flex-1">
                      <h3 className="font-semibold text-orange-950">Products to post in POS</h3>
                      <p className="mt-1 text-sm text-orange-900">Complete a sale for exactly these missing quantities, then verify its receipt below.</p>
                      <div className="mt-4 divide-y divide-orange-200/70 rounded-xl border border-orange-200 bg-white">
                        {shortages.map(item => (
                          <div key={item.productId} className="flex items-center justify-between gap-3 px-4 py-3">
                            <div className="min-w-0"><p className="truncate text-sm font-semibold text-gray-900">{item.productName}</p><p className="mt-0.5 text-xs text-gray-500">{item.sku}</p></div>
                            <QuantityBadge value={item.shortageQuantity || 0} unit={item.unit} />
                          </div>
                        ))}
                      </div>
                      <button onClick={() => onViewChange('pos')} className="mt-4 inline-flex items-center gap-2 rounded-lg border border-orange-300 bg-white px-3.5 py-2 text-sm font-semibold text-orange-900 hover:bg-orange-100">
                        Return to POS <ArrowRight className="h-4 w-4" />
                      </button>
                      <form onSubmit={event => void handleReceipt(event)} className="mt-5 flex flex-col gap-2 border-t border-orange-200 pt-4 sm:flex-row">
                        <label className="sr-only" htmlFor="spotcheck-receipt">POS receipt number</label>
                        <input id="spotcheck-receipt" value={receiptNumber} onChange={event => setReceiptNumber(event.target.value)} placeholder="Enter completed POS receipt number" className="min-w-0 flex-1 rounded-xl border border-gray-300 bg-white px-3.5 py-2.5 text-sm outline-none transition focus:border-amber-500 focus:ring-2 focus:ring-amber-100" />
                        <button disabled={saving || !receiptNumber.trim()} className="inline-flex items-center justify-center gap-2 rounded-xl bg-gray-950 px-4 py-2.5 text-sm font-semibold text-white hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-50">
                          <CheckCircle2 className="h-4 w-4" /> {saving ? 'Checking receipt…' : 'Verify receipt'}
                        </button>
                      </form>
                    </div>
                  </div>
                </div>
              )}

              {status === 'manager_review' && <div className="mt-5 flex gap-3 rounded-xl border border-violet-200 bg-violet-50 p-4 text-sm text-violet-900"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" /><p>{shrinkageCleared ? 'Your POS receipt was verified and the shrinkage is cleared. The remainder of the count is waiting for manager review.' : 'Your count is waiting for manager review. Please wait for follow-up.'}</p></div>}

              {todayCheck.receiptNumber && (status === 'completed' || status === 'manager_review') && <p className="mt-4 text-sm text-gray-600">Verified receipt: <span className="font-semibold text-gray-900">{todayCheck.receiptNumber}</span></p>}
            </section>

            {isCounting && (
              <form onSubmit={event => void handleSubmitCount(event)} className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
                <div className="flex flex-col gap-4 border-b border-gray-100 p-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                  <div><h2 className="font-semibold text-gray-950">Product count</h2><p className="mt-1 text-sm text-gray-500">Enter the physical quantity for every tracked product.</p></div>
                  <div className="flex items-center gap-3">
                    <span className="whitespace-nowrap text-sm font-semibold text-gray-700">{enteredCount} / {todayCheck.items.length} counted</span>
                    <div className="relative w-48"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Find product" className="w-full rounded-xl border border-gray-200 bg-gray-50 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-amber-500 focus:bg-white focus:ring-2 focus:ring-amber-100" /></div>
                  </div>
                </div>
                {todayCheck.items.length === 0 ? <p className="p-8 text-center text-sm text-gray-500">No active tracked products were available when this spotcheck started.</p> : visibleProducts.length === 0 ? <p className="p-8 text-center text-sm text-gray-500">No products match your search.</p> : (
                  <div className="max-h-[55vh] divide-y divide-gray-100 overflow-y-auto">
                    {visibleProducts.map(item => (
                      <label key={item.productId} className="grid grid-cols-[minmax(0,1fr)_8rem] items-center gap-4 px-5 py-3.5 transition hover:bg-gray-50 sm:grid-cols-[minmax(0,1fr)_10rem] sm:px-6">
                        <span className="min-w-0"><span className="block truncate text-sm font-semibold text-gray-900">{item.productName}</span><span className="mt-0.5 block truncate text-xs text-gray-500">{item.sku} · {item.category}</span></span>
                        <span className="relative"><input type="number" inputMode="numeric" min="0" step="1" value={counts[item.productId] ?? ''} onChange={event => setCounts(current => ({ ...current, [item.productId]: event.target.value }))} aria-label={`Count ${item.productName}`} placeholder="Count" className="w-full rounded-xl border border-gray-300 bg-white px-3 py-2.5 pr-12 text-right text-sm font-semibold tabular-nums text-gray-900 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100" /><span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">{item.unit}</span></span>
                      </label>
                    ))}
                  </div>
                )}
                <div className="flex flex-col gap-3 border-t border-gray-100 bg-gray-50/80 p-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                  <p className="text-xs leading-5 text-gray-500">Each product is checked against the system after submission. You can submit no more than three counts today.</p>
                  <button disabled={saving || todayCheck.items.length === 0} className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-600 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-50">
                    {saving ? 'Checking counts…' : todayCheck.status === 'recount_required' ? 'Submit recount' : 'Submit stock count'} <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </form>
            )}
          </>
        )}
        <div className="flex items-center gap-2 px-1 text-xs text-gray-500"><ShieldCheck className="h-4 w-4" />A manager will follow up if a count remains unresolved after three attempts.</div>
      </div>
    </div>
  );
}
