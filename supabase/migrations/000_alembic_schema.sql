BEGIN;

CREATE TABLE alembic_version (
    version_num VARCHAR(32) NOT NULL, 
    CONSTRAINT alembic_version_pkc PRIMARY KEY (version_num)
);

-- Running upgrade  -> 0001_initial_optivision

CREATE TABLE stores (
    id VARCHAR(36) NOT NULL, 
    code VARCHAR(32) NOT NULL, 
    name VARCHAR(160) NOT NULL, 
    address TEXT, 
    city VARCHAR(80), 
    state VARCHAR(80), 
    state_code VARCHAR(10), 
    pincode VARCHAR(16), 
    phone VARCHAR(32), 
    email VARCHAR(160), 
    gstin VARCHAR(20), 
    currency VARCHAR(8) NOT NULL, 
    timezone VARCHAR(64) NOT NULL, 
    is_active BOOLEAN NOT NULL, 
    is_primary BOOLEAN NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    UNIQUE (code)
);

CREATE TABLE roles (
    id VARCHAR(36) NOT NULL, 
    name VARCHAR(50) NOT NULL, 
    description TEXT, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    UNIQUE (name)
);

CREATE TABLE permissions (
    id VARCHAR(36) NOT NULL, 
    code VARCHAR(80) NOT NULL, 
    module VARCHAR(50) NOT NULL, 
    description TEXT, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    UNIQUE (code)
);

CREATE TABLE store_settings (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    logo_url TEXT, 
    invoice_prefix VARCHAR(16) NOT NULL, 
    order_prefix VARCHAR(16) NOT NULL, 
    quotation_prefix VARCHAR(16) NOT NULL, 
    po_prefix VARCHAR(16) NOT NULL, 
    receipt_footer TEXT, 
    thermal_width_mm INTEGER NOT NULL, 
    low_stock_threshold_default INTEGER NOT NULL, 
    allow_negative_stock_override BOOLEAN NOT NULL, 
    require_qc_before_delivery BOOLEAN NOT NULL, 
    require_full_payment_before_delivery BOOLEAN NOT NULL, 
    enable_loyalty BOOLEAN NOT NULL, 
    loyalty_earn_per_100_inr NUMERIC(10, 2) NOT NULL, 
    loyalty_point_value_inr NUMERIC(10, 2) NOT NULL, 
    reminder_interval_days INTEGER NOT NULL, 
    eye_checkup_recall_months INTEGER NOT NULL, 
    daily_report_hour INTEGER NOT NULL, 
    accepted_payment_methods_json TEXT NOT NULL, 
    operational_rules_json TEXT NOT NULL, 
    backup_schedule_cron VARCHAR(64) NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    UNIQUE (store_id), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE
);

CREATE TABLE tax_categories (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    code VARCHAR(32) NOT NULL, 
    name VARCHAR(80) NOT NULL, 
    hsn_sac VARCHAR(16), 
    gst_rate NUMERIC(5, 2) NOT NULL, 
    is_default BOOLEAN NOT NULL, 
    is_active BOOLEAN NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT uq_tax_store_code UNIQUE (store_id, code), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE
);

CREATE TABLE role_permissions (
    id VARCHAR(36) NOT NULL, 
    role_id VARCHAR(36) NOT NULL, 
    permission_id VARCHAR(36) NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT uq_role_permission UNIQUE (role_id, permission_id), 
    FOREIGN KEY(role_id) REFERENCES roles (id) ON DELETE CASCADE, 
    FOREIGN KEY(permission_id) REFERENCES permissions (id) ON DELETE CASCADE
);

CREATE TABLE users (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    employee_code VARCHAR(32) NOT NULL, 
    full_name VARCHAR(120) NOT NULL, 
    email VARCHAR(160) NOT NULL, 
    phone VARCHAR(32), 
    password_hash VARCHAR(255) NOT NULL, 
    designation VARCHAR(80), 
    is_active BOOLEAN NOT NULL, 
    is_demo BOOLEAN NOT NULL, 
    last_login_at TIMESTAMP WITH TIME ZONE, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    UNIQUE (employee_code), 
    UNIQUE (email)
);

CREATE INDEX ix_users_store_email ON users (store_id, email);

CREATE TABLE sequence_counters (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    doc_type VARCHAR(32) NOT NULL, 
    period_key VARCHAR(16) NOT NULL, 
    last_value INTEGER NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT uq_seq_store_type_period UNIQUE (store_id, doc_type, period_key), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE
);

CREATE TABLE coupons (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    code VARCHAR(32) NOT NULL, 
    description TEXT, 
    discount_type VARCHAR(16) NOT NULL, 
    discount_value NUMERIC(12, 2) NOT NULL, 
    min_order_amount NUMERIC(14, 2) NOT NULL, 
    max_discount_amount NUMERIC(14, 2), 
    valid_from DATE, 
    valid_to DATE, 
    usage_limit INTEGER, 
    times_used INTEGER NOT NULL, 
    is_active BOOLEAN NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT uq_coupon_store_code UNIQUE (store_id, code), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE
);

CREATE TABLE product_categories (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    code VARCHAR(40) NOT NULL, 
    name VARCHAR(100) NOT NULL, 
    description TEXT, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT uq_pcat_store_code UNIQUE (store_id, code), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE
);

