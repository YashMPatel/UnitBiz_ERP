import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, CSSProperties, FormEvent } from 'react';
import {
  ArrowLeft, ArrowRight, Bell, BookOpen, Building2, CheckCircle2, ChevronDown,
  ClipboardCheck, CornerUpLeft, Download, Factory, FileText, KeyRound, Landmark, Layers3, Lock,
  LogOut, Megaphone, Package, PlusCircle, QrCode, ReceiptText, Settings, ShoppingBag, ShoppingCart,
  Truck, Upload, UserCheck, Users, Wallet, X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { InstallShareModal } from './InstallShareModal';
import { UserGuideModal } from './UserGuideModal';
import { ForgotPasswordModal } from './ForgotPasswordModal';
import { OfflineQueueBadge } from './OfflineQueueBadge';
import { AppVersionBanner } from './AppVersionBanner';
import { fetchGrnLots, printGrnGateSlip } from './InwardGrnModal';
import type { GrnRecord } from './InwardGrnModal';
import { StickerPrinterModal } from './StickerPrinterModal';
import { request, requestBlob } from './api';
import {
  CompanyFeaturesPanel, CompanyGovernancePanel, CompanyProfilePanel, DirectoryPanel, InventoryPanel, LedgerPanel,
  ReportPanel, UserAccessPanel as OperationsUserAccessPanel,
} from './OperationsPanels';
import {
  BuyingPanel, PaymentsPanel, ReturnsPanel, SellingPanel, TaxCompliancePanel,
} from './TradePanels';
import { TreasuryPayrollPanel } from './TreasuryPayrollPanel';
import { CrmPanel } from './CrmPanel';
import { LoansPanel } from './LoansPanel';
import { DocumentQueryModal } from './DocumentQueryPanel';
import type { Company, CompanyDetails, FixedAssetRecord, InventoryLotRecord, ModuleKey, SessionUser } from './types';

const ACQUISITION_MODE_LABELS: Record<string, string> = {
  PURCHASED: 'Direct Purchase (Vendor Bill)',
  PARTNER_CONTRIBUTION: 'Partner Contribution (In-Kind)',
  OPENING_BALANCE: 'Opening Balance',
};

const groups: { title: string; modules: [ModuleKey, string, string, LucideIcon, string][] }[] = [
  { title: 'Priority & Counter Desk', modules: [
    ['approvals', 'Approvals & Query Hub (Maker-Checker)', 'Review drafts, approvals and internal queries.', ClipboardCheck, '#f59e0b'],
    ['petty_cash', 'Petty Cash, Advances & Salary', 'Requests, salary payouts and cash counter.', Wallet, '#8b5cf6'],
  ] },
  { title: '1. Sales & Purchase', modules: [
    ['crm', 'CRM (Leads, Follow-ups, WA & Email)', 'IndiaMART, TradeIndia, Justdial & custom inquiries with ₹0 WhatsApp/Email.', Megaphone, '#e11d48'],
    ['selling', 'Selling (Challan & Invoice)', 'Sales challans, dispatch and customer invoices.', ShoppingCart, '#0284c7'],
    ['buying', 'Buying (Bills & Inward Lots)', 'Supplier bills and incoming inventory lots.', ShoppingBag, '#0ea5e9'],
    ['customers', 'Customers (Debtors)', 'Customer directory and unified receivables.', Users, '#2563eb'],
    ['suppliers', 'Suppliers (Creditors)', 'Supplier directory and unified payables.', Truck, '#4f46e5'],
    ['returns', 'Credit & Debit Notes (Returns)', 'Sales and purchase returns with adjustments.', ReceiptText, '#ec4899'],
  ] },
  { title: '2. Inventory & Factory Production', modules: [
    ['stock', 'Stock Items & Master', 'Item master, units and batch specifications.', Package, '#0891b2'],
    ['stock_ledger', 'Stock Movement Ledger (Lot-Wise)', 'Inward, outward and distinct lot history.', Layers3, '#0d9488'],
    ['production', 'Factory BOM & Production Orders', 'Order-wise BOM and factory production tracking.', Factory, '#10b981'],
  ] },
  { title: '3. Banking & General Ledger', modules: [
    ['payments', 'Payments & Bank Reconciliation', 'Payments, receipts, contra and UTR / cheque matching.', Landmark, '#16a34a'],
    ['ledger', 'General Ledger & Folders', 'Unified company-wide double-entry ledger.', BookOpen, '#334155'],
  ] },
  { title: '4. Reports & Governance', modules: [
    ['reports', 'P&L, Balance Sheet & Trial Balance', 'Financial statements from posted ledger entries.', FileText, '#2563eb'],
    ['tax', 'GST / HST Tax Returns & Register', 'Tax register and return preparation.', ReceiptText, '#d97706'],
    ['users', 'Users Management & RBAC (18 Permissions)', 'User roles, cost-centre lock and module permissions.', Users, '#dc2626'],
    ['settings', 'Company Settings, Capital, Assets & Audit Trail', 'Company setup, bank QR, partner capital, fixed assets & audit history.', Settings, '#0f172a'],
  ] },
];
const allModules = groups.flatMap((group) => group.modules);
const formatter = (currency: string) => new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : undefined, {
  style: 'currency', currency, minimumFractionDigits: 2,
});
const getToken = () => localStorage.getItem('unitbiz_access') || '';
function canAccessModule(user: SessionUser, company: CompanyDetails, module: ModuleKey): boolean {
  const preset = company.features?.business_preset || 'custom';
  if (module === 'crm' && company.features?.crm_enabled === false) return false;
  if (preset === 'services' && ['stock', 'stock_ledger', 'production'].includes(module)) return false;
  if (preset === 'trading' && module === 'production') return false;
  const membership = user.companies.find((item) => item.id === company.id);
  const role = company.role || membership?.role;
  const cc = company.default_cost_centre || membership?.default_cost_centre;
  if (module === 'crm' && role === 'STAFF' && cc === 'FACTORY') return false;
  if (role === 'ADMIN' || role === 'OWNER') return true;
  const permissions = Array.isArray(company.permissions) ? company.permissions : membership?.permissions;
  if (module === 'crm' && ['ACCOUNTANT', 'CA', 'CEO', 'GM', 'MANAGER'].includes(String(role || ''))) return true;
  if (Array.isArray(permissions)) return permissions.includes(module);
  if (role === 'ACCOUNTANT' || role === 'CA') return !['users', 'settings'].includes(module);
  if (role === 'STAFF') return [
    'petty_cash', 'crm', 'selling', 'buying', 'customers', 'suppliers', 'returns',
    'stock', 'stock_ledger', 'production',
  ].includes(module);
  return ['approvals', 'crm', 'ledger', 'reports', 'tax'].includes(module);
}

