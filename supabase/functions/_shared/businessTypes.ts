export type BusinessType = 'retail' | 'butchery' | 'liquor_store' | 'bar' | 'cosmetics' | 'veterinary';

interface BusinessProfile {
  label: string;
  description: string;
  categories: string[];
  alcohol: boolean;
  weightBased: boolean;
  tables: boolean;
  searchPlaceholder: string;
  inventoryDescription: string;
}

export const BUSINESS_PROFILES: Record<BusinessType, BusinessProfile> = {
  retail: {
    label: 'Retail shop',
    description: 'Quick sales, everyday products, and stock control.',
    categories: ['Groceries', 'Beverages', 'Household', 'Personal Care', 'Snacks', 'Stationery', 'Other'],
    alcohol: false, weightBased: false, tables: false,
    searchPlaceholder: 'Search products by name, SKU, or barcode...',
    inventoryDescription: 'Manage shop products, prices, and stock levels',
  },
  butchery: {
    label: 'Butchery',
    description: 'Sell cuts by weight and track fresh stock.',
    categories: ['Beef', 'Goat', 'Lamb', 'Pork', 'Poultry', 'Fish', 'Processed Meat', 'Other'],
    alcohol: false, weightBased: true, tables: false,
    searchPlaceholder: 'Search meat, cuts, SKU, or barcode...',
    inventoryDescription: 'Manage meat cuts, prices per kg, and fresh stock',
  },
  liquor_store: {
    label: 'Liquor store',
    description: 'Bottle sales, brands, sizes, and age verification.',
    categories: ['Beer', 'Wine', 'Spirits', 'Ready to Drink', 'Mixers', 'Snacks', 'Accessories'],
    alcohol: true, weightBased: false, tables: false,
    searchPlaceholder: 'Search drinks by name, brand, SKU, or barcode...',
    inventoryDescription: 'Manage bottles, brands, sizes, and stock levels',
  },
  bar: {
    label: 'Bar',
    description: 'Table bills, open orders, drinks, and age verification.',
    categories: ['Beer', 'Wine', 'Spirits', 'Cocktails', 'Ready to Drink', 'Mixers', 'Soft Drinks', 'Food', 'Snacks'],
    alcohol: true, weightBased: false, tables: true,
    searchPlaceholder: 'Search drinks, cocktails, food, or barcode...',
    inventoryDescription: 'Manage drinks, food, and bar stock',
  },
  cosmetics: {
    label: 'Cosmetics shop',
    description: 'Beauty products, brands, batches, and expiry dates.',
    categories: ['Skin Care', 'Hair Care', 'Makeup', 'Fragrances', 'Nail Care', 'Beauty Tools', 'Personal Care'],
    alcohol: false, weightBased: false, tables: false,
    searchPlaceholder: 'Search beauty products, brands, SKU, or barcode...',
    inventoryDescription: 'Manage beauty products, brands, batches, and expiry dates',
  },
  veterinary: {
    label: 'Veterinary shop',
    description: 'Animal health products, feed, batches, and expiry dates.',
    categories: ['Animal Medicines', 'Vaccines', 'Dewormers', 'Animal Feed', 'Supplements', 'Equipment', 'Pet Care'],
    alcohol: false, weightBased: false, tables: false,
    searchPlaceholder: 'Search animal health products, feed, SKU, or barcode...',
    inventoryDescription: 'Manage animal health products, feed, batches, and expiry dates',
  },
};

export function isBusinessType(value: unknown): value is BusinessType {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(BUSINESS_PROFILES, value);
}

export function getBusinessProfile(value: unknown): BusinessProfile {
  return BUSINESS_PROFILES[isBusinessType(value) ? value : 'retail'];
}

export function getSaleLabel(value: unknown): string {
  return getBusinessProfile(value).tables ? 'Table' : 'Sale';
}

export const CURRENCY = 'KSh';
