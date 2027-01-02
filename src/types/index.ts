import type { BusinessType, ProductBusinessDetails } from '../lib/businessTypes';

export interface Product {
  id: string;
  name: string;
  sku: string;
  barcode?: string;
  price: number;
  cost: number;
  stock: number;
  minStock: number;
  category: string;
  brand?: string;
  businessDetails?: ProductBusinessDetails;
  volumeMl?: number;
  abv?: number;
  ageRestricted?: boolean;
  description: string;
  image?: string;
  taxable: boolean;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
  // New fields for advanced features
  isWeightBased?: boolean;
  pricePerUnit?: number; // For weight-based pricing (per kg, per lb, etc.)
  unit?: string; // kg, lb, piece, etc.
  batches?: ProductBatch[];
  trackInventory?: boolean; // Whether to track and manage inventory for this product
}

export interface ProductBatch {
  id: string;
  batchNumber: string;
  manufacturingDate?: Date;
  expiryDate?: Date;
  quantity: number;
  costPrice: number;
  supplierInfo?: string;
}

export interface Customer {
  id: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  creditLimit: number;
  creditUsed: number;
  priceTier: string;
  totalPurchases: number;
  lastPurchase?: Date;
  createdAt: Date;
}

export interface Supplier {
  id: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  paymentTerms: string;
  rating: number;
  createdAt: Date;
}

export interface CashierShift {
  id: string;
  userId: string;
  cashierName: string;
  status: 'open' | 'closed';
  openingFloat: number;
  cashSales: number;
  cashIn: number;
  cashOut: number;
  expectedCash: number;
  countedCash?: number;
  variance?: number;
  openedAt: Date;
  closedAt?: Date;
}

export type StockIncidentReason = 'damaged' | 'expired';
export type StockIncidentStatus = 'pending' | 'approved' | 'rejected';

export interface StockIncident {
  id: string;
  productId: string;
  productName: string;
  productSku: string;
  batchId?: string;
  batchNumber?: string;
  reason: StockIncidentReason;
  quantity: number;
  unit: string;
  costPrice: number;
  notes?: string;
  reportedBy: string;
  reportedByName: string;
  status: StockIncidentStatus;
  reviewNote?: string;
  reviewedBy?: string;
  reviewedAt?: Date;
  createdAt: Date;
}

export type BusinessDocumentType = 'invoice' | 'quotation';
export type BusinessDocumentStatus = 'draft' | 'issued' | 'accepted' | 'declined' | 'void';

export interface BusinessDocumentLine {
  productId: string;
  productName: string;
  productSku: string;
  quantity: number;
  unitPrice: number;
  taxable: boolean;
  lineTotal: number;
}

export interface BusinessDocument {
  id: string;
  documentType: BusinessDocumentType;
  documentNumber: string;
  status: BusinessDocumentStatus;
  customerId?: string;
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  lines: BusinessDocumentLine[];
  subtotal: number;
  taxAmount: number;
  total: number;
  currency: string;
  notes?: string;
  issueDate: Date;
  dueDate?: Date;
  validUntil?: Date;
  createdAt: Date;
}

export type SpotcheckStatus = 'counting' | 'recount_required' | 'pending_receipt' | 'manager_review' | 'completed';

export interface SpotcheckItem {
  productId: string;
  productName: string;
  sku: string;
  category: string;
  unit: string;
  countedQuantity: number | null;
  shortageQuantity?: number | null;
  expectedQuantity?: number;
  variance?: number;
  varianceType?: 'shortage' | 'excess' | 'matched';
}

export interface SpotcheckResetItem {
  productId: string;
  productName: string;
  sku: string;
  expectedQuantity: number;
  countedQuantity: number | null;
  variance: number | null;
}

export interface SpotcheckResetHistory {
  resetAt: string;
  resetByName: string;
  previousStatus: SpotcheckStatus;
  previousAttempts: number;
  previousReceiptNumber: string | null;
  previousItems: SpotcheckResetItem[];
}

export interface Spotcheck {
  id: string;
  cashierId: string;
  cashierName: string;
  businessDate: string;
  status: SpotcheckStatus;
  attempts: number;
  receiptNumber: string | null;
  shrinkageIdentified?: boolean;
  startedAt: string;
  submittedAt: string | null;
  completedAt: string | null;
  items: SpotcheckItem[];
  resetHistory?: SpotcheckResetHistory[];
}

