import { supabase } from './supabase'
import { CURRENCY, isBusinessType } from './businessTypes'
import { fetchAllRows } from './pagination'
import { roundMoney } from './saleTotals'
import { normalizeBusinessDetails } from './businessWorkflow'
import type { Database, Json } from './database.types'
import {
  Product, Customer, Sale, Discount, User, AppSettings, SalesTab, CartItem, DiscountCondition,
  Supplier, CashierShift, ShiftCashMovement, PurchaseOrder, PurchaseOrderItem,
  Spotcheck, SpotcheckItem, StockIncident, BusinessDocument, BusinessDocumentLine,
  BusinessDocumentType, BusinessDocumentStatus, StockIncidentReason
} from '../types'

type CashierShiftRow = Database['public']['Tables']['cashier_shifts']['Row'];
type PurchaseOrderRow = Database['public']['Tables']['purchase_orders']['Row'];
type PurchaseOrderItemRow = Database['public']['Tables']['purchase_order_items']['Row'];
type SaleRow = Database['public']['Tables']['sales']['Row'];

function dateFromDb(value: string | null): Date {
  if (!value) return new Date(0);
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? new Date(0) : date;
}

function mapCardDetails(value: unknown): Sale['cardDetails'] {
  if (!value || typeof value !== 'object') return undefined;
  const details = value as Record<string, unknown>;
  const cardType = details.cardType;
  const validCardTypes = ['visa', 'mastercard', 'amex', 'discover', 'unknown'] as const;
  return {
    bankName: typeof details.bankName === 'string' ? details.bankName : '',
    cardType: validCardTypes.includes(cardType as typeof validCardTypes[number])
      ? cardType as NonNullable<Sale['cardDetails']>['cardType']
      : 'unknown',
    lastFourDigits: typeof details.lastFourDigits === 'string'
      ? details.lastFourDigits.replace(/\D/g, '').slice(-4)
      : '',
  };
}

function mapSaleRow(sale: SaleRow): Sale {
  return {
    id: sale.id,
    invoiceNumber: sale.invoice_number,
    customerId: sale.customer_id || undefined,
    customerName: sale.customer_name || undefined,
    items: sale.items as unknown as CartItem[],
    subtotal: sale.subtotal || 0,
    discountAmount: sale.discount_amount || 0,
    taxAmount: sale.tax_amount || 0,
    total: sale.total || 0,
    paymentMethod: sale.payment_method as Sale['paymentMethod'],
    cardDetails: mapCardDetails(sale.card_details),
    status: sale.status as Sale['status'],
    cashier: sale.cashier || '',
    cashierId: sale.cashier_id || undefined,
    tableName: sale.table_name || undefined,
    timestamp: dateFromDb(sale.created_at),
    receiptNumber: sale.receipt_number || '',
    notes: sale.notes || undefined,
    ageVerified: sale.age_verified ?? false,
    shiftId: sale.shift_id || undefined,
    lipwaPaymentAttemptId: sale.lipwa_payment_attempt_id || undefined,
    appliedDiscounts: sale.applied_discounts as unknown as Sale['appliedDiscounts'],
    freeGifts: sale.free_gifts as unknown as Sale['freeGifts']
  };
}

async function saveProduct(product: Partial<Product>, id?: string): Promise<Product> {
  const details: Record<string, Json> = {};
  if ('name' in product) details.name = product.name ?? null;
  if ('sku' in product) details.sku = product.sku ?? null;
  if ('barcode' in product) details.barcode = product.barcode ?? null;
  if ('price' in product) details.price = product.price ?? null;
  if ('cost' in product) details.cost = product.cost ?? null;
  if ('stock' in product) details.stock = product.stock ?? null;
  if ('minStock' in product) details.min_stock = product.minStock ?? null;
  if ('category' in product) details.category = product.category ?? null;
  if ('brand' in product) details.brand = product.brand ?? null;
  if ('businessDetails' in product) details.business_details = normalizeBusinessDetails(product.businessDetails);
  if ('volumeMl' in product) details.volume_ml = product.volumeMl ?? null;
  if ('abv' in product) details.abv = product.abv ?? null;
  if ('ageRestricted' in product) details.age_restricted = product.ageRestricted ?? null;
  if ('description' in product) details.description = product.description ?? null;
  if ('image' in product) details.image = product.image ?? null;
  if ('taxable' in product) details.taxable = product.taxable ?? null;
  if ('active' in product) details.active = product.active ?? null;
  if ('isWeightBased' in product) details.is_weight_based = product.isWeightBased ?? null;
  if ('pricePerUnit' in product) details.price_per_unit = product.pricePerUnit ?? null;
  if ('unit' in product) details.unit = product.unit ?? null;
  if ('trackInventory' in product) details.track_inventory = product.trackInventory ?? null;
  const batches = product.batches?.map(batch => ({
    id: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(batch.id) ? batch.id : null,
    batch_number: batch.batchNumber,
    manufacturing_date: batch.manufacturingDate?.toISOString().split('T')[0] ?? null,
    expiry_date: batch.expiryDate?.toISOString().split('T')[0] ?? null,
    quantity: batch.quantity,
    cost_price: batch.costPrice,
    supplier_info: batch.supplierInfo,
  }));
  const { data, error } = await supabase.rpc('save_product', {
    p_product: details, p_product_id: id, p_batches: batches,
  });
  if (error) throw error;
  if (!data) throw new Error('The product could not be saved.');
  return productsService.getById(data);
}

