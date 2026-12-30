export type ModuleKey =
  | 'approvals' | 'petty_cash' | 'crm' | 'selling' | 'buying' | 'customers' | 'suppliers'
  | 'returns' | 'stock' | 'stock_ledger' | 'production' | 'payments' | 'capital'
  | 'ledger' | 'reports' | 'tax' | 'users' | 'settings';

export interface Company {
  id: number;
  code?: string | null;
  name: string;
  country: string;
  currency: 'INR' | 'CAD' | 'USD';
  tax_regime: 'GST' | 'HST_VAT';
  role?: string;
  permissions?: string[];
}

export interface CompanyFeatures {
  packing_details: boolean;
  qc_and_month_color: boolean;
  sub_lot_pieces: boolean;
  a4_stickers: boolean;
  default_stickers_per_page: 6 | 8 | 10 | 12 | 14 | 15 | 16 | 18;
  invoice_style?: 'classic' | 'modern';
  inv_show_logo?: boolean;
  inv_show_phone_email?: boolean;
  inv_show_factory_address?: boolean;
  inv_show_pan?: boolean;
  inv_show_msme?: boolean;
  inv_show_cin?: boolean;
  inv_show_bank_qr?: boolean;
  inv_show_hsn_summary?: boolean;
  hsn_digits?: 4 | 6 | 8;
  business_preset?: 'trading' | 'manufacturing' | 'jobwork' | 'services' | 'custom';
  crm_enabled?: boolean;
  crm_sources?: string[];
}

export interface CrmActivityRecord {
  id: number;
  activity_type: 'NOTE' | 'CALL' | 'WHATSAPP' | 'EMAIL' | 'VISIT' | 'QUOTE' | 'STAGE_CHANGE';
  summary: string;
  created_by: string;
  created_at: string;
}

export interface CrmLeadRecord {
  id: number;
  lead_no: string;
  name: string;
  contact_person: string;
  phone: string;
  email: string;
  city: string;
  state: string;
  address: string;
  gstin: string;
  source: string;
  source_ref: string;
  product_interest: string;
  estimated_value: string;
  status: 'NEW' | 'CONTACTED' | 'QUOTED' | 'NEGOTIATION' | 'WON' | 'LOST';
  priority: 'LOW' | 'MEDIUM' | 'HIGH';
  next_followup_date: string;
  assigned_to: string;
  notes: string;
  converted_party_id: number | null;
  converted_party_name: string;
  converted_proforma_id: number | null;
  converted_proforma_number: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  activities?: CrmActivityRecord[];
}

export interface PartyPrintPrefs {
  show_phone: boolean;
  show_email: boolean;
  show_pan: boolean;
  show_contact_person: boolean;
}

export interface InventoryLotRecord {
  id: number;
  item_id: number;
  sku: string;
  item: string;
  unit: string;
  unit_cost: string;
  lot_number: string;
  received_date: string;
  available_quantity: string;
  raw_available_quantity?: string;
  reserved_quantity?: string;
  batch_specs: string;
  work_type?: 'MFG' | 'JOB' | 'TD' | 'FAB' | 'ASM' | '' | string;
  lot_category?: 'TDR' | 'RM' | 'WIP' | 'FG' | '' | string;
  qc_status?: 'OK' | 'HOLD' | 'PENDING' | 'REJECT' | string;
  pack_type?: string;
  qty_per_pack?: string;
  pack_count?: number | string;
  loose_qty?: string;
  packing_text?: string;
  rack_location?: string;
  supplier_name?: string;
  bill_ref?: string;
  notes?: string;
  pieces_total?: number;
  pieces_in_stock?: number;
}

export interface LotPieceRecord {
  id: number;
  piece_no: number;
  label: string;
  quantity: string;
  status: 'IN_STOCK' | 'DISPATCHED' | 'VOID';
  dispatched_voucher?: string;
  dispatched_date?: string;
  notes?: string;
}

export interface CompanyDetails extends Company {
  fy_start_month: number;
  logo_data_url?: string;
  address?: string;
  factory_address?: string;
  phone?: string;
  email?: string;
  gstin?: string;
  pan?: string;
  state?: string;
  msme_no?: string;
  cin_no?: string;
  features?: CompanyFeatures;
  bank_name?: string;
  bank_branch?: string;
  bank_account_name?: string;
  bank_account_no?: string;
  bank_ifsc?: string;
  upi_id?: string;
  default_cost_centre: string | null;
  cost_centres: { id: number; code: string; name: string }[];
  accounts: { code: string; name: string; account_type: string; is_cash_or_bank?: boolean; is_restricted?: boolean }[];
  ledger: { debit: string; credit: string; variance: string };
  permissions: string[];
}

export interface SessionUser {
  id: number;
  username: string;
  email: string;
  first_name?: string;
  last_name?: string;
  companies: { id: number; role: string; default_cost_centre: string | null; permissions?: string[] }[];
}

export interface PartyRecord {
  id: number;
  party_type: string;
  entity_type?: 'B2B' | 'PROPRIETORSHIP' | 'INDIVIDUAL' | string;
  gst_category?: 'REGISTERED_REGULAR' | 'COMPOSITION' | 'UNREGISTERED' | 'SEZ' | string;
  name: string;
  email: string;
  phone: string;
  tax_id: string;
  city?: string;
  postal_code?: string;
  address?: string;
  pan_no?: string;
  state?: string;
  contact_person?: string;
  print_prefs?: PartyPrintPrefs;
  outstanding_balance?: string;
}

export interface StockItemRecord {
  id: number;
  sku: string;
  name: string;
  category?: 'RAW_MATERIAL' | 'FINISHED_GOODS' | 'PACKAGING' | 'CONSUMABLES' | 'UTILITY' | string;
  unit: string;
  alt_unit?: string;
  alt_unit_factor?: string;
  hsn_code?: string;
  gst_rate?: string;
  purchase_rate?: string;
  selling_rate?: string;
  batch_specs: string;
  available_stock?: string;
  stock_value?: string;
}

export interface FixedAssetRecord {
  id: number;
  asset_name: string;
  category: string;
  quantity?: string;
  unit_rate?: string;
  purchase_value: string;
  depreciation_rate: string;
  acquisition_mode?: 'PURCHASED' | 'PARTNER_CONTRIBUTION' | 'OPENING_BALANCE' | string;
  acquisition_mode_label?: string;
  vendor_or_source?: string;
  invoice_ref?: string;
  cost_centre: string;
  voucher: string;
  voucher_date?: string;
  narration?: string;
  status: string;
}

declare global {
  interface Window {
    unitbizDesktop?: {
      saveCredentials: (username: string, password: string) => Promise<void>;
      loadSavedCredentials: () => Promise<{ username: string; password: string } | null>;
      clearSavedCredentials: () => Promise<void>;
    };
  }
}
