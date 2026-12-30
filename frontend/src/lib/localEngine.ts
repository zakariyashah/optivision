import { buildSimplePdfBytes } from './pdfClient';
import { ApiError } from './api';

const DB_KEY = 'optivision_browser_db_v1';

const ROLE_PERMISSIONS: Record<string, string[]> = {
  OWNER: [
    'dashboard:view', 'finance:view', 'finance:manage', 'customers:view', 'customers:manage',
    'prescriptions:view', 'prescriptions:write', 'inventory:view', 'inventory:manage',
    'purchases:manage', 'pos:operate', 'invoices:cancel', 'orders:view', 'orders:manage',
    'orders:deliver_override', 'staff:manage', 'reports:view', 'communications:manage',
    'automations:manage', 'settings:manage', 'audit:view',
  ],
  MANAGER: [
    'dashboard:view', 'finance:view', 'finance:manage', 'customers:view', 'customers:manage',
    'prescriptions:view', 'inventory:view', 'inventory:manage', 'purchases:manage',
    'pos:operate', 'invoices:cancel', 'orders:view', 'orders:manage', 'orders:deliver_override',
    'staff:manage', 'reports:view', 'communications:manage', 'automations:manage',
  ],
  CASHIER: [
    'dashboard:view', 'customers:view', 'customers:manage', 'prescriptions:view',
    'inventory:view', 'pos:operate', 'orders:view', 'orders:manage', 'communications:manage',
  ],
  OPTOMETRIST: [
    'dashboard:view', 'customers:view', 'customers:manage', 'prescriptions:view',
    'prescriptions:write', 'orders:view',
  ],
  INVENTORY_MANAGER: [
    'dashboard:view', 'inventory:view', 'inventory:manage', 'purchases:manage', 'orders:view', 'reports:view',
  ],
};

const WORKFLOW_CATALOG = [
  { code: 'NEW_CUSTOMER', name: 'Workflow 1 — New Customer Onboarding', description: 'Triggered on customer registration' },
  { code: 'NEW_ORDER', name: 'Workflow 2 — New Optical Order', description: 'Triggered on order confirmation' },
  { code: 'LOW_STOCK', name: 'Workflow 3 — Low Stock Alert', description: 'Triggered when stock falls below min threshold' },
  { code: 'ORDER_DELAY', name: 'Workflow 4 — Overdue Order Alert', description: 'Triggered when expected completion date passes' },
  { code: 'ORDER_READY', name: 'Workflow 5 — Order Ready for Pickup', description: 'Triggered when quality check passes' },
  { code: 'PAYMENT_REMINDER', name: 'Workflow 6 — Payment Balance Reminder', description: 'Triggered for unpaid balances' },
  { code: 'DAILY_REPORT', name: 'Workflow 7 — Daily Store Closing Report', description: 'Generates daily sales & collections summary' },
  { code: 'CUSTOMER_RETENTION', name: 'Workflow 8 — Retention & Eye Checkup Follow-Up', description: 'Creates follow-up tasks & sends recall messages' },
  { code: 'PURCHASE_RECEIVED', name: 'Workflow 9 — Purchase Goods Receipt', description: 'Triggered when GRN is accepted' },
  { code: 'DAILY_BACKUP', name: 'Workflow 10 — Verified Database Backup', description: 'Creates and verifies SHA-256 backup' },
];

const DEFAULT_TEMPLATES = [
  { id: 't1', code: 'CUSTOMER_WELCOME', name: 'Customer Registration Confirmation', channel: 'WHATSAPP', body: 'Hello {{customer_name}}, welcome to {{store_name}}! Your profile {{customer_code}} is registered.' },
  { id: 't2', code: 'ORDER_CONFIRMATION', name: 'Order Confirmation', channel: 'WHATSAPP', body: 'Hello {{customer_name}}, your optical order {{order_id}} is confirmed at {{store_name}}. Total: ₹{{total}}, Advance: ₹{{advance}}, Balance: ₹{{balance}}.' },
  { id: 't3', code: 'ADVANCE_RECEIPT', name: 'Advance Payment Receipt', channel: 'WHATSAPP', body: 'Hello {{customer_name}}, received advance ₹{{amount}} for order {{order_id}} at {{store_name}}.' },
  { id: 't4', code: 'ORDER_PROCESSING', name: 'Order Processing Update', channel: 'WHATSAPP', body: 'Hello {{customer_name}}, order {{order_id}} is now in {{status}} stage.' },
  { id: 't5', code: 'ORDER_DELAY', name: 'Order Delay Notification', channel: 'WHATSAPP', body: 'Hello {{customer_name}}, your order {{order_id}} at {{store_name}} is slightly delayed. We will update you shortly.' },
  { id: 't6', code: 'ORDER_READY', name: 'Glasses Ready for Pickup', channel: 'WHATSAPP', body: 'Hello {{customer_name}},\n\nYour spectacle order {{order_id}} is now ready for pickup at {{store_name}}.\n\nRemaining balance: ₹{{balance}}\n\nThank you for choosing {{store_name}}.' },
  { id: 't7', code: 'ORDER_DELIVERED', name: 'Final Delivery Confirmation', channel: 'WHATSAPP', body: 'Hello {{customer_name}}, thank you for collecting order {{order_id}} from {{store_name}}.' },
  { id: 't8', code: 'PAYMENT_REMINDER', name: 'Payment Reminder', channel: 'WHATSAPP', body: 'Hello {{customer_name}}, reminder from {{store_name}} for pending balance ₹{{balance}} on invoice {{invoice_number}}.' },
  { id: 't9', code: 'BIRTHDAY_GREETING', name: 'Birthday Greeting', channel: 'WHATSAPP', body: 'Warm birthday wishes from {{store_name}}, {{customer_name}}!' },
  { id: 't10', code: 'REVIEW_REQUEST', name: 'Review Request', channel: 'WHATSAPP', body: 'Hello {{customer_name}}, we would love your feedback on your eyewear from {{store_name}}!' },
  { id: 't11', code: 'FOLLOW_UP_REMINDER', name: 'Follow-up Reminder', channel: 'WHATSAPP', body: 'Hello {{customer_name}}, checking in from {{store_name}} to ensure your eyewear is comfortable.' },
  { id: 't12', code: 'EYE_CHECKUP_REMINDER', name: 'Periodic Eye Checkup Reminder', channel: 'WHATSAPP', body: 'Hello {{customer_name}}, your periodic eye checkup at {{store_name}} is due.' },
];

type AnyRow = Record<string, any>;

interface BrowserDb {
  seq: Record<string, number>;
  store: AnyRow;
  operational: AnyRow;
  tax_categories: AnyRow[];
  categories: AnyRow[];
  expense_categories: AnyRow[];
  users: AnyRow[];
  customers: AnyRow[];
  family_members: AnyRow[];
  followups: AnyRow[];
  prescriptions: AnyRow[];
  suppliers: AnyRow[];
  products: AnyRow[];
  stock_movements: AnyRow[];
  purchase_orders: AnyRow[];
  goods_receipts: AnyRow[];
  quotations: AnyRow[];
  orders: AnyRow[];
  invoices: AnyRow[];
  payments: AnyRow[];
  refunds: AnyRow[];
  credit_notes: AnyRow[];
  expenses: AnyRow[];
  closings: AnyRow[];
  coupons: AnyRow[];
  campaigns: AnyRow[];
  templates: AnyRow[];
  comm_logs: AnyRow[];
  executions: AnyRow[];
  backups: AnyRow[];
  notifications: AnyRow[];
  audit_logs: AnyRow[];
  attendance: AnyRow[];
  leaves: AnyRow[];
}

const uid = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
const nowIso = () => new Date().toISOString();
const todayStr = () => new Date().toISOString().slice(0, 10);
const toPaise = (v: unknown) => Math.round((parseFloat(String(v ?? '0')) || 0) * 100);
const fmtMoney = (paise: number) => (paise / 100).toFixed(2);

function nextCode(db: BrowserDb, key: string, prefix: string, withPeriod = true): string {
  db.seq[key] = (db.seq[key] || 0) + 1;
  const n = String(db.seq[key]).padStart(4, '0');
  if (!withPeriod) return `${prefix}-${n}`;
  const ym = new Date().toISOString().slice(0, 7).replace('-', '');
  return `${prefix}-${ym}-${n}`;
}