// Products Service
export const productsService = {
  async getAll(): Promise<Product[]> {
    const data = await fetchAllRows((from, to) => supabase
      .from('products')
      .select(`
        *,
        product_batches (*)
      `)
      .eq('active', true)
      .order('name')
      .order('id').range(from, to)
    )

    return data.map(product => ({
      id: product.id,
      name: product.name,
      sku: product.sku,
      barcode: product.barcode || undefined,
      price: product.price || 0,
      cost: product.cost || 0,
      stock: product.stock || 0,
      minStock: product.min_stock || 0,
      category: product.category,
      brand: product.brand || undefined,
      businessDetails: normalizeBusinessDetails(product.business_details),
      volumeMl: product.volume_ml || undefined,
      abv: product.abv ?? undefined,
      ageRestricted: product.age_restricted ?? true,
      description: product.description || '',
      image: product.image || undefined,
      taxable: product.taxable ?? true,
      active: product.active ?? true,
      isWeightBased: product.is_weight_based ?? false,
      pricePerUnit: product.price_per_unit || undefined,
      unit: product.unit || undefined,
      trackInventory: product.track_inventory ?? true,
      batches: product.product_batches?.map(batch => ({
        id: batch.id,
        batchNumber: batch.batch_number,
        manufacturingDate: batch.manufacturing_date ? new Date(batch.manufacturing_date) : undefined,
        expiryDate: batch.expiry_date ? new Date(batch.expiry_date) : undefined,
        quantity: batch.quantity || 0,
        costPrice: batch.cost_price || 0,
        supplierInfo: batch.supplier_info || ''
      })) || [],
      createdAt: dateFromDb(product.created_at),
      updatedAt: dateFromDb(product.updated_at)
    }))
  },

  async create(product: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>): Promise<Product> {
    return saveProduct(product)
  },

  async update(id: string, product: Partial<Product>): Promise<Product> {
    return saveProduct(product, id)
  },

  async delete(id: string): Promise<void> {
    const { error } = await supabase
      .from('products')
      .delete()
      .eq('id', id)

    if (error) throw error
  },

  async getById(id: string): Promise<Product> {
    const { data, error } = await supabase
      .from('products')
      .select(`
        *,
        product_batches (*)
      `)
      .eq('id', id)
      .single()

    if (error) throw error

    return {
      id: data.id,
      name: data.name,
      sku: data.sku,
      barcode: data.barcode || undefined,
      price: data.price || 0,
      cost: data.cost || 0,
      stock: data.stock || 0,
      minStock: data.min_stock || 0,
      category: data.category,
      brand: data.brand || undefined,
      businessDetails: normalizeBusinessDetails(data.business_details),
      volumeMl: data.volume_ml || undefined,
      abv: data.abv ?? undefined,
      ageRestricted: data.age_restricted ?? true,
      description: data.description || '',
      image: data.image || undefined,
      taxable: data.taxable ?? true,
      active: data.active ?? true,
      isWeightBased: data.is_weight_based ?? false,
      pricePerUnit: data.price_per_unit || undefined,
      unit: data.unit || undefined,
      trackInventory: data.track_inventory ?? true,
      batches: data.product_batches?.map(batch => ({
        id: batch.id,
        batchNumber: batch.batch_number,
        manufacturingDate: batch.manufacturing_date ? new Date(batch.manufacturing_date) : undefined,
        expiryDate: batch.expiry_date ? new Date(batch.expiry_date) : undefined,
        quantity: batch.quantity || 0,
        costPrice: batch.cost_price || 0,
        supplierInfo: batch.supplier_info || ''
      })) || [],
      createdAt: dateFromDb(data.created_at),
      updatedAt: dateFromDb(data.updated_at)
    }
  }
}

export const suppliersService = {
  async getAll(): Promise<Supplier[]> {
    const data = await fetchAllRows((from, to) => supabase.from('suppliers').select('*').order('name').order('id').range(from, to))
    return data.map(supplier => ({
      id: supplier.id,
      name: supplier.name,
      email: supplier.email || '',
      phone: supplier.phone || '',
      address: supplier.address || '',
      paymentTerms: supplier.payment_terms || '',
      rating: supplier.rating || 0,
      createdAt: dateFromDb(supplier.created_at)
    }))
  },

  async create(supplier: Omit<Supplier, 'id' | 'createdAt'>): Promise<Supplier> {
    const { data, error } = await supabase.from('suppliers').insert({
      name: supplier.name,
      email: supplier.email || null,
      phone: supplier.phone || null,
      address: supplier.address || null,
      payment_terms: supplier.paymentTerms || null,
      rating: supplier.rating || 0
    }).select().single()
    if (error) throw error
    return {
      id: data.id,
      name: data.name,
      email: data.email || '',
      phone: data.phone || '',
      address: data.address || '',
      paymentTerms: data.payment_terms || '',
      rating: data.rating || 0,
      createdAt: dateFromDb(data.created_at)
    }
  },

  async update(id: string, supplier: Partial<Supplier>): Promise<Supplier> {
    const { data, error } = await supabase.from('suppliers').update({
      name: supplier.name,
      email: supplier.email,
      phone: supplier.phone,
      address: supplier.address,
      payment_terms: supplier.paymentTerms,
      rating: supplier.rating
    }).eq('id', id).select().single()
    if (error) throw error
    return {
      id: data.id,
      name: data.name,
      email: data.email || '',
      phone: data.phone || '',
      address: data.address || '',
      paymentTerms: data.payment_terms || '',
      rating: data.rating || 0,
      createdAt: dateFromDb(data.created_at)
    }
  },

  async delete(id: string): Promise<void> {
    const { error } = await supabase.from('suppliers').delete().eq('id', id)
    if (error) throw error
  }
}

function mapCashierShift(row: CashierShiftRow): CashierShift {
  return {
    id: row.id,
    userId: row.user_id,
    cashierName: row.cashier_name,
    status: row.status === 'closed' ? 'closed' : 'open',
    openingFloat: Number(row.opening_float || 0),
    cashSales: Number(row.cash_sales || 0),
    cashIn: Number(row.cash_in || 0),
    cashOut: Number(row.cash_out || 0),
    expectedCash: Number(row.expected_cash || 0),
    countedCash: row.counted_cash == null ? undefined : Number(row.counted_cash),
    variance: row.variance == null ? undefined : Number(row.variance),
    openedAt: new Date(row.opened_at),
    closedAt: row.closed_at ? new Date(row.closed_at) : undefined
  }
}

