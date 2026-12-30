import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowDownCircle, ArrowUpCircle, Banknote, CheckCircle, Clock3, Plus, RefreshCw } from 'lucide-react';
import { format } from 'date-fns';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/SupabaseAppContext';
import { cashierShiftsService } from '../../lib/services';
import { calculateExpectedTillCash } from '../../lib/posMetrics';
import { CashierShift, ShiftCashMovement } from '../../types';
import { swalConfig } from '../../lib/sweetAlert';

export function CashierShiftManager() {
  const { user, profile } = useAuth();
  const { state, refreshData } = useApp();
  const isManager = profile?.role === 'admin' || profile?.role === 'manager';
  const [activeShift, setActiveShift] = useState<CashierShift | null>(null);
  const [recentShifts, setRecentShifts] = useState<CashierShift[]>([]);
  const [movements, setMovements] = useState<ShiftCashMovement[]>([]);
  const [openingFloat, setOpeningFloat] = useState('');
  const [countedCash, setCountedCash] = useState('');
  const [movementAmount, setMovementAmount] = useState('');
  const [movementReason, setMovementReason] = useState('');
  const [movementType, setMovementType] = useState<'in' | 'out'>('in');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const refresh = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [active, recent] = await Promise.all([
        cashierShiftsService.getActive(user.id),
        cashierShiftsService.getRecent(user.id, isManager),
        refreshData().catch(err => console.error('Unable to refresh sales for shift:', err)),
      ]);
      setActiveShift(active);
      setRecentShifts(recent);
      setMovements(active ? await cashierShiftsService.getMovements(active.id) : []);
    } catch (error) {
      console.error('Unable to load shifts:', error);
      swalConfig.error('Could not load cashier shifts. Check the database migration and try again.');
    } finally {
      setLoading(false);
    }
  }, [user, isManager, refreshData]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const cashierName = profile?.name || user?.user_metadata?.full_name || profile?.phone || user?.phone || 'Cashier';
  const cashSales = useMemo(() => state.sales
    .filter(sale => sale.shiftId === activeShift?.id && sale.paymentMethod === 'cash' && sale.status === 'completed')
    .reduce((sum, sale) => sum + sale.total, 0), [state.sales, activeShift?.id]);
  const cashIn = movements.filter(movement => movement.type === 'in').reduce((sum, movement) => sum + movement.amount, 0);
  const cashOut = movements.filter(movement => movement.type === 'out').reduce((sum, movement) => sum + movement.amount, 0);
  const expectedCash = calculateExpectedTillCash(activeShift?.openingFloat || 0, cashSales, cashIn, cashOut);
  const money = (amount: number) => `${state.settings.currency} ${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const handleOpen = async (event: React.FormEvent) => {
    event.preventDefault();
    const amount = Number(openingFloat);
    if (!user || !Number.isFinite(amount) || amount < 0) {
      swalConfig.warning('Enter a valid opening cash float.');
      return;
    }
    setSaving(true);
    try {
      await cashierShiftsService.open(user.id, cashierName, amount);
      setOpeningFloat('');
      await refresh();
      swalConfig.success('Cashier shift opened.');
    } catch (error) {
      console.error('Unable to open shift:', error);
      swalConfig.error('Could not open shift. You may already have an open shift.');
    } finally {
      setSaving(false);
    }
  };

  const handleMovement = async (event: React.FormEvent) => {
    event.preventDefault();
    const amount = Number(movementAmount);
    if (!user || !activeShift || !Number.isFinite(amount) || amount <= 0 || !movementReason.trim()) {
      swalConfig.warning('Enter an amount and reason for this till movement.');
      return;
    }
    setSaving(true);
    try {
      await cashierShiftsService.addMovement(activeShift.id, user.id, movementType, amount, movementReason.trim());
      setMovementAmount('');
      setMovementReason('');
      await refresh();
      swalConfig.success(movementType === 'in' ? 'Cash added to the till.' : 'Cash withdrawal recorded.');
    } catch (error) {
      console.error('Unable to record till movement:', error);
      swalConfig.error('Could not record the till movement.');
    } finally {
      setSaving(false);
    }
  };

  const handleClose = async (event: React.FormEvent) => {
    event.preventDefault();
    const amount = Number(countedCash);
    if (!activeShift || !Number.isFinite(amount) || amount < 0) {
      swalConfig.warning('Enter the counted cash amount to close the shift.');
      return;
    }
    const confirmation = await swalConfig.confirm(
      'Close cashier shift?',
      `Expected cash is ${money(expectedCash)}. Save the physical count of ${money(amount)}?`,
      'Close Shift'
    );
    if (!confirmation.isConfirmed) return;
    setSaving(true);
    try {
      const closed = await cashierShiftsService.close(activeShift.id, amount);
      setCountedCash('');
      await refresh();
      const variance = closed.variance || 0;
      swalConfig.success(variance === 0
        ? 'Shift closed and balanced.'
        : `Shift closed. ${variance > 0 ? 'Over' : 'Short'} by ${money(Math.abs(variance))}.`);
    } catch (error) {
      console.error('Unable to close shift:', error);
      swalConfig.error('Could not close the shift. Refresh the page and try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-full space-y-6 bg-gray-50 p-4 lg:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 lg:text-3xl">Cashier shifts</h1>
          <p className="mt-1 text-gray-600">Open the till, record cash movements, and reconcile at close.</p>
        </div>
        <button onClick={() => void refresh()} className="btn btn-secondary btn-md" disabled={loading}>
          <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {loading ? (
        <div className="card p-10 text-center text-gray-500">Loading shifts…</div>
      ) : !activeShift ? (
        <form onSubmit={handleOpen} className="card max-w-2xl p-6 lg:p-8">
          <div className="mb-5 flex items-center gap-3">
            <div className="rounded-xl bg-amber-100 p-3"><Banknote className="h-6 w-6 text-amber-800" /></div>
            <div>
              <h2 className="text-xl font-bold text-gray-900">Start a shift</h2>
              <p className="text-sm text-gray-500">Cashier: {cashierName}</p>
            </div>
          </div>
          <label className="mb-2 block text-sm font-semibold text-gray-700">Opening float ({state.settings.currency})</label>
          <div className="flex flex-col gap-3 sm:flex-row">
            <input type="number" min="0" step="0.01" required value={openingFloat} onChange={event => setOpeningFloat(event.target.value)} className="input" placeholder="Cash placed in the till" />
            <button type="submit" disabled={saving} className="btn btn-primary btn-md min-w-40">
              <Plus className="mr-2 h-4 w-4" /> Open Shift
            </button>
          </div>
          <p className="mt-3 text-xs text-gray-500">POS checkout stays locked until a shift is open.</p>
        </form>
      ) : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
          <section className="card p-6 xl:col-span-2">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-green-100 px-3 py-1 text-sm font-semibold text-green-800">
                  <span className="h-2 w-2 rounded-full bg-green-600" /> Shift Open
                </div>
                <h2 className="text-xl font-bold text-gray-900">{activeShift.cashierName}</h2>
                <p className="text-sm text-gray-500">Started {format(activeShift.openedAt, 'MMM d, yyyy · h:mm a')}</p>
              </div>
              <div className="rounded-xl bg-amber-50 px-4 py-3 text-right">
                <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">Expected in till</p>
                <p className="text-xl font-bold text-amber-950">{money(expectedCash)}</p>
              </div>
            </div>

            <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Metric label="Opening float" value={money(activeShift.openingFloat)} />
              <Metric label="Cash sales" value={money(cashSales)} />
              <Metric label="Cash added" value={money(cashIn)} />
              <Metric label="Cash removed" value={money(cashOut)} />
            </div>

            <div className="mt-6 border-t border-gray-100 pt-5">
              <h3 className="mb-3 font-semibold text-gray-900">Till movements</h3>
              {movements.length === 0 ? (
                <p className="text-sm text-gray-500">No cash in or out recorded for this shift.</p>
              ) : (
                <div className="max-h-56 space-y-2 overflow-y-auto">
                  {movements.map(movement => (
                    <div key={movement.id} className="flex items-center justify-between rounded-xl bg-gray-50 px-3 py-2 text-sm">
                      <div className="flex min-w-0 items-center gap-2">
                        {movement.type === 'in' ? <ArrowDownCircle className="h-4 w-4 shrink-0 text-green-600" /> : <ArrowUpCircle className="h-4 w-4 shrink-0 text-orange-600" />}
                        <span className="truncate">{movement.reason}</span>
                      </div>
                      <span className="ml-3 font-semibold">{movement.type === 'in' ? '+' : '−'}{money(movement.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <form onSubmit={handleMovement} className="mt-5 grid grid-cols-1 gap-3 border-t border-gray-100 pt-5 md:grid-cols-4">
              <select aria-label="Cash movement type" value={movementType} onChange={event => setMovementType(event.target.value as 'in' | 'out')} className="select">
                <option value="in">Cash in</option>
                <option value="out">Cash out</option>
              </select>
              <input type="number" min="0.01" step="0.01" required value={movementAmount} onChange={event => setMovementAmount(event.target.value)} className="input" placeholder="Amount" />
              <input type="text" required value={movementReason} onChange={event => setMovementReason(event.target.value)} className="input md:col-span-2" placeholder="Reason (e.g. change float)" />
              <button type="submit" disabled={saving} className="btn btn-secondary btn-md md:col-span-4">Record movement</button>
            </form>
          </section>

          <form onSubmit={handleClose} className="card h-fit border-amber-200 p-6">
            <div className="mb-4 flex items-center gap-3">
              <div className="rounded-xl bg-amber-100 p-3"><Clock3 className="h-6 w-6 text-amber-800" /></div>
              <div>
                <h2 className="text-lg font-bold text-gray-900">Close and reconcile</h2>
                <p className="text-sm text-gray-500">Count the cash physically in the till.</p>
              </div>
            </div>
            <div className="mb-4 space-y-2 rounded-xl bg-gray-50 p-4 text-sm">
              <div className="flex justify-between"><span>Expected cash</span><strong>{money(expectedCash)}</strong></div>
              <div className="flex justify-between"><span>Cash sales</span><span>{money(cashSales)}</span></div>
              <div className="flex justify-between"><span>Cash in / out</span><span>{money(cashIn)} / {money(cashOut)}</span></div>
            </div>
            <label className="mb-2 block text-sm font-semibold text-gray-700">Counted cash ({state.settings.currency})</label>
            <input type="number" min="0" step="0.01" required value={countedCash} onChange={event => setCountedCash(event.target.value)} className="input" placeholder="Enter physical cash count" />
            {countedCash !== '' && Number.isFinite(Number(countedCash)) && (
              <div className={`mt-3 flex items-center gap-2 rounded-lg p-3 text-sm font-medium ${Number(countedCash) - expectedCash === 0 ? 'bg-green-50 text-green-800' : 'bg-orange-50 text-orange-800'}`}>
                {Number(countedCash) - expectedCash === 0 ? <CheckCircle className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
                {Number(countedCash) - expectedCash === 0 ? 'Till balances' : `Variance ${money(Number(countedCash) - expectedCash)}`}
              </div>
            )}
            <button type="submit" disabled={saving} className="btn btn-primary mt-5 w-full btn-md">Close Shift</button>
          </form>
        </div>
      )}

      <section className="card overflow-hidden">
        <div className="border-b border-gray-100 px-5 py-4">
          <h2 className="font-bold text-gray-900">{isManager ? 'Recent store shifts' : 'Your recent shifts'}</h2>
        </div>
        {recentShifts.length === 0 ? (
          <p className="p-5 text-sm text-gray-500">No shifts have been recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-100 text-sm">
              <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
                <tr><th className="px-5 py-3">Cashier</th><th className="px-5 py-3">Opened</th><th className="px-5 py-3">Status</th><th className="px-5 py-3 text-right">Expected</th><th className="px-5 py-3 text-right">Counted</th><th className="px-5 py-3 text-right">Variance</th></tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {recentShifts.map(shift => (
                  <tr key={shift.id}>
                    <td className="px-5 py-3 font-medium text-gray-900">{shift.cashierName}</td>
                    <td className="whitespace-nowrap px-5 py-3 text-gray-600">{format(shift.openedAt, 'MMM d, h:mm a')}</td>
                    <td className="px-5 py-3"><span className={`badge ${shift.status === 'open' ? 'badge-warning' : 'badge-success'}`}>{shift.status}</span></td>
                    <td className="px-5 py-3 text-right">{money(shift.expectedCash)}</td>
                    <td className="px-5 py-3 text-right">{shift.countedCash === undefined ? '—' : money(shift.countedCash)}</td>
                    <td className={`px-5 py-3 text-right font-semibold ${(shift.variance || 0) < 0 ? 'text-red-600' : (shift.variance || 0) > 0 ? 'text-orange-700' : 'text-gray-500'}`}>{shift.variance === undefined ? '—' : money(shift.variance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl border border-gray-100 p-3"><p className="text-xs text-gray-500">{label}</p><p className="mt-1 truncate font-bold text-gray-900">{value}</p></div>;
}