export default function App() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [company, setCompany] = useState<CompanyDetails | null>(null);
  const [module, setModule] = useState<ModuleKey | null>(null);
  const [costCentre, setCostCentre] = useState('ALL');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [showCreateCompany, setShowCreateCompany] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [companySelection, setCompanySelection] = useState(0);
  const [menuSelection, setMenuSelection] = useState(0);
  const lastKeyNavAt = useRef(0);
  const [drafts, setDrafts] = useState<VoucherSummary[]>([]);
  const [vouchers, setVouchers] = useState<VoucherSummary[]>([]);
  const [pendingGrns, setPendingGrns] = useState<GrnRecord[]>([]);

  const logout = useCallback(() => {
    localStorage.removeItem('unitbiz_access');
    localStorage.removeItem('unitbiz_refresh');
    localStorage.removeItem('unitbiz_user');
    setUser(null);
    setCompany(null);
    setCompanies([]);
    setModule(null);
    setCompanySelection(0);
    setMessage('');
  }, []);

  useEffect(() => {
    const expireSession = () => logout();
    window.addEventListener('unitbiz:session-expired', expireSession);
    return () => window.removeEventListener('unitbiz:session-expired', expireSession);
  }, [logout]);

  useEffect(() => {
    if (!showProfile) return;
    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target as Element | null;
      if (!target || !target.closest('.profile-wrap')) {
        setShowProfile(false);
      }
    };
    const handleMenuEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowProfile(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleMenuEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleMenuEscape);
    };
  }, [showProfile]);

  const loadCompanies = useCallback(async () => {
    const list = await request<Company[]>('/companies/');
    setCompanies(list);
  }, []);

  const syncCompanySession = useCallback((details: CompanyDetails) => {
    setUser((current) => {
      if (!current) return current;
      const nextCompanies = current.companies.map((item) => (
        item.id === details.id
          ? {
            ...item,
            role: details.role || item.role,
            permissions: details.permissions ?? item.permissions,
            default_cost_centre: details.default_cost_centre ?? item.default_cost_centre,
          }
          : item
      ));
      const updated = { ...current, companies: nextCompanies };
      localStorage.setItem('unitbiz_user', JSON.stringify(updated));
      return updated;
    });
  }, []);

  const loadCompany = useCallback(async (selected: Company) => {
    setBusy(true);
    setMessage('');
    try {
      const details = await request<CompanyDetails>(`/companies/${selected.id}/`);
      setCompany(details);
      syncCompanySession(details);
      setModule(null);
      setCostCentre(details.role === 'STAFF' ? (details.default_cost_centre || 'ALL') : 'ALL');
      const [list, grnList] = await Promise.all([
        request<VoucherSummary[]>(`/companies/${selected.id}/vouchers/`),
        request<GrnRecord[]>(`/companies/${selected.id}/grns/?status=PENDING_BILL`).catch(() => [] as GrnRecord[]),
      ]);
      setVouchers(list);
      setDrafts(list.filter((voucher) => voucher.status === 'DRAFT'));
      setPendingGrns(grnList || []);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not load company.');
    } finally {
      setBusy(false);
    }
  }, [syncCompanySession]);

  useEffect(() => {
    const savedUser = localStorage.getItem('unitbiz_user');
    const savedToken = getToken();
    if (savedUser && savedToken) {
      try {
        const parsed = JSON.parse(savedUser) as SessionUser;
        setUser(parsed);
        void request<Company[]>('/companies/').then((list) => setCompanies(list)).catch((error: unknown) => {
          setMessage(error instanceof Error ? error.message : 'Could not restore your session.');
        });
      } catch {
        logout();
      }
    }
  }, [logout]);

  const activeMembership = user?.companies.find((membership) => membership.id === company?.id);
  const isStaff = (company?.role || activeMembership?.role) === 'STAFF';
  const [hubKpis, setHubKpis] = useState<{ bankCash: number; receivables: number; payables: number; restricted: boolean }>({
    bankCash: 0, receivables: 0, payables: 0, restricted: false,
  });

  const refreshVouchers = async () => {
    if (!company) return;
    const [list, details, grnList] = await Promise.all([
      request<VoucherSummary[]>(`/companies/${company.id}/vouchers/`),
      request<CompanyDetails>(`/companies/${company.id}/`),
      request<GrnRecord[]>(`/companies/${company.id}/grns/?status=PENDING_BILL`).catch(() => [] as GrnRecord[]),
    ]);
    setVouchers(list);
    setDrafts(list.filter((voucher) => voucher.status === 'DRAFT'));
    setPendingGrns(grnList || []);
    setCompany(details);
    syncCompanySession(details);
  };

  useEffect(() => {
    if (!user || !company || module) return;
    if (!canAccessModule(user, company, 'reports')) {
      setHubKpis({ bankCash: 0, receivables: 0, payables: 0, restricted: true });
      return;
    }
    let active = true;
    const params = new URLSearchParams({ view: 'reports' });
    if (costCentre !== 'ALL') params.set('cost_centre', costCentre);
    void request<{ trial_balance: { code: string; balance: string }[]; kpis?: { cash_bank_balance?: string } }>(`/companies/${company.id}/reports/?${params.toString()}`)
      .then((report) => {
        if (!active) return;
        const cashCodes = new Set(
          company.accounts
            .filter((account) => !account.is_restricted && (account.is_cash_or_bank || ['1000', '1010'].includes(account.code)))
            .map((account) => account.code),
        );
        let bankCash = 0;
        let receivables = 0;
        let payables = 0;
        for (const row of report.trial_balance || []) {
          const val = Number(row.balance || 0);
          if (cashCodes.has(row.code)) bankCash += val;
          else if (row.code.startsWith('1100')) receivables += val;
          else if (row.code.startsWith('2100')) payables += val;
        }
        if (report.kpis?.cash_bank_balance !== undefined) {
          bankCash = Number(report.kpis.cash_bank_balance || 0);
        }
        setHubKpis({ bankCash, receivables, payables, restricted: false });
      })
      .catch(() => {
        if (active) setHubKpis({ bankCash: 0, receivables: 0, payables: 0, restricted: true });
      });
    return () => { active = false; };
  }, [user, company, module, costCentre]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
      if (typing) return;
      if (event.key === 'Escape') {
        if (showProfileModal) setShowProfileModal(false);
        else if (showProfile) setShowProfile(false);
        else if (showCreateCompany) setShowCreateCompany(false);
        else if (showShare) setShowShare(false);
        else if (module) setModule(null);
        else if (company) setCompany(null);
        else if (user) logout();
        return;
      }
      if (!user || !company) return;
      if (module) {
        if (['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].includes(event.key)) {
          const focusables = Array.from(
            document.querySelectorAll<HTMLElement>('.workspace button:not([disabled]), .workspace a[href], .workspace [tabindex]:not([tabindex="-1"])'),
          ).filter((el) => el.offsetParent !== null);
          if (focusables.length === 0) return;
          event.preventDefault();
          const activeIdx = focusables.indexOf(document.activeElement as HTMLElement);
          const step = (event.key === 'ArrowDown' || event.key === 'ArrowRight') ? 1 : -1;
          const nextIdx = activeIdx < 0
            ? (step > 0 ? 0 : focusables.length - 1)
            : (activeIdx + step + focusables.length) % focusables.length;
          const nextEl = focusables[nextIdx];
          if (nextEl) {
            nextEl.focus({ preventScroll: true });
            nextEl.scrollIntoView({ behavior: 'auto', block: 'nearest' });
          }
        }
        return;
      }
      const visibleModules = allModules.filter(([key]) => canAccessModule(user, company, key));
      if (visibleModules.length === 0) return;
      const selectByKey = (idx: number) => {
        lastKeyNavAt.current = Date.now();
        setMenuSelection(idx);
        const key = visibleModules[idx]?.[0];
        if (key) {
          requestAnimationFrame(() => {
            const cardEl = document.querySelector<HTMLElement>(`[data-gateway-module="${key}"]`);
            if (cardEl) cardEl.scrollIntoView({ behavior: 'auto', block: 'nearest' });
          });
        }
      };
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault();
        const nextIdx = (menuSelection + (event.key === 'ArrowRight' ? 1 : visibleModules.length - 1)) % visibleModules.length;
        selectByKey(nextIdx);
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const cards = Array.from(document.querySelectorAll<HTMLElement>('[data-gateway-module]'));
        const curKey = visibleModules[menuSelection]?.[0];
        const curEl = cards.find((el) => el.dataset.gatewayModule === curKey);
        if (curEl && cards.length > 1) {
          const curRect = curEl.getBoundingClientRect();
          const curCenterX = curRect.left + curRect.width / 2;
          const isDown = event.key === 'ArrowDown';
          const candidates = cards.filter((el) => {
            const r = el.getBoundingClientRect();
            return isDown ? r.top > curRect.bottom - 6 : r.bottom < curRect.top + 6;
          });
          if (candidates.length > 0) {
            const rowTop = isDown
              ? Math.min(...candidates.map((el) => el.getBoundingClientRect().top))
              : Math.max(...candidates.map((el) => el.getBoundingClientRect().top));
            const sameRow = candidates.filter((el) => Math.abs(el.getBoundingClientRect().top - rowTop) < 18);
            const best = sameRow.reduce((prev, el) => {
              const distEl = Math.abs(el.getBoundingClientRect().left + el.getBoundingClientRect().width / 2 - curCenterX);
              const distPrev = Math.abs(prev.getBoundingClientRect().left + prev.getBoundingClientRect().width / 2 - curCenterX);
              return distEl < distPrev ? el : prev;
            }, sameRow[0]);
            const nextIdx = visibleModules.findIndex(([k]) => k === best.dataset.gatewayModule);
            if (nextIdx >= 0) {
              selectByKey(nextIdx);
              return;
            }
          }
        }
        const fallbackIdx = (menuSelection + (event.key === 'ArrowDown' ? 1 : visibleModules.length - 1)) % visibleModules.length;
        selectByKey(fallbackIdx);
      } else if (event.key === 'Enter') {
        const picked = visibleModules[Math.min(menuSelection, visibleModules.length - 1)]?.[0];
        if (picked && canAccessModule(user, company, picked)) setModule(picked);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [user, company, module, menuSelection, showProfile, showProfileModal, showCreateCompany, showShare, logout]);

  if (!user) {
    return <Login
      onSignedIn={(token, refresh, session) => {
        localStorage.setItem('unitbiz_access', token);
        localStorage.setItem('unitbiz_refresh', refresh);
        localStorage.setItem('unitbiz_user', JSON.stringify(session));
        setUser(session);
        void loadCompanies();
      }}
      onShowShare={() => setShowShare(true)}
      showShare={showShare}
      onCloseShare={() => setShowShare(false)}
      onMessage={setMessage}
      message={message}
    />;
  }

  if (!company) {
    return <CompanyGateway
      companies={companies}
      userName={user.username}
      selectedIndex={companySelection}
      onSelectIndex={setCompanySelection}
      onSelect={(selected) => void loadCompany(selected)}
      onQuit={logout}
      onCreate={() => setShowCreateCompany(true)}
      onRefresh={loadCompanies}
      onMessage={setMessage}
      message={message}
      busy={busy}
      showCreate={showCreateCompany}
      onCloseCreate={() => setShowCreateCompany(false)}
      onCreated={(created) => {
        setCompanies((current) => [...current, created]);
        setShowCreateCompany(false);
        void loadCompany(created);
      }}
    />;
  }

  if (module) {
    const found = allModules.find(([key]) => key === module);
    return <>
      <Workspace
        module={module}
        title={found?.[1] || 'Module'}
        company={company}
        user={user}
        costCentre={costCentre}
        costCentres={company.cost_centres}
        staffLocked={isStaff}
        vouchers={vouchers}
        drafts={drafts}
        pendingGrns={pendingGrns}
        onBack={() => setModule(null)}
        onCostCentre={setCostCentre}
        onRefresh={refreshVouchers}
        onRefreshCompanies={loadCompanies}
        onMessage={setMessage}
        message={message}
        showProfile={showProfile}
        setShowProfile={setShowProfile}
        onOpenProfileModal={() => { setShowProfile(false); setShowProfileModal(true); }}
        onSwitchCompany={() => { setShowProfile(false); setModule(null); setCompany(null); }}
        onOpenShare={() => { setShowProfile(false); setShowShare(true); }}
        onOpenGuide={() => { setShowProfile(false); setShowGuide(true); }}
        onLogout={logout}
      />
      {showShare && <InstallShareModal onClose={() => setShowShare(false)} />}
      {showGuide && <UserGuideModal onClose={() => setShowGuide(false)} />}
      {showProfileModal && (
        <UserProfileDialog
          company={company}
          user={user}
          role={activeMembership?.role || company.role || ''}
          onClose={() => setShowProfileModal(false)}
          onUpdated={(updatedUser, note) => {
            setUser(updatedUser);
            localStorage.setItem('unitbiz_user', JSON.stringify(updatedUser));
            setMessage(note);
          }}
          onMessage={setMessage}
        />
      )}
    </>;
  }

  const roleCode = String(activeMembership?.role || company.role || '').toUpperCase();
  const deskLabel = roleCode === 'CA'
    ? 'CA / AUDIT HEADOFFICE'
    : roleCode === 'ACCOUNTANT'
      ? 'ACCOUNTS & TREASURY DESK'
      : roleCode === 'STAFF'
        ? `${company.default_cost_centre || 'UNIT'} OPERATIONS DESK`
        : ['CEO', 'GM', 'MANAGER'].includes(roleCode)
          ? `${roleCode} EXECUTIVE DESK`
          : 'CONSOLIDATED OWNER VIEW';
  const tbVariance = Number(company.ledger.variance || 0);
  const tbBalanced = Math.abs(tbVariance) < 0.005;
  const formatMoney = (value: number) => formatter(company.currency).format(value);

  return (
    <main className="hub-shell">
      <header className="topbar">
        <button className="topbar-back" onClick={() => setCompany(null)}><ArrowLeft size={15} /><span>Companies</span><kbd>Esc</kbd></button>
        <div className="hub-title">GATEWAY OF UNITBIZ <AppVersionBanner inline /></div>
        <label className="centre-select"><span>COST CENTRE</span><select value={costCentre} disabled={isStaff} onChange={(event) => setCostCentre(event.target.value)}>
          <option value="ALL">All Cost Centres (Consolidated)</option>
          {company.cost_centres.map((centre) => <option key={centre.id} value={centre.code}>{centre.name} ({centre.code})</option>)}
        </select>{isStaff && <span className="lock-tag">LOCKED</span>}</label>
        {canAccessModule(user, company, 'approvals') && (
          <button
            className="top-icon"
            onClick={() => setModule('approvals')}
            title="Pending approvals & GRN verifications"
          >
            <Bell size={17} />
            {(() => {
              const draftCnt = drafts.filter((d) => d.metadata?.doc_type !== 'PROFORMA' && d.metadata?.doc_type !== 'CHALLAN' && !String(d.narration || '').includes('[PROFORMA INVOICE]') && !String(d.narration || '').includes('[DELIVERY CHALLAN]')).length;
              const grnCnt = pendingGrns.filter((g) => !g.is_approved).length;
              const total = draftCnt + grnCnt;
              return total > 0 ? <span className="notification">{total}</span> : null;
            })()}
          </button>
        )}
        <OfflineQueueBadge companyId={company.id} onSynced={(msg) => { setMessage(msg); void loadCompany(company); }} />
        <span className="company-pill"><Building2 size={15} />{company.name}<kbd>Esc</kbd></span>
        <div className="profile-wrap">
          <button className="avatar" onClick={() => setShowProfile((open) => !open)} aria-label="User menu">
            {(user.first_name?.[0] || user.username.slice(0, 1)).toUpperCase()}
            <ChevronDown size={12} />
          </button>
          {showProfile && (
            <div className="profile-menu">
              <div className="profile-menu-head">
                <strong>{[user.first_name, user.last_name].filter(Boolean).join(' ') || user.username}</strong>
                <span>{activeMembership?.role || company.role}</span>
              </div>
              <div className="profile-menu-items">
                <button type="button" onClick={() => { setShowProfile(false); setShowProfileModal(true); }}>
                  <UserCheck size={15} /> My Profile &amp; Password
                </button>
                <button type="button" onClick={() => { setShowProfile(false); setCompany(null); }}>
                  <Building2 size={15} /> Switch Company
                </button>
                <button type="button" onClick={() => { setShowProfile(false); setShowShare(true); }}>
                  <QrCode size={15} /> Install / Share App
                </button>
                <button type="button" onClick={() => { setShowProfile(false); setShowGuide(true); }}>
                  <BookOpen size={15} /> User Guide &amp; Demo Flow
                </button>
                <button type="button" className="danger" onClick={logout}>
                  <LogOut size={15} /> Sign out
                </button>
              </div>
            </div>
          )}
        </div>
      </header>
      {showShare && <InstallShareModal onClose={() => setShowShare(false)} />}
      {showGuide && <UserGuideModal onClose={() => setShowGuide(false)} />}
      {showProfileModal && (
        <UserProfileDialog
          company={company}
          user={user}
          role={activeMembership?.role || company.role || ''}
          onClose={() => setShowProfileModal(false)}
          onUpdated={(updatedUser, note) => {
            setUser(updatedUser);
            localStorage.setItem('unitbiz_user', JSON.stringify(updatedUser));
            setMessage(note);
          }}
          onMessage={setMessage}
        />
      )}
      <section className="hub-content">
        <div className="hub-hero">
          <div className="hub-hero-top">
            <div>
              <div className="hub-hero-badges">
                <span className="hub-hero-badge">GATEWAY OF UNITBIZ</span>
                <span className="hub-hero-desk">{deskLabel}</span>
                <span className={`tb-lock-badge ${tbBalanced ? '' : 'warn'}`}>
                  <span className="tb-lock-dot" />
                  <Lock size={12} />
                  {tbBalanced ? 'Dr == Cr · Trial Balance Locked' : `Dr ≠ Cr · Variance ${formatMoney(tbVariance)}`}
                </span>
              </div>
              <h1>{company.name}</h1>
              <p className="hub-hero-sub">
                Select a module below (or use <strong>Arrow Keys + Enter</strong>) to open full-screen workspace. Press <strong>Esc</strong> anytime to return here.
              </p>
            </div>
            <button type="button" className="hub-switch-btn" onClick={() => setCompany(null)}>
              <CornerUpLeft size={16} />
              <span>Switch Company (Esc)</span>
            </button>
          </div>

          {!hubKpis.restricted && (
          <div className="hub-kpi-grid">
            <div className="hub-kpi-card">
              <div>
                <div className="hub-kpi-label">Bank &amp; Cash</div>
                <div className="hub-kpi-value">{hubKpis.restricted ? 'Restricted' : formatMoney(hubKpis.bankCash)}</div>
                <div className="hub-kpi-sub">{costCentre === 'ALL' ? 'Consolidated liquid balance' : `${costCentre} liquid balance`}</div>
              </div>
              <div className="hub-kpi-icon" style={{ background: 'rgba(56, 189, 248, 0.18)', color: '#38bdf8' }}>
                <Landmark size={18} />
              </div>
            </div>
            <div className="hub-kpi-card">
              <div>
                <div className="hub-kpi-label">Receivables (Debtors)</div>
                <div className="hub-kpi-value">{hubKpis.restricted ? 'Restricted' : formatMoney(hubKpis.receivables)}</div>
                <div className="hub-kpi-sub">Customer outstanding</div>
              </div>
              <div className="hub-kpi-icon" style={{ background: 'rgba(96, 165, 250, 0.18)', color: '#60a5fa' }}>
                <Users size={18} />
              </div>
            </div>
            <div className="hub-kpi-card">
              <div>
                <div className="hub-kpi-label">Payables (Creditors)</div>
                <div className="hub-kpi-value">{hubKpis.restricted ? 'Restricted' : formatMoney(hubKpis.payables)}</div>
                <div className="hub-kpi-sub">Supplier dues</div>
              </div>
              <div className="hub-kpi-icon" style={{ background: 'rgba(251, 191, 36, 0.18)', color: '#fbbf24' }}>
                <Truck size={18} />
              </div>
            </div>
            <div className="hub-kpi-card">
              <div>
                <div className="hub-kpi-label">Trial Balance Lock</div>
                <div className="hub-kpi-value">{tbBalanced ? 'Dr == Cr' : formatMoney(tbVariance)}</div>
                <div className="hub-kpi-sub">Dr {formatMoney(Number(company.ledger.debit || 0))} · Cr {formatMoney(Number(company.ledger.credit || 0))}</div>
              </div>
              <div className="hub-kpi-icon" style={{ background: tbBalanced ? 'rgba(16, 185, 129, 0.2)' : 'rgba(245, 158, 11, 0.2)', color: tbBalanced ? '#34d399' : '#fbbf24' }}>
                <Lock size={18} />
              </div>
            </div>
          </div>
          )}
        </div>
        {message && <div className="notice" role="status">{message}<button onClick={() => setMessage('')} aria-label="Dismiss">×</button></div>}
        <div className="module-groups">
          {(() => {
            const visibleModules = allModules.filter(([key]) => canAccessModule(user, company, key));
            const visibleGroups = groups
              .map((group) => ({
                ...group,
                modules: group.modules.filter(([key]) => canAccessModule(user, company, key)),
              }))
              .filter((group) => group.modules.length > 0);
            return visibleGroups.map((group) => (
              <section className="module-group" key={group.title}>
                <h2>{group.title}</h2>
                <div className="module-grid">
                  {group.modules.map(([key, title, description, Icon, accent]) => {
                    const index = visibleModules.findIndex(([candidate]) => candidate === key);
                    const approvalCount = drafts.filter((d) => d.metadata?.doc_type !== 'PROFORMA' && !String(d.narration || '').includes('[PROFORMA INVOICE]')).length;
                    const badgeCount = key === 'approvals' && approvalCount > 0 ? approvalCount : undefined;
                    return (
                      <button
                        key={key}
                        data-gateway-module={key}
                        title={description}
                        className={`module-card ${index === menuSelection ? 'selected' : ''}`}
                        style={{ '--card-accent': accent } as CSSProperties}
                        onMouseEnter={() => { if (Date.now() - lastKeyNavAt.current > 350) setMenuSelection(index); }}
                        onClick={() => setModule(key)}
                      >
                        <div className="module-card-main">
                          <span className="module-icon" style={{ background: `${accent}18`, color: accent }}><Icon size={20} /></span>
                          <span className="module-card-copy">
                            <span className="module-card-title-row">
                              <span>{title}</span>
                              {badgeCount !== undefined && <span className="module-card-badge">{badgeCount}</span>}
                            </span>
                            <small>{description}</small>
                          </span>
                        </div>
                        <ArrowRight size={16} className="module-card-arrow" />
                      </button>
                    );
                  })}
                </div>
              </section>
            ));
          })()}
        </div>
      </section>
    </main>
  );
}