export const cashierShiftsService = {
  async getAll(closedOnly = false): Promise<CashierShift[]> {
    const data = await fetchAllRows((from, to) => {
      let query = supabase.from('cashier_shifts').select('*');
      if (closedOnly) query = query.eq('status', 'closed').not('closed_at', 'is', null);
      return query.order('opened_at', { ascending: false }).order('id').range(from, to);
    });
    return data.map(mapCashierShift);
  },

  async getActive(userId: string): Promise<CashierShift | null> {
    const { data, error } = await supabase.from('cashier_shifts')
      .select('*').eq('user_id', userId).eq('status', 'open').maybeSingle()
    if (error) throw error
    return data ? mapCashierShift(data) : null
  },

  async getRecent(userId: string, includeAll: boolean, limit = 40): Promise<CashierShift[]> {
    let query = supabase.from('cashier_shifts').select('*').order('opened_at', { ascending: false }).limit(limit)
    if (!includeAll) query = query.eq('user_id', userId)
    const { data, error } = await query
    if (error) throw error
    return data.map(mapCashierShift)
  },

  async getClosedRecent(limit = 200): Promise<CashierShift[]> {
    const { data, error } = await supabase.from('cashier_shifts')
      .select('*')
      .eq('status', 'closed')
      .not('closed_at', 'is', null)
      .order('closed_at', { ascending: false })
      .limit(limit)
    if (error) throw error
    return data.map(mapCashierShift)
  },

  async open(userId: string, cashierName: string, openingFloat: number): Promise<CashierShift> {
    const { data, error } = await supabase.from('cashier_shifts').insert({
      user_id: userId,
      cashier_name: cashierName,
      opening_float: openingFloat,
      expected_cash: openingFloat,
      status: 'open'
    }).select().single()
    if (error) throw error
    return mapCashierShift(data)
  },

  async getMovements(shiftId: string): Promise<ShiftCashMovement[]> {
    const { data, error } = await supabase.from('shift_cash_movements')
      .select('*').eq('shift_id', shiftId).order('created_at', { ascending: false })
    if (error) throw error
    return data.map(row => ({
      id: row.id,
      shiftId: row.shift_id,
      userId: row.user_id,
      type: row.movement_type as 'in' | 'out',
      amount: Number(row.amount),
      reason: row.reason,
      createdAt: new Date(row.created_at)
    }))
  },

  async addMovement(shiftId: string, userId: string, type: 'in' | 'out', amount: number, reason: string): Promise<void> {
    const { error } = await supabase.from('shift_cash_movements').insert({
      shift_id: shiftId,
      user_id: userId,
      movement_type: type,
      amount,
      reason
    })
    if (error) throw error
  },

  async close(shiftId: string, countedCash: number): Promise<CashierShift> {
    const { error } = await supabase.rpc('close_cashier_shift', {
      p_shift_id: shiftId,
      p_counted_cash: countedCash
    })
    if (error) throw error
    const { data, error: fetchError } = await supabase.from('cashier_shifts').select('*').eq('id', shiftId).single()
    if (fetchError) throw fetchError
    return mapCashierShift(data)
  }
}

function mapStockIncident(row: Database['public']['Tables']['stock_incidents']['Row']): StockIncident {
  return {
    id: row.id,
    productId: row.product_id,
    productName: row.product_name,
    productSku: row.product_sku,
    batchId: row.batch_id || undefined,
    batchNumber: row.batch_number || undefined,
    reason: row.reason as StockIncidentReason,
    quantity: Number(row.quantity),
    unit: row.unit,
    costPrice: Number(row.cost_price),
    notes: row.notes || undefined,
    reportedBy: row.reported_by,
    reportedByName: row.reported_by_name,
    status: row.status as StockIncident['status'],
    reviewNote: row.review_note || undefined,
    reviewedBy: row.reviewed_by || undefined,
    reviewedAt: row.reviewed_at ? dateFromDb(row.reviewed_at) : undefined,
    createdAt: dateFromDb(row.created_at),
  }
}

export const stockIncidentsService = {
  async getAll(): Promise<StockIncident[]> {
    const data = await fetchAllRows((from, to) => supabase
      .from('stock_incidents')
      .select('*')
      .order('created_at', { ascending: false })
      .order('id').range(from, to)
    )
    return data.map(mapStockIncident)
  },

  async create(input: {
    productId: string;
    batchId?: string;
    reason: StockIncidentReason;
    quantity: number;
    notes?: string;
  }): Promise<StockIncident> {
    const { data, error } = await supabase.from('stock_incidents').insert({
      product_id: input.productId,
      batch_id: input.batchId || null,
      reason: input.reason,
      quantity: input.quantity,
      notes: input.notes?.trim() || null,
    }).select().single()
    if (error) throw error
    return mapStockIncident(data)
  },

  async review(id: string, approve: boolean, reviewNote = ''): Promise<void> {
    const { error } = await supabase.rpc('resolve_stock_incident', {
      p_incident_id: id,
      p_approve: approve,
      p_review_note: reviewNote.trim() || null,
    })
    if (error) throw error
  },
}

function mapBusinessDocument(row: Database['public']['Tables']['business_documents']['Row']): BusinessDocument {
  const lineItems = Array.isArray(row.line_items) ? row.line_items as Array<Record<string, unknown>> : []
  return {
    id: row.id,
    documentType: row.document_type as BusinessDocumentType,
    documentNumber: row.document_number,
    status: row.status as BusinessDocumentStatus,
    customerId: row.customer_id || undefined,
    customerName: row.customer_name,
    customerEmail: row.customer_email || undefined,
    customerPhone: row.customer_phone || undefined,
    lines: lineItems.map(line => ({
      productId: String(line.product_id || ''),
      productName: String(line.product_name || ''),
      productSku: String(line.product_sku || ''),
      quantity: Number(line.quantity || 0),
      unitPrice: Number(line.unit_price || 0),
      taxable: line.taxable === true,
      lineTotal: Number(line.line_total || 0),
    })),
    subtotal: Number(row.subtotal),
    taxAmount: Number(row.tax_amount),
    total: Number(row.total),
    currency: CURRENCY,
    notes: row.notes || undefined,
    issueDate: dateFromDb(row.issue_date),
    dueDate: row.due_date ? dateFromDb(row.due_date) : undefined,
    validUntil: row.valid_until ? dateFromDb(row.valid_until) : undefined,
    createdAt: dateFromDb(row.created_at),
  }
}

