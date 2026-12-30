import React, { createContext, useContext, useReducer, useEffect, useCallback, useRef } from 'react';
import {
  Product, Customer, Sale, User, Discount, CartItem, AppSettings, SalesTab, DiscountCondition
} from '../types';
import { useAuth } from './AuthContext';
import { supabase } from '../lib/supabase';
import { CURRENCY, getSaleLabel } from '../lib/businessTypes';
import { startBusinessDataSync } from '../lib/businessDataSync';
import {
  productsService,
  customersService,
  salesService,
  discountsService,
  settingsService,
  usersService,
  salesTabsService
} from '../lib/services';

interface AppState {
  products: Product[];
  customers: Customer[];
  sales: Sale[];
  users: User[];
  discounts: Discount[];
  cart: CartItem[];
  currentUser: User | null;
  settings: AppSettings;
  selectedCustomer: Customer | null;
  salesTabs: SalesTab[];
  activeSalesTab: string;
  loading: boolean;
  error: string | null;
}

type AppAction =
  | { type: 'RESET_ACCOUNT'; payload: User | null }
  | { type: 'SET_LOADING'; payload: boolean }
  | { type: 'SET_ERROR'; payload: string | null }
  | { type: 'SET_PRODUCTS'; payload: Product[] }
  | { type: 'ADD_PRODUCT'; payload: Product }
  | { type: 'UPDATE_PRODUCT'; payload: Product }
  | { type: 'DELETE_PRODUCT'; payload: string }
  | { type: 'SET_CUSTOMERS'; payload: Customer[] }
  | { type: 'ADD_CUSTOMER'; payload: Customer }
  | { type: 'UPDATE_CUSTOMER'; payload: Customer }
  | { type: 'DELETE_CUSTOMER'; payload: string }
  | { type: 'SET_CART'; payload: CartItem[] }
  | { type: 'ADD_TO_CART'; payload: CartItem }
  | { type: 'UPDATE_CART_ITEM'; payload: { index: number; item: CartItem } }
  | { type: 'REMOVE_FROM_CART'; payload: number }
  | { type: 'CLEAR_CART' }
  | { type: 'SET_CURRENT_USER'; payload: User | null }
  | { type: 'SET_SELECTED_CUSTOMER'; payload: Customer | null }
  | { type: 'SET_SALES'; payload: Sale[] }
  | { type: 'ADD_SALE'; payload: Sale }
  | { type: 'DELETE_SALE'; payload: string }
  | { type: 'SET_USERS'; payload: User[] }
  | { type: 'SET_SETTINGS'; payload: Partial<AppSettings> }
  | { type: 'INCREMENT_INVOICE_COUNTER'; payload: number }
  | { type: 'SET_DISCOUNTS'; payload: Discount[] }
  | { type: 'ADD_DISCOUNT'; payload: Discount }
  | { type: 'UPDATE_DISCOUNT'; payload: Discount }
  | { type: 'DELETE_DISCOUNT'; payload: string }
  | { type: 'ADD_SALES_TAB'; payload: SalesTab }
  | { type: 'UPDATE_SALES_TAB'; payload: { id: string; updates: Partial<SalesTab> } }
  | { type: 'REMOVE_SALES_TAB'; payload: string }
  | { type: 'SET_ACTIVE_SALES_TAB'; payload: string }
  | { type: 'SET_SALES_TABS'; payload: SalesTab[] };

export const initialState: AppState = {
  products: [],
  customers: [],
  sales: [],
  users: [],
  discounts: [],
  cart: [],
  currentUser: null,
  selectedCustomer: null,
  settings: {
    businessType: 'retail',
    storeName: 'Jay POS Ltd',
    storeAddress: '',
    storePhone: '',
    storeEmail: '',
    taxRate: 0,
    currency: CURRENCY,
    interfaceMode: 'touch',
    autoBackup: true,
    receiptPrinter: true,
    theme: 'light',
    invoicePrefix: 'INV',
    invoiceCounter: 1000,
  },
  salesTabs: [],
  activeSalesTab: '',
  loading: false,
  error: null,
};

function syncActiveSalesTab(state: AppState, cart = state.cart, selectedCustomer = state.selectedCustomer): AppState {
  return {
    ...state,
    cart,
    selectedCustomer,
    salesTabs: state.salesTabs.map(tab => tab.id === state.activeSalesTab
      ? { ...tab, cart, selectedCustomer }
      : tab)
  };
}