interface VoucherSummary {
  id: number;
  number: string;
  type: string;
  date: string;
  status: 'DRAFT' | 'POSTED' | 'REJECTED';
  narration: string;
  cost_centre: string;
  party: string;
  gross: string;
  base: string;
  tax: string;
  other_cuts: string;
  payment_status: 'PAID' | 'UNPAID' | 'PARTIAL';
  metadata?: { doc_type?: string; _is_proforma_table?: boolean; [key: string]: unknown };
}

function Login(props: {
  onSignedIn: (token: string, refresh: string, user: SessionUser) => void;
  onShowShare: () => void;
  showShare: boolean;
  onCloseShare: () => void;
  onMessage: (message: string) => void;
  message: string;
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [loading, setLoading] = useState(false);
  const [showForgot, setShowForgot] = useState(false);
  const [showSignup, setShowSignup] = useState(false);
  const [showAccessRequest, setShowAccessRequest] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!remember || !window.unitbizDesktop) return;
    void window.unitbizDesktop.loadSavedCredentials().then((credentials) => {
      if (credentials) {
        setUsername(credentials.username);
        setPassword(credentials.password);
      }
    }).catch(() => setError('Saved credentials could not be read from Windows secure storage.'));
  }, [remember]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      const data = await request<{ access: string; refresh: string; user: SessionUser }>('/auth/login/', {
        method: 'POST',
        body: JSON.stringify({ username: username.trim(), password }),
      });
      if (remember && window.unitbizDesktop) {
        await window.unitbizDesktop.saveCredentials(username, password);
      } else if (window.unitbizDesktop) {
        await window.unitbizDesktop.clearSavedCredentials();
      }
      props.onSignedIn(data.access, data.refresh, data.user);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  };

  return <main className="login-page">
    <div className="login-brand">
      <div className="brand-mark">
        <span className="brand-mark-letters">U<span>B</span></span>
        <span className="brand-mark-sub">UNITBIZ</span>
      </div>
      <h1>Sign In</h1>
      <p>Welcome! Please sign in to continue.</p>
    </div>
    <form className="login-card" onSubmit={(event) => void submit(event)}>
      {error && <div className="error-box">{error}</div>}
      {props.message && <div className="notice" style={{ marginBottom: '16px' }}>{props.message}</div>}
      <div className="login-field">
        <label htmlFor="login-username">Email or Username</label>
        <input id="login-username" autoComplete="username" value={username} required onChange={(event) => setUsername(event.target.value)} placeholder="e.g. user@example.com" />
      </div>
      <div className="login-field">
        <div className="login-field-head">
          <label htmlFor="login-password">Password</label>
          <button type="button" className="text-button" onClick={() => setShowForgot(true)}>Forgot Password?</button>
        </div>
        <div className="password-field">
          <input id="login-password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password} required onChange={(event) => setPassword(event.target.value)} placeholder="••••••••••••" />
          <button type="button" onClick={() => setShowPassword((value) => !value)}>{showPassword ? 'Hide' : 'Show'}</button>
        </div>
      </div>
      <label className="check-label"><input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />Remember username &amp; password on this PC</label>
      <button className="button primary full" disabled={loading}>{loading ? 'Signing in...' : 'Continue'}</button>
      <div className="login-links">
        <div>
          <span className="login-links-prompt">New business or team member?</span>
          <div>
            <button type="button" className="text-button login-signup-link" onClick={() => setShowSignup(true)}>Create Company / Sign Up</button>
          </div>
        </div>
        <div className="login-share-wrap" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'center' }}>
          <button type="button" className="login-share-btn" onClick={props.onShowShare}><QrCode size={14} /> Install App / Share Link (QR)</button>
          <button type="button" className="login-share-btn" onClick={() => setShowGuide(true)}><BookOpen size={14} /> User Guide &amp; Demo (EN / ગુ / हि)</button>
        </div>
      </div>
    </form>
    {props.showShare && <InstallShareModal onClose={props.onCloseShare} />}
    {showGuide && <UserGuideModal onClose={() => setShowGuide(false)} />}
    {showForgot && (
      <ForgotPasswordModal
        initialIdentifier={username}
        onClose={() => setShowForgot(false)}
        onResetComplete={(resolvedUsername, message) => {
          setShowForgot(false);
          setUsername(resolvedUsername);
          setPassword('');
          props.onMessage(message);
        }}
      />
    )}
    {showSignup && <SignupDialog onClose={() => setShowSignup(false)} onRequestAccess={() => { setShowSignup(false); setShowAccessRequest(true); }} onCreated={(note) => { setShowSignup(false); props.onMessage(note); }} />}
    {showAccessRequest && <AccessRequestDialog onClose={() => setShowAccessRequest(false)} onSubmitted={(note) => { setShowAccessRequest(false); props.onMessage(note); }} />}
  </main>;
}

function SignupDialog(props: { onClose: () => void; onRequestAccess: () => void; onCreated: (message: string) => void }) {
  const [values, setValues] = useState({ username: '', email: '', password: '', name: '', code: '', country: 'India', currency: 'INR', numbering_format: 'INDIAN', tax_regime: 'GST', fy_start_month: '4' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const update = (key: keyof typeof values, value: string) => setValues((current) => ({ ...current, [key]: value }));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const result = await request<{ message: string }>('/auth/signup/', { method: 'POST', body: JSON.stringify(values) });
      props.onCreated(result.message);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Sign up failed.');
    } finally { setSaving(false); }
  };
  return <div className="overlay"><form className="dialog" onSubmit={(event) => void submit(event)}><div className="dialog-heading"><div><p className="eyebrow">NEW WORKSPACE</p><h2>Create Company / Sign Up</h2></div><button type="button" className="icon-button" onClick={props.onClose}><X size={18} /></button></div>
    {error && <div className="error-box">{error}</div>}
    <div className="form-grid">
      <label>Company name<input required value={values.name} onChange={(event) => update('name', event.target.value)} /></label>
      <label>Company code (optional)<input maxLength={8} value={values.code} onChange={(event) => update('code', event.target.value.toUpperCase())} placeholder="e.g. UNIN" /></label>
      <label>Admin username<input required value={values.username} onChange={(event) => update('username', event.target.value)} /></label>
      <label>Admin email<input type="email" required value={values.email} onChange={(event) => update('email', event.target.value)} /></label>
      <label>Admin password<input type="password" minLength={10} required value={values.password} onChange={(event) => update('password', event.target.value)} /></label>
      <label>Country<select value={values.country} onChange={(event) => update('country', event.target.value)}><option>India</option><option>Canada</option><option>United States</option></select></label>
      <label>Currency<select value={values.currency} onChange={(event) => update('currency', event.target.value)}><option value="INR">INR ₹</option><option value="CAD">CAD $</option><option value="USD">USD $</option></select></label>
      <label>Numbering format<select value={values.numbering_format} onChange={(event) => update('numbering_format', event.target.value)}><option value="INDIAN">INDIAN — Lakhs / Crores</option><option value="INTERNATIONAL">INTERNATIONAL — Millions</option></select></label>
      <label>Tax regime<select value={values.tax_regime} onChange={(event) => update('tax_regime', event.target.value)}><option value="GST">GST — CGST / SGST / IGST</option><option value="HST_VAT">HST / VAT</option></select></label>
      <label>Financial year start month<select value={values.fy_start_month} onChange={(event) => update('fy_start_month', event.target.value)}>{Array.from({ length: 12 }, (_, index) => <option key={index + 1} value={index + 1}>{new Date(2026, index).toLocaleString('en', { month: 'long' })}</option>)}</select></label>
    </div>
    <p className="muted">New companies start with a zero balance; no opening equity is fabricated.</p>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginTop: '8px' }}>
      <button type="button" className="text-button" onClick={props.onRequestAccess}>
        Joining an existing company? Request Team Access
      </button>
      <div className="dialog-actions" style={{ marginTop: 0 }}><button type="button" className="button secondary" onClick={props.onClose}>Cancel</button><button className="button primary" disabled={saving}>{saving ? 'Creating…' : 'Create Company'}</button></div>
    </div>
  </form></div>;
}

function AccessRequestDialog(props: { onClose: () => void; onSubmitted: (message: string) => void }) {
  const [values, setValues] = useState({ company_code: '', username: '', email: '', password: '', cost_centre: 'HO' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const update = (key: keyof typeof values, value: string) => setValues((current) => ({ ...current, [key]: value }));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const result = await request<{ message: string }>('/auth/request-access/', {
        method: 'POST', body: JSON.stringify(values),
      });
      props.onSubmitted(result.message);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not submit access request.');
    } finally { setSaving(false); }
  };
  return <div className="overlay"><form className="dialog compact" onSubmit={(event) => void submit(event)}>
    <div className="dialog-heading"><div><p className="eyebrow">JOIN A COMPANY</p><h2>Request company access</h2></div><button type="button" className="icon-button" onClick={props.onClose}><X size={18} /></button></div>
    {error && <div className="error-box">{error}</div>}
    <div className="form-grid">
      <label>Company code<input required maxLength={8} value={values.company_code} onChange={(event) => update('company_code', event.target.value.toUpperCase())} /></label>
      <label>Requested cost centre<select value={values.cost_centre} onChange={(event) => update('cost_centre', event.target.value)}><option value="HO">Head Office (HO)</option><option value="TRADING">Trading</option><option value="FACTORY">Factory</option></select></label>
      <label>User ID<input required autoComplete="username" value={values.username} onChange={(event) => update('username', event.target.value)} /></label>
      <label>Email<input type="email" required autoComplete="email" value={values.email} onChange={(event) => update('email', event.target.value)} /></label>
      <label className="form-wide">Password<input type="password" minLength={10} required autoComplete="new-password" value={values.password} onChange={(event) => update('password', event.target.value)} /></label>
    </div>
    <p className="muted">The company administrator must approve your request before you can sign in.</p>
    <div className="dialog-actions"><button type="button" className="button secondary" onClick={props.onClose}>Cancel</button><button className="button primary" disabled={saving}>{saving ? 'Submitting…' : 'Submit request'}</button></div>
  </form></div>;
}