export const businessDocumentsService = {
  async getAll(): Promise<BusinessDocument[]> {
    const data = await fetchAllRows((from, to) => supabase.from('business_documents')
      .select('*')
      .order('created_at', { ascending: false })
      .order('id').range(from, to)
    )
    return data.map(mapBusinessDocument)
  },

  async create(input: {
    documentType: BusinessDocumentType;
    status: BusinessDocumentStatus;
    customerId: string;
    customerName: string;
    customerEmail: string;
    customerPhone: string;
    lines: BusinessDocumentLine[];
    subtotal: number;
    taxAmount: number;
    total: number;
    currency: string;
    notes: string;
    dueDate?: string;
    validUntil?: string;
  }): Promise<BusinessDocument> {
    const { data: documentNumber, error: numberError } = await supabase.rpc('generate_business_document_number', {
      p_document_type: input.documentType,
    })
    if (numberError) throw numberError

    const { data, error } = await supabase.from('business_documents').insert({
      document_type: input.documentType,
      document_number: documentNumber,
      status: input.status,
      customer_id: input.customerId || null,
      customer_name: input.customerName,
      customer_email: input.customerEmail || null,
      customer_phone: input.customerPhone || null,
      line_items: input.lines.map(line => ({
        product_id: line.productId,
        product_name: line.productName,
        product_sku: line.productSku,
        quantity: line.quantity,
        unit_price: line.unitPrice,
        taxable: line.taxable,
        line_total: line.lineTotal,
      })) as unknown as Json,
      subtotal: input.subtotal,
      tax_amount: input.taxAmount,
      total: input.total,
      currency: CURRENCY,
      notes: input.notes || null,
      due_date: input.dueDate || null,
      valid_until: input.validUntil || null,
    }).select().single()
    if (error) throw error
    return mapBusinessDocument(data)
  },

  async updateStatus(id: string, status: BusinessDocumentStatus): Promise<void> {
    const { error } = await supabase.from('business_documents')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', id)
    if (error) throw error
  },
}

type SpotcheckRpcItem = {
  product_id: string;
  product_name: string;
  sku: string;
  category: string;
  unit: string;
  counted_quantity: number | null;
  shortage_quantity?: number | null;
  expected_quantity?: number;
  variance?: number;
  variance_type?: SpotcheckItem['varianceType'];
}

type SpotcheckRpcRecord = {
  id: string;
  cashier_id: string;
  cashier_name: string;
  business_date: string;
  status: Spotcheck['status'];
  attempts: number;
  receipt_number: string | null;
  shrinkage_identified?: boolean;
  started_at: string;
  submitted_at: string | null;
  completed_at: string | null;
  items: SpotcheckRpcItem[];
  reset_history?: Array<{
    reset_at: string;
    reset_by_name: string;
    previous_status: Spotcheck['status'];
    previous_attempts: number;
    previous_receipt_number: string | null;
    previous_items: Array<{
      product_id: string;
      product_name: string;
      sku: string;
      expected_quantity: number;
      counted_quantity: number | null;
      variance: number | null;
    }>;
  }>;
};

function mapSpotcheck(value: unknown): Spotcheck {
  const record = value as SpotcheckRpcRecord;
  return {
    id: record.id,
    cashierId: record.cashier_id,
    cashierName: record.cashier_name,
    businessDate: record.business_date,
    status: record.status,
    attempts: record.attempts,
    receiptNumber: record.receipt_number,
    shrinkageIdentified: record.shrinkage_identified ?? false,
    startedAt: record.started_at,
    submittedAt: record.submitted_at,
    completedAt: record.completed_at,
    resetHistory: (record.reset_history || []).map(reset => ({
      resetAt: reset.reset_at,
      resetByName: reset.reset_by_name,
      previousStatus: reset.previous_status,
      previousAttempts: reset.previous_attempts,
      previousReceiptNumber: reset.previous_receipt_number,
      previousItems: (reset.previous_items || []).map(item => ({
        productId: item.product_id,
        productName: item.product_name,
        sku: item.sku,
        expectedQuantity: Number(item.expected_quantity),
        countedQuantity: item.counted_quantity == null ? null : Number(item.counted_quantity),
        variance: item.variance == null ? null : Number(item.variance)
      }))
    })),
    items: (record.items || []).map(item => ({
      productId: item.product_id,
      productName: item.product_name,
      sku: item.sku,
      category: item.category,
      unit: item.unit,
      countedQuantity: item.counted_quantity == null ? null : Number(item.counted_quantity),
      shortageQuantity: item.shortage_quantity == null ? item.shortage_quantity : Number(item.shortage_quantity),
      expectedQuantity: item.expected_quantity == null ? undefined : Number(item.expected_quantity),
      variance: item.variance == null ? undefined : Number(item.variance),
      varianceType: item.variance_type
    }))
  };
}

