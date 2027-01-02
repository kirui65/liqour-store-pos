export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export interface Database {
  public: {
    Tables: {
      scale_counters: {
        Row: { id: string; business_id: string; counter_name: string; model_key: string; model_name: string; settings: Json; enabled: boolean; version: number; verified_at: string | null; verified_by: string | null; installation_check: Json | null; updated_at: string }
        Insert: never
        Update: never
        Relationships: []
      }
      scale_counter_audit: {
        Row: { id: number; business_id: string; counter_id: string; actor_id: string; action: string; version: number; details: Json; created_at: string }
        Insert: never
        Update: never
        Relationships: []
      }
      businesses: {
        Row: {
          is_demo: boolean
          business_type: string
          billing_exempt: boolean
          created_at: string
          id: string
          name: string
          onboarding_fee_paid_at: string | null
          onboarding_fee_waived_at: string | null
          slug: string
          status: string
          subscription_expires_at: string | null
          updated_at: string
        }
        Insert: {
          is_demo?: boolean
          business_type?: string
          billing_exempt?: boolean
          created_at?: string
          id?: string
          name: string
          onboarding_fee_paid_at?: string | null
          onboarding_fee_waived_at?: string | null
          slug: string
          status?: string
          subscription_expires_at?: string | null
          updated_at?: string
        }
        Update: {
          is_demo?: boolean
          business_type?: string
          billing_exempt?: boolean
          created_at?: string
          id?: string
          name?: string
          onboarding_fee_paid_at?: string | null
          onboarding_fee_waived_at?: string | null
          slug?: string
          status?: string
          subscription_expires_at?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      business_billing_payments: {
        Row: {
          amount_kes: number
          business_id: string
          created_at: string
          fee_type: string
          id: string
          lipwa_payment_attempt_id: string | null
          mpesa_receipt: string | null
          payment_method: string
          payment_reference: string | null
          manual_request_id: string | null
          manual_fee_type: string | null
          note: string | null
          paid_at: string
          recorded_by: string
        }
        Insert: {
          amount_kes: number
          business_id: string
          created_at?: string
          fee_type: string
          id?: string
          lipwa_payment_attempt_id?: string | null
          mpesa_receipt?: string | null
          payment_method?: string
          payment_reference?: string | null
          manual_request_id?: string | null
          manual_fee_type?: string | null
          note?: string | null
          paid_at?: string
          recorded_by: string
        }
        Update: {
          amount_kes?: number
          business_id?: string
          created_at?: string
          fee_type?: string
          id?: string
          lipwa_payment_attempt_id?: string | null
          mpesa_receipt?: string | null
          payment_method?: string
          payment_reference?: string | null
          manual_request_id?: string | null
          manual_fee_type?: string | null
          note?: string | null
          paid_at?: string
          recorded_by?: string
        }
        Relationships: []
      }
      business_memberships: {
        Row: {
          active: boolean
          business_id: string
          created_at: string
          id: string
          role: string
          updated_at: string
          user_id: string
        }
        Insert: {
          active?: boolean
          business_id: string
          created_at?: string
          id?: string
          role: string
          updated_at?: string
          user_id: string
        }
        Update: {
          active?: boolean
          business_id?: string
          created_at?: string
          id?: string
          role?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      business_documents: {
        Row: {
          business_id: string
          created_at: string
          created_by: string
          currency: string
          customer_email: string | null
          customer_id: string | null
          customer_name: string
          customer_phone: string | null
          document_number: string
          document_type: string
          due_date: string | null
          id: string
          issue_date: string
          line_items: Json
          notes: string | null
          status: string
          subtotal: number
          tax_amount: number
          total: number
          updated_at: string
          valid_until: string | null
        }
        Insert: {
          business_id?: string
          created_at?: string
          created_by?: string
          currency?: string
          customer_email?: string | null
          customer_id?: string | null
          customer_name: string
          customer_phone?: string | null
          document_number: string
          document_type: string
          due_date?: string | null
          id?: string
          issue_date?: string
          line_items: Json
          notes?: string | null
          status?: string
          subtotal: number
          tax_amount?: number
          total: number
          updated_at?: string
          valid_until?: string | null
        }
        Update: {
          business_id?: string
          created_at?: string
          created_by?: string
          currency?: string
          customer_email?: string | null
          customer_id?: string | null
          customer_name?: string
          customer_phone?: string | null
          document_number?: string
          document_type?: string
          due_date?: string | null
          id?: string
          issue_date?: string
          line_items?: Json
          notes?: string | null
          status?: string
          subtotal?: number
          tax_amount?: number
          total?: number
          updated_at?: string
          valid_until?: string | null
        }
        Relationships: []
      }
      app_settings: {
        Row: {
          business_id: string
          auto_backup: boolean | null
          created_at: string | null
          currency: string | null
          id: string
          interface_mode: string | null
          invoice_counter: number | null
          invoice_prefix: string | null
          receipt_printer: boolean | null
          store_address: string | null
          store_email: string | null
          store_logo: string | null
          store_name: string | null
          store_phone: string | null
          tax_rate: number | null
          theme: string | null
          updated_at: string | null
        }
        Insert: {
          auto_backup?: boolean | null
          created_at?: string | null
          currency?: string | null
          id?: string
          interface_mode?: string | null
          invoice_counter?: number | null
          invoice_prefix?: string | null
          receipt_printer?: boolean | null
          store_address?: string | null
          store_email?: string | null
          store_logo?: string | null
          store_name?: string | null
          store_phone?: string | null
          tax_rate?: number | null
          theme?: string | null
          updated_at?: string | null
        }
        Update: {
          auto_backup?: boolean | null
          created_at?: string | null
          currency?: string | null
          id?: string
          interface_mode?: string | null
          invoice_counter?: number | null
          invoice_prefix?: string | null
          receipt_printer?: boolean | null
          store_address?: string | null
          store_email?: string | null
          store_logo?: string | null
          store_name?: string | null
          store_phone?: string | null
          tax_rate?: number | null
          theme?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      categories: {
        Row: {
          active: boolean | null
          created_at: string | null
          description: string | null
          id: string
          name: string
          updated_at: string | null
        }
        Insert: {
          active?: boolean | null
          created_at?: string | null
          description?: string | null
          id?: string
          name: string
          updated_at?: string | null
        }
        Update: {
          active?: boolean | null
          created_at?: string | null
          description?: string | null
          id?: string
          name?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      customers: {
        Row: {
          address: string | null
          created_at: string | null
          credit_limit: number | null
          credit_used: number | null
          email: string | null
          id: string
          last_purchase: string | null
          name: string
          phone: string | null
          price_tier: string | null
          total_purchases: number | null
          updated_at: string | null
        }
        Insert: {
          address?: string | null
          created_at?: string | null
          credit_limit?: number | null
          credit_used?: number | null
          email?: string | null
          id?: string
          last_purchase?: string | null
          name: string
          phone?: string | null
          price_tier?: string | null
          total_purchases?: number | null
          updated_at?: string | null
        }
        Update: {
          address?: string | null
          created_at?: string | null
          credit_limit?: number | null
          credit_used?: number | null
          email?: string | null
          id?: string
          last_purchase?: string | null
          name?: string
          phone?: string | null
          price_tier?: string | null
          total_purchases?: number | null
          updated_at?: string | null
        }
        Relationships: []
      }
      discounts: {
        Row: {
          active: boolean | null
          conditions: Json | null
          created_at: string | null
          description: string | null
          free_gift_products: string[] | null
          id: string
          max_discount: number | null
          min_amount: number | null
          name: string
          type: string
          updated_at: string | null
          valid_days: number[] | null
          valid_from: string
          valid_to: string
          value: number | null
        }
        Insert: {
          active?: boolean | null
          conditions?: Json | null
          created_at?: string | null
          description?: string | null
          free_gift_products?: string[] | null
          id?: string
          max_discount?: number | null
          min_amount?: number | null
          name: string
          type: string
          updated_at?: string | null
          valid_days?: number[] | null
          valid_from: string
          valid_to: string
          value?: number | null
        }
        Update: {
          active?: boolean | null
          conditions?: Json | null
          created_at?: string | null
          description?: string | null
          free_gift_products?: string[] | null
          id?: string
          max_discount?: number | null
          min_amount?: number | null
          name?: string
          type?: string
          updated_at?: string | null
          valid_days?: number[] | null
          valid_from?: string
          valid_to?: string
          value?: number | null
        }
        Relationships: []
      }
      product_batches: {
        Row: {
          batch_number: string
          cost_price: number | null
          created_at: string | null
          expiry_date: string | null
          id: string
          manufacturing_date: string | null
          product_id: string | null
          quantity: number | null
          supplier_info: string | null
          updated_at: string | null
        }
        Insert: {
          batch_number: string
          cost_price?: number | null
          created_at?: string | null
          expiry_date?: string | null
          id?: string
          manufacturing_date?: string | null
          product_id?: string | null
          quantity?: number | null
          supplier_info?: string | null
          updated_at?: string | null
        }
        Update: {
          batch_number?: string
          cost_price?: number | null
          created_at?: string | null
          expiry_date?: string | null
          id?: string
          manufacturing_date?: string | null
          product_id?: string | null
          quantity?: number | null
          supplier_info?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "product_batches_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          }
        ]
      }
      products: {
        Row: {
          business_details: Json
          active: boolean | null
          abv: number | null
          age_restricted: boolean | null
          barcode: string | null
          brand: string | null
          category: string
          cost: number | null
          created_at: string | null
          description: string | null
          id: string
          image: string | null
          is_weight_based: boolean | null
          min_stock: number | null
          name: string
          price: number | null
          price_per_unit: number | null
          sku: string
          stock: number | null
          taxable: boolean | null
          track_inventory: boolean | null
          unit: string | null
          volume_ml: number | null
          updated_at: string | null
        }
        Insert: {
          business_details?: Json
          active?: boolean | null
          abv?: number | null
          age_restricted?: boolean | null
          barcode?: string | null
          brand?: string | null
          category: string
          cost?: number | null
          created_at?: string | null
          description?: string | null
          id?: string
          image?: string | null
          is_weight_based?: boolean | null
          min_stock?: number | null
          name: string
          price?: number | null
          price_per_unit?: number | null
          sku: string
          stock?: number | null
          taxable?: boolean | null
          track_inventory?: boolean | null
          unit?: string | null
          volume_ml?: number | null
          updated_at?: string | null
        }
        Update: {
          business_details?: Json
          active?: boolean | null
          abv?: number | null
          age_restricted?: boolean | null
          barcode?: string | null
          brand?: string | null
          category?: string
          cost?: number | null
          created_at?: string | null
          description?: string | null
          id?: string
          image?: string | null
          is_weight_based?: boolean | null
          min_stock?: number | null
          name?: string
          price?: number | null
          price_per_unit?: number | null
          sku?: string
          stock?: number | null
          taxable?: boolean | null
          track_inventory?: boolean | null
          unit?: string | null
          volume_ml?: number | null
          updated_at?: string | null
        }
        Relationships: []
      }
      sales: {
        Row: {
          applied_discounts: Json | null
          age_verified: boolean | null
          card_details: Json | null
          cashier: string | null
          cashier_id: string | null
          created_at: string | null
          customer_id: string | null
          customer_name: string | null
          discount_amount: number | null
          free_gifts: Json | null
          id: string
          invoice_number: string
          items: Json
          lipwa_payment_attempt_id: string | null
          notes: string | null
          payment_method: string | null
          receipt_number: string | null
          status: string | null
          shift_id: string | null
          subtotal: number | null
          table_name: string | null
          tax_amount: number | null
          total: number | null
          updated_at: string | null
        }
        Insert: {
          applied_discounts?: Json | null
          age_verified?: boolean | null
          card_details?: Json | null
          cashier?: string | null
          cashier_id?: string | null
          created_at?: string | null
          customer_id?: string | null
          customer_name?: string | null
          discount_amount?: number | null
          free_gifts?: Json | null
          id?: string
          invoice_number: string
          items: Json
          lipwa_payment_attempt_id?: string | null
          notes?: string | null
          payment_method?: string | null
          receipt_number?: string | null
          status?: string | null
          shift_id?: string | null
          subtotal?: number | null
          table_name?: string | null
          tax_amount?: number | null
          total?: number | null
          updated_at?: string | null
        }
        Update: {
          applied_discounts?: Json | null
          age_verified?: boolean | null
          card_details?: Json | null
          cashier?: string | null
          cashier_id?: string | null
          created_at?: string | null
          customer_id?: string | null
          customer_name?: string | null
          discount_amount?: number | null
          free_gifts?: Json | null
          id?: string
          invoice_number?: string
          items?: Json
          lipwa_payment_attempt_id?: string | null
          notes?: string | null
          payment_method?: string | null
          receipt_number?: string | null
          status?: string | null
          shift_id?: string | null
          subtotal?: number | null
          table_name?: string | null
          tax_amount?: number | null
          total?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sales_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "cashier_shifts"
            referencedColumns: ["id"]
          }
        ]
      }
      sales_tabs: {
        Row: {
          cart: Json | null
          created_at: string | null
          id: string
          name: string
          selected_customer_id: string | null
          updated_at: string | null
          user_id: string | null
        }
        Insert: {
          cart?: Json | null
          created_at?: string | null
          id?: string
          name: string
          selected_customer_id?: string | null
          updated_at?: string | null
          user_id?: string | null
        }
        Update: {
          cart?: Json | null
          created_at?: string | null
          id?: string
          name?: string
          selected_customer_id?: string | null
          updated_at?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sales_tabs_selected_customer_id_fkey"
            columns: ["selected_customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_tabs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          }
        ]
      }
      suppliers: {
        Row: {
          address: string | null
          created_at: string | null
          email: string | null
          id: string
          name: string
          payment_terms: string | null
          phone: string | null
          rating: number | null
          updated_at: string | null
        }
        Insert: {
          address?: string | null
          created_at?: string | null
          email?: string | null
          id?: string
          name: string
          payment_terms?: string | null
          phone?: string | null
          rating?: number | null
          updated_at?: string | null
        }
        Update: {
          address?: string | null
          created_at?: string | null
          email?: string | null
          id?: string
          name?: string
          payment_terms?: string | null
          phone?: string | null
          rating?: number | null
          updated_at?: string | null
        }
        Relationships: []
      }
      cashier_shifts: {
        Row: {
          cashier_name: string
          cash_in: number
          cash_out: number
          cash_sales: number
          closed_at: string | null
          closed_by: string | null
          counted_cash: number | null
          created_at: string
          expected_cash: number
          id: string
          opened_at: string
          opening_float: number
          status: string
          user_id: string
          variance: number | null
        }
        Insert: {
          cashier_name: string
          cash_in?: number
          cash_out?: number
          cash_sales?: number
          closed_at?: string | null
          closed_by?: string | null
          counted_cash?: number | null
          created_at?: string
          expected_cash?: number
          id?: string
          opened_at?: string
          opening_float?: number
          status?: string
          user_id: string
          variance?: number | null
        }
        Update: {
          cashier_name?: string
          cash_in?: number
          cash_out?: number
          cash_sales?: number
          closed_at?: string | null
          closed_by?: string | null
          counted_cash?: number | null
          created_at?: string
          expected_cash?: number
          id?: string
          opened_at?: string
          opening_float?: number
          status?: string
          user_id?: string
          variance?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "cashier_shifts_closed_by_fkey"
            columns: ["closed_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cashier_shifts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          }
        ]
      }
      shift_cash_movements: {
        Row: {
          amount: number
          created_at: string
          id: string
          movement_type: string
          reason: string
          shift_id: string
          user_id: string
        }
        Insert: {
          amount: number
          created_at?: string
          id?: string
          movement_type: string
          reason: string
          shift_id: string
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          movement_type?: string
          reason?: string
          shift_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shift_cash_movements_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "cashier_shifts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_cash_movements_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          }
        ]
      }
      purchase_orders: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          notes: string | null
          order_number: string
          received_at: string | null
          status: string
          supplier_id: string
          total_cost: number
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          order_number?: string
          received_at?: string | null
          status?: string
          supplier_id: string
          total_cost?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          order_number?: string
          received_at?: string | null
          status?: string
          supplier_id?: string
          total_cost?: number
        }
        Relationships: [
          {
            foreignKeyName: "purchase_orders_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          }
        ]
      }
      purchase_order_items: {
        Row: {
          created_at: string
          id: string
          line_total: number
          product_id: string
          purchase_order_id: string
          quantity: number
          unit_cost: number
        }
        Insert: {
          created_at?: string
          id?: string
          line_total: number
          product_id: string
          purchase_order_id: string
          quantity: number
          unit_cost: number
        }
        Update: {
          created_at?: string
          id?: string
          line_total?: number
          product_id?: string
          purchase_order_id?: string
          quantity?: number
          unit_cost?: number
        }
        Relationships: [
          {
            foreignKeyName: "purchase_order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_order_items_purchase_order_id_fkey"
            columns: ["purchase_order_id"]
            isOneToOne: false
            referencedRelation: "purchase_orders"
            referencedColumns: ["id"]
          }
        ]
      }
      inventory_movements: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          movement_type: string
          notes: string | null
          product_id: string
          purchase_order_id: string | null
          quantity_delta: number
          unit_cost: number | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          movement_type: string
          notes?: string | null
          product_id: string
          purchase_order_id?: string | null
          quantity_delta: number
          unit_cost?: number | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          movement_type?: string
          notes?: string | null
          product_id?: string
          purchase_order_id?: string | null
          quantity_delta?: number
          unit_cost?: number | null
        }
        Relationships: []
      }
      stock_incidents: {
        Row: {
          batch_id: string | null
          batch_number: string | null
          business_id: string
          cost_price: number
          created_at: string
          id: string
          inventory_movement_id: string | null
          notes: string | null
          product_id: string
          product_name: string
          product_sku: string
          quantity: number
          reason: string
          reported_by: string
          reported_by_name: string
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          unit: string
          updated_at: string
        }
        Insert: {
          batch_id?: string | null
          batch_number?: string | null
          business_id?: string
          cost_price?: number
          created_at?: string
          id?: string
          inventory_movement_id?: string | null
          notes?: string | null
          product_id: string
          product_name?: string
          product_sku?: string
          quantity: number
          reason: string
          reported_by?: string
          reported_by_name?: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          unit?: string
          updated_at?: string
        }
        Update: {
          batch_id?: string | null
          batch_number?: string | null
          business_id?: string
          cost_price?: number
          created_at?: string
          id?: string
          inventory_movement_id?: string | null
          notes?: string | null
          product_id?: string
          product_name?: string
          product_sku?: string
          quantity?: number
          reason?: string
          reported_by?: string
          reported_by_name?: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          unit?: string
          updated_at?: string
        }
        Relationships: []
      }
      users: {
        Row: {
          is_demo: boolean
          active: boolean | null
          avatar: string | null
          created_at: string | null
          email: string | null
          id: string
          is_platform_owner: boolean
          last_login: string | null
          name: string
          phone: string | null
          permissions: string[] | null
          role: string | null
          updated_at: string | null
          username: string
        }
        Insert: {
          is_demo?: boolean
          active?: boolean | null
          avatar?: string | null
          created_at?: string | null
          email?: string | null
          id: string
          is_platform_owner?: boolean
          last_login?: string | null
          name: string
          phone?: string | null
          permissions?: string[] | null
          role?: string | null
          updated_at?: string | null
          username: string
        }
        Update: {
          is_demo?: boolean
          active?: boolean | null
          avatar?: string | null
          created_at?: string | null
          email?: string | null
          id?: string
          is_platform_owner?: boolean
          last_login?: string | null
          name?: string
          phone?: string | null
          permissions?: string[] | null
          role?: string | null
          updated_at?: string | null
          username?: string
        }
        Relationships: [
          {
            foreignKeyName: "users_id_fkey"
            columns: ["id"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["id"]
          }
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      manage_demo_entity: { Args: { p_kind: string; p_id: string; p_action: string; p_confirmation?: string }; Returns: undefined }
      save_scale_counter: { Args: { p_details: Json; p_id?: string; p_version?: number }; Returns: Json }
      check_scale_installation: { Args: { p_id: string; p_version: number; p_check: Json }; Returns: Json }
      lease_scale_counter: { Args: { p_id: string; p_version: number; p_token: string; p_release?: boolean }; Returns: boolean }
      save_product: {
        Args: { p_product: Json; p_product_id?: string; p_batches?: Json }
        Returns: string
      }
      generate_invoice_number: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      generate_business_document_number: {
        Args: { p_document_type: string }
        Returns: string
      }
      close_cashier_shift: {
        Args: { p_counted_cash: number; p_shift_id: string }
        Returns: undefined
      }
      spotcheck_start: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      spotcheck_get_today: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      spotcheck_submit: {
        Args: { p_counts: Json; p_spotcheck_id: string }
        Returns: Json
      }
      spotcheck_reconcile_receipt: {
        Args: { p_receipt_number: string; p_spotcheck_id: string }
        Returns: Json
      }
      spotcheck_list: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      spotcheck_approve_excess: {
        Args: { p_spotcheck_id: string }
        Returns: Json
      }
      spotcheck_reset: {
        Args: { p_spotcheck_id: string }
        Returns: Json
      }
      receive_purchase_order: {
        Args: { p_order_id: string }
        Returns: undefined
      }
      resolve_stock_incident: {
        Args: { p_approve: boolean; p_incident_id: string; p_review_note?: string | null }
        Returns: Json
      }
      record_business_payment: {
        Args: {
          p_business_id: string
          p_fee_type: string
          p_mpesa_receipt: string
          p_note?: string | null
          p_recorded_by: string
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}