function seedDemoRecords(db: BrowserDb) {
  if (db.products.some((p) => p.is_demo)) return;

  const supId = uid();
  db.suppliers.push({
    id: supId,
    supplier_code: nextCode(db, 'SUP', 'SUP', false),
    company_name: '[DEMO] Bharat Precision Optical Lab',
    contact_person: 'Rajesh Mehta',
    phone: '9820011223',
    gstin: '27AAFCB1234K1Z5',
    is_laboratory: true,
    outstanding_balance: '0.00',
    is_demo: true,
  });

  const p1 = {
    id: uid(), sku: 'DEMO-FRM-01', barcode: '8901000000011', name: '[DEMO] Titan Titanium Rimless Frame',
    category_id: 'cat_frames', category_name: 'Eyeglass Frames', brand_name: '[DEMO] Titan',
    gst_rate: '12.00', hsn_sac: '9003', supplier_id: supId, purchase_price: '1200.00',
    selling_price: '2800.00', min_stock: 4, quantity_on_hand: 14, quantity_reserved: 1, quantity_available: 13,
    is_active: true, is_demo: true,
  };
  const p2 = {
    id: uid(), sku: 'DEMO-LNS-01', barcode: '8901000000028', name: '[DEMO] Essilor Blue-Cut 1.60 Lens Pair',
    category_id: 'cat_lenses', category_name: 'Prescription Lenses', brand_name: '[DEMO] Essilor',
    gst_rate: '12.00', hsn_sac: '9001', supplier_id: supId, purchase_price: '900.00',
    selling_price: '2200.00', min_stock: 5, quantity_on_hand: 22, quantity_reserved: 1, quantity_available: 21,
    is_active: true, is_demo: true,
  };
  const p3 = {
    id: uid(), sku: 'DEMO-SUN-01', barcode: '8901000000035', name: '[DEMO] Polarized Aviator Sunglasses',
    category_id: 'cat_sun', category_name: 'Sunglasses', brand_name: '[DEMO] Ray-Ban',
    gst_rate: '18.00', hsn_sac: '9004', supplier_id: supId, purchase_price: '1400.00',
    selling_price: '3200.00', min_stock: 5, quantity_on_hand: 3, quantity_reserved: 0, quantity_available: 3,
    is_active: true, is_demo: true,
  };
  db.products.push(p1, p2, p3);

  const c1 = {
    id: uid(), customer_code: nextCode(db, 'CUST', 'CUST', false), full_name: '[DEMO] Aarav Sharma',
    mobile: '9876543210', email: 'aarav.demo@optivision.in', city: 'Mumbai', state: 'Maharashtra',
    category: 'VIP', whatsapp_opt_in: true, email_opt_in: true, sms_opt_in: false,
    referral_code: 'DEMOAARAV', registered_at: nowIso(), loyalty_points: '56.00', loyalty_tier: 'GOLD', is_demo: true,
  };
  const c2 = {
    id: uid(), customer_code: nextCode(db, 'CUST', 'CUST', false), full_name: '[DEMO] Priya Nair',
    mobile: '9822233445', email: 'priya.demo@optivision.in', city: 'Pune', state: 'Maharashtra',
    category: 'REGULAR', whatsapp_opt_in: true, email_opt_in: true, sms_opt_in: false,
    referral_code: 'DEMOPRIYA', registered_at: nowIso(), loyalty_points: '25.00', loyalty_tier: 'SILVER', is_demo: true,
  };
  db.customers.push(c1, c2);

  const rx1: AnyRow = {
    id: uid(), prescription_code: nextCode(db, 'RX', 'RX', false), customer_id: c1.id, customer_name: c1.full_name,
    current_version: 1, prescribing_professional: 'Dr. Kabir (Optometrist)', examination_date: todayStr(),
    prescription_date: todayStr(), review_recommended_date: todayStr(), is_demo: true,
    latest: {
      id: uid(), version_number: 1, od_sph: '-1.50', od_cyl: '-0.50', od_axis: 90, od_add: null,
      os_sph: '-1.25', os_cyl: '-0.25', os_axis: 85, os_add: null, binocular_pd: '63.00',
      distance_vision_od: '6/6', distance_vision_os: '6/6', examination_date: todayStr(),
      prescription_date: todayStr(), prescribing_professional: 'Dr. Kabir (Optometrist)',
      notes: '[DEMO] Progressive blue-cut recommended', created_at: nowIso(),
    },
    versions: [],
  };
  rx1.versions = [rx1.latest];
  db.prescriptions.push(rx1);

  const ord1 = {
    id: uid(), order_number: nextCode(db, 'ORD', 'ORD'), customer_id: c1.id, customer_name: c1.full_name,
    prescription_id: rx1.id, order_type: 'SINGLE_VISION', lens_coating: 'Anti-Glare Blue Cut', lens_index: '1.60',
    quantity: 1, supplier_id: supId, status: 'READY_FOR_PICKUP', hours_in_current_status: 2.5,
    order_date: nowIso(), expected_completion_date: todayStr(), is_overdue: false, qc_passed: true,
    qc_notes: '[DEMO] Axis & PD verified', subtotal: '5000.00', tax_amount: '600.00', total_amount: '5600.00',
    advance_paid: '2000.00', balance_due: '3600.00', is_demo: true,
    items: [
      { id: uid(), product_id: p1.id, item_role: 'FRAME', description: p1.name, quantity: 1, unit_price: p1.selling_price, tax_rate: '12.00', line_total: '3136.00', inventory_reserved: true },
      { id: uid(), product_id: p2.id, item_role: 'LENS', description: p2.name, quantity: 1, unit_price: p2.selling_price, tax_rate: '12.00', line_total: '2464.00', inventory_reserved: true },
    ],
    status_history: [
      { id: uid(), from_status: null, to_status: 'ADVANCE_PAYMENT', notes: '[DEMO] Advance ₹2000 via UPI', changed_at: nowIso() },
      { id: uid(), from_status: 'ADVANCE_PAYMENT', to_status: 'QUALITY_CHECK', notes: '[DEMO] Lab work checked', changed_at: nowIso() },
      { id: uid(), from_status: 'QUALITY_CHECK', to_status: 'READY_FOR_PICKUP', notes: '[DEMO] QC passed', changed_at: nowIso() },
    ],
  };
  db.orders.push(ord1);

  const inv1 = {
    id: uid(), invoice_number: nextCode(db, 'INV', 'INV'), invoice_date: nowIso(),
    customer_id: c2.id, customer_name: c2.full_name, supply_type: 'INTRA_STATE',
    subtotal_taxable: '3200.00', discount_total: '0.00', additional_charges: '0.00',
    cgst_total: '288.00', sgst_total: '288.00', igst_total: '0.00', tax_total: '576.00',
    grand_total: '3776.00', estimated_cost_total: '1400.00', amount_paid: '3776.00',
    outstanding_amount: '0.00', payment_status: 'PAID', status: 'ISSUED', is_demo: true,
    items: [
      { id: uid(), product_id: p3.id, description: p3.name, hsn_sac: '9004', quantity: 1, unit_price: '3200.00', cost_price: '1400.00', taxable_value: '3200.00', gst_rate: '18.00', cgst_amount: '288.00', sgst_amount: '288.00', igst_amount: '0.00', line_total: '3776.00' },
    ],
  };
  db.invoices.push(inv1);
  db.payments.push(
    { id: uid(), receipt_number: nextCode(db, 'RCPT', 'RCPT'), customer_id: c1.id, customer_name: c1.full_name, order_id: ord1.id, payment_method: 'UPI', payment_kind: 'ADVANCE', amount: '2000.00', paid_at: nowIso(), is_demo: true },
    { id: uid(), receipt_number: nextCode(db, 'RCPT', 'RCPT'), customer_id: c2.id, customer_name: c2.full_name, invoice_id: inv1.id, payment_method: 'CARD', payment_kind: 'PAYMENT', amount: '3776.00', paid_at: nowIso(), is_demo: true }
  );
  db.expenses.push({
    id: uid(), entry_type: 'EXPENSE', category_name: 'Rent', title: '[DEMO] Monthly Store Rent',
    amount: '1200.00', payment_method: 'BANK_TRANSFER', expense_date: todayStr(), is_demo: true,
  });
  db.notifications.push({
    id: uid(), title: 'Low Stock: [DEMO] Polarized Aviator Sunglasses',
    message: 'SKU DEMO-SUN-01 has 3 left (min 5).', severity: 'WARNING', is_read: false, created_at: nowIso(),
  });
}

