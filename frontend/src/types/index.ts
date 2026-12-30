export type UserRole = 'ADMIN' | 'OWNER' | 'CASHIER';

export interface AuthorizedUser {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  created_at?: string;
}

export interface StoreSettings {
  id: string;
  store_name: string;
  tagline: string;
  address: string;
  phone: string;
  email: string;
  gstin: string;
  invoice_prefix: string;
  next_invoice_number: number;
  loyalty_earn_rate: number;
  ai_provider: string;
  ai_model: string;
  whatsapp_enabled: boolean;
  email_enabled: boolean;
  ai_enabled: boolean;
}

export interface Product {
  id: string;
  sku: string;
  barcode: string;
  product_name: string;
  brand: string;
  category: string;
  model: string;
  colour: string;
  size: string;
  material: string;
  purchase_price: string;
  selling_price: string;
  gst_rate: string;
  hsn_sac: string;
  current_stock: number;
  minimum_stock: number;
  image_url: string;
  description: string;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface Customer {
  id: string;
  customer_code: string;
  full_name: string;
  mobile: string;
  email: string;
  city: string;
  category: string;
  group_tag: string;
  notes: string;
  ai_summary?: string;
  whatsapp_opt_in: boolean;
  email_opt_in: boolean;
  loyalty_points: string;
  loyalty_tier: string;
  referral_code: string;
  registered_at: string;
}

export interface CustomerFamilyMember {
  id: string;
  customer_id: string;
  full_name: string;
  relationship_type: string;
  created_at: string;
}

export interface CustomerFollowup {
  id: string;
  customer_id: string;
  followup_type: string;
  due_date: string;
  notes: string;
  status: 'OPEN' | 'DONE';
  created_at: string;
}

export interface PrescriptionVersion {
  id: string;
  version_number: number;
  od_sph?: string | null;
  od_cyl?: string | null;
  od_axis?: number | null;
  od_add?: string | null;
  od_prism?: string | null;
  od_base?: string | null;
  os_sph?: string | null;
  os_cyl?: string | null;
  os_axis?: number | null;
  os_add?: string | null;
  os_prism?: string | null;
  os_base?: string | null;
  binocular_pd?: string | null;
  distance_vision_od?: string | null;
  distance_vision_os?: string | null;
  near_vision_od?: string | null;
  near_vision_os?: string | null;
  prescribing_professional: string;
  examination_date: string;
  prescription_date: string;
  notes?: string | null;
  change_reason?: string | null;
  created_at: string;
}

export interface Prescription {
  id: string;
  prescription_code: string;
  customer_id: string;
  customer_name: string;
  current_version: number;
  prescribing_professional: string;
  examination_date: string;
  prescription_date: string;
  review_recommended_date?: string | null;
  versions: PrescriptionVersion[];
}

export interface InvoiceItem {
  product_id?: string | null;
  description: string;
  hsn_sac: string;
  quantity: number;
  unit_price: string;
  discount_amount: string;
  taxable_value: string;
  gst_rate: string;
  cgst_amount: string;
  sgst_amount: string;
  igst_amount: string;
  line_total: string;
}

export interface Invoice {
  id: string;
  invoice_number: string;
  invoice_date: string;
  customer_id: string;
  customer_name: string;
  supply_type: string;
  subtotal_taxable: string;
  discount_total: string;
  cgst_total: string;
  sgst_total: string;
  igst_total: string;
  tax_total: string;
  grand_total: string;
  amount_paid: string;
  balance_due: string;
  payment_status: 'PAID' | 'PARTIAL' | 'UNPAID' | 'REFUNDED';
  status: 'ISSUED' | 'CANCELLED';
  coupon_code?: string | null;
  created_by_email?: string;
  items: InvoiceItem[];
}

export interface Payment {
  id: string;
  receipt_number: string;
  invoice_id: string;
  customer_id: string;
  customer_name: string;
  payment_method: 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER';
  amount: string;
  status: 'COMPLETED' | 'REFUNDED';
  payment_date: string;
  notes: string;
}

export interface CreditNote {
  id: string;
  credit_note_number: string;
  invoice_id: string;
  invoice_number: string;
  customer_id: string;
  customer_name: string;
  amount: string;
  reason: string;
  issued_at: string;
}

export interface Coupon {
  id: string;
  code: string;
  discount_type: 'PERCENT' | 'FLAT';
  discount_value: string;
  min_order_amount: string;
  usage_count: number;
  is_active: boolean;
}

export interface Campaign {
  id: string;
  name: string;
  channel: 'WHATSAPP' | 'EMAIL' | 'BOTH';
  target_group: string;
  recipient_count: number;
  sent_count: number;
  failed_count: number;
  subject: string;
  message_body: string;
  status: string;
  created_at: string;
}

export interface CommunicationLog {
  id: string;
  campaign_id?: string | null;
  customer_id?: string | null;
  customer_name: string;
  recipient: string;
  target_group: string;
  channel: 'WHATSAPP' | 'EMAIL';
  subject: string;
  message_body: string;
  status: string;
  provider_message_id?: string | null;
  error_message?: string | null;
  sent_at: string;
}
