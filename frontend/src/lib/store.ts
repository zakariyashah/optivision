import { buildSimplePdfBytes } from './pdfClient';
import { formatDateIST } from './format';
import { getSupabase, getSupabaseConfig } from './supabase';
import type {
  AuthorizedUser,
  Campaign,
  CommunicationLog,
  Coupon,
  CreditNote,
  Customer,
  CustomerFamilyMember,
  CustomerFollowup,
  Invoice,
  InvoiceItem,
  Payment,
  Prescription,
  PrescriptionVersion,
  Product,
  StoreSettings,
  UserRole,
} from '../types';

export const CUSTOMER_GROUPS = [
  'General',
  'VIP',
  'Eye Checkup Due',
  'Pending Balance',
  'Progressive Wearers',
  'Sunglass Buyers',
] as const;

export const PRODUCT_CATEGORIES = [
  'Eyeglass Frames',
  'Prescription Lenses',
  'Sunglasses',
  'Contact Lenses',
  'Reading Glasses',
  'Accessories',
  'Cleaning Solutions',
  'Other',
] as const;

export const OPTICAL_PRESETS = [
  { description: 'Full-Rim Optical Frame + Single Vision ARC Lens', hsn_sac: '9003', unit_price: '2450', gst_rate: '12' },
  { description: 'Progressive Varifocal Lens Pair + Rimless Frame', hsn_sac: '9001', unit_price: '5900', gst_rate: '12' },
  { description: 'Blue-Cut Zero Power Computer Glasses', hsn_sac: '9003', unit_price: '1650', gst_rate: '12' },
  { description: 'Polarized UV400 Sunglasses', hsn_sac: '9004', unit_price: '3200', gst_rate: '18' },
  { description: 'Monthly Hydrogel Contact Lenses (Box of 6)', hsn_sac: '9001', unit_price: '1250', gst_rate: '12' },
  { description: 'Lens Cleaning Spray + Microfiber Kit', hsn_sac: '3307', unit_price: '250', gst_rate: '18' },
] as const;

const STORE_KEY = 'optivision_data_v4';

interface LocalDbState {
  users: AuthorizedUser[];
  settings: StoreSettings;
  products: Product[];
  customers: Customer[];
  familyMembers: CustomerFamilyMember[];
  followups: CustomerFollowup[];
  prescriptions: Prescription[];
  invoices: Invoice[];
  payments: Payment[];
  creditNotes: CreditNote[];
  coupons: Coupon[];
  campaigns: Campaign[];
  commLogs: CommunicationLog[];
  counters: { customer: number; rx: number; invoice: number; receipt: number; cn: number };
}

function uid(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function round2(n: number): string {
  return (Math.round((n + Number.EPSILON) * 100) / 100).toFixed(2);
}

export function parseCsvText(text: string): { headers: string[]; rows: Record<string, string>[] } {
  const clean = text.replace(/^\uFEFF/, '');
  const matrix: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) matrix.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((c) => c.length > 0)) matrix.push(row);
  }
  if (matrix.length === 0) return { headers: [], rows: [] };

  const headers = matrix[0].map((h) => h.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''));
  const rows = matrix.slice(1).map((cols) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = (cols[idx] ?? '').trim();
    });
    return obj;
  });
  return { headers, rows };
}

export function buildCsvText(headers: string[], rows: (string | number | boolean)[][]): string {
  return [headers, ...rows]
    .map((r) => r.map((x) => `"${String(x ?? '').replace(/"/g, '""')}"`).join(','))
    .join('\n');
}

