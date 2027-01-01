export type BusinessType = 'retail' | 'butchery' | 'liquor_store' | 'bar' | 'cosmetics' | 'veterinary';

export type ProductBusinessDetails = Partial<Record<'packSize' | 'cut' | 'storage' | 'servingSize' | 'shade' | 'skinType' | 'animalSpecies' | 'registrationNumber', string>>;

export interface BusinessProductField {
  key: keyof ProductBusinessDetails;
  label: string;
  placeholder: string;
  numeric?: boolean;
}

export interface BusinessProfile {
  label: string;
  description: string;
  categories: string[];
  alcohol: boolean;
  weightBased: boolean;
  tables: boolean;
  searchPlaceholder: string;
  inventoryDescription: string;
  workspaceTitle: string;
  highlights: string[];
  packSales: boolean;
  expiryAlerts: boolean;
  expiryDays: number;
  catalogFilter: 'brand' | 'animalSpecies' | null;
  productFields: BusinessProductField[];
}

export const BUSINESS_PROFILES: Record<BusinessType, BusinessProfile> = {
  retail: {
    label: 'Retail shop',
    description: 'Quick sales, everyday products, and stock control.',
    categories: ['Groceries', 'Beverages', 'Household', 'Personal Care', 'Snacks', 'Stationery', 'Other'],
    alcohol: false, weightBased: false, tables: false,
    searchPlaceholder: 'Search products by name, SKU, or barcode...',
    inventoryDescription: 'Manage shop products, prices, and stock levels',
    workspaceTitle: 'Quick checkout',
    highlights: ['Barcode checkout', 'Single items & packs', 'Reorder alerts'],
    packSales: true, expiryAlerts: false, expiryDays: 30, catalogFilter: null,
    productFields: [{ key: 'packSize', label: 'Items per pack', placeholder: 'e.g. 6', numeric: true }],
  },
  butchery: {
    label: 'Butchery',
    description: 'Sell cuts by weight and track fresh stock.',
    categories: ['Beef', 'Goat', 'Lamb', 'Pork', 'Poultry', 'Fish', 'Processed Meat', 'Other'],
    alcohol: false, weightBased: true, tables: false,
    searchPlaceholder: 'Search meat, cuts, SKU, or barcode...',
    inventoryDescription: 'Manage meat cuts, prices per kg, and fresh stock',
    workspaceTitle: 'Weigh & sell',
    highlights: ['Gross weight less tare', 'Sell by customer budget', 'Fresh stock watch'],
    packSales: false, expiryAlerts: true, expiryDays: 3, catalogFilter: null,
    productFields: [
      { key: 'cut', label: 'Cut / preparation', placeholder: 'e.g. Boneless, mince, fillet' },
      { key: 'storage', label: 'Storage instructions', placeholder: 'e.g. Chilled or frozen' },
    ],
  },
  liquor_store: {
    label: 'Liquor store',
    description: 'Bottle sales, brands, sizes, and age verification.',
    categories: ['Beer', 'Wine', 'Spirits', 'Ready to Drink', 'Mixers', 'Snacks', 'Accessories'],
    alcohol: true, weightBased: false, tables: false,
    searchPlaceholder: 'Search drinks by name, brand, SKU, or barcode...',
    inventoryDescription: 'Manage bottles, brands, sizes, and stock levels',
    workspaceTitle: 'Bottle & case sales',
    highlights: ['Single bottles & full cases', 'Browse by brand', 'Age verification'],
    packSales: true, expiryAlerts: false, expiryDays: 30, catalogFilter: 'brand',
    productFields: [{ key: 'packSize', label: 'Bottles / cans per case', placeholder: 'e.g. 12', numeric: true }],
  },
  bar: {
    label: 'Bar',
    description: 'Table bills, open orders, drinks, and age verification.',
    categories: ['Beer', 'Wine', 'Spirits', 'Cocktails', 'Ready to Drink', 'Mixers', 'Soft Drinks', 'Food', 'Snacks'],
    alcohol: true, weightBased: false, tables: true,
    searchPlaceholder: 'Search drinks, cocktails, food, or barcode...',
    inventoryDescription: 'Manage drinks, food, and bar stock',
    workspaceTitle: 'Table service',
    highlights: ['Open table board', 'Unpaid bill totals', 'Save orders & print bills'],
    packSales: false, expiryAlerts: false, expiryDays: 30, catalogFilter: null,
    productFields: [{ key: 'servingSize', label: 'Serving / portion', placeholder: 'e.g. 500 ml bottle, plate' }],
  },
  cosmetics: {
    label: 'Cosmetics shop',
    description: 'Beauty products, brands, batches, and expiry dates.',
    categories: ['Skin Care', 'Hair Care', 'Makeup', 'Fragrances', 'Nail Care', 'Beauty Tools', 'Personal Care'],
    alcohol: false, weightBased: false, tables: false,
    searchPlaceholder: 'Search beauty products, brands, SKU, or barcode...',
    inventoryDescription: 'Manage beauty products, brands, batches, and expiry dates',
    workspaceTitle: 'Beauty counter',
    highlights: ['Shade & skin-type search', 'Browse by brand', 'Batch expiry watch'],
    packSales: false, expiryAlerts: true, expiryDays: 30, catalogFilter: 'brand',
    productFields: [
      { key: 'shade', label: 'Shade / colour', placeholder: 'e.g. Nude 03, Ruby Red' },
      { key: 'skinType', label: 'Skin / hair type', placeholder: 'e.g. Oily skin, dry hair' },
    ],
  },
  veterinary: {
    label: 'Veterinary shop',
    description: 'Animal health products, feed, batches, and expiry dates.',
    categories: ['Animal Medicines', 'Vaccines', 'Dewormers', 'Animal Feed', 'Supplements', 'Equipment', 'Pet Care'],
    alcohol: false, weightBased: false, tables: false,
    searchPlaceholder: 'Search animal health products, feed, SKU, or barcode...',
    inventoryDescription: 'Manage animal health products, feed, batches, and expiry dates',
    workspaceTitle: 'Animal health counter',
    highlights: ['Browse by animal species', 'Product registration details', 'Batch expiry watch'],
    packSales: false, expiryAlerts: true, expiryDays: 30, catalogFilter: 'animalSpecies',
    productFields: [
      { key: 'animalSpecies', label: 'Animal species', placeholder: 'e.g. Cattle, poultry, dogs' },
      { key: 'registrationNumber', label: 'Product registration number', placeholder: 'Enter the product label reference' },
      { key: 'storage', label: 'Storage instructions', placeholder: 'Copy the storage instructions from the label' },
    ],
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
