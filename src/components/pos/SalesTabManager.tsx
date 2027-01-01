import { Plus, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { useApp } from '../../context/SupabaseAppContext';
import { SalesTab } from '../../types';
import { salesTabsService } from '../../lib/services';
import { useAuth } from '../../context/AuthContext';
import { swalConfig } from '../../lib/sweetAlert';
import { getBusinessProfile, getSaleLabel } from '../../lib/businessTypes';
import { calculateSaleTotals } from '../../lib/saleTotals';

export function SalesTabManager() {
  const { state, dispatch } = useApp();
  const saleLabel = getSaleLabel(state.settings.businessType);
  const tableService = getBusinessProfile(state.settings.businessType).tables;
  const openBills = state.salesTabs.filter(tab => (tab.id === state.activeSalesTab ? state.cart : tab.cart).length > 0);
  const unpaidTotal = tableService ? openBills.reduce((total, tab) => total + calculateSaleTotals(tab.id === state.activeSalesTab ? state.cart : tab.cart, state.settings.taxRate).total, 0) : 0;
  const { user, profile } = useAuth();
  const isPrivileged = profile?.role === 'admin' || profile?.role === 'manager';
  const [showNewTable, setShowNewTable] = useState(false);
  const [tableName, setTableName] = useState('');
  const tabActionInFlight = useRef(false);

  const openNewTableDialog = () => {
    let tableNumber = 1;
    while (state.salesTabs.some(tab => tab.name.trim().toLowerCase() === `${saleLabel.toLowerCase()} ${tableNumber}`)) tableNumber += 1;
    setTableName(`${saleLabel} ${tableNumber}`);
    setShowNewTable(true);
  };

  const createNewTab = async () => {
    if (!user || tabActionInFlight.current) return;
    const normalizedName = tableName.trim();
    if (!normalizedName) {
      swalConfig.warning(`Enter a ${saleLabel.toLowerCase()} name or number.`);
      return;
    }
    if (state.salesTabs.some(tab => tab.name.trim().toLowerCase() === normalizedName.toLowerCase())) {
      swalConfig.warning(`That ${saleLabel.toLowerCase()} already has an open bill. Select it from the list.`);
      return;
    }
    
    tabActionInFlight.current = true;
    try {
      // Save current tab's state before creating a new one
      if (state.activeSalesTab) {
        const currentTab = state.salesTabs.find(tab => tab.id === state.activeSalesTab);
        if (currentTab) {
          const updates = {
            cart: state.cart,
            selectedCustomer: state.selectedCustomer,
          };
          
          await salesTabsService.update(state.activeSalesTab, updates);
          dispatch({
            type: 'UPDATE_SALES_TAB',
            payload: {
              id: state.activeSalesTab,
              updates
            }
          });
        }
      }

      const newTabData: Omit<SalesTab, 'id' | 'createdAt'> = {
        name: normalizedName,
        cart: [],
        selectedCustomer: null,
      };
      
      const newTab = await salesTabsService.create(user.id, newTabData);
      dispatch({ type: 'ADD_SALES_TAB', payload: newTab });
      setShowNewTable(false);
    } catch (error) {
      console.error('Error creating new tab:', error);
      swalConfig.error(`Could not open the ${saleLabel.toLowerCase()}. Please try again.`);
    } finally {
      tabActionInFlight.current = false;
    }
  };

  const closeTab = async (tabId: string) => {
    if (state.salesTabs.length <= 1 || tabActionInFlight.current) return;
    const tab = state.salesTabs.find(entry => entry.id === tabId);
    if (!tab) return;

    if (getItemCount(tab) > 0) {
      if (!isPrivileged) {
        swalConfig.warning(`${tab.name} still has an unpaid bill. Complete payment or remove its items before closing the ${saleLabel.toLowerCase()}.`);
        return;
      }
      const itemCount = getItemCount(tab);
      const confirmation = await swalConfig.confirm(
        `Delete unpaid ${saleLabel.toLowerCase()}?`,
        `${tab.name} has ${itemCount} unpaid ${itemCount === 1 ? 'item' : 'items'}. Deleting it will discard this open bill without recording a sale or deducting stock.`,
        `Delete ${saleLabel.toLowerCase()}`
      );
      if (!confirmation.isConfirmed) return;
    }

    tabActionInFlight.current = true;
    try {
      await salesTabsService.delete(tabId);
      dispatch({ type: 'REMOVE_SALES_TAB', payload: tabId });
    } catch (error) {
      console.error('Error closing tab:', error);
      swalConfig.error(`Could not close this ${saleLabel.toLowerCase()}. Please try again.`);
    } finally {
      tabActionInFlight.current = false;
    }
  };

  const switchTab = async (tabId: string) => {
    if (tabId === state.activeSalesTab || tabActionInFlight.current) return;
    tabActionInFlight.current = true;
    try {
    // Save current cart to active tab
    if (state.activeSalesTab) {
      const currentTab = state.salesTabs.find(tab => tab.id === state.activeSalesTab);
      if (currentTab) {
        try {
          const updates = {
            cart: state.cart,
            selectedCustomer: state.selectedCustomer,
          };
          
          await salesTabsService.update(state.activeSalesTab, updates);
          dispatch({
            type: 'UPDATE_SALES_TAB',
            payload: {
              id: state.activeSalesTab,
              updates
            }
          });
        } catch (error) {
          console.error('Error saving current tab:', error);
          swalConfig.warning('This sale could not be synced, but the tab will remain available until you retry.');
        }
      }
    }
    
    dispatch({ type: 'SET_ACTIVE_SALES_TAB', payload: tabId });
    } finally {
      tabActionInFlight.current = false;
    }
  };

  const getItemCount = (tab: SalesTab) => {
    return (tab.id === state.activeSalesTab ? state.cart : tab.cart).reduce((sum, item) => sum + item.quantity, 0);
  };

  return (
    <div className={`flex w-full shrink-0 items-center border-b border-gray-200 bg-white lg:h-full lg:flex-col lg:border-b-0 lg:border-r ${tableService ? 'lg:w-52' : 'lg:w-16'}`}>
      {tableService && (
        <div className="hidden w-full border-b border-gray-100 p-4 lg:block">
          <h2 className="font-bold text-gray-950">Table board</h2>
          <p className="mt-1 text-xs text-gray-500">{openBills.length} unpaid · {state.salesTabs.length - openBills.length} empty</p>
          <p className="mt-2 text-sm font-semibold text-amber-900">{state.settings.currency} {unpaidTotal.toFixed(2)} open bills</p>
        </div>
      )}
      {/* Scroll horizontally on phones, vertically on desktop. */}
      <div className={`flex min-w-0 flex-1 gap-2 overflow-x-auto px-3 py-2 lg:w-full lg:flex-col lg:overflow-x-hidden lg:overflow-y-auto ${tableService ? 'lg:gap-3 lg:px-3' : 'lg:gap-1 lg:px-0'}`}>
        {state.salesTabs.map((tab) => {
          const isActive = state.activeSalesTab === tab.id;
          const itemCount = getItemCount(tab);
          const tabTotal = tableService ? calculateSaleTotals(isActive ? state.cart : tab.cart, state.settings.taxRate).total : 0;
          const ownerName = tab.userId
            ? state.users.find(account => account.id === tab.userId)?.name
            : undefined;
          const ownerAlreadyNamed = Boolean(ownerName && tab.name.toLocaleLowerCase().includes(ownerName.toLocaleLowerCase()));
          const displayName = isPrivileged && ownerName && tab.userId !== user?.id && !ownerAlreadyNamed
            ? `${tab.name} · ${ownerName}`
            : tab.name;
          
          return (
            <div key={tab.id} className={`group relative flex shrink-0 items-center rounded-lg bg-gray-100 lg:flex-col lg:bg-transparent ${tableService ? 'lg:w-full' : 'lg:mx-auto'}`}>
              <button
                type="button"
                onClick={() => switchTab(tab.id)}
                aria-pressed={isActive}
                aria-label={`Switch to ${displayName}${itemCount > 0 ? `, ${itemCount} items` : ', no items'}`}
                title={`${displayName} · ${itemCount} items`}
                className={`relative flex items-center justify-center rounded-lg px-3 text-xs font-medium transition-all ${tableService ? 'min-h-16 min-w-32 flex-col gap-1 py-3 lg:w-full lg:items-start lg:px-3' : 'h-11 lg:h-20 lg:w-12 lg:rounded-md lg:px-0'} ${
                  isActive
                    ? 'bg-amber-600 text-white shadow-lg'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200 hover:shadow-md'
                }`}
              >
                {/* Rotate labels only in the desktop sidebar. */}
                <div className={`whitespace-nowrap ${tableService ? '' : 'lg:rotate-90'}`}>
                  <span className={`inline-block max-w-40 overflow-hidden text-ellipsis text-xs font-medium ${tableService ? '' : 'lg:max-w-[4.5rem]'}`}>
                    {displayName}
                  </span>
                </div>
                {tableService && <span className={`text-[11px] ${isActive ? 'text-amber-50' : 'text-gray-500'}`}>{itemCount > 0 ? `${state.settings.currency} ${tabTotal.toFixed(2)} · Unpaid` : 'Empty table'}</span>}

                {/* Item Count Badge */}
                {itemCount > 0 && (
                  <div className={`absolute -top-1 -right-1 w-4 h-4 rounded-full text-xs flex items-center justify-center ${
                    isActive ? 'bg-white text-amber-600' : 'bg-amber-600 text-white'
                  }`}>
                    {itemCount}
                  </div>
                )}
              </button>

              {/* Close button */}
              {state.salesTabs.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      closeTab(tab.id);
                    }}
                    aria-label={`Close ${tab.name}`}
                    title={`Close ${tab.name}`}
                    className={`flex h-11 w-9 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-red-100 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 lg:absolute lg:-bottom-1 lg:-right-1 lg:h-5 lg:w-5 lg:rounded-full lg:bg-red-600 lg:text-white lg:shadow lg:hover:bg-red-700 ${
                      isActive ? 'opacity-100' : 'lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100'
                    }`}
                  >
                    <X className="h-3 w-3" />
                  </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Add New Sale Button */}
      <div className={`shrink-0 border-l border-gray-100 p-2 lg:border-l-0 lg:border-t ${tableService ? 'lg:w-full lg:p-3' : 'lg:p-1'}`}>
        <button
          type="button"
          onClick={openNewTableDialog}
          className={`mx-auto flex h-11 items-center justify-center gap-2 rounded-lg bg-green-600 text-white transition-colors hover:bg-green-700 ${tableService ? 'w-11 lg:w-full' : 'w-11 lg:h-10 lg:w-12 lg:rounded-md'}`}
          title={`Open ${saleLabel.toLowerCase()}`}
          aria-label={`Open a new ${saleLabel.toLowerCase()} bill`}
        >
          <Plus className="h-4 w-4" />
          {tableService && <span className="hidden text-sm font-semibold lg:inline">Open table</span>}
        </button>
      </div>

      {showNewTable && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-gray-950/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold text-gray-900">Open a {saleLabel.toLowerCase()} bill</h2>
              <button type="button" onClick={() => setShowNewTable(false)} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100" aria-label="Close dialog">
                <X className="h-5 w-5" />
              </button>
            </div>
            <label htmlFor="new-table-name" className="mb-2 block text-sm font-medium text-gray-700">{saleLabel} name or number</label>
            <input
              id="new-table-name"
              autoFocus
              value={tableName}
              onChange={event => setTableName(event.target.value)}
              onKeyDown={event => { if (event.key === 'Enter') void createNewTab(); }}
              className="input w-full"
              placeholder={`${saleLabel} 1`}
            />
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setShowNewTable(false)} className="btn btn-secondary">Cancel</button>
              <button type="button" onClick={() => void createNewTab()} className="btn btn-primary">Open {saleLabel.toLowerCase()}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
