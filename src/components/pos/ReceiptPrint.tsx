import { Sale } from '../../types';
import { useApp } from '../../context/SupabaseAppContext';
import { useAuth } from '../../context/AuthContext';
import { format } from 'date-fns';
import { formatPaymentMethod } from '../../lib/paymentMethods';
import { getSaleLabel } from '../../lib/businessTypes';

interface ReceiptPrintProps {
  sale: Sale;
  onClose: () => void;
  isReprint?: boolean;
}

export function ReceiptPrint({ sale, onClose, isReprint = false }: ReceiptPrintProps) {
  const { state } = useApp();
  const { profile } = useAuth();

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="modal-overlay">
      <div className="modal max-w-md">
        <div className="modal-header no-print">
          <div>
            <h2 className="text-xl font-bold text-gray-900">Print Receipt</h2>
            <p className="mt-1 text-xs text-gray-500">Formatted for an 80 mm thermal roll.</p>
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 p-2 rounded-lg hover:bg-gray-100"
          >
            ×
          </button>
        </div>

        {/* Receipt Content */}
        <div className="modal-body thermal-paper" id="receipt-content">
          <div className="mb-3 text-center">
            {state.settings.storeLogo && (
              <img 
                src={state.settings.storeLogo} 
                alt="Store Logo" 
                className="mx-auto mb-2 h-11 w-11 object-contain"
              />
            )}
            <h1 className="text-lg font-bold leading-tight text-gray-900">{state.settings.storeName}</h1>
            {isReprint && <p className="mt-1 text-xs font-bold tracking-[0.18em] text-gray-500">DUPLICATE RECEIPT</p>}
            {state.settings.storeAddress && <p className="mt-1 text-xs text-gray-600">{state.settings.storeAddress}</p>}
            {state.settings.storePhone && (
              <p className="text-xs text-gray-600">Tel: {state.settings.storePhone}</p>
            )}
            {state.settings.storeEmail && (
              <p className="text-xs text-gray-600">{state.settings.storeEmail}</p>
            )}
          </div>

          <div className="mb-3 border-y border-gray-400 py-2">
            <div className="mb-1 flex justify-between gap-2 text-xs">
              <span>Receipt #:</span>
              <span className="text-right font-semibold">#{sale.receiptNumber}</span>
            </div>
            <div className="mb-1 flex justify-between gap-2 text-xs">
              <span>Invoice #:</span>
              <span className="text-right font-semibold">{sale.invoiceNumber}</span>
            </div>
            <div className="mb-1 flex justify-between gap-2 text-xs">
              <span>Date:</span>
              <span className="text-right">{format(new Date(sale.timestamp), 'MMM dd, yyyy HH:mm')}</span>
            </div>
            <div className="mb-1 flex justify-between gap-2 text-xs">
              <span>Cashier:</span>
              <span className="text-right">
                {sale.cashier || profile?.name || 'Cashier'}
              </span>
            </div>
            {sale.tableName && (
              <div className="mb-1 flex justify-between gap-2 text-xs">
                <span>{getSaleLabel(state.settings.businessType)}:</span>
                <span className="text-right font-semibold">{sale.tableName}</span>
              </div>
            )}
            {sale.customerName && (
              <div className="flex justify-between gap-2 text-xs">
                <span>Customer:</span>
                <span className="text-right">{sale.customerName}</span>
              </div>
            )}
          </div>

          <div className="mb-3 space-y-2">
            {sale.items.map((item, index) => (
              <div key={index} className="break-inside-avoid">
                <div className="flex justify-between gap-2">
                  <span className="text-xs font-medium">{item.product.name}</span>
                  <span className="shrink-0 text-xs font-semibold">
                    {state.settings.currency} {item.subtotal.toFixed(2)}
                  </span>
                </div>
                <div className="ml-2 text-[10px] text-gray-600">
                  {state.settings.currency} {
                    item.product.isWeightBased 
                      ? (item.product.pricePerUnit || 0).toFixed(2)
                      : item.product.price.toFixed(2)
                  } {item.product.isWeightBased ? `per ${item.product.unit}` : ''} × {
                    item.weight ? `${item.weight}${item.product.unit}` : item.quantity
                  }
                  {item.discount > 0 && (
                    <span className="ml-1 text-gray-700">
                      (Discount: -{state.settings.currency} {item.discount.toFixed(2)})
                    </span>
                  )}
                </div>
              </div>
            ))}
            
            {/* Free Gifts */}
            {sale.freeGifts && sale.freeGifts.length > 0 && (
              <>
                <div className="mt-2 border-t border-gray-300 pt-2">
                  <p className="mb-1 text-xs font-semibold">FREE ITEMS</p>
                  {sale.freeGifts.map((gift, index) => (
                    <div key={index} className="flex justify-between gap-2 text-xs">
                      <span>{gift.product.name} × {gift.quantity}</span>
                      <span>FREE</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="space-y-1 border-t border-gray-400 pt-2">
            <div className="flex justify-between text-xs">
              <span>Subtotal:</span>
              <span>{state.settings.currency} {sale.subtotal.toFixed(2)}</span>
            </div>
            {sale.discountAmount > 0 && (
              <div className="flex justify-between text-xs">
                <span>Total Discount:</span>
                <span>-{state.settings.currency} {sale.discountAmount.toFixed(2)}</span>
              </div>
            )}
            {sale.appliedDiscounts && sale.appliedDiscounts.length > 0 && (
              <div className="ml-2 text-[10px] text-gray-700">
                {sale.appliedDiscounts.map((discount, index) => (
                  <div key={index}>• {discount.discountName}</div>
                ))}
              </div>
            )}
            <div className="flex justify-between text-xs">
              <span>Tax ({state.settings.taxRate}%):</span>
              <span>{state.settings.currency} {sale.taxAmount.toFixed(2)}</span>
            </div>
            <div className="flex justify-between border-t border-gray-400 pt-2 text-sm font-bold">
              <span>Total:</span>
              <span>{state.settings.currency} {sale.total.toFixed(2)}</span>
            </div>
            <div className="mt-1 flex justify-between text-xs">
              <span>Payment Method:</span>
              <span>{formatPaymentMethod(sale.paymentMethod)}</span>
            </div>
          </div>

          <div className="mt-3 border-t border-gray-400 pt-2 text-center">
            {sale.ageVerified && (
              <p className="text-xs font-medium text-gray-700 mb-2">Age check completed by cashier.</p>
            )}
            <p className="text-xs text-gray-700">Thank you for your business!</p>
            <p className="mt-1 text-[10px] text-gray-600">
              {format(new Date(), 'yyyy-MM-dd HH:mm:ss')}
            </p>
          </div>
        </div>

        <div className="modal-footer no-print">
          <button
            onClick={onClose}
            className="btn btn-secondary btn-md"
          >
            Close
          </button>
          <button
            onClick={handlePrint}
            className="btn btn-primary btn-md"
          >
            Print Receipt
          </button>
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
            #receipt-content, #receipt-content * { visibility: visible !important; }
            #receipt-content {
              position: absolute !important; left: 0 !important; top: 0 !important;
              width: 72mm !important; max-width: 72mm !important; max-height: none !important;
              margin: 0 !important; padding: 2mm !important; overflow: visible !important;
              box-sizing: border-box !important; border: 0 !important; border-radius: 0 !important;
              background: #fff !important; color: #111 !important;
              font-family: Arial, Helvetica, sans-serif !important; font-size: 9pt !important; line-height: 1.25 !important;
            }
            #receipt-content .text-\\[10px\\] { font-size: 7pt !important; }
            #receipt-content .text-xs { font-size: 8pt !important; }
            #receipt-content .text-sm { font-size: 9pt !important; }
            #receipt-content .text-lg { font-size: 13pt !important; }
            #receipt-content .text-xl { font-size: 14pt !important; }
            #receipt-content .text-gray-400, #receipt-content .text-gray-500,
            #receipt-content .text-gray-600, #receipt-content .text-gray-700,
            #receipt-content .text-green-600, #receipt-content .text-green-700 { color: #111 !important; }
            #receipt-content .border-gray-200, #receipt-content .border-gray-300,
            #receipt-content .border-gray-400 { border-color: #777 !important; }
            #receipt-content .break-inside-avoid { break-inside: avoid; page-break-inside: avoid; }
            .no-print { display: none !important; }
          }
        `}</style>
    </div>
  );
}
