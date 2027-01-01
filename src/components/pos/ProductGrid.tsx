import { useState, useRef, useEffect, useMemo } from 'react';
import { Search, Plus, Package, Scale, ChevronLeft, ChevronRight } from 'lucide-react';
import { Product } from '../../types';
import { useApp } from '../../context/SupabaseAppContext';
import { getBusinessProfile } from '../../lib/businessTypes';
import type { BusinessType } from '../../lib/businessTypes';
import { getCatalogFilterValues, getExpiryStatus, getPackSize, getProductDetailLabels, matchesProductSearch } from '../../lib/businessWorkflow';
import { cartStockQuantity } from '../../lib/cartStock';
import { ProductQuantityDialog } from './ProductQuantityDialog';
import { ScaleWorkspace } from './ScaleWorkspace';

interface ProductGridProps {
  onAddToCart: (product: Product, weight?: number, quantity?: number) => void;
}

export function ProductGrid({ onAddToCart }: ProductGridProps) {
  const { state } = useApp();
  const businessProfile = getBusinessProfile(state.settings.businessType);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [catalogFilter, setCatalogFilter] = useState('All');
  const [scanFeedback, setScanFeedback] = useState('');
  const categoriesRef = useRef<HTMLDivElement>(null);
  const [showLeftScroll, setShowLeftScroll] = useState(false);
  const [showRightScroll, setShowRightScroll] = useState(false);

  const filteredProducts = state.products.filter(product => {
    const matchesSearch = matchesProductSearch(product, searchTerm);
    const matchesCategory = selectedCategory === 'All' || product.category === selectedCategory;
    const matchesCatalog = catalogFilter === 'All' || getCatalogFilterValues(product, state.settings.businessType).includes(catalogFilter);
    return matchesSearch && matchesCategory && matchesCatalog && product.active;
  });
  const catalogOptions = [...new Set(state.products.filter(product => product.active).flatMap(product => getCatalogFilterValues(product, state.settings.businessType)))].sort();

  const categories = useMemo(() => ['All', ...Array.from(new Set(state.products.map(p => p.category)))], [state.products]);
  const isTouchMode = state.settings.interfaceMode === 'touch';

  const checkScrollButtons = () => {
    if (categoriesRef.current) {
      const { scrollLeft, scrollWidth, clientWidth } = categoriesRef.current;
      setShowLeftScroll(scrollLeft > 0);
      setShowRightScroll(scrollLeft < scrollWidth - clientWidth - 5); // 5px tolerance
    }
  };

  useEffect(() => {
    checkScrollButtons();
    const categoriesElement = categoriesRef.current;
    if (categoriesElement) {
      categoriesElement.addEventListener('scroll', checkScrollButtons);
      return () => categoriesElement.removeEventListener('scroll', checkScrollButtons);
    }
  }, [categories]);

  const scrollCategories = (direction: 'left' | 'right') => {
    if (categoriesRef.current) {
      const scrollAmount = 200;
      const currentScroll = categoriesRef.current.scrollLeft;
      const targetScroll = direction === 'left' 
        ? currentScroll - scrollAmount 
        : currentScroll + scrollAmount;
      
      categoriesRef.current.scrollTo({
        left: targetScroll,
        behavior: 'smooth'
      });
    }
  };

  const handleProductClick = (product: Product) => {
    if (product.isWeightBased || (businessProfile.packSales && getPackSize(product) > 1)) {
      setSelectedProduct(product);
    } else {
      onAddToCart(product);
    }
  };

  const scanProduct = () => {
    const query = searchTerm.trim().toLocaleLowerCase();
    if (!query) return;
    const matches = state.products.filter(product => product.active && [product.barcode, product.sku].some(value => value?.toLocaleLowerCase() === query));
    if (matches.length !== 1) {
      setScanFeedback(matches.length > 1 ? 'More than one product uses that code. Select the correct product below.' : 'No exact barcode or SKU match. Select a product or scan another code.');
      return;
    }
    const product = matches[0];
    if (product.trackInventory !== false && product.stock <= cartStockQuantity(state.cart, product.id)) {
      setScanFeedback(`${product.name} has no stock available for this cart.`);
      return;
    }
    handleProductClick(product);
    setSearchTerm('');
    setScanFeedback(`Selected ${product.name}.`);
  };

  return (
    <>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-white">
        {/* Search and Filter Bar */}
        <div className="shrink-0 border-b border-gray-100 bg-white p-3 sm:p-4 lg:p-6">
          <div className="mb-2 sm:mb-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">{businessProfile.label}</p>
            <h2 className="mt-1 text-lg font-bold text-gray-950">{businessProfile.workspaceTitle}</h2>
            <p className="mt-1 hidden text-xs text-gray-500 sm:block">{businessProfile.description}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">{businessProfile.highlights.map(highlight => <span key={highlight} className="rounded-full bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-900">{highlight}</span>)}</div>
          </div>
          <div className="flex min-w-0 flex-col gap-2 sm:gap-4 lg:flex-row">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400 sm:left-4" />
              <input
                type="text"
                placeholder={businessProfile.searchPlaceholder}
                value={searchTerm}
                onChange={(event) => { setSearchTerm(event.target.value); setScanFeedback(''); }}
                onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); scanProduct(); } }}
                className={`input h-11 pl-10 text-base sm:pl-12 ${isTouchMode ? 'sm:h-14 sm:text-lg' : 'sm:h-12'}`}
                aria-label={businessProfile.searchPlaceholder}
              />
            </div>
            {businessProfile.catalogFilter && (
              <select aria-label={businessProfile.catalogFilter === 'brand' ? 'Filter by brand' : 'Filter by animal species'} value={catalogFilter} onChange={event => setCatalogFilter(event.target.value)} className="select h-11 max-w-full lg:max-w-44">
                <option value="All">{businessProfile.catalogFilter === 'brand' ? 'All brands' : 'All animal species'}</option>
                {catalogOptions.map(option => <option key={option} value={option}>{option}</option>)}
              </select>
            )}
            
            <div className="relative flex min-w-0 items-center lg:max-w-[50%]">
              {/* Left scroll button */}
              {showLeftScroll && (
                <button
                  onClick={() => scrollCategories('left')}
                  className="absolute left-0 z-10 flex items-center justify-center w-8 h-8 bg-white border border-gray-200 rounded-full shadow-sm hover:bg-gray-50 transition-all"
                  style={{ transform: 'translateX(-50%)' }}
                  aria-label="Scroll categories left"
                >
                  <ChevronLeft className="h-4 w-4 text-gray-600" />
                </button>
              )}

              {/* Categories container */}
              <div 
                ref={categoriesRef}
                className="scrollbar-hide flex max-w-full gap-2 overflow-x-auto scroll-smooth lg:max-w-xl lg:gap-3 lg:px-6"
                style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
              >
                {categories.map((category) => (
                  <button
                    key={category}
                    onClick={() => setSelectedCategory(category)}
                    className={`btn whitespace-nowrap transition-all flex-shrink-0 ${
                      selectedCategory === category
                        ? 'btn-primary'
                        : 'btn-secondary'
                    } min-h-11 px-3 py-2 text-sm ${isTouchMode ? 'sm:px-6 sm:py-3 sm:text-base' : 'sm:px-4 sm:py-2.5'}`}
                    aria-pressed={selectedCategory === category}
                  >
                    {category}
                  </button>
                ))}
              </div>

              {/* Right scroll button */}
              {showRightScroll && (
                <button
                  onClick={() => scrollCategories('right')}
                  className="absolute right-0 z-10 flex items-center justify-center w-8 h-8 bg-white border border-gray-200 rounded-full shadow-sm hover:bg-gray-50 transition-all"
                  style={{ transform: 'translateX(50%)' }}
                  aria-label="Scroll categories right"
                >
                  <ChevronRight className="h-4 w-4 text-gray-600" />
                </button>
              )}
            </div>
          </div>
        </div>

        {scanFeedback && <p role="status" className="shrink-0 bg-amber-50 px-4 py-2 text-sm text-amber-900">{scanFeedback}</p>}
        {state.settings.businessType === 'retail' && <p className="shrink-0 px-4 pt-2 text-xs text-gray-500">Scan a barcode or enter an exact SKU, then press Enter to add it.</p>}

        {state.settings.businessType === 'butchery' && <ScaleWorkspace />}

        {/* Product Grid */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 pb-24 sm:p-4 sm:pb-24 lg:p-6">
          {filteredProducts.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64">
              <div className="bg-gray-100 p-6 rounded-3xl mb-4">
                <Package className="h-16 w-16 text-gray-400" />
              </div>
              <p className="text-gray-500 text-lg font-medium">No products found</p>
              <p className="text-gray-400 text-sm mt-1">Try adjusting your search or filters</p>
            </div>
          ) : (
            <div className={`grid grid-cols-2 gap-2 sm:gap-4 lg:gap-6 ${
              isTouchMode 
                ? 'lg:grid-cols-3 xl:grid-cols-4'
                : 'sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6'
            }`}>
              {filteredProducts.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  onAddToCart={handleProductClick}
                  isTouchMode={isTouchMode}
                  currency={state.settings.currency}
                  businessType={state.settings.businessType}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {selectedProduct && (
        <ProductQuantityDialog key={selectedProduct.id} product={selectedProduct} businessType={state.settings.businessType} currency={state.settings.currency} availableStock={Math.max(0, selectedProduct.stock - cartStockQuantity(state.cart, selectedProduct.id))} onClose={() => setSelectedProduct(null)} onConfirm={onAddToCart} />
      )}
    </>
  );
}

interface ProductCardProps {
  product: Product;
  onAddToCart: (product: Product) => void;
  isTouchMode: boolean;
  currency: string;
  businessType: BusinessType;
}

function ProductCard({ product, onAddToCart, isTouchMode, currency, businessType }: ProductCardProps) {
  const businessProfile = getBusinessProfile(businessType);
  const expiryStatus = businessProfile.expiryAlerts ? getExpiryStatus(product, businessProfile.expiryDays) : null;
  // Only check stock levels if inventory tracking is enabled
  // Default to true if trackInventory is undefined (for backwards compatibility)
  const shouldTrackInventory = product.trackInventory !== false;
  const isLowStock = shouldTrackInventory ? product.stock <= product.minStock : false;
  const isOutOfStock = shouldTrackInventory ? product.stock === 0 : false;

  return (
    <button
      type="button"
      disabled={isOutOfStock}
      aria-label={`${isOutOfStock ? 'Out of stock: ' : 'Add to cart: '}${product.name}`}
      className={`card card-hover min-w-0 w-full p-2.5 text-left transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:ring-offset-2 disabled:cursor-not-allowed ${
        isLowStock && !isOutOfStock ? 'border-orange-200 bg-orange-50' : ''
      } ${isOutOfStock ? 'border-red-200 bg-red-50 opacity-75' : ''} ${
        isTouchMode ? 'sm:p-4' : 'sm:p-3'
      }`}
      onClick={() => onAddToCart(product)}
    >
      <div className="flex flex-col h-full">
        {/* Product Image */}
        <div className={`relative mb-2 flex h-24 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gray-50 sm:mb-4 sm:rounded-2xl ${
          isTouchMode ? 'sm:h-32' : ''
        }`}>
          {product.image ? (
            <img 
              src={product.image} 
              alt=""
              className="h-full w-full object-contain"
              loading="lazy"
            />
          ) : (
            <Package className={`text-gray-400 ${isTouchMode ? 'h-10 w-10' : 'h-8 w-8'}`} />
          )}
          
          {/* Weight-based indicator */}
          {product.isWeightBased && (
            <div className="absolute top-2 left-2 bg-amber-500 text-white text-xs font-semibold px-2 py-1 rounded-full flex items-center space-x-1">
              <Scale className="h-3 w-3" />
              <span>{product.unit}</span>
            </div>
          )}

          {product.ageRestricted === true && (
            <div className="absolute top-2 right-2 rounded-full bg-rose-900/90 px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-white">
              ID check
            </div>
          )}
          
          {/* Stock Status Badge */}
          {isOutOfStock && (
            <div className="absolute inset-0 bg-black bg-opacity-50 flex items-center justify-center rounded-2xl">
              <span className="text-white font-semibold text-sm">Out of Stock</span>
            </div>
          )}
          
          {isLowStock && !isOutOfStock && (
            <div className="absolute bottom-2 right-2 bg-orange-500 text-white text-xs font-semibold px-2 py-1 rounded-full">
              Low Stock
            </div>
          )}
        </div>
        
        {/* Product Info */}
        <div className="min-w-0 flex-1 space-y-1 sm:space-y-2">
          <h3 className={`font-semibold text-gray-900 line-clamp-2 ${
            isTouchMode ? 'text-sm sm:text-base' : 'text-sm'
          }`}>
            {product.name}
          </h3>
          {getProductDetailLabels(product, businessType).map(detail => <p key={detail} className="line-clamp-1 text-xs text-gray-600">{detail}</p>)}
          {expiryStatus && <p className={`text-xs font-semibold ${expiryStatus === 'expired' ? 'text-red-700' : 'text-orange-700'}`}>{expiryStatus === 'expired' ? 'Expired batch recorded — review stock' : `Batch due within ${businessProfile.expiryDays} days`}</p>}

          {(product.brand || product.volumeMl || product.abv !== undefined) && (
            <p className="line-clamp-1 text-xs font-medium text-gray-500 sm:line-clamp-none">
              {[
                product.brand,
                product.volumeMl && (product.volumeMl >= 1000 && product.volumeMl % 1000 === 0
                  ? `${product.volumeMl / 1000} L`
                  : `${product.volumeMl} ml`),
                product.abv !== undefined ? `${product.abv}% ABV` : undefined,
              ].filter(Boolean).join(' · ')}
            </p>
          )}
          
          <p className={`hidden text-gray-500 sm:block ${isTouchMode ? 'text-sm' : 'text-xs'}`}>
            SKU: {product.sku}
          </p>
          
          <div className="flex flex-col gap-0.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <span className={`break-words font-bold text-amber-600 ${isTouchMode ? 'text-base sm:text-lg' : 'text-sm sm:text-base'}`}>
              {currency} {product.isWeightBased ? product.pricePerUnit?.toFixed(2) : product.price.toFixed(2)}
              {product.isWeightBased && <span className="text-xs text-gray-500">/{product.unit}</span>}
            </span>
            <span className={`text-gray-500 ${
              isLowStock ? 'text-orange-600 font-medium' : ''
            } ${isTouchMode ? 'text-xs sm:text-sm' : 'text-xs'}`}>
              {shouldTrackInventory 
                ? `Stock: ${product.stock}${product.isWeightBased ? product.unit : ''}`
                : 'Unlimited stock'
              }
            </span>
          </div>
        </div>
        
        {/* Add to Cart Button */}
        <span
          aria-hidden="true"
          className={`btn mt-2 flex min-h-11 w-full items-center justify-center gap-1 px-1 py-2 text-xs sm:mt-4 sm:gap-2 ${isOutOfStock ? 'bg-gray-300 text-gray-600' : 'btn-primary'} ${
            isTouchMode ? 'sm:px-6 sm:py-3 sm:text-base' : 'sm:px-4 sm:py-2.5 sm:text-sm'
          }`}
        >
          {product.isWeightBased ? <Scale className={`${isTouchMode ? 'h-5 w-5' : 'h-4 w-4'}`} /> : <Plus className={`${isTouchMode ? 'h-5 w-5' : 'h-4 w-4'}`} />}
          <span>{isOutOfStock ? 'Out of Stock' : product.isWeightBased ? 'Enter Weight' : 'Add to Cart'}</span>
        </span>
      </div>
    </button>
  );
}
