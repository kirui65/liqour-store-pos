import { cartStockQuantity } from '../../lib/cartStock';
import { calculateSaleTotals } from '../../lib/saleTotals';
import { useState, useEffect, useRef } from 'react';
import { X, Banknote, Smartphone, Landmark, Check, Gift, ShieldCheck, ArrowLeft, Plus, Minus, Trash2 } from 'lucide-react';
import { AcceptedPaymentMethod, Sale, AppliedDiscount, CartItem } from '../../types';
import { useApp, checkDiscountEligibility, useInvoiceGeneration } from '../../context/SupabaseAppContext';
import { useAuth } from '../../context/AuthContext';
import { ReceiptPrint } from './ReceiptPrint';
import { cashierShiftsService, salesService, customersService, productsService } from '../../lib/services';
import { supabase } from '../../lib/supabase';
import { swalConfig } from '../../lib/sweetAlert';
import { preparePaymentSound } from '../../lib/paymentSound';
import { CashierPinModal } from '../auth/CashierPinModal';
import { getSaleLabel } from '../../lib/businessTypes';

function checkoutFailureMessage(error: unknown) {
  const message = error && typeof error === 'object' && 'message' in error
    ? String((error as { message?: unknown }).message || '')
    : '';
  if (message.includes('already saved with different details')) return message;
  if (message.includes('Insufficient stock')) return 'Stock changed while this order was open. Review the cart and try again.';
  if (message.includes('credit available')) return 'The customer no longer has enough credit available for this sale.';
  if (message.includes('open shift')) return 'Open a cashier shift before completing this sale.';
  if (message.includes('subtotal') || message.includes('product prices')) return 'A product price changed. Review the cart before retrying.';
  return 'Payment could not be recorded. No sale was saved; please retry or ask a manager for help.';
}

interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  onComplete: (sale: Sale) => void;
}

const ACCEPTED_PAYMENT_METHODS = [
  { id: 'cash', label: 'Cash', icon: Banknote },
  { id: 'mpesa', label: 'M-Pesa', icon: Smartphone },
  { id: 'bank', label: 'Bank', icon: Landmark },
] as const;

