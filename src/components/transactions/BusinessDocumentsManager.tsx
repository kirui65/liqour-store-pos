import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { FileText, Plus, Printer, RefreshCw, Trash2 } from 'lucide-react';
import { format } from 'date-fns';
import { useApp } from '../../context/SupabaseAppContext';
import { businessDocumentsService } from '../../lib/services';
import { BusinessDocument, BusinessDocumentLine, BusinessDocumentStatus, BusinessDocumentType } from '../../types';
import { swalConfig } from '../../lib/sweetAlert';

type DraftLine = { productId: string; quantity: string; unitPrice: string };
const emptyLine: DraftLine = { productId: '', quantity: '1', unitPrice: '' };

function money(amount: number, currency: string) {
  return `${currency} ${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function localDateInput() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(new Date());
}

export function BusinessDocumentsManager() {
  const { state } = useApp();
  const [documents, setDocuments] = useState<BusinessDocument[]>([]);
  const [documentType, setDocumentType] = useState<BusinessDocumentType>('invoice');
  const [customerId, setCustomerId] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([{ ...emptyLine }]);
  const [status, setStatus] = useState<BusinessDocumentStatus>('issued');
  const [dueDate, setDueDate] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [notes, setNotes] = useState('');
  const [printDocument, setPrintDocument] = useState<BusinessDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const customer = state.customers.find(entry => entry.id === customerId);
  const productById = useMemo(() => new Map(state.products.map(product => [product.id, product])), [state.products]);
  const preparedLines = lines.flatMap(line => {
    const product = productById.get(line.productId);
    const quantity = Number(line.quantity);
    const unitPrice = Number(line.unitPrice);
    if (!product || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(unitPrice) || unitPrice < 0) return [];
    const lineTotal = quantity * unitPrice;
    return [{
      productId: product.id,
      productName: product.name,
      productSku: product.sku,
      quantity,
      unitPrice,
      taxable: product.taxable,
      lineTotal,
    } satisfies BusinessDocumentLine];
  });
  const subtotal = preparedLines.reduce((sum, line) => sum + line.lineTotal, 0);
  const taxableSubtotal = preparedLines.reduce((sum, line) => sum + (line.taxable ? line.lineTotal : 0), 0);
  const taxAmount = taxableSubtotal * (state.settings.taxRate / 100);
  const total = subtotal + taxAmount;

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setDocuments(await businessDocumentsService.getAll());
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load business documents.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const updateLine = (index: number, changes: Partial<DraftLine>) => {
    setLines(current => current.map((line, lineIndex) => lineIndex === index ? { ...line, ...changes } : line));
  };

  const selectProduct = (index: number, id: string) => {
    const product = productById.get(id);
    updateLine(index, { productId: id, unitPrice: product ? String(product.price) : '' });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!customer || preparedLines.length !== lines.length) {
      swalConfig.warning('Choose a customer and enter a valid product, quantity, and unit price for each line.');
      return;
    }
    if (documentType === 'invoice' && dueDate && dueDate < localDateInput()) {
      swalConfig.warning('Invoice due date cannot be in the past.');
      return;
    }
    if (documentType === 'quotation' && validUntil && validUntil < localDateInput()) {
      swalConfig.warning('Quotation expiry date cannot be in the past.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      await businessDocumentsService.create({
        documentType,
        status,
        customerId: customer.id,
        customerName: customer.name,
        customerEmail: customer.email,
        customerPhone: customer.phone,
        lines: preparedLines,
        subtotal,
        taxAmount,
        total,
        currency: state.settings.currency,
        notes: notes.trim(),
        dueDate: documentType === 'invoice' ? dueDate || undefined : undefined,
        validUntil: documentType === 'quotation' ? validUntil || undefined : undefined,
      });
      setCustomerId('');
      setLines([{ ...emptyLine }]);
      setStatus('issued');
      setDueDate('');
      setValidUntil('');
      setNotes('');
      await refresh();
      swalConfig.success(`${documentType === 'invoice' ? 'Invoice' : 'Quotation'} created and saved.`);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Could not create this document.');
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (document: BusinessDocument, nextStatus: BusinessDocumentStatus) => {
    try {
      await businessDocumentsService.updateStatus(document.id, nextStatus);
      await refresh();
    } catch (statusError) {
      setError(statusError instanceof Error ? statusError.message : 'Could not update document status.');
    }
  };

  const print = (document: BusinessDocument) => {
    setPrintDocument(document);
    window.setTimeout(() => window.print(), 100);
  };

  const statusClass = (value: BusinessDocumentStatus) => value === 'issued' || value === 'accepted'
    ? 'bg-emerald-50 text-emerald-800'
    : value === 'void' || value === 'declined' ? 'bg-rose-50 text-rose-800' : 'bg-amber-50 text-amber-800';

  return (
    <div className="min-h-full space-y-6 bg-gray-50 p-4 lg:p-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-amber-700">Business documents</p>
          <h1 className="mt-1 text-2xl font-bold text-gray-950 lg:text-3xl">Invoices &amp; quotations</h1>
          <p className="mt-1 text-sm text-gray-600">Create, save, track, and print customer documents.</p>
        </div>
        <button onClick={() => void refresh()} disabled={loading} className="btn btn-secondary btn-md"><RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Refresh</button>
      </header>

      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</p>}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(320px,0.75fr)]">
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between gap-4 border-b border-gray-100 p-5"><div><h2 className="font-bold text-gray-950">Saved documents</h2><p className="mt-1 text-xs text-gray-500">{documents.length} invoices and quotations</p></div><FileText className="h-5 w-5 text-amber-700" /></div>
          {loading ? <div className="p-10 text-center text-sm text-gray-500">Loading documents…</div> : documents.length === 0 ? <div className="p-10 text-center text-sm text-gray-500">No business documents yet.</div> : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-100 text-sm">
                <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500"><tr><th className="px-4 py-3">Document</th><th className="px-4 py-3">Customer</th><th className="px-4 py-3 text-right">Total</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Actions</th></tr></thead>
                <tbody className="divide-y divide-gray-100">
                  {documents.map(document => (
                    <tr key={document.id}>
                      <td className="whitespace-nowrap px-4 py-4"><p className="font-semibold text-gray-900">{document.documentNumber}</p><p className="mt-0.5 text-xs capitalize text-gray-500">{document.documentType} · {format(document.issueDate, 'MMM d, yyyy')}</p></td>
                      <td className="px-4 py-4 text-gray-700">{document.customerName}</td>
                      <td className="whitespace-nowrap px-4 py-4 text-right font-semibold">{money(document.total, document.currency)}</td>
                      <td className="px-4 py-4"><select aria-label={`Status for ${document.documentNumber}`} value={document.status} onChange={event => void changeStatus(document, event.target.value as BusinessDocumentStatus)} className={`rounded-full border-0 px-2.5 py-1 text-xs font-semibold capitalize ${statusClass(document.status)}`}><option value="draft">Draft</option><option value="issued">Issued</option>{document.documentType === 'quotation' && <><option value="accepted">Accepted</option><option value="declined">Declined</option></>}<option value="void">Void</option></select></td>
                      <td className="whitespace-nowrap px-4 py-4 text-right"><button onClick={() => print(document)} className="rounded-lg p-2 text-amber-800 hover:bg-amber-50" title="Print document" aria-label={`Print ${document.documentNumber}`}><Printer className="h-4 w-4" /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <form onSubmit={event => void handleSubmit(event)} className="card space-y-4 p-5 lg:p-6">
          <div><h2 className="font-bold text-gray-950">Create a document</h2><p className="mt-1 text-xs text-gray-500">Documents are separate from completed POS sales.</p></div>
          <label className="block text-sm font-medium text-gray-700">Document type
            <select value={documentType} onChange={event => { setDocumentType(event.target.value as BusinessDocumentType); setStatus('issued'); }} className="input mt-1.5 w-full"><option value="invoice">Invoice</option><option value="quotation">Quotation</option></select>
          </label>
          <label className="block text-sm font-medium text-gray-700">Customer
            <select required value={customerId} onChange={event => setCustomerId(event.target.value)} className="input mt-1.5 w-full"><option value="">Select a customer</option>{state.customers.map(entry => <option key={entry.id} value={entry.id}>{entry.name}{entry.phone ? ` · ${entry.phone}` : ''}</option>)}</select>
          </label>

          <div className="space-y-3">
            {lines.map((line, index) => (
              <div key={index} className="rounded-xl border border-gray-100 bg-gray-50 p-3">
                <label className="block text-xs font-semibold text-gray-600">Product
                  <select required value={line.productId} onChange={event => selectProduct(index, event.target.value)} className="input mt-1 w-full bg-white"><option value="">Select product</option>{state.products.filter(product => product.active).map(product => <option key={product.id} value={product.id}>{product.name} · {product.sku}</option>)}</select>
                </label>
                <div className="mt-2 grid grid-cols-[1fr_1fr_auto] items-end gap-2">
                  <label className="text-xs font-semibold text-gray-600">Qty<input required type="number" min="0.001" step={productById.get(line.productId)?.isWeightBased ? '0.001' : '1'} value={line.quantity} onChange={event => updateLine(index, { quantity: event.target.value })} className="input mt-1 w-full bg-white" /></label>
                  <label className="text-xs font-semibold text-gray-600">Unit price<input required type="number" min="0" step="0.01" value={line.unitPrice} onChange={event => updateLine(index, { unitPrice: event.target.value })} className="input mt-1 w-full bg-white" /></label>
                  <button type="button" disabled={lines.length === 1} onClick={() => setLines(current => current.filter((_, lineIndex) => lineIndex !== index))} className="mb-1 rounded-lg p-2 text-rose-700 hover:bg-rose-50 disabled:opacity-30" aria-label="Remove line"><Trash2 className="h-4 w-4" /></button>
                </div>
              </div>
            ))}
            <button type="button" onClick={() => setLines(current => [...current, { ...emptyLine }])} className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-semibold text-amber-800 hover:bg-amber-50"><Plus className="h-4 w-4" />Add line</button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm font-medium text-gray-700">Status<select value={status} onChange={event => setStatus(event.target.value as BusinessDocumentStatus)} className="input mt-1.5 w-full"><option value="draft">Draft</option><option value="issued">Issue now</option></select></label>
            {documentType === 'invoice' ? <label className="text-sm font-medium text-gray-700">Due date<input type="date" value={dueDate} onChange={event => setDueDate(event.target.value)} className="input mt-1.5 w-full" /></label> : <label className="text-sm font-medium text-gray-700">Valid until<input type="date" value={validUntil} onChange={event => setValidUntil(event.target.value)} className="input mt-1.5 w-full" /></label>}
          </div>
          <label className="block text-sm font-medium text-gray-700">Notes <span className="font-normal text-gray-400">(optional)</span><textarea rows={2} maxLength={1000} value={notes} onChange={event => setNotes(event.target.value)} className="input mt-1.5 w-full" /></label>

          <div className="rounded-xl bg-gray-50 p-4 text-sm"><div className="flex justify-between text-gray-600"><span>Subtotal</span><span>{money(subtotal, state.settings.currency)}</span></div><div className="mt-2 flex justify-between text-gray-600"><span>Tax ({state.settings.taxRate}%)</span><span>{money(taxAmount, state.settings.currency)}</span></div><div className="mt-3 flex justify-between border-t border-gray-200 pt-3 font-bold text-gray-950"><span>Total</span><span>{money(total, state.settings.currency)}</span></div></div>
          <button disabled={saving || !customerId || preparedLines.length !== lines.length} className="btn btn-primary btn-md w-full disabled:opacity-50"><Plus className="mr-2 h-4 w-4" />{saving ? 'Saving…' : `Create ${documentType}`}</button>
          <p className="text-xs leading-5 text-gray-500">Creating a document does not collect payment or reduce inventory. Complete the sale through POS when payment is taken.</p>
        </form>
      </div>

      {printDocument && <PrintDocument document={printDocument} settings={state.settings} onClose={() => setPrintDocument(null)} />}
    </div>
  );
}

function PrintDocument({ document, settings, onClose }: { document: BusinessDocument; settings: ReturnType<typeof useApp>['state']['settings']; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[100] overflow-y-auto bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-label={`Print ${document.documentType}`}>
      <style>{`@media print { body * { visibility: hidden !important; } #business-document-print, #business-document-print * { visibility: visible !important; } #business-document-print { position: absolute !important; inset: 0 !important; width: 100% !important; max-width: none !important; border: 0 !important; box-shadow: none !important; } .document-print-controls { display: none !important; } }`}</style>
      <div className="mx-auto max-w-3xl rounded-2xl bg-white p-6 shadow-2xl print:rounded-none print:p-10" id="business-document-print">
        <div className="document-print-controls mb-5 flex justify-end gap-2"><button onClick={() => window.print()} className="btn btn-primary btn-md"><Printer className="mr-2 h-4 w-4" />Print</button><button onClick={onClose} className="btn btn-secondary btn-md">Close</button></div>
        <div className="flex flex-wrap justify-between gap-6 border-b border-gray-200 pb-6">
          <div><p className="text-xs font-bold uppercase tracking-[0.15em] text-amber-800">{settings.storeName}</p><p className="mt-2 whitespace-pre-line text-sm text-gray-600">{settings.storeAddress}</p><p className="mt-1 text-sm text-gray-600">{settings.storePhone}</p><p className="text-sm text-gray-600">{settings.storeEmail}</p></div>
          <div className="text-right"><h1 className="text-3xl font-bold uppercase text-gray-950">{document.documentType}</h1><p className="mt-2 text-sm font-semibold text-gray-700">{document.documentNumber}</p><p className="mt-1 text-sm text-gray-600">Date: {format(document.issueDate, 'MMM d, yyyy')}</p>{document.dueDate && <p className="text-sm text-gray-600">Due: {format(document.dueDate, 'MMM d, yyyy')}</p>}{document.validUntil && <p className="text-sm text-gray-600">Valid until: {format(document.validUntil, 'MMM d, yyyy')}</p>}</div>
        </div>
        <div className="py-6"><p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Bill to</p><p className="mt-1 font-bold text-gray-950">{document.customerName}</p>{document.customerEmail && <p className="text-sm text-gray-600">{document.customerEmail}</p>}{document.customerPhone && <p className="text-sm text-gray-600">{document.customerPhone}</p>}</div>
        <table className="w-full border-collapse text-sm"><thead><tr className="border-y border-gray-200 text-left text-xs uppercase text-gray-500"><th className="py-3">Item</th><th className="py-3 text-right">Qty</th><th className="py-3 text-right">Unit price</th><th className="py-3 text-right">Amount</th></tr></thead><tbody>{document.lines.map((line, index) => <tr key={`${line.productId}-${index}`} className="border-b border-gray-100"><td className="py-3"><p className="font-semibold text-gray-900">{line.productName}</p><p className="text-xs text-gray-500">{line.productSku}</p></td><td className="py-3 text-right">{line.quantity}</td><td className="py-3 text-right">{money(line.unitPrice, document.currency)}</td><td className="py-3 text-right">{money(line.lineTotal, document.currency)}</td></tr>)}</tbody></table>
        <div className="ml-auto mt-6 w-full max-w-xs space-y-2 text-sm"><div className="flex justify-between text-gray-600"><span>Subtotal</span><span>{money(document.subtotal, document.currency)}</span></div><div className="flex justify-between text-gray-600"><span>Tax</span><span>{money(document.taxAmount, document.currency)}</span></div><div className="flex justify-between border-t border-gray-200 pt-3 text-base font-bold text-gray-950"><span>Total</span><span>{money(document.total, document.currency)}</span></div></div>
        {document.notes && <div className="mt-8 border-t border-gray-200 pt-4"><p className="text-xs font-semibold uppercase text-gray-500">Notes</p><p className="mt-1 whitespace-pre-line text-sm text-gray-700">{document.notes}</p></div>}
        <p className="mt-12 border-t border-gray-100 pt-4 text-center text-xs text-gray-400">{document.documentType === 'quotation' ? 'This quotation is valid until the date shown above.' : 'Thank you for your business.'}</p>
      </div>
    </div>
  );
}