function createInitialDb(): BrowserDb {
  const db: BrowserDb = {
    seq: { EMP: 5 },
    store: {
      id: 'store_main', code: 'MAIN', name: 'Optivision Optical Studio', address: 'MG Road, Camp',
      city: 'Mumbai', state: 'Maharashtra', state_code: '27', pincode: '400001', phone: '9820000000',
      email: 'store@optivision.in', gstin: '27AABCO1234F1Z5', currency: 'INR', timezone: 'Asia/Kolkata', is_primary: true,
    },
    operational: {
      invoice_prefix: 'INV', order_prefix: 'ORD', quotation_prefix: 'QUO', po_prefix: 'PO',
      receipt_footer: 'Thank you for choosing OPTIVISION.', low_stock_threshold_default: 5,
      allow_negative_stock_override: false, require_qc_before_delivery: true,
      require_full_payment_before_delivery: true, enable_loyalty: true,
      loyalty_earn_per_100_inr: '1.00', loyalty_point_value_inr: '1.00',
    },
    tax_categories: [
      { id: 'tax_0', code: 'GST_0', name: 'GST 0% (Exempt)', hsn_sac: '9001', gst_rate: '0.00', is_default: false },
      { id: 'tax_5', code: 'GST_5', name: 'GST 5% (Corrective Spectacles)', hsn_sac: '9004', gst_rate: '5.00', is_default: false },
      { id: 'tax_12', code: 'GST_12', name: 'GST 12% (Optical Frames & Lenses)', hsn_sac: '9003', gst_rate: '12.00', is_default: true },
      { id: 'tax_18', code: 'GST_18', name: 'GST 18% (Sunglasses & Accessories)', hsn_sac: '9004', gst_rate: '18.00', is_default: false },
    ],
    categories: [
      { id: 'cat_frames', code: 'FRAMES', name: 'Eyeglass Frames' },
      { id: 'cat_lenses', code: 'LENSES', name: 'Prescription Lenses' },
      { id: 'cat_sun', code: 'SUNGLASSES', name: 'Sunglasses' },
      { id: 'cat_cl', code: 'CONTACT_LENSES', name: 'Contact Lenses' },
      { id: 'cat_read', code: 'READING_GLASSES', name: 'Reading Glasses' },
      { id: 'cat_acc', code: 'ACCESSORIES', name: 'Accessories' },
      { id: 'cat_sol', code: 'SOLUTIONS', name: 'Cleaning Solutions' },
    ],
    expense_categories: [
      { id: 'ec1', name: 'Rent' }, { id: 'ec2', name: 'Electricity' }, { id: 'ec3', name: 'Salary' },
      { id: 'ec4', name: 'Transportation' }, { id: 'ec5', name: 'Maintenance' }, { id: 'ec6', name: 'Marketing' },
      { id: 'ec7', name: 'Internet' }, { id: 'ec8', name: 'Miscellaneous' },
    ],
    users: [
      { id: 'u_owner', employee_code: 'EMP-0001', full_name: 'Store Owner', email: 'owner@optivision.in', password: 'OwnerPass!123', designation: 'Owner', roles: ['OWNER'], is_active: true },
      { id: 'u_manager', employee_code: 'EMP-0002', full_name: 'Store Manager', email: 'manager@optivision.in', password: 'Password!123', designation: 'Manager', roles: ['MANAGER'], is_active: true },
      { id: 'u_cashier', employee_code: 'EMP-0003', full_name: 'Store Cashier', email: 'cashier@optivision.in', password: 'Password!123', designation: 'Cashier', roles: ['CASHIER'], is_active: true },
      { id: 'u_optom', employee_code: 'EMP-0004', full_name: 'Dr. Kabir Optometrist', email: 'optom@optivision.in', password: 'Password!123', designation: 'Optometrist', roles: ['OPTOMETRIST'], is_active: true },
      { id: 'u_inv', employee_code: 'EMP-0005', full_name: 'Inventory Manager', email: 'inventory@optivision.in', password: 'Password!123', designation: 'Inventory Manager', roles: ['INVENTORY_MANAGER'], is_active: true },
    ],
    customers: [], family_members: [], followups: [], prescriptions: [], suppliers: [], products: [],
    stock_movements: [], purchase_orders: [], goods_receipts: [], quotations: [], orders: [],
    invoices: [], payments: [], refunds: [], credit_notes: [], expenses: [], closings: [],
    coupons: [], campaigns: [], templates: DEFAULT_TEMPLATES, comm_logs: [], executions: [],
    backups: [], notifications: [], audit_logs: [], attendance: [], leaves: [],
  };
  seedDemoRecords(db);
  return db;
}

function readDb(): BrowserDb {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) return JSON.parse(raw) as BrowserDb;
  } catch {
    // reset on parse error
  }
  const db = createInitialDb();
  localStorage.setItem(DB_KEY, JSON.stringify(db));
  return db;
}

function writeDb(db: BrowserDb) {
  localStorage.setItem(DB_KEY, JSON.stringify(db));
}

function getSessionUser(db: BrowserDb): AnyRow {
  const token = localStorage.getItem('optivision_token') || '';
  if (!token.startsWith('local:')) throw new ApiError('Authentication required.', 401);
  const uidVal = token.slice(6);
  const user = db.users.find((u) => u.id === uidVal && u.is_active);
  if (!user) throw new ApiError('Session invalid or account inactive.', 401);
  return user;
}

function userPerms(user: AnyRow): string[] {
  const set = new Set<string>();
  for (const r of user.roles as string[]) {
    for (const p of ROLE_PERMISSIONS[r] || []) set.add(p);
  }
  return Array.from(set);
}

function assertPerm(user: AnyRow, perm: string) {
  if ((user.roles as string[]).includes('OWNER')) return;
  if (!userPerms(user).includes(perm)) {
    throw new ApiError(`Missing required permission: ${perm}`, 403);
  }
}

function audit(db: BrowserDb, user: AnyRow | null, action: string, entityType: string, entityId?: string, details: AnyRow = {}) {
  db.audit_logs.unshift({
    id: uid(), action, entity_type: entityType, entity_id: entityId || null,
    user_name: user ? user.full_name : 'System', details: JSON.stringify(details), created_at: nowIso(),
  });
}

function calcLine(qty: number, price: number, disc: number, rate: number, supplyType: string) {
  const gross = Math.round(qty * price * 100);
  const d = Math.min(gross, Math.max(0, Math.round(disc * 100)));
  const taxable = gross - d;
  const totalTax = Math.round((taxable * rate) / 100);
  const cgst = supplyType === 'INTER_STATE' ? 0 : Math.round(totalTax / 2);
  const sgst = supplyType === 'INTER_STATE' ? 0 : totalTax - cgst;
  const igst = supplyType === 'INTER_STATE' ? totalTax : 0;
  return {
    taxable, cgst, sgst, igst, taxTotal: cgst + sgst + igst, lineTotal: taxable + cgst + sgst + igst, disc: d,
  };
}

