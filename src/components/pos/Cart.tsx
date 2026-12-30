import { cartStockQuantity } from '../../lib/cartStock';
import { calculateSaleTotals } from '../../lib/saleTotals';
import { useState } from 'react';
import { Trash2, Plus, Minus, User, Percent, FileText, ShoppingCart, X, Printer, ShieldCheck } from 'lucide-react';
import { CartItem, Customer } from '../../types';
import { useApp } from '../../context/SupabaseAppContext';
import { getBusinessProfile } from '../../lib/businessTypes';

interface CartProps {
  onCheckout: () => void;
  onSaveOrder: () => void;
  onPrintBill: () => void;
  onClose?: () => void;
  className?: string;
}

export function Cart({ onCheckout, onSaveOrder, onPrintBill, onClose, className = '' }: CartProps) {
  const { state, dispatch } = useApp();
  const [showCustomerSearch, setShowCustomerSearch] = useState(false);
  const [customerSearch, setCustomerSearch] = useState('');
  const [editingAttributionIndex, setEditingAttributionIndex] = useState<number | null>(null);
  const [correctionCashierId, setCorrectionCashierId] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');

  const isTouchMode = state.settings.interfaceMode === 'touch';

  const updateQuantity = (index: number, newQuantity: number) => {
    const item = state.cart[index];
    const latestProduct = state.products.find(product => product.id === item.product.id) || item.product;
    const requestedStock = cartStockQuantity(state.cart, item.product.id, index)
      + (item.product.isWeightBased ? (item.weight ?? 1) * newQuantity : newQuantity);
    if (newQuantity > 0 && requestedStock > latestProduct.stock + 1e-9 && latestProduct.trackInventory !== false) return;
    if (newQuantity <= 0) {
      dispatch({ type: 'REMOVE_FROM_CART', payload: index });
    } else {
      const price = item.product.isWeightBased 
        ? (item.product.pricePerUnit || 0) * (item.weight || 1)
        : item.product.price;
      const previousTotal = price * item.quantity;
      const nextTotal = price * newQuantity;
      const discount = item.discountType === 'percentage' && previousTotal > 0
        ? nextTotal * (item.discount / previousTotal)
        : Math.min(item.discount || 0, nextTotal);
      const updatedItem = {
        ...item,
        quantity: newQuantity,
        discount,
        subtotal: nextTotal - discount
      };
      dispatch({ type: 'UPDATE_CART_ITEM', payload: { index, item: updatedItem } });
    }
  };

  const removeFromCart = (index: number) => {
    dispatch({ type: 'REMOVE_FROM_CART', payload: index });
  };

  const applyDiscount = (index: number, discount: number, discountType: 'percentage' | 'fixed') => {
    const item = state.cart[index];
    const price = item.product.isWeightBased 
      ? (item.product.pricePerUnit || 0) * (item.weight || 1)
      : item.product.price;
    let discountAmount = 0;
    
    const itemTotal = price * item.quantity;
    if (discountType === 'percentage') {
      discountAmount = (itemTotal * discount) / 100;
    } else {
      discountAmount = discount;
    }
    discountAmount = Math.min(itemTotal, Math.max(0, discountAmount));

    const updatedItem = {
      ...item,
      discount: discountAmount,
      discountType,
      subtotal: (price * item.quantity) - discountAmount
    };
    
    dispatch({ type: 'UPDATE_CART_ITEM', payload: { index, item: updatedItem } });
  };

  const selectCustomer = (customer: Customer) => {
    dispatch({ type: 'SET_SELECTED_CUSTOMER', payload: customer });
    setShowCustomerSearch(false);
    setCustomerSearch('');
  };

  const filteredCustomers = state.customers.filter(customer =>
    customer.name.toLowerCase().includes(customerSearch.toLowerCase()) ||
    customer.email.toLowerCase().includes(customerSearch.toLowerCase()) ||
    customer.phone.includes(customerSearch)
  );

  const openAttributionCorrection = (index: number) => {
    setEditingAttributionIndex(index);
    setCorrectionCashierId(state.cart[index]?.cashierId || state.users[0]?.id || '');
    setCorrectionReason('');
  };

  const saveAttributionCorrection = () => {
    if (editingAttributionIndex === null || !state.currentUser) return;
    const item = state.cart[editingAttributionIndex];
    const cashier = state.users.find(candidate => candidate.id === correctionCashierId);
    if (!item || !cashier || !correctionReason.trim()) return;

    const change = {
      fromCashierId: item.cashierId,
      fromCashierName: item.cashierName,
      toCashierId: cashier.id,
      toCashierName: cashier.name,
      correctedById: state.currentUser.id,
      correctedByName: state.currentUser.name,
      reason: correctionReason.trim(),
      correctedAt: new Date(),
    };
    dispatch({
      type: 'UPDATE_CART_ITEM',
      payload: {
        index: editingAttributionIndex,
        item: {
          ...item,
          cashierId: cashier.id,
          cashierName: cashier.name,
          attributionHistory: [...(item.attributionHistory || []), change],
        },
      },
    });
    setEditingAttributionIndex(null);
  };

  const { subtotal, discountAmount: totalDiscount, taxAmount, total } = calculateSaleTotals(state.cart, state.settings.taxRate);

  return (
    <div className={`flex h-full min-h-0 w-full flex-col border-l border-gray-100 bg-white lg:w-auto ${
      isTouchMode ? 'lg:w-96' : 'lg:w-80'
    } ${className}`}>
      {/* Cart Header */}
      <div className="p-4 lg:p-6 border-b border-gray-100 flex-shrink-0">
        <div className="mb-4 flex items-center justify-between gap-3 sm:mb-6">
          <h2 className={`font-bold text-gray-900 ${isTouchMode ? 'text-xl' : 'text-lg'}`}>
            Shopping Cart
          </h2>
          <div className="flex items-center space-x-2">
            <ShoppingCart className="h-5 w-5 text-gray-400" />
            <span className="badge badge-info">
              {state.cart.length} items
            </span>
            {onClose && (
              <button type="button" onClick={onClose} className="rounded-lg p-2 text-gray-500 transition hover:bg-gray-100 hover:text-gray-800" aria-label="Close cart">
                <X className="h-5 w-5" />
              </button>
            )}
          </div>
        </div>

        {/* Customer Selection */}
        <div className="relative">
          {state.selectedCustomer ? (
            <div className="card p-4 border-green-200 bg-green-50">
              <div className="flex items-center justify-between">
                <div className="min-w-0 flex-1">
                  <p className={`font-medium text-green-800 truncate ${isTouchMode ? 'text-base' : 'text-sm'}`}>
                    {state.selectedCustomer.name}
                  </p>
                  <p className={`text-green-600 truncate ${isTouchMode ? 'text-sm' : 'text-xs'}`}>
                    {state.selectedCustomer.email}
                  </p>
                </div>
                <button
                  onClick={() => dispatch({ type: 'SET_SELECTED_CUSTOMER', payload: null })}
                  className="text-green-600 hover:text-green-800 p-1 rounded-lg hover:bg-green-100 transition-colors flex-shrink-0"
                  aria-label="Remove selected customer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={() => setShowCustomerSearch(true)}
              className={`btn btn-secondary w-full ${
                isTouchMode ? 'btn-lg touch-friendly' : 'btn-md'
              }`}
            >
              <User className="h-4 w-4" />
              <span>Select Customer</span>
            </button>
          )}

          {/* Customer Search Dropdown */}
          {showCustomerSearch && (
            <div className="absolute top-full left-0 right-0 mt-2 bg-white border border-gray-200 rounded-2xl shadow-lg z-50 max-h-64 overflow-hidden animate-slide-up">
              <div className="p-4">
                <input
                  type="text"
                  placeholder="Search customers..."
                  value={customerSearch}
                  onChange={(e) => setCustomerSearch(e.target.value)}
                  className="input input-sm"
                  autoFocus
                />
              </div>
              <div className="max-h-48 overflow-y-auto">
                {filteredCustomers.map((customer) => (
                  <button
                    key={customer.id}
                    onClick={() => selectCustomer(customer)}
                    className="w-full text-left p-4 hover:bg-gray-50 border-t border-gray-100 transition-colors"
                  >
                    <p className="font-medium text-sm truncate">{customer.name}</p>
                    <p className="text-xs text-gray-600 truncate">{customer.email}</p>
                  </button>
                ))}
                {filteredCustomers.length === 0 && (
                  <div className="p-4 text-center text-gray-500 text-sm">
                    No customers found
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Cart Items */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 lg:p-6 space-y-4" style={{
        scrollbarWidth: 'thin',
        scrollbarColor: '#d1d5db #f3f4f6'
      }}>
        {state.cart.length === 0 ? (
          <div className="text-center py-12">
            <div className="bg-gray-100 p-6 rounded-3xl inline-block mb-4">
              <ShoppingCart className="h-12 w-12 text-gray-400" />
            </div>
            <p className="text-gray-500 font-medium">Cart is empty</p>
            <p className="text-gray-400 text-sm mt-1">Add products to get started</p>
          </div>
        ) : (
          state.cart.map((item, index) => {
            const latestProduct = state.products.find(product => product.id === item.product.id) || item.product;
            const requestedNextStock = cartStockQuantity(state.cart, item.product.id, index)
              + (item.product.isWeightBased ? (item.weight ?? 1) * (item.quantity + 1) : item.quantity + 1);
            const atStockLimit = latestProduct.trackInventory !== false && requestedNextStock > latestProduct.stock + 1e-9;
            return (
            <CartItemCard
              key={`${item.product.id}-${index}`}
              item={item}
              index={index}
              atStockLimit={atStockLimit}
              onUpdateQuantity={updateQuantity}
              onRemove={removeFromCart}
              onApplyDiscount={applyDiscount}
              onCorrectAttribution={openAttributionCorrection}
              canCorrectAttribution={state.currentUser?.role === 'admin' || state.currentUser?.role === 'manager'}
              isTouchMode={isTouchMode}
              currency={state.settings.currency}
            />
            );
          })
        )}
      </div>

      {/* Cart Summary */}
      {state.cart.length > 0 && (
        <div className="border-t border-gray-100 p-4 lg:p-6 space-y-6 bg-gray-50 flex-shrink-0">
          <div className="space-y-3">
            <div className="flex justify-between text-gray-600">
              <span>Subtotal:</span>
              <span className="font-medium">{state.settings.currency} {subtotal.toFixed(2)}</span>
            </div>
            {totalDiscount > 0 && (
              <div className="flex justify-between text-green-600">
                <span>Discount:</span>
                <span className="font-medium">-{state.settings.currency} {totalDiscount.toFixed(2)}</span>
              </div>
            )}
            <div className="flex justify-between text-gray-600">
              <span>Tax ({state.settings.taxRate}%):</span>
              <span className="font-medium">{state.settings.currency} {taxAmount.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-xl font-bold text-gray-900 pt-3 border-t border-gray-200">
              <span>Total:</span>
              <span>{state.settings.currency} {total.toFixed(2)}</span>
            </div>
          </div>

          <div className="space-y-3">
            <button
              onClick={onCheckout}
              disabled={state.cart.length === 0}
              className={`btn btn-success w-full ${
                isTouchMode ? 'btn-lg touch-friendly' : 'btn-lg'
              }`}
            >
              Review order
            </button>
            <p className="text-xs text-gray-500">Complete payment to record a sale and deduct stock. Holding a sale or printing a bill leaves it unpaid.</p>

            <button
              onClick={onPrintBill}
              disabled={state.cart.length === 0}
              className={`btn btn-primary w-full ${isTouchMode ? 'btn-md touch-friendly' : 'btn-md'}`}
            >
              <Printer className="h-4 w-4" />
              <span>Print / save customer bill</span>
            </button>
            
            <button
              onClick={onSaveOrder}
              disabled={state.cart.length === 0}
              className={`btn btn-secondary w-full ${
                isTouchMode ? 'btn-md touch-friendly' : 'btn-md'
              }`}
            >
              <FileText className="h-4 w-4" />
              <span>{getBusinessProfile(state.settings.businessType).tables ? 'Save table order' : 'Hold sale'}</span>
            </button>
          </div>
        </div>
      )}

      {editingAttributionIndex !== null && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center bg-gray-950/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mb-4 flex items-center gap-3">
              <div className="rounded-xl bg-amber-100 p-2 text-amber-800"><ShieldCheck className="h-5 w-5" /></div>
              <div>
                <h2 className="text-lg font-bold text-gray-900">Correct cashier attribution</h2>
                <p className="text-sm text-gray-500">The change and reason are saved with this order.</p>
              </div>
            </div>
            <label htmlFor="correct-cashier" className="mb-2 block text-sm font-medium text-gray-700">Cashier who entered this item</label>
            <select id="correct-cashier" value={correctionCashierId} onChange={event => setCorrectionCashierId(event.target.value)} className="select w-full">
              {state.users.filter(candidate => candidate.active).map(candidate => (
                <option key={candidate.id} value={candidate.id}>{candidate.name} · {candidate.role}</option>
              ))}
            </select>
            <label htmlFor="correction-reason" className="mb-2 mt-4 block text-sm font-medium text-gray-700">Reason</label>
            <textarea id="correction-reason" value={correctionReason} onChange={event => setCorrectionReason(event.target.value)} rows={3} className="textarea w-full" placeholder="Explain why the cashier attribution is being corrected" />
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setEditingAttributionIndex(null)} className="btn btn-secondary">Cancel</button>
              <button type="button" onClick={saveAttributionCorrection} disabled={!correctionCashierId || !correctionReason.trim()} className="btn btn-primary disabled:cursor-not-allowed disabled:opacity-50">Save correction</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface CartItemCardProps {
  item: CartItem;
  index: number;
  atStockLimit: boolean;
  onUpdateQuantity: (index: number, quantity: number) => void;
  onRemove: (index: number) => void;
  onApplyDiscount: (index: number, discount: number, type: 'percentage' | 'fixed') => void;
  onCorrectAttribution: (index: number) => void;
  canCorrectAttribution: boolean;
  isTouchMode: boolean;
  currency: string;
}

function CartItemCard({ item, index, atStockLimit, onUpdateQuantity, onRemove, onApplyDiscount, onCorrectAttribution, canCorrectAttribution, isTouchMode, currency }: CartItemCardProps) {
  const [showDiscountInput, setShowDiscountInput] = useState(false);
  const [discountValue, setDiscountValue] = useState('');
  const [discountType, setDiscountType] = useState<'percentage' | 'fixed'>('percentage');
  const itemGross = (item.product.isWeightBased
    ? (item.product.pricePerUnit || 0) * (item.weight || 1)
    : item.product.price) * item.quantity;

  const handleDiscountSubmit = () => {
    const value = parseFloat(discountValue);
    if (!isNaN(value) && value > 0) {
      onApplyDiscount(index, value, discountType);
      setShowDiscountInput(false);
      setDiscountValue('');
    }
  };

  return (
    <div className="card p-4 space-y-4">
      <div className="flex items-start justify-between">
        <div className="flex-1 min-w-0">
          <h4 className={`font-medium text-gray-900 truncate ${isTouchMode ? 'text-base' : 'text-sm'}`}>
            {item.product.name}
          </h4>
          <p className={`text-gray-600 ${isTouchMode ? 'text-sm' : 'text-xs'}`}>
            {item.product.isWeightBased ? (
              <>
                {currency} {item.product.pricePerUnit?.toFixed(2)} per {item.product.unit}
                {item.weight && <span className="ml-2">({item.weight} {item.product.unit})</span>}
              </>
            ) : (
              <>{currency} {item.product.price.toFixed(2)} each</>
            )}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500">
            <span>Entered by {item.cashierName || 'cashier not recorded'}</span>
            {canCorrectAttribution && (
              <button type="button" onClick={() => onCorrectAttribution(index)} className="font-semibold text-amber-700 hover:text-amber-900">Correct</button>
            )}
          </div>
          {item.attributionHistory?.length ? (
            <p className="mt-1 break-words text-xs text-blue-700" title={item.attributionHistory.map(change => `${change.correctedAt ? new Date(String(change.correctedAt)).toLocaleString() : ''}: ${change.fromCashierName || 'Unknown'} → ${change.toCashierName}; ${change.reason} (by ${change.correctedByName})`).join('\n')}>
              Corrected by {item.attributionHistory[item.attributionHistory.length - 1].correctedByName}: {item.attributionHistory[item.attributionHistory.length - 1].fromCashierName || 'Unknown'} → {item.attributionHistory[item.attributionHistory.length - 1].toCashierName} · {item.attributionHistory[item.attributionHistory.length - 1].reason}
            </p>
          ) : null}
          {item.discount > 0 && (
            <p className="text-green-600 text-xs font-medium">
              Discount: {item.discountType === 'percentage' ? `${Number((item.discount / itemGross * 100).toFixed(2))}%` : `${currency} ${item.discount.toFixed(2)}`}
            </p>
          )}
        </div>
        <button
          onClick={() => onRemove(index)}
          className="text-red-500 hover:text-red-700 p-2 rounded-lg hover:bg-red-50 transition-colors flex-shrink-0"
          aria-label={`Remove ${item.product.name} from cart`}
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>

      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-3">
          <button
            onClick={() => onUpdateQuantity(index, item.quantity - 1)}
            className={`btn btn-secondary ${
              isTouchMode ? 'touch-friendly' : 'w-8 h-8'
            } flex items-center justify-center`}
            aria-label={`Decrease ${item.product.name} quantity`}
          >
            <Minus className="h-4 w-4" />
          </button>
          <span className={`font-medium min-w-[2rem] text-center ${
            isTouchMode ? 'text-lg' : 'text-base'
          }`}>
            {item.quantity}
          </span>
          <button
            onClick={() => onUpdateQuantity(index, item.quantity + 1)}
            disabled={atStockLimit}
            title={atStockLimit ? 'Stock limit reached' : undefined}
            className={`btn btn-secondary ${
              isTouchMode ? 'touch-friendly' : 'w-8 h-8'
            } flex items-center justify-center disabled:cursor-not-allowed disabled:opacity-40`}
            aria-label={`Increase ${item.product.name} quantity`}
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center space-x-3">
          <button
            onClick={() => setShowDiscountInput(!showDiscountInput)}
            className="text-amber-600 hover:text-amber-800 p-2 rounded-lg hover:bg-amber-50 transition-colors"
            aria-label={`Set discount for ${item.product.name}`}
          >
            <Percent className="h-4 w-4" />
          </button>
          <span className={`font-semibold ${isTouchMode ? 'text-base' : 'text-sm'}`}>
            {currency} {item.subtotal.toFixed(2)}
          </span>
        </div>
      </div>

      {showDiscountInput && (
        <div className="flex items-center space-x-2 pt-3 border-t border-gray-200 animate-slide-up">
          <select
            value={discountType}
            onChange={(e) => setDiscountType(e.target.value as 'percentage' | 'fixed')}
            className="select text-xs w-20"
          >
            <option value="percentage">%</option>
            <option value="fixed">{currency}</option>
          </select>
          <input
            type="number"
            min="0"
            max={discountType === 'percentage' ? 100 : (item.product.isWeightBased ? (item.product.pricePerUnit || 0) * (item.weight || 1) : item.product.price) * item.quantity}
            step="0.01"
            placeholder="Discount"
            value={discountValue}
            onChange={(e) => setDiscountValue(e.target.value)}
            className="input input-sm flex-1"
          />
          <button
            onClick={handleDiscountSubmit}
            className="btn btn-primary btn-sm"
          >
            Apply
          </button>
        </div>
      )}
    </div>
  );
}