function CompanyCreateDialog(props: { onClose: () => void; onCreated: (company: Company) => void }) {
  const [values, setValues] = useState({
    name: '', code: '', country: 'India', currency: 'INR', numbering_format: 'INDIAN',
    tax_regime: 'GST', fy_start_month: '4',
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const update = (key: keyof typeof values, value: string) => setValues((current) => ({ ...current, [key]: value }));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const company = await request<Company>('/companies/', { method: 'POST', body: JSON.stringify(values) });
      props.onCreated(company);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Company creation failed.'); }
    finally { setSaving(false); }
  };
  return <div className="overlay"><form className="dialog" onSubmit={(event) => void submit(event)}><div className="dialog-heading"><div><p className="eyebrow">ADMIN SETUP</p><h2>Create Company</h2></div><button type="button" className="icon-button" onClick={props.onClose}><X size={18} /></button></div>
    {error && <div className="error-box">{error}</div>}
    <div className="form-grid">
      <label>Company name<input required value={values.name} onChange={(event) => update('name', event.target.value)} /></label>
      <label>Company code (optional)<input maxLength={8} value={values.code} onChange={(event) => update('code', event.target.value.toUpperCase())} placeholder="e.g. UNIN" /></label>
      <label>Country<select value={values.country} onChange={(event) => update('country', event.target.value)}><option>India</option><option>Canada</option><option>United States</option></select></label>
      <label>Currency<select value={values.currency} onChange={(event) => update('currency', event.target.value)}><option value="INR">INR ₹</option><option value="CAD">CAD $</option><option value="USD">USD $</option></select></label>
      <label>Numbering format<select value={values.numbering_format} onChange={(event) => update('numbering_format', event.target.value)}><option value="INDIAN">INDIAN — Lakhs / Crores</option><option value="INTERNATIONAL">INTERNATIONAL — Millions</option></select></label>
      <label>Tax regime<select value={values.tax_regime} onChange={(event) => update('tax_regime', event.target.value)}><option value="GST">GST — CGST / SGST / IGST</option><option value="HST_VAT">HST / VAT</option></select></label>
      <label>Financial year start month<select value={values.fy_start_month} onChange={(event) => update('fy_start_month', event.target.value)}>{Array.from({ length: 12 }, (_, index) => <option key={index + 1} value={index + 1}>{new Date(2026, index).toLocaleString('en', { month: 'long' })}</option>)}</select></label>
    </div>
    <p className="muted">Company starts with 0.00. Cost centres are tags in one shared chart of accounts and ledger.</p>
    <div className="dialog-actions"><button type="button" className="button secondary" onClick={props.onClose}>Cancel</button><button className="button primary" disabled={saving}>{saving ? 'Creating…' : 'Create Company'}</button></div>
  </form></div>;
}

function CompanyGateway(props: {
  companies: Company[]; userName?: string; selectedIndex: number; onSelectIndex: (index: number) => void;
  onSelect: (company: Company) => void; onQuit: () => void; onCreate: () => void;
  onRefresh: () => Promise<void>;
  onMessage: (message: string) => void; message: string; busy: boolean;
  showCreate: boolean; onCloseCreate: () => void; onCreated: (company: Company) => void;
}) {
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (props.showCreate) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        props.onSelectIndex((props.selectedIndex + (event.key === 'ArrowDown' ? 1 : props.companies.length - 1)) % Math.max(props.companies.length, 1));
      } else if (event.key === 'Enter' && props.companies[props.selectedIndex]) {
        props.onSelect(props.companies[props.selectedIndex]);
      } else if (event.key === 'Escape') props.onQuit();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [props]);

  const backup = async () => {
    const selected = props.companies[props.selectedIndex];
    if (!selected) return props.onMessage('Select a company before creating a backup.');
    try {
      const blob = await requestBlob(`/companies/${selected.id}/backup/`);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `${(selected.code || selected.name).replace(/[^a-z0-9]+/gi, '_')}_UnitBiz_Backup.json`;
      link.click();
      URL.revokeObjectURL(link.href);
      props.onMessage('Full company accounting backup downloaded.');
    } catch (reason) {
      props.onMessage(reason instanceof Error ? reason.message : 'Could not create company backup.');
    }
  };
  const restore = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const selected = props.companies[props.selectedIndex];
      if (!selected) throw new Error('Select a company before restoring a backup.');
      if (!window.confirm(`Restore ${file.name} into ${selected.name}? This replaces the company’s current accounting data.`)) return;
      const formData = new FormData();
      formData.append('file', file);
      const result = await request<{ message: string }>(`/companies/${selected.id}/restore/`, {
        method: 'POST', body: formData,
      });
      await props.onRefresh();
      props.onMessage(result.message);
    } catch (reason) { props.onMessage(reason instanceof Error ? reason.message : 'Could not read the file.'); }
  };

  const selectedCompany = props.companies[props.selectedIndex];
  const canAdminCompanies = props.companies.some((item) => ['ADMIN', 'OWNER'].includes(String(item.role || '').toUpperCase()));

  return <main className="gateway-page">
    <div className="gateway-modal">
      <div className="gateway-header">
        <div>
          <div className="gateway-header-title">
            <span className="gateway-dot" />
            <h1>Gateway of UnitBiz — Company &amp; Data Menu</h1>
          </div>
          <p className="gateway-sub">{props.userName ? `Logged in as ${props.userName}` : 'UnitBiz ERP Workspace'}</p>
        </div>
        <span className="gateway-esc-badge">Esc to Quit</span>
      </div>
      {props.message && <div className="gateway-notice"><span>{props.message}</span><button onClick={() => props.onMessage('')}>×</button></div>}
      <div className="gateway-body">
        <AppVersionBanner />
        <div className="gateway-toolbar">
          <span>Select Company (Press <strong>Enter</strong> to open default):</span>
          {canAdminCompanies && (
            <button type="button" className="gateway-create-pill" onClick={props.onCreate}>
              <PlusCircle size={14} /> Create Company (Admin)
            </button>
          )}
        </div>

        {props.companies.length === 0 ? (
          <div className="empty-gateway">No companies yet. Click <strong>Create Company (Admin)</strong> to create your company workspace.</div>
        ) : (
          <div className="company-list" role="listbox" aria-label="Companies">
            {props.companies.map((item, index) => (
              <div
                key={item.id}
                role="option"
                aria-selected={index === props.selectedIndex}
                className={`company-option ${index === props.selectedIndex ? 'selected' : ''}`}
                onClick={() => props.onSelectIndex(index)}
                onDoubleClick={() => props.onSelect(item)}
              >
                <div className="company-option-left">
                  <Building2 size={17} />
                  <div>
                    <strong>{item.code ? `${item.code} · ` : ''}{item.name}</strong>
                    <small>{item.country} · {item.currency} · {item.tax_regime}</small>
                  </div>
                </div>
                <button
                  type="button"
                  className="company-option-open"
                  onClick={(event) => { event.stopPropagation(); props.onSelect(item); }}
                >
                  Open <ArrowRight size={13} />
                </button>
              </div>
            ))}
          </div>
        )}

        {selectedCompany && (
          <div className="gateway-target-bar">
            <span>Backup / Restore Target: <strong>{selectedCompany.name}</strong></span>
            <span>Click row to select • Click Open to enter</span>
          </div>
        )}

        <div className="gateway-actions">
          {canAdminCompanies && (
            <>
              <button type="button" className="gateway-action" disabled={props.busy} onClick={backup}>
                <Download size={14} color="#0284c7" /> Backup Data
              </button>
              <label className="gateway-action file-action">
                <Upload size={14} color="#16a34a" /> Restore Data
                <input type="file" accept="application/json,.json" onChange={(event) => void restore(event)} />
              </label>
            </>
          )}
          <button type="button" className="gateway-action danger" onClick={props.onQuit}>
            <LogOut size={14} /> Quit / Logout
          </button>
        </div>
      </div>
      {props.showCreate && <CompanyCreateDialog onClose={props.onCloseCreate} onCreated={(created) => {
        props.onCreated(created);
      }} />}
      <div className="gateway-footer">
        <span>Navigate: <strong>↑ / ↓</strong></span>
        <span>Open Default: <strong>Enter</strong></span>
        <span>Exit App: <strong>Esc</strong></span>
        {props.busy && <span>Loading…</span>}
      </div>
    </div>
  </main>;
}