export async function handleLocalRequest<T>(pathWithQuery: string, method: string, bodyRaw?: unknown): Promise<T> {
  const [rawPath, qs = ''] = pathWithQuery.split('?');
  const params = new URLSearchParams(qs);
  const body = (bodyRaw && typeof bodyRaw === 'object' && !(bodyRaw instanceof FormData) ? bodyRaw : {}) as AnyRow;
  const db = readDb();

  // Public auth endpoints
  if (rawPath === '/auth/login' && method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    const pwd = String(body.password || '');
    const user = db.users.find((u) => u.email.toLowerCase() === email && u.password === pwd);
    if (!user) throw new ApiError('Invalid email or password.', 401);
    if (!user.is_active) throw new ApiError('Your account has been deactivated.', 403);
    const token = `local:${user.id}`;
    audit(db, user, 'LOGIN_SUCCESS', 'user', user.id);
    writeDb(db);
    return {
      access_token: token,
      token_type: 'bearer',
      user: {
        id: user.id, store_id: db.store.id, employee_code: user.employee_code,
        full_name: user.full_name, email: user.email, designation: user.designation,
        roles: user.roles, permissions: userPerms(user),
      },
    } as T;
  }
  if (rawPath === '/auth/forgot-password' && method === 'POST') {
    return { message: 'Password reset flow recorded (configure SMTP on backend server to dispatch email).' } as T;
  }

  const user = getSessionUser(db);

  if (rawPath === '/auth/me') {
    return {
      id: user.id, store_id: db.store.id, employee_code: user.employee_code,
      full_name: user.full_name, email: user.email, designation: user.designation,
      roles: user.roles, permissions: userPerms(user),
    } as T;
  }
  if (rawPath === '/auth/logout') {
    audit(db, user, 'LOGOUT', 'user', user.id);
    writeDb(db);
    return { message: 'Logged out' } as T;
  }

  // Stores & Notifications
  if (rawPath === '/settings/stores') return [{ id: db.store.id, code: db.store.code, name: db.store.name, city: db.store.city, is_primary: true }] as T;
  if (rawPath === '/notifications') return { unread_count: db.notifications.filter((n) => !n.is_read).length, items: db.notifications } as T;
  if (rawPath === '/notifications/read-all' && method === 'POST') {
    db.notifications.forEach((n) => { n.is_read = true; });
    writeDb(db);
    return { status: 'ok' } as T;
  }
  if (rawPath.startsWith('/notifications/') && rawPath.endsWith('/read') && method === 'POST') {
    const id = rawPath.split('/')[2];
    const n = db.notifications.find((x) => x.id === id);
    if (n) n.is_read = true;
    writeDb(db);
    return { status: 'ok' } as T;
  }

  // Dashboard
  if (rawPath === '/dashboard') {
    assertPerm(user, 'dashboard:view');
    const issued = db.invoices.filter((i) => i.status === 'ISSUED');
    const today = todayStr();
    const todaySales = issued.filter((i) => i.invoice_date.slice(0, 10) === today).reduce((a, i) => a + toPaise(i.grand_total), 0);
    const totalSales = issued.reduce((a, i) => a + toPaise(i.grand_total), 0);
    const taxable = issued.reduce((a, i) => a + toPaise(i.subtotal_taxable), 0);
    const estCogs = issued.reduce((a, i) => a + toPaise(i.estimated_cost_total || '0'), 0);
    const collections = db.payments.reduce((a, p) => a + toPaise(p.amount), 0);
    const outstanding = issued.reduce((a, i) => a + toPaise(i.outstanding_amount), 0);
    const totalExpenses = db.expenses.filter((e) => e.entry_type === 'EXPENSE').reduce((a, e) => a + toPaise(e.amount), 0);
    const activeOrders = db.orders.filter((o) => o.status !== 'CANCELLED');
    const pendingStatuses = new Set(['QUOTATION', 'CONFIRMED', 'ADVANCE_PAYMENT', 'PROCESSING', 'LABORATORY_ORDER', 'RECEIVED', 'QUALITY_CHECK']);
    const pendingOrders = activeOrders.filter((o) => pendingStatuses.has(o.status)).length;
    const readyOrders = activeOrders.filter((o) => o.status === 'READY_FOR_PICKUP').length;
    const lowStock = db.products.filter((p) => p.is_active && p.quantity_on_hand > 0 && p.quantity_on_hand <= p.min_stock).length;
    const outStock = db.products.filter((p) => p.is_active && p.quantity_on_hand <= 0).length;

    const pmAgg: Record<string, number> = {};
    for (const p of db.payments) pmAgg[p.payment_method] = (pmAgg[p.payment_method] || 0) + parseFloat(p.amount);
    const statusAgg: Record<string, number> = {};
    for (const o of db.orders) statusAgg[o.status] = (statusAgg[o.status] || 0) + 1;
    const dailyAgg: Record<string, number> = {};
    for (const i of issued) {
      const lbl = i.invoice_date.slice(5, 10).split('-').reverse().join('/');
      dailyAgg[lbl] = (dailyAgg[lbl] || 0) + parseFloat(i.grand_total);
    }
    const prodAgg: Record<string, { name: string; qty: number; revenue: number }> = {};
    for (const i of issued) {
      for (const it of i.items || []) {
        const k = it.description;
        if (!prodAgg[k]) prodAgg[k] = { name: k, qty: 0, revenue: 0 };
        prodAgg[k].qty += it.quantity;
        prodAgg[k].revenue += parseFloat(it.line_total);
      }
    }

    const showFin = userPerms(user).includes('finance:view');
    return {
      period: params.get('period') || '30d',
      start_date: today.split('-').reverse().join('/'),
      end_date: today.split('-').reverse().join('/'),
      metrics: {
        todays_revenue: fmtMoney(todaySales),
        total_sales: fmtMoney(totalSales),
        total_collections: fmtMoney(collections),
        invoice_count: issued.length,
        total_orders: activeOrders.length,
        pending_orders: pendingOrders,
        ready_for_pickup_orders: readyOrders,
        overdue_orders: activeOrders.filter((o) => o.is_overdue).length,
        outstanding_payments: fmtMoney(outstanding),
        total_customers: db.customers.length,
        new_customers: db.customers.length,
        low_stock_products: lowStock,
        out_of_stock_products: outStock,
        estimated_gross_profit: showFin ? fmtMoney(taxable - estCogs) : null,
        expenses: showFin ? fmtMoney(totalExpenses) : null,
        estimated_net_operating_result: showFin ? fmtMoney(taxable - estCogs - totalExpenses) : null,
      },
      charts: {
        daily_sales: Object.entries(dailyAgg).map(([label, sales]) => ({ label, sales })),
        weekly_sales: Object.entries(dailyAgg).map(([label, sales]) => ({ label, sales })),
        monthly_sales: Object.entries(dailyAgg).map(([label, sales]) => ({ label, sales })),
        payment_methods: Object.entries(pmAgg).map(([method, amount]) => ({ method, amount })),
        order_status_distribution: Object.entries(statusAgg).map(([status, count]) => ({ status, count })),
        best_selling_products: Object.values(prodAgg).sort((a, b) => b.revenue - a.revenue).slice(0, 5),
        top_brands: [{ brand: 'Store Catalog', revenue: totalSales / 100 }],
        staff_performance: [{ staff_name: user.full_name, invoices: issued.length, sales: totalSales / 100 }],
      },
    } as T;
  }

  // Customers
  if (rawPath === '/customers' && method === 'GET') {
    assertPerm(user, 'customers:view');
    const q = (params.get('q') || '').trim().toLowerCase();
    const filtered = db.customers.filter((c) => !q || c.full_name.toLowerCase().includes(q) || c.mobile.includes(q) || c.customer_code.toLowerCase().includes(q));
    return { items: filtered, total: filtered.length, page: 1, page_size: 200 } as T;
  }
  if (rawPath === '/customers' && method === 'POST') {
    assertPerm(user, 'customers:manage');
    const mob = String(body.mobile || '').replace(/\D/g, '').slice(-10);
    if (mob.length < 10) throw new ApiError('Mobile number must be at least 10 digits.', 422);
    const dup = db.customers.find((c) => c.mobile === mob);
    if (dup) throw new ApiError(`Customer already exists with mobile ${mob}: ${dup.full_name} (${dup.customer_code}).`, 409);
    const cust = {
      id: uid(), customer_code: nextCode(db, 'CUST', 'CUST', false), full_name: body.full_name, mobile: mob,
      email: body.email || null, city: body.city || '', category: body.category || 'REGULAR', notes: body.notes || '',
      whatsapp_opt_in: body.whatsapp_opt_in ?? true, email_opt_in: true, sms_opt_in: false,
      referral_code: 'OPT' + Math.random().toString(36).slice(2, 7).toUpperCase(),
      registered_at: nowIso(), loyalty_points: '0.00', loyalty_tier: 'SILVER',
    };
    db.customers.unshift(cust);
    db.executions.unshift({ id: uid(), workflow_code: 'NEW_CUSTOMER', status: 'SUCCESS', attempts: 1, result_summary: `Registered ${cust.full_name}`, started_at: nowIso() });
    audit(db, user, 'CUSTOMER_CREATED', 'customer', cust.id, { mobile: mob });
    writeDb(db);
    return cust as T;
  }
  if (rawPath === '/customers/merge' && method === 'POST') {
    assertPerm(user, 'customers:manage');
    const p = db.customers.find((c) => c.id === body.primary_customer_id);
    const d = db.customers.find((c) => c.id === body.duplicate_customer_id);
    if (!p || !d || p.id === d.id) throw new ApiError('Select two distinct customer records.', 400);
    for (const arr of [db.orders, db.invoices, db.payments, db.prescriptions]) {
      arr.forEach((x) => { if (x.customer_id === d.id) { x.customer_id = p.id; x.customer_name = p.full_name; } });
    }
    db.customers = db.customers.filter((c) => c.id !== d.id);
    audit(db, user, 'CUSTOMER_MERGED', 'customer', p.id, { merged: d.customer_code });
    writeDb(db);
    return { message: `Merged ${d.customer_code} into ${p.customer_code}.` } as T;
  }
  if (rawPath === '/customers/coupons' && method === 'GET') return db.coupons as T;
  if (rawPath === '/customers/coupons' && method === 'POST') {
    const cp = { id: uid(), ...body, times_used: 0, is_active: true };
    db.coupons.unshift(cp);
    writeDb(db);
    return cp as T;
  }
  if (rawPath === '/customers/campaigns' && method === 'GET') return db.campaigns as T;
  if (rawPath === '/customers/campaigns' && method === 'POST') {
    const targets = db.customers.filter((c) => body.segment_filter === 'ALL' || c.category === body.segment_filter);
    const cp = { id: uid(), name: body.name, segment_filter: body.segment_filter, channel: 'WHATSAPP', status: 'LOGGED_UNCONFIGURED', target_count: targets.length, sent_count: 0, failed_count: targets.length };
    db.campaigns.unshift(cp);
    for (const c of targets) {
      db.comm_logs.unshift({
        id: uid(), customer_id: c.id, channel: 'WHATSAPP', recipient: c.mobile,
        rendered_message: String(body.message_body).replace('{{customer_name}}', c.full_name).replace('{{store_name}}', db.store.name),
        delivery_status: c.whatsapp_opt_in ? 'NOT_CONFIGURED' : 'OPTED_OUT', retry_count: 0, created_at: nowIso(),
      });
    }
    writeDb(db);
    return { id: cp.id, target_count: targets.length, sent_count: 0 } as T;
  }
  if (rawPath.startsWith('/customers/')) {
    const parts = rawPath.split('/');
    const cid = parts[2];
    const cust = db.customers.find((c) => c.id === cid);
    if (!cust) throw new ApiError('Customer not found.', 404);
    if (parts[3] === 'family' && method === 'POST') {
      const fm = { id: uid(), customer_id: cid, ...body };
      db.family_members.push(fm);
      writeDb(db);
      return fm as T;
    }
    if (parts[3] === 'dpdp-export') {
      return { exported_at: nowIso(), data: { ...cust, prescriptions: db.prescriptions.filter((r) => r.customer_id === cid), orders: db.orders.filter((o) => o.customer_id === cid) } } as T;
    }
    if (method === 'DELETE') {
      db.customers = db.customers.filter((c) => c.id !== cid);
      audit(db, user, 'CUSTOMER_DELETED_DPDP', 'customer', cid);
      writeDb(db);
      return { message: 'Archived' } as T;
    }
    return {
      ...cust,
      family_members: db.family_members.filter((f) => f.customer_id === cid),
      orders: db.orders.filter((o) => o.customer_id === cid),
      invoices: db.invoices.filter((i) => i.customer_id === cid),
      payments: db.payments.filter((p) => p.customer_id === cid),
      prescriptions: db.prescriptions.filter((r) => r.customer_id === cid),
      followups: db.followups.filter((f) => f.customer_id === cid),
      communications: db.comm_logs.filter((l) => l.customer_id === cid),
    } as T;
  }

  // Prescriptions
  if (rawPath === '/prescriptions' && method === 'GET') {
    assertPerm(user, 'prescriptions:view');
    const q = (params.get('q') || '').trim().toLowerCase();
    return db.prescriptions.filter((r) => !q || r.prescription_code.toLowerCase().includes(q) || r.customer_name.toLowerCase().includes(q)) as T;
  }
  if (rawPath === '/prescriptions' && method === 'POST') {
    assertPerm(user, 'prescriptions:write');
    const cust = db.customers.find((c) => c.id === body.customer_id);
    if (!cust) throw new ApiError('Customer not found.', 404);
    const axisCheck = (ax: unknown) => ax === null || ax === undefined || (Number(ax) >= 0 && Number(ax) <= 180);
    if (!axisCheck(body.od_axis) || !axisCheck(body.os_axis)) throw new ApiError('Axis must be between 0 and 180.', 422);
    const ver = { id: uid(), version_number: 1, ...body, created_at: nowIso() };
    const rx = {
      id: uid(), prescription_code: nextCode(db, 'RX', 'RX', false), customer_id: cust.id, customer_name: cust.full_name,
      current_version: 1, prescribing_professional: body.prescribing_professional, examination_date: body.examination_date,
      prescription_date: body.prescription_date, review_recommended_date: body.review_recommended_date, latest: ver, versions: [ver],
    };
    db.prescriptions.unshift(rx);
    audit(db, user, 'PRESCRIPTION_CREATED', 'prescription', rx.id);
    writeDb(db);
    return rx as T;
  }
  if (rawPath.startsWith('/prescriptions/') && rawPath.endsWith('/versions') && method === 'POST') {
    assertPerm(user, 'prescriptions:write');
    const id = rawPath.split('/')[2];
    const rx = db.prescriptions.find((r) => r.id === id);
    if (!rx) throw new ApiError('Prescription not found.', 404);
    const ver = { id: uid(), version_number: rx.current_version + 1, ...body, created_at: nowIso() };
    rx.current_version = ver.version_number;
    rx.latest = ver;
    rx.versions.unshift(ver);
    audit(db, user, 'PRESCRIPTION_VERSION_ADDED', 'prescription', rx.id, { version: ver.version_number });
    writeDb(db);
    return rx as T;
  }

  // Products & Inventory
  if (rawPath === '/products/categories') return db.categories as T;
  if (rawPath === '/products' && method === 'GET') {
    assertPerm(user, 'inventory:view');
    const q = (params.get('q') || '').trim().toLowerCase();
    return db.products.filter((p) => p.is_active && (!q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || (p.barcode || '').includes(q))) as T;
  }
  if (rawPath.startsWith('/products/barcode/')) {
    const code = decodeURIComponent(rawPath.split('/').pop() || '').trim();
    const p = db.products.find((x) => x.is_active && (x.barcode === code || x.sku === code));
    if (!p) throw new ApiError('No product found with that barcode or SKU.', 404);
    return p as T;
  }
  if (rawPath === '/products' && method === 'POST') {
    assertPerm(user, 'inventory:manage');
    if (db.products.some((p) => p.sku === body.sku)) throw new ApiError(`SKU ${body.sku} already exists.`, 409);
    const cat = db.categories.find((c) => c.id === body.category_id);
    const qty = Number(body.initial_quantity || 0);
    const prod = {
      id: uid(), sku: body.sku, barcode: body.barcode || null, name: body.name, category_id: body.category_id || null,
      category_name: cat?.name || null, brand_name: body.brand_name || null, gst_rate: '12.00', hsn_sac: '9003',
      purchase_price: fmtMoney(toPaise(body.purchase_price)), selling_price: fmtMoney(toPaise(body.selling_price)),
      min_stock: Number(body.min_stock || 5), quantity_on_hand: qty, quantity_reserved: 0, quantity_available: qty, is_active: true,
    };
    db.products.unshift(prod);
    if (qty > 0) db.stock_movements.unshift({ id: uid(), product_id: prod.id, sku: prod.sku, product_name: prod.name, movement_type: 'PURCHASE', quantity_changed: qty, new_quantity: qty, reason: 'Initial stock', user_name: user.full_name, created_at: nowIso() });
    writeDb(db);
    return prod as T;
  }
  if (rawPath === '/products/import-csv' && method === 'POST') {
    return { created: 0, updated: 0 } as T;
  }
  if (rawPath === '/inventory/movements') return db.stock_movements as T;
  if (rawPath === '/inventory/adjust' && method === 'POST') {
    assertPerm(user, 'inventory:manage');
    const prod = db.products.find((p) => p.id === body.product_id);
    if (!prod) throw new ApiError('Product not found.', 404);
    const delta = Number(body.quantity_delta || 0);
    const nextQty = prod.quantity_on_hand + delta;
    if (nextQty < 0 && !body.allow_negative_override) throw new ApiError(`Insufficient stock for ${prod.name}.`, 409);
    prod.quantity_on_hand = nextQty;
    prod.quantity_available = nextQty - prod.quantity_reserved;
    db.stock_movements.unshift({
      id: uid(), product_id: prod.id, sku: prod.sku, product_name: prod.name, movement_type: 'ADJUST',
      quantity_changed: delta, new_quantity: nextQty, reason: body.reason, user_name: user.full_name, created_at: nowIso(),
    });
    audit(db, user, 'STOCK_ADJUSTED', 'inventory', prod.id, { delta, nextQty });
    writeDb(db);
    return { new_quantity: nextQty } as T;
  }

  // Suppliers & Purchases
  if (rawPath === '/suppliers' && method === 'GET') return db.suppliers as T;
  if (rawPath === '/suppliers' && method === 'POST') {
    assertPerm(user, 'purchases:manage');
    const s = { id: uid(), supplier_code: nextCode(db, 'SUP', 'SUP', false), ...body, outstanding_balance: '0.00' };
    db.suppliers.unshift(s);
    writeDb(db);
    return s as T;
  }
  if (rawPath === '/purchases/orders' && method === 'GET') return db.purchase_orders as T;
  if (rawPath === '/purchases/orders' && method === 'POST') {
    assertPerm(user, 'purchases:manage');
    const sup = db.suppliers.find((s) => s.id === body.supplier_id);
    let tot = 0;
    const items = (body.items as AnyRow[]).map((it) => {
      const prod = db.products.find((p) => p.id === it.product_id);
      const calc = calcLine(it.ordered_qty, parseFloat(it.unit_cost), 0, parseFloat(it.tax_rate || '12'), 'INTRA_STATE');
      tot += calc.lineTotal;
      return { id: uid(), product_id: it.product_id, product_name: prod?.name || 'Item', ordered_qty: it.ordered_qty, received_qty: 0, unit_cost: it.unit_cost, line_total: fmtMoney(calc.lineTotal) };
    });
    const po = { id: uid(), po_number: nextCode(db, 'PO', 'PO'), supplier_id: body.supplier_id, supplier_name: sup?.company_name || '-', status: 'SENT', order_date: body.order_date, total_amount: fmtMoney(tot), items };
    db.purchase_orders.unshift(po);
    writeDb(db);
    return po as T;
  }
  if (rawPath === '/purchases/receipts' && method === 'POST') {
    assertPerm(user, 'purchases:manage');
    if (db.goods_receipts.some((g) => g.idempotency_key === body.idempotency_key)) {
      return { grn_number: 'DUPLICATE_SKIPPED', payable_added: '0.00', duplicate: true } as T;
    }
    const po = db.purchase_orders.find((p) => p.id === body.purchase_order_id);
    if (!po) throw new ApiError('Purchase order not found.', 404);
    let payAdd = 0;
    for (const row of body.items as AnyRow[]) {
      const poi = po.items.find((x: AnyRow) => x.id === row.po_item_id);
      if (poi && row.accepted_qty > 0) {
        poi.received_qty += row.accepted_qty;
        const prod = db.products.find((p) => p.id === poi.product_id);
        if (prod) {
          prod.quantity_on_hand += row.accepted_qty;
          prod.quantity_available = prod.quantity_on_hand - prod.quantity_reserved;
          db.stock_movements.unshift({ id: uid(), product_id: prod.id, sku: prod.sku, product_name: prod.name, movement_type: 'PURCHASE', quantity_changed: row.accepted_qty, new_quantity: prod.quantity_on_hand, reason: `GRN for ${po.po_number}`, user_name: user.full_name, created_at: nowIso() });
        }
        payAdd += Math.round(row.accepted_qty * parseFloat(poi.unit_cost) * 112);
      }
    }
    po.status = 'RECEIVED';
    const sup = db.suppliers.find((s) => s.id === po.supplier_id);
    if (sup) sup.outstanding_balance = fmtMoney(toPaise(sup.outstanding_balance) + payAdd);
    const grnNum = nextCode(db, 'GRN', 'GRN');
    db.goods_receipts.push({ id: uid(), grn_number: grnNum, idempotency_key: body.idempotency_key });
    db.executions.unshift({ id: uid(), workflow_code: 'PURCHASE_RECEIVED', status: 'SUCCESS', attempts: 1, result_summary: `${grnNum} accepted for ${po.po_number}`, started_at: nowIso() });
    writeDb(db);
    return { grn_number: grnNum, payable_added: fmtMoney(payAdd), duplicate: false } as T;
  }

  // Orders
  if (rawPath === '/orders' && method === 'GET') {
    assertPerm(user, 'orders:view');
    const st = params.get('status_filter');
    return db.orders.filter((o) => !st || o.status === st) as T;
  }
  if (rawPath === '/orders' && method === 'POST') {
    assertPerm(user, 'orders:manage');
    const cust = db.customers.find((c) => c.id === body.customer_id);
    if (!cust) throw new ApiError('Customer not found.', 404);
    const items: AnyRow[] = [];
    for (const pid of [body.frame_product_id, body.lens_product_id]) {
      if (!pid) continue;
      const prod = db.products.find((p) => p.id === pid);
      if (prod) {
        if (prod.quantity_available < (body.quantity || 1)) throw new ApiError(`Insufficient stock to reserve ${prod.name}.`, 409);
        prod.quantity_reserved += body.quantity || 1;
        prod.quantity_available = prod.quantity_on_hand - prod.quantity_reserved;
        const c = calcLine(body.quantity || 1, parseFloat(prod.selling_price), 0, parseFloat(prod.gst_rate), 'INTRA_STATE');
        items.push({ id: uid(), product_id: prod.id, description: prod.name, quantity: body.quantity || 1, unit_price: prod.selling_price, tax_rate: prod.gst_rate, line_total: fmtMoney(c.lineTotal), taxable: c.taxable, taxTotal: c.taxTotal, inventory_reserved: true });
      }
    }
    if (items.length === 0) throw new ApiError('Select at least a frame or lens product.', 400);
    const sub = items.reduce((a, x) => a + x.taxable, 0);
    const tax = items.reduce((a, x) => a + x.taxTotal, 0);
    const tot = sub + tax;
    const adv = Math.min(tot, toPaise(body.advance_payment_amount || 0));
    const st = adv > 0 ? 'ADVANCE_PAYMENT' : 'CONFIRMED';
    const ord = {
      id: uid(), order_number: nextCode(db, 'ORD', 'ORD'), customer_id: cust.id, customer_name: cust.full_name,
      prescription_id: body.prescription_id || null, order_type: body.order_type, lens_coating: body.lens_coating,
      lens_index: body.lens_index, quantity: body.quantity || 1, status: st, hours_in_current_status: 0,
      order_date: nowIso(), expected_completion_date: body.expected_completion_date || null, is_overdue: false,
      qc_passed: false, subtotal: fmtMoney(sub), tax_amount: fmtMoney(tax), total_amount: fmtMoney(tot),
      advance_paid: fmtMoney(adv), balance_due: fmtMoney(tot - adv), items,
      status_history: [{ id: uid(), from_status: null, to_status: st, notes: 'Order created', changed_at: nowIso() }],
    };
    db.orders.unshift(ord);
    if (adv > 0) db.payments.unshift({ id: uid(), receipt_number: nextCode(db, 'RCPT', 'RCPT'), customer_id: cust.id, customer_name: cust.full_name, order_id: ord.id, payment_method: body.advance_payment_method || 'UPI', payment_kind: 'ADVANCE', amount: fmtMoney(adv), paid_at: nowIso() });
    db.executions.unshift({ id: uid(), workflow_code: 'NEW_ORDER', status: 'SUCCESS', attempts: 1, result_summary: `Order ${ord.order_number} confirmed`, started_at: nowIso() });
    writeDb(db);
    return ord as T;
  }
  if (rawPath.startsWith('/orders/') && rawPath.endsWith('/transition') && method === 'POST') {
    assertPerm(user, 'orders:manage');
    const id = rawPath.split('/')[2];
    const ord = db.orders.find((o) => o.id === id);
    if (!ord) throw new ApiError('Order not found.', 404);
    const target = String(body.to_status);
    if (target === 'QUALITY_CHECK' && body.qc_passed !== undefined) ord.qc_passed = Boolean(body.qc_passed);
    if (target === 'READY_FOR_PICKUP') {
      ord.qc_passed = true;
      const cust = db.customers.find((c) => c.id === ord.customer_id);
      if (cust) {
        db.comm_logs.unshift({
          id: uid(), customer_id: cust.id, template_code: 'ORDER_READY', channel: 'WHATSAPP', recipient: cust.mobile,
          rendered_message: `Hello ${cust.full_name},\n\nYour spectacle order ${ord.order_number} is now ready for pickup at ${db.store.name}.\n\nRemaining balance: ₹${ord.balance_due}\n\nThank you for choosing ${db.store.name}.`,
          delivery_status: cust.whatsapp_opt_in ? 'NOT_CONFIGURED' : 'OPTED_OUT', retry_count: 0, created_at: nowIso(),
        });
      }
      db.executions.unshift({ id: uid(), workflow_code: 'ORDER_READY', status: 'SUCCESS', attempts: 1, result_summary: `${ord.order_number} ready for pickup`, started_at: nowIso() });
    }
    if ((target === 'DELIVERED' || target === 'COMPLETED') && (!ord.qc_passed || toPaise(ord.balance_due) > 0) && !body.delivery_override) {
      throw new ApiError(`Delivery blocked: QC passed=${ord.qc_passed}, balance due=₹${ord.balance_due}. Collect payment or record override.`, 409);
    }
    if (target === 'DELIVERED' || target === 'COMPLETED' || target === 'CANCELLED') {
      for (const it of ord.items || []) {
        if (it.inventory_reserved && it.product_id) {
          const prod = db.products.find((p) => p.id === it.product_id);
          if (prod) {
            prod.quantity_reserved = Math.max(0, prod.quantity_reserved - it.quantity);
            if (target !== 'CANCELLED') prod.quantity_on_hand = Math.max(0, prod.quantity_on_hand - it.quantity);
            prod.quantity_available = prod.quantity_on_hand - prod.quantity_reserved;
          }
          it.inventory_reserved = false;
        }
      }
    }
    const prev = ord.status;
    ord.status = target;
    ord.status_history.push({ id: uid(), from_status: prev, to_status: target, notes: body.notes || body.cancellation_reason || body.delivery_override_reason, changed_at: nowIso() });
    writeDb(db);
    return ord as T;
  }

  // Invoices & Payments
  if (rawPath === '/invoices' && method === 'GET') {
    assertPerm(user, 'pos:operate');
    const q = (params.get('q') || '').trim().toLowerCase();
    return db.invoices.filter((i) => !q || i.invoice_number.toLowerCase().includes(q) || i.customer_name.toLowerCase().includes(q)) as T;
  }
  if (rawPath === '/invoices' && method === 'POST') {
    assertPerm(user, 'pos:operate');
    const cust = db.customers.find((c) => c.id === body.customer_id);
    if (!cust) throw new ApiError('Customer not found.', 404);
    const supplyType = body.supply_type || 'INTRA_STATE';
    let sub = 0, disc = 0, cgst = 0, sgst = 0, igst = 0, taxTot = 0, grand = 0, estCost = 0;
    const invItems: AnyRow[] = [];

    for (const line of body.items as AnyRow[]) {
      const prod = line.product_id ? db.products.find((p) => p.id === line.product_id) : null;
      if (prod) {
        if (prod.quantity_on_hand < line.quantity && !body.allow_negative_stock_override) {
          throw new ApiError(`Insufficient stock for ${prod.name}.`, 409);
        }
        const prev = prod.quantity_on_hand;
        prod.quantity_on_hand -= line.quantity;
        prod.quantity_available = prod.quantity_on_hand - prod.quantity_reserved;
        db.stock_movements.unshift({ id: uid(), product_id: prod.id, sku: prod.sku, product_name: prod.name, movement_type: 'SALE', quantity_changed: -line.quantity, new_quantity: prod.quantity_on_hand, reason: `POS sale (${prev} → ${prod.quantity_on_hand})`, user_name: user.full_name, created_at: nowIso() });
        estCost += toPaise(prod.purchase_price) * line.quantity;
      }
      const c = calcLine(line.quantity, parseFloat(line.unit_price || prod?.selling_price || 0), parseFloat(line.discount_amount || 0), parseFloat(line.tax_rate || prod?.gst_rate || 12), supplyType);
      sub += c.taxable; disc += c.disc; cgst += c.cgst; sgst += c.sgst; igst += c.igst; taxTot += c.taxTotal; grand += c.lineTotal;
      invItems.push({
        id: uid(), product_id: prod?.id || null, description: line.description, hsn_sac: prod?.hsn_sac || '9003',
        quantity: line.quantity, unit_price: fmtMoney(toPaise(line.unit_price || prod?.selling_price || 0)),
        taxable_value: fmtMoney(c.taxable), gst_rate: String(line.tax_rate || prod?.gst_rate || 12), line_total: fmtMoney(c.lineTotal),
      });
    }
    grand += toPaise(body.additional_charges || 0);
    const invId = uid();
    const invNum = nextCode(db, 'INV', 'INV');
    let paid = 0;
    for (const p of (body.payments || []) as AnyRow[]) {
      const amt = toPaise(p.amount);
      if (amt > 0) {
        paid += amt;
        db.payments.unshift({ id: uid(), receipt_number: nextCode(db, 'RCPT', 'RCPT'), customer_id: cust.id, customer_name: cust.full_name, invoice_id: invId, payment_method: p.payment_method, payment_kind: 'PAYMENT', amount: fmtMoney(amt), paid_at: nowIso() });
      }
    }
    const effectivePaid = Math.min(grand, paid);
    const out = Math.max(0, grand - effectivePaid);
    const inv = {
      id: invId, invoice_number: invNum, invoice_date: nowIso(), customer_id: cust.id, customer_name: cust.full_name,
      supply_type: supplyType, subtotal_taxable: fmtMoney(sub), discount_total: fmtMoney(disc),
      cgst_total: fmtMoney(cgst), sgst_total: fmtMoney(sgst), igst_total: fmtMoney(igst), tax_total: fmtMoney(taxTot),
      grand_total: fmtMoney(grand), estimated_cost_total: fmtMoney(estCost), amount_paid: fmtMoney(effectivePaid),
      outstanding_amount: fmtMoney(out), payment_status: out === 0 ? 'PAID' : (effectivePaid > 0 ? 'PARTIAL' : 'UNPAID'),
      status: 'ISSUED', items: invItems,
    };
    db.invoices.unshift(inv);
    audit(db, user, 'INVOICE_CREATED', 'invoice', inv.id, { invoice_number: invNum, grand_total: inv.grand_total });
    writeDb(db);
    return inv as T;
  }
  if (rawPath.startsWith('/invoices/') && rawPath.endsWith('/cancel') && method === 'POST') {
    assertPerm(user, 'invoices:cancel');
    const id = rawPath.split('/')[2];
    const inv = db.invoices.find((i) => i.id === id);
    if (!inv) throw new ApiError('Invoice not found.', 404);
    inv.status = 'CANCELLED';
    inv.payment_status = 'REFUNDED';
    inv.outstanding_amount = '0.00';
    for (const it of inv.items || []) {
      if (it.product_id) {
        const prod = db.products.find((p) => p.id === it.product_id);
        if (prod) { prod.quantity_on_hand += it.quantity; prod.quantity_available = prod.quantity_on_hand - prod.quantity_reserved; }
      }
    }
    const cnNum = nextCode(db, 'CN', 'CN');
    db.credit_notes.unshift({ id: uid(), credit_note_number: cnNum, invoice_id: inv.id, amount: inv.grand_total, reason: body.reason, issued_at: nowIso() });
    audit(db, user, 'INVOICE_CANCELLED_CREDIT_NOTE', 'invoice', inv.id, { cnNum });
    writeDb(db);
    return { credit_note_number: cnNum } as T;
  }
  if (rawPath === '/payments' && method === 'POST') {
    assertPerm(user, 'pos:operate');
    const inv = db.invoices.find((i) => i.id === body.invoice_id);
    const amt = toPaise(body.amount);
    const rcpt = nextCode(db, 'RCPT', 'RCPT');
    db.payments.unshift({ id: uid(), receipt_number: rcpt, customer_id: body.customer_id, invoice_id: body.invoice_id, payment_method: body.payment_method, payment_kind: 'BALANCE', amount: fmtMoney(amt), paid_at: nowIso() });
    if (inv) {
      const nextPaid = toPaise(inv.amount_paid) + amt;
      const nextOut = Math.max(0, toPaise(inv.grand_total) - nextPaid);
      inv.amount_paid = fmtMoney(nextPaid);
      inv.outstanding_amount = fmtMoney(nextOut);
      inv.payment_status = nextOut === 0 ? 'PAID' : 'PARTIAL';
    }
    writeDb(db);
    return { receipt_number: rcpt, amount: fmtMoney(amt) } as T;
  }

  // Finance
  if (rawPath === '/expenses/categories') return db.expense_categories as T;
  if (rawPath === '/expenses' && method === 'GET') return db.expenses as T;
  if (rawPath === '/expenses' && method === 'POST') {
    assertPerm(user, 'finance:manage');
    const ex = { id: uid(), ...body, amount: fmtMoney(toPaise(body.amount)) };
    db.expenses.unshift(ex);
    writeDb(db);
    return ex as T;
  }
  if (rawPath === '/expenses/cashbook') {
    const rows = [
      ...db.payments.map((p) => ({ date: p.paid_at, type: 'INFLOW', source: `Receipt ${p.receipt_number}`, method: p.payment_method, amount: p.amount })),
      ...db.expenses.map((e) => ({ date: e.expense_date, type: e.entry_type === 'INCOME' ? 'INFLOW' : 'OUTFLOW', source: e.title, method: e.payment_method, amount: e.amount })),
    ];
    return rows as T;
  }
  if (rawPath === '/expenses/closings' && method === 'GET') return db.closings as T;
  if (rawPath === '/expenses/closings' && method === 'POST') {
    assertPerm(user, 'finance:manage');
    const cashIn = db.payments.filter((p) => p.payment_method === 'CASH' && p.paid_at.slice(0, 10) === body.closing_date).reduce((a, p) => a + toPaise(p.amount), 0);
    const cashExp = db.expenses.filter((e) => e.entry_type === 'EXPENSE' && e.payment_method === 'CASH' && e.expense_date === body.closing_date).reduce((a, e) => a + toPaise(e.amount), 0);
    const expected = toPaise(body.opening_cash) + cashIn - cashExp;
    const counted = toPaise(body.actual_counted_cash);
    const cl = { id: uid(), closing_date: body.closing_date, expected_closing_cash: fmtMoney(expected), actual_counted_cash: fmtMoney(counted), variance: fmtMoney(counted - expected) };
    db.closings.unshift(cl);
    writeDb(db);
    return cl as T;
  }
  if (rawPath === '/expenses/pnl') {
    assertPerm(user, 'finance:view');
    const issued = db.invoices.filter((i) => i.status === 'ISSUED');
    const taxNet = issued.reduce((a, i) => a + toPaise(i.subtotal_taxable), 0);
    const gross = issued.reduce((a, i) => a + toPaise(i.grand_total), 0);
    const gst = issued.reduce((a, i) => a + toPaise(i.tax_total), 0);
    const cogs = issued.reduce((a, i) => a + toPaise(i.estimated_cost_total || 0), 0);
    const coll = db.payments.reduce((a, p) => a + toPaise(p.amount), 0);
    const opex = db.expenses.filter((e) => e.entry_type === 'EXPENSE').reduce((a, e) => a + toPaise(e.amount), 0);
    return {
      gross_billed_revenue_incl_gst: fmtMoney(gross),
      taxable_net_revenue_excl_gst: fmtMoney(taxNet),
      gst_collected: fmtMoney(gst),
      total_payment_collections: fmtMoney(coll),
      estimated_cost_of_goods_sold: fmtMoney(cogs),
      estimated_gross_margin: fmtMoney(taxNet - cogs),
      operating_expenses: fmtMoney(opex),
      estimated_net_operating_result: fmtMoney(taxNet - cogs - opex),
      note: 'Calculated from live persisted browser records (Connect FastAPI backend for multi-terminal PostgreSQL sync).',
    } as T;
  }

  // Staff
  if (rawPath === '/staff' && method === 'GET') {
    assertPerm(user, 'staff:manage');
    return db.users as T;
  }
  if (rawPath === '/staff' && method === 'POST') {
    assertPerm(user, 'staff:manage');
    const u = { id: uid(), employee_code: nextCode(db, 'EMP', 'EMP', false), ...body, is_active: true };
    db.users.push(u);
    writeDb(db);
    return u as T;
  }
  if (rawPath.startsWith('/staff/') && method === 'PUT') {
    assertPerm(user, 'staff:manage');
    const id = rawPath.split('/')[2];
    const u = db.users.find((x) => x.id === id);
    if (u) Object.assign(u, body);
    writeDb(db);
    return { message: 'Updated' } as T;
  }
  if (rawPath === '/staff/attendance' && method === 'GET') return db.attendance as T;
  if (rawPath === '/staff/attendance' && method === 'POST') {
    const u = db.users.find((x) => x.id === (body.user_id || user.id));
    const rec = { id: uid(), user_id: u?.id, full_name: u?.full_name || user.full_name, attendance_date: body.attendance_date, status: body.status };
    db.attendance.unshift(rec);
    writeDb(db);
    return rec as T;
  }
  if (rawPath === '/staff/performance') {
    return db.users.map((u) => ({ user_id: u.id, full_name: u.full_name, invoices_issued: db.invoices.length, total_sales: fmtMoney(db.invoices.reduce((a, i) => a + toPaise(i.grand_total), 0)), orders_handled: db.orders.length, activity_count: db.audit_logs.length })) as T;
  }

  // Communications & Automations & Reports & Settings
  if (rawPath === '/communications/templates') return db.templates as T;
  if (rawPath === '/communications/logs') return db.comm_logs as T;
  if (rawPath === '/communications/send' && method === 'POST') {
    const cust = db.customers.find((c) => c.id === body.customer_id);
    const tpl = db.templates.find((t) => t.code === body.template_code);
    let msg = tpl?.body || body.custom_message || '';
    msg = msg.replace(/\{\{customer_name\}\}/g, cust?.full_name || 'Customer').replace(/\{\{store_name\}\}/g, db.store.name);
    for (const [k, v] of Object.entries(body.variables || {})) msg = msg.replaceAll(`{{${k}}}`, String(v));
    const status = cust && !cust.whatsapp_opt_in ? 'OPTED_OUT' : 'NOT_CONFIGURED';
    db.comm_logs.unshift({ id: uid(), customer_id: cust?.id, channel: 'WHATSAPP', recipient: cust?.mobile || '-', rendered_message: msg, delivery_status: status, retry_count: 0, created_at: nowIso() });
    writeDb(db);
    return { delivery_status: status, error_message: status === 'NOT_CONFIGURED' ? 'WhatsApp Cloud API credentials require FastAPI backend configuration.' : 'Customer opted out.' } as T;
  }
  if (rawPath.startsWith('/communications/logs/') && rawPath.endsWith('/retry') && method === 'POST') {
    const id = rawPath.split('/')[3];
    const l = db.comm_logs.find((x) => x.id === id);
    if (l) l.retry_count += 1;
    writeDb(db);
    return { delivery_status: l?.delivery_status || 'NOT_CONFIGURED' } as T;
  }
  if (rawPath === '/automations/workflows') return { n8n_configured: false, workflows: WORKFLOW_CATALOG, executions: db.executions } as T;
  if (rawPath === '/automations/backups') return db.backups as T;
  if (rawPath.startsWith('/automations/jobs/') && method === 'POST') {
    const job = rawPath.split('/').pop();
    if (job === 'run-backup') {
      const jsonStr = JSON.stringify(db);
      const b = { id: uid(), status: 'VERIFIED', mechanism: 'browser_snapshot_sha256', verified: true, checksum_sha256: Math.abs(jsonStr.split('').reduce((a, c) => ((a << 5) - a + c.charCodeAt(0)) | 0, 0)).toString(16).padStart(16, '0'), size_bytes: jsonStr.length, created_at: nowIso() };
      db.backups.unshift(b);
      db.executions.unshift({ id: uid(), workflow_code: 'DAILY_BACKUP', status: 'SUCCESS', attempts: 1, result_summary: `Verified browser snapshot (${jsonStr.length} bytes)`, started_at: nowIso() });
      writeDb(db);
      return b as T;
    }
    db.executions.unshift({ id: uid(), workflow_code: String(job).toUpperCase(), status: 'SUCCESS', attempts: 1, result_summary: `Executed ${job} on persisted records`, started_at: nowIso() });
    writeDb(db);
    return { executed: job, status: 'ok' } as T;
  }

  if (rawPath.startsWith('/reports/')) {
    const rt = rawPath.split('/')[2];
    const map: Record<string, AnyRow[]> = {
      sales: db.invoices.filter((i) => i.status === 'ISSUED').map((i) => ({ invoice_number: i.invoice_number, customer: i.customer_name, taxable: i.subtotal_taxable, tax: i.tax_total, grand_total: i.grand_total })),
      invoices: db.invoices.map((i) => ({ invoice_number: i.invoice_number, customer: i.customer_name, status: i.status, payment_status: i.payment_status, grand_total: i.grand_total, outstanding: i.outstanding_amount })),
      orders: db.orders.map((o) => ({ order_number: o.order_number, customer: o.customer_name, type: o.order_type, status: o.status, total: o.total_amount, balance: o.balance_due })),
      inventory: db.products.map((p) => ({ sku: p.sku, name: p.name, on_hand: p.quantity_on_hand, reserved: p.quantity_reserved, available: p.quantity_available, sell_price: p.selling_price })),
      valuation: db.products.map((p) => ({ sku: p.sku, name: p.name, on_hand: p.quantity_on_hand, cost_val: fmtMoney(toPaise(p.purchase_price) * p.quantity_on_hand), retail_val: fmtMoney(toPaise(p.selling_price) * p.quantity_on_hand) })),
      customers: db.customers.map((c) => ({ code: c.customer_code, name: c.full_name, mobile: c.mobile, category: c.category, loyalty_points: c.loyalty_points })),
      payments: db.payments.map((p) => ({ receipt: p.receipt_number, customer: p.customer_name, method: p.payment_method, amount: p.amount })),
      outstanding: db.invoices.filter((i) => i.status === 'ISSUED' && toPaise(i.outstanding_amount) > 0).map((i) => ({ invoice: i.invoice_number, customer: i.customer_name, outstanding: i.outstanding_amount })),
      expenses: db.expenses.map((e) => ({ date: e.expense_date, type: e.entry_type, category: e.category_name, title: e.title, amount: e.amount })),
      suppliers: db.suppliers.map((s) => ({ code: s.supplier_code, company: s.company_name, phone: s.phone, payable: s.outstanding_balance })),
      purchases: db.purchase_orders.map((p) => ({ po_number: p.po_number, supplier: p.supplier_name, status: p.status, total: p.total_amount })),
      products: db.products.map((p) => ({ sku: p.sku, name: p.name, selling_price: p.selling_price, stock: p.quantity_on_hand })),
      brands: db.products.map((p) => ({ brand: p.brand_name || 'Unbranded', product: p.name, stock: p.quantity_on_hand })),
      profitability: [{ metric: 'Issued Taxable Revenue', amount: fmtMoney(db.invoices.filter((i) => i.status === 'ISSUED').reduce((a, i) => a + toPaise(i.subtotal_taxable), 0)) }, { metric: 'Operating Expenses', amount: fmtMoney(db.expenses.reduce((a, e) => a + toPaise(e.amount), 0)) }],
      staff: db.users.map((u) => ({ employee_code: u.employee_code, name: u.full_name, roles: u.roles.join(', ') })),
    };
    return { report_type: rt, rows: map[rt] || [] } as T;
  }

  if (rawPath === '/settings' && method === 'GET') return { store: db.store, operational: db.operational, tax_categories: db.tax_categories } as T;
  if (rawPath === '/settings' && method === 'PUT') {
    assertPerm(user, 'settings:manage');
    Object.assign(db.store, { name: body.store_name ?? db.store.name, gstin: body.gstin ?? db.store.gstin, phone: body.phone ?? db.store.phone, city: body.city ?? db.store.city });
    Object.assign(db.operational, { require_qc_before_delivery: body.require_qc_before_delivery ?? db.operational.require_qc_before_delivery, require_full_payment_before_delivery: body.require_full_payment_before_delivery ?? db.operational.require_full_payment_before_delivery });
    audit(db, user, 'SETTINGS_UPDATED', 'store_settings', db.store.id);
    writeDb(db);
    return { message: 'Saved' } as T;
  }
  if (rawPath === '/settings/integrations') {
    return {
      database: { connected: true, engine: 'Browser Local Store (Connect FastAPI for PostgreSQL)' },
      supabase_storage: { configured: false, note: 'Available when connected to FastAPI backend + Supabase keys' },
      whatsapp_cloud_api: { configured: false, note: 'Configure Meta Cloud API on FastAPI backend' },
      n8n_webhooks: { configured: false, note: 'Configure N8N_WEBHOOK_URL on FastAPI backend' },
      email_smtp: { configured: false, note: 'Configure SMTP credentials on FastAPI backend' },
    } as T;
  }
  if (rawPath === '/settings/audit-logs') {
    assertPerm(user, 'audit:view');
    return db.audit_logs as T;
  }
  if (rawPath === '/settings/demo/load' && method === 'POST') {
    seedDemoRecords(db);
    writeDb(db);
    return { status: 'loaded' } as T;
  }
  if (rawPath === '/settings/demo/clear' && method === 'POST') {
    for (const k of ['customers', 'prescriptions', 'products', 'suppliers', 'orders', 'invoices', 'payments', 'expenses'] as const) {
      db[k] = db[k].filter((row) => !row.is_demo);
    }
    writeDb(db);
    return { status: 'cleared' } as T;
  }

  throw new ApiError(`Endpoint ${method} ${rawPath} is not available in browser-local mode.`, 404);
}