export interface ShiftCashMovement {
  id: string;
  shiftId: string;
  userId: string;
  type: 'in' | 'out';
  amount: number;
  reason: string;
  createdAt: Date;
}

export interface PurchaseOrderItem {
  id?: string;
  productId: string;
  quantity: number;
  unitCost: number;
  lineTotal: number;
}

export interface PurchaseOrder {
  id: string;
  orderNumber: string;
  supplierId: string;
  supplierName?: string;
  status: 'open' | 'received' | 'cancelled';
  notes?: string;
  totalCost: number;
  items: PurchaseOrderItem[];
  createdAt: Date;
  receivedAt?: Date;
}

export interface CartItem {
  product: Product;
  quantity: number;
  weight?: number; // For weight-based products
  discount: number;
  discountType: 'percentage' | 'fixed';
  subtotal: number;
  batchId?: string; // For batch tracking
  cashierId?: string;
  cashierName?: string;
  attributionHistory?: CashierAttributionChange[];
}

export interface CashierAttributionChange {
  fromCashierId?: string;
  fromCashierName?: string;
  toCashierId: string;
  toCashierName: string;
  correctedById: string;
  correctedByName: string;
  reason: string;
  correctedAt: Date;
}

export interface Discount {
  id: string;
  name: string;
  description: string;
  type: 'percentage' | 'fixed' | 'bogo' | 'free_gift';
  value: number;
  conditions: DiscountCondition[];
  freeGiftProducts?: string[]; // Product IDs for free gifts
  minAmount?: number;
  maxDiscount?: number;
  validFrom: Date;
  validTo: Date;
  validDays?: number[]; // 0-6 (Sunday-Saturday)
  active: boolean;
  createdAt: Date;
}

export interface DiscountCondition {
  type: 'min_amount' | 'specific_products' | 'payment_method' | 'customer_tier' | 'card_type' | 'bank_name';
  value: unknown;
  operator?: 'equals' | 'greater_than' | 'less_than' | 'in_array';
  minQuantity?: number; // For specific_products condition - minimum quantity required
}

export interface CardDetails {
  bankName: string;
  cardType: 'visa' | 'mastercard' | 'amex' | 'discover' | 'unknown';
  lastFourDigits: string;
}

export type AcceptedPaymentMethod = 'mpesa' | 'cash' | 'bank';
export type LegacyPaymentMethod = 'card' | 'digital' | 'credit';

export interface Sale {
  id: string;
  invoiceNumber: string;
  customerId?: string;
  customerName?: string;
  items: CartItem[];
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  total: number;
  paymentMethod: AcceptedPaymentMethod | LegacyPaymentMethod;
  cardDetails?: CardDetails;
  status: 'pending' | 'completed' | 'refunded' | 'credit' | 'draft';
  cashier: string;
  cashierId?: string;
  tableName?: string;
  timestamp: Date;
  receiptNumber: string;
  notes?: string;
  ageVerified?: boolean;
  shiftId?: string;
  lipwaPaymentAttemptId?: string;
  appliedDiscounts?: AppliedDiscount[];
  freeGifts?: CartItem[];
}

export interface AppliedDiscount {
  discountId: string;
  discountName: string;
  discountAmount: number;
  type: 'percentage' | 'fixed' | 'bogo' | 'free_gift';
}

export interface SalesTab {
  id: string;
  userId?: string | null;
  name: string;
  cart: CartItem[];
  selectedCustomer: Customer | null;
  createdAt: Date;
}

export interface User {
  id: string;
  username: string;
  name: string;
  email: string;
  phone?: string;
  role: 'admin' | 'manager' | 'cashier' | 'platform_owner';
  businessId?: string;
  businessName?: string;
  isPlatformOwner?: boolean;
  isDemo?: boolean;
  permissions: string[];
  active: boolean;
  lastLogin?: Date;
  avatar?: string;
}

export interface AppSettings {
  businessType: BusinessType;
  storeName: string;
  storeAddress: string;
  storePhone: string;
  storeEmail: string;
  storeLogo?: string;
  taxRate: number;
  currency: string;
  interfaceMode: 'touch' | 'traditional';
  autoBackup: boolean;
  receiptPrinter: boolean;
  theme: 'light' | 'dark' | 'auto';
  invoicePrefix: string;
  invoiceCounter: number;
}

export interface LoginCredentials {
  username: string;
  password: string;
}
