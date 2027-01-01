import { useState } from 'react';
import type { FormEvent } from 'react';
import { X } from 'lucide-react';
import type { BusinessType } from '../../lib/businessTypes';
import { calculateWeighedSale, getPackSize } from '../../lib/businessWorkflow';
import type { Product } from '../../types';
import { ScaleWeightCapture } from './ScaleWeightCapture';
import { scaleConnection, scaleReadingForSale } from '../../lib/scaleConnection';
import { useScale } from '../../lib/useScale';

interface ProductQuantityDialogProps {
  product: Product;
  businessType: BusinessType;
  currency: string;
  availableStock: number;
  onClose: () => void;
  onConfirm: (product: Product, weight?: number, quantity?: number) => void;
}

export function ProductQuantityDialog({ product, businessType, currency, availableStock, onClose, onConfirm }: ProductQuantityDialogProps) {
  const [mode, setMode] = useState<'weight' | 'amount'>('weight');
  const [gross, setGross] = useState('');
  const [tare, setTare] = useState('');
  const [amount, setAmount] = useState('');
  const [saleUnit, setSaleUnit] = useState<'single' | 'pack'>('single');
  const [count, setCount] = useState('1');
  const scale = useScale();
  const [capturedScale, setCapturedScale] = useState<{ kilograms: number; net: boolean; connectionId: number; validityId: number } | null>(null);
  const currentScaleWeight = capturedScale ? scaleReadingForSale(scale, product.unit || 'kg', true, Date.now(), scaleConnection.getSettings().timeoutSeconds) : null;
  const scaleCaptureValid = !capturedScale || Boolean(currentScaleWeight && scale.validityId === capturedScale.validityId && scale.connectionId === capturedScale.connectionId && scale.reading?.kilograms === capturedScale.kilograms && currentScaleWeight.net === capturedScale.net);
  const weighed = calculateWeighedSale(product.pricePerUnit || 0, gross, tare, amount, mode);
  const packSize = getPackSize(product);
  const quantity = Number(count) * (saleUnit === 'pack' ? packSize : 1);
  const stockRequired = product.isWeightBased ? weighed.weight : quantity;
  const total = product.isWeightBased ? weighed.total : quantity * product.price;
  const overStock = product.trackInventory !== false && stockRequired > availableStock + 1e-9;
  const valid = product.isWeightBased ? weighed.weight > 0 : count.trim() !== '' && Number.isSafeInteger(quantity) && Number.isInteger(Number(count)) && Number(count) > 0;
  const packLabel = businessType === 'liquor_store' ? 'Case' : 'Pack';

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid || overStock || !scaleCaptureValid) return;
    if (capturedScale) {
      const current = scaleConnection.getSnapshot();
      const live = scaleReadingForSale(current, product.unit || 'kg', true, Date.now(), scaleConnection.getSettings().timeoutSeconds);
      if (!live || current.validityId !== capturedScale.validityId || current.connectionId !== capturedScale.connectionId || current.reading?.kilograms !== capturedScale.kilograms || live.net !== capturedScale.net) return;
    }
    onConfirm(product, product.isWeightBased ? weighed.weight : undefined, product.isWeightBased ? 1 : quantity);
    onClose();
  };

  return (
    <div className="modal-overlay">
      <form onSubmit={submit} className="modal max-w-md" role="dialog" aria-modal="true" aria-labelledby="quantity-dialog-title">
        <div className="modal-header">
          <div>
            <h3 id="quantity-dialog-title" className="text-lg font-bold text-gray-900">{product.isWeightBased ? 'Weigh & sell' : 'Single items or full packs'}</h3>
            <p className="mt-1 text-sm text-gray-600">{product.name}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close quantity dialog" className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"><X className="h-5 w-5" /></button>
        </div>
        <div className="modal-body space-y-4">
          <p className="text-sm text-gray-600">{currency} {(product.isWeightBased ? product.pricePerUnit || 0 : product.price).toFixed(2)} per {product.isWeightBased ? product.unit || 'kg' : 'single item'}</p>
          {product.isWeightBased ? (
            <>
              {businessType === 'butchery' && (
                <div className="grid grid-cols-2 gap-2 rounded-xl bg-gray-100 p-1">
                  <button type="button" onClick={() => setMode('weight')} aria-pressed={mode === 'weight'} className={`rounded-lg p-2 text-sm font-semibold ${mode === 'weight' ? 'bg-white shadow-sm' : ''}`}>By weight</button>
                  <button type="button" onClick={() => { setMode('amount'); setCapturedScale(null); setGross(''); setTare(''); }} aria-pressed={mode === 'amount'} className={`rounded-lg p-2 text-sm font-semibold ${mode === 'amount' ? 'bg-white shadow-sm' : ''}`}>By amount ({currency})</button>
                </div>
              )}
              {businessType === 'butchery' && mode === 'weight' && <ScaleWeightCapture unit={product.unit || 'kg'} onCapture={(weight, net, kilograms) => { setGross(String(Number(weight.toFixed(6)))); if (net) setTare(''); const current = scaleConnection.getSnapshot(); setCapturedScale({ kilograms, net, connectionId: current.connectionId, validityId: current.validityId }); }} />}
              {mode === 'weight' ? (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="sale-gross-weight" className="mb-2 block text-sm font-semibold text-gray-700">{capturedScale?.net ? 'Net weight' : 'Gross weight'} ({product.unit || 'kg'})</label>
                    <input id="sale-gross-weight" type="number" inputMode="decimal" min="0.001" step="any" required value={gross} onChange={event => { setGross(event.target.value); setCapturedScale(null); }} className="input" autoFocus />
                  </div>
                  <div>
                    <label htmlFor="sale-tare-weight" className="mb-2 block text-sm font-semibold text-gray-700">Tare / packaging ({product.unit || 'kg'})</label>
                    <input id="sale-tare-weight" type="number" inputMode="decimal" min="0" step="0.001" value={tare} disabled={capturedScale?.net} onChange={event => setTare(event.target.value)} className="input disabled:bg-gray-100" placeholder="0" />
                  </div>
                </div>
              ) : (
                <div>
                  <label htmlFor="sale-budget" className="mb-2 block text-sm font-semibold text-gray-700">Customer budget ({currency})</label>
                  <input id="sale-budget" type="number" inputMode="decimal" min="0.01" step="0.01" required value={amount} onChange={event => setAmount(event.target.value)} className="input" />
                  <p className="mt-2 text-xs text-gray-500">Weight is rounded down to 0.001 {product.unit || 'kg'} to stay within the budget.</p>
                </div>
              )}
              <p className="text-sm font-semibold text-gray-700">Net weight: {weighed.weight.toFixed(3)} {product.unit || 'kg'}</p>
            </>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setSaleUnit('single')} aria-pressed={saleUnit === 'single'} className={`rounded-xl border p-3 text-sm font-semibold ${saleUnit === 'single' ? 'border-amber-600 bg-amber-50 text-amber-900' : 'border-gray-200'}`}>Single item</button>
                <button type="button" onClick={() => setSaleUnit('pack')} aria-pressed={saleUnit === 'pack'} className={`rounded-xl border p-3 text-sm font-semibold ${saleUnit === 'pack' ? 'border-amber-600 bg-amber-50 text-amber-900' : 'border-gray-200'}`}>{packLabel} of {packSize}</button>
              </div>
              <div>
                <label htmlFor="sale-pack-count" className="mb-2 block text-sm font-semibold text-gray-700">Number of {saleUnit === 'pack' ? `${packLabel.toLowerCase()}s` : 'single items'}</label>
                <input id="sale-pack-count" type="number" inputMode="numeric" min="1" step="1" required value={count} onChange={event => setCount(event.target.value)} className="input" autoFocus />
              </div>
              <p className="text-sm text-gray-600">{Number.isFinite(quantity) ? quantity : 0} single items at the single-item price. Stock is tracked in single items.</p>
            </>
          )}
          {capturedScale && <p role="status" className={`rounded-xl p-3 text-xs ${scaleCaptureValid ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{scaleCaptureValid ? capturedScale.net ? 'Using net weight from the scale. Packaging will not be deducted again.' : 'Using gross weight from the scale.' : 'The scale reading changed or is no longer available. Capture a fresh weight or type a manual weight.'}</p>}
          {overStock && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">Only {Math.max(0, availableStock)} {product.isWeightBased ? product.unit || 'kg' : 'single items'} remain after items already in this cart.</p>}
          <div className="flex justify-between rounded-xl bg-amber-50 p-3 font-semibold text-amber-950"><span>Total</span><span>{currency} {Number.isFinite(total) ? total.toFixed(2) : '0.00'}</span></div>
        </div>
        <div className="modal-footer">
          <button type="button" onClick={onClose} className="btn btn-secondary">Cancel</button>
          <button type="submit" disabled={!valid || overStock || !scaleCaptureValid} className="btn btn-primary disabled:opacity-50">Add to cart</button>
        </div>
      </form>
    </div>
  );
}