export const spotchecksService = {
  async start(): Promise<Spotcheck> {
    const { data, error } = await supabase.rpc('spotcheck_start');
    if (error) throw error;
    return mapSpotcheck(data);
  },

  async getToday(): Promise<Spotcheck | null> {
    const { data, error } = await supabase.rpc('spotcheck_get_today');
    if (error) throw error;
    return data ? mapSpotcheck(data) : null;
  },

  async submit(id: string, counts: Array<{ productId: string; quantity: number }>): Promise<Spotcheck> {
    const { data, error } = await supabase.rpc('spotcheck_submit', {
      p_spotcheck_id: id,
      p_counts: counts.map(count => ({ product_id: count.productId, counted_quantity: count.quantity }))
    });
    if (error) throw error;
    return mapSpotcheck(data);
  },

  async reconcileReceipt(id: string, receiptNumber: string): Promise<Spotcheck> {
    const { data, error } = await supabase.rpc('spotcheck_reconcile_receipt', {
      p_spotcheck_id: id,
      p_receipt_number: receiptNumber
    });
    if (error) throw error;
    return mapSpotcheck(data);
  },

  async list(): Promise<Spotcheck[]> {
    const { data, error } = await supabase.rpc('spotcheck_list');
    if (error) throw error;
    return (Array.isArray(data) ? data : []).map(mapSpotcheck);
  },

  async approveExcess(id: string): Promise<Spotcheck> {
    const { data, error } = await supabase.rpc('spotcheck_approve_excess', { p_spotcheck_id: id });
    if (error) throw error;
    return mapSpotcheck(data);
  },

  async reset(id: string): Promise<Spotcheck> {
    const { data, error } = await supabase.rpc('spotcheck_reset', { p_spotcheck_id: id });
    if (error) throw error;
    return mapSpotcheck(data);
  }
};

function mapPurchaseOrder(row: PurchaseOrderRow, items: PurchaseOrderItem[], supplierName?: string): PurchaseOrder {
  return {
    id: row.id,
    orderNumber: row.order_number,
    supplierId: row.supplier_id,
    supplierName,
    status: row.status as PurchaseOrder['status'],
    notes: row.notes || undefined,
    totalCost: Number(row.total_cost || 0),
    items,
    createdAt: new Date(row.created_at),
    receivedAt: row.received_at ? new Date(row.received_at) : undefined
  }
}

function mapPurchaseOrderItem(row: PurchaseOrderItemRow): PurchaseOrderItem {
  return {
    id: row.id,
    productId: row.product_id,
    quantity: row.quantity,
    unitCost: Number(row.unit_cost),
    lineTotal: Number(row.line_total)
  }
}

export const purchaseOrdersService = {
  async getAll(): Promise<PurchaseOrder[]> {
    const [orders, items, suppliers] = await Promise.all([
      fetchAllRows((from, to) => supabase.from('purchase_orders').select('*').order('created_at', { ascending: false }).order('id').range(from, to)),
      fetchAllRows((from, to) => supabase.from('purchase_order_items').select('*').order('id').range(from, to)),
      suppliersService.getAll()
    ])
    const supplierNames = new Map(suppliers.map(supplier => [supplier.id, supplier.name]))
    const itemsByOrder = new Map<string, PurchaseOrderItem[]>()
    items.forEach(row => {
      const current = itemsByOrder.get(row.purchase_order_id) || []
      current.push(mapPurchaseOrderItem(row))
      itemsByOrder.set(row.purchase_order_id, current)
    })
    return orders.map(row => mapPurchaseOrder(row, itemsByOrder.get(row.id) || [], supplierNames.get(row.supplier_id)))
  },

  async create(supplierId: string, notes: string, items: Omit<PurchaseOrderItem, 'id' | 'lineTotal'>[], createdBy: string): Promise<PurchaseOrder> {
    const totalCost = items.reduce((sum, item) => sum + item.quantity * item.unitCost, 0)
    const { data: order, error: orderError } = await supabase.from('purchase_orders').insert({
      supplier_id: supplierId,
      created_by: createdBy,
      notes: notes || null,
      total_cost: totalCost,
      status: 'open'
    }).select().single()
    if (orderError) throw orderError

    const { error: itemsError } = await supabase.from('purchase_order_items').insert(items.map(item => ({
      purchase_order_id: order.id,
      product_id: item.productId,
      quantity: item.quantity,
      unit_cost: item.unitCost,
      line_total: item.quantity * item.unitCost
    })))
    if (itemsError) {
      await supabase.from('purchase_orders').delete().eq('id', order.id)
      throw itemsError
    }
    const orderItems = items.map(item => ({ ...item, lineTotal: item.quantity * item.unitCost }))
    const supplier = (await suppliersService.getAll()).find(entry => entry.id === supplierId)
    return mapPurchaseOrder(order, orderItems, supplier?.name)
  },

  async receive(orderId: string): Promise<void> {
    const { error } = await supabase.rpc('receive_purchase_order', { p_order_id: orderId })
    if (error) throw error
  }
}

// Customers Service
export const customersService = {
  async getAll(): Promise<Customer[]> {
    const data = await fetchAllRows((from, to) => supabase
      .from('customers')
      .select('*')
      .order('name')
      .order('id').range(from, to)
    )

    return data.map(customer => ({
      id: customer.id,
      name: customer.name,
      email: customer.email || '',
      phone: customer.phone || '',
      address: customer.address || '',
      creditLimit: customer.credit_limit || 0,
      creditUsed: customer.credit_used || 0,
      priceTier: customer.price_tier || 'Standard',
      totalPurchases: customer.total_purchases || 0,
      lastPurchase: customer.last_purchase ? new Date(customer.last_purchase) : undefined,
      createdAt: dateFromDb(customer.created_at)
    }))
  },

  async create(customer: Omit<Customer, 'id' | 'createdAt'>): Promise<Customer> {
    const { data, error } = await supabase
      .from('customers')
      .insert({
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        address: customer.address,
        credit_limit: customer.creditLimit,
        credit_used: customer.creditUsed,
        price_tier: customer.priceTier,
        total_purchases: customer.totalPurchases,
        last_purchase: customer.lastPurchase?.toISOString()
      })
      .select()
      .single()

    if (error) throw error

    return {
      id: data.id,
      name: data.name,
      email: data.email || '',
      phone: data.phone || '',
      address: data.address || '',
      creditLimit: data.credit_limit || 0,
      creditUsed: data.credit_used || 0,
      priceTier: data.price_tier || 'Standard',
      totalPurchases: data.total_purchases || 0,
      lastPurchase: data.last_purchase ? new Date(data.last_purchase) : undefined,
      createdAt: dateFromDb(data.created_at)
    }
  },

  async update(id: string, customer: Partial<Customer>): Promise<Customer> {
    // Only include fields that are actually provided
    const updateData: Database['public']['Tables']['customers']['Update'] = {};
    
    if (customer.name !== undefined) updateData.name = customer.name;
    if (customer.email !== undefined) updateData.email = customer.email;
    if (customer.phone !== undefined) updateData.phone = customer.phone;
    if (customer.address !== undefined) updateData.address = customer.address;
    if (customer.creditLimit !== undefined) updateData.credit_limit = customer.creditLimit;
    if (customer.creditUsed !== undefined) updateData.credit_used = customer.creditUsed;
    if (customer.priceTier !== undefined) updateData.price_tier = customer.priceTier;
    if (customer.totalPurchases !== undefined) updateData.total_purchases = customer.totalPurchases;
    if (customer.lastPurchase !== undefined) updateData.last_purchase = customer.lastPurchase?.toISOString();

    const { data, error } = await supabase
      .from('customers')
      .update(updateData)
      .eq('id', id)
      .select()
      .single()

    if (error) throw error

    return {
      id: data.id,
      name: data.name,
      email: data.email || '',
      phone: data.phone || '',
      address: data.address || '',
      creditLimit: data.credit_limit || 0,
      creditUsed: data.credit_used || 0,
      priceTier: data.price_tier || 'Standard',
      totalPurchases: data.total_purchases || 0,
      lastPurchase: data.last_purchase ? new Date(data.last_purchase) : undefined,
      createdAt: dateFromDb(data.created_at)
    }
  },

  async delete(id: string): Promise<void> {
    const { error } = await supabase
      .from('customers')
      .delete()
      .eq('id', id)

    if (error) throw error
  }
}