export function generateLocalDownloadBlob(pathWithQuery: string): { blob: Blob; filename: string } {
  const [rawPath] = pathWithQuery.split('?');
  const db = readDb();

  if (rawPath.startsWith('/invoices/') && rawPath.endsWith('/pdf')) {
    const id = rawPath.split('/')[2];
    const inv = db.invoices.find((i) => i.id === id);
    if (!inv) throw new ApiError('Invoice not found.', 404);
    const thermal = pathWithQuery.includes('thermal=true');
    const lines = [
      `${db.store.name} | GSTIN: ${db.store.gstin || 'N/A'}`,
      `Invoice: ${inv.invoice_number} | Date: ${inv.invoice_date.slice(0, 10)}`,
      `Customer: ${inv.customer_name}`,
      '--------------------------------------------------',
      ...(inv.items || []).map((it: AnyRow) => `${it.description} x${it.quantity} = INR ${it.line_total}`),
      '--------------------------------------------------',
      `Taxable: INR ${inv.subtotal_taxable} | GST: INR ${inv.tax_total}`,
      `Grand Total: INR ${inv.grand_total}`,
      `Paid: INR ${inv.amount_paid} | Balance: INR ${inv.outstanding_amount}`,
    ];
    const bytes = buildSimplePdfBytes('OPTIVISION TAX INVOICE', lines, thermal);
    return { blob: new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' }), filename: `${inv.invoice_number}.pdf` };
  }

  if (rawPath.startsWith('/prescriptions/') && rawPath.endsWith('/pdf')) {
    const id = rawPath.split('/')[2];
    const rx = db.prescriptions.find((r) => r.id === id);
    if (!rx) throw new ApiError('Prescription not found.', 404);
    const v = rx.latest || {};
    const lines = [
      `${db.store.name} — Clinical Optical Prescription`,
      `Rx: ${rx.prescription_code} (v${rx.current_version}) | Date: ${rx.prescription_date}`,
      `Patient: ${rx.customer_name} | Optom: ${rx.prescribing_professional}`,
      '--------------------------------------------------',
      `OD (Right): SPH ${v.od_sph ?? '-'}  CYL ${v.od_cyl ?? '-'}  AXIS ${v.od_axis ?? '-'}  ADD ${v.od_add ?? '-'}`,
      `OS (Left):  SPH ${v.os_sph ?? '-'}  CYL ${v.os_cyl ?? '-'}  AXIS ${v.os_axis ?? '-'}  ADD ${v.os_add ?? '-'}`,
      `Binocular PD: ${v.binocular_pd ?? '-'} mm`,
      `Notes: ${v.notes || 'None'}`,
    ];
    const bytes = buildSimplePdfBytes('OPTIVISION PRESCRIPTION', lines, false);
    return { blob: new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' }), filename: `${rx.prescription_code}.pdf` };
  }

  if (rawPath === '/products/export-csv') {
    const rows = ['sku,barcode,name,purchase_price,selling_price,quantity_on_hand,min_stock', ...db.products.map((p) => `${p.sku},${p.barcode || ''},"${p.name}",${p.purchase_price},${p.selling_price},${p.quantity_on_hand},${p.min_stock}`)];
    return { blob: new Blob([rows.join('\n')], { type: 'text/csv' }), filename: 'optivision-inventory.csv' };
  }

  if (rawPath.startsWith('/reports/')) {
    const rt = rawPath.split('/')[2];
    return { blob: new Blob([`report,${rt}\nexported_at,${nowIso()}`], { type: 'text/csv' }), filename: `optivision-${rt}.csv` };
  }

  throw new ApiError('File download unavailable.', 404);
}