export function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'RESET_ACCOUNT':
      return { ...initialState, currentUser: action.payload };
    case 'SET_LOADING':
      return { ...state, loading: action.payload };
    case 'SET_ERROR':
      return { ...state, error: action.payload };
    case 'SET_PRODUCTS':
      return { ...state, products: action.payload };
    case 'ADD_PRODUCT':
      return { ...state, products: [...state.products, action.payload] };
    case 'UPDATE_PRODUCT':
      return {
        ...state,
        products: state.products.map(p => p.id === action.payload.id ? action.payload : p),
      };
    case 'DELETE_PRODUCT':
      return {
        ...state,
        products: state.products.filter(p => p.id !== action.payload),
      };
    case 'SET_CUSTOMERS':
      return { ...state, customers: action.payload };
    case 'ADD_CUSTOMER':
      return { ...state, customers: [...state.customers, action.payload] };
    case 'UPDATE_CUSTOMER':
      return {
        ...state,
        customers: state.customers.map(c => c.id === action.payload.id ? action.payload : c),
      };
    case 'DELETE_CUSTOMER':
      return {
        ...state,
        customers: state.customers.filter(c => c.id !== action.payload),
      };
    case 'SET_CART':
      return syncActiveSalesTab(state, action.payload);
    case 'ADD_TO_CART':
      return syncActiveSalesTab(state, [...state.cart, action.payload]);
    case 'UPDATE_CART_ITEM':
      return syncActiveSalesTab(state, state.cart.map((item, index) =>
        index === action.payload.index ? action.payload.item : item
      ));
    case 'REMOVE_FROM_CART':
      return syncActiveSalesTab(state, state.cart.filter((_, index) => index !== action.payload));
    case 'CLEAR_CART':
      return syncActiveSalesTab(state, [], null);
    case 'SET_CURRENT_USER':
      return { ...state, currentUser: action.payload };
    case 'SET_SELECTED_CUSTOMER':
      return syncActiveSalesTab(state, state.cart, action.payload);
    case 'SET_SALES':
      return { ...state, sales: action.payload };
    case 'ADD_SALE':
      return { 
        ...state, 
        sales: [...state.sales, action.payload],
      };
    case 'DELETE_SALE':
      return {
        ...state,
        sales: state.sales.filter(sale => sale.id !== action.payload),
      };
    case 'SET_USERS':
      return { ...state, users: action.payload };
    case 'SET_SETTINGS':
      return { ...state, settings: { ...state.settings, ...action.payload, currency: CURRENCY } };
    case 'INCREMENT_INVOICE_COUNTER':
      return { 
        ...state, 
        settings: { 
          ...state.settings, 
          invoiceCounter: action.payload 
        } 
      };
    case 'SET_DISCOUNTS':
      return { ...state, discounts: action.payload };
    case 'ADD_DISCOUNT':
      return { ...state, discounts: [...state.discounts, action.payload] };
    case 'UPDATE_DISCOUNT':
      return {
        ...state,
        discounts: state.discounts.map(d => d.id === action.payload.id ? action.payload : d),
      };
    case 'DELETE_DISCOUNT':
      return {
        ...state,
        discounts: state.discounts.filter(d => d.id !== action.payload),
      };
    case 'ADD_SALES_TAB':
      return { 
        ...state, 
        salesTabs: [...state.salesTabs, action.payload],
        activeSalesTab: action.payload.id,
        cart: action.payload.cart || [],
        selectedCustomer: action.payload.selectedCustomer || null,
      };
    case 'UPDATE_SALES_TAB':
      return {
        ...state,
        salesTabs: state.salesTabs.map(tab => 
          tab.id === action.payload.id ? { ...tab, ...action.payload.updates } : tab
        ),
      };
    case 'REMOVE_SALES_TAB':
      {
      const remainingTabs = state.salesTabs.filter(tab => tab.id !== action.payload);
      const activeTab = remainingTabs.find(tab => tab.id === state.activeSalesTab) || remainingTabs[0];
      return {
        ...state,
        salesTabs: remainingTabs,
        activeSalesTab: activeTab?.id || '',
        cart: activeTab?.cart || [],
        selectedCustomer: activeTab?.selectedCustomer || null,
      };
      }
    case 'SET_ACTIVE_SALES_TAB':
      {
      const activeTab = state.salesTabs.find(tab => tab.id === action.payload);
      return {
        ...state,
        activeSalesTab: action.payload,
        cart: activeTab?.cart || [],
        selectedCustomer: activeTab?.selectedCustomer || null,
      };
      }
    case 'SET_SALES_TABS':
      {
      const activeTab = action.payload.find(tab => tab.id === state.activeSalesTab) || action.payload[0];
      return {
        ...state,
        salesTabs: action.payload,
        activeSalesTab: activeTab?.id || '',
        cart: activeTab?.cart || [],
        selectedCustomer: activeTab?.selectedCustomer || null,
      };
      }
    default:
      return state;
  }
}

