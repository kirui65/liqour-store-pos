import { format } from 'date-fns';
import { CartItem } from '../../types';
import { useApp } from '../../context/SupabaseAppContext';
import { getSaleLabel } from '../../lib/businessTypes';

interface BillPrintProps {
  tableName: string;
  billNumber: string;
  items: CartItem[];
  customerName?: string;
  cashierName: string;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  total: number;
  onClose: () => void;
}

export function BillPrint({
  tableName,
  billNumber,
  items,
  customerName,
  cashierName,
  subtotal,
  discountAmount,
  taxAmount,
  total,
  onClose,
}: BillPrintProps) {
  const { state } = useApp();

  return (
    <div className="modal-overlay z-[80]">
      <div className="modal max-w-md">
        <div className="modal-header no-print">
          <div>
            <h2 className="text-xl font-bold text-gray-900">Customer Bill</h2>
            <p className="mt-1 text-xs text-gray-500">Compact 80 mm thermal layout. Choose 80 mm paper in print settings.</p>
          </div>
          <button onClick={onClose} className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-700" aria-label="Close bill">×</button>
        </div>

        <div className="modal-body thermal-paper" id="bill-content">
          <div className="mb-3 text-center">
            {state.settings.storeLogo && <img src={state.settings.storeLogo} alt="Store logo" className="mx-auto mb-2 h-11 w-11 object-contain" />}
            <h1 className="text-lg font-bold leading-tight text-gray-900">{state.settings.storeName}</h1>
            {state.settings.storeAddress && <p className="mt-1 text-xs text-gray-600">{state.settings.storeAddress}</p>}
            {state.settings.storePhone && <p className="text-xs text-gray-600">Tel: {state.settings.storePhone}</p>}
            {state.settings.storeEmail && <p className="text-xs text-gray-600">{state.settings.storeEmail}</p>}
            <p className="mt-3 text-base font-extrabold tracking-[0.16em] text-gray-900">CUSTOMER BILL</p>
            <p className="text-[10px] font-bold tracking-wide text-gray-700">PAYMENT DUE · NOT A RECEIPT</p>
          </div>

          <div className="mb-3 border-y border-gray-400 py-2 text-xs">
            <div className="flex justify-between gap-2"><span>Bill #</span><span className="text-right font-semibold">{billNumber}</span></div>
            <div className="mt-1 flex justify-between gap-2"><span>{getSaleLabel(state.settings.businessType)}</span><span className="text-right font-semibold">{tableName}</span></div>
            <div className="mt-1 flex justify-between gap-2"><span>Date</span><span className="text-right">{format(new Date(), 'MMM dd, yyyy HH:mm')}</span></div>
            <div className="mt-1 flex justify-between gap-2"><span>Cashier</span><span className="text-right">{cashierName}</span></div>
            {customerName && <div className="mt-1 flex justify-between gap-2"><span>Customer</span><span className="text-right">{customerName}</span></div>}
          </div>

          <div className="space-y-2">
            {items.map((item, index) => {
              const unitPrice = item.product.isWeightBased
                ? (item.product.pricePerUnit || 0) * (item.weight || 1)
                : item.product.price;
              const quantityLabel = item.weight
                ? `${item.weight} ${item.product.unit || ''}`.trim()
                : `${item.quantity}`;

              return (
                <div key={`${item.product.id}-${index}`} className="break-inside-avoid border-b border-dashed border-gray-300 pb-1.5">
                  <div className="flex justify-between gap-2 text-xs font-medium">
                    <span>{item.product.name}</span>
                    <span className="shrink-0 text-right">{state.settings.currency} {item.subtotal.toFixed(2)}</span>
                  </div>
                  <p className="mt-0.5 text-[10px] text-gray-600">
                    {quantityLabel} × {state.settings.currency} {unitPrice.toFixed(2)}
                    {item.discount > 0 && ` · Discount ${state.settings.currency} ${item.discount.toFixed(2)}`}
                  </p>
                </div>
              );
            })}
          </div>

          <div className="mt-3 space-y-1 border-t border-gray-400 pt-2 text-xs">
            <div className="flex justify-between"><span>Subtotal</span><span>{state.settings.currency} {subtotal.toFixed(2)}</span></div>
            {discountAmount > 0 && <div className="flex justify-between text-green-700"><span>Discount</span><span>-{state.settings.currency} {discountAmount.toFixed(2)}</span></div>}
            <div className="flex justify-between"><span>Tax ({state.settings.taxRate}%)</span><span>{state.settings.currency} {taxAmount.toFixed(2)}</span></div>
            <div className="flex justify-between border-t border-gray-400 pt-2 text-sm font-bold"><span>Amount due</span><span>{state.settings.currency} {total.toFixed(2)}</span></div>
          </div>

          <p className="mt-3 border-t border-gray-300 pt-2 text-center text-[10px] text-gray-700">Please review the items and amount due. Payment has not yet been recorded.</p>
        </div>

        <div className="modal-footer no-print">
          <button onClick={onClose} className="btn btn-secondary btn-md">Close</button>
          <button onClick={() => window.print()} className="btn btn-primary btn-md">Print / Save PDF</button>
        </div>
      </div>

      <style>{`
        @media print {
          @page { margin: 2mm; }
          html, body { width: 100%; margin: 0 !important; padding: 0 !important; background: #fff !important; }
          .modal-overlay, .modal { position: static !important; inset: auto !important; display: block !important; width: auto !important; max-width: none !important; max-height: none !important; overflow: visible !important; margin: 0 !important; padding: 0 !important; border: 0 !important; border-radius: 0 !important; background: transparent !important; box-shadow: none !important; backdrop-filter: none !important; }
          .modal-body { flex: none !important; max-height: none !important; overflow: visible !important; }
          body { color: #111 !important; font-family: Arial, Helvetica, sans-serif !important; font-size: 9pt !important; line-height: 1.25 !important; }
          body * { visibility: hidden !important; box-shadow: none !important; text-shadow: none !important; }
          #bill-content, #bill-content * { visibility: visible !important; }
          #bill-content {
            position: absolute !important; left: 0 !important; top: 0 !important;
            width: 72mm !important; max-width: 72mm !important; max-height: none !important;
            margin: 0 !important; padding: 2mm !important; overflow: visible !important;
            box-sizing: border-box !important; border: 0 !important; border-radius: 0 !important;
            background: #fff !important; color: #111 !important;
            font-family: Arial, Helvetica, sans-serif !important; font-size: 9pt !important; line-height: 1.25 !important;
          }
          #bill-content .text-\\[10px\\] { font-size: 7pt !important; }
          #bill-content .text-xs { font-size: 8pt !important; }
          #bill-content .text-sm { font-size: 9pt !important; }
          #bill-content .text-base { font-size: 11pt !important; }
          #bill-content .text-lg, #bill-content .text-xl { font-size: 14pt !important; }
          #bill-content .text-gray-400, #bill-content .text-gray-500,
          #bill-content .text-gray-600, #bill-content .text-gray-700,
          #bill-content .text-rose-800, #bill-content .text-green-700 { color: #111 !important; }
          #bill-content .border-gray-200, #bill-content .border-gray-300,
          #bill-content .border-gray-400 { border-color: #777 !important; }
          #bill-content .break-inside-avoid { break-inside: avoid; page-break-inside: avoid; }
          .no-print { display: none !important; }
        }
      `}</style>
    </div>
  );
}
