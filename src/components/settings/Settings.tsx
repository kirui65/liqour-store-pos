import React, { useState } from 'react';
import { Save, Store, DollarSign, Printer, Users, FileText, Lock, Monitor } from 'lucide-react';
import { useApp, useInvoiceStats } from '../../context/SupabaseAppContext';
import { useAuth } from '../../context/AuthContext';
import { LogoUpload } from './LogoUpload';
import { swalConfig } from '../../lib/sweetAlert';

export function Settings() {
  const { state, dispatch } = useApp();
  const { profile } = useAuth();
  const getInvoiceStats = useInvoiceStats();
  const invoiceStats = getInvoiceStats();
  const [formData, setFormData] = useState({
    storeName: state.settings.storeName,
    storeAddress: state.settings.storeAddress,
    storePhone: state.settings.storePhone || '',
    storeEmail: state.settings.storeEmail || '',
    storeLogo: state.settings.storeLogo,
    taxRate: state.settings.taxRate.toString(),
    currency: state.settings.currency,
    receiptPrinter: state.settings.receiptPrinter,
    autoBackup: state.settings.autoBackup,
    theme: state.settings.theme || 'light',
    invoicePrefix: state.settings.invoicePrefix || 'INV',
    invoiceCounter: state.settings.invoiceCounter?.toString() || '1000',
  });

  // Check if user has permission to change settings
  const canEditSettings = profile?.role === 'manager';

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    if (!canEditSettings) return;
    const { name, value, type } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? (e.target as HTMLInputElement).checked : value
    }));
  };

  const handleLogoChange = (logo: string | undefined) => {
    if (!canEditSettings) return;
    setFormData(prev => ({ ...prev, storeLogo: logo }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!canEditSettings) {
      swalConfig.error('You do not have permission to change settings. Only administrators and managers can modify store settings.');
      return;
    }

    const taxRate = Number(formData.taxRate);
    const invoiceCounter = Number(formData.invoiceCounter);
    if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
      swalConfig.warning('Enter a tax rate between 0 and 100%.');
      return;
    }
    if (!Number.isInteger(invoiceCounter) || invoiceCounter < 1) {
      swalConfig.warning('Enter a valid next invoice number.');
      return;
    }
    
    try {
      swalConfig.loading('Saving settings...');
      const { settingsService } = await import('../../lib/services');
      const updatedSettings = {
        ...formData,
        taxRate,
        invoiceCounter,
      };
      
      await settingsService.update(updatedSettings);
      dispatch({
        type: 'SET_SETTINGS',
        payload: updatedSettings
      });
      swalConfig.success('Settings saved successfully!');
    } catch (error) {
      console.error('Error saving settings:', error);
      swalConfig.error('Failed to save settings. Please try again.');
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6 lg:space-y-8">
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        <div className="px-8 py-6 border-b border-gray-100 bg-gradient-to-r from-amber-50 to-orange-50">
          <h1 className="text-2xl font-bold text-gray-900 lg:text-3xl">System Settings</h1>
          <p className="text-gray-600 mt-2">Configure your POS system preferences and store information</p>
          {!canEditSettings && (
            <div className="mt-4 p-4 bg-yellow-50 border border-yellow-200 rounded-xl flex items-center space-x-3">
              <Lock className="h-5 w-5 text-yellow-600" />
              <p className="text-yellow-800 text-sm">
                <strong>Read-only access:</strong> Only administrators and managers can modify these settings.
              </p>
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-8 p-5 sm:p-8 lg:space-y-10">
          {/* Store Information */}
          <div className="space-y-6">
            <div className="flex items-center space-x-3 mb-6">
              <div className="bg-amber-100 p-2 rounded-xl">
                <Store className="h-6 w-6 text-amber-600" />
              </div>
              <h2 className="text-xl font-bold text-gray-900">Store Information</h2>
            </div>
            
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
              <div className="lg:col-span-2 space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <label htmlFor="storeName" className="block text-sm font-semibold text-gray-700 mb-2">
                      Store Name *
                    </label>
                    <input
                      type="text"
                      id="storeName"
                      name="storeName"
                      value={formData.storeName}
                      onChange={handleChange}
                      disabled={!canEditSettings}
                      required
                      className={`input ${!canEditSettings ? 'bg-gray-100 cursor-not-allowed' : ''}`}
                    />
                  </div>

                  <div>
                    <label htmlFor="storePhone" className="block text-sm font-semibold text-gray-700 mb-2">
                      Phone Number
                    </label>
                    <input
                      type="tel"
                      id="storePhone"
                      name="storePhone"
                      value={formData.storePhone}
                      onChange={handleChange}
                      disabled={!canEditSettings}
                      className={`input ${!canEditSettings ? 'bg-gray-100 cursor-not-allowed' : ''}`}
                    />
                  </div>

                  <div>
                    <label htmlFor="storeEmail" className="block text-sm font-semibold text-gray-700 mb-2">
                      Email Address
                    </label>
                    <input
                      type="email"
                      id="storeEmail"
                      name="storeEmail"
                      value={formData.storeEmail}
                      onChange={handleChange}
                      disabled={!canEditSettings}
                      className={`input ${!canEditSettings ? 'bg-gray-100 cursor-not-allowed' : ''}`}
                    />
                  </div>

                  <div>
                    <label htmlFor="currency" className="block text-sm font-semibold text-gray-700 mb-2">
                      Currency
                    </label>
                    <select
                      id="currency"
                      name="currency"
                      value={formData.currency}
                      onChange={handleChange}
                      disabled={!canEditSettings}
                      className={`select ${!canEditSettings ? 'bg-gray-100 cursor-not-allowed' : ''}`}
                    >
                      <option value="USD">USD - US Dollar</option>
                      <option value="EUR">EUR - Euro</option>
                      <option value="GBP">GBP - British Pound</option>
                      <option value="CAD">CAD - Canadian Dollar</option>
                      <option value="KES">KES - Kenyan Shilling</option>
                      <option value="LKR">LKR - Sri Lankan Rupee</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label htmlFor="storeAddress" className="block text-sm font-semibold text-gray-700 mb-2">
                    Store Address
                  </label>
                  <textarea
                    id="storeAddress"
                    name="storeAddress"
                    value={formData.storeAddress}
                    onChange={handleChange}
                    disabled={!canEditSettings}
                    rows={3}
                    className={`textarea ${!canEditSettings ? 'bg-gray-100 cursor-not-allowed' : ''}`}
                  />
                </div>
              </div>

              <div>
                <LogoUpload
                  currentLogo={formData.storeLogo}
                  onLogoChange={handleLogoChange}
                  disabled={!canEditSettings}
                />
              </div>
            </div>
          </div>

          {/* Financial Settings */}
          <div className="space-y-6">
            <div className="flex items-center space-x-3 mb-6">
              <div className="bg-green-100 p-2 rounded-xl">
                <DollarSign className="h-6 w-6 text-green-600" />
              </div>
              <h2 className="text-xl font-bold text-gray-900">Financial Settings</h2>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label htmlFor="taxRate" className="block text-sm font-semibold text-gray-700 mb-2">
                  Tax Rate (%)
                </label>
                <input
                  type="number"
                  id="taxRate"
                  step="0.01"
                  min="0"
                  max="100"
                  name="taxRate"
                  value={formData.taxRate}
                  onChange={handleChange}
                  disabled={!canEditSettings}
                  className={`input ${!canEditSettings ? 'bg-gray-100 cursor-not-allowed' : ''}`}
                />
              </div>
            </div>
          </div>

          {/* Invoice Settings */}
          <div className="space-y-6">
            <div className="flex items-center space-x-3 mb-6">
              <div className="bg-purple-100 p-2 rounded-xl">
                <FileText className="h-6 w-6 text-purple-600" />
              </div>
              <h2 className="text-xl font-bold text-gray-900">Invoice Settings</h2>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label htmlFor="invoicePrefix" className="block text-sm font-semibold text-gray-700 mb-2">
                  Invoice Prefix
                </label>
                <input
                  type="text"
                  id="invoicePrefix"
                  name="invoicePrefix"
                  value={formData.invoicePrefix}
                  onChange={handleChange}
                  disabled={!canEditSettings}
                  className={`input ${!canEditSettings ? 'bg-gray-100 cursor-not-allowed' : ''}`}
                  placeholder="INV"
                />
              </div>
              
              <div>
                <label htmlFor="invoiceCounter" className="block text-sm font-semibold text-gray-700 mb-2">
                  Next Invoice Number
                </label>
                <input
                  type="number"
                  id="invoiceCounter"
                  min="1"
                  step="1"
                  name="invoiceCounter"
                  value={formData.invoiceCounter}
                  onChange={handleChange}
                  disabled={!canEditSettings}
                  className={`input ${!canEditSettings ? 'bg-gray-100 cursor-not-allowed' : ''}`}
                />
                <div className="mt-2 p-3 bg-amber-50 border border-amber-200 rounded-lg">
                  <div className="text-xs text-amber-700">
                    <div className="font-medium mb-1">Invoice Preview:</div>
                    <div>Next: <span className="font-mono font-bold">{invoiceStats.nextInvoiceNumber}</span></div>
                    <div>Total Generated: {invoiceStats.totalInvoices}</div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* System Preferences */}
          <div className="space-y-6">
            <div className="flex items-center space-x-3 mb-6">
              <div className="bg-purple-100 p-2 rounded-xl">
                <Monitor className="h-6 w-6 text-purple-600" />
              </div>
              <h2 className="text-xl font-bold text-gray-900">Interface mode</h2>
            </div>

            <div className="flex flex-col gap-3 rounded-2xl border border-gray-200 bg-gray-50 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-semibold text-gray-900">Choose your preferred controls</p>
                <p className="mt-1 text-sm text-gray-600">Switch between Touch and Traditional modes from the top bar.</p>
              </div>
              <span className="inline-flex w-fit rounded-full bg-white px-3 py-1.5 text-sm font-semibold text-gray-700 shadow-sm">
                {state.settings.interfaceMode === 'touch' ? 'Touch interface' : 'Traditional interface'}
              </span>
            </div>
          </div>

          {/* Hardware Settings */}
          <div className="space-y-6">
            <div className="flex items-center space-x-3 mb-6">
              <div className="bg-orange-100 p-2 rounded-xl">
                <Printer className="h-6 w-6 text-orange-600" />
              </div>
              <h2 className="text-xl font-bold text-gray-900">Receipt printing</h2>
            </div>

            <div className="flex items-start gap-4 rounded-2xl border border-gray-200 bg-gray-50 p-4">
              <div className="rounded-xl bg-white p-3 text-gray-600 shadow-sm"><Printer className="h-5 w-5" /></div>
              <div>
                <p className="font-semibold text-gray-900">Print from the receipt screen</p>
                <p className="mt-1 text-sm text-gray-600">Receipts use your browser’s print dialog. Open History to reprint a past sale.</p>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm text-blue-900">
            Store data is saved to the connected Supabase project. Backup scheduling is managed in the project’s database settings.
          </div>

          {/* Current User Info */}
          <div className="space-y-6">
            <div className="flex items-center space-x-3 mb-6">
              <div className="bg-red-100 p-2 rounded-xl">
                <Users className="h-6 w-6 text-red-600" />
              </div>
              <h2 className="text-xl font-bold text-gray-900">Current User</h2>
            </div>
            
            <div className="bg-gradient-to-r from-gray-50 to-gray-100 p-6 rounded-xl border border-gray-200">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-4">
                  <div className="h-12 w-12 bg-gradient-to-r from-amber-500 to-purple-600 rounded-full flex items-center justify-center">
                    <Users className="h-6 w-6 text-white" />
                  </div>
                  <div>
                    <h3 className="font-bold text-gray-900">{state.currentUser?.name}</h3>
                    <p className="text-sm text-gray-600">Role: {state.currentUser?.role}</p>
                    {state.currentUser?.phone ? (
                      <p className="text-sm text-gray-600">Phone: {state.currentUser.phone}</p>
                    ) : state.currentUser?.email ? (
                      <p className="text-sm text-gray-600">Email: {state.currentUser.email}</p>
                    ) : null}
                  </div>
                </div>
                <span className="inline-flex px-4 py-2 text-sm font-semibold rounded-full bg-green-100 text-green-800">
                  Active
                </span>
              </div>
            </div>
          </div>

          {/* Save Button */}
          <div className="flex justify-end border-t border-gray-200 pt-6">
            <button
              type="submit"
              disabled={!canEditSettings}
              className={`flex w-full items-center justify-center space-x-3 rounded-xl px-8 py-4 font-semibold shadow-lg transition-all duration-200 sm:w-auto ${
                canEditSettings 
                  ? 'bg-gradient-to-r from-rose-900 to-amber-600 text-white hover:from-rose-950 hover:to-amber-700 hover:shadow-xl'
                  : 'bg-gray-300 text-gray-500 cursor-not-allowed'
              }`}
            >
              <Save className="h-5 w-5" />
              <span>{canEditSettings ? 'Save Settings' : 'Read-only'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
