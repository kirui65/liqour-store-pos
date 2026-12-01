import { useCallback, useEffect, useState } from 'react';
import { ClipboardList, Edit3, Plus, RefreshCw, Truck, PackageCheck } from 'lucide-react';
import { useApp } from '../../context/SupabaseAppContext';
import { useAuth } from '../../context/AuthContext';
import { productsService, purchaseOrdersService, suppliersService } from '../../lib/services';
import { PurchaseOrder, Supplier } from '../../types';
import { swalConfig } from '../../lib/sweetAlert';

type SupplierForm = {
  name: string;
  email: string;
  phone: string;
  address: string;
  paymentTerms: string;
};

type OrderLineForm = { productId: string; quantity: string; unitCost: string };
const emptySupplierForm: SupplierForm = { name: '', email: '', phone: '', address: '', paymentTerms: '' };
const emptyOrderLine: OrderLineForm = { productId: '', quantity: '1', unitCost: '' };

export function PurchasingManager() {
  const { state, dispatch } = useApp();
  const { user } = useAuth();
  const [tab, setTab] = useState<'orders' | 'suppliers'>('orders');
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [supplierForm, setSupplierForm] = useState<SupplierForm>(emptySupplierForm);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [supplierId, setSupplierId] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [orderLines, setOrderLines] = useState<OrderLineForm[]>([{ ...emptyOrderLine }]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [nextSuppliers, nextOrders] = await Promise.all([
        suppliersService.getAll(),
        purchaseOrdersService.getAll()
      ]);
      setSuppliers(nextSuppliers);
      setOrders(nextOrders);
    } catch (error) {
      console.error('Unable to load purchasing data:', error);
      swalConfig.error('Could not load suppliers and purchase orders. Check the database migration and try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const lineTotal = (line: OrderLineForm) => (Number(line.quantity) || 0) * (Number(line.unitCost) || 0);
  const orderTotal = orderLines.reduce((sum, line) => sum + lineTotal(line), 0);
  const money = (amount: number) => `${state.settings.currency} ${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const handleSupplierSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!supplierForm.name.trim()) {
      swalConfig.warning('Enter a supplier name.');
      return;
    }
    setSaving(true);
    try {
      if (editingSupplier) {
        await suppliersService.update(editingSupplier.id, { ...supplierForm, name: supplierForm.name.trim() });
        swalConfig.success('Supplier updated.');
      } else {
        await suppliersService.create({ ...supplierForm, name: supplierForm.name.trim(), rating: 0 });
        swalConfig.success('Supplier added.');
      }
      setSupplierForm(emptySupplierForm);
      setEditingSupplier(null);
      await refresh();
    } catch (error) {
      console.error('Unable to save supplier:', error);
      swalConfig.error('Could not save this supplier.');
    } finally {
      setSaving(false);
    }
  };

  const editSupplier = (supplier: Supplier) => {
    setEditingSupplier(supplier);
    setSupplierForm({
      name: supplier.name,
      email: supplier.email,
      phone: supplier.phone,
      address: supplier.address,
      paymentTerms: supplier.paymentTerms
    });
    document.querySelector('main')?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const updateOrderLine = (index: number, changes: Partial<OrderLineForm>) => {
    setOrderLines(current => current.map((line, lineIndex) => lineIndex === index ? { ...line, ...changes } : line));
  };

  const selectOrderProduct = (index: number, productId: string) => {
    const product = state.products.find(entry => entry.id === productId);
    updateOrderLine(index, { productId, unitCost: product ? String(product.cost || 0) : '' });
  };

  const handleCreateOrder = async (event: React.FormEvent) => {
    event.preventDefault();
    const items = orderLines.map(line => ({
      productId: line.productId,
      quantity: Number(line.quantity),
      unitCost: Number(line.unitCost)
    }));
    if (!supplierId || items.length === 0 || items.some(item => !item.productId || !Number.isInteger(item.quantity) || item.quantity <= 0 || !Number.isFinite(item.unitCost) || item.unitCost < 0)) {
      swalConfig.warning('Choose a supplier and enter a product, quantity, and valid unit cost for every line.');
      return;
    }
    if (!user) return;
    setSaving(true);
    try {
      await purchaseOrdersService.create(supplierId, orderNotes.trim(), items, user.id);
      setSupplierId('');
      setOrderNotes('');
      setOrderLines([{ ...emptyOrderLine }]);
      await refresh();
      swalConfig.success('Purchase order created. Receive it when the delivery arrives.');
    } catch (error) {
      console.error('Unable to create purchase order:', error);
      swalConfig.error('Could not create purchase order.');
    } finally {
      setSaving(false);
    }
  };

  const receiveOrder = async (order: PurchaseOrder) => {
    const result = await swalConfig.confirm(
      'Receive this delivery?',
      `This will add the ordered quantities to inventory and update average cost for ${order.orderNumber}.`,
      'Receive Stock'
    );
    if (!result.isConfirmed) return;
    setSaving(true);
    try {
      await purchaseOrdersService.receive(order.id);
      const updatedProducts = await productsService.getAll();
      dispatch({ type: 'SET_PRODUCTS', payload: updatedProducts });
      await refresh();
      swalConfig.success('Stock received and inventory updated.');
    } catch (error) {
      console.error('Unable to receive purchase order:', error);
      swalConfig.error('Could not receive this order. It may already be received.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-full space-y-6 bg-gray-50 p-4 lg:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 lg:text-3xl">Purchasing & suppliers</h1>
          <p className="mt-1 text-gray-600">Build purchase orders, record suppliers, and receive stock into inventory.</p>
        </div>
        <button onClick={() => void refresh()} disabled={loading} className="btn btn-secondary btn-md">
          <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      <div role="group" aria-label="Purchasing sections" className="flex gap-2 border-b border-gray-200">
        <button type="button" aria-pressed={tab === 'orders'} onClick={() => setTab('orders')} className={`border-b-2 px-4 py-3 text-sm font-semibold ${tab === 'orders' ? 'border-amber-700 text-amber-900' : 'border-transparent text-gray-500'}`}>
          <ClipboardList className="mr-2 inline h-4 w-4" /> Purchase orders
        </button>
        <button type="button" aria-pressed={tab === 'suppliers'} onClick={() => setTab('suppliers')} className={`border-b-2 px-4 py-3 text-sm font-semibold ${tab === 'suppliers' ? 'border-amber-700 text-amber-900' : 'border-transparent text-gray-500'}`}>
          <Truck className="mr-2 inline h-4 w-4" /> Suppliers ({suppliers.length})
        </button>
      </div>

      {tab === 'orders' ? (
        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-5">
          <form onSubmit={handleCreateOrder} className="card space-y-4 p-5 xl:col-span-2">
            <div className="flex items-center gap-3">
              <div className="rounded-xl bg-amber-100 p-3"><Plus className="h-5 w-5 text-amber-800" /></div>
              <div><h2 className="font-bold text-gray-900">New purchase order</h2><p className="text-xs text-gray-500">Receiving stock updates on-hand quantities.</p></div>
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium text-gray-700">Supplier *</label>
              <select required value={supplierId} onChange={event => setSupplierId(event.target.value)} className="select">
                <option value="">Select supplier</option>
                {suppliers.map(supplier => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
              </select>
              {suppliers.length === 0 && <button type="button" onClick={() => setTab('suppliers')} className="mt-2 text-sm font-semibold text-amber-800">Add a supplier first →</button>}
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between"><h3 className="text-sm font-semibold text-gray-800">Order lines</h3><span className="text-xs text-gray-500">{orderLines.length} item{orderLines.length === 1 ? '' : 's'}</span></div>
              {orderLines.map((line, index) => (
                <div key={index} className="rounded-xl border border-gray-200 p-3">
                  <div className="mb-3 flex items-center justify-between"><span className="text-xs font-semibold uppercase tracking-wide text-gray-500">Item {index + 1}</span>{orderLines.length > 1 && <button type="button" onClick={() => setOrderLines(lines => lines.filter((_, i) => i !== index))} className="text-xs font-medium text-red-600">Remove</button>}</div>
                  <select required value={line.productId} onChange={event => selectOrderProduct(index, event.target.value)} className="select mb-3">
                    <option value="">Select product</option>
                    {state.products.filter(product => product.active).map(product => <option key={product.id} value={product.id}>{product.name} · {product.sku}</option>)}
                  </select>
                  <div className="grid grid-cols-2 gap-2">
                    <div><label className="mb-1 block text-xs text-gray-500">Quantity</label><input type="number" min="1" step="1" required value={line.quantity} onChange={event => updateOrderLine(index, { quantity: event.target.value })} className="input" /></div>
                    <div><label className="mb-1 block text-xs text-gray-500">Unit cost ({state.settings.currency})</label><input type="number" min="0" step="0.01" required value={line.unitCost} onChange={event => updateOrderLine(index, { unitCost: event.target.value })} className="input" /></div>
                  </div>
                  <p className="mt-2 text-right text-xs text-gray-500">Line total: <strong>{money(lineTotal(line))}</strong></p>
                </div>
              ))}
              <button type="button" onClick={() => setOrderLines(lines => [...lines, { ...emptyOrderLine }])} className="btn btn-secondary btn-md w-full">Add another product</button>
            </div>

            <div><label className="mb-1.5 block text-sm font-medium text-gray-700">Notes</label><textarea value={orderNotes} onChange={event => setOrderNotes(event.target.value)} className="textarea" rows={2} placeholder="Supplier reference or delivery notes" /></div>
            <div className="flex items-center justify-between border-t border-gray-100 pt-4"><span className="font-semibold text-gray-700">Order total</span><span className="text-lg font-bold text-gray-900">{money(orderTotal)}</span></div>
            <button type="submit" disabled={saving || suppliers.length === 0 || state.products.length === 0} className="btn btn-primary btn-md w-full">Create open order</button>
          </form>

          <section className="space-y-4 xl:col-span-3">
            <div className="flex items-center justify-between"><h2 className="text-lg font-bold text-gray-900">Purchase orders</h2><span className="text-sm text-gray-500">{orders.length} total</span></div>
            {loading ? <div className="card p-8 text-center text-gray-500">Loading orders…</div> : orders.length === 0 ? (
              <div className="card p-10 text-center"><ClipboardList className="mx-auto mb-3 h-10 w-10 text-gray-300" /><p className="font-semibold text-gray-700">No purchase orders yet</p><p className="mt-1 text-sm text-gray-500">Create an order when you place your next supplier delivery.</p></div>
            ) : orders.map(order => (
              <article key={order.id} className="card p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div><div className="flex items-center gap-2"><h3 className="font-bold text-gray-900">{order.orderNumber}</h3><span className={`badge ${order.status === 'received' ? 'badge-success' : order.status === 'open' ? 'badge-warning' : 'badge-info'}`}>{order.status}</span></div><p className="mt-1 text-sm text-gray-600">{order.supplierName || 'Supplier'} · {order.createdAt.toLocaleDateString()}</p></div>
                  <div className="text-right"><p className="font-bold text-gray-900">{money(order.totalCost)}</p>{order.receivedAt && <p className="text-xs text-gray-500">Received {order.receivedAt.toLocaleDateString()}</p>}</div>
                </div>
                <div className="mt-4 space-y-1.5 border-t border-gray-100 pt-3">
                  {order.items.map(item => {
                    const product = state.products.find(entry => entry.id === item.productId);
                    return <div key={item.id || item.productId} className="flex justify-between gap-4 text-sm"><span className="truncate text-gray-700">{product?.name || 'Product'} <span className="text-gray-400">× {item.quantity}</span></span><span className="whitespace-nowrap text-gray-600">{money(item.lineTotal)}</span></div>;
                  })}
                </div>
                {order.notes && <p className="mt-3 text-xs text-gray-500">{order.notes}</p>}
                {order.status === 'open' && <button onClick={() => void receiveOrder(order)} disabled={saving} className="btn btn-primary btn-md mt-4"><PackageCheck className="mr-2 h-4 w-4" /> Receive delivery</button>}
              </article>
            ))}
          </section>
        </div>
      ) : (
        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-3">
          <form onSubmit={handleSupplierSubmit} className="card space-y-4 p-5">
            <div className="flex items-center gap-3"><div className="rounded-xl bg-amber-100 p-3"><Truck className="h-5 w-5 text-amber-800" /></div><div><h2 className="font-bold text-gray-900">{editingSupplier ? 'Edit supplier' : 'Add supplier'}</h2><p className="text-xs text-gray-500">Keep supplier contacts and terms together.</p></div></div>
            <div><label className="mb-1.5 block text-sm font-medium text-gray-700">Supplier name *</label><input required value={supplierForm.name} onChange={event => setSupplierForm(form => ({ ...form, name: event.target.value }))} className="input" placeholder="Supplier or distributor" /></div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><div><label className="mb-1.5 block text-sm font-medium text-gray-700">Phone</label><input value={supplierForm.phone} onChange={event => setSupplierForm(form => ({ ...form, phone: event.target.value }))} className="input" /></div><div><label className="mb-1.5 block text-sm font-medium text-gray-700">Email</label><input type="email" value={supplierForm.email} onChange={event => setSupplierForm(form => ({ ...form, email: event.target.value }))} className="input" /></div></div>
            <div><label className="mb-1.5 block text-sm font-medium text-gray-700">Address</label><input value={supplierForm.address} onChange={event => setSupplierForm(form => ({ ...form, address: event.target.value }))} className="input" /></div>
            <div><label className="mb-1.5 block text-sm font-medium text-gray-700">Payment terms</label><input value={supplierForm.paymentTerms} onChange={event => setSupplierForm(form => ({ ...form, paymentTerms: event.target.value }))} className="input" placeholder="e.g. Cash on delivery, 14 days" /></div>
            <div className="flex gap-2"><button type="submit" disabled={saving} className="btn btn-primary btn-md flex-1">{editingSupplier ? 'Save changes' : 'Add supplier'}</button>{editingSupplier && <button type="button" onClick={() => { setEditingSupplier(null); setSupplierForm(emptySupplierForm); }} className="btn btn-secondary btn-md">Cancel</button>}</div>
          </form>

          <section className="space-y-3 xl:col-span-2">
            <h2 className="text-lg font-bold text-gray-900">Suppliers ({suppliers.length})</h2>
            {loading ? <div className="card p-8 text-center text-gray-500">Loading suppliers…</div> : suppliers.length === 0 ? <div className="card p-8 text-center text-gray-500">No suppliers yet. Add your first distributor to start recording deliveries.</div> : suppliers.map(supplier => (
              <article key={supplier.id} className="card flex flex-wrap items-center justify-between gap-4 p-4">
                <div className="min-w-0"><h3 className="font-bold text-gray-900">{supplier.name}</h3><p className="mt-1 text-sm text-gray-500">{[supplier.phone, supplier.email].filter(Boolean).join(' · ') || 'No contact details'}</p>{supplier.paymentTerms && <p className="mt-1 text-xs text-gray-400">Terms: {supplier.paymentTerms}</p>}</div>
                <button onClick={() => editSupplier(supplier)} className="btn btn-secondary btn-sm"><Edit3 className="mr-2 h-4 w-4" /> Edit</button>
              </article>
            ))}
          </section>
        </div>
      )}
    </div>
  );
}
