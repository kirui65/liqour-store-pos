import React, { useState, useEffect } from 'react';
import { X, Plus, Trash2 } from 'lucide-react';
import { Discount, DiscountCondition } from '../../types';
import { useApp } from '../../context/SupabaseAppContext';
import { swalConfig } from '../../lib/sweetAlert';

interface DiscountModalProps {
  isOpen: boolean;
  onClose: () => void;
  discount: Discount | null;
}

const conditionInputValue = (value: unknown): string | number =>
  typeof value === 'string' || typeof value === 'number' ? value : '';

export function DiscountModal({ isOpen, onClose, discount }: DiscountModalProps) {
  const { state, dispatch } = useApp();
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    type: 'percentage' as 'percentage' | 'fixed' | 'bogo' | 'free_gift',
    value: '',
    minAmount: '',
    maxDiscount: '',
    validFrom: '',
    validTo: '',
    active: true,
  });
  const [conditions, setConditions] = useState<DiscountCondition[]>([]);
  const [freeGiftProducts, setFreeGiftProducts] = useState<string[]>([]);
  const [validDays, setValidDays] = useState<number[]>([]);

  useEffect(() => {
    if (discount) {
      setFormData({
        name: discount.name,
        description: discount.description,
        type: discount.type,
        value: discount.value.toString(),
        minAmount: discount.minAmount?.toString() || '',
        maxDiscount: discount.maxDiscount?.toString() || '',
        validFrom: discount.validFrom.toISOString().split('T')[0],
        validTo: discount.validTo.toISOString().split('T')[0],
        active: discount.active,
      });
      setConditions((discount.conditions || []).map(condition => 
        condition.type === 'specific_products' && !condition.minQuantity 
          ? { ...condition, minQuantity: 1 }
          : condition
      ));
      setFreeGiftProducts(discount.freeGiftProducts || []);
      setValidDays(discount.validDays || []);
    } else {
      setFormData({
        name: '',
        description: '',
        type: 'percentage',
        value: '',
        minAmount: '',
        maxDiscount: '',
        validFrom: new Date().toISOString().split('T')[0],
        validTo: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
        active: true,
      });
      setConditions([]);
      setFreeGiftProducts([]);
      setValidDays([]);
    }
  }, [discount]);

  if (!isOpen) return null;

  const handleSubmit = async () => {
    // Validate required fields
    if (!formData.name.trim()) {
      swalConfig.warning('Please enter a discount name');
      return;
    }

    if (formData.type !== 'free_gift' && (!formData.value || parseFloat(formData.value) <= 0)) {
      swalConfig.warning('Please enter a valid discount value');
      return;
    }

    if (!formData.validFrom || !formData.validTo) {
      swalConfig.warning('Please select valid dates');
      return;
    }

    // Validate specific products conditions
    const specificProductsConditions = conditions.filter(c => c.type === 'specific_products');
    for (const condition of specificProductsConditions) {
      if (!condition.value || (Array.isArray(condition.value) && condition.value.length === 0)) {
        swalConfig.warning('Please select at least one product for specific products conditions');
        return;
      }
      if (!condition.minQuantity || condition.minQuantity < 1) {
        swalConfig.warning('Minimum quantity must be at least 1 for specific products conditions');
        return;
      }
    }

    if (conditions.some(condition => condition.type === 'card_type' || condition.type === 'bank_name')) {
      swalConfig.warning('Card-specific discount conditions are not supported by M-Pesa, cash, or bank payments. Remove them before saving.');
      return;
    }

    const discountData: Discount = {
      id: discount?.id || Date.now().toString(),
      name: formData.name,
      description: formData.description,
      type: formData.type,
      value: formData.type === 'free_gift' ? 0 : parseFloat(formData.value),
      conditions,
      freeGiftProducts: formData.type === 'free_gift' ? freeGiftProducts : undefined,
      minAmount: formData.minAmount ? parseFloat(formData.minAmount) : undefined,
      maxDiscount: formData.maxDiscount ? parseFloat(formData.maxDiscount) : undefined,
      validFrom: new Date(formData.validFrom),
      validTo: new Date(formData.validTo),
      validDays: validDays.length > 0 ? validDays : undefined,
      active: formData.active,
      createdAt: discount?.createdAt || new Date(),
    };

    try {
      swalConfig.loading(`${discount ? 'Updating' : 'Creating'} discount...`);
      const { discountsService } = await import('../../lib/services');
      
      if (discount) {
        await discountsService.update(discount.id, discountData);
        dispatch({ type: 'UPDATE_DISCOUNT', payload: discountData });
        swalConfig.success('Discount updated successfully!');
      } else {
        const newDiscount = await discountsService.create(discountData);
        dispatch({ type: 'ADD_DISCOUNT', payload: newDiscount });
        swalConfig.success('Discount created successfully!');
      }
      
      onClose();
    } catch (error) {
      console.error('Error saving discount:', error);
      swalConfig.error('Failed to save discount. Please try again.');
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? (e.target as HTMLInputElement).checked : value
    }));
  };

  const addCondition = () => {
    setConditions(prev => [...prev, {
      type: 'min_amount',
      value: '',
      operator: 'greater_than'
    }]);
  };

  const updateCondition = <K extends keyof DiscountCondition,>(index: number, field: K, value: DiscountCondition[K]) => {
    setConditions(prev => prev.map((condition, i) => {
      if (i === index) {
        const updatedCondition = { ...condition, [field]: value };
        
        // Set default minQuantity when switching to specific_products type
        if (field === 'type' && value === 'specific_products' && !updatedCondition.minQuantity) {
          updatedCondition.minQuantity = 1;
        }
        
        return updatedCondition;
      }
      return condition;
    }));
  };

  const removeCondition = (index: number) => {
    setConditions(prev => prev.filter((_, i) => i !== index));
  };

  const toggleDay = (day: number) => {
    setValidDays(prev => 
      prev.includes(day) 
        ? prev.filter(d => d !== day)
        : [...prev, day].sort()
    );
  };

  const toggleProduct = (productId: string) => {
    setFreeGiftProducts(prev => 
      prev.includes(productId)
        ? prev.filter(id => id !== productId)
        : [...prev, productId]
    );
  };

  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  return (
    <div className="modal-overlay">
      <div className="modal max-w-4xl">
        <div className="modal-header">
          <h2 className="text-xl font-bold text-gray-900">
            {discount ? 'Edit Discount' : 'Add New Discount'}
          </h2>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 p-2 rounded-xl hover:bg-gray-100 transition-colors"
          >
            <X className="h-6 w-6" />
          </button>
        </div>

        <div className="modal-body space-y-6">
          {/* Basic Information */}
          <div>
            <h3 className="text-lg font-semibold text-gray-900 mb-4">Basic Information</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Discount Name *
                </label>
                <input
                  type="text"
                  name="name"
                  value={formData.name}
                  onChange={handleChange}
                  required
                  className="input"
                  placeholder="Enter discount name"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Discount Type *
                </label>
                <select
                  name="type"
                  value={formData.type}
                  onChange={handleChange}
                  className="select"
                >
                  <option value="percentage">Percentage Discount</option>
                  <option value="fixed">Fixed Amount Discount</option>
                  <option value="free_gift">Free Gift</option>
                </select>
              </div>
            </div>

            <div className="mt-4">
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Description
              </label>
              <textarea
                name="description"
                value={formData.description}
                onChange={handleChange}
                rows={3}
                className="textarea"
                placeholder="Enter discount description"
              />
            </div>
          </div>

          {/* Discount Value */}
          <div>
            <h3 className="text-lg font-semibold text-gray-900 mb-4">Discount Value</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {formData.type !== 'free_gift' && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    {formData.type === 'percentage' ? 'Percentage (%)' : `Amount (${state.settings.currency})`} *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    name="value"
                    value={formData.value}
                    onChange={handleChange}
                    required
                    className="input"
                    placeholder={formData.type === 'percentage' ? '10' : '100'}
                  />
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Minimum Amount ({state.settings.currency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  name="minAmount"
                  value={formData.minAmount}
                  onChange={handleChange}
                  className="input"
                  placeholder="0"
                />
              </div>

              {formData.type === 'percentage' && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Maximum Discount ({state.settings.currency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    name="maxDiscount"
                    value={formData.maxDiscount}
                    onChange={handleChange}
                    className="input"
                    placeholder="No limit"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Free Gift Products */}
          {formData.type === 'free_gift' && (
            <div>
              <h3 className="text-lg font-semibold text-gray-900 mb-4">Free Gift Products</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 max-h-48 overflow-y-auto border border-gray-200 rounded-xl p-4">
                {state.products.map(product => (
                  <label key={product.id} className="flex items-center space-x-3 p-3 border border-gray-200 rounded-xl hover:bg-gray-50 cursor-pointer transition-colors">
                    <input
                      type="checkbox"
                      checked={freeGiftProducts.includes(product.id)}
                      onChange={() => toggleProduct(product.id)}
                      className="rounded border-gray-300 text-amber-600 focus:ring-amber-500"
                    />
                    <div className="flex-1 min-w-0">
                      <span className="text-sm font-medium text-gray-900 truncate block">{product.name}</span>
                      <span className="text-xs text-gray-500">{state.settings.currency} {product.price.toFixed(2)}</span>
                    </div>
                  </label>
                ))}
              </div>
              {freeGiftProducts.length === 0 && (
                <p className="text-sm text-gray-500 mt-2">Please select at least one product for free gift</p>
              )}
            </div>
          )}

          {/* Valid Days */}
          <div>
            <h3 className="text-lg font-semibold text-gray-900 mb-4">Valid Days (Optional)</h3>
            <p className="text-sm text-gray-600 mb-3">Select specific days when this discount is valid. Leave empty for all days.</p>
            <div className="grid grid-cols-7 gap-2">
              {dayNames.map((day, index) => (
                <button
                  key={index}
                  type="button"
                  onClick={() => toggleDay(index)}
                  className={`btn btn-sm transition-all ${
                    validDays.includes(index) ? 'btn-primary' : 'btn-secondary'
                  }`}
                >
                  {day.slice(0, 3)}
                </button>
              ))}
            </div>
          </div>

          {/* Conditions */}
          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-lg font-semibold text-gray-900">Additional Conditions</h3>
                <p className="text-sm text-gray-600">Add specific conditions that must be met for this discount to apply</p>
              </div>
              <button
                type="button"
                onClick={addCondition}
                className="btn btn-primary btn-sm"
              >
                <Plus className="h-4 w-4" />
                Add Condition
              </button>
            </div>

            {conditions.some(condition => condition.type === 'card_type' || condition.type === 'bank_name') && (
              <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                This discount has an old card-specific condition. Remove it before saving; current payments are M-Pesa, cash, or bank.
              </div>
            )}

            {conditions.length > 0 && (
              <div className="space-y-4 max-h-64 overflow-y-auto">
                {conditions.map((condition, index) => (
                  <div key={index} className="card p-4 border border-gray-200">
                    <div className={`grid gap-4 ${condition.type === 'specific_products' ? 'grid-cols-1 md:grid-cols-4' : 'grid-cols-1 md:grid-cols-3'}`}>
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-2">
                          Condition Type
                        </label>
                        <select
                          value={condition.type}
                          onChange={(e) => updateCondition(index, 'type', e.target.value as DiscountCondition['type'])}
                          className="select"
                        >
                          <option value="min_amount">Minimum Amount</option>
                          <option value="specific_products">Specific Products</option>
                          <option value="payment_method">Payment Method</option>
                          <option value="customer_tier">Customer Tier</option>
                          {(discount && (condition.type === 'card_type' || condition.type === 'bank_name')) && (
                            <option value={condition.type}>Unsupported legacy card condition</option>
                          )}
                        </select>
                      </div>

                      <div className={condition.type === 'specific_products' ? 'md:col-span-2' : ''}>
                        <label className="block text-sm font-medium text-gray-700 mb-2">
                          {condition.type === 'specific_products' ? 'Products & Minimum Quantity' : 'Value'}
                        </label>
                        {condition.type === 'specific_products' ? (
                          <div className="space-y-3">
                            <div className="border border-gray-200 rounded-lg p-3 bg-gray-50">
                              <label className="block text-xs font-medium text-gray-700 mb-2">
                                Select Products
                              </label>
                              <select
                                multiple
                                value={Array.isArray(condition.value) ? condition.value.filter((productId): productId is string => typeof productId === 'string') : []}
                                onChange={(e) => {
                                  const selectedOptions = Array.from(e.target.selectedOptions, option => option.value);
                                  updateCondition(index, 'value', selectedOptions);
                                }}
                                className="select"
                                size={3}
                              >
                                {state.products.map(product => (
                                  <option key={product.id} value={product.id}>
                                    {product.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="mt-3">
                              <label className="block text-xs font-medium text-gray-700 mb-1">
                                Minimum Quantity Required
                              </label>
                              <input
                                type="number"
                                min="1"
                                value={condition.minQuantity || 1}
                                onChange={(e) => updateCondition(index, 'minQuantity', parseInt(e.target.value) || 1)}
                                className="input"
                                placeholder="1"
                              />
                            </div>
                            <p className="text-xs text-amber-600 mt-2">
                              💡 Customer must purchase at least {condition.minQuantity || 1} of any selected product(s)
                              {Array.isArray(condition.value) && condition.value.length > 0 && (
                                <span className="block mt-1 text-gray-600">
                                  Example: Buy {condition.minQuantity || 1} or more from: {condition.value.filter((productId): productId is string => typeof productId === 'string').map(productId => {
                                    const product = state.products.find(p => p.id === productId);
                                    return product?.name;
                                  }).filter(Boolean).join(', ')}
                                </span>
                              )}
                            </p>
                          </div>
                        ) : condition.type === 'payment_method' ? (
                          <select
                            value={conditionInputValue(condition.value)}
                            onChange={(e) => updateCondition(index, 'value', e.target.value)}
                            className="select"
                          >
                            <option value="">Select Payment Method</option>
                            <option value="mpesa">M-Pesa</option>
                            <option value="cash">Cash</option>
                            <option value="bank">Bank</option>
                          </select>
                        ) : condition.type === 'customer_tier' ? (
                          <select
                            value={conditionInputValue(condition.value)}
                            onChange={(e) => updateCondition(index, 'value', e.target.value)}
                            className="select"
                          >
                            <option value="">Select Tier</option>
                            <option value="Standard">Standard</option>
                            <option value="Premium">Premium</option>
                            <option value="VIP">VIP</option>
                            <option value="Wholesale">Wholesale</option>
                          </select>
                        ) : condition.type === 'card_type' ? (
                          <div>
                            <select
                              value={conditionInputValue(condition.value)}
                              onChange={(e) => updateCondition(index, 'value', e.target.value)}
                              className="select"
                            >
                              <option value="">Select Card Type</option>
                              <option value="visa">Visa</option>
                              <option value="mastercard">Mastercard</option>
                              <option value="amex">American Express</option>
                              <option value="discover">Discover</option>
                            </select>
                            <p className="text-xs text-amber-600 mt-1">This old card condition must be removed or replaced.</p>
                          </div>
                        ) : condition.type === 'bank_name' ? (
                          <div>
                            <input
                              type="text"
                              value={conditionInputValue(condition.value)}
                              onChange={(e) => updateCondition(index, 'value', e.target.value)}
                              className="input"
                              placeholder="Enter bank or card provider"
                            />
                            <p className="text-xs text-amber-600 mt-1">This old card condition must be removed or replaced.</p>
                          </div>
                        ) : (
                          <input
                            type={condition.type === 'min_amount' ? 'number' : 'text'}
                            step={condition.type === 'min_amount' ? '0.01' : undefined}
                            min={condition.type === 'min_amount' ? '0' : undefined}
                            value={conditionInputValue(condition.value)}
                            onChange={(e) => updateCondition(index, 'value', e.target.value)}
                            className="input"
                            placeholder="Enter value"
                          />
                        )}
                      </div>

                      <div className="flex items-end">
                        <button
                          type="button"
                          onClick={() => removeCondition(index)}
                          className="btn btn-danger btn-sm w-full"
                        >
                          <Trash2 className="h-4 w-4" />
                          Remove
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Validity Period */}
          <div>
            <h3 className="text-lg font-semibold text-gray-900 mb-4">Validity Period</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Valid From *
                </label>
                <input
                  type="date"
                  name="validFrom"
                  value={formData.validFrom}
                  onChange={handleChange}
                  required
                  className="input"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Valid To *
                </label>
                <input
                  type="date"
                  name="validTo"
                  value={formData.validTo}
                  onChange={handleChange}
                  required
                  className="input"
                />
              </div>
            </div>
          </div>

          {/* Status */}
          <div className="border-t border-gray-200 pt-6">
            <label className="flex items-center space-x-3">
              <input
                type="checkbox"
                name="active"
                checked={formData.active}
                onChange={handleChange}
                className="rounded border-gray-300 text-amber-600 focus:ring-amber-500 h-5 w-5"
              />
              <div>
                <span className="text-sm font-medium text-gray-700">Active</span>
                <p className="text-xs text-gray-500">Enable this discount to be automatically applied</p>
              </div>
            </label>
          </div>

        </div>

        <div className="modal-footer">
          <button
            type="button"
            onClick={onClose}
            className="btn btn-secondary btn-md"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            className="btn btn-primary btn-md"
          >
            {discount ? 'Update Discount' : 'Add Discount'}
          </button>
        </div>
      </div>
    </div>
  );
}
