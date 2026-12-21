export type ModuleKey =
  | 'approvals' | 'petty_cash' | 'selling' | 'buying' | 'customers' | 'suppliers'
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

export interface CompanyDetails extends Company {
  fy_start_month: number;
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