CREATE TABLE brands (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    name VARCHAR(100) NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT uq_brand_store_name UNIQUE (store_id, name), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE
);

CREATE TABLE suppliers (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    supplier_code VARCHAR(32) NOT NULL, 
    company_name VARCHAR(160) NOT NULL, 
    contact_person VARCHAR(120), 
    phone VARCHAR(32) NOT NULL, 
    email VARCHAR(160), 
    address TEXT, 
    gstin VARCHAR(20), 
    payment_terms VARCHAR(80), 
    is_laboratory BOOLEAN NOT NULL, 
    outstanding_balance NUMERIC(14, 2) NOT NULL, 
    is_active BOOLEAN NOT NULL, 
    is_demo BOOLEAN NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT uq_supplier_store_code UNIQUE (store_id, supplier_code), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE
);

CREATE TABLE expense_categories (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    name VARCHAR(80) NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT uq_expcat_store_name UNIQUE (store_id, name), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE
);

CREATE TABLE communication_templates (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    code VARCHAR(64) NOT NULL, 
    name VARCHAR(120) NOT NULL, 
    channel VARCHAR(24) NOT NULL, 
    whatsapp_template_name VARCHAR(120), 
    subject VARCHAR(180), 
    body TEXT NOT NULL, 
    is_active BOOLEAN NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT uq_comm_tpl_store_code UNIQUE (store_id, code), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE
);

CREATE TABLE automation_events (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    workflow_code VARCHAR(64) NOT NULL, 
    event_name VARCHAR(80) NOT NULL, 
    idempotency_key VARCHAR(160) NOT NULL, 
    payload_json TEXT NOT NULL, 
    occurred_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT uq_auto_event_idempotency UNIQUE (store_id, idempotency_key), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE
);

CREATE TABLE user_roles (
    id VARCHAR(36) NOT NULL, 
    user_id VARCHAR(36) NOT NULL, 
    role_id VARCHAR(36) NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT uq_user_role UNIQUE (user_id, role_id), 
    FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE, 
    FOREIGN KEY(role_id) REFERENCES roles (id) ON DELETE CASCADE
);

CREATE TABLE password_reset_tokens (
    id VARCHAR(36) NOT NULL, 
    user_id VARCHAR(36) NOT NULL, 
    token_hash VARCHAR(128) NOT NULL, 
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    used_at TIMESTAMP WITH TIME ZONE, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE, 
    UNIQUE (token_hash)
);

