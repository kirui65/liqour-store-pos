import { useState } from 'react';
import { Plus, Search, Edit, Trash2, Package, AlertTriangle, TrendingUp, TrendingDown } from 'lucide-react';
import { Product } from '../../types';
import { useApp } from '../../context/SupabaseAppContext';
import { ProductModal } from './ProductModal';
import { swalConfig } from '../../lib/sweetAlert';
import { getBusinessProfile } from '../../lib/businessTypes';
import { getExpiryStatus, getPackSize, getProductDetailLabels, matchesProductSearch } from '../../lib/businessWorkflow';

export function InventoryManager() {
  const { state, dispatch } = useApp();
  const businessProfile = getBusinessProfile(state.settings.businessType);
  const [focus, setFocus] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [showProductModal, setShowProductModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [sortBy, setSortBy] = useState<'name' | 'stock' | 'price'>('name');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  const categories = ['All', ...Array.from(new Set(state.products.map((p: Product) => p.category)))];
  const focusFilters = [
    { id: 'all', label: 'All products' },
    { id: 'low', label: 'Reorder stock' },
    ...(businessProfile.weightBased ? [{ id: 'weighted', label: 'Sold by weight' }] : []),
    ...(businessProfile.packSales ? [{ id: 'packs', label: state.settings.businessType === 'liquor_store' ? 'Case sales' : 'Pack sales' }] : []),
    ...(businessProfile.expiryAlerts ? [{ id: 'expiring', label: `Batches due within ${businessProfile.expiryDays} days` }, { id: 'expired', label: 'Expired batches' }] : []),
  ];
  const matchesFocus = (product: Product, filter: string) => {
    if (filter === 'low') return product.trackInventory !== false && product.stock <= product.minStock;
    if (filter === 'weighted') return product.isWeightBased === true;
    if (filter === 'packs') return getPackSize(product) > 1;
    if (filter === 'expiring' || filter === 'expired') return getExpiryStatus(product, businessProfile.expiryDays) === filter;
    return true;
  };

  const filteredProducts = state.products
    .filter(product => {
      const matchesSearch = matchesProductSearch(product, searchTerm);
      const matchesCategory = selectedCategory === 'All' || product.category === selectedCategory;
      return matchesSearch && matchesCategory && matchesFocus(product, focus);
    })
    .sort((a, b) => {
      let aValue: string | number;
      let bValue: string | number;

      switch (sortBy) {
        case 'name':
          aValue = a.name.toLowerCase();
          bValue = b.name.toLowerCase();
          break;
        case 'stock':
          aValue = a.stock;
          bValue = b.stock;
          break;
        case 'price':
          aValue = a.isWeightBased ? a.pricePerUnit || 0 : a.price;
          bValue = b.isWeightBased ? b.pricePerUnit || 0 : b.price;
          break;
        default:
          aValue = a.name.toLowerCase();
          bValue = b.name.toLowerCase();
      }

      if (sortOrder === 'asc') {
        return aValue < bValue ? -1 : aValue > bValue ? 1 : 0;
      } else {
        return aValue > bValue ? -1 : aValue < bValue ? 1 : 0;
      }
    });

  const lowStockProducts = state.products.filter((p: Product) => p.trackInventory !== false && p.stock <= p.minStock);
  const totalValue = state.products.reduce((sum: number, p: Product) => sum + (p.stock * p.cost), 0);
  const outOfStockProducts = state.products.filter((p: Product) => p.trackInventory !== false && p.stock === 0);

  const handleEditProduct = (product: Product) => {
    setEditingProduct(product);
    setShowProductModal(true);
  };

  const handleDeleteProduct = async (productId: string) => {
    const result = await swalConfig.deleteConfirm('product');
    if (result.isConfirmed) {
      try {
        swalConfig.loading('Deleting product...');
        const { productsService } = await import('../../lib/services');
        await productsService.delete(productId);
        dispatch({ type: 'DELETE_PRODUCT', payload: productId });
        swalConfig.success('Product deleted successfully!');
      } catch (error) {
        console.error('Error deleting product:', error);
        swalConfig.error('Failed to delete product. Please try again.');
      }
    }
  };

  const handleAddProduct = () => {
    setEditingProduct(null);
    setShowProductModal(true);
  };

  return (
    <div className="p-4 lg:p-6 space-y-6 bg-gray-50 min-h-full">
      {/* Header */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center space-y-4 lg:space-y-0">
        <div>
          <h1 className="text-2xl lg:text-3xl font-bold text-gray-900">Inventory Management</h1>
          <p className="text-gray-600 mt-1">{businessProfile.inventoryDescription}</p>
        </div>
        
        <button
          onClick={handleAddProduct}
          className="btn btn-primary btn-lg"
        >
          <Plus className="h-5 w-5" />
          <span>Add Product</span>
        </button>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 lg:gap-6">
        <div className="stat-card bg-gradient-to-br from-amber-500 to-amber-600">
          <div className="flex items-center justify-between relative z-10">
            <div>
              <p className="text-amber-100 text-sm font-medium">Total Products</p>
              <p className="text-2xl lg:text-3xl font-bold">{state.products.length}</p>
            </div>
            <div className="bg-white/20 p-3 rounded-2xl">
              <Package className="h-6 w-6 lg:h-8 lg:w-8" />
            </div>
          </div>
        </div>

        <div className="stat-card bg-gradient-to-br from-orange-500 to-orange-600">
          <div className="flex items-center justify-between relative z-10">
            <div>
              <p className="text-orange-100 text-sm font-medium">Low Stock Items</p>
              <p className="text-2xl lg:text-3xl font-bold">{lowStockProducts.length}</p>
            </div>
            <div className="bg-white/20 p-3 rounded-2xl">
              <AlertTriangle className="h-6 w-6 lg:h-8 lg:w-8" />
            </div>
          </div>
        </div>

        <div className="stat-card bg-gradient-to-br from-green-500 to-green-600">
          <div className="flex items-center justify-between relative z-10">
            <div>
              <p className="text-green-100 text-sm font-medium">Inventory Value</p>
              <p className="text-xl lg:text-2xl font-bold">{state.settings.currency} {totalValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
            </div>
            <div className="bg-white/20 p-3 rounded-2xl">
              <TrendingUp className="h-6 w-6 lg:h-8 lg:w-8" />
            </div>
          </div>
        </div>

        <div className="stat-card bg-gradient-to-br from-red-500 to-red-600">
          <div className="flex items-center justify-between relative z-10">
            <div>
              <p className="text-red-100 text-sm font-medium">Out of Stock</p>
              <p className="text-2xl lg:text-3xl font-bold">{outOfStockProducts.length}</p>
            </div>
            <div className="bg-white/20 p-3 rounded-2xl">
              <TrendingDown className="h-6 w-6 lg:h-8 lg:w-8" />
            </div>
          </div>
        </div>
      </div>

      <section className="rounded-2xl border border-amber-200 bg-white p-4 sm:p-5" aria-label={`${businessProfile.label} stock tools`}>
        <h2 className="font-bold text-gray-950">{businessProfile.label} stock tools</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {focusFilters.map(filter => <button key={filter.id} type="button" aria-pressed={focus === filter.id} onClick={() => setFocus(filter.id)} className={`rounded-xl border px-3 py-2 text-sm font-semibold ${focus === filter.id ? 'border-amber-600 bg-amber-50 text-amber-900' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}`}>{filter.label} <span className="ml-1 rounded-full bg-gray-100 px-1.5 text-xs text-gray-700">{state.products.filter(product => matchesFocus(product, filter.id)).length}</span></button>)}
        </div>
        {businessProfile.expiryAlerts && <p className="mt-3 text-xs text-gray-500">Expiry alerts use recorded batch dates and quantities. Review the affected stock before selling; the stock tools do not automatically remove products.</p>}
      </section>

      {/* Filters and Controls */}
      <div className="card p-4 lg:p-6">
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center space-y-4 lg:space-y-0 gap-4">
          <div className="flex flex-col sm:flex-row space-y-4 sm:space-y-0 sm:space-x-4 flex-1 w-full lg:w-auto">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-5 w-5" />
              <input
                type="text"
                placeholder={businessProfile.searchPlaceholder}
                aria-label="Search inventory"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="input pl-10"
              />
            </div>

            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="select min-w-[150px]"
            >
              {categories.map(category => (
                <option key={category} value={category}>{category}</option>
              ))}
            </select>

            <select
              value={`${sortBy}-${sortOrder}`}
              onChange={(e) => {
                const [field, order] = e.target.value.split('-');
                setSortBy(field as 'name' | 'stock' | 'price');
                setSortOrder(order as 'asc' | 'desc');
              }}
              className="select min-w-[150px]"
            >
              <option value="name-asc">Name A-Z</option>
              <option value="name-desc">Name Z-A</option>
              <option value="stock-asc">Stock Low-High</option>
              <option value="stock-desc">Stock High-Low</option>
              <option value="price-asc">Price Low-High</option>
              <option value="price-desc">Price High-Low</option>
            </select>
          </div>
        </div>
      </div>

      {/* Products Table */}
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="table">
            <thead className="table-header">
              <tr>
                <th className="table-header-cell">Product</th>
                <th className="table-header-cell">SKU</th>
                <th className="table-header-cell">Category</th>
                <th className="table-header-cell">Selling price</th>
                <th className="table-header-cell">Buying price</th>
                <th className="table-header-cell">Gross profit / unit</th>
                <th className="table-header-cell">Stock</th>
                <th className="table-header-cell">Status</th>
                <th className="table-header-cell text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {filteredProducts.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-6 py-14 text-center">
                    <Package className="mx-auto h-10 w-10 text-gray-300" />
                    <p className="mt-3 font-semibold text-gray-700">No products found</p>
                    <p className="mt-1 text-sm text-gray-500">Try a different search or category.</p>
                  </td>
                </tr>
              )}
              {filteredProducts.map((product) => {
                const isLowStock = product.trackInventory !== false && product.stock <= product.minStock;
                const isOutOfStock = product.trackInventory !== false && product.stock === 0;
                
                return (
                  <tr key={product.id} className="table-row">
                    <td className="table-cell">
                      <div className="flex items-center">
                        <div className="h-10 w-10 bg-gray-100 rounded-xl flex items-center justify-center flex-shrink-0">
                          <Package className="h-5 w-5 text-gray-400" />
                        </div>
                        <div className="ml-4 min-w-0">
                          <div className="text-sm font-semibold text-gray-900 truncate">{product.name}</div>
                          <div className="text-xs text-gray-500 truncate">{product.description}</div>
                          {getProductDetailLabels(product, state.settings.businessType).map(detail => <div key={detail} className="text-xs text-gray-600">{detail}</div>)}
                          {businessProfile.expiryAlerts && getExpiryStatus(product, businessProfile.expiryDays) && <div className="mt-1 text-xs font-semibold text-orange-800">{getExpiryStatus(product, businessProfile.expiryDays) === 'expired' ? 'Expired batch recorded' : 'Batch expiry approaching'}</div>}
                        </div>
                      </div>
                    </td>
                    <td className="table-cell font-mono text-sm">{product.sku}</td>
                    <td className="table-cell">
                      <span className="badge badge-info">{product.category}</span>
                    </td>
                    <td className="table-cell font-semibold">
                      {state.settings.currency} {(product.isWeightBased ? product.pricePerUnit || 0 : product.price).toFixed(2)}{product.isWeightBased && ` / ${product.unit || 'kg'}`}
                    </td>
                    <td className="table-cell text-gray-600">
                      {state.settings.currency} {product.cost.toFixed(2)}{product.isWeightBased && ` / ${product.unit || 'kg'}`}
                    </td>
                    <td className="table-cell">
                      <span className={(product.isWeightBased ? product.pricePerUnit || 0 : product.price) < product.cost ? 'text-rose-700' : 'text-emerald-700'}>
                        {state.settings.currency} {((product.isWeightBased ? product.pricePerUnit || 0 : product.price) - product.cost).toFixed(2)}{product.isWeightBased && ` / ${product.unit || 'kg'}`}
                      </span>
                    </td>
                    <td className="table-cell">
                      <div className="flex items-center space-x-2">
                        <span className={`font-medium ${
                          isOutOfStock ? 'text-red-600' : isLowStock ? 'text-orange-600' : 'text-gray-900'
                        }`}>
                          {product.stock}{product.isWeightBased && ` ${product.unit || 'kg'}`}
                        </span>
                        {isLowStock && (
                          <AlertTriangle className="h-4 w-4 text-orange-500" />
                        )}
                      </div>
                    </td>
                    <td className="table-cell">
                      <span className={`badge ${
                        !product.active
                          ? 'bg-gray-100 text-gray-700'
                          : isOutOfStock
                          ? 'badge-danger'
                          : isLowStock
                          ? 'badge-warning'
                          : 'badge-success'
                      }`}>
                        {!product.active ? 'Inactive' : isOutOfStock ? 'Out of Stock' : isLowStock ? 'Low Stock' : product.trackInventory === false ? 'Not Tracked' : 'In Stock'}
                      </span>
                    </td>
                    <td className="table-cell text-right">
                      <div className="flex items-center justify-end space-x-2">
                        <button
                          onClick={() => handleEditProduct(product)}
                          className="text-amber-600 hover:text-amber-900 p-2 rounded-lg hover:bg-amber-50 transition-colors"
                          aria-label={`Edit ${product.name}`}
                        >
                          <Edit className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => handleDeleteProduct(product.id)}
                          className="text-red-600 hover:text-red-900 p-2 rounded-lg hover:bg-red-50 transition-colors"
                          aria-label={`Delete ${product.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <ProductModal
        isOpen={showProductModal}
        onClose={() => setShowProductModal(false)}
        product={editingProduct}
      />
    </div>
  );
}
