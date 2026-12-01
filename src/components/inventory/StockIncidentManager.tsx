import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Clock3, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { format } from 'date-fns';
import { useApp } from '../../context/SupabaseAppContext';
import { productsService, stockIncidentsService } from '../../lib/services';
import { StockIncident, StockIncidentReason } from '../../types';
import { swalConfig } from '../../lib/sweetAlert';

function money(amount: number, currency: string) {
  return `${currency} ${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function StockIncidentManager() {
  const { state, dispatch } = useApp();
  const role = state.currentUser?.role;
  const isCashier = role === 'cashier';
  const isReviewer = role === 'manager' || role === 'admin';
  const [reports, setReports] = useState<StockIncident[]>([]);
  const [productId, setProductId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [reason, setReason] = useState<StockIncidentReason>('damaged');
  const [quantity, setQuantity] = useState('1');
  const [notes, setNotes] = useState('');
  const [reviewNote, setReviewNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const selectedProduct = state.products.find(product => product.id === productId);
  const batchOptions = selectedProduct?.batches || [];
  const selectedBatch = batchOptions.find(batch => batch.id === batchId);
  const quantityLimit = selectedBatch ? Math.min(selectedProduct?.stock || 0, selectedBatch.quantity) : selectedProduct?.stock || 0;

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setReports(await stockIncidentsService.getAll());
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load damaged and expired stock reports.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const pendingCount = useMemo(() => reports.filter(report => report.status === 'pending').length, [reports]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const amount = Number(quantity);
    if (!selectedProduct || !Number.isFinite(amount) || amount <= 0 || amount > quantityLimit) {
      swalConfig.warning('Choose a product and enter a quantity that is available in stock.');
      return;
    }
    if (!selectedProduct.isWeightBased && !Number.isInteger(amount)) {
      swalConfig.warning('Enter a whole number of units for this product.');
      return;
    }
    if (reason === 'expired' && batchOptions.length > 0 && !batchId) {
      swalConfig.warning('Choose the expired batch so the right stock can be reviewed.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      await stockIncidentsService.create({ productId, batchId: batchId || undefined, reason, quantity: amount, notes });
      setProductId('');
      setBatchId('');
      setReason('damaged');
      setQuantity('1');
      setNotes('');
      await refresh();
      swalConfig.success('Report submitted. Stock will change only after a manager or admin approves it.');
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Could not submit the stock report.');
    } finally {
      setSaving(false);
    }
  };

  const handleReview = async (report: StockIncident, approve: boolean) => {
    const confirmation = await swalConfig.confirm(
      approve ? 'Approve this stock write-off?' : 'Reject this report?',
      approve
        ? `Approving removes ${report.quantity} ${report.unit} from stock and records an inventory adjustment.`
        : `${report.quantity} ${report.unit} of ${report.productName} will remain in stock.`,
      approve ? 'Approve write-off' : 'Reject report',
    );
    if (!confirmation.isConfirmed) return;

    setSaving(true);
    setError('');
    try {
      await stockIncidentsService.review(report.id, approve, reviewNote);
      const products = await productsService.getAll();
      dispatch({ type: 'SET_PRODUCTS', payload: products });
      setReviewNote('');
      await refresh();
      swalConfig.success(approve ? 'Report approved and inventory updated.' : 'Report rejected. Inventory was not changed.');
    } catch (reviewError) {
      setError(reviewError instanceof Error ? reviewError.message : 'Could not review this report.');
    } finally {
      setSaving(false);
    }
  };

  const statusStyle = (status: StockIncident['status']) => status === 'approved'
    ? 'bg-emerald-50 text-emerald-800'
    : status === 'rejected' ? 'bg-rose-50 text-rose-800' : 'bg-amber-50 text-amber-800';

  return (
    <div className="min-h-full space-y-6 bg-gray-50 p-4 lg:p-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-amber-700">Inventory control</p>
          <h1 className="mt-1 text-2xl font-bold text-gray-950 lg:text-3xl">Damaged &amp; expired stock</h1>
          <p className="mt-1 text-sm text-gray-600">Cashiers report affected items. A manager or admin reviews each report before stock is written off.</p>
        </div>
        <button onClick={() => void refresh()} disabled={loading} className="btn btn-secondary btn-md"><RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Refresh</button>
      </header>

      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</p>}

      {isCashier && (
        <form onSubmit={event => void handleSubmit(event)} className="card space-y-4 p-5 lg:p-6">
          <div><h2 className="font-bold text-gray-950">Report a product</h2><p className="mt-1 text-xs text-gray-500">Submitting a report does not change stock. A manager or admin must review it.</p></div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium text-gray-700">Product
              <select required value={productId} onChange={event => { setProductId(event.target.value); setBatchId(''); }} className="input mt-1.5 w-full">
                <option value="">Select a product</option>
                {state.products.filter(product => product.active && product.stock > 0).map(product => <option key={product.id} value={product.id}>{product.name} · {product.stock} {product.unit || 'units'} available</option>)}
              </select>
            </label>
            <label className="text-sm font-medium text-gray-700">Report type
              <select value={reason} onChange={event => setReason(event.target.value as StockIncidentReason)} className="input mt-1.5 w-full"><option value="damaged">Damaged</option><option value="expired">Expired</option></select>
            </label>
            {batchOptions.length > 0 && (
              <label className="text-sm font-medium text-gray-700">Product batch {reason === 'expired' ? '(required)' : '(optional)'}
                <select value={batchId} onChange={event => setBatchId(event.target.value)} className="input mt-1.5 w-full">
                  <option value="">{reason === 'expired' ? 'Choose expired batch' : 'No specific batch'}</option>
                  {batchOptions.map(batch => <option key={batch.id} value={batch.id}>{batch.batchNumber} · {batch.quantity} available{batch.expiryDate ? ` · expires ${format(batch.expiryDate, 'MMM d, yyyy')}` : ''}</option>)}
                </select>
              </label>
            )}
            <label className="text-sm font-medium text-gray-700">Quantity
              <input required type="number" min={selectedProduct?.isWeightBased ? '0.001' : '1'} max={quantityLimit || undefined} step={selectedProduct?.isWeightBased ? '0.001' : '1'} value={quantity} onChange={event => setQuantity(event.target.value)} className="input mt-1.5 w-full" />
            </label>
            <label className="text-sm font-medium text-gray-700 sm:col-span-2">Notes <span className="font-normal text-gray-400">(optional)</span>
              <textarea value={notes} onChange={event => setNotes(event.target.value)} maxLength={500} rows={3} className="input mt-1.5 w-full" placeholder="Describe the damage or expiry issue" />
            </label>
          </div>
          {selectedProduct && <p className="text-xs text-gray-500">Current stock: {selectedProduct.stock} {selectedProduct.unit || 'units'} · Estimated value affected: {money((Number(quantity) || 0) * selectedProduct.cost, state.settings.currency)}</p>}
          <button disabled={saving || !selectedProduct} className="btn btn-primary btn-md disabled:opacity-50"><AlertTriangle className="mr-2 h-4 w-4" />{saving ? 'Submitting…' : 'Submit report'}</button>
        </form>
      )}

      {isReviewer && (
        <section className="grid gap-4 sm:grid-cols-3">
          <Summary label="Waiting for review" value={String(pendingCount)} icon={<Clock3 className="h-5 w-5" />} />
          <Summary label="Approved write-offs" value={String(reports.filter(report => report.status === 'approved').length)} icon={<Check className="h-5 w-5" />} />
          <Summary label="Rejected reports" value={String(reports.filter(report => report.status === 'rejected').length)} icon={<ShieldCheck className="h-5 w-5" />} />
        </section>
      )}

      {isReviewer && <label className="block max-w-xl text-sm font-medium text-gray-700">Review note <span className="font-normal text-gray-400">(optional, applies to the next review)</span><input value={reviewNote} onChange={event => setReviewNote(event.target.value)} maxLength={300} className="input mt-1.5 w-full" placeholder="Reason for approval or rejection" /></label>}

      <section className="card overflow-hidden">
        <div className="border-b border-gray-100 px-5 py-4"><h2 className="font-bold text-gray-950">{isReviewer ? 'Business reports' : 'My reports'}</h2><p className="mt-1 text-xs text-gray-500">{isReviewer ? 'Approved write-offs create an inventory movement and reduce the product and selected batch stock.' : 'Your reports stay listed here so you can track the review result.'}</p></div>
        {loading ? <div className="p-10 text-center text-sm text-gray-500">Loading stock reports…</div> : reports.length === 0 ? <div className="p-10 text-center text-sm text-gray-500">No damaged or expired stock reports yet.</div> : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-100 text-sm">
              <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500"><tr><th className="px-5 py-3">Product / reporter</th><th className="px-5 py-3">Reason</th><th className="px-5 py-3 text-right">Quantity</th><th className="px-5 py-3">Submitted</th><th className="px-5 py-3">Status</th>{isReviewer && <th className="px-5 py-3 text-right">Review</th>}</tr></thead>
              <tbody className="divide-y divide-gray-100">
                {reports.map(report => (
                  <tr key={report.id}>
                    <td className="px-5 py-4"><p className="font-semibold text-gray-900">{report.productName}</p><p className="mt-0.5 text-xs text-gray-500">{report.productSku}{report.batchNumber ? ` · Batch ${report.batchNumber}` : ''}{isReviewer ? ` · ${report.reportedByName}` : ''}</p>{report.notes && <p className="mt-1 max-w-sm text-xs text-gray-500">{report.notes}</p>}{report.reviewNote && <p className="mt-1 max-w-sm text-xs text-gray-500">Review: {report.reviewNote}</p>}</td>
                    <td className="px-5 py-4 capitalize text-gray-700">{report.reason}</td>
                    <td className="px-5 py-4 text-right tabular-nums"><p className="font-semibold">{report.quantity} {report.unit}</p><p className="mt-0.5 text-xs text-gray-500">{money(report.costPrice * report.quantity, state.settings.currency)}</p></td>
                    <td className="whitespace-nowrap px-5 py-4 text-gray-600">{format(report.createdAt, 'MMM d, yyyy · h:mm a')}</td>
                    <td className="px-5 py-4"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${statusStyle(report.status)}`}>{report.status}</span></td>
                    {isReviewer && <td className="px-5 py-4 text-right">{report.status === 'pending' ? <div className="flex justify-end gap-2"><button disabled={saving} onClick={() => void handleReview(report, true)} title="Approve and adjust stock" aria-label={`Approve write-off for ${report.productName}`} className="rounded-lg bg-emerald-50 p-2 text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"><Check className="h-4 w-4" /></button><button disabled={saving} onClick={() => void handleReview(report, false)} title="Reject report" aria-label={`Reject report for ${report.productName}`} className="rounded-lg bg-rose-50 p-2 text-rose-800 hover:bg-rose-100 disabled:opacity-50"><X className="h-4 w-4" /></button></div> : <span className="text-xs text-gray-400">Reviewed</span>}</td>}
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

function Summary({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return <div className="card flex items-center justify-between p-4"><div><p className="text-xs font-medium text-gray-500">{label}</p><p className="mt-1 text-2xl font-bold text-gray-900">{value}</p></div><span className="rounded-xl bg-amber-50 p-3 text-amber-800">{icon}</span></div>;
}