async function findRecordedSale(sale: Omit<Sale, 'id'>): Promise<Sale | null> {
  const { data, error } = await supabase.from('sales').select('*')
    .eq('invoice_number', sale.invoiceNumber).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const recorded = mapSaleRow(data);
  const lines = (items: CartItem[]) => JSON.stringify(items.map(item => [
    item.product.id, item.quantity, item.weight ?? 1, item.discount || 0,
  ]));
  if (recorded.cashierId !== sale.cashierId || recorded.customerId !== sale.customerId
      || recorded.paymentMethod !== sale.paymentMethod || recorded.status !== sale.status
      || recorded.lipwaPaymentAttemptId !== sale.lipwaPaymentAttemptId
      || recorded.total !== roundMoney(sale.total) || lines(recorded.items) !== lines(sale.items)) {
    throw new Error('This invoice was already saved with different details. Check Transactions before taking another payment.');
  }
  return recorded;
}

// Sales Service
export const salesService = {
  async getAll(): Promise<Sale[]> {
    const data = await fetchAllRows((from, to) => supabase
      .from('sales')
      .select('*')
      .order('created_at', { ascending: false })
      .order('id').range(from, to)
    )

    return data.map(mapSaleRow);
  },

  async getRecent(limit = 100): Promise<Sale[]> {
    const { data, error } = await supabase
      .from('sales')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return data.map(mapSaleRow);
  },

  async create(sale: Omit<Sale, 'id'>): Promise<Sale> {
    const recorded = await findRecordedSale(sale);
    if (recorded) return recorded;
    const { data, error } = await supabase
      .from('sales')
      .insert({
        invoice_number: sale.invoiceNumber,
        customer_id: sale.customerId,
        customer_name: sale.customerName,
        items: sale.items as unknown as Json,
        subtotal: sale.subtotal,
        discount_amount: sale.discountAmount,
        tax_amount: sale.taxAmount,
        total: sale.total,
        payment_method: sale.paymentMethod,
        card_details: sale.cardDetails ? {
          bankName: sale.cardDetails.bankName,
          cardType: sale.cardDetails.cardType,
          lastFourDigits: sale.cardDetails.lastFourDigits.replace(/\D/g, '').slice(-4),
        } : null,
        status: sale.status,
        cashier: sale.cashier,
        cashier_id: sale.cashierId,
        table_name: sale.tableName,
        receipt_number: sale.receiptNumber,
        notes: sale.notes,
        age_verified: sale.ageVerified ?? false,
        shift_id: sale.shiftId,
        lipwa_payment_attempt_id: sale.lipwaPaymentAttemptId || null,
        applied_discounts: sale.appliedDiscounts as unknown as Json,
        free_gifts: sale.freeGifts as unknown as Json
      })
      .select()
      .single()

    if (error) {
      // An HTTP response can be lost after the database has committed. Reuse the
      // reserved invoice on retry and recover that sale without deducting again.
      const recovered = await findRecordedSale(sale);
      if (recovered) return recovered;
      throw error;
    }
    return mapSaleRow(data);
  },

  async delete(id: string): Promise<void> {
    const { error } = await supabase
      .from('sales')
      .delete()
      .eq('id', id)

    if (error) throw error
  }
}