const AppContext = createContext<{
  state: AppState;
  dispatch: React.Dispatch<AppAction>;
  refreshData: () => Promise<void>;
} | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(appReducer, initialState);
  const { user, profile } = useAuth();
  const userId = user?.id;
  const loadedUserId = useRef<string | null>(null);
  const observedUserId = useRef<string | null>(null);
  const loadGeneration = useRef(0);
  const initialLoadComplete = useRef(false);
  const pendingLoad = useRef<{ generation: number; promise: Promise<void> } | null>(null);
  const businessSync = useRef<ReturnType<typeof startBusinessDataSync> | null>(null);
  const openCartSnapshot = useRef<{
    userId: string;
    businessId: string;
    activeTabName: string;
    cart: CartItem[];
    selectedCustomer: Customer | null;
  } | null>(null);
  const pendingCartHandoff = useRef<{
    businessId: string;
    activeTabName: string;
    cart: CartItem[];
    selectedCustomer: Customer | null;
  } | null>(null);

  useEffect(() => {
    if (state.currentUser?.id && state.currentUser.businessId && !state.currentUser.isPlatformOwner && state.cart.length > 0) {
      const activeTabName = state.salesTabs.find(tab => tab.id === state.activeSalesTab)?.name || '';
      openCartSnapshot.current = {
        userId: state.currentUser.id,
        businessId: state.currentUser.businessId,
        activeTabName,
        cart: state.cart,
        selectedCustomer: state.selectedCustomer,
      };
    } else {
      openCartSnapshot.current = null;
    }
  }, [state.currentUser, state.salesTabs, state.activeSalesTab, state.cart, state.selectedCustomer]);

  const loadData = useCallback((userId: string, businessId?: string): Promise<void> => {
    if (pendingLoad.current?.generation === loadGeneration.current) return pendingLoad.current.promise;
    const generation = ++loadGeneration.current;
    dispatch({ type: 'SET_LOADING', payload: true });
    const promise = (async () => {
    try {
      // Load all data in parallel
      const [
        products,
        customers,
        sales,
        discounts,
        settings,
        users,
        salesTabs
      ] = await Promise.all([
        productsService.getAll(),
        customersService.getAll(),
        salesService.getAll(),
        discountsService.getAll(),
        settingsService.get(),
        usersService.getAll(),
        salesTabsService.getAll()
      ]);

      if (generation !== loadGeneration.current) return;

      dispatch({ type: 'SET_PRODUCTS', payload: products });
      dispatch({ type: 'SET_CUSTOMERS', payload: customers });
      dispatch({ type: 'SET_SALES', payload: sales });
      dispatch({ type: 'SET_DISCOUNTS', payload: discounts });
      dispatch({ type: 'SET_SETTINGS', payload: settings });
      dispatch({ type: 'SET_USERS', payload: users });
      dispatch({ type: 'SET_SALES_TABS', payload: salesTabs });

      // Create initial sales tab if none exist
      if (salesTabs.length === 0) {
        const initialTab: Omit<SalesTab, 'id' | 'createdAt'> = {
          name: `${getSaleLabel(settings.businessType)} 1`,
          cart: [],
          selectedCustomer: null,
        };
        const newTab = await salesTabsService.create(userId, initialTab);
        if (generation !== loadGeneration.current) return;
        dispatch({ type: 'ADD_SALES_TAB', payload: newTab });
      }

      const handoff = pendingCartHandoff.current;
      if (handoff) {
        pendingCartHandoff.current = null;
        if (businessId && handoff.businessId === businessId) {
          const matchingTab = handoff.activeTabName
            ? salesTabs.find(tab => tab.name.trim().toLowerCase() === handoff.activeTabName.trim().toLowerCase())
            : undefined;
          if (matchingTab) {
            dispatch({ type: 'SET_ACTIVE_SALES_TAB', payload: matchingTab.id });
          }
          dispatch({ type: 'SET_CART', payload: handoff.cart });
          dispatch({ type: 'SET_SELECTED_CUSTOMER', payload: handoff.selectedCustomer });
        }
      }

      initialLoadComplete.current = true;
      dispatch({ type: 'SET_ERROR', payload: null });
    } catch (error) {
      if (generation !== loadGeneration.current) return;
      console.error('Error loading data:', error);
      dispatch({ type: 'SET_ERROR', payload: error instanceof Error ? error.message : 'Unable to load application data.' });
    } finally {
      if (generation === loadGeneration.current) dispatch({ type: 'SET_LOADING', payload: false });
    }
    })();
    pendingLoad.current = { generation, promise };
    void promise.finally(() => { if (pendingLoad.current?.promise === promise) pendingLoad.current = null; });
    return promise;
  }, [dispatch]);

  const refreshData = useCallback(async () => {
    if (!userId || profile?.id !== userId || !profile.businessId || profile.isPlatformOwner) return;
    if (!initialLoadComplete.current) await loadData(userId, profile.businessId);
    else await businessSync.current?.refresh();
  }, [userId, profile?.id, profile?.businessId, profile?.isPlatformOwner, loadData]);

  // Token/PIN refreshes briefly clear the auth profile. They must not cancel
  // an initial load or discard the signed-in cashier's open cart.
  useEffect(() => {
    if (observedUserId.current !== (userId ?? null)) {
      const previousUserId = observedUserId.current;
      observedUserId.current = userId ?? null;
      loadGeneration.current += 1;
      loadedUserId.current = null;
      initialLoadComplete.current = false;
      if (previousUserId && userId && openCartSnapshot.current?.userId === previousUserId) {
        pendingCartHandoff.current = {
          businessId: openCartSnapshot.current.businessId,
          activeTabName: openCartSnapshot.current.activeTabName,
          cart: openCartSnapshot.current.cart,
          selectedCustomer: openCartSnapshot.current.selectedCustomer,
        };
      } else {
        pendingCartHandoff.current = null;
      }
      dispatch({ type: 'RESET_ACCOUNT', payload: null });
    }
    if (!userId || profile?.id !== userId) return;
    dispatch({ type: 'SET_CURRENT_USER', payload: profile });
    const scope = [userId, profile.businessId, profile.role, profile.isPlatformOwner].join(':');
    if (loadedUserId.current === scope) return;
    loadedUserId.current = scope;
    loadGeneration.current += 1;
    initialLoadComplete.current = false;
    dispatch({ type: 'RESET_ACCOUNT', payload: profile });
    if (profile.businessId && !profile.isPlatformOwner) void loadData(userId, profile.businessId);
  }, [userId, profile, loadData]);

  useEffect(() => {
    if (!userId || profile?.id !== userId || !profile.businessId || profile.isPlatformOwner) return;
    const sync = startBusinessDataSync(({ products, customers, sales }) => {
      if (!initialLoadComplete.current) return;
      dispatch({ type: 'SET_PRODUCTS', payload: products });
      dispatch({ type: 'SET_CUSTOMERS', payload: customers });
      dispatch({ type: 'SET_SALES', payload: sales });
      dispatch({ type: 'SET_ERROR', payload: null });
    }, error => {
      if (!initialLoadComplete.current) return;
      console.error('Unable to refresh sales and stock:', error);
      dispatch({ type: 'SET_ERROR', payload: 'Sales and stock could not be refreshed. Check your connection and refresh again.' });
    });
    businessSync.current = sync;
    return () => {
      sync.stop();
      if (businessSync.current === sync) businessSync.current = null;
    };
  }, [userId, profile?.id, profile?.businessId, profile?.isPlatformOwner]);

  // Persist table carts continuously so an order survives logout, tab closing, or handoff.
  useEffect(() => {
    if (!userId || profile?.id !== userId || state.currentUser?.id !== userId || !profile.businessId || !state.activeSalesTab) return;
    const activeTab = state.salesTabs.find(tab => tab.id === state.activeSalesTab);
    if (!activeTab) return;

    const timeout = window.setTimeout(() => {
      void salesTabsService.update(activeTab.id, {
        cart: state.cart,
        selectedCustomer: state.selectedCustomer,
      }).catch(error => {
        console.error('Unable to save the open table bill:', error);
      });
    }, 400);

    return () => window.clearTimeout(timeout);
  }, [userId, profile?.id, profile?.businessId, state.currentUser?.id, state.activeSalesTab, state.salesTabs, state.cart, state.selectedCustomer]);

  return (
    <AppContext.Provider value={{ state, dispatch, refreshData }}>
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
}

