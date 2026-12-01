-- Add cashier shifts, till reconciliation, supplier orders, and receiving history
-- to an existing Liquor Store POS database. Apply once in Supabase SQL Editor.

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
    opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    closed_at TIMESTAMPTZ,
    closed_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE sales
    ADD COLUMN IF NOT EXISTS shift_id UUID REFERENCES cashier_shifts(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_cashier_shifts_one_open_per_user
    ON cashier_shifts(user_id) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS idx_cashier_shifts_opened_at ON cashier_shifts(opened_at DESC);
CREATE INDEX IF NOT EXISTS idx_sales_shift_id ON sales(shift_id);

CREATE TABLE IF NOT EXISTS shift_cash_movements (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    shift_id UUID NOT NULL REFERENCES cashier_shifts(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    movement_type TEXT NOT NULL CHECK (movement_type IN ('in', 'out')),
    amount DECIMAL(12,2) NOT NULL CHECK (amount > 0),
    reason TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_shift_cash_movements_shift ON shift_cash_movements(shift_id, created_at DESC);

CREATE TABLE IF NOT EXISTS purchase_orders (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    supplier_id UUID NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
    order_number TEXT NOT NULL UNIQUE DEFAULT ('PO-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(replace(uuid_generate_v4()::text, '-', ''), 1, 8))),
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'received', 'cancelled')),
    notes TEXT,
    total_cost DECIMAL(12,2) NOT NULL DEFAULT 0 CHECK (total_cost >= 0),
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    received_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS purchase_order_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    purchase_order_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_cost DECIMAL(10,2) NOT NULL CHECK (unit_cost >= 0),
    line_total DECIMAL(12,2) NOT NULL CHECK (line_total >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_purchase_orders_status ON purchase_orders(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_purchase_order_items_order ON purchase_order_items(purchase_order_id);

CREATE TABLE IF NOT EXISTS inventory_movements (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    purchase_order_id UUID REFERENCES purchase_orders(id) ON DELETE SET NULL,
    movement_type TEXT NOT NULL CHECK (movement_type IN ('purchase_receipt', 'adjustment')),
    quantity_delta INTEGER NOT NULL,
    unit_cost DECIMAL(10,2),
    notes TEXT,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_inventory_movements_product ON inventory_movements(product_id, created_at DESC);

ALTER TABLE cashier_shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE shift_cash_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_movements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Cashier shifts visible to owner and managers" ON cashier_shifts;
CREATE POLICY "Cashier shifts visible to owner and managers" ON cashier_shifts
    FOR SELECT USING (
        user_id = auth.uid() OR EXISTS (
            SELECT 1 FROM users u WHERE u.id = auth.uid() AND u.role IN ('admin', 'manager')
        )
    );
DROP POLICY IF EXISTS "Users can open their own shift" ON cashier_shifts;
CREATE POLICY "Users can open their own shift" ON cashier_shifts
    FOR INSERT WITH CHECK (user_id = auth.uid() AND status = 'open');

DROP POLICY IF EXISTS "Cash movements visible to shift owner and managers" ON shift_cash_movements;
CREATE POLICY "Cash movements visible to shift owner and managers" ON shift_cash_movements
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM cashier_shifts s WHERE s.id = shift_id
              AND (s.user_id = auth.uid() OR EXISTS (
                  SELECT 1 FROM users u WHERE u.id = auth.uid() AND u.role IN ('admin', 'manager')
              ))
        )
    );
DROP POLICY IF EXISTS "Cashiers can record movements on their open shift" ON shift_cash_movements;
CREATE POLICY "Cashiers can record movements on their open shift" ON shift_cash_movements
    FOR INSERT WITH CHECK (
        user_id = auth.uid() AND EXISTS (
            SELECT 1 FROM cashier_shifts s WHERE s.id = shift_id
              AND s.user_id = auth.uid() AND s.status = 'open'
        )
    );

DROP POLICY IF EXISTS "Managers can manage purchase orders" ON purchase_orders;
CREATE POLICY "Managers can manage purchase orders" ON purchase_orders
    FOR ALL USING (
        EXISTS (SELECT 1 FROM users u WHERE u.id = auth.uid() AND u.role IN ('admin', 'manager'))
    ) WITH CHECK (
        EXISTS (SELECT 1 FROM users u WHERE u.id = auth.uid() AND u.role IN ('admin', 'manager'))
    );
DROP POLICY IF EXISTS "Managers can manage purchase order items" ON purchase_order_items;
CREATE POLICY "Managers can manage purchase order items" ON purchase_order_items
    FOR ALL USING (
        EXISTS (SELECT 1 FROM users u WHERE u.id = auth.uid() AND u.role IN ('admin', 'manager'))
    ) WITH CHECK (
        EXISTS (SELECT 1 FROM users u WHERE u.id = auth.uid() AND u.role IN ('admin', 'manager'))
    );
DROP POLICY IF EXISTS "Managers can view inventory movements" ON inventory_movements;
CREATE POLICY "Managers can view inventory movements" ON inventory_movements
    FOR SELECT USING (
        EXISTS (SELECT 1 FROM users u WHERE u.id = auth.uid() AND u.role IN ('admin', 'manager'))
    );

CREATE OR REPLACE FUNCTION close_cashier_shift(p_shift_id UUID, p_counted_cash DECIMAL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
    IF NOT FOUND OR v_shift.status <> 'open' THEN RAISE EXCEPTION 'This shift is not open'; END IF;
    SELECT role INTO v_role FROM users WHERE id = auth.uid();
    IF v_shift.user_id <> auth.uid() AND COALESCE(v_role, '') NOT IN ('admin', 'manager') THEN
        RAISE EXCEPTION 'You cannot close another cashier shift';
    END IF;
    SELECT COALESCE(SUM(total), 0) INTO v_cash_sales FROM sales
      WHERE shift_id = p_shift_id AND payment_method = 'cash' AND status = 'completed';
    SELECT COALESCE(SUM(amount) FILTER (WHERE movement_type = 'in'), 0),
           COALESCE(SUM(amount) FILTER (WHERE movement_type = 'out'), 0)
      INTO v_cash_in, v_cash_out FROM shift_cash_movements WHERE shift_id = p_shift_id;
    v_expected := v_shift.opening_float + v_cash_sales + v_cash_in - v_cash_out;
    UPDATE cashier_shifts SET status = 'closed', cash_sales = v_cash_sales,
      cash_in = v_cash_in, cash_out = v_cash_out, expected_cash = v_expected,
      counted_cash = p_counted_cash, variance = p_counted_cash - v_expected,
      closed_at = now(), closed_by = auth.uid() WHERE id = p_shift_id;
END;
$$;

CREATE OR REPLACE FUNCTION receive_purchase_order(p_order_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_order purchase_orders%ROWTYPE;
    v_role TEXT;
    v_item purchase_order_items%ROWTYPE;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in before receiving stock'; END IF;
    SELECT role INTO v_role FROM users WHERE id = auth.uid();
    IF COALESCE(v_role, '') NOT IN ('admin', 'manager') THEN
        RAISE EXCEPTION 'Only a manager can receive stock';
    END IF;
    SELECT * INTO v_order FROM purchase_orders WHERE id = p_order_id FOR UPDATE;
    IF NOT FOUND OR v_order.status <> 'open' THEN RAISE EXCEPTION 'This purchase order is not open'; END IF;
    FOR v_item IN SELECT * FROM purchase_order_items WHERE purchase_order_id = p_order_id LOOP
        INSERT INTO inventory_movements (product_id, purchase_order_id, movement_type,
          quantity_delta, unit_cost, notes, created_by)
        SELECT v_item.product_id, p_order_id, 'purchase_receipt',
          CASE WHEN track_inventory THEN v_item.quantity ELSE 0 END,
          v_item.unit_cost, 'Received ' || v_order.order_number, auth.uid()
        FROM products WHERE id = v_item.product_id;
        UPDATE products SET
          stock = CASE WHEN track_inventory THEN stock + v_item.quantity ELSE stock END,
          cost = CASE WHEN NOT track_inventory THEN v_item.unit_cost
            WHEN stock + v_item.quantity > 0 THEN ROUND(
              ((COALESCE(cost, v_item.unit_cost) * stock) + (v_item.unit_cost * v_item.quantity))
              / (stock + v_item.quantity), 2)
            ELSE v_item.unit_cost END,
          updated_at = now()
        WHERE id = v_item.product_id;
    END LOOP;
    UPDATE purchase_orders SET status = 'received', received_at = now() WHERE id = p_order_id;
END;
$$;