// Discounts Service
export const discountsService = {
  async getAll(): Promise<Discount[]> {
    const data = await fetchAllRows((from, to) => supabase
      .from('discounts')
      .select('*')
      .order('name')
      .order('id').range(from, to)
    )

    return data.map(discount => ({
      id: discount.id,
      name: discount.name,
      description: discount.description || '',
      type: discount.type as Discount['type'],
      value: discount.value || 0,
      conditions: discount.conditions as unknown as DiscountCondition[],
      freeGiftProducts: discount.free_gift_products || undefined,
      minAmount: discount.min_amount ?? undefined,
      maxDiscount: discount.max_discount ?? undefined,
      validFrom: dateFromDb(discount.valid_from),
      validTo: dateFromDb(discount.valid_to),
      validDays: discount.valid_days || undefined,
      active: discount.active ?? true,
      createdAt: dateFromDb(discount.created_at)
    }))
  },

  async create(discount: Omit<Discount, 'id' | 'createdAt'>): Promise<Discount> {
    const { data, error } = await supabase
      .from('discounts')
      .insert({
        name: discount.name,
        description: discount.description,
        type: discount.type,
        value: discount.value,
        conditions: discount.conditions as unknown as Json,
        free_gift_products: discount.freeGiftProducts,
        min_amount: discount.minAmount,
        max_discount: discount.maxDiscount,
        valid_from: discount.validFrom.toISOString(),
        valid_to: discount.validTo.toISOString(),
        valid_days: discount.validDays,
        active: discount.active
      })
      .select()
      .single()

    if (error) throw error

    return {
      id: data.id,
      name: data.name,
      description: data.description || '',
      type: data.type as Discount['type'],
      value: data.value || 0,
      conditions: data.conditions as unknown as DiscountCondition[],
      freeGiftProducts: data.free_gift_products || undefined,
      minAmount: data.min_amount ?? undefined,
      maxDiscount: data.max_discount ?? undefined,
      validFrom: dateFromDb(data.valid_from),
      validTo: dateFromDb(data.valid_to),
      validDays: data.valid_days || undefined,
      active: data.active ?? true,
      createdAt: dateFromDb(data.created_at)
    }
  },

  async update(id: string, discount: Partial<Discount>): Promise<Discount> {
    const { data, error } = await supabase
      .from('discounts')
      .update({
        name: discount.name,
        description: discount.description,
        type: discount.type,
        value: discount.value,
        conditions: discount.conditions as unknown as Json,
        free_gift_products: 'freeGiftProducts' in discount ? discount.freeGiftProducts ?? null : undefined,
        min_amount: 'minAmount' in discount ? discount.minAmount ?? null : undefined,
        max_discount: 'maxDiscount' in discount ? discount.maxDiscount ?? null : undefined,
        valid_from: discount.validFrom?.toISOString(),
        valid_to: discount.validTo?.toISOString(),
        valid_days: 'validDays' in discount ? discount.validDays ?? null : undefined,
        active: discount.active
      })
      .eq('id', id)
      .select()
      .single()

    if (error) throw error

    return {
      id: data.id,
      name: data.name,
      description: data.description || '',
      type: data.type as Discount['type'],
      value: data.value || 0,
      conditions: data.conditions as unknown as DiscountCondition[],
      freeGiftProducts: data.free_gift_products || undefined,
      minAmount: data.min_amount ?? undefined,
      maxDiscount: data.max_discount ?? undefined,
      validFrom: dateFromDb(data.valid_from),
      validTo: dateFromDb(data.valid_to),
      validDays: data.valid_days || undefined,
      active: data.active ?? true,
      createdAt: dateFromDb(data.created_at)
    }
  },

  async delete(id: string): Promise<void> {
    const { error } = await supabase
      .from('discounts')
      .delete()
      .eq('id', id)

    if (error) throw error
  }
}

// Settings Service
export const settingsService = {
  async getBusinessType(businessId: string): Promise<AppSettings['businessType']> {
    const { data, error } = await supabase.from('businesses').select('*').eq('id', businessId).single()
    if (error) throw error
    return isBusinessType(data.business_type) ? data.business_type : 'retail'
  },

  async get(): Promise<AppSettings> {
    const { data, error } = await supabase
      .from('app_settings')
      .select('*')
      .limit(1)
      .single()

    if (error) throw error

    return {
      businessType: await settingsService.getBusinessType(data.business_id),
      storeName: data.store_name || 'Jay POS Ltd',
      storeAddress: data.store_address || '',
      storePhone: data.store_phone || '',
      storeEmail: data.store_email || '',
      storeLogo: data.store_logo || undefined,
      taxRate: data.tax_rate || 0,
      currency: CURRENCY,
      interfaceMode: data.interface_mode as AppSettings['interfaceMode'] || 'touch',
      autoBackup: data.auto_backup ?? true,
      receiptPrinter: data.receipt_printer ?? true,
      theme: data.theme as AppSettings['theme'] || 'light',
      invoicePrefix: data.invoice_prefix || 'INV',
      invoiceCounter: data.invoice_counter ?? 1000
    }
  },

  async update(settings: Partial<AppSettings>): Promise<AppSettings> {
    // First, get the existing settings record to get its ID
    const { data: existingData, error: fetchError } = await supabase
      .from('app_settings')
      .select('id')
      .limit(1)
      .single()

    if (fetchError) throw fetchError

    // Update the existing record by ID
    const { data, error } = await supabase
      .from('app_settings')
      .update({
        store_name: settings.storeName,
        store_address: settings.storeAddress,
        store_phone: settings.storePhone,
        store_email: settings.storeEmail,
        store_logo: 'storeLogo' in settings ? settings.storeLogo ?? null : undefined,
        tax_rate: settings.taxRate,
        currency: CURRENCY,
        interface_mode: settings.interfaceMode,
        auto_backup: settings.autoBackup,
        receipt_printer: settings.receiptPrinter,
        theme: settings.theme,
        invoice_prefix: settings.invoicePrefix,
        invoice_counter: settings.invoiceCounter
      })
      .eq('id', existingData.id)
      .select()
      .single()

    if (error) throw error

    return {
      businessType: await settingsService.getBusinessType(data.business_id),
      storeName: data.store_name || 'Jay POS Ltd',
      storeAddress: data.store_address || '',
      storePhone: data.store_phone || '',
      storeEmail: data.store_email || '',
      storeLogo: data.store_logo || undefined,
      taxRate: data.tax_rate || 0,
      currency: CURRENCY,
      interfaceMode: data.interface_mode as AppSettings['interfaceMode'] || 'touch',
      autoBackup: data.auto_backup ?? true,
      receiptPrinter: data.receipt_printer ?? true,
      theme: data.theme as AppSettings['theme'] || 'light',
      invoicePrefix: data.invoice_prefix || 'INV',
      invoiceCounter: data.invoice_counter ?? 1000
    }
  }
}

