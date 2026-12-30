export interface AuthUser {
  id: string;
  store_id: string;
  employee_code: string;
  full_name: string;
  email: string;
  phone?: string | null;
  designation?: string | null;
  roles: string[];
  permissions: string[];
}

export interface StoreInfo {
  id: string;
  code: string;
  name: string;
  city?: string;
  is_primary: boolean;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL' | string;
  target_role?: string | null;
  entity_type?: string | null;
  entity_id?: string | null;
  is_read: boolean;
  created_at: string;
}

export interface Customer {
  id: string;
  customer_code: string;
  full_name: string;
  mobile: string;
  email?: string | null;
  date_of_birth?: string | null;
  gender?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  category: string;
  notes?: string | null;
  whatsapp_opt_in: boolean;
  email_opt_in: boolean;
  sms_opt_in: boolean;
  referral_code: string;
  registered_at: string;
  loyalty_points: string;
  loyalty_tier: string;
  is_demo?: boolean;
}

export interface Product {
  id: string;
  sku: string;
  barcode?: string | null;
  name: string;
  category_id?: string | null;
  category_name?: string | null;
  brand_id?: string | null;
  brand_name?: string | null;
  tax_category_id?: string | null;
  gst_rate: string;
  hsn_sac?: string | null;
  supplier_id?: string | null;
  model_number?: string | null;
  color?: string | null;
  size?: string | null;
  material?: string | null;
  purchase_price: string;
  selling_price: string;
  min_stock: number;
  quantity_on_hand: number;
  quantity_reserved: number;
  quantity_available: number;
  description?: string | null;
  is_active: boolean;
  is_demo?: boolean;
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
  monocular_pd_od?: string | null;
  monocular_pd_os?: string | null;
  binocular_pd?: string | null;
  near_pd?: string | null;
  distance_vision_od?: string | null;
  distance_vision_os?: string | null;
  near_vision_od?: string | null;
  near_vision_os?: string | null;
  examination_date: string;
  prescription_date: string;
  review_recommended_date?: string | null;
  prescribing_professional: string;
  notes?: string | null;
  attachment_storage_key?: string | null;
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
  latest?: PrescriptionVersion | null;
  versions: PrescriptionVersion[];
}

export interface OpticalOrder {
  id: string;
  order_number: string;
  customer_id: string;
  customer_name: string;
  prescription_id?: string | null;
  order_type: string;
  lens_coating?: string | null;
  lens_index?: string | null;
  tint?: string | null;
  quantity: number;
  supplier_id?: string | null;
  status: string;
  hours_in_current_status: number;
  order_date: string;
  expected_completion_date?: string | null;
  is_overdue: boolean;
  qc_passed: boolean;
  qc_notes?: string | null;
  subtotal: string;
  tax_amount: string;
  total_amount: string;
  advance_paid: string;
  balance_due: string;
  cancellation_reason?: string | null;
  notes?: string | null;
  status_history: Array<{
    id: string;
    from_status?: string | null;
    to_status: string;
    notes?: string | null;
    changed_at: string;
  }>;
}

export interface Invoice {
  id: string;
  invoice_number: string;
  invoice_date: string;
  customer_id: string;
  customer_name: string;
  order_id?: string | null;
  supply_type: string;
  subtotal_taxable: string;
  discount_total: string;
  cgst_total: string;
  sgst_total: string;
  igst_total: string;
  tax_total: string;
  grand_total: string;
  amount_paid: string;
  outstanding_amount: string;
  payment_status: string;
  status: string;
  items: Array<{
    id: string;
    product_id?: string | null;
    description: string;
    hsn_sac?: string | null;
    quantity: number;
    unit_price: string;
    taxable_value: string;
    gst_rate: string;
    line_total: string;
  }>;
}
