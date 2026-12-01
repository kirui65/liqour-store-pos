-- ================================================================
-- LIQUOR STORE POS - COMPLETE DATABASE INITIALIZATION
-- Generated on: August 4, 2025
-- Description: Complete Supabase database setup for POS system
-- ================================================================

-- Enable necessary extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ================================================================
-- 1. DROP EXISTING TABLES (if recreating)
-- ================================================================
-- Uncomment the following lines if you need to recreate tables
-- DROP TABLE IF EXISTS sales_tabs CASCADE;
-- DROP TABLE IF EXISTS product_batches CASCADE;
-- DROP TABLE IF EXISTS sales CASCADE;
-- DROP TABLE IF EXISTS discounts CASCADE;
-- DROP TABLE IF EXISTS users CASCADE;
-- DROP TABLE IF EXISTS products CASCADE;
-- DROP TABLE IF EXISTS customers CASCADE;
-- DROP TABLE IF EXISTS suppliers CASCADE;
-- DROP TABLE IF EXISTS categories CASCADE;
-- DROP TABLE IF EXISTS app_settings CASCADE;

-- ================================================================
-- 2. CREATE CORE TABLES
-- ================================================================

-- App Settings Table (single row configuration)
CREATE TABLE IF NOT EXISTS app_settings (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    store_name TEXT DEFAULT 'Liquor Store',
    store_address TEXT,
    store_phone TEXT,
    store_email TEXT,
    store_logo TEXT,
    tax_rate DECIMAL(7,4) DEFAULT 0.0000,
    currency TEXT DEFAULT 'KES',
    interface_mode TEXT DEFAULT 'touch' CHECK (interface_mode IN ('touch', 'traditional')),
    auto_backup BOOLEAN DEFAULT true,
    receipt_printer BOOLEAN DEFAULT false,
    theme TEXT DEFAULT 'light' CHECK (theme IN ('light', 'dark', 'auto')),
    invoice_prefix TEXT DEFAULT 'INV',
    invoice_counter INTEGER DEFAULT 1000,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Categories Table
CREATE TABLE IF NOT EXISTS categories (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL UNIQUE,
    description TEXT,
    active BOOLEAN DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Customers Table
CREATE TABLE IF NOT EXISTS customers (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    address TEXT,
    credit_limit DECIMAL(10,2) DEFAULT 0.00,
    credit_used DECIMAL(10,2) DEFAULT 0.00,
    price_tier TEXT DEFAULT 'Standard',
    total_purchases DECIMAL(12,2) DEFAULT 0.00,
    last_purchase TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Suppliers Table
CREATE TABLE IF NOT EXISTS suppliers (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    address TEXT,
    payment_terms TEXT,
    rating DECIMAL(2,1) DEFAULT 5.0 CHECK (rating >= 0 AND rating <= 5),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Products Table (without variations - as per recent changes)
CREATE TABLE IF NOT EXISTS products (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL,
    sku TEXT NOT NULL UNIQUE,
    barcode TEXT,
    price DECIMAL(10,2) NOT NULL,
    cost DECIMAL(10,2),
    stock INTEGER DEFAULT 0,
    min_stock INTEGER DEFAULT 0,
    category TEXT NOT NULL,
    brand TEXT,
    volume_ml INTEGER CHECK (volume_ml IS NULL OR volume_ml > 0),
    abv DECIMAL(5,2) CHECK (abv IS NULL OR (abv >= 0 AND abv <= 100)),
    age_restricted BOOLEAN DEFAULT true,
    description TEXT,
    image TEXT,
    taxable BOOLEAN DEFAULT true,
    active BOOLEAN DEFAULT true,
    is_weight_based BOOLEAN DEFAULT false,
    price_per_unit DECIMAL(10,2),
    unit TEXT DEFAULT 'piece',
    track_inventory BOOLEAN DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    
    -- Constraints
    CONSTRAINT products_price_positive CHECK (price >= 0),
    CONSTRAINT products_cost_positive CHECK (cost >= 0),
    CONSTRAINT products_stock_non_negative CHECK (stock >= 0),
    CONSTRAINT products_min_stock_non_negative CHECK (min_stock >= 0)
);

-- Product Batches Table (for batch tracking)
CREATE TABLE IF NOT EXISTS product_batches (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    product_id UUID REFERENCES products(id) ON DELETE CASCADE,
    batch_number TEXT NOT NULL,
    manufacturing_date DATE,
    expiry_date DATE,
    quantity INTEGER NOT NULL DEFAULT 0,
    cost_price DECIMAL(10,2),
    supplier_info TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    
    -- Constraints
    CONSTRAINT product_batches_quantity_non_negative CHECK (quantity >= 0),
    CONSTRAINT product_batches_cost_positive CHECK (cost_price >= 0),
    CONSTRAINT unique_batch_per_product UNIQUE (product_id, batch_number)
);

-- Discounts Table
CREATE TABLE IF NOT EXISTS discounts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL,
    description TEXT,
    type TEXT NOT NULL CHECK (type IN ('percentage', 'fixed', 'free_gift')),
    value DECIMAL(10,2) DEFAULT 0,
    conditions JSONB DEFAULT '[]'::jsonb,
    free_gift_products TEXT[],
    min_amount DECIMAL(10,2),
    max_discount DECIMAL(10,2),
    valid_from TIMESTAMP WITH TIME ZONE NOT NULL,
    valid_to TIMESTAMP WITH TIME ZONE NOT NULL,
    valid_days INTEGER[] DEFAULT '{0,1,2,3,4,5,6}', -- 0=Sunday, 6=Saturday
    active BOOLEAN DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    
    -- Constraints
    CONSTRAINT discounts_value_non_negative CHECK (value >= 0),
    CONSTRAINT discounts_valid_date_range CHECK (valid_to > valid_from),
    CONSTRAINT discounts_valid_days_range CHECK (
        valid_days <@ ARRAY[0,1,2,3,4,5,6]
    )
);

-- Users Table (extends Supabase auth.users)
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    username TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    role TEXT NOT NULL DEFAULT 'cashier' CHECK (role IN ('admin', 'manager', 'cashier')),
    permissions TEXT[] DEFAULT '{}',
    active BOOLEAN DEFAULT false,
    last_login TIMESTAMP WITH TIME ZONE,
    avatar TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- PIN hashes are only read by the server-side cashier-pin Edge Function.
CREATE TABLE IF NOT EXISTS cashier_pins (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    pin_salt TEXT NOT NULL,
    pin_hash TEXT NOT NULL,
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TIMESTAMP WITH TIME ZONE,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);
REVOKE ALL ON cashier_pins FROM anon, authenticated;
GRANT ALL ON cashier_pins TO service_role;

CREATE TABLE IF NOT EXISTS cashier_pin_attempts (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
    locked_until TIMESTAMP WITH TIME ZONE,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);
ALTER TABLE cashier_pin_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON cashier_pin_attempts FROM anon, authenticated;
GRANT ALL ON cashier_pin_attempts TO service_role;

-- Read the signed-in user's role without recursively invoking users-table RLS.
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT role FROM public.users WHERE id = auth.uid() AND active = true LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;

CREATE OR REPLACE FUNCTION public.begin_cashier_pin_attempt(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    attempt public.cashier_pin_attempts%ROWTYPE;
BEGIN
    INSERT INTO public.cashier_pin_attempts (user_id) VALUES (p_user_id)
    ON CONFLICT (user_id) DO NOTHING;
    SELECT * INTO attempt FROM public.cashier_pin_attempts
     WHERE user_id = p_user_id FOR UPDATE;
    IF attempt.locked_until > now() THEN
        RETURN false;
    ELSIF attempt.locked_until IS NOT NULL THEN
        UPDATE public.cashier_pin_attempts
           SET failed_attempts = failed_attempts + 1, locked_until = NULL, updated_at = now()
         WHERE user_id = p_user_id;
        RETURN true;
    ELSIF attempt.failed_attempts >= 5 THEN
        UPDATE public.cashier_pin_attempts
           SET locked_until = now() + make_interval(mins => LEAST(60, 1 << LEAST(failed_attempts - 5, 6))),
               updated_at = now()
         WHERE user_id = p_user_id;
        RETURN false;
    END IF;
    UPDATE public.cashier_pin_attempts
       SET failed_attempts = failed_attempts + 1, updated_at = now()
     WHERE user_id = p_user_id;
    RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.begin_cashier_pin_attempt(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.begin_cashier_pin_attempt(UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.reset_cashier_pin_attempts(p_user_id UUID)
RETURNS VOID
LANGUAGE SQL
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    DELETE FROM public.cashier_pin_attempts WHERE user_id = p_user_id;
$$;
REVOKE ALL ON FUNCTION public.reset_cashier_pin_attempts(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reset_cashier_pin_attempts(UUID) TO service_role;

-- Self-signups receive inactive profiles. Admin provisioning activates accounts.
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    INSERT INTO public.users (id, username, name, email, phone, role, permissions, active)
    VALUES (
        NEW.id,
        COALESCE(NULLIF(NEW.raw_user_meta_data ->> 'username', ''), 'user_' || LEFT(NEW.id::TEXT, 8)),
        COALESCE(NULLIF(NEW.raw_user_meta_data ->> 'name', ''), split_part(COALESCE(NEW.email, NEW.phone, ''), '@', 1)),
        NULLIF(NEW.email, ''),
        NULLIF(NEW.phone, ''),
        'cashier',
        ARRAY['pos_access'],
        false
    );
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM PUBLIC;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- Cashier shifts and till reconciliation
CREATE TABLE IF NOT EXISTS cashier_shifts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    cashier_name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
    opening_float DECIMAL(12,2) NOT NULL DEFAULT 0 CHECK (opening_float >= 0),
    cash_sales DECIMAL(12,2) NOT NULL DEFAULT 0,
    cash_in DECIMAL(12,2) NOT NULL DEFAULT 0,
    cash_out DECIMAL(12,2) NOT NULL DEFAULT 0,
    expected_cash DECIMAL(12,2) NOT NULL DEFAULT 0,
    counted_cash DECIMAL(12,2),
    variance DECIMAL(12,2),
    opened_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    closed_at TIMESTAMP WITH TIME ZONE,
    closed_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_cashier_shifts_one_open_per_user
    ON cashier_shifts(user_id) WHERE status = 'open';

-- Sales Table
CREATE TABLE IF NOT EXISTS sales (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    invoice_number TEXT NOT NULL UNIQUE,
    customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
    customer_name TEXT,
    items JSONB NOT NULL DEFAULT '[]'::jsonb,
    subtotal DECIMAL(12,2) NOT NULL DEFAULT 0,
    discount_amount DECIMAL(12,2) DEFAULT 0,
    tax_amount DECIMAL(12,2) DEFAULT 0,
    total DECIMAL(12,2) NOT NULL,
    payment_method TEXT NOT NULL CHECK (payment_method IN ('mpesa', 'cash', 'bank')),
    card_details JSONB,
    status TEXT DEFAULT 'completed' CHECK (status IN ('pending', 'completed', 'refunded', 'credit', 'draft')),
    cashier TEXT,
    cashier_id UUID REFERENCES users(id) ON DELETE SET NULL,
    table_name TEXT,
    cashier_role TEXT,
    receipt_number TEXT,
    notes TEXT,
    age_verified BOOLEAN NOT NULL DEFAULT false,
    shift_id UUID REFERENCES cashier_shifts(id) ON DELETE SET NULL,
    applied_discounts JSONB DEFAULT '[]'::jsonb,
    free_gifts JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    
    -- Constraints
    CONSTRAINT sales_amounts_non_negative CHECK (
        subtotal >= 0 AND 
        discount_amount >= 0 AND 
        tax_amount >= 0 AND 
        total >= 0
    )
);

-- Sales Tabs Table (for multi-tab functionality)
CREATE TABLE IF NOT EXISTS sales_tabs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    cart JSONB DEFAULT '[]'::jsonb,
    selected_customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Supplier purchase orders and received stock
CREATE TABLE IF NOT EXISTS purchase_orders (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    supplier_id UUID NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
    order_number TEXT NOT NULL UNIQUE DEFAULT ('PO-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(replace(uuid_generate_v4()::text, '-', ''), 1, 8))),
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'received', 'cancelled')),
    notes TEXT,
    total_cost DECIMAL(12,2) NOT NULL DEFAULT 0 CHECK (total_cost >= 0),
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    received_at TIMESTAMP WITH TIME ZONE
);

CREATE TABLE IF NOT EXISTS purchase_order_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    purchase_order_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_cost DECIMAL(10,2) NOT NULL CHECK (unit_cost >= 0),
    line_total DECIMAL(12,2) NOT NULL CHECK (line_total >= 0),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS inventory_movements (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    purchase_order_id UUID REFERENCES purchase_orders(id) ON DELETE SET NULL,
    movement_type TEXT NOT NULL CHECK (movement_type IN ('purchase_receipt', 'adjustment')),
    quantity_delta INTEGER NOT NULL,
    unit_cost DECIMAL(10,2),
    notes TEXT,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS shift_cash_movements (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    shift_id UUID NOT NULL REFERENCES cashier_shifts(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    movement_type TEXT NOT NULL CHECK (movement_type IN ('in', 'out')),
    amount DECIMAL(12,2) NOT NULL CHECK (amount > 0),
    reason TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- ================================================================
-- 3. CREATE INDEXES FOR PERFORMANCE
-- ================================================================

-- Products indexes
CREATE INDEX IF NOT EXISTS idx_products_sku ON products(sku);
CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode) WHERE barcode IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
CREATE INDEX IF NOT EXISTS idx_products_active ON products(active);
CREATE INDEX IF NOT EXISTS idx_products_name_search ON products USING gin(to_tsvector('english', name));

-- Customers indexes
CREATE INDEX IF NOT EXISTS idx_customers_name ON customers USING gin(to_tsvector('english', name));
CREATE INDEX IF NOT EXISTS idx_customers_email ON customers(email) WHERE email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone) WHERE phone IS NOT NULL;

-- Sales indexes
CREATE INDEX IF NOT EXISTS idx_sales_timestamp ON sales(created_at);
CREATE INDEX IF NOT EXISTS idx_sales_customer_id ON sales(customer_id);
CREATE INDEX IF NOT EXISTS idx_sales_invoice_number ON sales(invoice_number);
CREATE INDEX IF NOT EXISTS idx_sales_status ON sales(status);
CREATE INDEX IF NOT EXISTS idx_sales_payment_method ON sales(payment_method);
CREATE INDEX IF NOT EXISTS idx_sales_cashier ON sales(cashier);
CREATE INDEX IF NOT EXISTS idx_sales_cashier_id ON sales(cashier_id);
CREATE INDEX IF NOT EXISTS idx_sales_shift_id ON sales(shift_id);
CREATE INDEX IF NOT EXISTS idx_cashier_shifts_opened_at ON cashier_shifts(opened_at DESC);
CREATE INDEX IF NOT EXISTS idx_purchase_orders_status ON purchase_orders(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_purchase_order_items_order ON purchase_order_items(purchase_order_id);
CREATE INDEX IF NOT EXISTS idx_inventory_movements_product ON inventory_movements(product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_shift_cash_movements_shift ON shift_cash_movements(shift_id, created_at DESC);

-- Product Batches indexes
CREATE INDEX IF NOT EXISTS idx_product_batches_product_id ON product_batches(product_id);
CREATE INDEX IF NOT EXISTS idx_product_batches_expiry ON product_batches(expiry_date) WHERE expiry_date IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_product_batches_batch_number ON product_batches(batch_number);

-- Discounts indexes
CREATE INDEX IF NOT EXISTS idx_discounts_active ON discounts(active);
CREATE INDEX IF NOT EXISTS idx_discounts_validity ON discounts(valid_from, valid_to) WHERE active = true;
CREATE INDEX IF NOT EXISTS idx_discounts_type ON discounts(type);

-- Users indexes
CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_users_active ON users(active);
CREATE UNIQUE INDEX IF NOT EXISTS users_username_case_insensitive_key ON users(lower(username));
CREATE UNIQUE INDEX IF NOT EXISTS users_phone_key ON users(phone) WHERE phone IS NOT NULL;

-- Sales Tabs indexes
CREATE INDEX IF NOT EXISTS idx_sales_tabs_user_id ON sales_tabs(user_id);

-- ================================================================
-- 4. CREATE FUNCTIONS AND TRIGGERS
-- ================================================================

-- Function to update the updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = timezone('utc'::text, now());
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Apply update triggers to all tables
CREATE TRIGGER update_app_settings_updated_at BEFORE UPDATE ON app_settings FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_categories_updated_at BEFORE UPDATE ON categories FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_customers_updated_at BEFORE UPDATE ON customers FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_suppliers_updated_at BEFORE UPDATE ON suppliers FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_products_updated_at BEFORE UPDATE ON products FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_product_batches_updated_at BEFORE UPDATE ON product_batches FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_discounts_updated_at BEFORE UPDATE ON discounts FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_users_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_sales_updated_at BEFORE UPDATE ON sales FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_sales_tabs_updated_at BEFORE UPDATE ON sales_tabs FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Function to generate unique invoice numbers
CREATE OR REPLACE FUNCTION generate_invoice_number()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    prefix TEXT;
    counter INTEGER;
    settings_id UUID;
BEGIN
    IF auth.uid() IS NULL OR public.current_user_role() IS NULL THEN
        RAISE EXCEPTION 'An active account is required to reserve an invoice number';
    END IF;
    SELECT id, invoice_prefix, invoice_counter
      INTO settings_id, prefix, counter
      FROM public.app_settings
      ORDER BY id
      LIMIT 1
      FOR UPDATE;
    IF prefix IS NULL THEN prefix := 'INV'; END IF;
    IF counter IS NULL THEN counter := 1000; END IF;
    UPDATE public.app_settings SET invoice_counter = counter + 1, updated_at = now()
     WHERE id = settings_id;
    RETURN prefix || '-' || LPAD((counter + 1)::TEXT, 6, '0');
END;
$$;
REVOKE ALL ON FUNCTION generate_invoice_number() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION generate_invoice_number() TO authenticated;

-- Function to update customer's total purchases and last purchase date
CREATE OR REPLACE FUNCTION update_customer_stats()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    old_eligible BOOLEAN := false;
    new_eligible BOOLEAN := false;
    affected_customer UUID;
BEGIN
    IF TG_OP <> 'INSERT' THEN
        old_eligible := OLD.customer_id IS NOT NULL AND OLD.status IN ('completed', 'credit');
    END IF;
    IF TG_OP <> 'DELETE' THEN
        new_eligible := NEW.customer_id IS NOT NULL AND NEW.status IN ('completed', 'credit');
    END IF;
    IF old_eligible THEN
        UPDATE public.customers
           SET total_purchases = GREATEST(0, total_purchases - OLD.total),
               credit_used = GREATEST(0, credit_used - CASE WHEN OLD.status = 'credit' THEN OLD.total ELSE 0 END)
         WHERE id = OLD.customer_id;
    END IF;
    IF new_eligible THEN
        UPDATE public.customers
           SET total_purchases = total_purchases + NEW.total,
               credit_used = credit_used + CASE WHEN NEW.status = 'credit' THEN NEW.total ELSE 0 END,
               last_purchase = GREATEST(COALESCE(last_purchase, NEW.created_at), NEW.created_at)
         WHERE id = NEW.customer_id;
    END IF;
    FOR affected_customer IN
        SELECT DISTINCT customer_id FROM (
            SELECT CASE WHEN old_eligible THEN OLD.customer_id END AS customer_id
            UNION ALL
            SELECT CASE WHEN new_eligible THEN NEW.customer_id END AS customer_id
        ) affected WHERE customer_id IS NOT NULL
    LOOP
        UPDATE public.customers c SET last_purchase = (
            SELECT MAX(s.created_at) FROM public.sales s
            WHERE s.customer_id = affected_customer AND s.status IN ('completed', 'credit')
        ) WHERE c.id = affected_customer
          AND (NOT new_eligible OR NEW.customer_id IS DISTINCT FROM affected_customer
               OR NEW.status NOT IN ('completed', 'credit'));
    END LOOP;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION update_customer_stats() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trigger_update_customer_stats
    AFTER INSERT OR UPDATE OR DELETE ON sales
    FOR EACH ROW
    EXECUTE FUNCTION update_customer_stats();

-- Function to auto-generate invoice numbers for sales
CREATE OR REPLACE FUNCTION auto_generate_invoice_number()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.invoice_number IS NULL OR NEW.invoice_number = '' THEN
        NEW.invoice_number := generate_invoice_number();
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger to auto-generate invoice numbers
CREATE TRIGGER trigger_auto_generate_invoice_number
    BEFORE INSERT ON sales
    FOR EACH ROW
    EXECUTE FUNCTION auto_generate_invoice_number();

-- Close a till using the sales and cash movements recorded against its shift.
CREATE OR REPLACE FUNCTION close_cashier_shift(p_shift_id UUID, p_counted_cash DECIMAL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_shift cashier_shifts%ROWTYPE;
    v_role TEXT;
    v_cash_sales DECIMAL(12,2);
    v_cash_in DECIMAL(12,2);
    v_cash_out DECIMAL(12,2);
    v_expected DECIMAL(12,2);
BEGIN
    IF auth.uid() IS NULL OR p_counted_cash IS NULL OR p_counted_cash < 0 THEN
        RAISE EXCEPTION 'A signed-in cashier and non-negative cash count are required';
    END IF;

    SELECT * INTO v_shift FROM cashier_shifts WHERE id = p_shift_id FOR UPDATE;
    IF NOT FOUND OR v_shift.status <> 'open' THEN
        RAISE EXCEPTION 'This shift is not open';
    END IF;

    v_role := public.current_user_role();
    IF v_role IS NULL THEN
        RAISE EXCEPTION 'An active account is required to close a shift';
    END IF;
    IF v_shift.user_id <> auth.uid() AND COALESCE(v_role, '') NOT IN ('admin', 'manager') THEN
        RAISE EXCEPTION 'You cannot close another cashier shift';
    END IF;

    SELECT COALESCE(SUM(total), 0) INTO v_cash_sales
    FROM sales
    WHERE shift_id = p_shift_id AND payment_method = 'cash' AND status = 'completed';

    SELECT COALESCE(SUM(amount) FILTER (WHERE movement_type = 'in'), 0),
           COALESCE(SUM(amount) FILTER (WHERE movement_type = 'out'), 0)
      INTO v_cash_in, v_cash_out
    FROM shift_cash_movements WHERE shift_id = p_shift_id;

    v_expected := v_shift.opening_float + v_cash_sales + v_cash_in - v_cash_out;

    UPDATE cashier_shifts
       SET status = 'closed', cash_sales = v_cash_sales, cash_in = v_cash_in,
           cash_out = v_cash_out, expected_cash = v_expected,
           counted_cash = p_counted_cash, variance = p_counted_cash - v_expected,
           closed_at = now(), closed_by = auth.uid()
     WHERE id = p_shift_id;
END;
$$;

-- Receive a complete purchase order atomically and record inventory movements.
CREATE OR REPLACE FUNCTION receive_purchase_order(p_order_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_order purchase_orders%ROWTYPE;
    v_role TEXT;
    v_item purchase_order_items%ROWTYPE;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Sign in before receiving stock';
    END IF;

    v_role := public.current_user_role();
    IF v_role IS NULL OR v_role NOT IN ('admin', 'manager') THEN
        RAISE EXCEPTION 'Only a manager can receive stock';
    END IF;

    SELECT * INTO v_order FROM purchase_orders WHERE id = p_order_id FOR UPDATE;
    IF NOT FOUND OR v_order.status <> 'open' THEN
        RAISE EXCEPTION 'This purchase order is not open';
    END IF;

    FOR v_item IN SELECT * FROM purchase_order_items WHERE purchase_order_id = p_order_id LOOP
        INSERT INTO inventory_movements (
            product_id, purchase_order_id, movement_type, quantity_delta,
            unit_cost, notes, created_by
        )
        SELECT v_item.product_id, p_order_id, 'purchase_receipt',
               CASE WHEN track_inventory THEN v_item.quantity ELSE 0 END,
               v_item.unit_cost, 'Received ' || v_order.order_number, auth.uid()
        FROM products WHERE id = v_item.product_id;

        UPDATE products
           SET stock = CASE WHEN track_inventory THEN stock + v_item.quantity ELSE stock END,
               cost = CASE
                   WHEN NOT track_inventory THEN v_item.unit_cost
                   WHEN stock + v_item.quantity > 0 THEN
                       ROUND(((COALESCE(cost, v_item.unit_cost) * stock)
                            + (v_item.unit_cost * v_item.quantity))
                            / (stock + v_item.quantity), 2)
                   ELSE v_item.unit_cost
               END,
               updated_at = now()
         WHERE id = v_item.product_id;
    END LOOP;

    UPDATE purchase_orders SET status = 'received', received_at = now()
     WHERE id = p_order_id;
END;
$$;

-- ================================================================
-- 5. ROW LEVEL SECURITY (RLS) POLICIES
-- ================================================================

-- Enable RLS on all tables
ALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE discounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE cashier_pins ENABLE ROW LEVEL SECURITY;
ALTER TABLE cashier_pin_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_tabs ENABLE ROW LEVEL SECURITY;
ALTER TABLE cashier_shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE shift_cash_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_movements ENABLE ROW LEVEL SECURITY;

-- Cashier-facing reads stay available, while all shared-data changes require management.
CREATE POLICY "Active users can read app settings" ON app_settings FOR SELECT
    USING (public.current_user_role() IN ('admin', 'manager', 'cashier'));
CREATE POLICY "Managers can update app settings" ON app_settings FOR UPDATE
    USING (public.current_user_role() IN ('admin', 'manager'))
    WITH CHECK (public.current_user_role() IN ('admin', 'manager'));

CREATE POLICY "Active users can read categories" ON categories FOR SELECT
    USING (public.current_user_role() IN ('admin', 'manager', 'cashier'));
CREATE POLICY "Managers can manage categories" ON categories FOR ALL
    USING (public.current_user_role() IN ('admin', 'manager'))
    WITH CHECK (public.current_user_role() IN ('admin', 'manager'));

CREATE POLICY "Active users can read customers" ON customers FOR SELECT
    USING (public.current_user_role() IN ('admin', 'manager', 'cashier'));
CREATE POLICY "Managers can manage customers" ON customers FOR ALL
    USING (public.current_user_role() IN ('admin', 'manager'))
    WITH CHECK (public.current_user_role() IN ('admin', 'manager'));

CREATE POLICY "Managers can read suppliers" ON suppliers FOR SELECT
    USING (public.current_user_role() IN ('admin', 'manager'));
CREATE POLICY "Managers can manage suppliers" ON suppliers FOR ALL
    USING (public.current_user_role() IN ('admin', 'manager'))
    WITH CHECK (public.current_user_role() IN ('admin', 'manager'));

CREATE POLICY "Active users can read products" ON products FOR SELECT
    USING (public.current_user_role() IN ('admin', 'manager', 'cashier'));
CREATE POLICY "Managers can manage products" ON products FOR ALL
    USING (public.current_user_role() IN ('admin', 'manager'))
    WITH CHECK (public.current_user_role() IN ('admin', 'manager'));

CREATE POLICY "Managers can read product batches" ON product_batches FOR SELECT
    USING (public.current_user_role() IN ('admin', 'manager'));
CREATE POLICY "Managers can manage product batches" ON product_batches FOR ALL
    USING (public.current_user_role() IN ('admin', 'manager'))
    WITH CHECK (public.current_user_role() IN ('admin', 'manager'));

CREATE POLICY "Active users can read discounts" ON discounts FOR SELECT
    USING (public.current_user_role() IN ('admin', 'manager', 'cashier'));
CREATE POLICY "Managers can manage discounts" ON discounts FOR ALL
    USING (public.current_user_role() IN ('admin', 'manager'))
    WITH CHECK (public.current_user_role() IN ('admin', 'manager'));

CREATE POLICY "Users can read their own profile or managers can read profiles" ON users
    FOR SELECT USING (id = auth.uid()
        OR public.current_user_role() IN ('admin', 'manager'));
CREATE POLICY "Admins can update user profiles" ON users FOR UPDATE
    USING (public.current_user_role() = 'admin')
    WITH CHECK (public.current_user_role() = 'admin');
CREATE POLICY "Admins can delete user profiles" ON users FOR DELETE
    USING (public.current_user_role() = 'admin');

CREATE POLICY "Cashiers see their own sales and managers see all" ON sales FOR SELECT
    USING (public.current_user_role() IN ('admin', 'manager') OR (
        public.current_user_role() = 'cashier' AND EXISTS (
            SELECT 1 FROM cashier_shifts sh WHERE sh.id = sales.shift_id AND sh.user_id = auth.uid()
        )
    ));
CREATE POLICY "Active users can create attributed sales" ON sales FOR INSERT
    WITH CHECK (public.current_user_role() IS NOT NULL AND cashier_id = auth.uid() AND
        status IN ('completed', 'credit') AND shift_id IS NOT NULL AND EXISTS (
            SELECT 1 FROM cashier_shifts sh WHERE sh.id = sales.shift_id
              AND sh.user_id = auth.uid() AND sh.status = 'open'
        ));
CREATE POLICY "Managers can update sales" ON sales FOR UPDATE
    USING (public.current_user_role() IN ('admin', 'manager'))
    WITH CHECK (public.current_user_role() IN ('admin', 'manager'));
CREATE POLICY "Managers can delete sales" ON sales FOR DELETE
    USING (public.current_user_role() IN ('admin', 'manager'));

CREATE POLICY "Users can read their own sales tabs" ON sales_tabs FOR SELECT
    USING (public.current_user_role() IS NOT NULL AND
        (user_id = auth.uid() OR public.current_user_role() IN ('admin', 'manager')));
CREATE POLICY "Users can insert their own sales tabs" ON sales_tabs FOR INSERT
    WITH CHECK (public.current_user_role() IN ('admin', 'manager', 'cashier') AND user_id = auth.uid());
CREATE POLICY "Users can update their own sales tabs" ON sales_tabs FOR UPDATE
    USING (public.current_user_role() IS NOT NULL AND
        (user_id = auth.uid() OR public.current_user_role() IN ('admin', 'manager')))
    WITH CHECK (public.current_user_role() IN ('admin', 'manager') OR
        (public.current_user_role() = 'cashier' AND user_id = auth.uid()));
CREATE POLICY "Users can delete their own sales tabs" ON sales_tabs FOR DELETE
    USING (public.current_user_role() IS NOT NULL AND
        (user_id = auth.uid() OR public.current_user_role() IN ('admin', 'manager')));

CREATE POLICY "Active users can read their own shifts and managers see all" ON cashier_shifts
    FOR SELECT USING ((user_id = auth.uid() AND public.current_user_role() IS NOT NULL)
        OR public.current_user_role() IN ('admin', 'manager'));
CREATE POLICY "Active users can open their own shifts" ON cashier_shifts FOR INSERT
    WITH CHECK (user_id = auth.uid() AND status = 'open'
        AND public.current_user_role() IN ('admin', 'manager', 'cashier'));
CREATE POLICY "Active users can read their shift cash movements" ON shift_cash_movements FOR SELECT
    USING (public.current_user_role() IS NOT NULL AND EXISTS (
        SELECT 1 FROM cashier_shifts s WHERE s.id = shift_id AND
        (s.user_id = auth.uid() OR public.current_user_role() IN ('admin', 'manager'))
    ));
CREATE POLICY "Active users can record movements on their open shift" ON shift_cash_movements FOR INSERT
    WITH CHECK (user_id = auth.uid() AND public.current_user_role() IN ('admin', 'manager', 'cashier')
        AND EXISTS (SELECT 1 FROM cashier_shifts s WHERE s.id = shift_id
            AND s.user_id = auth.uid() AND s.status = 'open'));

CREATE POLICY "Managers can manage purchase orders" ON purchase_orders FOR ALL
    USING (public.current_user_role() IN ('admin', 'manager'))
    WITH CHECK (public.current_user_role() IN ('admin', 'manager'));
CREATE POLICY "Managers can manage purchase order items" ON purchase_order_items FOR ALL
    USING (public.current_user_role() IN ('admin', 'manager'))
    WITH CHECK (public.current_user_role() IN ('admin', 'manager'));
CREATE POLICY "Managers can view inventory movements" ON inventory_movements FOR SELECT
    USING (public.current_user_role() IN ('admin', 'manager'));


-- ================================================================
-- 7. INSERT DEFAULT DATA
-- ================================================================

-- Insert default app settings
INSERT INTO app_settings (
    store_name, 
    currency, 
    tax_rate, 
    interface_mode, 
    theme, 
    invoice_prefix, 
    invoice_counter
) VALUES (
    'Liquor Store',
    'KES',
    0.0000,
    'touch',
    'light',
    'INV',
    1000
) ON CONFLICT DO NOTHING;

-- Insert default categories
INSERT INTO categories (name, description) VALUES
    ('Beer', 'Beer, lager, stout, and ale'),
    ('Wine', 'Red, white, rosé, and sparkling wine'),
    ('Spirits', 'Whisky, gin, vodka, rum, and other spirits'),
    ('Ready to Drink', 'Cider, premixes, and ready-to-drink beverages'),
    ('Mixers', 'Soft drinks, tonic, soda, and cocktail mixers'),
    ('Snacks', 'Snacks and bar accompaniments'),
    ('Accessories', 'Glassware, openers, and related accessories')
ON CONFLICT (name) DO NOTHING;

-- Insert sample discount templates
INSERT INTO discounts (
    name, 
    description, 
    type, 
    value, 
    valid_from, 
    valid_to, 
    active
) VALUES
    (
        'Senior Citizen Discount', 
        '10% discount for senior citizens', 
        'percentage', 
        10.00, 
        '2024-01-01 00:00:00+00'::timestamptz, 
        '2025-12-31 23:59:59+00'::timestamptz, 
        true
    ),
    (
        'Student Discount', 
        '5% discount for students', 
        'percentage', 
        5.00, 
        '2024-01-01 00:00:00+00'::timestamptz, 
        '2025-12-31 23:59:59+00'::timestamptz, 
        true
    ),
    (
        'Bulk Purchase Discount', 
        '$10 off on purchases over $100', 
        'fixed', 
        10.00, 
        '2024-01-01 00:00:00+00'::timestamptz, 
        '2025-12-31 23:59:59+00'::timestamptz, 
        true
    )
ON CONFLICT DO NOTHING;

-- ================================================================
-- 8. FINAL SETUP COMMANDS
-- ================================================================

-- Grant necessary permissions to authenticated role
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.generate_invoice_number() TO authenticated;
GRANT EXECUTE ON FUNCTION public.close_cashier_shift(UUID, DECIMAL) TO authenticated;
GRANT EXECUTE ON FUNCTION public.receive_purchase_order(UUID) TO authenticated;

-- Grant permissions to anon role for public access (if needed)
GRANT USAGE ON SCHEMA public TO anon;

-- Create composite indexes for complex queries (function-free for compatibility)
CREATE INDEX IF NOT EXISTS idx_sales_created_at_status ON sales(created_at, status);
CREATE INDEX IF NOT EXISTS idx_products_category_active ON products(category, active);
CREATE INDEX IF NOT EXISTS idx_customers_name_text ON customers(name text_pattern_ops);

-- ================================================================
-- SETUP COMPLETE
-- ================================================================

-- Summary of created objects
DO $$
BEGIN
    RAISE NOTICE '=== NEXTERA POS DATABASE SETUP COMPLETE ===';
    RAISE NOTICE 'Tables created: app_settings, categories, customers, suppliers, products, product_batches, discounts, users, sales, sales_tabs';
    RAISE NOTICE 'Indexes created: % performance optimization indexes', (
        SELECT COUNT(*) FROM pg_indexes WHERE schemaname = 'public'
    );
    RAISE NOTICE 'RLS policies: Enabled on all tables with role-based access';
    RAISE NOTICE 'Functions: update_updated_at_column, generate_invoice_number, update_customer_stats, auto_generate_invoice_number';
    RAISE NOTICE 'Default data: App settings, categories, and sample discounts inserted';
    RAISE NOTICE '=== Ready for POS application deployment ===';
END $$;