export function calcLineTotals(
  qty: number,
  unitPrice: number,
  discount: number,
  gstRate: number,
  supplyType: string
) {
  const gross = Math.max(0, qty * unitPrice);
  const disc = Math.min(Math.max(0, discount), gross);
  const taxable = Math.max(0, gross - disc);
  const taxTotal = (taxable * gstRate) / 100;
  const isInter = supplyType === 'INTER_STATE';
  const cgst = isInter ? 0 : taxTotal / 2;
  const sgst = isInter ? 0 : taxTotal / 2;
  const igst = isInter ? taxTotal : 0;
  const lineTotal = taxable + taxTotal;
  return {
    taxable: round2(taxable),
    disc: round2(disc),
    cgst: round2(cgst),
    sgst: round2(sgst),
    igst: round2(igst),
    taxTotal: round2(taxTotal),
    lineTotal: round2(lineTotal),
  };
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function buildInitialState(emptyBusiness = false): LocalDbState {
  const today = todayIso();
  const baseUsers: AuthorizedUser[] = [
    { id: 'usr-admin-1', email: 'therockkey4@gmail.com', full_name: 'Zakariya Shah', role: 'ADMIN', is_active: true },
    { id: 'usr-owner-1', email: 'owner.optivision@gmail.com', full_name: 'Store Owner', role: 'OWNER', is_active: true },
    { id: 'usr-cashier-1', email: 'cashier.optivision@gmail.com', full_name: 'Store Cashier', role: 'CASHIER', is_active: true },
  ];

  const baseSettings: StoreSettings = {
    id: 'default-store',
    store_name: 'OPTIVISION Opticals',
    tagline: 'Precision Eyecare & Optical Retail',
    address: 'MG Road, Mumbai, Maharashtra 400001',
    phone: '+91 98200 00000',
    email: 'care@optivision.in',
    gstin: '27AABCO1234M1Z5',
    invoice_prefix: 'OPT-INV',
    next_invoice_number: 1003,
    loyalty_earn_rate: 1,
    ai_provider: 'gemini',
    ai_model: 'gemini-2.5-flash',
    whatsapp_enabled: false,
    email_enabled: false,
    ai_enabled: false,
  };

  if (emptyBusiness) {
    return {
      users: baseUsers,
      settings: { ...baseSettings, next_invoice_number: 1001 },
      products: [],
      customers: [],
      familyMembers: [],
      followups: [],
      prescriptions: [],
      invoices: [],
      payments: [],
      creditNotes: [],
      coupons: [],
      campaigns: [],
      commLogs: [],
      counters: { customer: 101, rx: 101, invoice: 1001, receipt: 101, cn: 101 },
    };
  }

  const products: Product[] = [
    {
      id: 'prd-1',
      sku: 'OPT-FRM-101',
      barcode: '890100101',
      product_name: 'Titan Classic Half-Rim Frame',
      brand: 'Titan Eye+',
      category: 'Eyeglass Frames',
      model: 'TE-402',
      colour: 'Matte Gunmetal',
      size: '52-18-140',
      material: 'Beta Titanium',
      purchase_price: '1250.00',
      selling_price: '2450.00',
      gst_rate: '12.00',
      hsn_sac: '9003',
      current_stock: 18,
      minimum_stock: 5,
      image_url: '',
      description: 'Lightweight titanium semi-rimless optical frame.',
      is_active: true,
    },
    {
      id: 'prd-2',
      sku: 'OPT-LNS-201',
      barcode: '890100201',
      product_name: 'Essilor Blue-UV Single Vision Lens Pair',
      brand: 'Essilor',
      category: 'Prescription Lenses',
      model: 'Crizal Prevencia',
      colour: 'Clear Blue-Cut',
      size: '70mm',
      material: '1.60 Hi-Index',
      purchase_price: '900.00',
      selling_price: '1950.00',
      gst_rate: '12.00',
      hsn_sac: '9001',
      current_stock: 25,
      minimum_stock: 6,
      image_url: '',
      description: 'Anti-reflective & blue-light filtering prescription lens pair.',
      is_active: true,
    },
    {
      id: 'prd-3',
      sku: 'OPT-SUN-301',
      barcode: '890100301',
      product_name: 'Ray-Ban Polarized Wayfarer',
      brand: 'Ray-Ban',
      category: 'Sunglasses',
      model: 'RB2140P',
      colour: 'Classic Black / G15',
      size: '50-22-150',
      material: 'Acetate',
      purchase_price: '4100.00',
      selling_price: '6800.00',
      gst_rate: '18.00',
      hsn_sac: '9004',
      current_stock: 4,
      minimum_stock: 5,
      image_url: '',
      description: 'UV400 polarized classic acetate sunglasses.',
      is_active: true,
    },
    {
      id: 'prd-4',
      sku: 'OPT-ACC-401',
      barcode: '890100401',
      product_name: 'Anti-Fog Lens Cleaner Spray + Microfiber Kit',
      brand: 'OPTIVISION Care',
      category: 'Cleaning Solutions',
      model: 'OV-SPRAY-60',
      colour: 'Blue',
      size: '60ml',
      material: 'Alcohol-Free Solution',
      purchase_price: '95.00',
      selling_price: '250.00',
      gst_rate: '18.00',
      hsn_sac: '3307',
      current_stock: 42,
      minimum_stock: 10,
      image_url: '',
      description: 'Safe for coated & anti-glare optical lenses.',
      is_active: true,
    },
  ];

  const customers: Customer[] = [
    {
      id: 'cust-1',
      customer_code: 'CUS-1001',
      full_name: 'Aarav Mehta',
      mobile: '9820011122',
      email: 'aarav.mehta@gmail.com',
      city: 'Mumbai',
      category: 'VIP',
      group_tag: 'VIP',
      notes: 'Prefers lightweight titanium frames and blue-cut ARC.',
      ai_summary: 'Repeat VIP buyer. Due for annual progressive checkup next quarter.',
      whatsapp_opt_in: true,
      email_opt_in: true,
      loyalty_points: '340.00',
      loyalty_tier: 'GOLD',
      referral_code: 'OPTI-AARAV',
      registered_at: new Date(Date.now() - 86400000 * 14).toISOString(),
    },
    {
      id: 'cust-2',
      customer_code: 'CUS-1002',
      full_name: 'Neha Deshmukh',
      mobile: '9820022233',
      email: 'neha.deshmukh@gmail.com',
      city: 'Pune',
      category: 'Regular',
      group_tag: 'Eye Checkup Due',
      notes: 'Purchased contact lens starter pack; due for routine refraction.',
      ai_summary: 'High likelihood of contact lens refill & seasonal sunglasses upsell.',
      whatsapp_opt_in: true,
      email_opt_in: true,
      loyalty_points: '125.00',
      loyalty_tier: 'SILVER',
      referral_code: 'OPTI-NEHA',
      registered_at: new Date(Date.now() - 86400000 * 7).toISOString(),
    },
    {
      id: 'cust-3',
      customer_code: 'CUS-1003',
      full_name: 'Rohan Kulkarni',
      mobile: '9820033344',
      email: 'rohan.k@gmail.com',
      city: 'Thane',
      category: 'Progressive',
      group_tag: 'Pending Balance',
      notes: 'Collected advance; balance payable at next visit.',
      ai_summary: 'Part-paid progressive wearer with ₹1,500 balance pending.',
      whatsapp_opt_in: true,
      email_opt_in: true,
      loyalty_points: '80.00',
      loyalty_tier: 'SILVER',
      referral_code: 'OPTI-ROHAN',
      registered_at: new Date(Date.now() - 86400000 * 2).toISOString(),
    },
    {
      id: 'cust-4',
      customer_code: 'CUS-1004',
      full_name: 'Sana Khan',
      mobile: '9820044455',
      email: 'sana.khan@gmail.com',
      city: 'Navi Mumbai',
      category: 'Sunglasses',
      group_tag: 'Sunglass Buyers',
      notes: 'Interested in polarized driving sunglasses.',
      ai_summary: 'Prefers UV400 tinted and driving frames.',
      whatsapp_opt_in: true,
      email_opt_in: true,
      loyalty_points: '210.00',
      loyalty_tier: 'GOLD',
      referral_code: 'OPTI-SANA',
      registered_at: new Date(Date.now() - 86400000 * 1).toISOString(),
    },
  ];

  const prescriptions: Prescription[] = [
    {
      id: 'rx-1',
      prescription_code: 'RX-1001',
      customer_id: 'cust-1',
      customer_name: 'Aarav Mehta',
      current_version: 1,
      prescribing_professional: 'Dr. R. Iyer (Optometrist)',
      examination_date: today,
      prescription_date: today,
      review_recommended_date: '',
      versions: [
        {
          id: 'rxv-1',
          version_number: 1,
          od_sph: '-1.75',
          od_cyl: '-0.50',
          od_axis: 90,
          od_add: '+1.50',
          os_sph: '-1.50',
          os_cyl: '-0.25',
          os_axis: 85,
          os_add: '+1.50',
          binocular_pd: '63.0',
          distance_vision_od: '6/6',
          distance_vision_os: '6/6',
          near_vision_od: 'N6',
          near_vision_os: 'N6',
          prescribing_professional: 'Dr. R. Iyer (Optometrist)',
          examination_date: today,
          prescription_date: today,
          notes: 'Anti-reflective coating recommended for night driving.',
          change_reason: 'Initial baseline prescription',
          created_at: new Date().toISOString(),
        },
      ],
    },
  ];

  const inv1Calc = calcLineTotals(1, 3000, 0, 12, 'INTRA_STATE');
  const inv2Calc = calcLineTotals(1, 5000, 500, 12, 'INTRA_STATE');

  const invoices: Invoice[] = [
    {
      id: 'inv-1',
      invoice_number: 'OPT-INV-1001',
      invoice_date: today,
      customer_id: 'cust-1',
      customer_name: 'Aarav Mehta',
      supply_type: 'INTRA_STATE',
      subtotal_taxable: inv1Calc.taxable,
      discount_total: inv1Calc.disc,
      cgst_total: inv1Calc.cgst,
      sgst_total: inv1Calc.sgst,
      igst_total: inv1Calc.igst,
      tax_total: inv1Calc.taxTotal,
      grand_total: inv1Calc.lineTotal,
      amount_paid: inv1Calc.lineTotal,
      balance_due: '0.00',
      payment_status: 'PAID',
      status: 'ISSUED',
      coupon_code: null,
      created_by_email: 'therockkey4@gmail.com',
      items: [
        {
          description: 'Full-Rim Optical Frame + Single Vision ARC Lens',
          hsn_sac: '9003',
          quantity: 1,
          unit_price: '3000.00',
          discount_amount: inv1Calc.disc,
          taxable_value: inv1Calc.taxable,
          gst_rate: '12',
          cgst_amount: inv1Calc.cgst,
          sgst_amount: inv1Calc.sgst,
          igst_amount: inv1Calc.igst,
          line_total: inv1Calc.lineTotal,
        },
      ],
    },
    {
      id: 'inv-2',
      invoice_number: 'OPT-INV-1002',
      invoice_date: today,
      customer_id: 'cust-3',
      customer_name: 'Rohan Kulkarni',
      supply_type: 'INTRA_STATE',
      subtotal_taxable: inv2Calc.taxable,
      discount_total: inv2Calc.disc,
      cgst_total: inv2Calc.cgst,
      sgst_total: inv2Calc.sgst,
      igst_total: inv2Calc.igst,
      tax_total: inv2Calc.taxTotal,
      grand_total: inv2Calc.lineTotal,
      amount_paid: '3540.00',
      balance_due: round2(parseFloat(inv2Calc.lineTotal) - 3540),
      payment_status: 'PARTIAL',
      status: 'ISSUED',
      coupon_code: null,
      created_by_email: 'cashier.optivision@gmail.com',
      items: [
        {
          description: 'Progressive Varifocal Lens Pair + Rimless Frame',
          hsn_sac: '9001',
          quantity: 1,
          unit_price: '5000.00',
          discount_amount: inv2Calc.disc,
          taxable_value: inv2Calc.taxable,
          gst_rate: '12',
          cgst_amount: inv2Calc.cgst,
          sgst_amount: inv2Calc.sgst,
          igst_amount: inv2Calc.igst,
          line_total: inv2Calc.lineTotal,
        },
      ],
    },
  ];

  const payments: Payment[] = [
    {
      id: 'pay-1',
      receipt_number: 'RCPT-101',
      invoice_id: 'inv-1',
      customer_id: 'cust-1',
      customer_name: 'Aarav Mehta',
      payment_method: 'UPI',
      amount: inv1Calc.lineTotal,
      status: 'COMPLETED',
      payment_date: new Date().toISOString(),
      notes: 'Full payment collected via UPI',
    },
    {
      id: 'pay-2',
      receipt_number: 'RCPT-102',
      invoice_id: 'inv-2',
      customer_id: 'cust-3',
      customer_name: 'Rohan Kulkarni',
      payment_method: 'CARD',
      amount: '3540.00',
      status: 'COMPLETED',
      payment_date: new Date().toISOString(),
      notes: 'Advance payment at billing counter',
    },
  ];

  const coupons: Coupon[] = [
    { id: 'cpn-1', code: 'OPTI10', discount_type: 'PERCENT', discount_value: '10.00', min_order_amount: '1500.00', usage_count: 1, is_active: true },
    { id: 'cpn-2', code: 'CHECKUP250', discount_type: 'FLAT', discount_value: '250.00', min_order_amount: '1000.00', usage_count: 0, is_active: true },
  ];

  return {
    users: baseUsers,
    settings: baseSettings,
    products,
    customers,
    familyMembers: [{ id: 'fam-1', customer_id: 'cust-1', full_name: 'Kavita Mehta', relationship_type: 'Spouse', created_at: new Date().toISOString() }],
    followups: [{ id: 'fu-1', customer_id: 'cust-2', followup_type: 'Annual Eye Checkup', due_date: today, notes: 'Remind for dilated refraction follow-up.', status: 'OPEN', created_at: new Date().toISOString() }],
    prescriptions,
    invoices,
    payments,
    creditNotes: [],
    coupons,
    campaigns: [],
    commLogs: [],
    counters: { customer: 1005, rx: 1002, invoice: 1003, receipt: 103, cn: 101 },
  };
}

function loadLocal(): LocalDbState {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) {
      const init = buildInitialState(false);
      localStorage.setItem(STORE_KEY, JSON.stringify(init));
      return init;
    }
    const parsed = JSON.parse(raw) as LocalDbState;
    if (!parsed.users || !Array.isArray(parsed.users) || parsed.users.length === 0) {
      parsed.users = buildInitialState(true).users;
    }
    if (!Array.isArray(parsed.products)) {
      parsed.products = buildInitialState(false).products;
    }
    return parsed;
  } catch {
    return buildInitialState(false);
  }
}

function saveLocal(state: LocalDbState): void {
  localStorage.setItem(STORE_KEY, JSON.stringify(state));
}

async function activeSupabase() {
  const sb = getSupabase();
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  if (!data.session) return null;
  return sb;
}

function triggerDownload(bytes: Uint8Array, filename: string, mime = 'application/pdf') {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const result = String(reader.result || '');
      if (typeof document === 'undefined' || !result.startsWith('data:image/')) {
        resolve(result);
        return;
      }
      const img = new Image();
      img.onload = () => {
        const maxDim = 480;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(result);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => resolve(result);
      img.src = result;
    };
    reader.readAsDataURL(file);
  });
}