// Users Service
export const usersService = {
  async getAll(): Promise<User[]> {
    const [profiles, memberships] = await Promise.all([
      fetchAllRows((from, to) => supabase.from('users').select('*').order('name').order('id').range(from, to)),
      fetchAllRows((from, to) => supabase.from('business_memberships').select('user_id, business_id, role, active').order('user_id').range(from, to)),
    ])

    const businessIds = [...new Set(memberships.map(membership => membership.business_id))]
    const businessResult = businessIds.length
      ? await supabase.from('businesses').select('id, name').in('id', businessIds)
      : { data: [], error: null }
    if (businessResult.error) throw businessResult.error

    const membershipByUser = new Map(memberships.map(membership => [membership.user_id, membership]))
    const businessNameById = new Map((businessResult.data || []).map(business => [business.id, business.name]))

    return profiles.map(user => {
      const membership = membershipByUser.get(user.id)
      const isPlatformOwner = user.is_platform_owner === true
      return {
        id: user.id,
        username: user.username,
        name: user.name,
        email: user.email || '',
        phone: user.phone || undefined,
        role: isPlatformOwner ? 'platform_owner' : (membership?.role || user.role) as User['role'],
        businessId: membership?.business_id,
        businessName: membership ? businessNameById.get(membership.business_id) : undefined,
        isPlatformOwner,
        isDemo: user.is_demo === true,
        permissions: user.permissions || [],
        active: isPlatformOwner ? (user.active ?? true) : Boolean(user.active && membership?.active),
        lastLogin: user.last_login ? new Date(user.last_login) : undefined,
        avatar: user.avatar || undefined
      }
    })
  },

  async update(id: string, user: Partial<User> & { password?: string; pin?: string }): Promise<User> {
    const { data, error } = await supabase.functions.invoke<{
      user: {
        id: string;
        username: string;
        name: string;
        email: string | null;
        phone: string | null;
        role: User['role'];
        permissions: string[] | null;
        active: boolean;
        avatar: string | null;
      };
    }>('update-user', {
      body: {
        user_id: id,
        username: user.username,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        active: user.active,
        business_id: user.businessId,
        avatar: user.avatar || null,
        password: user.password,
        pin: user.pin,
      },
    });
    if (error) throw error;
    if (!data?.user) throw new Error('The user management service returned no profile.');

    return {
      id: data.user.id,
      username: data.user.username,
      name: data.user.name,
      email: data.user.email || '',
      phone: data.user.phone || undefined,
      role: data.user.role,
      permissions: data.user.permissions || [],
      active: data.user.active,
      businessId: user.businessId,
      businessName: user.businessName,
      isPlatformOwner: user.isPlatformOwner,
      isDemo: user.isDemo,
      avatar: data.user.avatar || undefined,
    };
  },

  async delete(id: string): Promise<void> {
    const [{ data, error }, { data: membership }] = await Promise.all([
      supabase
        .from('users')
        .select('id, username, name, email, phone, role, permissions, active, avatar')
        .eq('id', id)
        .single(),
      supabase
        .from('business_memberships')
        .select('business_id')
        .eq('user_id', id)
        .maybeSingle(),
    ]);

    if (error) throw error
    await this.update(id, {
      username: data.username,
      name: data.name,
      email: data.email || '',
      phone: data.phone || undefined,
      role: data.role as User['role'],
      permissions: data.permissions || [],
      active: false,
      businessId: membership?.business_id || undefined,
      avatar: data.avatar || undefined,
    });
  }
}

// Sales Tabs Service
export const salesTabsService = {
  async getAll(): Promise<SalesTab[]> {
    const data = await fetchAllRows((from, to) => supabase
      .from('sales_tabs')
      .select(`
        *,
        selected_customer:customers(*)
      `)
      .order('created_at')
      .order('id').range(from, to)
    )

    return data.map(tab => ({
      id: tab.id,
      userId: tab.user_id,
      name: tab.name,
      cart: tab.cart as unknown as CartItem[] || [],
      selectedCustomer: tab.selected_customer ? {
        id: tab.selected_customer.id,
        name: tab.selected_customer.name,
        email: tab.selected_customer.email || '',
        phone: tab.selected_customer.phone || '',
        address: tab.selected_customer.address || '',
        creditLimit: tab.selected_customer.credit_limit || 0,
        creditUsed: tab.selected_customer.credit_used || 0,
        priceTier: tab.selected_customer.price_tier || 'Standard',
        totalPurchases: tab.selected_customer.total_purchases || 0,
        lastPurchase: tab.selected_customer.last_purchase ? new Date(tab.selected_customer.last_purchase) : undefined,
        createdAt: dateFromDb(tab.selected_customer.created_at)
      } : null,
      createdAt: dateFromDb(tab.created_at)
    }))
  },

  async create(userId: string, tab: Omit<SalesTab, 'id' | 'createdAt'>): Promise<SalesTab> {
    const { data, error } = await supabase
      .from('sales_tabs')
      .insert({
        user_id: userId,
        name: tab.name,
        cart: tab.cart as unknown as Json,
        selected_customer_id: tab.selectedCustomer?.id
      })
      .select()
      .single()

    if (error) throw error

    return {
      id: data.id,
      userId: data.user_id,
      name: data.name,
      cart: data.cart as unknown as CartItem[] || [],
      selectedCustomer: tab.selectedCustomer,
      createdAt: dateFromDb(data.created_at)
    }
  },

  async update(id: string, tab: Partial<SalesTab>): Promise<SalesTab> {
    const updates: Database['public']['Tables']['sales_tabs']['Update'] = {};
    if (tab.name !== undefined) updates.name = tab.name;
    if (tab.cart !== undefined) updates.cart = tab.cart as unknown as Database['public']['Tables']['sales_tabs']['Update']['cart'];
    if ('selectedCustomer' in tab) updates.selected_customer_id = tab.selectedCustomer?.id ?? null;

    const { data, error } = await supabase
      .from('sales_tabs')
      .update(updates)
      .eq('id', id)
      .select()
      .single()

    if (error) throw error

    return {
      id: data.id,
      userId: data.user_id,
      name: data.name,
      cart: data.cart as unknown as CartItem[] || [],
      selectedCustomer: tab.selectedCustomer || null,
      createdAt: dateFromDb(data.created_at)
    }
  },

  async delete(id: string): Promise<void> {
    const { error } = await supabase
      .from('sales_tabs')
      .delete()
      .eq('id', id)

    if (error) throw error
  }
}