export function CheckoutModal({ isOpen, onClose, onComplete }: CheckoutModalProps) {
  const { state, dispatch } = useApp();
  const { user, profile } = useAuth();
  const activeTabForDisplay = state.salesTabs.find(tab => tab.id === state.activeSalesTab);
  const activeTabOwnerName = activeTabForDisplay?.userId
    ? state.users.find(account => account.id === activeTabForDisplay.userId)?.name
    : undefined;
  const isPrivilegedUser = profile?.role === 'admin' || profile?.role === 'manager';
  const requiresCashierPin = profile?.role === 'cashier';
  const generateInvoice = useInvoiceGeneration();
  const [paymentMethod, setPaymentMethod] = useState<AcceptedPaymentMethod>('cash');
  const [mpesaPhone, setMpesaPhone] = useState('');
  const [lipwaAttemptId, setLipwaAttemptId] = useState<string | null>(null);
  const [lipwaStatus, setLipwaStatus] = useState<'idle' | 'pending' | 'succeeded' | 'failed'>('idle');
  const [lipwaMessage, setLipwaMessage] = useState('');
  const [lipwaReceipt, setLipwaReceipt] = useState('');
  const [amountPaid, setAmountPaid] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [showReceipt, setShowReceipt] = useState(false);
  const [showCashierPin, setShowCashierPin] = useState(false);
  const [cashierConfirmedId, setCashierConfirmedId] = useState<string | null>(null);
  const [completedSale, setCompletedSale] = useState<Sale | null>(null);
  const [appliedDiscounts, setAppliedDiscounts] = useState<AppliedDiscount[]>([]);
  const [freeGifts, setFreeGifts] = useState<CartItem[]>([]);
  const [showDiscountAlert, setShowDiscountAlert] = useState(false);
  const [ageVerified, setAgeVerified] = useState(false);
  const [checkoutStep, setCheckoutStep] = useState<'review' | 'payment'>('review');
  const needsCashierConfirmation = requiresCashierPin && cashierConfirmedId !== user?.id;
  const paymentInFlight = useRef(false);
  const pendingInvoice = useRef<string | null>(null);
  const checkoutWasOpen = useRef(false);

  // Calculate totals
  const { subtotal, discountAmount: manualDiscount } = calculateSaleTotals(state.cart, state.settings.taxRate);
  const netAfterManual = Math.max(0, subtotal - manualDiscount);

  // A PIN confirmation refreshes the auth profile (or switches to the confirming
  // cashier). Reset only when checkout actually opens, so that confirmation
  // cannot erase the cart step, payment, or confirmation state.
  useEffect(() => {
    if (isOpen && !checkoutWasOpen.current) {
      pendingInvoice.current = null;
      setAmountPaid('');
      setMpesaPhone(profile?.phone || user?.phone || '');
      setLipwaAttemptId(null);
      setLipwaStatus('idle');
      setLipwaMessage('');
      setLipwaReceipt('');
      setIsProcessing(false);
      setShowReceipt(false);
      setCompletedSale(null);
      setShowCashierPin(false);
      setCashierConfirmedId(null);
      setAppliedDiscounts([]);
      setFreeGifts([]);
      setShowDiscountAlert(false);
      setAgeVerified(false);
      setCheckoutStep('review');
      setPaymentMethod('cash');
    }
    checkoutWasOpen.current = isOpen;
  }, [isOpen, profile?.phone, user?.phone]);

  useEffect(() => {
    if (!isOpen || paymentMethod !== 'mpesa' || !lipwaAttemptId || lipwaStatus !== 'pending') return;
    let stopped = false;
    let timer: number | undefined;
    const checkPayment = async () => {
      try {
        const { data, error } = await supabase.functions.invoke<{
          status: 'pending' | 'succeeded' | 'failed';
          mpesa_receipt?: string | null;
          error?: string;
        }>('check-lipwa-payment', { body: { attempt_id: lipwaAttemptId } });
        if (error) throw error;
        if (data?.error) throw new Error(data.error);
        if (stopped) return;
        if (data?.status === 'succeeded') {
          setLipwaStatus('succeeded');
          setLipwaReceipt(data.mpesa_receipt || '');
          setLipwaMessage(data.mpesa_receipt
            ? `Payment confirmed · M-Pesa receipt ${data.mpesa_receipt}. Complete the sale to print the receipt.`
            : 'Payment confirmed. Complete the sale to print the receipt.');
        } else if (data?.status === 'failed') {
          setLipwaStatus('failed');
          setLipwaMessage('Lipwa reported that payment did not complete. Send a new prompt to retry.');
        } else {
          timer = window.setTimeout(checkPayment, 3500);
        }
      } catch (error) {
        if (!stopped) {
          setLipwaMessage(error instanceof Error ? error.message : 'Could not check Lipwa payment status.');
          timer = window.setTimeout(checkPayment, 5000);
        }
      }
    };
    timer = window.setTimeout(checkPayment, 2500);
    return () => {
      stopped = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [isOpen, paymentMethod, lipwaAttemptId, lipwaStatus]);

  // Check for applicable automatic discounts
  useEffect(() => {
    if (!isOpen) return;
    if (state.cart.length === 0) {
      setAppliedDiscounts([]);
      setFreeGifts([]);
      setShowDiscountAlert(false);
      return;
    }

    const eligibleDiscounts: AppliedDiscount[] = [];
    const gifts: CartItem[] = [];
    let remainingDiscountable = netAfterManual;

    state.discounts.forEach(discount => {
      if (checkDiscountEligibility(
        discount, 
        state.cart, 
        state.selectedCustomer, 
        paymentMethod, 
        netAfterManual,
        undefined
      )) {
        if (discount.type === 'free_gift' && discount.freeGiftProducts) {
          // Add free gifts
          discount.freeGiftProducts.forEach(productId => {
            const product = state.products.find(p => p.id === productId);
            if (product) {
              gifts.push({
                product,
                quantity: 1,
                discount: 0,
                discountType: 'fixed',
                subtotal: 0,
              });
            }
          });
          
          eligibleDiscounts.push({
            discountId: discount.id,
            discountName: discount.name,
            discountAmount: 0,
            type: 'free_gift',
          });
        } else {
          // Calculate discount amount
          let discountAmount = 0;
          if (discount.type === 'percentage') {
            discountAmount = (netAfterManual * discount.value) / 100;
            if (discount.maxDiscount != null) {
              discountAmount = Math.min(discountAmount, discount.maxDiscount);
            }
          } else if (discount.type === 'fixed') {
            discountAmount = discount.value;
          }
          discountAmount = Math.min(discountAmount, remainingDiscountable);

          if (discountAmount > 0) {
            remainingDiscountable = Math.max(0, remainingDiscountable - discountAmount);
            eligibleDiscounts.push({
              discountId: discount.id,
              discountName: discount.name,
              discountAmount,
              type: discount.type,
            });
          }
        }
      }
    });

    setAppliedDiscounts(eligibleDiscounts);
    setFreeGifts(gifts);
    setShowDiscountAlert(eligibleDiscounts.length > 0);
  }, [isOpen, state.cart, state.selectedCustomer, paymentMethod, netAfterManual, state.discounts, state.products]);

  const totalAutoDiscount = appliedDiscounts.reduce((sum, discount) => sum + discount.discountAmount, 0);
  const { discountAmount: totalDiscount, taxAmount, total } = calculateSaleTotals(state.cart, state.settings.taxRate, totalAutoDiscount);
  const change = parseFloat(amountPaid) - total;
  const requiresAgeVerification = [...state.cart, ...freeGifts].some(item => item.product.ageRestricted === true);

  // Check if payment can be processed
  const canProcessPayment = () => {
    if (isProcessing || state.cart.length === 0 || totalDiscount > subtotal || !Number.isFinite(total) || total < 0) return false;
    if (requiresAgeVerification && !ageVerified) return false;
    
    if (paymentMethod === 'cash') return Boolean(amountPaid && parseFloat(amountPaid) >= total);
    if (paymentMethod === 'mpesa') {
      const phone = mpesaPhone.trim().replace(/[\s()-]/g, '');
      return /^\+?(?:254|0)(?:7|1)\d{8}$/.test(phone)
        && Math.abs(total - Math.round(total)) < 0.0001
        && Math.round(total) >= 10;
    }
    return paymentMethod === 'bank';
  };

  const updateReviewQuantity = (index: number, quantity: number) => {
    const item = state.cart[index];
    if (!item) return;

    if (quantity <= 0) {
      dispatch({ type: 'REMOVE_FROM_CART', payload: index });
      return;
    }

    const latestProduct = state.products.find(product => product.id === item.product.id) || item.product;
    const requestedStock = cartStockQuantity(state.cart, item.product.id, index)
      + (item.product.isWeightBased ? (item.weight ?? 1) * quantity : quantity);
    if (latestProduct.trackInventory !== false && requestedStock > latestProduct.stock + 1e-9) {
      swalConfig.warning(`Only ${item.product.stock} ${item.product.unit || 'units'} of ${item.product.name} are in stock.`);
      return;
    }

    const unitPrice = item.product.isWeightBased
      ? (item.product.pricePerUnit || 0) * (item.weight || 1)
      : item.product.price;
    const previousTotal = unitPrice * item.quantity;
    const nextTotal = unitPrice * quantity;
    const discount = item.discountType === 'percentage' && previousTotal > 0
      ? nextTotal * (item.discount / previousTotal)
      : Math.min(item.discount || 0, nextTotal);
    const updatedItem = {
      ...item,
      quantity,
      discount,
      subtotal: nextTotal - discount,
    };
    dispatch({ type: 'UPDATE_CART_ITEM', payload: { index, item: updatedItem } });
  };

  // Don't render anything if modal is not open and no receipt to show
  if (!isOpen && !showReceipt) return null;

  const handlePayment = async () => {
    if (paymentInFlight.current || !canProcessPayment()) return;
    if (!user || !profile || profile.id !== user.id) return;
    if (needsCashierConfirmation) {
      setShowCashierPin(true);
      return;
    }
    paymentInFlight.current = true;
    const cashierName = state.currentUser?.name || profile?.name || profile?.phone || user?.phone || 'Unknown';
    const activeTable = state.salesTabs.find(tab => tab.id === state.activeSalesTab);
    const playSuccessSound = preparePaymentSound();
    let providerConfirmed = paymentMethod === 'mpesa' && lipwaStatus === 'succeeded';
    let providerReceipt = lipwaReceipt;
    setIsProcessing(true);
    
    try {
      const activeShift = user ? await cashierShiftsService.getActive(user.id) : null;
      if (!activeShift) {
        setIsProcessing(false);
        swalConfig.warning('This sale cannot be completed without an open cashier shift.');
        return;
      }

      let paidLipwaAttemptId: string | undefined;
      if (paymentMethod === 'mpesa') {
        if (!lipwaAttemptId || lipwaStatus === 'failed') {
          const { data, error } = await supabase.functions.invoke<{
            started: boolean;
            attempt_id: string;
            message?: string;
            error?: string;
          }>('start-lipwa-payment', {
            body: {
              payment_kind: 'pos',
              amount_kes: Math.round(total),
              phone_number: mpesaPhone.trim(),
            },
          });
          if (error) throw error;
          if (data?.error) throw new Error(data.error);
          if (!data?.started || !data.attempt_id) throw new Error('Lipwa did not start the M-Pesa prompt.');
          setLipwaAttemptId(data.attempt_id);
          setLipwaStatus('pending');
          setLipwaMessage(data.message || 'M-Pesa prompt sent. Approve it on the phone to continue.');
          setIsProcessing(false);
          return;
        }

        const { data, error } = await supabase.functions.invoke<{
          status: 'pending' | 'succeeded' | 'failed';
          mpesa_receipt?: string | null;
          error?: string;
        }>('check-lipwa-payment', { body: { attempt_id: lipwaAttemptId } });
        if (error) throw error;
        if (data?.error) throw new Error(data.error);
        if (data?.status !== 'succeeded') {
          if (data?.status === 'failed') {
            setLipwaStatus('failed');
            setLipwaMessage('Lipwa reported that payment did not complete. Send a new prompt to retry.');
          } else {
            setLipwaStatus('pending');
            setLipwaMessage('Payment is still pending. Approve the M-Pesa prompt on the phone.');
          }
          setIsProcessing(false);
          return;
        }
        setLipwaStatus('succeeded');
        providerConfirmed = true;
        providerReceipt = data.mpesa_receipt || providerReceipt;
        setLipwaReceipt(providerReceipt);
        setLipwaMessage(providerReceipt
          ? `Payment confirmed · M-Pesa receipt ${providerReceipt}. Completing the sale…`
          : 'Payment confirmed. Completing the sale…');
        paidLipwaAttemptId = lipwaAttemptId;
      }

      const invoiceNumber = pendingInvoice.current ?? await generateInvoice();
      pendingInvoice.current = invoiceNumber;
      
      const sale: Sale = {
        id: Date.now().toString(),
        invoiceNumber,
        customerId: state.selectedCustomer?.id,
        customerName: state.selectedCustomer?.name,
        items: state.cart,
        subtotal,
        discountAmount: totalDiscount,
        taxAmount,
        total,
        paymentMethod,
        lipwaPaymentAttemptId: paidLipwaAttemptId,
        status: 'completed',
        cashier: cashierName,
        cashierId: user?.id,
        tableName: activeTable?.name,
        timestamp: new Date(),
        receiptNumber: invoiceNumber,
        ageVerified: requiresAgeVerification ? ageVerified : false,
        shiftId: activeShift.id,
        appliedDiscounts,
        freeGifts: freeGifts.length > 0 ? freeGifts : undefined,
      };

      // Save sale to Supabase and update local state
      const savedSale = await salesService.create(sale);
      dispatch({ type: 'ADD_SALE', payload: savedSale });

      // Stock and customer balances are committed atomically by database triggers
      // with the sale, then refreshed for this POS session.
      try {
        const [products, customers] = await Promise.all([
          productsService.getAll(),
          customersService.getAll(),
        ]);
        dispatch({ type: 'SET_PRODUCTS', payload: products });
        dispatch({ type: 'SET_CUSTOMERS', payload: customers });
      } catch (refreshError) {
        console.error('Sale was saved, but stock/customer data could not be refreshed:', refreshError);
      }

      dispatch({ type: 'CLEAR_CART' });
      setLipwaAttemptId(null);
      setLipwaStatus('idle');
      setLipwaMessage('');
      setLipwaReceipt('');
      
      setCompletedSale(savedSale);
      onComplete(savedSale);
      setIsProcessing(false);
      
      // Always show receipt print modal after successful payment
      playSuccessSound();
      setShowReceipt(true);
    } catch (error) {
      console.error('Payment processing error:', error);
      setIsProcessing(false);
      swalConfig.error(providerConfirmed
        ? `Lipwa confirmed the payment${providerReceipt ? ` (${providerReceipt})` : ''}, but the sale could not be saved. Do not send another prompt. Ask a manager to verify the payment and complete or refund the sale.`
        : checkoutFailureMessage(error));
    } finally {
      paymentInFlight.current = false;
    }
  };

  const handleCloseModal = () => {
    setShowReceipt(false);
    setCompletedSale(null);
    onClose();
  };

  const isTouchMode = state.settings.interfaceMode === 'touch';

  return (
    <>
      {/* Only show checkout modal when receipt is not being shown and modal is open */}
      {!showReceipt && isOpen && (
        <div className="modal-overlay">
          <div className={`modal ${checkoutStep === 'review' ? 'max-w-2xl' : isTouchMode ? 'max-w-lg' : 'max-w-md'}`}>
            {/* Header */}
            <div className="modal-header">
              <h2 className={`font-bold text-gray-900 ${isTouchMode ? 'text-xl' : 'text-lg'}`}>
                {checkoutStep === 'review' ? 'Review Order' : 'Complete Payment'}
              </h2>
              <button
                onClick={onClose}
                disabled={isProcessing || lipwaStatus === 'pending' || lipwaStatus === 'succeeded'}
                className="text-gray-400 hover:text-gray-600 p-2 rounded-xl hover:bg-gray-100 transition-colors disabled:opacity-50"
              >
                <X className="h-6 w-6" />
              </button>
            </div>

            {checkoutStep === 'review' ? (
              <>
                <div className="modal-body space-y-5">
                  <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
                    <h3 className="font-semibold text-amber-950">Confirm the products before checkout</h3>
                    <p className="mt-1 text-sm text-amber-900">Change quantities, remove an item, or return to the product grid to add more.</p>
                    <p className="mt-2 text-sm font-semibold text-amber-950">{getSaleLabel(state.settings.businessType)}: {state.salesTabs.find(tab => tab.id === state.activeSalesTab)?.name || 'Sale'} · Cashier: {state.currentUser?.name || profile?.name || profile?.phone || user?.phone || 'Unknown'}</p>
                  </div>

                  {state.selectedCustomer && (
                    <div className="rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm">
                      <span className="text-gray-500">Customer: </span>
                      <span className="font-medium text-gray-900">{state.selectedCustomer.name}</span>
                    </div>
                  )}

                  <div className="max-h-80 space-y-3 overflow-y-auto pr-1">
                    {state.cart.map((item, index) => {
                      const unitPrice = item.product.isWeightBased
                        ? (item.product.pricePerUnit || 0) * (item.weight || 1)
                        : item.product.price;
                      const latestProduct = state.products.find(product => product.id === item.product.id) || item.product;
                      const nextStockUsage = cartStockQuantity(state.cart, item.product.id)
                        + (item.product.isWeightBased ? item.weight ?? 1 : 1);
                      const atStockLimit = latestProduct.trackInventory !== false && nextStockUsage > latestProduct.stock + 1e-9;

                      return (
                        <div key={`${item.product.id}-${index}`} className="rounded-2xl border border-gray-200 bg-white p-4">
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-semibold text-gray-900">{item.product.name}</p>
                              <p className="mt-1 text-sm text-gray-500">
                                {state.settings.currency} {unitPrice.toFixed(2)} each
                                {item.weight ? ` · ${item.weight} ${item.product.unit || 'unit'}` : ''}
                              </p>
                              {latestProduct.trackInventory !== false && (
                                <p className="mt-1 text-xs text-gray-500">In stock: {latestProduct.stock} {latestProduct.unit || 'units'}</p>
                              )}
                            </div>

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                aria-label={`Decrease ${item.product.name} quantity`}
                                onClick={() => updateReviewQuantity(index, item.quantity - 1)}
                                className="btn btn-secondary h-10 w-10 justify-center p-0"
                              >
                                <Minus className="h-4 w-4" />
                              </button>
                              <span className="min-w-8 text-center font-semibold text-gray-900">{item.quantity}</span>
                              <button
                                type="button"
                                aria-label={`Increase ${item.product.name} quantity`}
                                onClick={() => updateReviewQuantity(index, item.quantity + 1)}
                                disabled={atStockLimit}
                                className="btn btn-secondary h-10 w-10 justify-center p-0 disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                <Plus className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Remove ${item.product.name}`}
                                onClick={() => updateReviewQuantity(index, 0)}
                                className="ml-1 rounded-xl p-2 text-red-600 transition-colors hover:bg-red-50 hover:text-red-800"
                              >
                                <Trash2 className="h-5 w-5" />
                              </button>
                            </div>
                          </div>
                          <div className="mt-3 flex justify-between border-t border-gray-100 pt-3 text-sm">
                            <span className="text-gray-500">Line total</span>
                            <span className="font-semibold text-gray-900">{state.settings.currency} {item.subtotal.toFixed(2)}</span>
                          </div>
                        </div>
                      );
                    })}

                    {freeGifts.map((gift, index) => (
                      <div key={`review-gift-${gift.product.id}-${index}`} className="flex items-center justify-between rounded-2xl border border-green-200 bg-green-50 p-4 text-sm">
                        <div className="flex min-w-0 items-center gap-3">
                          <Gift className="h-5 w-5 shrink-0 text-green-700" />
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-green-900">{gift.product.name}</p>
                            <p className="text-green-700">Promotional gift · quantity {gift.quantity}</p>
                          </div>
                        </div>
                        <span className="font-semibold text-green-800">FREE</span>
                      </div>
                    ))}

                    {state.cart.length === 0 && (
                      <div className="rounded-2xl border border-dashed border-gray-300 p-8 text-center text-gray-500">
                        The order is empty. Return to the product grid to add items.
                      </div>
                    )}
                  </div>

                  <div className="space-y-2 border-t border-gray-200 pt-4 text-sm">
                    <div className="flex justify-between text-gray-600">
                      <span>Subtotal</span>
                      <span>{state.settings.currency} {subtotal.toFixed(2)}</span>
                    </div>
                    {totalDiscount > 0 && (
                      <div className="flex justify-between text-green-700">
                        <span>Discounts</span>
                        <span>-{state.settings.currency} {totalDiscount.toFixed(2)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-gray-600">
                      <span>Tax</span>
                      <span>{state.settings.currency} {taxAmount.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between border-t border-gray-200 pt-3 text-lg font-bold text-gray-900">
                      <span>Total to pay</span>
                      <span>{state.settings.currency} {total.toFixed(2)}</span>
                    </div>
                  </div>
                </div>

                <div className="modal-footer flex-col-reverse gap-3 sm:flex-row sm:justify-between">
                  <button
                    type="button"
                    onClick={onClose}
                    className="btn btn-secondary btn-md w-full sm:w-auto"
                  >
                    Add more products
                  </button>
                  <button
                    type="button"
                    onClick={() => setCheckoutStep('payment')}
                    disabled={state.cart.length === 0}
                    className="btn btn-success btn-md w-full justify-center sm:w-auto disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Confirm order &amp; continue to payment
                  </button>
                </div>
              </>
            ) : (
              <>
            <div className="modal-body space-y-6">
              {/* Discount Alert */}
              {showDiscountAlert && appliedDiscounts.length > 0 && (
                <div className="bg-green-50 border border-green-200 rounded-xl p-4 animate-slide-up">
                  <div className="flex items-start space-x-3">
                    <Gift className="h-5 w-5 text-green-600 flex-shrink-0 mt-0.5" />
                    <div className="flex-1">
                      <h4 className="font-semibold text-green-800 mb-2">Discounts Applied!</h4>
                      <div className="space-y-1">
                        {appliedDiscounts.map((discount, index) => (
                          <div key={index} className="text-sm text-green-700">
                            <span className="font-medium">{discount.discountName}</span>
                            {discount.type !== 'free_gift' && (
                              <span className="ml-2">- {state.settings.currency} {discount.discountAmount.toFixed(2)}</span>
                            )}
                          </div>
                        ))}
                        {freeGifts.length > 0 && (
                          <div className="text-sm text-green-700">
                            <span className="font-medium">Free Gifts: </span>
                            {freeGifts.map(gift => gift.product.name).join(', ')}
                          </div>
                        )}
                      </div>
                    </div>
                    <button
                      onClick={() => setShowDiscountAlert(false)}
                      className="text-green-600 hover:text-green-800"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* Order Summary */}
              <div>
                <h3 className={`font-semibold text-gray-900 mb-4 ${isTouchMode ? 'text-lg' : 'text-base'}`}>
                  Order Summary
                </h3>
                
                <div className="space-y-2 mb-4 max-h-32 overflow-y-auto">
                  {state.cart.map((item, index) => (
                    <div key={index} className="flex justify-between text-sm">
                      <span className="truncate flex-1 mr-2">
                        {item.product.name} × {item.weight ? `${item.weight}${item.product.unit}` : item.quantity}
                      </span>
                      <span className="font-medium">{state.settings.currency} {item.subtotal.toFixed(2)}</span>
                    </div>
                  ))}
                  {freeGifts.map((gift, index) => (
                    <div key={`gift-${index}`} className="flex justify-between text-sm text-green-600">
                      <span className="truncate flex-1 mr-2">
                        🎁 {gift.product.name} × {gift.quantity} (FREE)
                      </span>
                      <span className="font-medium">{state.settings.currency} 0.00</span>
                    </div>
                  ))}
                </div>

                <div className="space-y-2 pt-4 border-t border-gray-200">
                  <div className="flex justify-between">
                    <span>Subtotal:</span>
                    <span className="font-medium">{state.settings.currency} {subtotal.toFixed(2)}</span>
                  </div>
                  {totalDiscount > 0 && (
                    <div className="flex justify-between text-green-600">
                      <span>Total Discount:</span>
                      <span className="font-medium">-{state.settings.currency} {totalDiscount.toFixed(2)}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span>Tax ({state.settings.taxRate}%):</span>
                    <span className="font-medium">{state.settings.currency} {taxAmount.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-lg font-bold pt-2 border-t border-gray-200">
                    <span>Total:</span>
                    <span>{state.settings.currency} {total.toFixed(2)}</span>
                  </div>
                </div>
              </div>

              {requiresAgeVerification && (
                <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4">
                  <div className="flex items-start gap-3">
                    <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-amber-800" />
                    <div className="flex-1">
                      <h3 className="font-semibold text-amber-950">Age-restricted items in this sale</h3>
                      <p className="mt-1 text-sm text-amber-900">
                        Check valid identification and confirm the customer meets the legal purchase age for your location.
                      </p>
                      <label className="mt-3 flex cursor-pointer items-start gap-2 text-sm font-medium text-amber-950">
                        <input
                          type="checkbox"
                          checked={ageVerified}
                          onChange={(event) => setAgeVerified(event.target.checked)}
                          disabled={isProcessing}
                          className="mt-0.5 h-4 w-4 rounded border-amber-400 text-amber-700 focus:ring-amber-600"
                        />
                        I checked the customer’s ID and verified their age.
                      </label>
                    </div>
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-950">
                <p className="font-semibold">Payment cashier: {state.currentUser?.name || profile?.name || profile?.phone || user?.phone || 'Unknown'}</p>
                <p className="mt-1">{getSaleLabel(state.settings.businessType)}: {activeTabForDisplay?.name || 'Sale'}</p>
                {isPrivilegedUser && activeTabOwnerName && activeTabForDisplay?.userId !== user?.id && (
                  <p className="mt-1">Saved by cashier: {activeTabOwnerName}</p>
                )}
                <p className="mt-1 text-xs">The payment will be recorded under this cashier. Close checkout and switch cashier if needed.</p>
              </div>

              {totalDiscount > subtotal && (
                <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">Discounts exceed the order subtotal. Ask a manager to adjust the discount rules before payment.</p>
              )}

              {/* Payment Method */}
              <div>
                <h3 className={`font-semibold text-gray-900 mb-4 ${isTouchMode ? 'text-lg' : 'text-base'}`}>
                  Payment Method
                </h3>
                
                <div className="grid grid-cols-3 gap-3">
                  {ACCEPTED_PAYMENT_METHODS.map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      onClick={() => setPaymentMethod(id)}
                      disabled={isProcessing || ((lipwaStatus === 'pending' || lipwaStatus === 'succeeded') && id !== 'mpesa')}
                      className={`flex flex-col items-center space-y-2 p-4 rounded-2xl border-2 transition-all ${
                        paymentMethod === id
                          ? 'border-amber-500 bg-amber-50 text-amber-700'
                          : 'border-gray-200 hover:border-gray-300'
                      } cursor-pointer ${isTouchMode ? 'min-h-[80px]' : 'min-h-[70px]'}`}
                    >
                      <Icon className={`${isTouchMode ? 'h-6 w-6' : 'h-5 w-5'}`} />
                      <span className={`font-medium ${isTouchMode ? 'text-sm' : 'text-xs'}`}>
                        {label}
                      </span>
                    </button>
                  ))}
                </div>

              </div>

              {/* Cash Payment */}
              {paymentMethod === 'cash' && (
                <div>
                  <h3 className={`font-semibold text-gray-900 mb-4 ${isTouchMode ? 'text-lg' : 'text-base'}`}>
                    Cash Payment
                  </h3>
                  
                  <div className="space-y-4">
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-2">
                        Amount Received *
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={amountPaid}
                        onChange={(e) => setAmountPaid(e.target.value)}
                        className={`input ${isTouchMode ? 'h-12 text-lg' : 'h-11'}`}
                        placeholder={`Minimum: ${state.settings.currency} ${total.toFixed(2)}`}
                        disabled={isProcessing}
                      />
                    </div>
                    
                    {amountPaid && parseFloat(amountPaid) >= total && (
                      <div className="bg-green-50 border border-green-200 rounded-xl p-4">
                        <div className="flex justify-between items-center">
                          <span className="font-semibold text-green-800">Change Due:</span>
                          <span className="text-lg font-bold text-green-800">
                            {state.settings.currency} {change.toFixed(2)}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {(paymentMethod === 'mpesa' || paymentMethod === 'bank') && (
                <div>
                  <h3 className={`font-semibold text-gray-900 mb-4 ${isTouchMode ? 'text-lg' : 'text-base'}`}>
                    {paymentMethod === 'mpesa' ? 'M-Pesa Payment' : 'Bank Payment'}
                  </h3>
                  {paymentMethod === 'mpesa' ? (
                    <div className="space-y-3">
                      <label className="block text-sm font-medium text-gray-700">Customer M-Pesa phone number
                        <input
                          type="tel"
                          inputMode="tel"
                          autoComplete="tel"
                          value={mpesaPhone}
                          onChange={event => setMpesaPhone(event.target.value)}
                          disabled={lipwaStatus === 'pending' || lipwaStatus === 'succeeded' || isProcessing}
                          className={`input mt-1.5 w-full ${isTouchMode ? 'h-12 text-lg' : 'h-11'}`}
                          placeholder="07XX XXX XXX"
                        />
                      </label>
                      <p className="text-xs leading-5 text-gray-500">Lipwa will send an STK prompt for KSh {Math.round(total).toLocaleString('en-KE')}. The sale is saved after Lipwa confirms payment. M-Pesa payments must be whole shillings.</p>
                      {lipwaStatus === 'pending' && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-950">{lipwaMessage || 'Waiting for the customer to approve the STK prompt…'}</p>}
                      {lipwaStatus === 'succeeded' && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800">{lipwaMessage}</p>}
                      {lipwaStatus === 'failed' && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800">{lipwaMessage}</p>}
                    </div>
                  ) : (
                    <p className="text-sm text-gray-600">Confirm the bank payment has been received before completing this sale.</p>
                  )}
                </div>
              )}
            </div>

            {/* Action Buttons */}
            {requiresCashierPin && !needsCashierConfirmation && (
              <p role="status" className="px-6 pb-3 text-sm text-emerald-800">Cashier confirmed. Complete payment below to record the sale and update stock.</p>
            )}
            <div className="modal-footer">
              <button
                onClick={() => setCheckoutStep('review')}
                disabled={isProcessing || lipwaStatus === 'pending' || lipwaStatus === 'succeeded'}
                className="btn btn-secondary btn-md px-6 py-3"
                style={{ minHeight: '44px' }}
              >
                <ArrowLeft className="mr-2 h-4 w-4" />
                Edit order
              </button>
              
              <button
                onClick={handlePayment}
                disabled={!canProcessPayment()}
                className="btn btn-success btn-md flex items-center space-x-2 min-w-[160px] justify-center px-6 py-3"
                style={{ minHeight: '44px' }}
              >
                {isProcessing ? (
                  <>
                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                    <span>Processing...</span>
                  </>
                ) : (
                  <>
                    <Check className="h-4 w-4" />
                    <span>{needsCashierConfirmation
                      ? 'Confirm cashier PIN'
                      : paymentMethod === 'mpesa'
                        ? lipwaStatus === 'pending'
                          ? 'Check M-Pesa payment'
                          : lipwaStatus === 'succeeded'
                            ? 'Complete sale'
                            : lipwaStatus === 'failed'
                              ? 'Send new prompt'
                              : 'Send M-Pesa prompt'
                        : 'Complete payment'}</span>
                  </>
                )}
              </button>
            </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Receipt Print Modal */}
      {showReceipt && completedSale && (
        <ReceiptPrint
          sale={completedSale}
          onClose={handleCloseModal}
        />
      )}

      {requiresCashierPin && showCashierPin && (
        <CashierPinModal
          title="Confirm cashier before payment"
          description={`Authenticate the cashier who is taking payment for ${state.salesTabs.find(tab => tab.id === state.activeSalesTab)?.name || 'this sale'}.`}
          buttonLabel="Confirm cashier"
          onClose={() => setShowCashierPin(false)}
          onSuccess={cashierId => {
            setCashierConfirmedId(cashierId);
            setShowCashierPin(false);
          }}
        />
      )}
    </>
  );
}