// Utility function to check if discounts apply
export function checkDiscountEligibility(
  discount: Discount,
  cart: CartItem[],
  customer: Customer | null,
  paymentMethod: string,
  total: number,
  cardDetails?: { cardType?: string; bankName?: string }
): boolean {
  // Check if discount is active and within valid period
  if (!discount.active) return false;
  
  const now = new Date();
  if (now < discount.validFrom || now > discount.validTo) return false;
  if (total < (discount.minAmount ?? 0)) return false;

  // Check valid days
  if (discount.validDays && discount.validDays.length > 0) {
    const currentDay = new Date(now.toLocaleString('en-US', { timeZone: 'Africa/Nairobi' })).getDay();
    if (!discount.validDays.includes(currentDay)) return false;
  }

  // Check conditions
  for (const condition of discount.conditions) {
    if (!checkCondition(condition, cart, customer, paymentMethod, total, cardDetails)) {
      return false;
    }
  }

  return true;
}

function checkCondition(
  condition: DiscountCondition,
  cart: CartItem[],
  customer: Customer | null,
  paymentMethod: string,
  total: number,
  cardDetails?: { cardType?: string; bankName?: string }
): boolean {
  switch (condition.type) {
    case 'min_amount':
      {
      const minimum = typeof condition.value === 'number' ? condition.value : Number(condition.value);
      return Number.isFinite(minimum) && total >= minimum;
      }
    
    case 'specific_products': {
      if (!Array.isArray(condition.value)) return false;
      const requiredProducts = condition.value.filter((productId): productId is string => typeof productId === 'string');
      const minQuantity = condition.minQuantity || 1;
      
      for (const productId of requiredProducts) {
        const quantity = cart.filter(item => item.product.id === productId).reduce((sum, item) => sum + item.quantity, 0);
        if (quantity < minQuantity) {
          return false;
        }
      }
      return true;
    }
    
    case 'payment_method':
      return paymentMethod === condition.value;
    
    case 'customer_tier':
      return customer?.priceTier === condition.value;
    
    case 'card_type':
      return paymentMethod === 'card' && cardDetails?.cardType === condition.value;
    
    case 'bank_name':
      return paymentMethod === 'card' && cardDetails?.bankName === condition.value;
    
    default:
      return true;
  }
}

