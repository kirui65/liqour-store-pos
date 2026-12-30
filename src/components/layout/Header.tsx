import { useState } from 'react';
import { 
  User, Settings, LogOut, LogIn, ShoppingCart, Monitor, Smartphone, Menu, X, Percent,
  Receipt, Package, Users, BarChart3, Clock3, Truck, ClipboardCheck, FileText, Store, AlertTriangle
} from 'lucide-react';
import { useApp } from '../../context/SupabaseAppContext';
import { useAuth } from '../../context/AuthContext';
import { swalConfig } from '../../lib/sweetAlert';
import { salesTabsService } from '../../lib/services';
import { CashierPinModal } from '../auth/CashierPinModal';
import { getBusinessProfile, getSaleLabel } from '../../lib/businessTypes';

interface HeaderProps {
  currentView: string;
  onViewChange: (view: string) => void;
}

export function Header({ currentView, onViewChange }: HeaderProps) {
  const { state, dispatch } = useApp();
  const saleLabel = getSaleLabel(state.settings.businessType);
  const { signOut, profile, user } = useAuth();
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [showCashierPin, setShowCashierPin] = useState(false);

  const toggleInterfaceMode = () => {
    const newMode = state.settings.interfaceMode === 'touch' ? 'traditional' : 'touch';
    dispatch({ type: 'SET_SETTINGS', payload: { interfaceMode: newMode } });
  };

  const saveOpenTable = async () => {
    const activeTab = state.salesTabs.find(tab => tab.id === state.activeSalesTab);
    if (activeTab) {
      await salesTabsService.update(activeTab.id, {
        cart: state.cart,
        selectedCustomer: state.selectedCustomer,
      });
      return;
    }

    if (state.cart.length === 0) return;
    if (!user) throw new Error('The signed-in account is not ready to save this order.');

    let tableNumber = 1;
    while (state.salesTabs.some(tab => tab.name.trim().toLowerCase() === `${saleLabel.toLowerCase()} ${tableNumber}`)) tableNumber += 1;
    const newTab = await salesTabsService.create(user.id, {
      name: `${saleLabel} ${tableNumber}`,
      cart: state.cart,
      selectedCustomer: state.selectedCustomer,
    });
    dispatch({ type: 'ADD_SALES_TAB', payload: newTab });
  };

  const handleLogout = async () => {
    const result = await swalConfig.confirm(
      'Sign Out Confirmation',
      'Are you sure you want to sign out? Open orders will remain saved.',
      'Sign Out'
    );
    
    if (result.isConfirmed) {
      let saveTimeout: number | undefined;
      try {
        await Promise.race([
          saveOpenTable(),
          new Promise<void>((_, reject) => {
            saveTimeout = window.setTimeout(() => reject(new Error('Open order save timed out.')), 1500);
          }),
        ]);
      } catch (error) {
        console.warn('Could not save the latest open table before sign out; continuing with sign out. Existing open orders are unchanged.', error);
      } finally {
        if (saveTimeout !== undefined) window.clearTimeout(saveTimeout);
      }

      try {
        await signOut();
      } catch (error) {
        console.error('Error signing out:', error);
      }
    }
  };

  const handleSwitchCashier = async () => {
    const currentCashier = state.currentUser?.name || 'the current cashier';
    const result = await swalConfig.confirm(
      'Switch cashier',
      `Save the open ${saleLabel.toLowerCase()} bill, then authenticate the next cashier with their personal PIN. ${currentCashier}'s account will be replaced.`,
      'Switch cashier'
    );
    if (!result.isConfirmed) return;

    try {
      await saveOpenTable();
      setShowCashierPin(true);
    } catch (error) {
      console.error('Error switching cashier:', error);
      swalConfig.error(`Could not save the open ${saleLabel.toLowerCase()}. Please retry the cashier switch.`);
    }
  };

  const cartItemCount = state.cart.reduce((sum, item) => sum + item.quantity, 0);

  // Role-based navigation with proper permissions
  const getNavigationItems = () => {
    const role = state.currentUser?.role;
    const items = [];

    if (profile?.isPlatformOwner) {
      return [{ id: 'businesses', label: 'Businesses', icon: Store, color: 'text-amber-700' }];
    }

    // POS - All roles can access
    items.push({ id: 'pos', label: 'POS', icon: ShoppingCart, color: 'text-amber-600' });
    items.push({ id: 'shifts', label: 'Shifts', icon: Clock3, color: 'text-rose-700' });
    items.push({ id: 'spotchecks', label: 'Spotcheck', icon: ClipboardCheck, color: 'text-teal-700' });
    items.push({ id: 'stock-incidents', label: role === 'cashier' ? 'Damage reports' : 'Stock issues', icon: AlertTriangle, color: 'text-orange-700' });

    if (role === 'admin' || role === 'cashier') {
      items.push({ id: 'history', label: 'History', icon: FileText, color: 'text-blue-700' });
    }

    // Sales/Transactions - Manager and Admin only (Cashiers should only have POS access)
    if (role === 'admin' || role === 'manager') {
      items.push({ id: 'transactions', label: 'Sales', icon: Receipt, color: 'text-green-600' });
    }

    // Inventory - Manager and Admin can access
    if (role === 'admin' || role === 'manager') {
      items.push({ id: 'inventory', label: 'Inventory', icon: Package, color: 'text-purple-600' });
      items.push({ id: 'purchasing', label: 'Purchasing', icon: Truck, color: 'text-orange-600' });
    }

    // Customers - Manager and Admin can access
    if (role === 'admin' || role === 'manager') {
      items.push({ id: 'customers', label: 'Customers', icon: Users, color: 'text-orange-600' });
    }

    // Discounts - Manager and Admin can access
    if (role === 'admin' || role === 'manager') {
      items.push({ id: 'discounts', label: 'Discounts', icon: Percent, color: 'text-pink-600' });
    }

    // Reports - Manager and Admin can access
    if (role === 'admin' || role === 'manager') {
      items.push({ id: 'reports', label: 'Reports', icon: BarChart3, color: 'text-red-600' });
      items.push({ id: 'profit-loss', label: 'Profit/Loss', icon: BarChart3, color: 'text-emerald-700' });
      items.push({ id: 'documents', label: 'Invoices & quotes', icon: FileText, color: 'text-violet-700' });
    }

    // Managers can manage staff; admins can add cashier accounts only.
    if (role === 'manager' || role === 'admin') {
      items.push({ id: 'users', label: 'Users', icon: User, color: 'text-indigo-600' });
    }
    if (profile?.isPlatformOwner) {
      items.push({ id: 'businesses', label: 'Businesses', icon: Store, color: 'text-amber-700' });
    }

    return items;
  };

  const navigationItems = getNavigationItems();

  return (
    <header className="sticky top-0 z-40 border-b border-gray-200 bg-white shadow-sm">
      <div className="px-3 sm:px-4 lg:px-6">
        <div className="flex h-16 items-center justify-between gap-3 lg:h-[4.75rem]">
          {/* Logo and Store Name */}
          <div className="flex min-w-0 items-center">
            <div className="flex min-w-0 items-center gap-3">
              {state.settings.storeLogo ? (
                <img 
                  src={state.settings.storeLogo} 
                  alt="Store Logo" 
                  className="h-9 w-9 shrink-0 rounded-xl object-contain lg:h-10 lg:w-10"
                />
              ) : (
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl shadow-sm lg:h-10 lg:w-10" style={{ background: 'linear-gradient(135deg, var(--brand-wine), var(--brand-wine-dark))' }}>
                  <Store className="h-4 w-4 lg:h-5 lg:w-5 text-white" />
                </div>
              )}
              <div className="hidden min-w-0 sm:block">
                <h1 className="max-w-52 truncate text-base font-bold tracking-tight text-gray-950 sm:max-w-64 sm:text-lg lg:max-w-80 lg:text-xl">
                  {state.settings.storeName}
                </h1>
                <p className="hidden text-xs text-gray-500 lg:block">Jay POS Ltd · {getBusinessProfile(state.settings.businessType).label}</p>
              </div>
            </div>
          </div>

          {/* Right Side Controls */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2 lg:gap-3">
            {/* Interface Mode Toggle - Hidden on mobile */}
            <button
              onClick={toggleInterfaceMode}
              className="hidden min-h-10 items-center gap-2 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm font-medium text-gray-700 transition hover:border-gray-300 hover:bg-gray-100 md:flex"
              title={`Switch to ${state.settings.interfaceMode === 'touch' ? 'Traditional' : 'Touch'} Mode`}
              aria-label={`Switch to ${state.settings.interfaceMode === 'touch' ? 'Traditional' : 'Touch'} mode`}
            >
              {state.settings.interfaceMode === 'touch' ? (
                <Monitor className="h-4 w-4" />
              ) : (
                <Smartphone className="h-4 w-4" />
              )}
              <span className="hidden lg:block">
                {state.settings.interfaceMode === 'touch' ? 'Touch' : 'Traditional'}
              </span>
            </button>

            {/* Cart Indicator */}
            {currentView === 'pos' && cartItemCount > 0 && (
              <div className="inline-flex h-10 items-center gap-2 rounded-xl border border-amber-100 bg-amber-50 px-3 text-amber-800" aria-label={`${cartItemCount} items in cart`}>
                <ShoppingCart className="h-4 w-4" />
                <span className="text-sm font-bold tabular-nums">{cartItemCount}</span>
              </div>
            )}

            {/* User Menu */}
            <div className="flex items-center gap-2 sm:gap-3">
              <div className="block max-w-20 text-right sm:max-w-40">
                <p className="truncate text-xs font-semibold text-gray-900 sm:text-sm xl:max-w-52">
                  {state.currentUser?.name}
                </p>
                <p className="text-[10px] capitalize text-gray-500 sm:text-xs">
                  {profile?.isPlatformOwner ? 'Platform Owner' : `${state.currentUser?.businessName ? `${state.currentUser.businessName} · ` : ''}${state.currentUser?.role}`}
                </p>
              </div>
              
              <div className="flex items-center gap-1">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-rose-900 to-amber-600 shadow-sm">
                  <User className="h-4 w-4 lg:h-5 lg:w-5 text-white" />
                </div>

                <button
                  onClick={handleSwitchCashier}
                  className="inline-flex h-10 items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-2.5 text-amber-900 transition hover:bg-amber-100 sm:px-3"
                  aria-label="Switch cashier"
                  title="Switch cashier"
                >
                  <LogIn className="h-4 w-4" />
                  <span className="hidden text-sm font-semibold md:block">Switch cashier</span>
                </button>
                
                <div className="hidden items-center gap-1 border-l border-gray-200 pl-2 sm:flex">
                  <button
                    onClick={() => onViewChange('settings')}
                    className="rounded-xl p-2.5 text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-900"
                    aria-label="Open settings"
                    title="Settings"
                  >
                    <Settings className="h-4 w-4" />
                  </button>
                  
                  <button
                    onClick={handleLogout}
                    className="rounded-xl p-2.5 text-gray-500 transition-colors hover:bg-red-50 hover:text-red-700"
                    aria-label="Sign out"
                    title="Sign out"
                  >
                    <LogOut className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Mobile Menu Button */}
            <button
              onClick={() => setShowMobileMenu(!showMobileMenu)}
              className="rounded-xl p-2.5 text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-900 lg:hidden"
              aria-label={showMobileMenu ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={showMobileMenu}
            >
              {showMobileMenu ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Desktop Navigation */}
        <nav aria-label="Main navigation" className="hidden items-center gap-1 overflow-x-auto border-t border-gray-100 py-2 scrollbar-hide lg:flex">
          {navigationItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onViewChange(item.id)}
              aria-current={currentView === item.id ? 'page' : undefined}
              className={`flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-all duration-150 ${
                currentView === item.id
                  ? 'bg-amber-50 text-amber-900 ring-1 ring-amber-100'
                  : 'text-gray-600 hover:bg-gray-50 hover:text-gray-950'
              }`}
            >
              <item.icon className={`h-4 w-4 ${currentView === item.id ? 'text-amber-700' : item.color}`} />
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        {/* Mobile Navigation Menu */}
        {showMobileMenu && (
          <div className="border-t border-gray-100 py-3 animate-fade-in lg:hidden">
            <nav aria-label="Main navigation" className="grid grid-cols-2 gap-2">
              {navigationItems.map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    onViewChange(item.id);
                    setShowMobileMenu(false);
                  }}
                  aria-current={currentView === item.id ? 'page' : undefined}
                  className={`flex min-h-11 items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-150 ${
                    currentView === item.id
                      ? 'bg-amber-50 text-amber-700'
                      : 'text-gray-600 hover:text-gray-900 hover:bg-gray-50'
                  }`}
                >
                  <item.icon className={`h-5 w-5 ${currentView === item.id ? 'text-amber-600' : item.color}`} />
                  <span>{item.label}</span>
                </button>
              ))}
              
              <div className="col-span-2 mt-1 grid grid-cols-2 gap-2 border-t border-gray-100 pt-3">
                <button
                  onClick={() => {
                    onViewChange('settings');
                    setShowMobileMenu(false);
                  }}
                  className="flex min-h-11 items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium text-gray-600 transition-all duration-150 hover:bg-gray-50 hover:text-gray-900"
                  aria-current={currentView === 'settings' ? 'page' : undefined}
                >
                  <Settings className="h-5 w-5 text-gray-500" />
                  <span>Settings</span>
                </button>
                
                <button
                  onClick={handleLogout}
                  className="flex min-h-11 items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium text-red-600 transition-all duration-150 hover:bg-red-50"
                >
                  <LogOut className="h-5 w-5" />
                  <span>Logout</span>
                </button>
              </div>
            </nav>
          </div>
        )}
      </div>
      {showCashierPin && (
        <CashierPinModal
          onClose={() => setShowCashierPin(false)}
          onSuccess={() => setShowCashierPin(false)}
        />
      )}
    </header>
  );
}