function Workspace(props: {
  module: ModuleKey; title: string; company: CompanyDetails; user: SessionUser;
  costCentre: string; costCentres: CompanyDetails['cost_centres']; staffLocked: boolean;
  vouchers: VoucherSummary[]; drafts: VoucherSummary[]; pendingGrns: GrnRecord[]; onBack: () => void;
  onCostCentre: (value: string) => void; onRefresh: () => Promise<void>;
  onRefreshCompanies: () => Promise<void>;
  onMessage: (value: string) => void; message: string;
  showProfile: boolean; setShowProfile: (value: boolean | ((prev: boolean) => boolean)) => void;
  onOpenProfileModal: () => void; onSwitchCompany: () => void; onOpenShare: () => void; onOpenGuide: () => void; onLogout: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [viewDraft, setViewDraft] = useState<any | null>(null);
  const [queryVoucher, setQueryVoucher] = useState<{ id: number; number: string } | null>(null);
  const [showRecentList, setShowRecentList] = useState(false);
  const [grnStickerData, setGrnStickerData] = useState<{ allLots: InventoryLotRecord[]; grnLots: InventoryLotRecord[] } | null>(null);
  const activeRoleCheck = props.user.companies.find((m) => m.id === props.company.id)?.role || props.company.role;
  const canVerifyGrn = ['ADMIN', 'OWNER', 'ACCOUNTANT', 'CA', 'CEO', 'GM', 'MANAGER'].includes(String(activeRoleCheck || '').toUpperCase());

  const approveGrn = async (grn: GrnRecord) => {
    setBusy(true);
    try {
      await request<GrnRecord>(`/companies/${props.company.id}/grns/${grn.id}/`, {
        method: 'PATCH',
        body: JSON.stringify({ action: 'APPROVE' }),
      });
      props.onMessage(`Verified & Approved ${grn.number} — noted on FIFO lot(s). Ready for Purchase Bill in Buying whenever needed.`);
      await props.onRefresh();
    } catch (error) {
      props.onMessage(error instanceof Error ? error.message : 'Could not verify GRN.');
    } finally {
      setBusy(false);
    }
  };
  const displayVouchers = useMemo(() => {
    if (props.costCentre === 'ALL' || props.staffLocked) return props.vouchers;
    return props.vouchers.filter((voucher) => voucher.cost_centre === props.costCentre);
  }, [props.costCentre, props.staffLocked, props.vouchers]);
  const heading = allModules.find(([key]) => key === props.module)?.[1] ?? props.title;
  const showRecentVouchers = props.module === 'approvals';
  const activeRole = props.user.companies.find((m) => m.id === props.company.id)?.role || props.company.role;

  const approve = async (voucherId: number) => {
    setBusy(true);
    try {
      const result = await request<{ number: string }>(`/vouchers/${voucherId}/approve/`, { method: 'POST' });
      props.onMessage(`Posted ${result.number} to the unified General Ledger.`);
      await props.onRefresh();
    } catch (error) { props.onMessage(error instanceof Error ? error.message : 'Could not approve voucher.'); }
    finally { setBusy(false); }
  };

  const reject = async (voucherId: number) => {
    setBusy(true);
    try {
      const result = await request<{ number: string }>(`/vouchers/${voucherId}/reject/`, { method: 'POST' });
      props.onMessage(`Rejected ${result.number}. It cannot be posted to the General Ledger.`);
      await props.onRefresh();
    } catch (error) { props.onMessage(error instanceof Error ? error.message : 'Could not reject voucher.'); }
    finally { setBusy(false); }
  };

  return <main className="workspace">
    <header className="workspace-bar">
      <button className="topbar-back workspace-menu-button" onClick={props.onBack}><ArrowLeft size={16} /><span>Menu</span><kbd>Esc</kbd></button>
      <h1>{heading}</h1>
      <span className="workspace-company"><Building2 size={14} />{props.company.name}</span>
      <div className="profile-wrap">
        <button className="avatar" onClick={() => props.setShowProfile((open) => !open)} aria-label="User menu">
          {(props.user.first_name?.[0] || props.user.username.slice(0, 1)).toUpperCase()}
          <ChevronDown size={12} />
        </button>
        {props.showProfile && (
          <div className="profile-menu">
            <div className="profile-menu-head">
              <strong>{[props.user.first_name, props.user.last_name].filter(Boolean).join(' ') || props.user.username}</strong>
              <span>{activeRole}</span>
            </div>
            <div className="profile-menu-items">
              <button type="button" onClick={props.onOpenProfileModal}>
                <UserCheck size={15} /> My Profile &amp; Password
              </button>
              <button type="button" onClick={props.onSwitchCompany}>
                <Building2 size={15} /> Switch Company
              </button>
              <button type="button" onClick={props.onOpenShare}>
                <QrCode size={15} /> Install / Share App
              </button>
              <button type="button" onClick={props.onOpenGuide}>
                <BookOpen size={15} /> User Guide &amp; Demo Flow
              </button>
              <button type="button" className="danger" onClick={props.onLogout}>
                <LogOut size={15} /> Sign out
              </button>
            </div>
          </div>
        )}
      </div>
    </header>
    <section className="workspace-body">
      <div className="workspace-intro"><div><p className="eyebrow">{props.module.replace('_', ' ').toUpperCase()} WORKSPACE</p><h2>{heading}</h2></div><label className="workspace-centre">COST CENTRE<select disabled={props.staffLocked} value={props.costCentre} onChange={(event) => props.onCostCentre(event.target.value)}><option value="ALL">All Cost Centres (Consolidated)</option>{props.costCentres.map((centre) => <option key={centre.id} value={centre.code}>{centre.name} ({centre.code})</option>)}</select>{props.staffLocked && <small>Assigned centre is locked</small>}</label></div>
      {props.message && <div className="notice">{props.message}<button onClick={() => props.onMessage('')}>×</button></div>}
      {viewDraft && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div style={{ background: '#fff', borderRadius: 12, maxWidth: 620, width: '100%', padding: 20, boxShadow: '0 20px 40px rgba(0,0,0,0.2)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0 }}>Review Voucher: <span className="mono">{viewDraft.number}</span></h3>
              <button className="button small-button" onClick={() => setViewDraft(null)}>✕</button>
            </div>
            <p style={{ margin: '0 0 12px', fontSize: 13, color: '#475569' }}>
              Type: <b>{viewDraft.type}</b> · Cost Centre: <b>{viewDraft.cost_centre}</b> · Date: <b>{viewDraft.date}</b> · Amount: <b>{formatter(props.company.currency).format(Number(viewDraft.gross || 0))}</b>
            </p>
            {viewDraft.metadata?.edit_diff && Object.keys(viewDraft.metadata.edit_diff).length > 0 ? (
              <div style={{ border: '1px solid #fecaca', background: '#fef2f2', borderRadius: 8, padding: 12, marginBottom: 14 }}>
                <div style={{ fontWeight: 700, color: '#b91c1c', marginBottom: 8, fontSize: 13 }}>Changed Fields (Old → New)</div>
                <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
                  <thead><tr style={{ textAlign: 'left', color: '#7f1d1d' }}><th>Field</th><th>Old Value</th><th>New Value</th></tr></thead>
                  <tbody>
                    {Object.entries(viewDraft.metadata.edit_diff).map(([field, diff]: [string, any]) => (
                      <tr key={field} style={{ borderTop: '1px solid #fecaca' }}>
                        <td style={{ padding: '6px 4px', fontWeight: 600 }}>{field}</td>
                        <td style={{ padding: '6px 4px', color: '#991b1b', textDecoration: 'line-through' }}>{String(diff.old || '—')}</td>
                        <td style={{ padding: '6px 4px', color: '#166534', fontWeight: 700 }}>{String(diff.new || '—')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            <div style={{ border: '1px solid #e2e8f0', background: '#f8fafc', borderRadius: 8, padding: 12, marginBottom: 14, fontSize: 13 }}>
              <div style={{ marginBottom: 6 }}><b>Narration:</b> {viewDraft.narration || '—'}</div>
              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 8, color: '#334155' }}>
                <span><b>Base:</b> {formatter(props.company.currency).format(Number(viewDraft.base || viewDraft.metadata?.base_amount || 0))}</span>
                <span><b>Tax:</b> {formatter(props.company.currency).format(Number(viewDraft.tax || viewDraft.metadata?.tax_amount || 0))}</span>
                <span><b>Total:</b> {formatter(props.company.currency).format(Number(viewDraft.gross || 0))}</span>
              </div>
              {Array.isArray(viewDraft.metadata?.line_items) && viewDraft.metadata.line_items.length > 0 && (
                <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse', marginTop: 6, background: '#fff', borderRadius: 6, overflow: 'hidden' }}>
                  <thead><tr style={{ background: '#f1f5f9', textAlign: 'left' }}><th style={{ padding: '6px 8px' }}>Item</th><th style={{ padding: '6px 8px', textAlign: 'right' }}>Qty</th><th style={{ padding: '6px 8px', textAlign: 'right' }}>Rate</th><th style={{ padding: '6px 8px', textAlign: 'right' }}>Amount</th></tr></thead>
                  <tbody>
                    {viewDraft.metadata.line_items.map((it: any, idx: number) => (
                      <tr key={idx} style={{ borderTop: '1px solid #e2e8f0' }}>
                        <td style={{ padding: '6px 8px' }}>{it.item_name || it.name || '—'}</td>
                        <td style={{ padding: '6px 8px', textAlign: 'right' }}>{it.quantity || '—'} {it.unit || ''}</td>
                        <td style={{ padding: '6px 8px', textAlign: 'right' }}>{formatter(props.company.currency).format(Number(it.unit_price || 0))}</td>
                        <td style={{ padding: '6px 8px', textAlign: 'right', fontWeight: 600 }}>{formatter(props.company.currency).format(Number(it.line_total || 0))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button className="button small-button" onClick={() => setViewDraft(null)}>Close</button>
              <button className="button danger small-button" disabled={busy || activeRole === 'STAFF'} onClick={() => { const id = viewDraft.id; setViewDraft(null); void reject(id); }}>Reject</button>
              <button className="button primary small-button" disabled={busy || activeRole === 'STAFF'} onClick={() => { const id = viewDraft.id; setViewDraft(null); void approve(id); }}>Approve &amp; Post</button>
            </div>
          </div>
        </div>
      )}
      {props.module === 'approvals' && props.pendingGrns.length > 0 && (
        <section className="panel" style={{ borderLeft: '4px solid #0284c7' }}>
          <div className="panel-heading">
            <div>
              <h3 style={{ color: '#0369a1' }}>Factory Inward GRNs — Verification ({props.pendingGrns.filter((g) => !g.is_approved).length} awaiting check)</h3>
              <p>Verify received Challan material above Trading/Factory level. Approved-by name is stamped on every FIFO lot. Trading/Buying converts to Purchase Bill later whenever convenient.</p>
            </div>
            <span className="count-chip">{props.pendingGrns.length} pending bill</span>
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>GRN #</th>
                  <th>Date</th>
                  <th>Supplier</th>
                  <th>Challan # / Date</th>
                  <th>Items, Category &amp; Lots</th>
                  <th>Maker</th>
                  <th>Verification</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {props.pendingGrns.map((g) => (
                  <tr key={g.id}>
                    <td className="mono" style={{ fontWeight: 700, color: '#0369a1' }}>{g.number}</td>
                    <td>{g.date}</td>
                    <td><strong>{g.supplier_name}</strong></td>
                    <td className="mono">{g.challan_no || '—'}{g.challan_date ? <div className="muted" style={{ fontSize: '11px' }}>{g.challan_date}</div> : null}</td>
                    <td>
                      {(g.line_items || []).map((ln, idx) => (
                        <div key={idx} style={{ fontSize: '12px' }}>
                          {ln.lot_category && <span className="status info" style={{ marginRight: '4px', fontSize: '10px', padding: '1px 5px' }}>{ln.lot_category}</span>}
                          <strong>{ln.item_name}</strong>: {Number(ln.quantity)} {ln.unit} · <span className="mono">{ln.lot_number}</span>
                          {ln.pieces_created > 0 ? ` (${ln.pieces_created} stickers)` : ''}
                        </div>
                      ))}
                    </td>
                    <td>{g.created_by || 'Factory'}</td>
                    <td>
                      {g.is_approved ? (
                        <span className="status posted" title={g.approved_at || ''}>
                          ✓ Verified: {g.approved_by}
                        </span>
                      ) : (
                        <span className="status draft">Awaiting Check</span>
                      )}
                    </td>
                    <td>
                      <div className="button-row">
                        {!g.is_approved && canVerifyGrn && (
                          <button type="button" className="button primary small-button" disabled={busy} onClick={() => void approveGrn(g)}>
                            Verify &amp; Approve
                          </button>
                        )}
                        <button
                          type="button"
                          className="button secondary small-button"
                          onClick={async () => {
                            try {
                              const data = await fetchGrnLots(props.company.id, g);
                              if (data.grnLots.length > 0) setGrnStickerData(data);
                              else props.onMessage('No lots found for this GRN.');
                            } catch (err) {
                              props.onMessage(err instanceof Error ? err.message : 'Could not load stickers.');
                            }
                          }}
                        >
                          Stickers
                        </button>
                        <button type="button" className="button secondary small-button" onClick={() => printGrnGateSlip(props.company, g)}>
                          Slip
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {grnStickerData && (
        <StickerPrinterModal
          company={props.company}
          lots={grnStickerData.allLots}
          initialLots={grnStickerData.grnLots}
          onClose={() => setGrnStickerData(null)}
        />
      )}
      {props.module === 'approvals' && (() => { const approvalDrafts = props.drafts.filter((d) => d.metadata?.doc_type !== 'PROFORMA' && d.metadata?.doc_type !== 'CHALLAN' && !String(d.narration || '').includes('[PROFORMA INVOICE]') && !String(d.narration || '').includes('[DELIVERY CHALLAN]')); return <section className="panel"><div className="panel-heading"><div><h3>Pending Maker-Checker Drafts</h3><p>Draft vouchers do not affect account balances until approved. (Proforma Estimates & Delivery Challans are excluded.)</p></div><span className="count-chip">{approvalDrafts.length} pending</span></div>
        {approvalDrafts.length === 0 ? <EmptyState text="No pending drafts are available." /> : <div className="table-scroll"><table><thead><tr><th>Temporary No.</th><th>Date</th><th>Type</th><th>Cost Centre</th><th>Amount</th><th>Narration</th><th>Action</th></tr></thead><tbody>{approvalDrafts.map((voucher) => <tr key={voucher.id}><td className="mono">{voucher.number}</td><td>{voucher.date}</td><td>{voucher.type}</td><td>{voucher.cost_centre}</td><td>{formatter(props.company.currency).format(Number(voucher.gross || 0))}</td><td>{voucher.narration}</td><td><div className="button-row"><button className="button small-button" style={{ borderColor: '#dc2626', color: '#dc2626', background: '#fef2f2' }} onClick={() => setViewDraft(voucher)}>View Changes</button><button className="button secondary small-button" onClick={() => setQueryVoucher({ id: voucher.id, number: voucher.number })}>Query Flag</button><button className="button primary small-button" disabled={busy || activeRole === 'STAFF'} onClick={() => void approve(voucher.id)}>Approve &amp; Post</button><button className="button danger small-button" disabled={busy || activeRole === 'STAFF'} onClick={() => void reject(voucher.id)}>Reject</button></div></td></tr>)}</tbody></table></div>}
        {queryVoucher && <DocumentQueryModal voucherId={queryVoucher.id} voucherNumber={queryVoucher.number} onClose={() => setQueryVoucher(null)} onChanged={() => { void props.onRefresh(); }} />}
      </section>; })()}
      {props.module === 'capital' && <><OpeningForm company={props.company} costCentres={props.costCentres} costCentre={props.costCentre} staffLocked={props.staffLocked} onCostCentre={props.onCostCentre} onMessage={props.onMessage} onRefresh={props.onRefresh} /><LoansPanel company={props.company} costCentre={props.costCentre} onMessage={props.onMessage} onRefresh={props.onRefresh} /></>}
      {props.module === 'ledger' && <LedgerPanel company={props.company} costCentre={props.costCentre} onMessage={props.onMessage} />}
      {props.module === 'petty_cash' && <TreasuryPayrollPanel company={props.company} costCentres={props.costCentres} costCentre={props.costCentre} staffLocked={props.staffLocked} onCostCentre={props.onCostCentre} onMessage={props.onMessage} onRefresh={props.onRefresh} canPay={['ADMIN', 'OWNER', 'ACCOUNTANT', 'CA'].includes(props.company.role || '')} />}
      {props.module === 'crm' && <CrmPanel company={props.company} onMessage={props.onMessage} onRefresh={props.onRefresh} />}
      {props.module === 'selling' && <SellingPanel company={props.company} costCentres={props.costCentres} costCentre={props.costCentre} staffLocked={props.staffLocked} onCostCentre={props.onCostCentre} onMessage={props.onMessage} onRefresh={props.onRefresh} />}
      {props.module === 'buying' && <BuyingPanel company={props.company} costCentres={props.costCentres} costCentre={props.costCentre} staffLocked={props.staffLocked} onCostCentre={props.onCostCentre} onMessage={props.onMessage} onRefresh={props.onRefresh} />}
      {props.module === 'returns' && <ReturnsPanel company={props.company} costCentres={props.costCentres} costCentre={props.costCentre} staffLocked={props.staffLocked} onCostCentre={props.onCostCentre} onMessage={props.onMessage} onRefresh={props.onRefresh} />}
      {props.module === 'payments' && <PaymentsPanel company={props.company} costCentres={props.costCentres} costCentre={props.costCentre} staffLocked={props.staffLocked} onCostCentre={props.onCostCentre} onMessage={props.onMessage} onRefresh={props.onRefresh} />}
      {(props.module === 'stock' || props.module === 'stock_ledger' || props.module === 'production') && <InventoryPanel module={props.module} company={props.company} costCentres={props.costCentres} costCentre={props.costCentre} staffLocked={props.staffLocked} onCostCentre={props.onCostCentre} onMessage={props.onMessage} onRefresh={props.onRefresh} />}
      {props.module === 'users' && <OperationsUserAccessPanel company={props.company} currentUserId={props.user.id} onMessage={props.onMessage} onRefreshCompanies={props.onRefreshCompanies} />}
      {props.module === 'settings' && <SettingsCapitalMergedWorkspace company={props.company} costCentres={props.costCentres} costCentre={props.costCentre} staffLocked={props.staffLocked} onCostCentre={props.onCostCentre} onMessage={props.onMessage} onRefresh={props.onRefresh} refreshTrigger={props.vouchers.length} />}
      {props.module === 'reports' && <ReportPanel company={props.company} costCentre={props.costCentre} module="reports" />}
      {props.module === 'tax' && <TaxCompliancePanel company={props.company} costCentre={props.costCentre} />}
      {(props.module === 'customers' || props.module === 'suppliers') && <DirectoryPanel title={heading} company={props.company} module={props.module} onMessage={props.onMessage} />}
      {showRecentVouchers && (
        <section className="panel">
          <div className="panel-heading" style={{ marginBottom: showRecentList ? undefined : 0 }}>
            <div>
              <h3>Recent Vouchers</h3>
              <p>Every posted voucher shares this company’s unified ledger.</p>
            </div>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <span className="count-chip">{displayVouchers.length} records</span>
              <button
                type="button"
                className={showRecentList ? 'button secondary small-button' : 'button primary small-button'}
                onClick={() => setShowRecentList((v) => !v)}
              >
                {showRecentList ? '▾ Hide Recent Vouchers' : `▸ Show Recent Vouchers (${displayVouchers.length})`}
              </button>
            </div>
          </div>
          {showRecentList && (
            displayVouchers.length === 0 ? <EmptyState text="No vouchers yet. Create a draft to record a real transaction." /> : <div className="table-scroll" style={{ maxHeight: '520px', overflowY: 'auto' }}><table><thead><tr><th>Number</th><th>Date</th><th>Type</th><th>Status</th><th>Cost Centre</th><th>Narration</th><th>Query</th></tr></thead><tbody>{displayVouchers.map((voucher) => { const cleanNarr = String(voucher.narration || '').replace(/(\[DISPATCHED:[^\]]+\])(?:\s*\1)+/g, '$1'); return <tr key={voucher.id}><td className="mono">{voucher.number}</td><td>{voucher.date}</td><td>{voucher.type}</td><td><span className={`status ${voucher.status.toLowerCase()}`}>{voucher.status}</span></td><td>{voucher.cost_centre}</td><td>{cleanNarr}</td><td><button type="button" className="button secondary small-button" onClick={() => setQueryVoucher({ id: voucher.id, number: voucher.number })}>Query</button></td></tr>; })}</tbody></table></div>
          )}
          {props.module !== 'approvals' && queryVoucher && <DocumentQueryModal voucherId={queryVoucher.id} voucherNumber={queryVoucher.number} onClose={() => setQueryVoucher(null)} onChanged={() => { void props.onRefresh(); }} />}
        </section>
      )}
    </section>
  </main>;
}

function SettingsCapitalMergedWorkspace(props: {
  company: CompanyDetails;
  costCentres: CompanyDetails['cost_centres'];
  costCentre: string;
  staffLocked: boolean;
  onCostCentre: (value: string) => void;
  onMessage: (value: string) => void;
  onRefresh: () => Promise<void>;
  refreshTrigger: number;
}) {
  const [tab, setTab] = useState<'capital' | 'settings' | 'profile' | 'features'>('capital');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
        <button
          type="button"
          className={tab === 'capital' ? 'button primary' : 'button secondary'}
          onClick={() => setTab('capital')}
        >
          Partners Capital, Fixed Assets &amp; Loans
        </button>
        <button
          type="button"
          className={tab === 'settings' ? 'button primary' : 'button secondary'}
          onClick={() => setTab('settings')}
        >
          Bank Settings
        </button>
        <button
          type="button"
          className={tab === 'profile' ? 'button primary' : 'button secondary'}
          onClick={() => setTab('profile')}
        >
          Company Profile
        </button>
        <button
          type="button"
          className={tab === 'features' ? 'button primary' : 'button secondary'}
          onClick={() => setTab('features')}
        >
          Business &amp; Sticker Features
        </button>
      </div>
      {tab === 'settings' ? (
        <CompanyGovernancePanel
          company={props.company}
          onMessage={props.onMessage}
          refreshTrigger={props.refreshTrigger}
          onRefreshCompany={props.onRefresh}
        />
      ) : tab === 'profile' ? (
        <CompanyProfilePanel
          company={props.company}
          onMessage={props.onMessage}
          onRefreshCompany={props.onRefresh}
        />
      ) : tab === 'features' ? (
        <CompanyFeaturesPanel
          company={props.company}
          onMessage={props.onMessage}
          onRefreshCompany={props.onRefresh}
        />
      ) : (
        <>
          <OpeningForm
            company={props.company}
            costCentres={props.costCentres}
            costCentre={props.costCentre}
            staffLocked={props.staffLocked}
            onCostCentre={props.onCostCentre}
            onMessage={props.onMessage}
            onRefresh={props.onRefresh}
          />
          <LoansPanel
            company={props.company}
            costCentre={props.costCentre}
            onMessage={props.onMessage}
            onRefresh={props.onRefresh}
          />
        </>
      )}
    </div>
  );
}

const defaultDialCode = (company: Pick<CompanyDetails, 'country' | 'currency'>) => {
  const country = String(company.country || '').toLowerCase();
  if (country.includes('canada') || country.includes('usa') || company.currency === 'CAD' || company.currency === 'USD') {
    return '+1';
  }
  return '+91';
};

const parseDialPhone = (raw: string | undefined, fallbackCode: '+91' | '+1') => {
  const txt = String(raw || '').trim();
  if (txt.startsWith('+1')) return { code: '+1' as const, digits: txt.slice(2).replace(/\D/g, '').slice(0, 10) };
  if (txt.startsWith('+91')) return { code: '+91' as const, digits: txt.slice(3).replace(/\D/g, '').slice(0, 10) };
  return { code: fallbackCode, digits: txt.replace(/\D/g, '').slice(0, 10) };
};

function UserProfileDialog(props: {
  company: CompanyDetails;
  user: SessionUser;
  role: string;
  onClose: () => void;
  onUpdated: (user: SessionUser, note: string) => void;
  onMessage: (value: string) => void;
}) {
  const fallbackDial = defaultDialCode(props.company);
  const [tab, setTab] = useState<'profile' | 'password'>('profile');
  const [fullName, setFullName] = useState([props.user.first_name, props.user.last_name].filter(Boolean).join(' '));
  const [phoneCode, setPhoneCode] = useState<'+91' | '+1'>(fallbackDial);
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState(props.user.email || '');
  const [address, setAddress] = useState('');
  const [pendingInfo, setPendingInfo] = useState<Record<string, string> | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const isAdminActor = ['ADMIN', 'OWNER'].includes(String(props.role || '').toUpperCase());

  useEffect(() => {
    let active = true;
    void request<{
      full_name: string; email: string; phone: string; address: string;
      pending_profile_update?: Record<string, string> | null;
    }>(`/auth/profile/?company_id=${props.company.id}`)
      .then((profile) => {
        if (!active) return;
        const parsed = parseDialPhone(profile.phone, fallbackDial);
        setFullName(profile.full_name || '');
        setEmail(profile.email || '');
        setPhoneCode(parsed.code);
        setPhone(parsed.digits);
        setAddress(profile.address || '');
        setPendingInfo(profile.pending_profile_update || null);
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [props.company.id, fallbackDial]);

  const saveProfile = async (event: FormEvent) => {
    event.preventDefault();
    if (phone && !/^\d{10}$/.test(phone)) {
      setError('Phone number must be exactly 10 numeric digits.');
      return;
    }
    const formattedPhone = phone ? `${phoneCode} ${phone}` : '';
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await request<{
        pending_approval: boolean;
        message: string;
        profile?: { first_name: string; last_name: string; email: string };
      }>(`/auth/profile/?company_id=${props.company.id}`, {
        method: 'PUT',
        body: JSON.stringify({ full_name: fullName, phone: formattedPhone, email, address }),
      });
      if (result.pending_approval) {
        setPendingInfo({ full_name: fullName, phone: formattedPhone, email, address });
        setNotice(result.message);
        props.onMessage(result.message);
      } else if (result.profile) {
        const updatedUser: SessionUser = {
          ...props.user,
          first_name: result.profile.first_name,
          last_name: result.profile.last_name,
          email: result.profile.email,
        };
        props.onUpdated(updatedUser, result.message);
        setNotice(result.message);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update profile.');
    } finally {
      setBusy(false);
    }
  };

  const submitPassword = async (event: FormEvent) => {
    event.preventDefault();
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await request<{ message: string }>('/auth/change-password/', {
        method: 'POST',
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setNotice(result.message);
      props.onMessage(result.message);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not change password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="overlay" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) props.onClose();
    }}>
      <section className="dialog" role="dialog" aria-modal="true" aria-labelledby="profile-modal-title">
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">{props.company.name} · {props.role}</p>
            <h2 id="profile-modal-title">My Profile &amp; Password ({props.user.username})</h2>
          </div>
          <button type="button" className="icon-button" onClick={props.onClose} aria-label="Close"><X size={18} /></button>
        </div>

        <div className="profile-tabs" role="tablist">
          <button type="button" className={tab === 'profile' ? 'active' : ''} onClick={() => { setTab('profile'); setError(''); setNotice(''); }}>
            <UserCheck size={14} style={{ verticalAlign: 'middle', marginRight: '6px' }} />
            Profile Details
          </button>
          <button type="button" className={tab === 'password' ? 'active' : ''} onClick={() => { setTab('password'); setError(''); setNotice(''); }}>
            <KeyRound size={14} style={{ verticalAlign: 'middle', marginRight: '6px' }} />
            Change Password
          </button>
        </div>

        {error && <div className="error-box">{error}</div>}
        {notice && <div className="notice" style={{ marginBottom: '12px' }}>{notice}</div>}

        {tab === 'profile' ? (
          <form className="form-grid" onSubmit={(event) => void saveProfile(event)}>
            {pendingInfo && (
              <div className="notice form-wide">
                Pending Admin approval for profile update: {pendingInfo.full_name || props.user.username} · {pendingInfo.email} · {pendingInfo.phone}
              </div>
            )}
            <label>
              Full Name
              <input required value={fullName} onChange={(event) => setFullName(event.target.value)} placeholder="e.g. Manish Patel" />
            </label>
            <label>
              Phone Number (10 digits)
              <div className="phone-input-group">
                <select aria-label="Country code" value={phoneCode} onChange={(event) => setPhoneCode(event.target.value as '+91' | '+1')}>
                  <option value="+91">+91 (India)</option>
                  <option value="+1">+1 (CA / US)</option>
                </select>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  pattern="\d{10}"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value.replace(/\D/g, '').slice(0, 10))}
                  placeholder="10-digit mobile number"
                />
              </div>
            </label>
            <label>
              Email
              <input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@company.com" />
            </label>
            <label>
              Address
              <input value={address} onChange={(event) => setAddress(event.target.value)} placeholder="City, State" />
            </label>
            <div className="form-actions form-wide">
              <span className="muted">
                {isAdminActor
                  ? 'Admin profile edits apply immediately.'
                  : 'Non-admin changes are queued in Pending Signups / Profile Updates for Admin approval.'}
              </span>
              <div className="button-row">
                <button type="button" className="button secondary" onClick={props.onClose}>Close</button>
                <button className="button primary" disabled={busy}>
                  {busy ? 'Saving…' : isAdminActor ? 'Save Profile' : 'Submit for Approval'}
                </button>
              </div>
            </div>
          </form>
        ) : (
          <form className="form-grid" onSubmit={(event) => void submitPassword(event)}>
            <label className="form-wide">
              Current Password
              <input type="password" required autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} placeholder="Enter current password" />
            </label>
            <label>
              New Password
              <input type="password" required minLength={8} autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} placeholder="Minimum 8 characters" />
            </label>
            <label>
              Confirm New Password
              <input type="password" required minLength={8} autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Re-enter new password" />
            </label>
            <div className="form-actions form-wide">
              <span className="muted">Password updates take effect immediately on next sign-in.</span>
              <div className="button-row">
                <button type="button" className="button secondary" onClick={props.onClose}>Close</button>
                <button className="button primary" disabled={busy}>{busy ? 'Updating…' : 'Update Password'}</button>
              </div>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return <div className="empty-state"><CheckCircle2 size={20} /><span>{text}</span></div>;
}

function OpeningForm(props: {
  company: CompanyDetails; costCentres: CompanyDetails['cost_centres']; costCentre: string;
  staffLocked: boolean; onCostCentre: (value: string) => void; onMessage: (value: string) => void;
  onRefresh: () => Promise<void>;
}) {
  const [entryKind, setEntryKind] = useState<'contribution' | 'asset' | 'opening' | null>(null);
  const [amount, setAmount] = useState('');
  const [bankCode, setBankCode] = useState('1000');
  const [capitalCode, setCapitalCode] = useState('3000');
  const [assetCode, setAssetCode] = useState('1500');
  const [debitCode, setDebitCode] = useState('1000');
  const [creditCode, setCreditCode] = useState('3000');
  const [partnerName, setPartnerName] = useState('');
  const [sharePercentage, setSharePercentage] = useState('');
  const [assetName, setAssetName] = useState('');
  const [assetCategory, setAssetCategory] = useState('Machinery');
  const [assetQty, setAssetQty] = useState('1');
  const [assetUnitRate, setAssetUnitRate] = useState('');
  const [assetAcqMode, setAssetAcqMode] = useState<'PURCHASED' | 'PARTNER_CONTRIBUTION' | 'OPENING_BALANCE'>('PURCHASED');
  const [assetVendor, setAssetVendor] = useState('');
  const [assetInvoiceRef, setAssetInvoiceRef] = useState('');
  const [depreciationRate, setDepreciationRate] = useState('10');
  const [openingType, setOpeningType] = useState('LOAN_PAYABLE');
  const [reference, setReference] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState('');
  const [register, setRegister] = useState<{
    partners: { id: number; partner_name: string; share_percentage: string }[];
    contributions: { id: number; partner_name: string; share_percentage: string; amount: string; voucher: string; voucher_date: string; narration?: string; status: string }[];
    assets: FixedAssetRecord[];
  }>({ partners: [], contributions: [], assets: [] });
  const [editEntry, setEditEntry] = useState<
    | {
        kind: 'contribution';
        id: number;
        voucher: string;
        name: string;
        rate: string;
        amount: string;
        voucher_date: string;
        narration: string;
      }
    | {
        kind: 'asset';
        id: number;
        voucher: string;
        name: string;
        rate: string;
        quantity: string;
        unit_rate: string;
        acquisition_mode: string;
        vendor_or_source: string;
        invoice_ref: string;
        amount: string;
        voucher_date: string;
        narration: string;
      }
    | null
  >(null);
  const [editError, setEditError] = useState('');
  const [saving, setSaving] = useState(false);
  const isAdmin = ['ADMIN', 'OWNER'].includes(props.company.role || '');
  const [idemKey, setIdemKey] = useState(() => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`));
  const accounts = props.company.accounts;
  const bankAccounts = accounts.filter((account) => account.is_cash_or_bank || ['1000', '1010'].includes(account.code));
  const equityAccounts = accounts.filter((account) => account.account_type === 'EQUITY');
  const assetAccounts = accounts.filter((account) => account.account_type === 'ASSET');
  const openingOffsetAccounts = accounts.filter((account) => ['ASSET', 'LIABILITY', 'EQUITY'].includes(account.account_type));
  const [liveKpis, setLiveKpis] = useState({ netProfit: 0, loansPayable: 0 });
  const refreshRegister = async () => {
    const [reg, rep] = await Promise.all([
      request<typeof register>(`/companies/${props.company.id}/capital-register/`),
      request<{ profit_and_loss?: { net_profit?: string }; trial_balance?: { code: string; balance: string }[] }>(
        `/companies/${props.company.id}/reports/?view=reports`,
      ).catch(() => null),
    ]);
    setRegister(reg);
    if (rep) {
      const np = Number(rep.profit_and_loss?.net_profit || 0);
      const loanRow = (rep.trial_balance || []).find((r) => r.code === '2000');
      setLiveKpis({ netProfit: np, loansPayable: Math.abs(Number(loanRow?.balance || 0)) });
    }
  };
  useEffect(() => {
    void refreshRegister().catch((error: unknown) => props.onMessage(error instanceof Error ? error.message : 'Could not load the capital register.'));
  }, [props.company.id]);
  const post = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      const base = {
        voucher_date: date,
        cost_centre: props.staffLocked ? props.company.default_cost_centre : props.costCentre === 'ALL' ? 'HO' : props.costCentre,
        narration: description,
        amount,
      };
      const payload = entryKind === 'contribution'
        ? { ...base, action: 'partner_contribution', partner_name: partnerName, share_percentage: sharePercentage, bank_account: bankCode, capital_account: capitalCode }
        : entryKind === 'asset'
          ? {
              ...base,
              action: 'fixed_asset',
              asset_name: assetName,
              category: assetCategory,
              quantity: assetQty || '1',
              unit_rate: assetUnitRate,
              acquisition_mode: assetAcqMode,
              vendor_or_source: assetVendor,
              invoice_ref: assetInvoiceRef,
              depreciation_rate: depreciationRate,
              bank_account: bankCode,
              asset_account: assetCode,
              purchase_value: amount,
            }
          : { ...base, action: 'opening_balance', entry_type: openingType, reference, debit_account: debitCode, credit_account: creditCode };
      const result = await request<{ number: string; status: 'POSTED' | 'DRAFT' }>(`/companies/${props.company.id}/capital-register/`, {
        method: 'POST',
        headers: { 'Idempotency-Key': idemKey },
        body: JSON.stringify(payload),
      });
      setIdemKey(crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
      props.onMessage(result.status === 'POSTED'
        ? `Balanced voucher ${result.number} posted immediately to the unified General Ledger.`
        : `Balanced voucher ${result.number} saved as a draft for approval.`);
      setAmount('');
      if (entryKind === 'asset') {
        setAssetName('');
        setAssetQty('1');
        setAssetUnitRate('');
        setAssetVendor('');
        setAssetInvoiceRef('');
      }
      await Promise.all([props.onRefresh(), refreshRegister()]);
    } catch (error) { props.onMessage(error instanceof Error ? error.message : 'Could not save opening voucher.'); }
    finally { setSaving(false); }
  };

  const saveEditEntry = async (event: FormEvent) => {
    event.preventDefault();
    if (!editEntry) return;
    setSaving(true);
    setEditError('');
    try {
      const payload = editEntry.kind === 'contribution'
        ? {
            entry_type: 'contribution',
            partner_name: editEntry.name,
            share_percentage: editEntry.rate,
            amount: editEntry.amount,
            voucher_date: editEntry.voucher_date,
            narration: editEntry.narration,
          }
        : {
            entry_type: 'asset',
            asset_name: editEntry.name,
            depreciation_rate: editEntry.rate,
            quantity: editEntry.quantity,
            unit_rate: editEntry.unit_rate,
            acquisition_mode: editEntry.acquisition_mode,
            vendor_or_source: editEntry.vendor_or_source,
            invoice_ref: editEntry.invoice_ref,
            amount: editEntry.amount,
            voucher_date: editEntry.voucher_date,
            narration: editEntry.narration,
          };
      const updated = await request<{ voucher: string; amount: string }>(
        `/companies/${props.company.id}/capital-register/${editEntry.id}/`,
        { method: 'PATCH', body: JSON.stringify(payload) },
      );
      setEditEntry(null);
      await Promise.all([props.onRefresh(), refreshRegister()]);
      props.onMessage(`Updated ${updated.voucher} (${formatter(props.company.currency).format(Number(updated.amount || 0))}) and synchronized General Ledger entries.`);
    } catch (error) {
      setEditError(error instanceof Error ? error.message : 'Could not update capital register entry.');
    } finally {
      setSaving(false);
    }
  };
  const totalCapital = register.contributions
    .filter((c) => c.status === 'POSTED')
    .reduce((sum, c) => sum + Number(c.amount || 0), 0);
  const totalAssets = register.assets
    .filter((a) => a.status === 'POSTED')
    .reduce((sum, a) => sum + Number(a.purchase_value || 0), 0);
  const totalShare = register.contributions
    .filter((c) => c.status === 'POSTED')
    .reduce((sum, c) => sum + Number(c.share_percentage || 0), 0);
  const moneyFmt = formatter(props.company.currency);

  return <section className="panel">
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px', marginBottom: '18px' }}>
      <div style={{ background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '10px', padding: '14px 16px' }}>
        <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em' }}>TOTAL PARTNERS CAPITAL + ASSETS</div>
        <div style={{ fontSize: '21px', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>{moneyFmt.format(totalCapital + totalAssets)}</div>
      </div>
      <div style={{ background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '10px', padding: '14px 16px' }}>
        <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em' }}>TOTAL SHARE ALLOCATED</div>
        <div style={{ fontSize: '21px', fontWeight: 800, color: '#16a34a', marginTop: '4px' }}>{totalShare.toFixed(2)}%</div>
      </div>
      <div style={{ background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '10px', padding: '14px 16px' }}>
        <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em' }}>LIVE COMPANY NET PROFIT / LOSS</div>
        <div style={{ fontSize: '21px', fontWeight: 800, color: liveKpis.netProfit >= 0 ? '#16a34a' : '#dc2626', marginTop: '4px' }}>{moneyFmt.format(liveKpis.netProfit)}</div>
      </div>
      <div style={{ background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '10px', padding: '14px 16px' }}>
        <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', letterSpacing: '0.04em' }}>OUTSTANDING LOANS / BORROWINGS</div>
        <div style={{ fontSize: '21px', fontWeight: 800, color: '#7c3aed', marginTop: '4px' }}>{moneyFmt.format(liveKpis.loansPayable)}</div>
      </div>
    </div>
    <div className="panel-heading"><div><p className="eyebrow">ZERO-BALANCE START</p><h3>Partner capital, fixed assets, loans &amp; opening balances</h3><p>Enter verified balances. Admin entries post immediately; other permitted roles submit balanced drafts for approval.</p></div><div className="balance-start">{formatter(props.company.currency).format(0)}<small>New company opening amount</small></div></div>
    <div className="capital-entry-tabs" role="tablist" aria-label="Capital register entry type">
      <button type="button" className={entryKind === 'contribution' ? 'active' : ''} onClick={() => setEntryKind((c) => (c === 'contribution' ? null : 'contribution'))}>+ Partner Contribution</button>
      <button type="button" className={entryKind === 'asset' ? 'active' : ''} onClick={() => setEntryKind((c) => (c === 'asset' ? null : 'asset'))}>+ Fixed Asset</button>
      <button type="button" className={entryKind === 'opening' ? 'active' : ''} onClick={() => setEntryKind((c) => (c === 'opening' ? null : 'opening'))}>+ Loans &amp; Opening Balances</button>
    </div>
    {entryKind !== null && (
    <form className="form-grid" onSubmit={(event) => void post(event)}>
      {entryKind === 'contribution' && <>
        <label>Partner Name<input required value={partnerName} onChange={(event) => setPartnerName(event.target.value)} placeholder="e.g. Manish Patel" /></label>
        <label>Profit / Equity Share %<input type="number" min="0" max="100" step="0.01" required value={sharePercentage} onChange={(event) => setSharePercentage(event.target.value)} /></label>
        <label>Contribution Amount ({props.company.currency})<input type="number" required min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="0.00" /></label>
        <label>Bank / Cash Account<select value={bankCode} onChange={(event) => setBankCode(event.target.value)}>{bankAccounts.map((account) => <option key={account.code} value={account.code}>{account.code} · {account.name}{account.is_restricted ? ' [Admin/CA Only]' : ''}</option>)}</select></label>
        <label>Partner Capital Account<select value={capitalCode} onChange={(event) => setCapitalCode(event.target.value)}>{equityAccounts.map((account) => <option key={account.code} value={account.code}>{account.code} · {account.name}</option>)}</select></label>
      </>}
      {entryKind === 'asset' && <>
        <label>Asset Name<input required value={assetName} onChange={(event) => setAssetName(event.target.value)} placeholder="Machinery, Vehicles, Computers" /></label>
        <label>Asset Category<select value={assetCategory} onChange={(event) => setAssetCategory(event.target.value)}><option>Machinery</option><option>Vehicles</option><option>Computers</option><option>Furniture</option><option>Other</option></select></label>
        <label>Quantity<input type="number" min="0.001" step="0.001" required value={assetQty} onChange={(event) => {
          const nextQty = event.target.value;
          setAssetQty(nextQty);
          const q = Number(nextQty);
          const r = Number(assetUnitRate);
          if (q > 0 && r > 0) setAmount((q * r).toFixed(2));
        }} /></label>
        <label>Unit Cost ({props.company.currency})<input type="number" min="0" step="0.01" value={assetUnitRate} onChange={(event) => {
          const nextRate = event.target.value;
          setAssetUnitRate(nextRate);
          const q = Number(assetQty || '1');
          const r = Number(nextRate);
          if (q > 0 && r > 0) setAmount((q * r).toFixed(2));
        }} placeholder="Auto-calculates total value" /></label>
        <label>Purchase / Opening Value ({props.company.currency})<input type="number" required min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="Quantity × Unit Cost" /></label>
        <label>Acquisition Mode<select value={assetAcqMode} onChange={(event) => setAssetAcqMode(event.target.value as 'PURCHASED' | 'PARTNER_CONTRIBUTION' | 'OPENING_BALANCE')}><option value="PURCHASED">Direct Purchase (Vendor Bill)</option><option value="PARTNER_CONTRIBUTION">Partner Contribution (In-Kind)</option><option value="OPENING_BALANCE">Opening Balance</option></select></label>
        <label>Vendor / Source Name<input value={assetVendor} onChange={(event) => setAssetVendor(event.target.value)} placeholder="e.g. Bharat Heavy Machines or Partner Name" /></label>
        <label>Invoice / Bill #<input value={assetInvoiceRef} onChange={(event) => setAssetInvoiceRef(event.target.value)} placeholder="e.g. INV-2026-441 / Serial #" /></label>
        <label>Depreciation Rate %<input type="number" min="0" max="100" step="0.01" required value={depreciationRate} onChange={(event) => setDepreciationRate(event.target.value)} /></label>
        <label>Asset Account<select value={assetCode} onChange={(event) => setAssetCode(event.target.value)}>{assetAccounts.map((account) => <option key={account.code} value={account.code}>{account.code} · {account.name}</option>)}</select></label>
        <label>Paid From / Opening Offset Account<select value={bankCode} onChange={(event) => setBankCode(event.target.value)}>{openingOffsetAccounts.map((account) => <option key={account.code} value={account.code}>{account.code} · {account.name}</option>)}</select></label>
      </>}
      {entryKind === 'opening' && <>
        <label>Opening Balance Type<select value={openingType} onChange={(event) => {
          const value = event.target.value;
          setOpeningType(value);
          if (value === 'LOAN_PAYABLE') { setDebitCode('1000'); setCreditCode('2000'); }
          else if (value === 'LOAN_RECEIVABLE' || value === 'CUSTOMER_OPENING') { setDebitCode('1100'); setCreditCode('3000'); }
          else if (value === 'SUPPLIER_OPENING') { setDebitCode('3000'); setCreditCode('2100'); }
          else { setDebitCode('1200'); setCreditCode('3000'); }
        }}><option value="LOAN_PAYABLE">Loan Payable</option><option value="LOAN_RECEIVABLE">Loan Receivable</option><option value="CUSTOMER_OPENING">Customer Opening Balance</option><option value="SUPPLIER_OPENING">Supplier Opening Balance</option><option value="STOCK_OPENING">Stock Opening Balance</option></select></label>
        <label>Party / Lender / Stock Reference<input required value={reference} onChange={(event) => setReference(event.target.value)} /></label>
        <label>Opening Amount ({props.company.currency})<input type="number" required min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
        <label>Debit Account<select value={debitCode} onChange={(event) => setDebitCode(event.target.value)}>{accounts.map((account) => <option key={account.code} value={account.code}>{account.code} · {account.name}</option>)}</select></label>
        <label>Credit Account<select value={creditCode} onChange={(event) => setCreditCode(event.target.value)}>{accounts.map((account) => <option key={account.code} value={account.code}>{account.code} · {account.name}</option>)}</select></label>
      </>}
      <label>Voucher Date<input type="date" required value={date} onChange={(event) => setDate(event.target.value)} /></label>
      <label>Narration<input required value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Describe the verified source document" /></label>
      <label>Cost Centre<select disabled={props.staffLocked} value={props.staffLocked ? props.company.default_cost_centre || '' : props.costCentre === 'ALL' ? 'HO' : props.costCentre} onChange={(event) => props.onCostCentre(event.target.value)}>{props.costCentres.map((centre) => <option key={centre.code} value={centre.code}>{centre.name} ({centre.code})</option>)}</select></label>
      <div className="form-actions"><span className="muted">Balanced double-entry posting · new companies remain at zero until verified entries are submitted.</span><span className="button-row"><button type="button" className="button secondary" onClick={() => setEntryKind(null)}>Close</button><button className="button primary" disabled={saving}>{saving ? 'Saving…' : props.company.role === 'ADMIN' ? 'Post Entry' : 'Submit Draft'}</button></span></div>
    </form>
    )}
    <div className="register-tables">
      {(() => {
        const pMap = new Map<string, { name: string; share: number; cashCap: number; assetsBrought: number; assetNotes: string[] }>();
        register.contributions.forEach((row) => {
          if (row.status === 'REJECTED') return;
          const rec = pMap.get(row.partner_name) || { name: row.partner_name, share: 0, cashCap: 0, assetsBrought: 0, assetNotes: [] };
          rec.share = Number(row.share_percentage || rec.share || 0);
          rec.cashCap += Number(row.amount || 0);
          pMap.set(row.partner_name, rec);
        });
        register.assets.forEach((asset) => {
          if (asset.status === 'REJECTED' || asset.acquisition_mode !== 'PARTNER_CONTRIBUTION') return;
          const owner = String(asset.vendor_or_source || '').trim();
          if (!owner) return;
          const rec = pMap.get(owner) || { name: owner, share: 0, cashCap: 0, assetsBrought: 0, assetNotes: [] };
          rec.assetsBrought += Number(asset.purchase_value || 0);
          if (asset.asset_name) rec.assetNotes.push(asset.asset_name);
          pMap.set(owner, rec);
        });
        const pRows = Array.from(pMap.values()).sort((a, b) => b.share - a.share || (b.cashCap + b.assetsBrought) - (a.cashCap + a.assetsBrought));
        if (pRows.length === 0) return null;
        const cFmt = formatter(props.company.currency);
        return (
          <div style={{ marginBottom: '18px' }}>
            <h4>Partners Equity &amp; Live Profit/Loss Share Summary</h4>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Partner Name</th>
                    <th>Share %</th>
                    <th>Cash / Bank Capital</th>
                    <th>Assets Brought</th>
                    <th>Current P&amp;L Share</th>
                    <th>Net Equity</th>
                  </tr>
                </thead>
                <tbody>
                  {pRows.map((p) => {
                    const plShare = (liveKpis.netProfit * p.share) / 100;
                    const netEq = p.cashCap + p.assetsBrought + plShare;
                    return (
                      <tr key={p.name}>
                        <td><strong>{p.name}</strong></td>
                        <td style={{ color: '#0284c7', fontWeight: 700 }}>{p.share.toFixed(2)}%</td>
                        <td className="mono">{cFmt.format(p.cashCap)}</td>
                        <td className="mono">
                          {cFmt.format(p.assetsBrought)}
                          {p.assetNotes.length > 0 && (
                            <div style={{ fontSize: '11px', color: '#64748b', fontFamily: 'inherit' }}>{p.assetNotes.join(', ')}</div>
                          )}
                        </td>
                        <td className="mono" style={{ color: plShare >= 0 ? '#15803d' : '#dc2626', fontWeight: 600 }}>{cFmt.format(plShare)}</td>
                        <td className="mono"><strong>{cFmt.format(netEq)}</strong></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}
      <div><h4>Partner Capital Contributions</h4>{register.contributions.length === 0 ? <p className="muted">No contributions recorded.</p> : <div className="table-scroll"><table><thead><tr><th>Partner</th><th>Share</th><th>Amount</th><th>Date</th><th>Voucher</th><th>Status</th>{isAdmin && <th>Action</th>}</tr></thead><tbody>{register.contributions.map((row) => <tr key={row.id}><td>{row.partner_name}</td><td>{row.share_percentage}%</td><td><strong>{formatter(props.company.currency).format(Number(row.amount))}</strong></td><td>{row.voucher_date}</td><td className="mono">{row.voucher}</td><td><span className={`status ${row.status.toLowerCase()}`}>{row.status}</span></td>{isAdmin && <td><button type="button" className="button secondary small-button" disabled={row.status === 'REJECTED'} onClick={() => { setEditError(''); setEditEntry({ kind: 'contribution', id: row.id, voucher: row.voucher, name: row.partner_name, rate: row.share_percentage, amount: row.amount, voucher_date: row.voucher_date, narration: row.narration || '' }); }}>Edit</button></td>}</tr>)}</tbody></table></div>}</div>
      <div><h4>Fixed Assets Register</h4>{register.assets.length === 0 ? <p className="muted">No fixed assets recorded.</p> : <div className="table-scroll"><table><thead><tr><th>Asset</th><th>Category</th><th>Qty &amp; Rate</th><th>Value</th><th>Source / Mode</th><th>Vendor / Bill #</th><th>Depreciation</th><th>Cost Centre</th><th>Voucher</th><th>Status</th>{isAdmin && <th>Action</th>}</tr></thead><tbody>{register.assets.map((asset) => {
        const qtyNum = Number(asset.quantity || 1);
        const rateNum = Number(asset.unit_rate || 0) > 0 ? Number(asset.unit_rate) : (qtyNum > 0 ? Number(asset.purchase_value) / qtyNum : Number(asset.purchase_value));
        const modeLabel = asset.acquisition_mode_label || ACQUISITION_MODE_LABELS[asset.acquisition_mode || 'PURCHASED'] || asset.acquisition_mode || 'Direct Purchase (Vendor Bill)';
        return <tr key={asset.id}><td>{asset.asset_name}</td><td>{asset.category}</td><td className="mono">{qtyNum} × {formatter(props.company.currency).format(rateNum)}</td><td><strong>{formatter(props.company.currency).format(Number(asset.purchase_value))}</strong></td><td><span className="pill">{modeLabel}</span></td><td>{asset.vendor_or_source || '—'}{asset.invoice_ref ? <div className="muted mono" style={{ fontSize: '0.82rem' }}>{asset.invoice_ref}</div> : null}</td><td>{asset.depreciation_rate}%</td><td>{asset.cost_centre}</td><td className="mono">{asset.voucher}</td><td><span className={`status ${asset.status.toLowerCase()}`}>{asset.status}</span></td>{isAdmin && <td><button type="button" className="button secondary small-button" disabled={asset.status === 'REJECTED'} onClick={() => { setEditError(''); setEditEntry({ kind: 'asset', id: asset.id, voucher: asset.voucher, name: asset.asset_name, rate: asset.depreciation_rate, quantity: String(asset.quantity || '1'), unit_rate: String(Number(asset.unit_rate || 0) > 0 ? asset.unit_rate : rateNum.toFixed(2)), acquisition_mode: asset.acquisition_mode || 'PURCHASED', vendor_or_source: asset.vendor_or_source || '', invoice_ref: asset.invoice_ref || '', amount: asset.purchase_value, voucher_date: asset.voucher_date || new Date().toISOString().slice(0, 10), narration: asset.narration || '' }); }}>Edit</button></td>}</tr>;
      })}</tbody></table></div>}</div>
    </div>
    {editEntry && (
      <div
        className="modal-backdrop"
        style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', overflowY: 'auto' }}
        onClick={() => setEditEntry(null)}
      >
        <section
          className="modal-card"
          role="dialog"
          aria-modal="true"
          aria-labelledby="capital-edit-modal-title"
          onClick={(event) => event.stopPropagation()}
        >
          <div className="dialog-heading">
            <div>
              <p className="eyebrow">{editEntry.kind === 'contribution' ? 'EDIT PARTNER CAPITAL' : 'EDIT FIXED ASSET'}</p>
              <h2 id="capital-edit-modal-title" style={{ margin: 0 }}>{editEntry.voucher}</h2>
            </div>
            <button type="button" className="icon-button" aria-label="Close edit dialog" onClick={() => setEditEntry(null)}>
              <X size={16} />
            </button>
          </div>
          {editError && <div className="error-box" style={{ marginBottom: '12px' }}>{editError}</div>}
          <form className="form-grid" onSubmit={(event) => void saveEditEntry(event)}>
            <label>
              {editEntry.kind === 'contribution' ? 'Partner Name *' : 'Asset Name *'}
              <input
                required
                value={editEntry.name}
                onChange={(event) => setEditEntry({ ...editEntry, name: event.target.value })}
              />
            </label>
            <label>
              {editEntry.kind === 'contribution' ? 'Profit / Equity Share % *' : 'Depreciation % *'}
              <input
                type="number"
                min="0"
                max="100"
                step="0.01"
                required
                value={editEntry.rate}
                onChange={(event) => setEditEntry({ ...editEntry, rate: event.target.value })}
              />
            </label>
            {editEntry.kind === 'asset' && <>
              <label>
                Quantity *
                <input
                  type="number"
                  min="0.001"
                  step="0.001"
                  required
                  value={editEntry.quantity}
                  onChange={(event) => {
                    const nextQty = event.target.value;
                    const q = Number(nextQty);
                    const r = Number(editEntry.unit_rate);
                    setEditEntry({
                      ...editEntry,
                      quantity: nextQty,
                      amount: q > 0 && r > 0 ? (q * r).toFixed(2) : editEntry.amount,
                    });
                  }}
                />
              </label>
              <label>
                Unit Cost ({props.company.currency}) *
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={editEntry.unit_rate}
                  onChange={(event) => {
                    const nextRate = event.target.value;
                    const q = Number(editEntry.quantity || '1');
                    const r = Number(nextRate);
                    setEditEntry({
                      ...editEntry,
                      unit_rate: nextRate,
                      amount: q > 0 && r > 0 ? (q * r).toFixed(2) : editEntry.amount,
                    });
                  }}
                />
              </label>
              <label>
                Acquisition Mode
                <select
                  value={editEntry.acquisition_mode}
                  onChange={(event) => setEditEntry({ ...editEntry, acquisition_mode: event.target.value })}
                >
                  <option value="PURCHASED">Direct Purchase (Vendor Bill)</option>
                  <option value="PARTNER_CONTRIBUTION">Partner Contribution (In-Kind)</option>
                  <option value="OPENING_BALANCE">Opening Balance</option>
                </select>
              </label>
              <label>
                Vendor / Source Name
                <input
                  value={editEntry.vendor_or_source}
                  onChange={(event) => setEditEntry({ ...editEntry, vendor_or_source: event.target.value })}
                  placeholder="Vendor or Partner Name"
                />
              </label>
              <label>
                Invoice / Bill #
                <input
                  value={editEntry.invoice_ref}
                  onChange={(event) => setEditEntry({ ...editEntry, invoice_ref: event.target.value })}
                  placeholder="Bill / Invoice / Serial No."
                />
              </label>
            </>}
            <label>
              {editEntry.kind === 'asset' ? `Purchase / Opening Value (${props.company.currency}) *` : `Amount (${props.company.currency}) *`}
              <input
                type="number"
                min="0.01"
                step="0.01"
                required
                value={editEntry.amount}
                onChange={(event) => setEditEntry({ ...editEntry, amount: event.target.value })}
              />
            </label>
            <label>
              Voucher Date *
              <input
                type="date"
                required
                value={editEntry.voucher_date}
                onChange={(event) => setEditEntry({ ...editEntry, voucher_date: event.target.value })}
              />
            </label>
            <label className="form-wide">
              Narration *
              <input
                required
                value={editEntry.narration}
                onChange={(event) => setEditEntry({ ...editEntry, narration: event.target.value })}
                placeholder="Describe the verified source document"
              />
            </label>
            <div className="dialog-actions form-wide">
              <button type="button" className="button secondary" onClick={() => setEditEntry(null)}>Cancel</button>
              <button type="submit" className="button primary" disabled={saving}>{saving ? 'Saving…' : 'Save Changes'}</button>
            </div>
          </form>
        </section>
      </div>
    )}
  </section>;
}