// Generate invoice number utility
export function getNextInvoiceNumber(settings: AppSettings): string {
  const nextCounter = settings.invoiceCounter + 1;
  return `${settings.invoicePrefix}-${nextCounter.toString().padStart(6, '0')}`;
}

// Generate next invoice number and return data for updating settings
export function generateNextInvoiceNumber(settings: AppSettings): { invoiceNumber: string; newCounter: number } {
  const newCounter = settings.invoiceCounter + 1;
  const invoiceNumber = `${settings.invoicePrefix}-${newCounter.toString().padStart(6, '0')}`;
  return { invoiceNumber, newCounter };
}

// Generate invoice number and automatically update counter in state
export function useInvoiceGeneration() {
  const { state, dispatch } = useApp();
  
  return async () => {
    const { data: invoiceNumber, error } = await supabase.rpc('generate_invoice_number');
    if (error) throw error;
    if (!invoiceNumber) throw new Error('The invoice number could not be reserved.');
    dispatch({ type: 'INCREMENT_INVOICE_COUNTER', payload: state.settings.invoiceCounter + 1 });
    return invoiceNumber;
  };
}

// Utility functions for invoice counter management
export function resetInvoiceCounter(dispatch: React.Dispatch<AppAction>, newCounter = 0) {
  dispatch({ type: 'INCREMENT_INVOICE_COUNTER', payload: newCounter });
}

export function setInvoicePrefix(dispatch: React.Dispatch<AppAction>, prefix: string) {
  dispatch({ type: 'SET_SETTINGS', payload: { invoicePrefix: prefix } });
}

// Hook for invoice statistics
export function useInvoiceStats() {
  const { state } = useApp();
  
  return () => {
    const totalInvoices = state.sales.length;
    const currentCounter = state.settings.invoiceCounter;
    const prefix = state.settings.invoicePrefix;
    const nextInvoiceNumber = getNextInvoiceNumber(state.settings);
    
    return {
      totalInvoices,
      currentCounter,
      prefix,
      nextInvoiceNumber,
    };
  };
}