CREATE TABLE staff_attendance (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    user_id VARCHAR(36) NOT NULL, 
    attendance_date DATE NOT NULL, 
    status VARCHAR(24) NOT NULL, 
    check_in_at TIMESTAMP WITH TIME ZONE, 
    check_out_at TIMESTAMP WITH TIME ZONE, 
    notes TEXT, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT uq_user_attendance_date UNIQUE (user_id, attendance_date), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE TABLE staff_leaves (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    user_id VARCHAR(36) NOT NULL, 
    leave_type VARCHAR(32) NOT NULL, 
    start_date DATE NOT NULL, 
    end_date DATE NOT NULL, 
    reason TEXT, 
    status VARCHAR(24) NOT NULL, 
    approved_by VARCHAR(36), 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE, 
    FOREIGN KEY(approved_by) REFERENCES users (id)
);

CREATE TABLE notifications (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    target_user_id VARCHAR(36), 
    target_role VARCHAR(50), 
    title VARCHAR(160) NOT NULL, 
    message TEXT NOT NULL, 
    severity VARCHAR(24) NOT NULL, 
    entity_type VARCHAR(50), 
    entity_id VARCHAR(36), 
    is_read BOOLEAN NOT NULL, 
    read_at TIMESTAMP WITH TIME ZONE, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(target_user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX ix_notifications_store_read ON notifications (store_id, is_read);

CREATE TABLE audit_logs (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    user_id VARCHAR(36), 
    action VARCHAR(80) NOT NULL, 
    entity_type VARCHAR(80) NOT NULL, 
    entity_id VARCHAR(64), 
    details_json TEXT NOT NULL, 
    ip_address VARCHAR(64), 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE SET NULL
);

CREATE INDEX ix_audit_store_created ON audit_logs (store_id, created_at);

CREATE TABLE customers (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    customer_code VARCHAR(32) NOT NULL, 
    full_name VARCHAR(160) NOT NULL, 
    mobile VARCHAR(20) NOT NULL, 
    email VARCHAR(160), 
    date_of_birth DATE, 
    gender VARCHAR(24), 
    address TEXT, 
    city VARCHAR(80), 
    state VARCHAR(80), 
    category VARCHAR(32) NOT NULL, 
    notes TEXT, 
    whatsapp_opt_in BOOLEAN NOT NULL, 
    email_opt_in BOOLEAN NOT NULL, 
    sms_opt_in BOOLEAN NOT NULL, 
    consent_notice_accepted_at TIMESTAMP WITH TIME ZONE, 
    referred_by_customer_id VARCHAR(36), 
    referral_code VARCHAR(32) NOT NULL, 
    registered_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    created_by VARCHAR(36), 
    is_active BOOLEAN NOT NULL, 
    is_demo BOOLEAN NOT NULL, 
    deleted_at TIMESTAMP WITH TIME ZONE, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT uq_customer_store_code UNIQUE (store_id, customer_code), 
    CONSTRAINT uq_customer_store_mobile UNIQUE (store_id, mobile), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(referred_by_customer_id) REFERENCES customers (id) ON DELETE SET NULL, 
    UNIQUE (referral_code), 
    FOREIGN KEY(created_by) REFERENCES users (id) ON DELETE SET NULL
);

CREATE INDEX ix_customers_store_name ON customers (store_id, full_name);

CREATE TABLE campaigns (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    name VARCHAR(160) NOT NULL, 
    segment_filter VARCHAR(64) NOT NULL, 
    channel VARCHAR(32) NOT NULL, 
    template_code VARCHAR(64), 
    message_body TEXT NOT NULL, 
    status VARCHAR(24) NOT NULL, 
    target_count INTEGER NOT NULL, 
    sent_count INTEGER NOT NULL, 
    failed_count INTEGER NOT NULL, 
    created_by VARCHAR(36), 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(created_by) REFERENCES users (id) ON DELETE SET NULL
);

CREATE TABLE products (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    sku VARCHAR(64) NOT NULL, 
    barcode VARCHAR(64), 
    name VARCHAR(180) NOT NULL, 
    category_id VARCHAR(36), 
    brand_id VARCHAR(36), 
    tax_category_id VARCHAR(36), 
    supplier_id VARCHAR(36), 
    model_number VARCHAR(80), 
    color VARCHAR(60), 
    size VARCHAR(40), 
    material VARCHAR(60), 
    purchase_price NUMERIC(14, 2) NOT NULL, 
    selling_price NUMERIC(14, 2) NOT NULL, 
    min_stock INTEGER NOT NULL, 
    image_url TEXT, 
    description TEXT, 
    is_active BOOLEAN NOT NULL, 
    is_demo BOOLEAN NOT NULL, 
    archived_at TIMESTAMP WITH TIME ZONE, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT uq_product_store_sku UNIQUE (store_id, sku), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(category_id) REFERENCES product_categories (id) ON DELETE SET NULL, 
    FOREIGN KEY(brand_id) REFERENCES brands (id) ON DELETE SET NULL, 
    FOREIGN KEY(tax_category_id) REFERENCES tax_categories (id) ON DELETE SET NULL, 
    FOREIGN KEY(supplier_id) REFERENCES suppliers (id) ON DELETE SET NULL
);

CREATE INDEX ix_products_store_name ON products (store_id, name);

CREATE INDEX ix_products_store_barcode ON products (store_id, barcode);

CREATE TABLE purchase_orders (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    po_number VARCHAR(32) NOT NULL, 
    supplier_id VARCHAR(36) NOT NULL, 
    status VARCHAR(32) NOT NULL, 
    order_date DATE NOT NULL, 
    expected_date DATE, 
    subtotal NUMERIC(14, 2) NOT NULL, 
    tax_amount NUMERIC(14, 2) NOT NULL, 
    total_amount NUMERIC(14, 2) NOT NULL, 
    notes TEXT, 
    created_by VARCHAR(36), 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT uq_po_store_number UNIQUE (store_id, po_number), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(supplier_id) REFERENCES suppliers (id) ON DELETE RESTRICT, 
    FOREIGN KEY(created_by) REFERENCES users (id) ON DELETE SET NULL
);

CREATE TABLE expenses (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    category_id VARCHAR(36), 
    entry_type VARCHAR(16) NOT NULL, 
    title VARCHAR(160) NOT NULL, 
    amount NUMERIC(14, 2) NOT NULL, 
    payment_method VARCHAR(24) NOT NULL, 
    expense_date DATE NOT NULL, 
    reference_no VARCHAR(80), 
    notes TEXT, 
    recorded_by VARCHAR(36), 
    is_demo BOOLEAN NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(category_id) REFERENCES expense_categories (id) ON DELETE SET NULL, 
    FOREIGN KEY(recorded_by) REFERENCES users (id) ON DELETE SET NULL
);

CREATE TABLE daily_cash_closings (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    closing_date DATE NOT NULL, 
    opening_cash NUMERIC(14, 2) NOT NULL, 
    cash_collections NUMERIC(14, 2) NOT NULL, 
    cash_expenses NUMERIC(14, 2) NOT NULL, 
    cash_refunds NUMERIC(14, 2) NOT NULL, 
    expected_closing_cash NUMERIC(14, 2) NOT NULL, 
    actual_counted_cash NUMERIC(14, 2) NOT NULL, 
    variance NUMERIC(14, 2) NOT NULL, 
    notes TEXT, 
    closed_by VARCHAR(36), 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT uq_cash_closing_date UNIQUE (store_id, closing_date), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(closed_by) REFERENCES users (id) ON DELETE SET NULL
);

CREATE TABLE automation_executions (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    event_id VARCHAR(36) NOT NULL, 
    workflow_code VARCHAR(64) NOT NULL, 
    status VARCHAR(24) NOT NULL, 
    attempts INTEGER NOT NULL, 
    n8n_dispatched BOOLEAN NOT NULL, 
    n8n_status_code INTEGER, 
    result_summary TEXT, 
    error_message TEXT, 
    started_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    finished_at TIMESTAMP WITH TIME ZONE, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(event_id) REFERENCES automation_events (id) ON DELETE CASCADE
);

CREATE INDEX ix_auto_exec_workflow_status ON automation_executions (store_id, workflow_code, status);

CREATE TABLE backup_runs (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    status VARCHAR(24) NOT NULL, 
    mechanism VARCHAR(40) NOT NULL, 
    file_path TEXT, 
    checksum_sha256 VARCHAR(64), 
    size_bytes INTEGER, 
    verified BOOLEAN NOT NULL, 
    error_message TEXT, 
    triggered_by VARCHAR(36), 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(triggered_by) REFERENCES users (id) ON DELETE SET NULL
);

CREATE TABLE customer_family_members (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    customer_id VARCHAR(36) NOT NULL, 
    full_name VARCHAR(160) NOT NULL, 
    relationship_type VARCHAR(40) NOT NULL, 
    mobile VARCHAR(20), 
    date_of_birth DATE, 
    gender VARCHAR(24), 
    notes TEXT, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(customer_id) REFERENCES customers (id) ON DELETE CASCADE
);

CREATE TABLE customer_followups (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    customer_id VARCHAR(36) NOT NULL, 
    assigned_user_id VARCHAR(36), 
    followup_type VARCHAR(40) NOT NULL, 
    due_date DATE NOT NULL, 
    status VARCHAR(24) NOT NULL, 
    notes TEXT, 
    completed_at TIMESTAMP WITH TIME ZONE, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(customer_id) REFERENCES customers (id) ON DELETE CASCADE, 
    FOREIGN KEY(assigned_user_id) REFERENCES users (id) ON DELETE SET NULL
);

CREATE TABLE loyalty_accounts (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    customer_id VARCHAR(36) NOT NULL, 
    points_balance NUMERIC(12, 2) NOT NULL, 
    lifetime_earned NUMERIC(12, 2) NOT NULL, 
    lifetime_redeemed NUMERIC(12, 2) NOT NULL, 
    tier VARCHAR(24) NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    UNIQUE (customer_id), 
    FOREIGN KEY(customer_id) REFERENCES customers (id) ON DELETE CASCADE
);

CREATE TABLE product_variants (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    product_id VARCHAR(36) NOT NULL, 
    variant_sku VARCHAR(64) NOT NULL, 
    barcode VARCHAR(64), 
    color VARCHAR(60), 
    size VARCHAR(40), 
    power_spec VARCHAR(60), 
    selling_price_override NUMERIC(14, 2), 
    is_active BOOLEAN NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT uq_variant_store_sku UNIQUE (store_id, variant_sku), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(product_id) REFERENCES products (id) ON DELETE CASCADE
);

CREATE TABLE inventory (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    product_id VARCHAR(36) NOT NULL, 
    quantity_on_hand INTEGER NOT NULL, 
    quantity_reserved INTEGER NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT uq_inventory_store_product UNIQUE (store_id, product_id), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(product_id) REFERENCES products (id) ON DELETE CASCADE
);

CREATE TABLE stock_movements (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    product_id VARCHAR(36) NOT NULL, 
    movement_type VARCHAR(32) NOT NULL, 
    previous_quantity INTEGER NOT NULL, 
    quantity_changed INTEGER NOT NULL, 
    new_quantity INTEGER NOT NULL, 
    reason VARCHAR(180) NOT NULL, 
    reference_type VARCHAR(40), 
    reference_id VARCHAR(36), 
    is_override BOOLEAN NOT NULL, 
    user_id VARCHAR(36), 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(product_id) REFERENCES products (id) ON DELETE CASCADE, 
    FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE SET NULL
);

CREATE INDEX ix_stock_movements_product ON stock_movements (store_id, product_id, created_at);

CREATE TABLE purchase_order_items (
    id VARCHAR(36) NOT NULL, 
    purchase_order_id VARCHAR(36) NOT NULL, 
    product_id VARCHAR(36) NOT NULL, 
    ordered_qty INTEGER NOT NULL, 
    received_qty INTEGER NOT NULL, 
    unit_cost NUMERIC(14, 2) NOT NULL, 
    tax_rate NUMERIC(5, 2) NOT NULL, 
    line_total NUMERIC(14, 2) NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(purchase_order_id) REFERENCES purchase_orders (id) ON DELETE CASCADE, 
    FOREIGN KEY(product_id) REFERENCES products (id) ON DELETE RESTRICT
);

CREATE TABLE goods_receipts (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    grn_number VARCHAR(32) NOT NULL, 
    purchase_order_id VARCHAR(36) NOT NULL, 
    supplier_id VARCHAR(36) NOT NULL, 
    idempotency_key VARCHAR(80), 
    received_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    quality_verified BOOLEAN NOT NULL, 
    quantity_verified BOOLEAN NOT NULL, 
    status VARCHAR(24) NOT NULL, 
    notes TEXT, 
    received_by VARCHAR(36), 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT uq_grn_store_number UNIQUE (store_id, grn_number), 
    CONSTRAINT uq_grn_idempotency UNIQUE (store_id, idempotency_key), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(purchase_order_id) REFERENCES purchase_orders (id) ON DELETE RESTRICT, 
    FOREIGN KEY(supplier_id) REFERENCES suppliers (id) ON DELETE RESTRICT, 
    FOREIGN KEY(received_by) REFERENCES users (id) ON DELETE SET NULL
);

CREATE TABLE purchase_returns (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    supplier_id VARCHAR(36) NOT NULL, 
    product_id VARCHAR(36) NOT NULL, 
    quantity INTEGER NOT NULL, 
    credit_amount NUMERIC(14, 2) NOT NULL, 
    reason TEXT NOT NULL, 
    created_by VARCHAR(36), 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(supplier_id) REFERENCES suppliers (id) ON DELETE RESTRICT, 
    FOREIGN KEY(product_id) REFERENCES products (id) ON DELETE RESTRICT, 
    FOREIGN KEY(created_by) REFERENCES users (id) ON DELETE SET NULL
);

CREATE TABLE communication_logs (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    customer_id VARCHAR(36), 
    template_code VARCHAR(64), 
    channel VARCHAR(24) NOT NULL, 
    recipient VARCHAR(120) NOT NULL, 
    rendered_message TEXT NOT NULL, 
    delivery_status VARCHAR(32) NOT NULL, 
    provider_message_id VARCHAR(120), 
    error_message TEXT, 
    retry_count INTEGER NOT NULL, 
    reference_type VARCHAR(40), 
    reference_id VARCHAR(36), 
    sent_at TIMESTAMP WITH TIME ZONE, 
    triggered_by VARCHAR(36), 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(customer_id) REFERENCES customers (id) ON DELETE SET NULL, 
    FOREIGN KEY(triggered_by) REFERENCES users (id) ON DELETE SET NULL
);

CREATE INDEX ix_comm_logs_store_status ON communication_logs (store_id, delivery_status);

CREATE TABLE prescriptions (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    customer_id VARCHAR(36) NOT NULL, 
    family_member_id VARCHAR(36), 
    prescription_code VARCHAR(32) NOT NULL, 
    current_version INTEGER NOT NULL, 
    latest_version_id VARCHAR(36), 
    prescribed_by_user_id VARCHAR(36), 
    prescribing_professional VARCHAR(120) NOT NULL, 
    examination_date DATE NOT NULL, 
    prescription_date DATE NOT NULL, 
    review_recommended_date DATE, 
    is_active BOOLEAN NOT NULL, 
    is_demo BOOLEAN NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(customer_id) REFERENCES customers (id) ON DELETE CASCADE, 
    FOREIGN KEY(family_member_id) REFERENCES customer_family_members (id) ON DELETE SET NULL, 
    UNIQUE (prescription_code), 
    FOREIGN KEY(prescribed_by_user_id) REFERENCES users (id) ON DELETE SET NULL
);

CREATE INDEX ix_prescriptions_customer ON prescriptions (store_id, customer_id);

CREATE TABLE loyalty_transactions (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    loyalty_account_id VARCHAR(36) NOT NULL, 
    customer_id VARCHAR(36) NOT NULL, 
    txn_type VARCHAR(24) NOT NULL, 
    points NUMERIC(12, 2) NOT NULL, 
    reference_type VARCHAR(40), 
    reference_id VARCHAR(36), 
    notes TEXT, 
    created_by VARCHAR(36), 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(loyalty_account_id) REFERENCES loyalty_accounts (id) ON DELETE CASCADE, 
    FOREIGN KEY(customer_id) REFERENCES customers (id) ON DELETE CASCADE, 
    FOREIGN KEY(created_by) REFERENCES users (id) ON DELETE SET NULL
);

CREATE TABLE goods_receipt_items (
    id VARCHAR(36) NOT NULL, 
    goods_receipt_id VARCHAR(36) NOT NULL, 
    po_item_id VARCHAR(36) NOT NULL, 
    product_id VARCHAR(36) NOT NULL, 
    accepted_qty INTEGER NOT NULL, 
    rejected_qty INTEGER NOT NULL, 
    unit_cost NUMERIC(14, 2) NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(goods_receipt_id) REFERENCES goods_receipts (id) ON DELETE CASCADE, 
    FOREIGN KEY(po_item_id) REFERENCES purchase_order_items (id) ON DELETE RESTRICT, 
    FOREIGN KEY(product_id) REFERENCES products (id) ON DELETE RESTRICT
);

CREATE TABLE supplier_invoices (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    supplier_id VARCHAR(36) NOT NULL, 
    goods_receipt_id VARCHAR(36), 
    invoice_number VARCHAR(64) NOT NULL, 
    invoice_date DATE NOT NULL, 
    due_date DATE, 
    total_amount NUMERIC(14, 2) NOT NULL, 
    paid_amount NUMERIC(14, 2) NOT NULL, 
    status VARCHAR(24) NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(supplier_id) REFERENCES suppliers (id) ON DELETE RESTRICT, 
    FOREIGN KEY(goods_receipt_id) REFERENCES goods_receipts (id) ON DELETE SET NULL
);

CREATE TABLE prescription_versions (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    prescription_id VARCHAR(36) NOT NULL, 
    version_number INTEGER NOT NULL, 
    od_sph NUMERIC(6, 2), 
    od_cyl NUMERIC(6, 2), 
    od_axis INTEGER, 
    od_add NUMERIC(6, 2), 
    od_prism NUMERIC(6, 2), 
    od_base VARCHAR(24), 
    os_sph NUMERIC(6, 2), 
    os_cyl NUMERIC(6, 2), 
    os_axis INTEGER, 
    os_add NUMERIC(6, 2), 
    os_prism NUMERIC(6, 2), 
    os_base VARCHAR(24), 
    monocular_pd_od NUMERIC(5, 2), 
    monocular_pd_os NUMERIC(5, 2), 
    binocular_pd NUMERIC(5, 2), 
    near_pd NUMERIC(5, 2), 
    distance_vision_od VARCHAR(24), 
    distance_vision_os VARCHAR(24), 
    near_vision_od VARCHAR(24), 
    near_vision_os VARCHAR(24), 
    examination_date DATE NOT NULL, 
    prescription_date DATE NOT NULL, 
    review_recommended_date DATE, 
    prescribing_professional VARCHAR(120) NOT NULL, 
    notes TEXT, 
    attachment_storage_key TEXT, 
    entered_by_user_id VARCHAR(36), 
    change_reason TEXT, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT uq_rx_version_num UNIQUE (prescription_id, version_number), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(prescription_id) REFERENCES prescriptions (id) ON DELETE CASCADE, 
    FOREIGN KEY(entered_by_user_id) REFERENCES users (id) ON DELETE SET NULL
);

CREATE TABLE supplier_payments (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    supplier_id VARCHAR(36) NOT NULL, 
    supplier_invoice_id VARCHAR(36), 
    amount NUMERIC(14, 2) NOT NULL, 
    payment_method VARCHAR(32) NOT NULL, 
    reference_no VARCHAR(80), 
    paid_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    recorded_by VARCHAR(36), 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(supplier_id) REFERENCES suppliers (id) ON DELETE RESTRICT, 
    FOREIGN KEY(supplier_invoice_id) REFERENCES supplier_invoices (id) ON DELETE SET NULL, 
    FOREIGN KEY(recorded_by) REFERENCES users (id) ON DELETE SET NULL
);

CREATE TABLE quotations (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    quotation_number VARCHAR(32) NOT NULL, 
    customer_id VARCHAR(36) NOT NULL, 
    prescription_id VARCHAR(36), 
    status VARCHAR(24) NOT NULL, 
    valid_until DATE, 
    subtotal NUMERIC(14, 2) NOT NULL, 
    discount_amount NUMERIC(14, 2) NOT NULL, 
    tax_amount NUMERIC(14, 2) NOT NULL, 
    total_amount NUMERIC(14, 2) NOT NULL, 
    notes TEXT, 
    created_by VARCHAR(36), 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT uq_quote_store_number UNIQUE (store_id, quotation_number), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(customer_id) REFERENCES customers (id) ON DELETE RESTRICT, 
    FOREIGN KEY(prescription_id) REFERENCES prescriptions (id) ON DELETE SET NULL, 
    FOREIGN KEY(created_by) REFERENCES users (id) ON DELETE SET NULL
);

CREATE TABLE quotation_items (
    id VARCHAR(36) NOT NULL, 
    quotation_id VARCHAR(36) NOT NULL, 
    product_id VARCHAR(36), 
    description VARCHAR(200) NOT NULL, 
    quantity INTEGER NOT NULL, 
    unit_price NUMERIC(14, 2) NOT NULL, 
    discount_amount NUMERIC(14, 2) NOT NULL, 
    tax_rate NUMERIC(5, 2) NOT NULL, 
    tax_amount NUMERIC(14, 2) NOT NULL, 
    line_total NUMERIC(14, 2) NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(quotation_id) REFERENCES quotations (id) ON DELETE CASCADE, 
    FOREIGN KEY(product_id) REFERENCES products (id) ON DELETE SET NULL
);

CREATE TABLE orders (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    order_number VARCHAR(32) NOT NULL, 
    customer_id VARCHAR(36) NOT NULL, 
    prescription_id VARCHAR(36), 
    prescription_version_id VARCHAR(36), 
    quotation_id VARCHAR(36), 
    order_type VARCHAR(40) NOT NULL, 
    frame_product_id VARCHAR(36), 
    lens_product_id VARCHAR(36), 
    lens_specifications TEXT, 
    lens_coating VARCHAR(80), 
    lens_index VARCHAR(32), 
    tint VARCHAR(60), 
    quantity INTEGER NOT NULL, 
    supplier_id VARCHAR(36), 
    assigned_employee_id VARCHAR(36), 
    status VARCHAR(32) NOT NULL, 
    status_changed_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    order_date TIMESTAMP WITH TIME ZONE NOT NULL, 
    expected_completion_date DATE, 
    qc_passed BOOLEAN NOT NULL, 
    qc_notes TEXT, 
    qc_checked_by VARCHAR(36), 
    qc_checked_at TIMESTAMP WITH TIME ZONE, 
    is_overdue BOOLEAN NOT NULL, 
    subtotal NUMERIC(14, 2) NOT NULL, 
    discount_amount NUMERIC(14, 2) NOT NULL, 
    tax_amount NUMERIC(14, 2) NOT NULL, 
    total_amount NUMERIC(14, 2) NOT NULL, 
    advance_paid NUMERIC(14, 2) NOT NULL, 
    balance_due NUMERIC(14, 2) NOT NULL, 
    cancellation_reason TEXT, 
    delivery_override_reason TEXT, 
    notes TEXT, 
    created_by VARCHAR(36), 
    is_demo BOOLEAN NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT uq_order_store_number UNIQUE (store_id, order_number), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(customer_id) REFERENCES customers (id) ON DELETE RESTRICT, 
    FOREIGN KEY(prescription_id) REFERENCES prescriptions (id) ON DELETE SET NULL, 
    FOREIGN KEY(prescription_version_id) REFERENCES prescription_versions (id) ON DELETE SET NULL, 
    FOREIGN KEY(quotation_id) REFERENCES quotations (id) ON DELETE SET NULL, 
    FOREIGN KEY(frame_product_id) REFERENCES products (id) ON DELETE SET NULL, 
    FOREIGN KEY(lens_product_id) REFERENCES products (id) ON DELETE SET NULL, 
    FOREIGN KEY(supplier_id) REFERENCES suppliers (id) ON DELETE SET NULL, 
    FOREIGN KEY(assigned_employee_id) REFERENCES users (id) ON DELETE SET NULL, 
    FOREIGN KEY(qc_checked_by) REFERENCES users (id) ON DELETE SET NULL, 
    FOREIGN KEY(created_by) REFERENCES users (id) ON DELETE SET NULL
);

CREATE INDEX ix_orders_store_status ON orders (store_id, status);

CREATE TABLE order_items (
    id VARCHAR(36) NOT NULL, 
    order_id VARCHAR(36) NOT NULL, 
    product_id VARCHAR(36), 
    item_role VARCHAR(24) NOT NULL, 
    description VARCHAR(200) NOT NULL, 
    quantity INTEGER NOT NULL, 
    unit_price NUMERIC(14, 2) NOT NULL, 
    cost_price NUMERIC(14, 2) NOT NULL, 
    discount_amount NUMERIC(14, 2) NOT NULL, 
    tax_rate NUMERIC(5, 2) NOT NULL, 
    tax_amount NUMERIC(14, 2) NOT NULL, 
    line_total NUMERIC(14, 2) NOT NULL, 
    inventory_reserved BOOLEAN NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(order_id) REFERENCES orders (id) ON DELETE CASCADE, 
    FOREIGN KEY(product_id) REFERENCES products (id) ON DELETE SET NULL
);

CREATE TABLE order_status_history (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    order_id VARCHAR(36) NOT NULL, 
    from_status VARCHAR(32), 
    to_status VARCHAR(32) NOT NULL, 
    changed_by VARCHAR(36), 
    notes TEXT, 
    changed_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(order_id) REFERENCES orders (id) ON DELETE CASCADE, 
    FOREIGN KEY(changed_by) REFERENCES users (id) ON DELETE SET NULL
);

CREATE TABLE laboratory_orders (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    order_id VARCHAR(36) NOT NULL, 
    supplier_id VARCHAR(36) NOT NULL, 
    lab_reference VARCHAR(80), 
    status VARCHAR(32) NOT NULL, 
    sent_at TIMESTAMP WITH TIME ZONE, 
    received_at TIMESTAMP WITH TIME ZONE, 
    lab_cost NUMERIC(14, 2) NOT NULL, 
    notes TEXT, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(order_id) REFERENCES orders (id) ON DELETE CASCADE, 
    FOREIGN KEY(supplier_id) REFERENCES suppliers (id) ON DELETE RESTRICT
);

CREATE TABLE invoices (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    invoice_number VARCHAR(32) NOT NULL, 
    invoice_date TIMESTAMP WITH TIME ZONE NOT NULL, 
    customer_id VARCHAR(36) NOT NULL, 
    order_id VARCHAR(36), 
    supply_type VARCHAR(16) NOT NULL, 
    subtotal_taxable NUMERIC(14, 2) NOT NULL, 
    discount_total NUMERIC(14, 2) NOT NULL, 
    additional_charges NUMERIC(14, 2) NOT NULL, 
    cgst_total NUMERIC(14, 2) NOT NULL, 
    sgst_total NUMERIC(14, 2) NOT NULL, 
    igst_total NUMERIC(14, 2) NOT NULL, 
    tax_total NUMERIC(14, 2) NOT NULL, 
    grand_total NUMERIC(14, 2) NOT NULL, 
    estimated_cost_total NUMERIC(14, 2) NOT NULL, 
    amount_paid NUMERIC(14, 2) NOT NULL, 
    outstanding_amount NUMERIC(14, 2) NOT NULL, 
    payment_status VARCHAR(24) NOT NULL, 
    status VARCHAR(24) NOT NULL, 
    cancellation_reason TEXT, 
    coupon_code VARCHAR(32), 
    loyalty_points_redeemed NUMERIC(12, 2) NOT NULL, 
    pdf_storage_key TEXT, 
    created_by VARCHAR(36), 
    is_demo BOOLEAN NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT uq_invoice_store_number UNIQUE (store_id, invoice_number), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(customer_id) REFERENCES customers (id) ON DELETE RESTRICT, 
    FOREIGN KEY(order_id) REFERENCES orders (id) ON DELETE SET NULL, 
    FOREIGN KEY(created_by) REFERENCES users (id) ON DELETE SET NULL
);

CREATE INDEX ix_invoices_store_date ON invoices (store_id, invoice_date);

CREATE TABLE invoice_items (
    id VARCHAR(36) NOT NULL, 
    invoice_id VARCHAR(36) NOT NULL, 
    product_id VARCHAR(36), 
    description VARCHAR(200) NOT NULL, 
    hsn_sac VARCHAR(16), 
    quantity INTEGER NOT NULL, 
    unit_price NUMERIC(14, 2) NOT NULL, 
    cost_price NUMERIC(14, 2) NOT NULL, 
    discount_amount NUMERIC(14, 2) NOT NULL, 
    taxable_value NUMERIC(14, 2) NOT NULL, 
    gst_rate NUMERIC(5, 2) NOT NULL, 
    cgst_amount NUMERIC(14, 2) NOT NULL, 
    sgst_amount NUMERIC(14, 2) NOT NULL, 
    igst_amount NUMERIC(14, 2) NOT NULL, 
    line_total NUMERIC(14, 2) NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(invoice_id) REFERENCES invoices (id) ON DELETE CASCADE, 
    FOREIGN KEY(product_id) REFERENCES products (id) ON DELETE SET NULL
);

CREATE TABLE payments (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    receipt_number VARCHAR(32) NOT NULL, 
    customer_id VARCHAR(36) NOT NULL, 
    invoice_id VARCHAR(36), 
    order_id VARCHAR(36), 
    payment_method VARCHAR(24) NOT NULL, 
    payment_kind VARCHAR(24) NOT NULL, 
    amount NUMERIC(14, 2) NOT NULL, 
    reference_no VARCHAR(80), 
    idempotency_key VARCHAR(80), 
    paid_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    notes TEXT, 
    received_by VARCHAR(36), 
    is_demo BOOLEAN NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT uq_payment_idempotency UNIQUE (store_id, idempotency_key), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    UNIQUE (receipt_number), 
    FOREIGN KEY(customer_id) REFERENCES customers (id) ON DELETE RESTRICT, 
    FOREIGN KEY(invoice_id) REFERENCES invoices (id) ON DELETE SET NULL, 
    FOREIGN KEY(order_id) REFERENCES orders (id) ON DELETE SET NULL, 
    FOREIGN KEY(received_by) REFERENCES users (id) ON DELETE SET NULL
);

CREATE INDEX ix_payments_store_date ON payments (store_id, paid_at);

CREATE TABLE credit_notes (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    credit_note_number VARCHAR(32) NOT NULL, 
    invoice_id VARCHAR(36) NOT NULL, 
    customer_id VARCHAR(36) NOT NULL, 
    amount NUMERIC(14, 2) NOT NULL, 
    reason TEXT NOT NULL, 
    issued_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    issued_by VARCHAR(36), 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT uq_cn_store_number UNIQUE (store_id, credit_note_number), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    FOREIGN KEY(invoice_id) REFERENCES invoices (id) ON DELETE RESTRICT, 
    FOREIGN KEY(customer_id) REFERENCES customers (id) ON DELETE RESTRICT, 
    FOREIGN KEY(issued_by) REFERENCES users (id) ON DELETE SET NULL
);

CREATE TABLE payment_allocations (
    id VARCHAR(36) NOT NULL, 
    payment_id VARCHAR(36) NOT NULL, 
    invoice_id VARCHAR(36), 
    order_id VARCHAR(36), 
    allocated_amount NUMERIC(14, 2) NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(payment_id) REFERENCES payments (id) ON DELETE CASCADE, 
    FOREIGN KEY(invoice_id) REFERENCES invoices (id) ON DELETE CASCADE, 
    FOREIGN KEY(order_id) REFERENCES orders (id) ON DELETE CASCADE
);

CREATE TABLE refunds (
    id VARCHAR(36) NOT NULL, 
    store_id VARCHAR(36) NOT NULL, 
    refund_number VARCHAR(32) NOT NULL, 
    invoice_id VARCHAR(36), 
    credit_note_id VARCHAR(36), 
    customer_id VARCHAR(36) NOT NULL, 
    amount NUMERIC(14, 2) NOT NULL, 
    refund_method VARCHAR(24) NOT NULL, 
    reason TEXT NOT NULL, 
    refunded_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    processed_by VARCHAR(36), 
    created_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE, 
    UNIQUE (refund_number), 
    FOREIGN KEY(invoice_id) REFERENCES invoices (id) ON DELETE SET NULL, 
    FOREIGN KEY(credit_note_id) REFERENCES credit_notes (id) ON DELETE SET NULL, 
    FOREIGN KEY(customer_id) REFERENCES customers (id) ON DELETE RESTRICT, 
    FOREIGN KEY(processed_by) REFERENCES users (id) ON DELETE SET NULL
);

INSERT INTO alembic_version (version_num) VALUES ('0001_initial_optivision') RETURNING alembic_version.version_num;

COMMIT;