export const storeApi = {
  async isSupabaseSynced(): Promise<boolean> {
    return Boolean(await activeSupabase());
  },

  // ---------------- AUTH ALLOWLIST & USERS ----------------
  async listAuthorizedUsers(): Promise<AuthorizedUser[]> {
    const sb = await activeSupabase();
    if (sb) {
      const { data, error } = await sb.from('optivision_users').select('*').order('role', { ascending: true });
      if (!error && data) return data as AuthorizedUser[];
    }
    return loadLocal().users;
  },

  async findAuthorizedUserByEmail(email: string): Promise<AuthorizedUser | null> {
    const target = email.trim().toLowerCase();
    const sb = await activeSupabase();
    if (sb) {
      const { data, error } = await sb.from('optivision_users').select('*').ilike('email', target).maybeSingle();
      if (!error && data) return data as AuthorizedUser;
    }
    return loadLocal().users.find((u) => u.email.toLowerCase() === target) || null;
  },

  async upsertAuthorizedUser(payload: {
    email: string;
    full_name: string;
    role: UserRole;
    is_active?: boolean;
  }): Promise<AuthorizedUser> {
    const normalizedEmail = payload.email.trim().toLowerCase();
    const row = { email: normalizedEmail, full_name: payload.full_name.trim(), role: payload.role, is_active: payload.is_active ?? true };
    const sb = await activeSupabase();
    if (sb) {
      const { data, error } = await sb.from('optivision_users').upsert(row, { onConflict: 'email' }).select().single();
      if (error) throw new Error(error.message);
      return data as AuthorizedUser;
    }
    const db = loadLocal();
    const idx = db.users.findIndex((u) => u.email.toLowerCase() === normalizedEmail);
    const entry: AuthorizedUser = { id: idx >= 0 ? db.users[idx].id : uid('usr'), ...row };
    if (idx >= 0) db.users[idx] = entry;
    else db.users.push(entry);
    saveLocal(db);
    return entry;
  },

  async removeAuthorizedUser(id: string): Promise<void> {
    const sb = await activeSupabase();
    if (sb) {
      const { error } = await sb.from('optivision_users').delete().eq('id', id);
      if (error) throw new Error(error.message);
      return;
    }
    const db = loadLocal();
    db.users = db.users.filter((u) => u.id !== id);
    saveLocal(db);
  },

  // ---------------- SETTINGS ----------------
  async getSettings(): Promise<StoreSettings> {
    const sb = await activeSupabase();
    if (sb) {
      const { data, error } = await sb.from('store_settings').select('*').limit(1).maybeSingle();
      if (!error && data) return data as StoreSettings;
    }
    return loadLocal().settings;
  },

  async updateSettings(patch: Partial<StoreSettings>): Promise<StoreSettings> {
    const sb = await activeSupabase();
    if (sb) {
      const current = await storeApi.getSettings();
      const { data, error } = await sb
        .from('store_settings')
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq('id', current.id)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data as StoreSettings;
    }
    const db = loadLocal();
    db.settings = { ...db.settings, ...patch };
    saveLocal(db);
    return db.settings;
  },

  async clearLocalSampleData(): Promise<void> {
    const current = loadLocal();
    const clean = buildInitialState(true);
    clean.users = current.users;
    clean.settings = current.settings;
    saveLocal(clean);
  },

  // ---------------- PRODUCTS, IMAGES & CSV AUTO-SYNC ----------------
  async listProducts(q = '', category = 'ALL', stockFilter = 'ALL'): Promise<Product[]> {
    const applyFilters = (rows: Product[]) => {
      let filtered = rows;
      if (category && category !== 'ALL') filtered = filtered.filter((p) => p.category === category);
      if (stockFilter === 'LOW') filtered = filtered.filter((p) => p.current_stock > 0 && p.current_stock <= p.minimum_stock);
      if (stockFilter === 'OUT') filtered = filtered.filter((p) => p.current_stock <= 0);
      if (stockFilter === 'IN_STOCK') filtered = filtered.filter((p) => p.current_stock > 0);
      const term = q.trim().toLowerCase();
      if (term) {
        filtered = filtered.filter(
          (p) =>
            p.product_name.toLowerCase().includes(term) ||
            p.sku.toLowerCase().includes(term) ||
            (p.barcode || '').toLowerCase().includes(term) ||
            (p.brand || '').toLowerCase().includes(term)
        );
      }
      return filtered;
    };

    const sb = await activeSupabase();
    if (sb) {
      const { data, error } = await sb.from('products').select('*').order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return applyFilters((data || []) as Product[]);
    }
    return applyFilters([...loadLocal().products]);
  },

  async uploadProductImage(file: File): Promise<{ url: string; storageMode: 'supabase-storage' | 'inline-compressed' }> {
    const sb = await activeSupabase();
    if (sb) {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const path = `catalog/${Date.now()}-${safeName}`;
      const { error } = await sb.storage.from('product-images').upload(path, file, { upsert: true });
      if (!error) {
        const { data } = sb.storage.from('product-images').getPublicUrl(path);
        if (data?.publicUrl) {
          return { url: data.publicUrl, storageMode: 'supabase-storage' };
        }
      }
    }
    const url = await compressImageToDataUrl(file);
    return { url, storageMode: 'inline-compressed' };
  },

  async createProduct(payload: Omit<Product, 'id' | 'created_at' | 'updated_at'>): Promise<Product> {
    const sku = payload.sku.trim().toUpperCase();
    if (!sku || !payload.product_name.trim()) throw new Error('SKU and Product Name are required.');
    const cleanRow = {
      ...payload,
      sku,
      product_name: payload.product_name.trim(),
      purchase_price: round2(parseFloat(String(payload.purchase_price || '0')) || 0),
      selling_price: round2(parseFloat(String(payload.selling_price || '0')) || 0),
      gst_rate: round2(parseFloat(String(payload.gst_rate || '12')) || 0),
      current_stock: Math.max(0, Number(payload.current_stock) || 0),
      minimum_stock: Math.max(0, Number(payload.minimum_stock) || 0),
    };

    const sb = await activeSupabase();
    if (sb) {
      const { data, error } = await sb.from('products').insert(cleanRow).select().single();
      if (error) throw new Error(error.message);
      return data as Product;
    }

    const db = loadLocal();
    if (db.products.some((p) => p.sku.toUpperCase() === sku)) {
      throw new Error(`Product with SKU ${sku} already exists.`);
    }
    const created: Product = { id: uid('prd'), ...cleanRow, created_at: new Date().toISOString() };
    db.products.unshift(created);
    saveLocal(db);
    return created;
  },

  async updateProduct(id: string, patch: Partial<Product>): Promise<Product> {
    const cleanPatch = {
      ...patch,
      ...(patch.sku ? { sku: patch.sku.trim().toUpperCase() } : {}),
      ...(patch.purchase_price !== undefined ? { purchase_price: round2(parseFloat(String(patch.purchase_price)) || 0) } : {}),
      ...(patch.selling_price !== undefined ? { selling_price: round2(parseFloat(String(patch.selling_price)) || 0) } : {}),
      ...(patch.gst_rate !== undefined ? { gst_rate: round2(parseFloat(String(patch.gst_rate)) || 0) } : {}),
    };
    const sb = await activeSupabase();
    if (sb) {
      const { data, error } = await sb
        .from('products')
        .update({ ...cleanPatch, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data as Product;
    }
    const db = loadLocal();
    const idx = db.products.findIndex((p) => p.id === id);
    if (idx < 0) throw new Error('Product not found');
    db.products[idx] = { ...db.products[idx], ...cleanPatch, updated_at: new Date().toISOString() };
    saveLocal(db);
    return db.products[idx];
  },

  async adjustProductStock(id: string, delta: number): Promise<Product> {
    const sb = await activeSupabase();
    if (sb) {
      const { data: curr, error: gErr } = await sb.from('products').select('current_stock').eq('id', id).single();
      if (gErr || !curr) throw new Error('Product not found');
      const next = Math.max(0, Number(curr.current_stock || 0) + delta);
      return storeApi.updateProduct(id, { current_stock: next });
    }
    const db = loadLocal();
    const p = db.products.find((x) => x.id === id);
    if (!p) throw new Error('Product not found');
    p.current_stock = Math.max(0, p.current_stock + delta);
    saveLocal(db);
    return p;
  },

  async deleteProduct(id: string): Promise<void> {
    const sb = await activeSupabase();
    if (sb) {
      const { error } = await sb.from('products').delete().eq('id', id);
      if (error) throw new Error(error.message);
      return;
    }
    const db = loadLocal();
    db.products = db.products.filter((p) => p.id !== id);
    saveLocal(db);
  },

  async importProductsCsv(csvText: string): Promise<{
    imported: number;
    skipped: number;
    syncedToSupabase: boolean;
    errors: string[];
  }> {
    const { rows } = parseCsvText(csvText);
    if (rows.length === 0) throw new Error('CSV file contains no data rows.');

    const normalized: Omit<Product, 'id' | 'created_at' | 'updated_at'>[] = [];
    const errors: string[] = [];

    rows.forEach((r, idx) => {
      const sku = (r.sku || r.product_sku || `SKU-${1000 + idx}`).trim().toUpperCase();
      const name = (r.product_name || r.name || r.title || '').trim();
      if (!name) {
        errors.push(`Row ${idx + 2}: missing product_name`);
        return;
      }
      normalized.push({
        sku,
        barcode: r.barcode || '',
        product_name: name,
        brand: r.brand || '',
        category: r.category || 'Eyeglass Frames',
        model: r.model || '',
        colour: r.colour || r.color || '',
        size: r.size || '',
        material: r.material || '',
        purchase_price: round2(parseFloat(r.purchase_price || r.cost_price || '0') || 0),
        selling_price: round2(parseFloat(r.selling_price || r.price || '0') || 0),
        gst_rate: round2(parseFloat(r.gst_rate || r.gst || '12') || 12),
        hsn_sac: r.hsn_sac || r.hsn || '9003',
        current_stock: Math.max(0, parseInt(r.current_stock || r.stock || '0', 10) || 0),
        minimum_stock: Math.max(0, parseInt(r.minimum_stock || r.min_stock || '5', 10) || 5),
        image_url: r.image_url || r.image || '',
        description: r.description || '',
        is_active: String(r.is_active || 'true').toLowerCase() !== 'false',
      });
    });

    if (normalized.length === 0) {
      throw new Error(errors[0] || 'No valid product rows found in CSV.');
    }

    const sb = await activeSupabase();
    if (sb) {
      const { error } = await sb.from('products').upsert(normalized, { onConflict: 'sku' });
      if (error) throw new Error(error.message);
      return { imported: normalized.length, skipped: errors.length, syncedToSupabase: true, errors };
    }

    const db = loadLocal();
    normalized.forEach((item) => {
      const idx = db.products.findIndex((p) => p.sku.toUpperCase() === item.sku);
      if (idx >= 0) {
        db.products[idx] = { ...db.products[idx], ...item, updated_at: new Date().toISOString() };
      } else {
        db.products.unshift({ id: uid('prd'), ...item, created_at: new Date().toISOString() });
      }
    });
    saveLocal(db);
    return { imported: normalized.length, skipped: errors.length, syncedToSupabase: false, errors };
  },

  // ---------------- CUSTOMERS & CRM (INCLUDING CSV AUTO-SYNC) ----------------
  async listCustomers(q = '', group = ''): Promise<Customer[]> {
    const sb = await activeSupabase();
    if (sb) {
      let query = sb.from('customers').select('*').order('registered_at', { ascending: false });
      if (group && group !== 'ALL') query = query.eq('group_tag', group);
      const { data, error } = await query;
      if (error) throw new Error(error.message);
      const rows = (data || []) as Customer[];
      const term = q.trim().toLowerCase();
      if (!term) return rows;
      return rows.filter(
        (c) =>
          c.full_name.toLowerCase().includes(term) ||
          c.mobile.toLowerCase().includes(term) ||
          c.customer_code.toLowerCase().includes(term) ||
          (c.email || '').toLowerCase().includes(term)
      );
    }
    const db = loadLocal();
    let rows = [...db.customers];
    if (group && group !== 'ALL') rows = rows.filter((c) => c.group_tag === group);
    const term = q.trim().toLowerCase();
    if (term) {
      rows = rows.filter(
        (c) =>
          c.full_name.toLowerCase().includes(term) ||
          c.mobile.toLowerCase().includes(term) ||
          c.customer_code.toLowerCase().includes(term) ||
          (c.email || '').toLowerCase().includes(term)
      );
    }
    return rows.sort((a, b) => b.registered_at.localeCompare(a.registered_at));
  },

  async importCustomersCsv(csvText: string): Promise<{
    imported: number;
    skipped: number;
    syncedToSupabase: boolean;
    errors: string[];
  }> {
    const { rows } = parseCsvText(csvText);
    if (rows.length === 0) throw new Error('CSV file contains no customer rows.');

    const normalized: {
      customer_code: string;
      full_name: string;
      mobile: string;
      email: string;
      city: string;
      category: string;
      group_tag: string;
      notes: string;
      whatsapp_opt_in: boolean;
      email_opt_in: boolean;
      referral_code: string;
    }[] = [];
    const errors: string[] = [];

    rows.forEach((r, idx) => {
      const full_name = (r.full_name || r.name || r.customer_name || '').trim();
      const mobile = (r.mobile || r.phone || '').trim();
      if (!full_name || !mobile) {
        errors.push(`Row ${idx + 2}: missing full_name or mobile`);
        return;
      }
      const cleanDigits = mobile.replace(/\D/g, '').slice(-6);
      normalized.push({
        customer_code: (r.customer_code || r.code || `CUS-${cleanDigits || 2000 + idx}`).trim().toUpperCase(),
        full_name,
        mobile,
        email: (r.email || '').trim(),
        city: (r.city || '').trim(),
        category: (r.category || 'Regular').trim(),
        group_tag: (r.group_tag || r.group || 'General').trim(),
        notes: (r.notes || '').trim(),
        whatsapp_opt_in: String(r.whatsapp_opt_in || 'true').toLowerCase() !== 'false',
        email_opt_in: String(r.email_opt_in || 'true').toLowerCase() !== 'false',
        referral_code: (r.referral_code || `OPTI-${cleanDigits || 2000 + idx}`).trim().toUpperCase(),
      });
    });

    if (normalized.length === 0) throw new Error(errors[0] || 'No valid customer rows found.');

    const sb = await activeSupabase();
    if (sb) {
      const { error } = await sb.from('customers').upsert(normalized, { onConflict: 'mobile' });
      if (error) throw new Error(error.message);
      return { imported: normalized.length, skipped: errors.length, syncedToSupabase: true, errors };
    }

    const db = loadLocal();
    normalized.forEach((c) => {
      const idx = db.customers.findIndex((x) => x.mobile === c.mobile);
      if (idx >= 0) {
        db.customers[idx] = { ...db.customers[idx], ...c };
      } else {
        db.customers.unshift({
          id: uid('cust'),
          ...c,
          ai_summary: '',
          loyalty_points: '0.00',
          loyalty_tier: 'SILVER',
          registered_at: new Date().toISOString(),
        });
      }
    });
    saveLocal(db);
    return { imported: normalized.length, skipped: errors.length, syncedToSupabase: false, errors };
  },

  async createCustomer(payload: {
    full_name: string;
    mobile: string;
    email?: string;
    city?: string;
    category?: string;
    group_tag?: string;
    notes?: string;
    whatsapp_opt_in?: boolean;
    email_opt_in?: boolean;
  }): Promise<Customer> {
    const mobile = payload.mobile.trim();
    const sb = await activeSupabase();
    if (sb) {
      const { data: dup } = await sb.from('customers').select('id').eq('mobile', mobile).maybeSingle();
      if (dup) throw new Error(`Customer with mobile ${mobile} already exists.`);
      const code = `CUS-${Math.floor(1000 + Math.random() * 9000)}`;
      const referral = `OPTI-${payload.full_name.trim().split(' ')[0].toUpperCase().slice(0, 6)}-${Math.floor(10 + Math.random() * 89)}`;
      const { data, error } = await sb
        .from('customers')
        .insert({
          customer_code: code,
          full_name: payload.full_name.trim(),
          mobile,
          email: (payload.email || '').trim(),
          city: (payload.city || '').trim(),
          category: payload.category || 'Regular',
          group_tag: payload.group_tag || 'General',
          notes: (payload.notes || '').trim(),
          whatsapp_opt_in: payload.whatsapp_opt_in ?? true,
          email_opt_in: payload.email_opt_in ?? true,
          referral_code: referral,
        })
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data as Customer;
    }

    const db = loadLocal();
    if (db.customers.some((c) => c.mobile === mobile)) {
      throw new Error(`Customer with mobile ${mobile} already exists.`);
    }
    const num = db.counters.customer++;
    const customer: Customer = {
      id: uid('cust'),
      customer_code: `CUS-${num}`,
      full_name: payload.full_name.trim(),
      mobile,
      email: (payload.email || '').trim(),
      city: (payload.city || '').trim(),
      category: payload.category || 'Regular',
      group_tag: payload.group_tag || 'General',
      notes: (payload.notes || '').trim(),
      ai_summary: '',
      whatsapp_opt_in: payload.whatsapp_opt_in ?? true,
      email_opt_in: payload.email_opt_in ?? true,
      loyalty_points: '0.00',
      loyalty_tier: 'SILVER',
      referral_code: `OPTI-${num}`,
      registered_at: new Date().toISOString(),
    };
    db.customers.unshift(customer);
    saveLocal(db);
    return customer;
  },

  async updateCustomer(id: string, patch: Partial<Customer>): Promise<Customer> {
    const sb = await activeSupabase();
    if (sb) {
      const { data, error } = await sb
        .from('customers')
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data as Customer;
    }
    const db = loadLocal();
    const idx = db.customers.findIndex((c) => c.id === id);
    if (idx < 0) throw new Error('Customer not found');
    db.customers[idx] = { ...db.customers[idx], ...patch };
    saveLocal(db);
    return db.customers[idx];
  },

  async deleteCustomer(id: string): Promise<void> {
    const sb = await activeSupabase();
    if (sb) {
      const { error } = await sb.from('customers').delete().eq('id', id);
      if (error) throw new Error(error.message);
      return;
    }
    const db = loadLocal();
    db.customers = db.customers.filter((c) => c.id !== id);
    db.familyMembers = db.familyMembers.filter((f) => f.customer_id !== id);
    db.followups = db.followups.filter((f) => f.customer_id !== id);
    saveLocal(db);
  },

  async getCustomerProfile(id: string): Promise<{
    customer: Customer;
    familyMembers: CustomerFamilyMember[];
    followups: CustomerFollowup[];
    prescriptions: Prescription[];
    invoices: Invoice[];
    payments: Payment[];
    communications: CommunicationLog[];
  }> {
    const sb = await activeSupabase();
    if (sb) {
      const [cRes, famRes, fuRes, rxRes, invRes, payRes, commRes] = await Promise.all([
        sb.from('customers').select('*').eq('id', id).single(),
        sb.from('customer_family_members').select('*').eq('customer_id', id).order('created_at', { ascending: false }),
        sb.from('customer_followups').select('*').eq('customer_id', id).order('due_date', { ascending: true }),
        sb.from('prescriptions').select('*, versions:prescription_versions(*)').eq('customer_id', id).order('created_at', { ascending: false }),
        sb.from('invoices').select('*').eq('customer_id', id).order('created_at', { ascending: false }),
        sb.from('payments').select('*').eq('customer_id', id).order('payment_date', { ascending: false }),
        sb.from('communication_logs').select('*').eq('customer_id', id).order('sent_at', { ascending: false }),
      ]);
      if (cRes.error) throw new Error(cRes.error.message);
      return {
        customer: cRes.data as Customer,
        familyMembers: (famRes.data || []) as CustomerFamilyMember[],
        followups: (fuRes.data || []) as CustomerFollowup[],
        prescriptions: (rxRes.data || []) as Prescription[],
        invoices: (invRes.data || []) as Invoice[],
        payments: (payRes.data || []) as Payment[],
        communications: (commRes.data || []) as CommunicationLog[],
      };
    }

    const db = loadLocal();
    const customer = db.customers.find((c) => c.id === id);
    if (!customer) throw new Error('Customer not found');
    return {
      customer,
      familyMembers: db.familyMembers.filter((f) => f.customer_id === id),
      followups: db.followups.filter((f) => f.customer_id === id),
      prescriptions: db.prescriptions.filter((r) => r.customer_id === id),
      invoices: db.invoices.filter((i) => i.customer_id === id),
      payments: db.payments.filter((p) => p.customer_id === id),
      communications: db.commLogs.filter((l) => l.customer_id === id),
    };
  },

  async addFamilyMember(customerId: string, fullName: string, relationshipType: string): Promise<void> {
    const sb = await activeSupabase();
    if (sb) {
      const { error } = await sb.from('customer_family_members').insert({
        customer_id: customerId,
        full_name: fullName.trim(),
        relationship_type: relationshipType.trim(),
      });
      if (error) throw new Error(error.message);
      return;
    }
    const db = loadLocal();
    db.familyMembers.push({
      id: uid('fam'),
      customer_id: customerId,
      full_name: fullName.trim(),
      relationship_type: relationshipType.trim(),
      created_at: new Date().toISOString(),
    });
    saveLocal(db);
  },

  async addFollowup(customerId: string, followupType: string, dueDate: string, notes: string): Promise<void> {
    const sb = await activeSupabase();
    if (sb) {
      const { error } = await sb.from('customer_followups').insert({
        customer_id: customerId,
        followup_type: followupType.trim(),
        due_date: dueDate,
        notes: notes.trim(),
      });
      if (error) throw new Error(error.message);
      return;
    }
    const db = loadLocal();
    db.followups.push({
      id: uid('fu'),
      customer_id: customerId,
      followup_type: followupType.trim(),
      due_date: dueDate,
      notes: notes.trim(),
      status: 'OPEN',
      created_at: new Date().toISOString(),
    });
    saveLocal(db);
  },

  async toggleFollowupDone(id: string, nextStatus: 'OPEN' | 'DONE'): Promise<void> {
    const sb = await activeSupabase();
    if (sb) {
      const { error } = await sb.from('customer_followups').update({ status: nextStatus }).eq('id', id);
      if (error) throw new Error(error.message);
      return;
    }
    const db = loadLocal();
    const item = db.followups.find((f) => f.id === id);
    if (item) {
      item.status = nextStatus;
      saveLocal(db);
    }
  },

  async mergeCustomers(primaryId: string, duplicateId: string): Promise<void> {
    if (primaryId === duplicateId) throw new Error('Select two different customers.');
    const sb = await activeSupabase();
    if (sb) {
      const { data: primary, error: pErr } = await sb.from('customers').select('*').eq('id', primaryId).single();
      const { data: dup, error: dErr } = await sb.from('customers').select('*').eq('id', duplicateId).single();
      if (pErr || dErr || !primary || !dup) throw new Error('Customers not found.');
      await Promise.all([
        sb.from('prescriptions').update({ customer_id: primaryId, customer_name: primary.full_name }).eq('customer_id', duplicateId),
        sb.from('invoices').update({ customer_id: primaryId, customer_name: primary.full_name }).eq('customer_id', duplicateId),
        sb.from('payments').update({ customer_id: primaryId, customer_name: primary.full_name }).eq('customer_id', duplicateId),
        sb.from('customer_family_members').update({ customer_id: primaryId }).eq('customer_id', duplicateId),
        sb.from('customer_followups').update({ customer_id: primaryId }).eq('customer_id', duplicateId),
      ]);
      const combinedPts = parseFloat(primary.loyalty_points || '0') + parseFloat(dup.loyalty_points || '0');
      await sb.from('customers').update({ loyalty_points: round2(combinedPts) }).eq('id', primaryId);
      await sb.from('customers').delete().eq('id', duplicateId);
      return;
    }
    const db = loadLocal();
    const primary = db.customers.find((c) => c.id === primaryId);
    const dup = db.customers.find((c) => c.id === duplicateId);
    if (!primary || !dup) throw new Error('Customer not found');
    primary.loyalty_points = round2(parseFloat(primary.loyalty_points) + parseFloat(dup.loyalty_points));
    db.prescriptions.forEach((p) => { if (p.customer_id === duplicateId) { p.customer_id = primaryId; p.customer_name = primary.full_name; } });
    db.invoices.forEach((i) => { if (i.customer_id === duplicateId) { i.customer_id = primaryId; i.customer_name = primary.full_name; } });
    db.payments.forEach((p) => { if (p.customer_id === duplicateId) { p.customer_id = primaryId; p.customer_name = primary.full_name; } });
    db.familyMembers.forEach((f) => { if (f.customer_id === duplicateId) f.customer_id = primaryId; });
    db.followups.forEach((f) => { if (f.customer_id === duplicateId) f.customer_id = primaryId; });
    db.customers = db.customers.filter((c) => c.id !== duplicateId);
    saveLocal(db);
  },

  // ---------------- PRESCRIPTIONS ----------------
  async listPrescriptions(q = ''): Promise<Prescription[]> {
    const sb = await activeSupabase();
    if (sb) {
      const { data, error } = await sb
        .from('prescriptions')
        .select('*, versions:prescription_versions(*)')
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      const rows = ((data || []) as Prescription[]).map((p) => ({
        ...p,
        versions: [...(p.versions || [])].sort((a, b) => a.version_number - b.version_number),
      }));
      const term = q.trim().toLowerCase();
      if (!term) return rows;
      return rows.filter(
        (r) =>
          r.prescription_code.toLowerCase().includes(term) ||
          r.customer_name.toLowerCase().includes(term) ||
          r.prescribing_professional.toLowerCase().includes(term)
      );
    }
    const db = loadLocal();
    const term = q.trim().toLowerCase();
    const rows = term
      ? db.prescriptions.filter(
          (r) =>
            r.prescription_code.toLowerCase().includes(term) ||
            r.customer_name.toLowerCase().includes(term) ||
            r.prescribing_professional.toLowerCase().includes(term)
        )
      : db.prescriptions;
    return [...rows].sort((a, b) => b.prescription_date.localeCompare(a.prescription_date));
  },

  async createPrescription(payload: {
    customer_id: string;
    prescribing_professional: string;
    examination_date: string;
    prescription_date: string;
    review_recommended_date?: string;
    od_sph?: string;
    od_cyl?: string;
    od_axis?: number | null;
    od_add?: string;
    os_sph?: string;
    os_cyl?: string;
    os_axis?: number | null;
    os_add?: string;
    binocular_pd?: string;
    distance_vision_od?: string;
    distance_vision_os?: string;
    near_vision_od?: string;
    near_vision_os?: string;
    notes?: string;
  }): Promise<Prescription> {
    const sb = await activeSupabase();
    if (sb) {
      const { data: cust, error: cErr } = await sb.from('customers').select('full_name').eq('id', payload.customer_id).single();
      if (cErr || !cust) throw new Error('Select a valid customer.');
      const code = `RX-${Math.floor(1000 + Math.random() * 9000)}`;
      const { data: rx, error: rErr } = await sb
        .from('prescriptions')
        .insert({
          prescription_code: code,
          customer_id: payload.customer_id,
          customer_name: cust.full_name,
          current_version: 1,
          prescribing_professional: payload.prescribing_professional.trim(),
          examination_date: payload.examination_date,
          prescription_date: payload.prescription_date,
          review_recommended_date: payload.review_recommended_date || null,
        })
        .select()
        .single();
      if (rErr) throw new Error(rErr.message);

      const { data: ver, error: vErr } = await sb
        .from('prescription_versions')
        .insert({
          prescription_id: rx.id,
          version_number: 1,
          od_sph: payload.od_sph || null,
          od_cyl: payload.od_cyl || null,
          od_axis: payload.od_axis ?? null,
          od_add: payload.od_add || null,
          os_sph: payload.os_sph || null,
          os_cyl: payload.os_cyl || null,
          os_axis: payload.os_axis ?? null,
          os_add: payload.os_add || null,
          binocular_pd: payload.binocular_pd || null,
          distance_vision_od: payload.distance_vision_od || null,
          distance_vision_os: payload.distance_vision_os || null,
          near_vision_od: payload.near_vision_od || null,
          near_vision_os: payload.near_vision_os || null,
          prescribing_professional: payload.prescribing_professional.trim(),
          examination_date: payload.examination_date,
          prescription_date: payload.prescription_date,
          notes: payload.notes || null,
          change_reason: 'Initial clinical prescription',
        })
        .select()
        .single();
      if (vErr) throw new Error(vErr.message);
      return { ...(rx as Prescription), versions: [ver as PrescriptionVersion] };
    }

    const db = loadLocal();
    const cust = db.customers.find((c) => c.id === payload.customer_id);
    if (!cust) throw new Error('Customer not found');
    const ver: PrescriptionVersion = {
      id: uid('rxv'),
      version_number: 1,
      od_sph: payload.od_sph || null,
      od_cyl: payload.od_cyl || null,
      od_axis: payload.od_axis ?? null,
      od_add: payload.od_add || null,
      os_sph: payload.os_sph || null,
      os_cyl: payload.os_cyl || null,
      os_axis: payload.os_axis ?? null,
      os_add: payload.os_add || null,
      binocular_pd: payload.binocular_pd || null,
      distance_vision_od: payload.distance_vision_od || null,
      distance_vision_os: payload.distance_vision_os || null,
      near_vision_od: payload.near_vision_od || null,
      near_vision_os: payload.near_vision_os || null,
      prescribing_professional: payload.prescribing_professional.trim(),
      examination_date: payload.examination_date,
      prescription_date: payload.prescription_date,
      notes: payload.notes || null,
      change_reason: 'Initial clinical prescription',
      created_at: new Date().toISOString(),
    };
    const rx: Prescription = {
      id: uid('rx'),
      prescription_code: `RX-${db.counters.rx++}`,
      customer_id: cust.id,
      customer_name: cust.full_name,
      current_version: 1,
      prescribing_professional: payload.prescribing_professional.trim(),
      examination_date: payload.examination_date,
      prescription_date: payload.prescription_date,
      review_recommended_date: payload.review_recommended_date || null,
      versions: [ver],
    };
    db.prescriptions.unshift(rx);
    saveLocal(db);
    return rx;
  },

  async addPrescriptionVersion(
    rxId: string,
    payload: {
      prescribing_professional: string;
      examination_date: string;
      prescription_date: string;
      change_reason: string;
      od_sph?: string;
      od_cyl?: string;
      od_axis?: number | null;
      od_add?: string;
      os_sph?: string;
      os_cyl?: string;
      os_axis?: number | null;
      os_add?: string;
      binocular_pd?: string;
      notes?: string;
    }
  ): Promise<Prescription> {
    const sb = await activeSupabase();
    if (sb) {
      const { data: rx, error: rErr } = await sb
        .from('prescriptions')
        .select('*, versions:prescription_versions(*)')
        .eq('id', rxId)
        .single();
      if (rErr || !rx) throw new Error('Prescription not found');
      const nextVer = (rx.current_version || 1) + 1;
      const { error: vErr } = await sb.from('prescription_versions').insert({
        prescription_id: rxId,
        version_number: nextVer,
        od_sph: payload.od_sph || null,
        od_cyl: payload.od_cyl || null,
        od_axis: payload.od_axis ?? null,
        od_add: payload.od_add || null,
        os_sph: payload.os_sph || null,
        os_cyl: payload.os_cyl || null,
        os_axis: payload.os_axis ?? null,
        os_add: payload.os_add || null,
        binocular_pd: payload.binocular_pd || null,
        prescribing_professional: payload.prescribing_professional,
        examination_date: payload.examination_date,
        prescription_date: payload.prescription_date,
        notes: payload.notes || null,
        change_reason: payload.change_reason,
      });
      if (vErr) throw new Error(vErr.message);
      await sb
        .from('prescriptions')
        .update({
          current_version: nextVer,
          prescribing_professional: payload.prescribing_professional,
          examination_date: payload.examination_date,
          prescription_date: payload.prescription_date,
          updated_at: new Date().toISOString(),
        })
        .eq('id', rxId);
      const list = await storeApi.listPrescriptions();
      const updated = list.find((p) => p.id === rxId);
      if (!updated) throw new Error('Prescription updated but failed to reload');
      return updated;
    }

    const db = loadLocal();
    const rx = db.prescriptions.find((r) => r.id === rxId);
    if (!rx) throw new Error('Prescription not found');
    const nextVer = rx.current_version + 1;
    rx.versions.push({
      id: uid('rxv'),
      version_number: nextVer,
      od_sph: payload.od_sph || null,
      od_cyl: payload.od_cyl || null,
      od_axis: payload.od_axis ?? null,
      od_add: payload.od_add || null,
      os_sph: payload.os_sph || null,
      os_cyl: payload.os_cyl || null,
      os_axis: payload.os_axis ?? null,
      os_add: payload.os_add || null,
      binocular_pd: payload.binocular_pd || null,
      prescribing_professional: payload.prescribing_professional,
      examination_date: payload.examination_date,
      prescription_date: payload.prescription_date,
      notes: payload.notes || null,
      change_reason: payload.change_reason,
      created_at: new Date().toISOString(),
    });
    rx.current_version = nextVer;
    rx.prescribing_professional = payload.prescribing_professional;
    rx.examination_date = payload.examination_date;
    rx.prescription_date = payload.prescription_date;
    saveLocal(db);
    return rx;
  },

  // ---------------- INVOICES, POS & PAYMENTS ----------------
  async listInvoices(q = ''): Promise<Invoice[]> {
    const sb = await activeSupabase();
    if (sb) {
      const { data, error } = await sb.from('invoices').select('*').order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      const rows = (data || []) as Invoice[];
      const term = q.trim().toLowerCase();
      if (!term) return rows;
      return rows.filter(
        (i) => i.invoice_number.toLowerCase().includes(term) || i.customer_name.toLowerCase().includes(term)
      );
    }
    const db = loadLocal();
    const term = q.trim().toLowerCase();
    return term
      ? db.invoices.filter((i) => i.invoice_number.toLowerCase().includes(term) || i.customer_name.toLowerCase().includes(term))
      : [...db.invoices];
  },

  async createInvoice(payload: {
    customer_id: string;
    supply_type: string;
    items: {
      product_id?: string | null;
      description: string;
      hsn_sac: string;
      quantity: number;
      unit_price: number;
      discount_amount: number;
      gst_rate: number;
    }[];
    payments: { payment_method: 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER'; amount: number }[];
    coupon_code?: string;
    created_by_email?: string;
  }): Promise<Invoice> {
    if (!payload.items.length) throw new Error('Add at least one billing line item.');
    const computedItems: InvoiceItem[] = payload.items.map((it) => {
      const c = calcLineTotals(it.quantity, it.unit_price, it.discount_amount, it.gst_rate, payload.supply_type);
      return {
        product_id: it.product_id || null,
        description: it.description,
        hsn_sac: it.hsn_sac || '9003',
        quantity: it.quantity,
        unit_price: round2(it.unit_price),
        discount_amount: c.disc,
        taxable_value: c.taxable,
        gst_rate: String(it.gst_rate),
        cgst_amount: c.cgst,
        sgst_amount: c.sgst,
        igst_amount: c.igst,
        line_total: c.lineTotal,
      };
    });

    const sum = (k: keyof InvoiceItem) =>
      computedItems.reduce((acc, item) => acc + parseFloat(String(item[k] || '0')), 0);

    const subtotal = sum('taxable_value');
    const discountTotal = sum('discount_amount');
    const cgstTotal = sum('cgst_amount');
    const sgstTotal = sum('sgst_amount');
    const igstTotal = sum('igst_amount');
    const taxTotal = cgstTotal + sgstTotal + igstTotal;
    const rawGrand = sum('line_total');

    let couponDiscount = 0;
    const couponCode = payload.coupon_code?.trim().toUpperCase() || null;

    const sb = await activeSupabase();
    if (sb) {
      const { data: cust, error: cErr } = await sb.from('customers').select('*').eq('id', payload.customer_id).single();
      if (cErr || !cust) throw new Error('Select a valid customer.');
      if (couponCode) {
        const { data: cpn } = await sb.from('coupons').select('*').eq('code', couponCode).eq('is_active', true).maybeSingle();
        if (cpn && rawGrand >= parseFloat(cpn.min_order_amount)) {
          couponDiscount =
            cpn.discount_type === 'PERCENT'
              ? (rawGrand * parseFloat(cpn.discount_value)) / 100
              : parseFloat(cpn.discount_value);
          await sb.from('coupons').update({ usage_count: (cpn.usage_count || 0) + 1 }).eq('id', cpn.id);
        }
      }
      const grandTotal = Math.max(0, rawGrand - couponDiscount);
      const validPays = payload.payments.filter((p) => p.amount > 0);
      const paid = Math.min(grandTotal, validPays.reduce((a, p) => a + p.amount, 0));
      const balance = Math.max(0, grandTotal - paid);
      const payStatus: Invoice['payment_status'] = balance <= 0.01 ? 'PAID' : paid > 0 ? 'PARTIAL' : 'UNPAID';

      const settings = await storeApi.getSettings();
      const invNum = `${settings.invoice_prefix}-${settings.next_invoice_number}`;
      await sb.from('store_settings').update({ next_invoice_number: settings.next_invoice_number + 1 }).eq('id', settings.id);

      const { data: inv, error: iErr } = await sb
        .from('invoices')
        .insert({
          invoice_number: invNum,
          invoice_date: todayIso(),
          customer_id: cust.id,
          customer_name: cust.full_name,
          supply_type: payload.supply_type,
          subtotal_taxable: round2(subtotal),
          discount_total: round2(discountTotal + couponDiscount),
          cgst_total: round2(cgstTotal),
          sgst_total: round2(sgstTotal),
          igst_total: round2(igstTotal),
          tax_total: round2(taxTotal),
          grand_total: round2(grandTotal),
          amount_paid: round2(paid),
          balance_due: round2(balance),
          payment_status: payStatus,
          status: 'ISSUED',
          coupon_code: couponCode,
          created_by_email: payload.created_by_email || '',
          items: computedItems,
        })
        .select()
        .single();
      if (iErr) throw new Error(iErr.message);

      for (const it of payload.items) {
        if (it.product_id) {
          await storeApi.adjustProductStock(it.product_id, -Math.abs(it.quantity)).catch(() => undefined);
        }
      }

      for (const p of validPays) {
        await sb.from('payments').insert({
          receipt_number: `RCPT-${Math.floor(10000 + Math.random() * 89999)}`,
          invoice_id: inv.id,
          customer_id: cust.id,
          customer_name: cust.full_name,
          payment_method: p.payment_method,
          amount: round2(p.amount),
          status: 'COMPLETED',
          notes: `POS payment on ${invNum}`,
        });
      }

      if (paid > 0) {
        const earned = Math.floor((paid * (settings.loyalty_earn_rate || 1)) / 100);
        const newPts = parseFloat(cust.loyalty_points || '0') + earned;
        await sb
          .from('customers')
          .update({ loyalty_points: round2(newPts), loyalty_tier: newPts >= 300 ? 'GOLD' : 'SILVER' })
          .eq('id', cust.id);
      }
      return inv as Invoice;
    }

    const db = loadLocal();
    const cust = db.customers.find((c) => c.id === payload.customer_id);
    if (!cust) throw new Error('Select a valid customer.');

    if (couponCode) {
      const cpn = db.coupons.find((c) => c.code === couponCode && c.is_active);
      if (cpn && rawGrand >= parseFloat(cpn.min_order_amount)) {
        couponDiscount =
          cpn.discount_type === 'PERCENT'
            ? (rawGrand * parseFloat(cpn.discount_value)) / 100
            : parseFloat(cpn.discount_value);
        cpn.usage_count += 1;
      }
    }

    const grandTotal = Math.max(0, rawGrand - couponDiscount);
    const validPays = payload.payments.filter((p) => p.amount > 0);
    const paid = Math.min(grandTotal, validPays.reduce((a, p) => a + p.amount, 0));
    const balance = Math.max(0, grandTotal - paid);
    const payStatus: Invoice['payment_status'] = balance <= 0.01 ? 'PAID' : paid > 0 ? 'PARTIAL' : 'UNPAID';

    const invNum = `${db.settings.invoice_prefix}-${db.counters.invoice++}`;
    db.settings.next_invoice_number = db.counters.invoice;
    const inv: Invoice = {
      id: uid('inv'),
      invoice_number: invNum,
      invoice_date: todayIso(),
      customer_id: cust.id,
      customer_name: cust.full_name,
      supply_type: payload.supply_type,
      subtotal_taxable: round2(subtotal),
      discount_total: round2(discountTotal + couponDiscount),
      cgst_total: round2(cgstTotal),
      sgst_total: round2(sgstTotal),
      igst_total: round2(igstTotal),
      tax_total: round2(taxTotal),
      grand_total: round2(grandTotal),
      amount_paid: round2(paid),
      balance_due: round2(balance),
      payment_status: payStatus,
      status: 'ISSUED',
      coupon_code: couponCode,
      created_by_email: payload.created_by_email || '',
      items: computedItems,
    };
    db.invoices.unshift(inv);

    payload.items.forEach((it) => {
      if (it.product_id) {
        const prod = db.products.find((p) => p.id === it.product_id);
        if (prod) prod.current_stock = Math.max(0, prod.current_stock - Math.abs(it.quantity));
      }
    });

    validPays.forEach((p) => {
      db.payments.unshift({
        id: uid('pay'),
        receipt_number: `RCPT-${db.counters.receipt++}`,
        invoice_id: inv.id,
        customer_id: cust.id,
        customer_name: cust.full_name,
        payment_method: p.payment_method,
        amount: round2(p.amount),
        status: 'COMPLETED',
        payment_date: new Date().toISOString(),
        notes: `POS payment on ${invNum}`,
      });
    });

    if (paid > 0) {
      const earned = Math.floor((paid * db.settings.loyalty_earn_rate) / 100);
      const pts = parseFloat(cust.loyalty_points) + earned;
      cust.loyalty_points = round2(pts);
      cust.loyalty_tier = pts >= 300 ? 'GOLD' : 'SILVER';
    }
    saveLocal(db);
    return inv;
  },

  async collectBalance(
    invoiceId: string,
    customerId: string,
    customerName: string,
    method: 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER',
    amount: number
  ): Promise<void> {
    if (amount <= 0) throw new Error('Payment amount must be positive.');
    const sb = await activeSupabase();
    if (sb) {
      const { data: inv, error } = await sb.from('invoices').select('*').eq('id', invoiceId).single();
      if (error || !inv) throw new Error('Invoice not found.');
      const nextPaid = Math.min(parseFloat(inv.grand_total), parseFloat(inv.amount_paid) + amount);
      const nextBal = Math.max(0, parseFloat(inv.grand_total) - nextPaid);
      await sb.from('payments').insert({
        receipt_number: `RCPT-${Math.floor(10000 + Math.random() * 89999)}`,
        invoice_id: invoiceId,
        customer_id: customerId,
        customer_name: customerName,
        payment_method: method,
        amount: round2(amount),
        status: 'COMPLETED',
        notes: `Balance payment on ${inv.invoice_number}`,
      });
      await sb
        .from('invoices')
        .update({
          amount_paid: round2(nextPaid),
          balance_due: round2(nextBal),
          payment_status: nextBal <= 0.01 ? 'PAID' : 'PARTIAL',
          updated_at: new Date().toISOString(),
        })
        .eq('id', invoiceId);
      return;
    }

    const db = loadLocal();
    const inv = db.invoices.find((i) => i.id === invoiceId);
    if (!inv) throw new Error('Invoice not found.');
    const nextPaid = Math.min(parseFloat(inv.grand_total), parseFloat(inv.amount_paid) + amount);
    const nextBal = Math.max(0, parseFloat(inv.grand_total) - nextPaid);
    inv.amount_paid = round2(nextPaid);
    inv.balance_due = round2(nextBal);
    inv.payment_status = nextBal <= 0.01 ? 'PAID' : 'PARTIAL';
    db.payments.unshift({
      id: uid('pay'),
      receipt_number: `RCPT-${db.counters.receipt++}`,
      invoice_id: invoiceId,
      customer_id: customerId,
      customer_name: customerName,
      payment_method: method,
      amount: round2(amount),
      status: 'COMPLETED',
      payment_date: new Date().toISOString(),
      notes: `Balance payment on ${inv.invoice_number}`,
    });
    saveLocal(db);
  },

  async cancelInvoice(invoiceId: string, reason: string): Promise<CreditNote> {
    if (!reason.trim()) throw new Error('Cancellation reason is required.');
    const sb = await activeSupabase();
    if (sb) {
      const { data: inv, error } = await sb.from('invoices').select('*').eq('id', invoiceId).single();
      if (error || !inv) throw new Error('Invoice not found.');
      if (inv.status === 'CANCELLED') throw new Error('Invoice already cancelled.');
      const cnNum = `CN-${Math.floor(1000 + Math.random() * 9000)}`;
      const { data: cn, error: cnErr } = await sb
        .from('credit_notes')
        .insert({
          credit_note_number: cnNum,
          invoice_id: inv.id,
          invoice_number: inv.invoice_number,
          customer_id: inv.customer_id,
          customer_name: inv.customer_name,
          amount: inv.amount_paid,
          reason: reason.trim(),
        })
        .select()
        .single();
      if (cnErr) throw new Error(cnErr.message);
      await sb.from('invoices').update({ status: 'CANCELLED', payment_status: 'REFUNDED', balance_due: '0.00' }).eq('id', invoiceId);
      await sb.from('payments').update({ status: 'REFUNDED' }).eq('invoice_id', invoiceId);
      return cn as CreditNote;
    }

    const db = loadLocal();
    const inv = db.invoices.find((i) => i.id === invoiceId);
    if (!inv) throw new Error('Invoice not found.');
    if (inv.status === 'CANCELLED') throw new Error('Invoice already cancelled.');
    inv.status = 'CANCELLED';
    inv.payment_status = 'REFUNDED';
    inv.balance_due = '0.00';
    db.payments.forEach((p) => { if (p.invoice_id === invoiceId) p.status = 'REFUNDED'; });
    const cn: CreditNote = {
      id: uid('cn'),
      credit_note_number: `CN-${db.counters.cn++}`,
      invoice_id: inv.id,
      invoice_number: inv.invoice_number,
      customer_id: inv.customer_id,
      customer_name: inv.customer_name,
      amount: inv.amount_paid,
      reason: reason.trim(),
      issued_at: new Date().toISOString(),
    };
    db.creditNotes.unshift(cn);
    saveLocal(db);
    return cn;
  },

  async listPayments(): Promise<Payment[]> {
    const sb = await activeSupabase();
    if (sb) {
      const { data, error } = await sb.from('payments').select('*').order('payment_date', { ascending: false });
      if (error) throw new Error(error.message);
      return (data || []) as Payment[];
    }
    return [...loadLocal().payments];
  },

  async listCreditNotes(): Promise<CreditNote[]> {
    const sb = await activeSupabase();
    if (sb) {
      const { data, error } = await sb.from('credit_notes').select('*').order('issued_at', { ascending: false });
      if (error) throw new Error(error.message);
      return (data || []) as CreditNote[];
    }
    return [...loadLocal().creditNotes];
  },

  // ---------------- LOYALTY & COUPONS ----------------
  async listCoupons(): Promise<Coupon[]> {
    const sb = await activeSupabase();
    if (sb) {
      const { data, error } = await sb.from('coupons').select('*').order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return (data || []) as Coupon[];
    }
    return [...loadLocal().coupons];
  },

  async createCoupon(payload: {
    code: string;
    discount_type: 'PERCENT' | 'FLAT';
    discount_value: number;
    min_order_amount: number;
  }): Promise<Coupon> {
    const code = payload.code.trim().toUpperCase();
    const sb = await activeSupabase();
    if (sb) {
      const { data, error } = await sb
        .from('coupons')
        .insert({
          code,
          discount_type: payload.discount_type,
          discount_value: round2(payload.discount_value),
          min_order_amount: round2(payload.min_order_amount),
        })
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data as Coupon;
    }
    const db = loadLocal();
    if (db.coupons.some((c) => c.code === code)) throw new Error('Coupon code already exists.');
    const cpn: Coupon = {
      id: uid('cpn'),
      code,
      discount_type: payload.discount_type,
      discount_value: round2(payload.discount_value),
      min_order_amount: round2(payload.min_order_amount),
      usage_count: 0,
      is_active: true,
    };
    db.coupons.unshift(cpn);
    saveLocal(db);
    return cpn;
  },

  async toggleCoupon(id: string, isActive: boolean): Promise<void> {
    const sb = await activeSupabase();
    if (sb) {
      const { error } = await sb.from('coupons').update({ is_active: isActive }).eq('id', id);
      if (error) throw new Error(error.message);
      return;
    }
    const db = loadLocal();
    const c = db.coupons.find((x) => x.id === id);
    if (c) {
      c.is_active = isActive;
      saveLocal(db);
    }
  },

  // ---------------- GROUP WHATSAPP & EMAIL PUSH + AI DRAFT ----------------
  async listCampaigns(): Promise<Campaign[]> {
    const sb = await activeSupabase();
    if (sb) {
      const { data, error } = await sb.from('campaigns').select('*').order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return (data || []) as Campaign[];
    }
    return [...loadLocal().campaigns];
  },

  async listCommLogs(): Promise<CommunicationLog[]> {
    const sb = await activeSupabase();
    if (sb) {
      const { data, error } = await sb.from('communication_logs').select('*').order('sent_at', { ascending: false });
      if (error) throw new Error(error.message);
      return (data || []) as CommunicationLog[];
    }
    return [...loadLocal().commLogs];
  },

  async recordManualPushLogs(payload: {
    campaignName: string;
    targetGroup: string;
    channel: 'WHATSAPP' | 'EMAIL';
    subject: string;
    message: string;
    entries: { customer: Customer; recipient: string; status?: string }[];
  }): Promise<void> {
    const logs: Omit<CommunicationLog, 'id'>[] = payload.entries.map((e) => ({
      campaign_id: null,
      customer_id: e.customer.id,
      customer_name: e.customer.full_name,
      recipient: e.recipient,
      target_group: payload.targetGroup,
      channel: payload.channel,
      subject: payload.channel === 'EMAIL' ? payload.subject : '',
      message_body: payload.message.replace(/\{\{customer_name\}\}/gi, e.customer.full_name),
      status: e.status || 'SENT',
      provider_message_id: null,
      error_message: null,
      sent_at: new Date().toISOString(),
    }));

    const sb = await activeSupabase();
    if (sb) {
      const { data: camp } = await sb
        .from('campaigns')
        .insert({
          name: payload.campaignName,
          channel: payload.channel,
          target_group: payload.targetGroup,
          recipient_count: logs.length,
          sent_count: logs.length,
          failed_count: 0,
          subject: payload.subject,
          message_body: payload.message,
          status: 'SENT',
        })
        .select()
        .single();
      if (logs.length > 0) {
        await sb.from('communication_logs').insert(logs.map((l) => ({ ...l, campaign_id: camp?.id || null })));
      }
      return;
    }

    const db = loadLocal();
    const campId = uid('camp');
    db.campaigns.unshift({
      id: campId,
      name: payload.campaignName,
      channel: payload.channel,
      target_group: payload.targetGroup,
      recipient_count: logs.length,
      sent_count: logs.length,
      failed_count: 0,
      subject: payload.subject,
      message_body: payload.message,
      status: 'SENT',
      created_at: new Date().toISOString(),
    });
    logs.forEach((l) => db.commLogs.unshift({ id: uid('log'), ...l, campaign_id: campId }));
    saveLocal(db);
  },

  async pushGroupMessages(payload: {
    campaignName?: string;
    targetGroup: string;
    recipients: Customer[];
    channel: 'WHATSAPP' | 'EMAIL' | 'BOTH';
    subject: string;
    message: string;
  }): Promise<{
    sentCount: number;
    failedCount: number;
    serverReachable: boolean;
    note: string;
  }> {
    const cfg = getSupabaseConfig();
    const logsToWrite: Omit<CommunicationLog, 'id'>[] = [];
    let sentCount = 0;
    let failedCount = 0;
    let serverReachable = true;
    const notes: string[] = [];

    const dispatchChannel = async (ch: 'WHATSAPP' | 'EMAIL') => {
      const eligible = payload.recipients.filter((c) =>
        ch === 'WHATSAPP' ? c.whatsapp_opt_in && c.mobile : c.email_opt_in && c.email
      );
      if (eligible.length === 0) return;

      const endpoint =
        ch === 'WHATSAPP' ? `${cfg.serverUrl}/api/comms/whatsapp-push` : `${cfg.serverUrl}/api/comms/email-push`;
      const bodyPayload = {
        group: payload.targetGroup,
        subject: payload.subject,
        message: payload.message,
        recipients: eligible.map((c) => ({
          customer_id: c.id,
          name: c.full_name,
          phone: c.mobile,
          email: c.email,
        })),
      };

      try {
        const resp = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(bodyPayload),
        });
        const data = await resp.json();
        if (!data.configured) {
          notes.push(
            ch === 'WHATSAPP'
              ? 'WhatsApp Cloud API credentials not active yet on server — use the "Push All via WhatsApp Queue" button below.'
              : 'Email SMTP not active yet on server — use the "Email All (BCC)" button below.'
          );
        }
        (data.results || []).forEach((r: { customer_id?: string; name: string; recipient: string; status: string; provider_message_id?: string; error?: string }) => {
          if (r.status === 'SENT') sentCount += 1;
          else failedCount += 1;
          logsToWrite.push({
            campaign_id: null,
            customer_id: r.customer_id || null,
            customer_name: r.name,
            recipient: r.recipient,
            target_group: payload.targetGroup,
            channel: ch,
            subject: ch === 'EMAIL' ? payload.subject : '',
            message_body: payload.message.replace(/\{\{customer_name\}\}/gi, r.name),
            status: r.status,
            provider_message_id: r.provider_message_id || null,
            error_message: r.error || null,
            sent_at: new Date().toISOString(),
          });
        });
      } catch {
        serverReachable = false;
        eligible.forEach((c) => {
          failedCount += 1;
          logsToWrite.push({
            campaign_id: null,
            customer_id: c.id,
            customer_name: c.full_name,
            recipient: ch === 'WHATSAPP' ? c.mobile : c.email,
            target_group: payload.targetGroup,
            channel: ch,
            subject: ch === 'EMAIL' ? payload.subject : '',
            message_body: payload.message.replace(/\{\{customer_name\}\}/gi, c.full_name),
            status: 'NOT_CONFIGURED',
            error_message: 'Background push server not running — use "Email All (BCC)" or "Push All via WhatsApp Queue".',
            sent_at: new Date().toISOString(),
          });
        });
      }
    };

    if (payload.channel === 'WHATSAPP' || payload.channel === 'BOTH') await dispatchChannel('WHATSAPP');
    if (payload.channel === 'EMAIL' || payload.channel === 'BOTH') await dispatchChannel('EMAIL');

    const campStatus = sentCount > 0 ? (failedCount > 0 ? 'PARTIAL' : 'SENT') : 'QUEUED_MANUAL';
    const campName = payload.campaignName?.trim() || `${payload.targetGroup} ${payload.channel} Push`;

    const sb = await activeSupabase();
    if (sb) {
      const { data: camp } = await sb
        .from('campaigns')
        .insert({
          name: campName,
          channel: payload.channel,
          target_group: payload.targetGroup,
          recipient_count: payload.recipients.length,
          sent_count: sentCount,
          failed_count: failedCount,
          subject: payload.subject,
          message_body: payload.message,
          status: campStatus,
        })
        .select()
        .single();
      if (logsToWrite.length > 0) {
        await sb.from('communication_logs').insert(logsToWrite.map((l) => ({ ...l, campaign_id: camp?.id || null })));
      }
    } else {
      const db = loadLocal();
      const campId = uid('camp');
      db.campaigns.unshift({
        id: campId,
        name: campName,
        channel: payload.channel,
        target_group: payload.targetGroup,
        recipient_count: payload.recipients.length,
        sent_count: sentCount,
        failed_count: failedCount,
        subject: payload.subject,
        message_body: payload.message,
        status: campStatus,
        created_at: new Date().toISOString(),
      });
      logsToWrite.forEach((l) => db.commLogs.unshift({ id: uid('log'), ...l, campaign_id: campId }));
      saveLocal(db);
    }

    return {
      sentCount,
      failedCount,
      serverReachable,
      note: notes.join(' ') || (serverReachable ? 'Dispatch processed.' : 'Background API server not running — use "Email All (BCC)" or "WhatsApp Queue" buttons directly.'),
    };
  },

  async generateAiDraft(
    customerName: string,
    context: string,
    prompt: string
  ): Promise<{ draft: string; configured: boolean; provider: string }> {
    const cfg = getSupabaseConfig();
    try {
      const resp = await fetch(`${cfg.serverUrl}/api/ai/draft`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customerName, context, prompt }),
      });
      const data = await resp.json();
      if (resp.ok && data.draft) {
        return { draft: data.draft, configured: Boolean(data.configured), provider: data.provider || 'gemini' };
      }
    } catch {
      // Fallback structured CRM draft when server is offline
    }
    return {
      configured: false,
      provider: 'template-ready',
      draft:
        `Hello ${customerName},\n\n` +
        `${prompt || 'Greetings from OPTIVISION Opticals! We would love to assist you with your eyewear checkup or frame selection.'}` +
        `${context ? `\n\nNotes: ${context}` : ''}\n\n` +
        `Warm regards,\nOPTIVISION Opticals`,
    };
  },

  // ---------------- PDF EXPORTS ----------------
  async downloadInvoicePdf(inv: Invoice, thermal = false): Promise<void> {
    const settings = await storeApi.getSettings();
    const lines = [
      `${settings.store_name} | GSTIN: ${settings.gstin}`,
      `${settings.address} | Ph: ${settings.phone}`,
      '------------------------------------------------------------',
      `Invoice No: ${inv.invoice_number}   Date: ${formatDateIST(inv.invoice_date)}`,
      `Customer: ${inv.customer_name}   Supply: ${inv.supply_type}`,
      `Status: ${inv.status} / ${inv.payment_status}`,
      '------------------------------------------------------------',
      ...inv.items.map(
        (it) =>
          `${it.description.slice(0, 32)} x${it.quantity}  Tax:${it.gst_rate}%  Total: Rs.${it.line_total}`
      ),
      '------------------------------------------------------------',
      `Subtotal Taxable: Rs.${inv.subtotal_taxable}`,
      `Discount: Rs.${inv.discount_total}   GST: Rs.${inv.tax_total}`,
      `Grand Total: Rs.${inv.grand_total}`,
      `Amount Paid: Rs.${inv.amount_paid}   Balance Due: Rs.${inv.balance_due}`,
      'Thank you for choosing OPTIVISION Opticals!',
    ];
    const bytes = buildSimplePdfBytes(
      thermal ? settings.store_name : `TAX INVOICE - ${inv.invoice_number}`,
      lines,
      thermal
    );
    triggerDownload(bytes, `${inv.invoice_number}${thermal ? '-thermal' : ''}.pdf`);
  },

  async downloadRxPdf(rx: Prescription): Promise<void> {
    const settings = await storeApi.getSettings();
    const latest = rx.versions[rx.versions.length - 1];
    const lines = [
      `${settings.store_name} | ${settings.phone}`,
      `Prescription ID: ${rx.prescription_code} (Version ${rx.current_version})`,
      `Customer: ${rx.customer_name}`,
      `Optometrist: ${rx.prescribing_professional}`,
      `Exam Date: ${formatDateIST(rx.examination_date)}  Rx Date: ${formatDateIST(rx.prescription_date)}`,
      '------------------------------------------------------------',
      `RIGHT EYE (OD): SPH ${latest?.od_sph || '-'} | CYL ${latest?.od_cyl || '-'} | AXIS ${latest?.od_axis ?? '-'} | ADD ${latest?.od_add || '-'}`,
      `LEFT EYE  (OS): SPH ${latest?.os_sph || '-'} | CYL ${latest?.os_cyl || '-'} | AXIS ${latest?.os_axis ?? '-'} | ADD ${latest?.os_add || '-'}`,
      `Binocular PD: ${latest?.binocular_pd || '-'} mm`,
      `Distance VA (OD/OS): ${latest?.distance_vision_od || '-'} / ${latest?.distance_vision_os || '-'}`,
      `Near VA (OD/OS): ${latest?.near_vision_od || '-'} / ${latest?.near_vision_os || '-'}`,
      `Clinical Notes: ${latest?.notes || 'None'}`,
    ];
    const bytes = buildSimplePdfBytes(`EYE PRESCRIPTION - ${rx.prescription_code}`, lines, false);
    triggerDownload(bytes, `${rx.prescription_code}-v${rx.current_version}.pdf`);
  },
};
