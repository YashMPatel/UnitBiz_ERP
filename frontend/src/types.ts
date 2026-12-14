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

declare global {
  interface Window {
    unitbizDesktop?: {
      saveCredentials: (username: string, password: string) => Promise<void>;
      loadSavedCredentials: () => Promise<{ username: string; password: string } | null>;
      clearSavedCredentials: () => Promise<void>;
    };
  }
}
