import { cartStockQuantity } from '../../lib/cartStock';
import { calculateSaleTotals } from '../../lib/saleTotals';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ShoppingCart } from 'lucide-react';
import { ProductGrid } from './ProductGrid';
import { Cart } from './Cart';
import { CheckoutModal } from './CheckoutModal';
import { SalesTabManager } from './SalesTabManager';
import { Product } from '../../types';
import { useApp } from '../../context/SupabaseAppContext';
import { useAuth } from '../../context/AuthContext';
import { cashierShiftsService, salesTabsService } from '../../lib/services';
import { swalConfig } from '../../lib/sweetAlert';
import { BillPrint } from './BillPrint';
import { CashierPinModal } from '../auth/CashierPinModal';
import { getSaleLabel } from '../../lib/businessTypes';
import { CashierShiftGate } from './CashierShiftGate';

export function POSTerminal({ onOpenShift = () => {} }: { onOpenShift?: () => void } = {}) {
  const { state, dispatch } = useApp();
  const saleLabel = getSaleLabel(state.settings.businessType);
  const { user, profile } = useAuth();
  const requiresCashierPin = profile?.role === 'cashier';
  const [showCheckout, setShowCheckout] = useState(false);
  const [showMobileCart, setShowMobileCart] = useState(false);
  const [showBill, setShowBill] = useState(false);
  const [billNumber, setBillNumber] = useState('');
  const [showOrderCashierPin, setShowOrderCashierPin] = useState(false);
  const [showBillCashierPin, setShowBillCashierPin] = useState(false);
  const [pendingBillCashierId, setPendingBillCashierId] = useState<string | null>(null);
  const [orderReadyCashierId, setOrderReadyCashierId] = useState<string | null>(null);
  const [pendingProduct, setPendingProduct] = useState<{ product: Product; weight?: number; quantity?: number } | null>(null);
  const previousActiveTab = useRef(state.activeSalesTab);
  const activeTable = state.salesTabs.find(tab => tab.id === state.activeSalesTab);
  const cashierName = user && profile && profile.id === user.id ? profile.name : state.currentUser?.name || profile?.phone || user?.phone || 'Unknown';
  const cartItemCount = state.cart.reduce((sum, item) => sum + item.quantity, 0);

  const addProductToCart = useCallback((product: Product, weight: number | undefined, cashierId: string, cashier: string, quantity = 1) => {
    const latestProduct = state.products.find(entry => entry.id === product.id) || product;
    if (!Number.isSafeInteger(quantity) || quantity <= 0 || (product.isWeightBased && quantity !== 1)) return;
    const increment = product.isWeightBased ? weight ?? 0 : quantity;
    if (!Number.isFinite(increment) || increment <= 0) return;
    const requestedStock = cartStockQuantity(state.cart, product.id) + increment;
    if (latestProduct.trackInventory !== false && requestedStock > latestProduct.stock + 1e-9) {
      swalConfig.warning(`Only ${latestProduct.stock} ${product.unit || 'units'} of ${product.name} are in stock.`);
      return;
    }

    const existingItemIndex = state.cart.findIndex(item => 
      item.product.id === product.id && 
      item.cashierId === cashierId &&
      (product.isWeightBased ? false : true) // For weight-based products, always add new item
    );
    
    if (existingItemIndex >= 0 && !product.isWeightBased) {
      const existingItem = state.cart[existingItemIndex];
      const newQuantity = existingItem.quantity + quantity;
      const itemPrice = product.price;
      const existingTotal = itemPrice * existingItem.quantity;
      const nextTotal = itemPrice * newQuantity;
      const discount = existingItem.discountType === 'percentage' && existingTotal > 0
        ? nextTotal * (existingItem.discount / existingTotal)
        : Math.min(existingItem.discount || 0, nextTotal);
      
      // Only check stock limits if inventory tracking is enabled
      if (latestProduct.trackInventory === false || requestedStock <= latestProduct.stock + 1e-9) {
        const updatedItem = {
          ...existingItem,
          quantity: newQuantity,
          discount,
          subtotal: nextTotal - discount
        };
        dispatch({ type: 'UPDATE_CART_ITEM', payload: { index: existingItemIndex, item: updatedItem } });
      } else {
        swalConfig.warning(`Only ${product.stock} ${product.unit || 'units'} of ${product.name} are in stock.`);
      }
    } else {
      // For weight-based products or new items
      const itemWeight = weight || undefined;
      const price = product.isWeightBased ? (product.pricePerUnit || 0) * (weight || 1) : product.price * quantity;
      
      const newItem = {
        product,
        quantity,
        weight: itemWeight,
        discount: 0,
        discountType: 'percentage' as const,
        subtotal: price,
        cashierId,
        cashierName: cashier,
      };
      dispatch({ type: 'ADD_TO_CART', payload: newItem });
    }

  }, [dispatch, state.cart, state.products]);

  const addToCart = (product: Product, weight?: number, quantity = 1) => {
    if (!user || !profile || profile.id !== user.id) return;
    if (requiresCashierPin && orderReadyCashierId !== user.id) {
      setPendingProduct({ product, weight, quantity });
      setShowOrderCashierPin(true);
      return;
    }
    addProductToCart(product, weight, user.id, profile.name, quantity);
  };

  useEffect(() => {
    if (!pendingProduct || !user || !profile || profile.id !== user.id || orderReadyCashierId !== user.id) return;
    if (state.loading || !state.activeSalesTab) return;
    addProductToCart(pendingProduct.product, pendingProduct.weight, user.id, profile.name, pendingProduct.quantity);
    setPendingProduct(null);
  }, [addProductToCart, orderReadyCashierId, pendingProduct, profile, state.activeSalesTab, state.loading, user]);

  useEffect(() => {
    if (!pendingBillCashierId || !user || !profile || user.id !== pendingBillCashierId || profile.id !== user.id) return;
    setBillNumber(current => current || `BILL-${Date.now()}`);
    setShowBill(true);
    setPendingBillCashierId(null);
  }, [pendingBillCashierId, profile, user]);

  useEffect(() => {
    const previousTab = previousActiveTab.current;
    previousActiveTab.current = state.activeSalesTab;
    if (!previousTab || !state.activeSalesTab || previousTab === state.activeSalesTab) return;
    setOrderReadyCashierId(null);
    setPendingProduct(null);
    setBillNumber('');
  }, [state.activeSalesTab]);

  useEffect(() => {
    if (state.cart.length === 0) setBillNumber('');
  }, [state.cart.length]);

  const handleCheckout = async () => {
    if (!user) return;
    try {
      const activeShift = await cashierShiftsService.getActive(user.id);
      if (!activeShift) {
        swalConfig.warning('Open a cashier shift before completing a sale. Use the Shifts tab to start a shift.');
        return;
      }
    } catch (error) {
      console.error('Unable to verify cashier shift:', error);
      swalConfig.error('Unable to verify your cashier shift. Please try again.');
      return;
    }
    setShowCheckout(true);
  };

  const handleCheckoutComplete = () => {
    setShowCheckout(false);
    setShowMobileCart(false);
    
    // Clear current tab after successful checkout
    if (state.activeSalesTab) {
      const paidTabId = state.activeSalesTab;
      dispatch({
        type: 'UPDATE_SALES_TAB',
        payload: {
          id: paidTabId,
          updates: { cart: [], selectedCustomer: null }
        }
      });
      void salesTabsService.update(paidTabId, { cart: [], selectedCustomer: null }).catch(error => {
        console.error('Unable to clear paid table bill:', error);
      });
    }
  };

  const saveTableOrder = async () => {
    if (state.cart.length === 0 || !user) return;

    if (requiresCashierPin) {
      const confirmation = await swalConfig.confirm(
        'Confirm cashier',
        `This ${saleLabel.toLowerCase()} order will stay open for ${activeTable?.name || 'this sale'}. New items are attributed to ${cashierName}. If another cashier is using this device, cancel and switch cashier from the header first.`,
        `Save ${saleLabel.toLowerCase()} order`
      );
      if (!confirmation.isConfirmed) return;
    }

    try {
      if (!state.activeSalesTab) throw new Error(`Choose a ${saleLabel.toLowerCase()} before saving this order.`);
      await salesTabsService.update(state.activeSalesTab, {
        cart: state.cart,
        selectedCustomer: state.selectedCustomer,
      });
      setOrderReadyCashierId(null);
      swalConfig.success(`Order saved for ${activeTable?.name || saleLabel.toLowerCase()} and is still pending payment.`);
    } catch (error) {
      console.error('Error saving table order:', error);
      swalConfig.error(`Failed to save this ${saleLabel.toLowerCase()} order. Please try again.`);
    }
  };

  const printCustomerBill = () => {
    if (!user || !profile || profile.id !== user.id || state.cart.length === 0) return;
    if (!requiresCashierPin || orderReadyCashierId === user.id) {
      setBillNumber(current => current || `BILL-${Date.now()}`);
      setShowBill(true);
      return;
    }
    setShowBillCashierPin(true);
  };

  const { subtotal: billSubtotal, discountAmount: billDiscount, taxAmount: billTax, total: billTotal } = calculateSaleTotals(state.cart, state.settings.taxRate);

  return (
    <CashierShiftGate onOpenShift={onOpenShift}>
    <div className="relative flex h-full min-h-0 flex-col bg-gray-50 lg:flex-row">
      <SalesTabManager />
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <ProductGrid onAddToCart={addToCart} />
        <Cart className="hidden lg:flex" onCheckout={handleCheckout} onSaveOrder={saveTableOrder} onPrintBill={printCustomerBill} />

        <button
          type="button"
          onClick={() => setShowMobileCart(true)}
          className="touch-target fixed bottom-5 right-5 z-30 inline-flex items-center gap-3 rounded-full bg-rose-950 px-5 py-3 font-semibold text-white shadow-xl transition hover:bg-rose-900 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:ring-offset-2 lg:hidden"
          aria-label={`Open cart with ${cartItemCount} items`}
        >
          <ShoppingCart className="h-5 w-5" />
          <span>Cart · {cartItemCount}</span>
          {cartItemCount > 0 && <span className="border-l border-white/25 pl-3 text-amber-200">{state.settings.currency} {billTotal.toFixed(2)}</span>}
        </button>

        {showMobileCart && (
          <div className="absolute inset-0 z-40 flex items-stretch justify-end bg-gray-950/40 p-2 sm:p-4 lg:hidden">
          <Cart className="flex w-full max-w-md overflow-hidden rounded-2xl shadow-2xl" onCheckout={handleCheckout} onSaveOrder={saveTableOrder} onPrintBill={printCustomerBill} onClose={() => setShowMobileCart(false)} />
          </div>
        )}
        
        <CheckoutModal
          isOpen={showCheckout}
          onClose={() => setShowCheckout(false)}
          onComplete={handleCheckoutComplete}
        />

        {showBill && activeTable && (
          <BillPrint
            tableName={activeTable.name}
            billNumber={billNumber || `BILL-${Date.now()}`}
            items={state.cart}
            customerName={state.selectedCustomer?.name}
            cashierName={cashierName}
            subtotal={billSubtotal}
            discountAmount={billDiscount}
            taxAmount={billTax}
            total={billTotal}
            onClose={() => setShowBill(false)}
          />
        )}

        {requiresCashierPin && showOrderCashierPin && (
          <CashierPinModal
            title="Confirm cashier before ordering"
            description={`Authenticate before adding items to ${activeTable?.name || saleLabel.toLowerCase()}.`}
            buttonLabel="Start order"
            onClose={() => { setShowOrderCashierPin(false); setPendingProduct(null); }}
            onSuccess={cashierId => {
              setOrderReadyCashierId(cashierId);
              setShowOrderCashierPin(false);
            }}
          />
        )}

        {requiresCashierPin && showBillCashierPin && (
          <CashierPinModal
            title="Confirm cashier before printing"
            description={`Authenticate the cashier giving the bill for ${activeTable?.name || saleLabel.toLowerCase()}.`}
            buttonLabel="Print customer bill"
            onClose={() => setShowBillCashierPin(false)}
            onSuccess={cashierId => {
              setPendingBillCashierId(cashierId);
              setShowBillCashierPin(false);
            }}
          />
        )}
      </div>
    </div>
    </CashierShiftGate>
  );
}
