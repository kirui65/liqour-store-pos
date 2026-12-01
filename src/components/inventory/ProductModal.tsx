import React, { useState, useEffect, useMemo, useRef } from 'react';
import { X, Scale, Check, ChevronDown, Plus } from 'lucide-react';
import { Product, ProductBatch } from '../../types';
import { useApp } from '../../context/SupabaseAppContext';
import Swal from 'sweetalert2';

const PRODUCT_CATEGORIES = [
  'Beer',
  'Wine',
  'Spirits',
  'Ready to Drink',
  'Mixers',
  'Snacks',
  'Accessories',
];

interface ProductModalProps {
  isOpen: boolean;
  onClose: () => void;
  product: Product | null;
}

export function ProductModal({ isOpen, onClose, product }: ProductModalProps) {
  const { dispatch } = useApp();
  
  const [formData, setFormData] = useState({
    name: '',
    sku: '',
    barcode: '',
    brand: '',
    volumeMl: '',
    abv: '',
    ageRestricted: true,
    price: '',
    cost: '',
    stock: '',
    minStock: '',
    category: '',
    description: '',
    taxable: true,
    active: true,
    isWeightBased: false,
    pricePerUnit: '',
    unit: 'kg',
    image: '',
    trackInventory: true,
  });
  
  const [batches, setBatches] = useState<ProductBatch[]>([]);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [activeCategoryIndex, setActiveCategoryIndex] = useState(-1);
  const categoryPickerRef = useRef<HTMLDivElement>(null);
  const filteredCategories = useMemo(() => {
    const query = formData.category.trim().toLocaleLowerCase();
    return query
      ? PRODUCT_CATEGORIES.filter(category => category.toLocaleLowerCase().includes(query))
      : PRODUCT_CATEGORIES;
  }, [formData.category]);
  const categoryAlreadyExists = PRODUCT_CATEGORIES.some(
    category => category.toLocaleLowerCase() === formData.category.trim().toLocaleLowerCase()
  );

  useEffect(() => {
    if (!categoryOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!categoryPickerRef.current?.contains(event.target as Node)) {
        setCategoryOpen(false);
        setActiveCategoryIndex(-1);
      }
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer);
  }, [categoryOpen]);

  useEffect(() => {
    setCategoryOpen(false);
    setActiveCategoryIndex(-1);
    if (product) {
      setFormData({
        name: product.name,
        sku: product.sku,
        barcode: product.barcode || '',
        brand: product.brand || '',
        volumeMl: product.volumeMl?.toString() || '',
        abv: product.abv?.toString() || '',
        ageRestricted: product.ageRestricted ?? true,
        price: product.price.toString(),
        cost: product.cost.toString(),
        stock: product.stock.toString(),
        minStock: product.minStock.toString(),
        category: product.category,
        description: product.description,
        taxable: product.taxable,
        active: product.active,
        isWeightBased: product.isWeightBased || false,
        pricePerUnit: product.pricePerUnit?.toString() || '',
        unit: product.unit || 'kg',
        image: product.image || '',
        trackInventory: product.trackInventory ?? true,
      });
      setBatches(product.batches || []);
    } else {
      setFormData({
        name: '',
        sku: '',
        barcode: '',
        brand: '',
        volumeMl: '',
        abv: '',
        ageRestricted: true,
        price: '',
        cost: '',
        stock: '',
        minStock: '',
        category: '',
        description: '',
        taxable: true,
        active: true,
        isWeightBased: false,
        pricePerUnit: '',
        unit: 'kg',
        image: '',
        trackInventory: true,
      });
      setBatches([]);
    }
  }, [product]);

  if (!isOpen) return null;

  const handleSubmit = async () => {
    // Validate required fields
    if (!formData.name.trim()) {
      await Swal.fire({
        title: 'Error!',
        text: 'Please enter a product name',
        icon: 'error',
        confirmButtonText: 'OK'
      });
      return;
    }

    if (!formData.category.trim()) {
      await Swal.fire({
        title: 'Error!',
        text: 'Please enter a category',
        icon: 'error',
        confirmButtonText: 'OK'
      });
      return;
    }

    if (formData.volumeMl && (!Number.isFinite(Number(formData.volumeMl)) || Number(formData.volumeMl) <= 0)) {
      await Swal.fire({
        title: 'Check bottle size',
        text: 'Bottle or pack size must be a positive number of millilitres.',
        icon: 'error',
        confirmButtonText: 'OK'
      });
      return;
    }

    if (formData.abv && (!Number.isFinite(Number(formData.abv)) || Number(formData.abv) < 0 || Number(formData.abv) > 100)) {
      await Swal.fire({
        title: 'Check alcohol percentage',
        text: 'ABV must be between 0 and 100 percent.',
        icon: 'error',
        confirmButtonText: 'OK'
      });
      return;
    }

    if (!formData.sku.trim()) {
      await Swal.fire({
        title: 'Error!',
        text: 'Please enter a SKU',
        icon: 'error',
        confirmButtonText: 'OK'
      });
      return;
    }

    if (formData.isWeightBased) {
      if (!formData.pricePerUnit || parseFloat(formData.pricePerUnit) <= 0) {
        await Swal.fire({
          title: 'Error!',
          text: 'Please enter a valid price per unit for weight-based product',
          icon: 'error',
          confirmButtonText: 'OK'
        });
        return;
      }
    } else {
      if (!formData.price || parseFloat(formData.price) <= 0) {
        await Swal.fire({
          title: 'Error!',
          text: 'Please enter a valid price',
          icon: 'error',
          confirmButtonText: 'OK'
        });
        return;
      }
    }

    if (!formData.cost || parseFloat(formData.cost) < 0) {
      await Swal.fire({
        title: 'Error!',
        text: 'Please enter a valid cost price (or 0 if no cost)',
        icon: 'error',
        confirmButtonText: 'OK'
      });
      return;
    }

    // Only validate stock fields if inventory tracking is enabled
    if (formData.trackInventory) {
      if (!formData.stock || parseInt(formData.stock) < 0) {
        await Swal.fire({
          title: 'Error!',
          text: 'Please enter a valid stock quantity',
          icon: 'error',
          confirmButtonText: 'OK'
        });
        return;
      }

      if (!formData.minStock || parseInt(formData.minStock) < 0) {
        await Swal.fire({
          title: 'Error!',
          text: 'Please enter a valid minimum stock level',
          icon: 'error',
          confirmButtonText: 'OK'
        });
        return;
      }
    }

    const productData: Product = {
      id: product?.id || Date.now().toString(),
      name: formData.name,
      sku: formData.sku,
      barcode: formData.barcode || undefined,
      price: formData.isWeightBased ? 0 : parseFloat(formData.price),
      cost: parseFloat(formData.cost),
      stock: formData.trackInventory ? parseInt(formData.stock) : 999999,
      minStock: formData.trackInventory ? parseInt(formData.minStock) : 0,
      category: formData.category,
      brand: formData.brand.trim() || undefined,
      volumeMl: formData.volumeMl ? parseInt(formData.volumeMl, 10) : undefined,
      abv: formData.abv ? parseFloat(formData.abv) : undefined,
      ageRestricted: formData.ageRestricted,
      description: formData.description,
      taxable: formData.taxable,
      active: formData.active,
      isWeightBased: formData.isWeightBased,
      pricePerUnit: formData.isWeightBased ? parseFloat(formData.pricePerUnit) : undefined,
      unit: formData.isWeightBased ? formData.unit : undefined,
      image: formData.image || undefined,
      trackInventory: formData.trackInventory,
      batches,
      createdAt: product?.createdAt || new Date(),
      updatedAt: new Date(),
    };

    try {
      const { productsService } = await import('../../lib/services');
      
      if (product) {
        await productsService.update(productData.id, productData);
        dispatch({ type: 'UPDATE_PRODUCT', payload: productData });
        await Swal.fire({
          title: 'Success!',
          text: 'Product updated successfully',
          icon: 'success',
          confirmButtonText: 'OK'
        });
      } else {
        const newProduct = await productsService.create(productData);
        dispatch({ type: 'ADD_PRODUCT', payload: newProduct });
        await Swal.fire({
          title: 'Success!',
          text: 'Product added successfully',
          icon: 'success',
          confirmButtonText: 'OK'
        });
      }
      onClose();
    } catch (error) {
      console.error('Error saving product:', error);
      await Swal.fire({
        title: 'Error!',
        text: 'Failed to save product. Please try again.',
        icon: 'error',
        confirmButtonText: 'OK'
      });
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? (e.target as HTMLInputElement).checked : value
    }));
  };

  const chooseCategory = (category: string) => {
    setFormData(prev => ({ ...prev, category }));
    setCategoryOpen(false);
    setActiveCategoryIndex(-1);
  };

  const handleCategoryKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      setCategoryOpen(false);
      setActiveCategoryIndex(-1);
      return;
    }

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setCategoryOpen(true);
      setActiveCategoryIndex(current => {
        if (filteredCategories.length === 0) return -1;
        if (event.key === 'ArrowDown') return (current + 1) % filteredCategories.length;
        return current <= 0 ? filteredCategories.length - 1 : current - 1;
      });
      return;
    }

    if (event.key === 'Enter' && categoryOpen && activeCategoryIndex >= 0) {
      event.preventDefault();
      const category = filteredCategories[activeCategoryIndex];
      if (category) chooseCategory(category);
    }
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = (event) => {
        setFormData(prev => ({
          ...prev,
          image: event.target?.result as string
        }));
      };
      reader.readAsDataURL(file);
    }
  };

  const addBatch = () => {
    const newBatch: ProductBatch = {
      id: Date.now().toString(),
      batchNumber: `BATCH-${Date.now().toString().slice(-6)}`,
      manufacturingDate: new Date(),
      expiryDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
      quantity: 0,
      costPrice: parseFloat(formData.cost) || 0,
      supplierInfo: '',
    };
    setBatches(prev => [...prev, newBatch]);
  };

  const updateBatch = <K extends keyof ProductBatch,>(index: number, field: K, value: ProductBatch[K]) => {
    setBatches(prev => prev.map((batch, i) => 
      i === index ? { ...batch, [field]: value } : batch
    ));
  };

  const removeBatch = (index: number) => {
    setBatches(prev => prev.filter((_, i) => i !== index));
  };

  return (
    <div className="modal-overlay">
      <div className="modal max-w-4xl">
        <div className="modal-header">
          <h2 className="text-xl font-bold text-gray-900">
            {product ? 'Edit Product' : 'Add New Product'}
          </h2>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 p-2 rounded-xl hover:bg-gray-100 transition-colors"
          >
            <X className="h-6 w-6" />
          </button>
        </div>

        <div className="modal-body space-y-6">
          <div>
            <h3 className="text-lg font-semibold text-gray-900 mb-4">Basic Information</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Product Name *
                </label>
                <input
                  type="text"
                  name="name"
                  value={formData.name}
                  onChange={handleChange}
                  required
                  className="input"
                  placeholder="Enter product name"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Category *
                </label>
                <div ref={categoryPickerRef} className="relative">
                  <div className="relative">
                    <input
                      id="product-category-input"
                      type="text"
                      name="category"
                      value={formData.category}
                      onChange={event => {
                        setFormData(prev => ({ ...prev, category: event.target.value }));
                        setCategoryOpen(true);
                        setActiveCategoryIndex(-1);
                      }}
                      onFocus={() => setCategoryOpen(true)}
                      onKeyDown={handleCategoryKeyDown}
                      required
                      role="combobox"
                      aria-autocomplete="list"
                      aria-expanded={categoryOpen}
                      aria-controls="product-category-options"
                      aria-activedescendant={activeCategoryIndex >= 0 ? `product-category-option-${activeCategoryIndex}` : undefined}
                      className="input pr-12"
                      placeholder="Choose or enter a category"
                    />
                    <button
                      type="button"
                      aria-label={categoryOpen ? 'Hide category options' : 'Show category options'}
                      aria-expanded={categoryOpen}
                      onClick={() => {
                        setCategoryOpen(open => !open);
                        setActiveCategoryIndex(-1);
                      }}
                      className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-amber-50 hover:text-amber-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                    >
                      <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${categoryOpen ? 'rotate-180' : ''}`} />
                    </button>
                  </div>

                  {categoryOpen && (
                    <div
                      id="product-category-options"
                      role="listbox"
                      aria-label="Product categories"
                      className="absolute left-0 right-0 z-50 mt-2 max-h-64 overflow-y-auto rounded-2xl border border-gray-200 bg-white p-2 shadow-xl shadow-gray-900/10 ring-1 ring-black/5 animate-scale-in"
                    >
                      <p className="px-3 pb-2 pt-1 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                        Categories
                      </p>
                      {filteredCategories.map((category, index) => {
                        const selected = category.toLocaleLowerCase() === formData.category.trim().toLocaleLowerCase();
                        const active = index === activeCategoryIndex;
                        return (
                          <button
                            id={`product-category-option-${index}`}
                            key={category}
                            type="button"
                            role="option"
                            aria-selected={selected}
                            onMouseDown={event => event.preventDefault()}
                            onMouseEnter={() => setActiveCategoryIndex(index)}
                            onClick={() => chooseCategory(category)}
                            className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm transition-colors ${
                              active || selected
                                ? 'bg-amber-50 font-medium text-amber-900'
                                : 'text-gray-700 hover:bg-gray-50'
                            }`}
                          >
                            <span>{category}</span>
                            {selected && <Check className="h-4 w-4 text-amber-700" />}
                          </button>
                        );
                      })}

                      {formData.category.trim() && !categoryAlreadyExists && (
                        <button
                          type="button"
                          role="option"
                          aria-selected="false"
                          onMouseDown={event => event.preventDefault()}
                          onClick={() => chooseCategory(formData.category.trim())}
                          className="mt-1 flex w-full items-center gap-2 rounded-xl border-t border-gray-100 px-3 py-3 text-left text-sm font-medium text-amber-800 transition-colors hover:bg-amber-50"
                        >
                          <Plus className="h-4 w-4" />
                          <span className="min-w-0 flex-1 truncate">Create “{formData.category.trim()}”</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  SKU *
                </label>
                <input
                  type="text"
                  name="sku"
                  value={formData.sku}
                  onChange={handleChange}
                  required
                  className="input"
                  placeholder="Enter SKU"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Barcode
                </label>
                <input
                  type="text"
                  name="barcode"
                  value={formData.barcode}
                  onChange={handleChange}
                  className="input"
                  placeholder="Enter barcode"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Description
                </label>
                <textarea
                  name="description"
                  value={formData.description}
                  onChange={handleChange}
                  rows={3}
                  className="textarea"
                  placeholder="Enter product description"
                />
              </div>
            </div>
          </div>

          <div>
            <h3 className="text-lg font-semibold text-gray-900 mb-4">Bottle Details</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Brand</label>
                <input
                  type="text"
                  name="brand"
                  value={formData.brand}
                  onChange={handleChange}
                  className="input"
                  placeholder="e.g. Jameson"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Bottle or pack size (ml)</label>
                <input
                  type="number"
                  name="volumeMl"
                  min="1"
                  step="1"
                  value={formData.volumeMl}
                  onChange={handleChange}
                  className="input"
                  placeholder="e.g. 750"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Alcohol by volume (ABV %)</label>
                <input
                  type="number"
                  name="abv"
                  min="0"
                  max="100"
                  step="0.1"
                  value={formData.abv}
                  onChange={handleChange}
                  className="input"
                  placeholder="e.g. 40"
                />
              </div>
              <label className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
                <input
                  type="checkbox"
                  name="ageRestricted"
                  checked={formData.ageRestricted}
                  onChange={handleChange}
                  className="mt-1 h-5 w-5 rounded border-gray-300 text-amber-600 focus:ring-amber-500"
                />
                <span>
                  <span className="block text-sm font-semibold text-gray-900">Require age verification</span>
                  <span className="mt-1 block text-xs text-gray-600">Keep enabled for alcohol and any age-restricted product.</span>
                </span>
              </label>
            </div>
          </div>

          <div>
            <h3 className="text-lg font-semibold text-gray-900 mb-4">Pricing & Stock</h3>
            
            <div className="mb-4">
              <label className="flex items-center space-x-3">
                <input
                  type="checkbox"
                  name="isWeightBased"
                  checked={formData.isWeightBased}
                  onChange={handleChange}
                  className="rounded border-gray-300 text-amber-600 focus:ring-amber-500 h-5 w-5"
                />
                <div className="flex items-center space-x-2">
                  <Scale className="h-4 w-4 text-gray-500" />
                  <span className="text-sm font-medium text-gray-700">Weight-based pricing</span>
                </div>
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {formData.isWeightBased ? (
                <>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Price per Unit *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      name="pricePerUnit"
                      value={formData.pricePerUnit}
                      onChange={handleChange}
                      required
                      className="input"
                      placeholder="0.00"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Unit *
                    </label>
                    <select
                      name="unit"
                      value={formData.unit}
                      onChange={handleChange}
                      className="select"
                    >
                      <option value="kg">Kilogram (kg)</option>
                      <option value="g">Gram (g)</option>
                      <option value="lb">Pound (lb)</option>
                      <option value="oz">Ounce (oz)</option>
                      <option value="l">Liter (l)</option>
                      <option value="ml">Milliliter (ml)</option>
                    </select>
                  </div>
                </>
              ) : (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Sale Price *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    name="price"
                    value={formData.price}
                    onChange={handleChange}
                    required
                    className="input"
                    placeholder="0.00"
                  />
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Cost Price *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  name="cost"
                  value={formData.cost}
                  onChange={handleChange}
                  required
                  className="input"
                  placeholder="0.00"
                />
              </div>
            </div>

            <div className="mt-6 mb-4">
              <label className="flex items-center space-x-3">
                <input
                  type="checkbox"
                  name="trackInventory"
                  checked={formData.trackInventory}
                  onChange={handleChange}
                  className="rounded border-gray-300 text-amber-600 focus:ring-amber-500 h-5 w-5"
                />
                <div className="flex items-center space-x-2">
                  <span className="text-sm font-medium text-gray-700">Track inventory for this product</span>
                </div>
              </label>
              <p className="text-xs text-gray-500 mt-1 ml-8">
                When disabled, stock levels won't be managed and inventory won't be deducted during sales
              </p>
            </div>

            {formData.trackInventory && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Current Stock *
                  </label>
                  <input
                    type="number"
                    min="0"
                    name="stock"
                    value={formData.stock}
                    onChange={handleChange}
                    required
                    className="input"
                    placeholder="0"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Minimum Stock Level *
                  </label>
                  <input
                    type="number"
                    min="0"
                    name="minStock"
                    value={formData.minStock}
                    onChange={handleChange}
                    required
                    className="input"
                    placeholder="0"
                  />
                </div>
              </div>
            )}
          </div>

          <div>
            <h3 className="text-lg font-semibold text-gray-900 mb-4">Product Image</h3>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Upload Image
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleImageUpload}
                  className="input"
                />
              </div>
              
              {formData.image && (
                <div className="flex items-center space-x-4">
                  <img
                    src={formData.image}
                    alt="Product preview"
                    className="h-20 w-20 object-cover rounded-lg border border-gray-200"
                  />
                  <button
                    type="button"
                    onClick={() => setFormData(prev => ({ ...prev, image: '' }))}
                    className="btn btn-secondary btn-sm"
                  >
                    Remove Image
                  </button>
                </div>
              )}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-lg font-semibold text-gray-900">Batch Management</h3>
                <p className="text-sm text-gray-600">Track manufacturing and expiry dates for better inventory control</p>
              </div>
              <button
                type="button"
                onClick={addBatch}
                className="btn btn-primary btn-sm"
              >
                Add Batch
              </button>
            </div>
            
            {batches.length > 0 && (
              <div className="space-y-4 max-h-64 overflow-y-auto">
                {batches.map((batch, index) => (
                  <div key={batch.id} className="card p-4 border border-gray-200">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">
                          Batch Number
                        </label>
                        <input
                          type="text"
                          value={batch.batchNumber}
                          onChange={(e) => updateBatch(index, 'batchNumber', e.target.value)}
                          className="input input-sm"
                        />
                      </div>
                      
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">
                          Manufacturing Date
                        </label>
                        <input
                          type="date"
                          value={batch.manufacturingDate?.toISOString().split('T')[0] || ''}
                          onChange={(e) => updateBatch(index, 'manufacturingDate', new Date(e.target.value))}
                          className="input input-sm"
                        />
                      </div>
                      
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">
                          Expiry Date
                        </label>
                        <input
                          type="date"
                          value={batch.expiryDate?.toISOString().split('T')[0] || ''}
                          onChange={(e) => updateBatch(index, 'expiryDate', new Date(e.target.value))}
                          className="input input-sm"
                        />
                      </div>
                      
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">
                          Quantity
                        </label>
                        <input
                          type="number"
                          min="0"
                          value={batch.quantity}
                          onChange={(e) => updateBatch(index, 'quantity', parseInt(e.target.value))}
                          className="input input-sm"
                        />
                      </div>
                      
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">
                          Cost Price
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={batch.costPrice}
                          onChange={(e) => updateBatch(index, 'costPrice', parseFloat(e.target.value))}
                          className="input input-sm"
                        />
                      </div>
                      
                      <div className="flex items-end">
                        <button
                          type="button"
                          onClick={() => removeBatch(index)}
                          className="btn btn-danger btn-sm w-full"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-gray-200 pt-6">
            <div className="flex space-x-6">
              <label className="flex items-center">
                <input
                  type="checkbox"
                  name="taxable"
                  checked={formData.taxable}
                  onChange={handleChange}
                  className="rounded border-gray-300 text-amber-600 focus:ring-amber-500 h-5 w-5"
                />
                <span className="ml-2 text-sm text-gray-700">Taxable</span>
              </label>

              <label className="flex items-center">
                <input
                  type="checkbox"
                  name="active"
                  checked={formData.active}
                  onChange={handleChange}
                  className="rounded border-gray-300 text-amber-600 focus:ring-amber-500 h-5 w-5"
                />
                <span className="ml-2 text-sm text-gray-700">Active</span>
              </label>
            </div>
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
            {product ? 'Update Product' : 'Add Product'}
          </button>
        </div>
      </div>
    </div>
  );
}
