import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowLeftRight, Code2, Edit2, Eye, EyeOff, KeyRound, Layers, Lock, Plus, Printer, QrCode, Search, ShieldCheck, X } from 'lucide-react';
import { request } from './api';
import { BarcodeLookupModal } from './BarcodeLookupModal';
import { AgingReportPanel } from './AgingReportPanel';
import { JournalEntryModal } from './JournalEntryModal';
import { InwardGrnModal } from './InwardGrnModal';
import {
  LedgerStatementPrint, PayslipPrint, ReturnNotePrint, SalesInvoicePrint,
} from './PrintSuite';
import { ProductionPanel } from './ProductionPanel';
import { LocalQrImage } from './LocalQrImage';
import type { LedgerPrintEntry, PayslipPrintData } from './PrintSuite';
import {
  LOT_CATEGORY_OPTIONS, PACK_TYPE_OPTIONS, QC_STATUS_OPTIONS, STICKER_LAYOUTS,
  StickerPrinterModal, WORK_TYPE_OPTIONS, buildPackSummary, getLotCategoryMeta, getMonthFifoColor,
} from './StickerPrinterModal';
import type { StickersPerPage } from './StickerPrinterModal';
import type { Company, CompanyDetails, CompanyFeatures, InventoryLotRecord, LotPieceRecord, ModuleKey, PartyRecord, StockItemRecord } from './types';

const newIdemKey = () => (typeof crypto !== 'undefined' && crypto.randomUUID
  ? crypto.randomUUID()
  : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

type PanelProps = {
  company: CompanyDetails;
  costCentres: CompanyDetails['cost_centres'];
  costCentre: string;
  staffLocked: boolean;
  onCostCentre: (value: string) => void;
  onMessage: (value: string) => void;
  onRefresh: () => Promise<void>;
};

type Party = PartyRecord;
type Item = StockItemRecord;
type Lot = InventoryLotRecord;
type Voucher = {
  id: number; number: string; type: string; date: string; status: 'DRAFT' | 'POSTED' | 'REJECTED';
  narration: string; cost_centre: string; party: string; gross: string;
  base: string; tax: string; other_cuts: string; payment_status: 'PAID' | 'UNPAID' | 'PARTIAL';
};
const money = (currency: string) => new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : undefined, {
  style: 'currency', currency, minimumFractionDigits: 2,
});
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const PanelEmpty = ({ text }: { text: string }) => <div className="empty-state"><span>{text}</span></div>;

const sanitizePhone = (value: string) => value.replace(/\D/g, '').slice(0, 10);
const defaultPhoneCode = (company: Pick<CompanyDetails, 'country' | 'currency'>): '+91' | '+1' => {
  const c = String(company.country || '').toLowerCase();
  if (c.includes('canada') || c.includes('usa') || company.currency === 'CAD' || company.currency === 'USD') return '+1';
  return '+91';
};
const parsePhoneParts = (raw: string | undefined, fallback: '+91' | '+1' = '+91') => {
  const txt = String(raw || '').trim();
  if (txt.startsWith('+1')) return { code: '+1' as const, digits: sanitizePhone(txt.slice(2)) };
  if (txt.startsWith('+91')) return { code: '+91' as const, digits: sanitizePhone(txt.slice(3)) };
  return { code: fallback, digits: sanitizePhone(txt) };
};
const isValidPhoneDigits = (raw: string | undefined, fallback: '+91' | '+1' = '+91') => {
  const txt = String(raw || '').trim();
  const stripped = txt.startsWith('+1') ? txt.slice(2) : (txt.startsWith('+91') ? txt.slice(3) : txt);
  const allDigits = stripped.replace(/\D/g, '');
  if (!allDigits) return true;
  if (allDigits.length !== 10) return false;
  return /^\d{10}$/.test(parsePhoneParts(raw, fallback).digits);
};

function PhoneWithCodeField({
  label = 'Phone Number (10 digits)',
  value,
  fallbackCode,
  onChange,
}: {
  label?: string;
  value: string;
  fallbackCode: '+91' | '+1';
  onChange: (formatted: string) => void;
}) {
  const { code, digits } = parsePhoneParts(value, fallbackCode);
  return (
    <label>
      {label}
      <div className="phone-input-group">
        <select
          aria-label="Country code"
          value={code}
          onChange={(event) => {
            const nextCode = event.target.value as '+91' | '+1';
            onChange(digits ? `${nextCode} ${digits}` : '');
          }}
        >
          <option value="+91">+91 (India)</option>
          <option value="+1">+1 (CA / US)</option>
        </select>
        <input
          type="tel"
          inputMode="numeric"
          maxLength={10}
          pattern="\d{10}"
          placeholder="10-digit number"
          value={digits}
          onChange={(event) => {
            const nextDigits = sanitizePhone(event.target.value);
            onChange(nextDigits ? `${code} ${nextDigits}` : '');
          }}
        />
      </div>
    </label>
  );
}

const PARTY_ENTITY_OPTIONS: { value: string; label: string }[] = [
  { value: 'B2B', label: 'B2B / Company' },
  { value: 'PROPRIETORSHIP', label: 'Proprietorship' },
  { value: 'INDIVIDUAL', label: 'Individual' },
];
const GST_CATEGORY_OPTIONS: { value: string; label: string }[] = [
  { value: 'REGISTERED_REGULAR', label: 'Registered Regular' },
  { value: 'COMPOSITION', label: 'Composition' },
  { value: 'UNREGISTERED', label: 'Unregistered' },
  { value: 'SEZ', label: 'SEZ' },
];
const GST_CATEGORY_LABELS: Record<string, string> = Object.fromEntries(GST_CATEGORY_OPTIONS.map((o) => [o.value, o.label]));

const ITEM_CATEGORY_OPTIONS: { value: string; label: string }[] = [
  { value: 'RAW_MATERIAL', label: 'Raw Material' },
  { value: 'FINISHED_GOODS', label: 'Finished Goods' },
  { value: 'PACKAGING', label: 'Packaging' },
  { value: 'CONSUMABLES', label: 'Consumables' },
  { value: 'UTILITY', label: 'Utility' },
];
const ITEM_CATEGORY_LABELS: Record<string, string> = Object.fromEntries(ITEM_CATEGORY_OPTIONS.map((o) => [o.value, o.label]));

export function DirectoryPanel({ title, company, module, onMessage }: {
  title: string; company: CompanyDetails; module: 'customers' | 'suppliers'; onMessage: (value: string) => void;
}) {
  const isCustomer = module === 'customers';
  const partyType = isCustomer ? 'CUSTOMER' : 'SUPPLIER';
  const singularLabel = isCustomer ? 'Customer' : 'Supplier';
  const fallbackDial = defaultPhoneCode(company);
  const fmt = money(company.currency);
  const emptyForm = () => ({
    name: '',
    entity_type: 'INDIVIDUAL',
    gst_category: 'UNREGISTERED',
    tax_id: '',
    phone: '',
    email: '',
    city: '',
    postal_code: '',
    address: '',
    pan_no: '',
    state: '',
    contact_person: '',
    print_prefs: {
      show_phone: true,
      show_email: false,
      show_pan: false,
      show_contact_person: false,
    },
  });
  const [parties, setParties] = useState<Party[]>([]);
  const [search, setSearch] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [modalError, setModalError] = useState('');
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    setParties(await request<Party[]>(`/companies/${company.id}/parties/?type=${partyType}`));
  };
  useEffect(() => {
    void refresh().catch((error: unknown) => onMessage(error instanceof Error ? error.message : 'Could not load directory.'));
  }, [company.id, partyType]);

  const openCreateModal = () => {
    setEditingId(null);
    setModalError('');
    setForm(emptyForm());
    setShowModal(true);
  };

  const openEditModal = (party: Party) => {
    setEditingId(party.id);
    setModalError('');
    setForm({
      name: party.name || '',
      entity_type: party.entity_type || 'INDIVIDUAL',
      gst_category: party.gst_category || 'UNREGISTERED',
      tax_id: party.tax_id || '',
      phone: party.phone || '',
      email: party.email || '',
      city: party.city || '',
      postal_code: party.postal_code || '',
      address: party.address || '',
      pan_no: party.pan_no || '',
      state: party.state || '',
      contact_person: party.contact_person || '',
      print_prefs: {
        show_phone: party.print_prefs?.show_phone ?? true,
        show_email: party.print_prefs?.show_email ?? false,
        show_pan: party.print_prefs?.show_pan ?? false,
        show_contact_person: party.print_prefs?.show_contact_person ?? false,
      },
    });
    setShowModal(true);
  };

  const submitModal = async (event: FormEvent) => {
    event.preventDefault();
    if (!isValidPhoneDigits(form.phone, fallbackDial)) {
      setModalError('Phone number must be exactly 10 numeric digits.');
      return;
    }
    setBusy(true);
    setModalError('');
    try {
      if (editingId) {
        await request(`/companies/${company.id}/parties/${editingId}/`, {
          method: 'PATCH',
          body: JSON.stringify(form),
        });
        onMessage(`${singularLabel} updated.`);
      } else {
        await request(`/companies/${company.id}/parties/`, {
          method: 'POST',
          body: JSON.stringify({ ...form, party_type: partyType }),
        });
        onMessage(`${singularLabel} saved.`);
      }
      setShowModal(false);
      await refresh();
    } catch (error) {
      setModalError(error instanceof Error ? error.message : `Could not save ${singularLabel.toLowerCase()}.`);
    } finally {
      setBusy(false);
    }
  };

  const totalOutstanding = parties.reduce((sum, p) => sum + Number(p.outstanding_balance || 0), 0);
  const query = search.trim().toLowerCase();
  const filteredParties = query
    ? parties.filter((p) =>
        `${p.name} ${p.tax_id} ${p.city || ''} ${p.phone} ${p.email} ${GST_CATEGORY_LABELS[p.gst_category || ''] || ''}`
          .toLowerCase()
          .includes(query),
      )
    : parties;

  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h3>{title}</h3>
          <p>
            {isCustomer
              ? 'Client accounts, GSTIN compliance, city directory & posted debtor balances.'
              : 'Vendor accounts, GSTIN compliance, city directory & posted creditor payables.'}
          </p>
        </div>
        <button type="button" className="button primary" onClick={openCreateModal}>
          <Plus size={15} /> + New {singularLabel}
        </button>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '14px', flexWrap: 'wrap', marginBottom: '16px' }}>
        <div
          style={{
            minWidth: '280px',
            background: '#fff',
            padding: '14px 18px',
            borderRadius: '10px',
            border: '1px solid #d5dbe3',
            borderLeft: `4px solid ${isCustomer ? '#0284c7' : '#dc2626'}`,
          }}
        >
          <span className="eyebrow">{isCustomer ? 'Total Receivables (Debtors)' : 'Total Payables (Creditors)'}</span>
          <div style={{ fontSize: '21px', fontWeight: 800, color: isCustomer ? '#0284c7' : '#dc2626', marginTop: '4px' }}>
            {fmt.format(totalOutstanding)}
          </div>
        </div>
        <div className="audit-search-wrap" style={{ minWidth: '280px' }}>
          <Search size={14} />
          <input
            type="search"
            className="audit-search-input"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={`Search ${singularLabel.toLowerCase()} name, GSTIN, city, phone...`}
          />
        </div>
      </div>

      {filteredParties.length === 0 ? (
        <PanelEmpty text={parties.length === 0 ? `No ${singularLabel.toLowerCase()} records yet. Click + New ${singularLabel} to add one.` : 'No matching parties found.'} />
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Party Name</th>
                <th>GSTIN</th>
                <th>GST Category</th>
                <th>City</th>
                <th>Phone</th>
                <th>Outstanding Balance (Dr/Cr)</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredParties.map((party) => {
                const bal = Number(party.outstanding_balance || 0);
                const drCr = bal === 0 ? '' : isCustomer ? (bal > 0 ? ' Dr' : ' Cr') : (bal > 0 ? ' Cr' : ' Dr');
                return (
                  <tr key={party.id}>
                    <td>
                      <strong>{party.name}</strong>
                      {party.email && <div className="muted" style={{ fontSize: '12px' }}>{party.email}</div>}
                    </td>
                    <td className="mono">{party.tax_id || '—'}</td>
                    <td>
                      <span className="status info">
                        {GST_CATEGORY_LABELS[party.gst_category || 'UNREGISTERED'] || party.gst_category || 'Unregistered'}
                      </span>
                    </td>
                    <td>{party.city || '—'}</td>
                    <td>{party.phone || '—'}</td>
                    <td style={{ fontWeight: 700, whiteSpace: 'nowrap', color: bal === 0 ? '#334155' : isCustomer ? '#0284c7' : '#dc2626' }}>
                      {fmt.format(Math.abs(bal))}{drCr}
                    </td>
                    <td>
                      <button type="button" className="button secondary small-button" onClick={() => openEditModal(party)}>
                        <Edit2 size={13} /> Edit
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {showModal && (
        <div
          className="modal-backdrop"
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', overflowY: 'auto' }}
          onClick={() => setShowModal(false)}
        >
          <section className="modal-card" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
            <div className="dialog-heading">
              <div>
                <p className="eyebrow">{partyType} MASTER</p>
                <h2 style={{ margin: 0 }}>{editingId ? `Edit ${singularLabel}` : `New ${singularLabel}`}</h2>
              </div>
              <button type="button" className="icon-button" aria-label="Close modal" onClick={() => setShowModal(false)}>
                <X size={16} />
              </button>
            </div>
            {modalError && <div className="error-box" style={{ marginBottom: '12px' }}>{modalError}</div>}
            <form className="form-grid" onSubmit={(event) => void submitModal(event)}>
              <label>
                {singularLabel} Name *
                <input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder={`e.g. Apex ${singularLabel} Pvt Ltd`} />
              </label>
              <label>
                Entity Type
                <select value={form.entity_type} onChange={(event) => setForm({ ...form, entity_type: event.target.value })}>
                  {PARTY_ENTITY_OPTIONS.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                </select>
              </label>
              <label>
                GST Category
                <select value={form.gst_category} onChange={(event) => setForm({ ...form, gst_category: event.target.value })}>
                  {GST_CATEGORY_OPTIONS.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                </select>
              </label>
              <label>
                GSTIN / Tax ID
                <input value={form.tax_id} onChange={(event) => setForm({ ...form, tax_id: event.target.value.toUpperCase() })} placeholder="e.g. 24AABCU9603R1ZM" />
              </label>
              <PhoneWithCodeField value={form.phone} fallbackCode={fallbackDial} onChange={(nextPhone) => setForm({ ...form, phone: nextPhone })} />
              <label>
                Email
                <input type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} placeholder="accounts@company.com" />
              </label>
              <label>
                City
                <input value={form.city} onChange={(event) => setForm({ ...form, city: event.target.value })} placeholder="e.g. Ahmedabad / Toronto" />
              </label>
              <label>
                Postal Code
                <input value={form.postal_code} onChange={(event) => setForm({ ...form, postal_code: event.target.value })} placeholder="e.g. 380015" />
              </label>
              <label>
                PAN / IT No.
                <input value={form.pan_no} onChange={(event) => setForm({ ...form, pan_no: event.target.value.toUpperCase() })} placeholder="e.g. AAACD0000A" />
              </label>
              <label>
                State &amp; Code
                <input value={form.state} onChange={(event) => setForm({ ...form, state: event.target.value })} placeholder="e.g. Gujarat, Code : 24" />
              </label>
              <label>
                Contact Person
                <input value={form.contact_person} onChange={(event) => setForm({ ...form, contact_person: event.target.value })} placeholder="e.g. Demo Contact Name" />
              </label>
              <label className="form-wide">
                Address
                <input value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} placeholder="Street, industrial estate, landmark" />
              </label>
              {isCustomer && (
                <div className="form-wide" style={{ padding: '10px 12px', border: '1px solid #cbd5e1', borderRadius: '8px', background: '#f8fafc' }}>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: '#0f172a', marginBottom: '6px' }}>
                    Show on Invoice (Tick to display — unticked stays hidden to avoid duplicates)
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', fontSize: '12px' }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', margin: 0, cursor: 'pointer' }}>
                      <input type="checkbox" checked={form.print_prefs.show_phone} onChange={(e) => setForm({ ...form, print_prefs: { ...form.print_prefs, show_phone: e.target.checked } })} />
                      Phone
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', margin: 0, cursor: 'pointer' }}>
                      <input type="checkbox" checked={form.print_prefs.show_email} onChange={(e) => setForm({ ...form, print_prefs: { ...form.print_prefs, show_email: e.target.checked } })} />
                      Email
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', margin: 0, cursor: 'pointer' }}>
                      <input type="checkbox" checked={form.print_prefs.show_pan} onChange={(e) => setForm({ ...form, print_prefs: { ...form.print_prefs, show_pan: e.target.checked } })} />
                      PAN (inside GSTIN)
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', margin: 0, cursor: 'pointer' }}>
                      <input type="checkbox" checked={form.print_prefs.show_contact_person} onChange={(e) => setForm({ ...form, print_prefs: { ...form.print_prefs, show_contact_person: e.target.checked } })} />
                      Contact Person
                    </label>
                  </div>
                </div>
              )}
              <div className="dialog-actions form-wide">
                <button type="button" className="button secondary" onClick={() => setShowModal(false)}>Cancel</button>
                <button type="submit" className="button primary" disabled={busy}>
                  {busy ? 'Saving…' : editingId ? `Update ${singularLabel}` : `Save ${singularLabel}`}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}

export function VoucherForm(props: PanelProps & { module: 'selling' | 'buying' | 'payments' | 'petty_cash' | 'returns' }) {
  const isSale = props.module === 'selling';
  const isReturn = props.module === 'returns';
  const isPurchase = props.module === 'buying';
  const isPayments = props.module === 'payments';
  const partyType = isSale ? 'CUSTOMER' : isPurchase ? 'SUPPLIER' : isReturn ? 'CUSTOMER' :
    props.module === 'petty_cash' ? 'WORKER' : null;
  const [parties, setParties] = useState<Party[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [lots, setLots] = useState<Lot[]>([]);
  const [selectedLots, setSelectedLots] = useState<Record<number, string>>({});
  const [invoicePrint, setInvoicePrint] = useState<{
    party: Party; number: string; date: string; quantity: number; unitPrice: number; base: number; tax: number; gross: number;
    itemName: string; itemUnit?: string; status: 'PAID' | 'UNPAID';
  } | null>(null);
  const [returnPrint, setReturnPrint] = useState<{
    party: Party; noteType: 'CREDIT' | 'DEBIT'; number: string; date: string; quantity: number; unitPrice: number; base: number; tax: number; gross: number;
    itemName: string; itemUnit?: string; reason: string;
  } | null>(null);
  const [form, setForm] = useState({
    date: today(), cost_centre: props.staffLocked ? props.company.default_cost_centre || '' : props.costCentre === 'ALL' ? 'HO' : props.costCentre,
    party_id: '', item_id: '', unit_price: '', tax_rate: '0', amount: '', narration: '',
    transaction: props.module === 'petty_cash' ? 'EXP' : 'PAY',
    payment_mode: 'CREDIT' as 'CREDIT' | 'CASH' | 'BANK',
    account_code: props.module === 'petty_cash' ? '1010' : '1000',
    utr_or_cheque: '', cleared_date: '',
    return_kind: 'CUSTOMER', tax_type: 'CGST_SGST',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [idemKey, setIdemKey] = useState(() => newIdemKey());
  const activePartyType = isReturn && form.return_kind === 'SUPPLIER' ? 'SUPPLIER' : partyType;

  useEffect(() => {
    if (partyType || isPayments) {
      const query = isPayments ? '' : `?type=${activePartyType}`;
      void request<Party[]>(`/companies/${props.company.id}/parties/${query}`)
        .then(setParties).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Could not load parties.'));
    }
    if (isSale || isReturn) {
      void Promise.all([
        request<Item[]>(`/companies/${props.company.id}/items/`),
        request<Lot[]>(`/companies/${props.company.id}/lots/`),
      ]).then(([itemRows, lotRows]) => { setItems(itemRows); setLots(lotRows); })
        .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Could not load FIFO lots.'));
    }
  }, [props.company.id, activePartyType, isSale, isReturn, isPayments, partyType, refreshKey]);

  const selectedItem = items.find((item) => String(item.id) === form.item_id);
  const availableLots = lots.filter((lot) => lot.item_id === selectedItem?.id);
  const allocations = availableLots.filter((lot) => Number(selectedLots[lot.id] || 0) > 0);
  const quantity = allocations.reduce((sum, lot) => sum + Number(selectedLots[lot.id]), 0);
  const costOfGoods = allocations.reduce((sum, lot) => sum + Number(selectedLots[lot.id]) * Number(lot.unit_cost), 0);
  const saleBase = Number(form.unit_price || 0) * quantity;
  const saleTax = Math.round(saleBase * Number(form.tax_rate || 0)) / 100;
  const saleGross = saleBase + saleTax;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      let voucherType = 'EXP';
      let lines: { account_code: string; debit: number | string; credit: number | string; description?: string }[] = [];
      let gross = Number(form.amount);
      let base = gross;
      let tax = 0;
      let partyId: number | undefined;
      let lotAllocations: { lot_id: number; quantity: string; direction: string }[] = [];
      let metadata: Record<string, string | number | boolean> = {};
      let paymentStatus = 'UNPAID';
      const taxEntries = (amount: number, debit: boolean, inputTax: boolean) => {
        if (amount <= 0) return [];
        if (props.company.tax_regime !== 'GST') {
          return [{ account_code: inputTax ? '1300' : '2200', debit: debit ? amount : 0, credit: debit ? 0 : amount, description: inputTax ? 'HST / VAT input tax' : 'HST / VAT payable' }];
        }
        if (form.tax_type === 'IGST') {
          return [{ account_code: inputTax ? '1330' : '2230', debit: debit ? amount : 0, credit: debit ? 0 : amount, description: inputTax ? 'IGST input tax' : 'IGST payable' }];
        }
        const cgst = Math.floor(amount * 50) / 100;
        const sgst = amount - cgst;
        return [
          { account_code: inputTax ? '1310' : '2210', debit: debit ? cgst : 0, credit: debit ? 0 : cgst, description: inputTax ? 'CGST input tax' : 'CGST payable' },
          { account_code: inputTax ? '1320' : '2220', debit: debit ? sgst : 0, credit: debit ? 0 : sgst, description: inputTax ? 'SGST input tax' : 'SGST payable' },
        ].filter((line) => Number(line.debit || line.credit) > 0);
      };

      if (isSale) {
        if (!form.party_id || !selectedItem || quantity <= 0 || Number(form.unit_price) <= 0) {
          throw new Error('Choose a customer, item, unit price, and exact quantities from available lots.');
        }
        const overAllocated = allocations.find((lot) => Number(selectedLots[lot.id] || 0) > Number(lot.available_quantity || 0));
        if (overAllocated) {
          throw new Error(`Quantity from lot ${overAllocated.lot_number} exceeds available stock (${overAllocated.available_quantity}).`);
        }
        voucherType = 'SAL';
        const cogs = Math.round(costOfGoods * 100) / 100;
        base = Math.round(saleBase * 100) / 100;
        tax = Math.round(saleTax * 100) / 100;
        gross = base + tax;
        partyId = Number(form.party_id);
        const debitAccountCode = form.payment_mode === 'CASH' ? '1010' : form.payment_mode === 'BANK' ? '1000' : '1100';
        const debitDesc = form.payment_mode === 'CASH' ? 'Cash sale receipt' : form.payment_mode === 'BANK' ? 'Bank / UPI sale receipt' : 'Customer receivable';
        lines = [
          { account_code: debitAccountCode, debit: gross, credit: 0, description: debitDesc },
          { account_code: '4000', debit: 0, credit: base, description: 'Sales' },
        ];
        lines.push(...taxEntries(tax, false, false));
        if (cogs > 0) lines.push(
          { account_code: '5300', debit: cogs, credit: 0, description: 'Cost of goods sold' },
          { account_code: '1200', debit: 0, credit: cogs, description: 'Inventory cost' },
        );
        lotAllocations = allocations.map((lot) => ({
          lot_id: lot.id, quantity: selectedLots[lot.id], direction: 'OUT',
        }));
        metadata = { item_id: selectedItem.id, quantity, stock_direction: 'OUT', payment_mode: form.payment_mode };
        paymentStatus = form.payment_mode === 'CREDIT' ? 'UNPAID' : 'PAID';
      } else if (isReturn) {
        if (!selectedItem || quantity <= 0 || Number(form.unit_price) <= 0) {
          throw new Error('Choose an item, unit price, and exact lot quantities for the return.');
        }
        const baseAmount = Math.round(Number(form.unit_price) * quantity * 100) / 100;
        const taxAmount = Math.round(baseAmount * Number(form.tax_rate || 0)) / 100;
        const grossAmount = baseAmount + taxAmount;
        const customerReturn = form.return_kind === 'CUSTOMER';
        if (!customerReturn) {
          const overReturned = allocations.find((lot) => Number(selectedLots[lot.id] || 0) > Number(lot.available_quantity || 0));
          if (overReturned) {
            throw new Error(`Return quantity from lot ${overReturned.lot_number} exceeds available stock (${overReturned.available_quantity}).`);
          }
        }
        voucherType = 'RET';
        base = baseAmount;
        tax = taxAmount;
        gross = grossAmount;
        if (customerReturn) {
          if (!form.party_id) throw new Error('Choose the customer for this credit note.');
          partyId = Number(form.party_id);
          lines = [
            { account_code: '4100', debit: baseAmount, credit: 0, description: 'Sales return' },
            { account_code: '1100', debit: 0, credit: grossAmount, description: 'Customer credit' },
          ];
          lines.push(...taxEntries(taxAmount, true, false));
          const cogs = Math.round(allocations.reduce(
            (sum, lot) => sum + Number(selectedLots[lot.id]) * Number(lot.unit_cost), 0,
          ) * 100) / 100;
          if (cogs > 0) lines.push(
            { account_code: '1200', debit: cogs, credit: 0, description: 'Returned inventory' },
            { account_code: '5300', debit: 0, credit: cogs, description: 'Reverse cost of goods sold' },
          );
          lotAllocations = allocations.map((lot) => ({ lot_id: lot.id, quantity: selectedLots[lot.id], direction: 'IN' }));
        } else {
          if (!form.party_id) throw new Error('Choose the supplier for this debit note.');
          partyId = Number(form.party_id);
          lines = [
            { account_code: '2100', debit: grossAmount, credit: 0, description: 'Supplier debit note' },
            { account_code: '1200', debit: 0, credit: baseAmount, description: 'Return inventory to supplier' },
          ];
          lines.push(...taxEntries(taxAmount, false, true));
          lotAllocations = allocations.map((lot) => ({ lot_id: lot.id, quantity: selectedLots[lot.id], direction: 'OUT' }));
        }
        metadata = { item_id: selectedItem.id, quantity, stock_direction: customerReturn ? 'IN' : 'OUT' };
      } else if (isPurchase) {
        if (!form.party_id || gross <= 0) throw new Error('Choose a supplier and enter a positive bill amount.');
        voucherType = 'PUR';
        partyId = Number(form.party_id);
        tax = Math.round(gross * Number(form.tax_rate || 0)) / 100;
        base = gross;
        gross += tax;
        lines = [
          { account_code: '1200', debit: base, credit: 0, description: 'Supplier bill / inventory' },
          { account_code: '2100', debit: 0, credit: gross, description: 'Supplier payable' },
        ];
        if (tax > 0) lines.splice(1, 0, ...taxEntries(tax, true, true));
      } else if (isPayments) {
        if (gross <= 0) throw new Error('Enter a positive payment or receipt amount.');
        if (form.transaction === 'CONTRA') {
          voucherType = 'PAY';
          lines = [
            { account_code: '1010', debit: gross, credit: 0, description: 'Cash received from bank' },
            { account_code: form.account_code, debit: 0, credit: gross, description: 'Bank to cash contra' },
          ];
          metadata = { is_contra: true };
        } else {
          const isReceipt = form.transaction === 'REC';
          voucherType = isReceipt ? 'REC' : 'PAY';
          const party = parties.find((item) => String(item.id) === form.party_id);
          if (!party) throw new Error('Select a customer or supplier.');
          partyId = party.id;
          lines = isReceipt ? [
            { account_code: form.account_code, debit: gross, credit: 0, description: 'Customer receipt' },
            { account_code: '1100', debit: 0, credit: gross, description: 'Receivable settled' },
          ] : [
            { account_code: '2100', debit: gross, credit: 0, description: 'Supplier payment' },
            { account_code: form.account_code, debit: 0, credit: gross, description: 'Bank / cash paid' },
          ];
        }
        paymentStatus = 'UNPAID';
      } else {
        if (gross <= 0) throw new Error('Enter a positive amount.');
        if (form.transaction === 'CONTRA') {
          voucherType = 'PAY';
          const bankCode = form.account_code === '1010' ? '1000' : form.account_code;
          lines = [
            { account_code: '1010', debit: gross, credit: 0, description: 'Cash received from bank' },
            { account_code: bankCode, debit: 0, credit: gross, description: 'Bank to cash contra' },
          ];
          metadata = { is_contra: true };
          paymentStatus = 'PAID';
        } else {
          voucherType = 'EXP';
          const advance = form.transaction === 'ADVANCE';
          if (advance) {
            const worker = parties.find((item) => String(item.id) === form.party_id);
            if (!worker) throw new Error('Select the Staff / Worker receiving this advance.');
            partyId = worker.id;
          }
          const payFromCode = form.account_code || '1010';
          lines = [
            { account_code: advance ? '1400' : '5100', debit: gross, credit: 0, description: advance ? 'Staff advance' : 'Petty cash expense' },
            { account_code: payFromCode, debit: 0, credit: gross, description: advance ? 'Advance paid' : 'Petty cash paid' },
          ];
          paymentStatus = 'UNPAID';
        }
      }

      const result = await request<{ id: number; number: string }>(`/companies/${props.company.id}/vouchers/`, {
        method: 'POST',
        headers: { 'Idempotency-Key': idemKey },
        body: JSON.stringify({
          voucher_type: voucherType, date: form.date, cost_centre: props.staffLocked
            ? props.company.default_cost_centre : form.cost_centre,
          party_id: partyId, narration: form.narration || (isSale ? `Sale: ${selectedItem?.name}` : isReturn ? `${form.return_kind === 'CUSTOMER' ? 'Credit Note' : 'Debit Note'}: ${selectedItem?.name}` : ''),
          lines, gross_amount: gross, base_amount: base, tax_amount: tax,
          payment_status: paymentStatus, utr_or_cheque: form.utr_or_cheque,
          cleared_date: form.cleared_date || null, metadata, lot_allocations: lotAllocations,
        }),
      });
      setIdemKey(newIdemKey());
      if (isSale && selectedItem) {
        const party = parties.find((item) => String(item.id) === form.party_id);
        if (party) setInvoicePrint({
          party, number: result.number, date: form.date, quantity,
          unitPrice: Number(form.unit_price), base, tax, gross,
          itemName: selectedItem.name, itemUnit: selectedItem.unit,
          status: form.payment_mode === 'CREDIT' ? 'UNPAID' : 'PAID',
        });
      } else if (isReturn && selectedItem) {
        const party = parties.find((item) => String(item.id) === form.party_id);
        if (party) setReturnPrint({
          party,
          noteType: form.return_kind === 'CUSTOMER' ? 'CREDIT' : 'DEBIT',
          number: result.number,
          date: form.date,
          quantity,
          unitPrice: Number(form.unit_price),
          base,
          tax,
          gross,
          itemName: selectedItem.name,
          itemUnit: selectedItem.unit,
          reason: form.narration || (form.return_kind === 'CUSTOMER' ? 'Customer Sales Return' : 'Supplier Purchase Return'),
        });
      }
      props.onMessage(`Saved ${result.number} as a draft. It has no General Ledger effect until approved.`);
      setForm((current) => ({ ...current, amount: '', narration: '', unit_price: '', tax_rate: '0', utr_or_cheque: '' }));
      setSelectedLots({});
      setRefreshKey((key) => key + 1);
      await props.onRefresh();
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Could not create transaction draft.';
      setError(message);
      props.onMessage(message);
    } finally { setBusy(false); }
  };

  const heading = isSale ? 'Sales invoice / challan' : isPurchase ? 'Supplier bill' :
    isPayments ? 'Customer receipt / supplier payment' : isReturn ? 'Credit / debit note' : 'Petty cash expense';
  const partyOptions = isPayments
    ? parties.filter((party) => party.party_type === (form.transaction === 'REC' ? 'CUSTOMER' : 'SUPPLIER'))
    : parties.filter((party) => party.party_type === activePartyType);

  return <>
    <section className="panel">
      <div className="panel-heading"><div><h3>{heading}</h3><p>Drafts are balanced and do not post General Ledger rows until approved.</p></div><span className="draft-badge">TMP → SERIAL</span></div>
      {error && <div className="error-box">{error}</div>}
      <form className="form-grid" onSubmit={(event) => void submit(event)}>
        <label>Voucher date<input type="date" required value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} /></label>
        <label>Cost centre<select disabled={props.staffLocked} value={props.staffLocked ? props.company.default_cost_centre || '' : form.cost_centre} onChange={(event) => setForm({ ...form, cost_centre: event.target.value })}>{props.costCentres.map((centre) => <option key={centre.code} value={centre.code}>{centre.name} ({centre.code})</option>)}</select></label>
        {isReturn && <label>Note type<select value={form.return_kind} onChange={(event) => { setForm({ ...form, return_kind: event.target.value, party_id: '' }); setParties([]); }}><option value="CUSTOMER">Customer credit note (stock in)</option><option value="SUPPLIER">Supplier debit note (stock out)</option></select></label>}
        {(partyType || isPayments) && !(isPayments && form.transaction === 'CONTRA') && !(props.module === 'petty_cash' && (form.transaction === 'EXP' || form.transaction === 'CONTRA')) && (
          <label>
            {props.module === 'petty_cash' ? 'Staff / Worker' : isPayments ? 'Customer / Supplier' : activePartyType === 'SUPPLIER' ? 'Supplier' : 'Customer'}
            <select required value={form.party_id} onChange={(event) => setForm({ ...form, party_id: event.target.value })}>
              <option value="">
                {props.module === 'petty_cash'
                  ? 'Select Staff / Worker'
                  : activePartyType === 'SUPPLIER' || (isPayments && form.transaction === 'PAY')
                    ? 'Select supplier'
                    : 'Select customer'}
              </option>
              {partyOptions.map((party) => <option key={party.id} value={party.id}>{party.name}</option>)}
            </select>
          </label>
        )}
        {isPayments && <label>Transaction<select value={form.transaction} onChange={(event) => setForm({ ...form, transaction: event.target.value, party_id: '' })}><option value="PAY">Supplier payment</option><option value="REC">Customer receipt</option><option value="CONTRA">Bank → Cash Contra (authorized staff only)</option></select></label>}
        {props.module === 'petty_cash' && <label>Transaction<select value={form.transaction} onChange={(event) => setForm({ ...form, transaction: event.target.value, party_id: '', account_code: event.target.value === 'CONTRA' ? '1000' : '1010' })}><option value="EXP">Petty cash expense</option><option value="ADVANCE">Staff advance</option><option value="CONTRA">Bank → Cash Contra</option></select></label>}
        {isSale && <label>Payment mode<select value={form.payment_mode} onChange={(event) => setForm({ ...form, payment_mode: event.target.value as 'CREDIT' | 'CASH' | 'BANK' })}><option value="CREDIT">Credit (Customer Receivable)</option><option value="CASH">Cash Counter</option><option value="BANK">Bank / UPI Transfer</option></select></label>}
        {(isSale || isReturn) && <>
          <label>Stock item<select required value={form.item_id} onChange={(event) => { setForm({ ...form, item_id: event.target.value }); setSelectedLots({}); }}><option value="">Select item</option>{items.map((item) => <option key={item.id} value={item.id}>{item.sku} · {item.name}</option>)}</select></label>
          <label>Unit sale / return price<input type="number" min="0.01" step="0.01" required value={form.unit_price} onChange={(event) => setForm({ ...form, unit_price: event.target.value })} /></label>
          <label>Tax rate (%)<input type="number" min="0" max="100" step="0.01" value={form.tax_rate} onChange={(event) => setForm({ ...form, tax_rate: event.target.value })} /></label>
          {props.company.tax_regime === 'GST' && <label>GST type<select value={form.tax_type} onChange={(event) => setForm({ ...form, tax_type: event.target.value })}><option value="CGST_SGST">CGST + SGST</option><option value="IGST">IGST</option></select></label>}
          <div className="form-actions"><span>Selected quantity: {quantity.toFixed(3)} {selectedItem?.unit || ''}</span><strong>{money(props.company.currency).format(isSale ? saleGross : Number(form.unit_price || 0) * quantity)}</strong></div>
          <div className="table-scroll form-wide"><table><thead><tr><th>Lot No.</th><th>Date</th><th>Available Qty</th><th>Batch Specs</th><th>Pick exact qty</th></tr></thead><tbody>
            {availableLots.map((lot) => <tr key={lot.id}><td className="mono">{lot.lot_number}</td><td>{lot.received_date}</td><td>{lot.available_quantity} {lot.unit}</td><td>{lot.batch_specs || '—'}</td><td><input aria-label={`Quantity from ${lot.lot_number}`} type="number" min="0" step="0.001" max={isReturn && form.return_kind === 'CUSTOMER' ? undefined : lot.available_quantity} value={selectedLots[lot.id] || ''} onChange={(event) => setSelectedLots({ ...selectedLots, [lot.id]: event.target.value })} /></td></tr>)}
            {availableLots.length === 0 && <tr><td colSpan={5}>No lots for the selected item. Add an actual stock receipt first.</td></tr>}
          </tbody></table></div>
          <p className="muted form-wide">FIFO lots are oldest-first. Select exact quantities manually; each lot remains separate.</p>
        </>}
        {(isPurchase || isPayments || props.module === 'petty_cash') && <>
          <label>{isPayments ? 'Amount' : 'Base amount'} ({props.company.currency})<input type="number" min="0.01" step="0.01" required value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} /></label>
          {isPurchase && <label>Input tax rate (%)<input type="number" min="0" max="100" step="0.01" value={form.tax_rate} onChange={(event) => setForm({ ...form, tax_rate: event.target.value })} /></label>}
          {isPurchase && props.company.tax_regime === 'GST' && <label>GST type<select value={form.tax_type} onChange={(event) => setForm({ ...form, tax_type: event.target.value })}><option value="CGST_SGST">CGST + SGST</option><option value="IGST">IGST</option></select></label>}
          {(isPayments || props.module === 'petty_cash') && <label>{form.transaction === 'CONTRA' ? 'Transfer from bank' : 'Pay from / deposit to'}<select value={form.account_code} onChange={(event) => setForm({ ...form, account_code: event.target.value })}>{props.company.accounts.filter((account) => account.is_cash_or_bank || ['1000', '1010'].includes(account.code)).map((account) => <option key={account.code} value={account.code}>{account.code} · {account.name}</option>)}</select></label>}
          {isPayments && <><label>UTR / Cheque No<input value={form.utr_or_cheque} onChange={(event) => setForm({ ...form, utr_or_cheque: event.target.value })} /></label><label>Cleared date<input type="date" value={form.cleared_date} onChange={(event) => setForm({ ...form, cleared_date: event.target.value })} /></label></>}
        </>}
        <label className="form-wide">Narration<input value={form.narration} onChange={(event) => setForm({ ...form, narration: event.target.value })} placeholder={heading} /></label>
        <div className="form-actions form-wide"><span className="muted">Server validates the cost-centre lock and balanced Dr = Cr lines.</span><button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save draft'}</button></div>
      </form>
    </section>
    {invoicePrint && <div className="print-preview">
      <button className="button secondary" onClick={() => setInvoicePrint(null)}>Close invoice preview</button>
      <SalesInvoicePrint
        company={{ name: props.company.name }}
        customer={{ name: invoicePrint.party.name, phone: invoicePrint.party.phone, taxId: invoicePrint.party.tax_id }}
        invoiceNumber={invoicePrint.number} invoiceDate={invoicePrint.date} currency={props.company.currency}
        lines={[{ description: invoicePrint.itemName, quantity: invoicePrint.quantity, unit: invoicePrint.itemUnit, unitPrice: invoicePrint.unitPrice, taxAmount: invoicePrint.tax, lineTotal: invoicePrint.gross }]}
        grossAmount={invoicePrint.gross} baseAmount={invoicePrint.base} taxAmount={invoicePrint.tax}
        grandTotal={invoicePrint.gross} status={invoicePrint.status}
      />
    </div>}
    {returnPrint && <div className="print-preview">
      <button className="button secondary" onClick={() => setReturnPrint(null)}>Close return note preview</button>
      <ReturnNotePrint
        company={{ name: props.company.name }}
        party={{ name: returnPrint.party.name, phone: returnPrint.party.phone, taxId: returnPrint.party.tax_id }}
        noteType={returnPrint.noteType}
        noteNumber={returnPrint.number}
        noteDate={returnPrint.date}
        currency={props.company.currency}
        lines={[{ description: returnPrint.itemName, quantity: returnPrint.quantity, unit: returnPrint.itemUnit, unitPrice: returnPrint.unitPrice, taxAmount: returnPrint.tax, lineTotal: returnPrint.gross }]}
        baseAmount={returnPrint.base}
        taxAmount={returnPrint.tax}
        grandTotal={returnPrint.gross}
        reason={returnPrint.reason}
      />
    </div>}
  </>;
}

export function BuyingPanel(props: PanelProps) {
  const [suppliers, setSuppliers] = useState<Party[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [lots, setLots] = useState<Lot[]>([]);
  const [form, setForm] = useState({
    supplier_id: '', item_id: '', lot_number: '', received_date: today(),
    quantity: '', unit_cost: '', tax_rate: '0', tax_type: 'CGST_SGST', batch_specs: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [idemKey, setIdemKey] = useState(() => newIdemKey());
  const refresh = async () => {
    const [partyRows, itemRows, lotRows] = await Promise.all([
      request<Party[]>(`/companies/${props.company.id}/parties/?type=SUPPLIER`),
      request<Item[]>(`/companies/${props.company.id}/items/`),
      request<Lot[]>(`/companies/${props.company.id}/lots/`),
    ]);
    setSuppliers(partyRows);
    setItems(itemRows);
    setLots(lotRows);
  };
  useEffect(() => {
    void refresh().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Could not load suppliers and stock items.'));
  }, [props.company.id]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const base = Math.round(Number(form.quantity) * Number(form.unit_cost) * 100) / 100;
      const tax = Math.round(base * Number(form.tax_rate) / 100 * 100) / 100;
      let taxLines: { account_code: string; amount: string }[] = [];
      if (tax > 0) {
        if (props.company.tax_regime !== 'GST') {
          taxLines = [{ account_code: '1300', amount: tax.toFixed(2) }];
        } else if (form.tax_type === 'IGST') {
          taxLines = [{ account_code: '1330', amount: tax.toFixed(2) }];
        } else {
          const cgst = Math.floor(tax * 50) / 100;
          taxLines = [
            { account_code: '1310', amount: cgst.toFixed(2) },
            { account_code: '1320', amount: (tax - cgst).toFixed(2) },
          ].filter((line) => Number(line.amount) > 0);
        }
      }
      const result = await request<{ number: string }>(`/companies/${props.company.id}/lots/`, {
        method: 'POST',
        headers: { 'Idempotency-Key': idemKey },
        body: JSON.stringify({
          voucher_type: 'PUR', party_id: Number(form.supplier_id), item_id: Number(form.item_id),
          lot_number: form.lot_number, received_date: form.received_date,
          quantity: form.quantity, unit_cost: form.unit_cost, batch_specs: form.batch_specs,
          tax_amount: tax.toFixed(2), tax_lines: taxLines,
          cost_centre: props.staffLocked ? props.company.default_cost_centre : props.costCentre === 'ALL' ? 'TRADING' : props.costCentre,
        }),
      });
      setIdemKey(newIdemKey());
      setForm({ ...form, supplier_id: '', lot_number: '', quantity: '', unit_cost: '', tax_rate: '0', batch_specs: '' });
      await refresh();
      await props.onRefresh();
      props.onMessage(`Supplier bill and inward lot saved as ${result.number}; stock is added only after approval.`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not create purchase and inward lot.'); }
    finally { setBusy(false); }
  };
  const base = Number(form.quantity || 0) * Number(form.unit_cost || 0);
  const tax = Math.round(base * Number(form.tax_rate || 0)) / 100;
  return <section className="panel">
    <div className="panel-heading"><div><h3>Buying: supplier bill &amp; inward lot</h3><p>Each supplier bill creates one distinct lot and a balanced purchase draft; stock increases after approval.</p></div><span className="draft-badge">BILL + LOT</span></div>
    {error && <div className="error-box">{error}</div>}
    <form className="form-grid" onSubmit={(event) => void submit(event)}>
      <label>Supplier<select required value={form.supplier_id} onChange={(event) => setForm({ ...form, supplier_id: event.target.value })}><option value="">Select supplier</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></label>
      <label>Stock item<select required value={form.item_id} onChange={(event) => setForm({ ...form, item_id: event.target.value })}><option value="">Select item</option>{items.map((item) => <option key={item.id} value={item.id}>{item.sku} · {item.name}</option>)}</select></label>
      <label>Supplier lot number<input required value={form.lot_number} onChange={(event) => setForm({ ...form, lot_number: event.target.value })} /></label>
      <label>Received date<input type="date" required value={form.received_date} onChange={(event) => setForm({ ...form, received_date: event.target.value })} /></label>
      <label>Quantity<input type="number" min="0.001" step="0.001" required value={form.quantity} onChange={(event) => setForm({ ...form, quantity: event.target.value })} /></label>
      <label>Unit cost ({props.company.currency})<input type="number" min="0.0001" step="0.0001" required value={form.unit_cost} onChange={(event) => setForm({ ...form, unit_cost: event.target.value })} /></label>
      <label>Input tax rate (%)<input type="number" min="0" max="100" step="0.01" value={form.tax_rate} onChange={(event) => setForm({ ...form, tax_rate: event.target.value })} /></label>
      {props.company.tax_regime === 'GST' && <label>GST type<select value={form.tax_type} onChange={(event) => setForm({ ...form, tax_type: event.target.value })}><option value="CGST_SGST">CGST + SGST</option><option value="IGST">IGST</option></select></label>}
      <label>Batch specs<input value={form.batch_specs} onChange={(event) => setForm({ ...form, batch_specs: event.target.value })} /></label>
      <div className="form-actions"><span>Bill total: {money(props.company.currency).format(base + tax)}</span><button className="button primary" disabled={busy || items.length === 0 || suppliers.length === 0}>{busy ? 'Saving…' : 'Save bill and lot draft'}</button></div>
    </form>
    <h4>Inward lot register</h4>{lots.length === 0 ? <PanelEmpty text="No inward lots recorded yet." /> : <div className="table-scroll"><table><thead><tr><th>SKU / Item</th><th>Lot</th><th>Received</th><th>Quantity</th><th>Specs</th></tr></thead><tbody>
      {lots.map((lot) => <tr key={lot.id}><td>{lot.sku} · {lot.item}</td><td>{lot.lot_number}</td><td>{lot.received_date}</td><td>{lot.available_quantity}</td><td>{lot.batch_specs || '—'}</td></tr>)}
    </tbody></table></div>}
  </section>;
}

export function InventoryPanel(props: PanelProps & { module: 'stock' | 'stock_ledger' | 'production' }) {
  if (props.module === 'production') {
    return (
      <ProductionPanel
        company={props.company}
        staffLocked={props.staffLocked}
        onMessage={props.onMessage}
        onRefresh={props.onRefresh}
      />
    );
  }
  const emptyItemForm = () => ({
    sku: '',
    name: '',
    category: 'RAW_MATERIAL',
    unit: 'pcs',
    hsn_code: '',
    gst_rate: '18.00',
    alt_unit: '',
    alt_unit_factor: '1',
    purchase_rate: '0.00',
    selling_rate: '0.00',
    batch_specs: '',
  });
  const [items, setItems] = useState<Item[]>([]);
  const [lots, setLots] = useState<Lot[]>([]);
  const [suppliers, setSuppliers] = useState<Party[]>([]);
  const [movements, setMovements] = useState<Record<string, string>[]>([]);
  const [movementDateAsc, setMovementDateAsc] = useState(true);
  const [showReceiveLot, setShowReceiveLot] = useState(false);
  const [showInwardGrn, setShowInwardGrn] = useState(false);
  const [showLotsRegister, setShowLotsRegister] = useState(false);
  const [error, setError] = useState('');
  const [modalError, setModalError] = useState('');
  const [showItemModal, setShowItemModal] = useState(false);
  const [editingItemId, setEditingItemId] = useState<number | null>(null);
  const [itemForm, setItemForm] = useState(emptyItemForm);
  const [lotsModalItem, setLotsModalItem] = useState<Item | null>(null);
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [showMonthlyStatement, setShowMonthlyStatement] = useState(false);
  const [statementMonth, setStatementMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [statementMovements, setStatementMovements] = useState<Record<string, string>[]>([]);
  const [statementLoading, setStatementLoading] = useState(false);
  const [statementSaving, setStatementSaving] = useState(false);
  const [statementError, setStatementError] = useState('');
  const [statementServerRows, setStatementServerRows] = useState<Array<{
    item_id: number; sku: string; name: string; category: string; unit: string;
    opening: string; inward: string; outward: string; closing: string;
    physical_count: string; variance: string; notes: string; counted_by: string; updated_at: string;
  }>>([]);
  const [physicalCounts, setPhysicalCounts] = useState<Record<number, string>>({});
  const [physicalNotes, setPhysicalNotes] = useState<Record<number, string>>({});

  async function openMonthlyStatement(targetMonth?: string) {
    const m = targetMonth || statementMonth;
    setShowMonthlyStatement(true);
    setStatementError('');
    setStatementLoading(true);
    try {
      const [mvRows, savedRes] = await Promise.all([
        request<Record<string, string>[]>(`/companies/${props.company.id}/stock-movements/`).catch(() => []),
        request<{ month: string; rows: typeof statementServerRows }>(`/companies/${props.company.id}/monthly-stock-counts/?month=${encodeURIComponent(m)}`),
      ]);
      setStatementMovements(mvRows || []);
      const sRows = savedRes?.rows || [];
      setStatementServerRows(sRows);
      const nextPhys: Record<number, string> = {};
      const nextNotes: Record<number, string> = {};
      sRows.forEach((r) => {
        if (r.physical_count !== '') nextPhys[r.item_id] = String(Number(r.physical_count));
        if (r.notes) nextNotes[r.item_id] = r.notes;
      });
      setPhysicalCounts(nextPhys);
      setPhysicalNotes(nextNotes);
    } catch (reason: unknown) {
      setStatementError(reason instanceof Error ? reason.message : 'Could not load monthly stock audit.');
    } finally {
      setStatementLoading(false);
    }
  }

  async function saveMonthlyCounts() {
    setStatementSaving(true);
    setStatementError('');
    try {
      const counts = items
        .filter((it) => it.category !== 'UTILITY')
        .map((it) => ({
          item_id: it.id,
          physical_count: physicalCounts[it.id] ?? '',
          notes: physicalNotes[it.id] ?? '',
        }));
      const res = await request<{ month: string; saved: number }>(
        `/companies/${props.company.id}/monthly-stock-counts/`,
        { method: 'POST', body: JSON.stringify({ month: statementMonth, counts }) },
      );
      props.onMessage(`Saved ${res.saved} physical stock count(s) for ${res.month} in database.`);
      await openMonthlyStatement(statementMonth);
    } catch (reason: unknown) {
      setStatementError(reason instanceof Error ? reason.message : 'Could not save physical stock counts.');
    } finally {
      setStatementSaving(false);
    }
  }

  function buildMonthlyRows() {
    if (statementServerRows.length > 0) {
      return statementServerRows.map((r) => {
        const item = items.find((i) => i.id === r.item_id) || ({
          id: r.item_id, sku: r.sku, name: r.name, category: r.category, unit: r.unit, batch_specs: '',
        } as Item);
        const isUtility = r.category === 'UTILITY';
        const opening = Number(r.opening || 0);
        const inward = Number(r.inward || 0);
        const outward = Number(r.outward || 0);
        const closing = Number(r.closing || 0);
        const physStr = physicalCounts[r.item_id] ?? '';
        const physNum = physStr !== '' ? Number(physStr) : null;
        const variance = physNum !== null && !Number.isNaN(physNum) ? physNum - closing : null;
        return { item, isUtility, opening, inward, outward, closing, physStr, variance, countedBy: r.counted_by };
      });
    }
    return items.map((item) => {
      const isUtility = item.category === 'UTILITY';
      let opening = 0;
      let inward = 0;
      let outward = 0;
      if (!isUtility) {
        statementMovements.forEach((m) => {
          if (Number(m.item_id) !== item.id) return;
          const mMonth = String(m.date || '').slice(0, 7);
          const qIn = Number(m.quantity_in || 0);
          const qOut = Number(m.quantity_out || 0);
          if (mMonth && mMonth < statementMonth) {
            opening += qIn - qOut;
          } else if (mMonth === statementMonth) {
            inward += qIn;
            outward += qOut;
          }
        });
      }
      const closing = opening + inward - outward;
      const physStr = physicalCounts[item.id] ?? '';
      const physNum = physStr !== '' ? Number(physStr) : null;
      const variance = physNum !== null && !Number.isNaN(physNum) ? physNum - closing : null;
      return { item, isUtility, opening, inward, outward, closing, physStr, variance, countedBy: '' };
    });
  }

  function downloadMonthlyCsv() {
    const rows = buildMonthlyRows();
    const esc = (v: string | number) => {
      const s = String(v ?? '');
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const header = ['SKU', 'Item Name', 'Category', 'Unit', 'Opening Stock', 'Inward (+)', 'Despatch / Outward (-)', 'Closing (Book) Stock', 'Physical Stock', 'Variance'];
    const lines = [
      header.map(esc).join(','),
      ...rows.map((r) => [
        r.item.sku,
        r.item.name,
        ITEM_CATEGORY_LABELS[r.item.category || 'RAW_MATERIAL'] || r.item.category || '',
        r.item.unit,
        r.isUtility ? 'Unlimited' : r.opening.toFixed(3),
        r.isUtility ? '0.000' : r.inward.toFixed(3),
        r.isUtility ? '0.000' : r.outward.toFixed(3),
        r.isUtility ? 'Unlimited' : r.closing.toFixed(3),
        r.physStr,
        r.variance !== null ? r.variance.toFixed(3) : '',
      ].map(esc).join(',')),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Monthly_Stock_Statement_${props.company.code || 'COMPANY'}_${statementMonth}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function printMonthlyStatement() {
    const esc = (v: unknown) => String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
    const rows = buildMonthlyRows();
    const win = window.open('', '_blank', 'width=1024,height=768');
    if (!win) return;
    const bodyRows = rows.map((r, idx) => `
      <tr>
        <td style="text-align:center">${idx + 1}</td>
        <td><strong>${esc(r.item.sku)}</strong></td>
        <td>${esc(r.item.name)}</td>
        <td style="text-align:center">${esc(r.item.unit)}</td>
        <td style="text-align:right">${r.isUtility ? 'Unlimited' : r.opening.toFixed(3)}</td>
        <td style="text-align:right;color:#15803d">${r.isUtility ? '0.000' : '+' + r.inward.toFixed(3)}</td>
        <td style="text-align:right;color:#b91c1c">${r.isUtility ? '0.000' : '-' + r.outward.toFixed(3)}</td>
        <td style="text-align:right;font-weight:700">${r.isUtility ? 'Unlimited' : r.closing.toFixed(3)}</td>
        <td style="text-align:right">${r.physStr ? esc(r.physStr) : '&nbsp;'}</td>
        <td style="text-align:right">${r.variance !== null ? r.variance.toFixed(3) : '&nbsp;'}</td>
      </tr>
    `).join('');
    win.document.write(`<!doctype html><html><head><title>${esc(props.company.name)} — Monthly Stock &amp; Physical Verification Sheet (${esc(statementMonth)})</title>
      <style>
        @page { size: A4 portrait; margin: 10mm; }
        body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; margin: 14px; font-size: 11px; }
        h2 { margin: 0 0 3px; font-size: 16px; font-weight: 800; letter-spacing: -0.01em; }
        .meta { color: #334155; margin-bottom: 10px; font-size: 11px; }
        table { width: 100%; border-collapse: collapse; margin-top: 4px; }
        thead { display: table-header-group; }
        tr { break-inside: avoid; page-break-inside: avoid; }
        th, td { border: 1px solid #334155; padding: 5px 6px; vertical-align: middle; }
        th { background: #e2e8f0; text-align: left; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.02em; }
        .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
        .sigs { display: flex; justify-content: space-between; margin-top: 52px; break-inside: avoid; page-break-inside: avoid; }
        .sig-box { width: 220px; text-align: center; border-top: 1.5px solid #0f172a; padding-top: 6px; font-weight: 700; font-size: 11px; }
        @media print { body { margin: 0; } }
      </style></head><body>
      <h2>${esc(props.company.name)} — Monthly Stock &amp; Physical Verification Sheet</h2>
      <div class="meta">Month: <strong>${esc(statementMonth)}</strong> &nbsp;|&nbsp; Printed: ${esc(new Date().toLocaleString('en-IN'))}</div>
      <table>
        <thead>
          <tr>
            <th style="width:28px;text-align:center">#</th>
            <th style="width:92px">SKU</th>
            <th>ITEM NAME</th>
            <th style="width:42px;text-align:center">UNIT</th>
            <th style="width:62px;text-align:right">OPENING</th>
            <th style="width:68px;text-align:right">INWARD (+)</th>
            <th style="width:72px;text-align:right">OUTWARD (-)</th>
            <th style="width:78px;text-align:right">BOOK CLOSING</th>
            <th style="width:68px;text-align:right">PHYSICAL</th>
            <th style="width:64px;text-align:right">VARIANCE</th>
          </tr>
        </thead>
        <tbody>${bodyRows}</tbody>
      </table>
      <div class="sigs">
        <div class="sig-box">Store Keeper / Verified By</div>
        <div class="sig-box">Authorized Signatory</div>
      </div>
      <script>window.onload = () => { window.print(); };</script>
      </body></html>`);
    win.document.close();
  }
  const [trfForm, setTrfForm] = useState({
    from_cost_centre: props.staffLocked ? props.company.default_cost_centre || 'FACTORY' : 'FACTORY',
    to_cost_centre: 'TRADING',
    lot_id: '',
    quantity: '',
    date: today(),
    narration: '',
  });
  const features: CompanyFeatures = props.company.features || {
    packing_details: true,
    qc_and_month_color: true,
    sub_lot_pieces: false,
    a4_stickers: true,
    default_stickers_per_page: 6,
  };
  const [stickerModalLot, setStickerModalLot] = useState<Lot | null | 'OPEN'>(null);
  const [showBarcodeModal, setShowBarcodeModal] = useState(false);
  const [piecesModalLot, setPiecesModalLot] = useState<Lot | null>(null);
  const [lotPieces, setLotPieces] = useState<LotPieceRecord[]>([]);
  const [piecesLoading, setPiecesLoading] = useState(false);
  const [genPackCount, setGenPackCount] = useState('');
  const [genQtyPerPack, setGenQtyPerPack] = useState('');
  const [genLooseQty, setGenLooseQty] = useState('');
  const [editingLot, setEditingLot] = useState<Lot | null>(null);
  const [editLotForm, setEditLotForm] = useState({
    work_type: '', lot_category: '', qc_status: 'OK',
    pack_type: '', qty_per_pack: '', pack_count: '', loose_qty: '', packing_text: '',
    rack_location: '', supplier_name: '', bill_ref: '', batch_specs: '', notes: '',
  });
  const [lotForm, setLotForm] = useState({
    item_id: '', lot_number: '', received_date: today(), quantity: '', unit_cost: '', batch_specs: '',
    work_type: 'TD', lot_category: 'TDR', qc_status: 'OK',
    pack_type: '', qty_per_pack: '', pack_count: '', loose_qty: '', packing_text: '',
    rack_location: '', supplier_name: '', bill_ref: '', notes: '',
  });
  const [selectedItemFilter, setSelectedItemFilter] = useState('');
  const [selectedLotFilter, setSelectedLotFilter] = useState('');
  const [searchItem, setSearchItem] = useState('');
  const [busy, setBusy] = useState(false);
  const [idemKey, setIdemKey] = useState(() => newIdemKey());
  const fmt = money(props.company.currency);

  const refresh = async (lotFilter = selectedLotFilter, itemFilter = selectedItemFilter) => {
    const [itemRows, lotRows, partyRows] = await Promise.all([
      request<Item[]>(`/companies/${props.company.id}/items/`),
      request<Lot[]>(`/companies/${props.company.id}/lots/`),
      request<Party[]>(`/companies/${props.company.id}/parties/?type=SUPPLIER`).catch(() => [] as Party[]),
    ]);
    setItems(itemRows);
    setLots(lotRows);
    setSuppliers(partyRows || []);
    if (props.module === 'stock_ledger') {
      const params = new URLSearchParams();
      if (lotFilter) params.set('lot', lotFilter);
      else if (itemFilter) params.set('item', itemFilter);
      const q = params.toString() ? `?${params.toString()}` : '';
      setMovements(await request<Record<string, string>[]>(`/companies/${props.company.id}/stock-movements/${q}`));
    }
  };
  useEffect(() => {
    void refresh(selectedLotFilter, selectedItemFilter).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Could not load inventory.'));
  }, [props.company.id, props.module, selectedLotFilter, selectedItemFilter]);

  const nextSkuForCategory = (cat: string) => {
    const prefixMap: Record<string, string> = {
      RAW_MATERIAL: 'RM',
      FINISHED_GOODS: 'FG',
      PACKAGING: 'PKG',
      CONSUMABLES: 'CON',
      UTILITY: 'UTL',
    };
    const prefix = prefixMap[cat] || 'ITM';
    const re = new RegExp(`^${prefix}-(\\d+)$`, 'i');
    let maxNum = 0;
    for (const it of items) {
      const m = re.exec(String(it.sku || '').trim());
      if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
    }
    return `${prefix}-${String(maxNum + 1).padStart(3, '0')}`;
  };

  const openNewItemModal = () => {
    setEditingItemId(null);
    setModalError('');
    const base = emptyItemForm();
    setItemForm({ ...base, sku: nextSkuForCategory(base.category) });
    setShowItemModal(true);
  };

  const openEditItemModal = (item: Item) => {
    setEditingItemId(item.id);
    setModalError('');
    setItemForm({
      sku: item.sku || '',
      name: item.name || '',
      category: item.category || 'RAW_MATERIAL',
      unit: item.unit || 'pcs',
      hsn_code: item.hsn_code || '',
      gst_rate: item.gst_rate ?? '18.00',
      alt_unit: item.alt_unit || '',
      alt_unit_factor: item.alt_unit_factor ?? '1',
      purchase_rate: item.purchase_rate ?? '0.00',
      selling_rate: item.selling_rate ?? '0.00',
      batch_specs: item.batch_specs || '',
    });
    setShowItemModal(true);
  };

  const submitItem = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setModalError('');
    try {
      if (editingItemId) {
        await request(`/companies/${props.company.id}/stock-items/${editingItemId}/`, {
          method: 'PATCH',
          body: JSON.stringify(itemForm),
        });
        props.onMessage('Stock item updated.');
      } else {
        await request(`/companies/${props.company.id}/stock-items/`, {
          method: 'POST',
          body: JSON.stringify(itemForm),
        });
        props.onMessage('Stock item created.');
      }
      setShowItemModal(false);
      await refresh();
    } catch (reason) {
      setModalError(reason instanceof Error ? reason.message : 'Could not save stock item.');
    } finally {
      setBusy(false);
    }
  };

  const submitTransfer = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setModalError('');
    try {
      const res = await request<{ number: string; dest_lot: string }>(`/companies/${props.company.id}/stock-transfers/`, {
        method: 'POST',
        headers: { 'Idempotency-Key': idemKey },
        body: JSON.stringify({
          ...trfForm,
          lot_id: Number(trfForm.lot_id),
        }),
      });
      setIdemKey(newIdemKey());
      setShowTransferModal(false);
      await Promise.all([refresh(), props.onRefresh()]);
      props.onMessage(`Stock transfer ${res.number} recorded (destination lot ${res.dest_lot}).`);
    } catch (reason) {
      setModalError(reason instanceof Error ? reason.message : 'Could not transfer stock.');
    } finally {
      setBusy(false);
    }
  };
  const openPiecesModal = async (lot: Lot) => {
    setPiecesModalLot(lot);
    setModalError('');
    setGenPackCount(lot.pack_count !== undefined && lot.pack_count !== '' ? String(lot.pack_count) : '');
    setGenQtyPerPack(lot.qty_per_pack ? String(lot.qty_per_pack) : '');
    setGenLooseQty(lot.loose_qty ? String(lot.loose_qty) : '');
    setPiecesLoading(true);
    try {
      const rows = await request<LotPieceRecord[]>(`/companies/${props.company.id}/lots/${lot.id}/pieces/`);
      setLotPieces(rows);
    } catch (r) {
      setModalError(r instanceof Error ? r.message : 'Could not load sub-lot pieces.');
    } finally {
      setPiecesLoading(false);
    }
  };
  const generateLotPieces = async (e: FormEvent) => {
    e.preventDefault();
    if (!piecesModalLot) return;
    setBusy(true);
    setModalError('');
    try {
      const res = await request<{ created: number; total: number }>(`/companies/${props.company.id}/lots/${piecesModalLot.id}/pieces/`, {
        method: 'POST',
        body: JSON.stringify({
          mode: 'generate',
          pack_count: genPackCount || undefined,
          qty_per_pack: genQtyPerPack || undefined,
          loose_qty: genLooseQty || undefined,
        }),
      });
      const rows = await request<LotPieceRecord[]>(`/companies/${props.company.id}/lots/${piecesModalLot.id}/pieces/`);
      setLotPieces(rows);
      await refresh();
      props.onMessage(`Generated ${res.created} sub-lot piece(s) for ${piecesModalLot.lot_number} (total ${res.total}).`);
    } catch (r) {
      setModalError(r instanceof Error ? r.message : 'Could not generate pieces.');
    } finally {
      setBusy(false);
    }
  };
  const openEditLotModal = (lot: Lot) => {
    setModalError('');
    setEditingLot(lot);
    setEditLotForm({
      work_type: lot.work_type || '',
      lot_category: lot.lot_category || '',
      qc_status: lot.qc_status || 'OK',
      pack_type: lot.pack_type || '',
      qty_per_pack: lot.qty_per_pack || '',
      pack_count: lot.pack_count !== undefined && lot.pack_count !== '' ? String(lot.pack_count) : '',
      loose_qty: lot.loose_qty || '',
      packing_text: lot.packing_text || '',
      rack_location: lot.rack_location || '',
      supplier_name: lot.supplier_name || '',
      bill_ref: lot.bill_ref || '',
      batch_specs: lot.batch_specs || '',
      notes: lot.notes || '',
    });
  };
  const submitEditLot = async (event: FormEvent) => {
    event.preventDefault();
    if (!editingLot) return;
    setBusy(true);
    setModalError('');
    try {
      await request(`/companies/${props.company.id}/lots/${editingLot.id}/`, {
        method: 'PATCH',
        body: JSON.stringify(editLotForm),
      });
      setEditingLot(null);
      await refresh();
      props.onMessage(`Lot ${editingLot.lot_number} warehouse/packing details updated.`);
    } catch (reason) {
      setModalError(reason instanceof Error ? reason.message : 'Could not update lot details.');
    } finally {
      setBusy(false);
    }
  };
  const updateLotPackCalc = (patch: Partial<typeof lotForm>) => {
    setLotForm((prev) => {
      const next = { ...prev, ...patch };
      const qpp = Number(next.qty_per_pack || 0);
      const cnt = Number(next.pack_count || 0);
      const loose = Number(next.loose_qty || 0);
      if ((qpp > 0 && cnt > 0) || loose > 0) {
        const calc = qpp * cnt + loose;
        if (calc > 0) next.quantity = Number(calc.toFixed(3)).toString();
      }
      return next;
    });
  };
  const submitLot = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await request<{ number: string }>(`/companies/${props.company.id}/lots/`, {
        method: 'POST',
        headers: { 'Idempotency-Key': idemKey },
        body: JSON.stringify({
          ...lotForm,
          cost_centre: props.staffLocked ? props.company.default_cost_centre : props.costCentre === 'ALL' ? 'FACTORY' : props.costCentre,
        }),
      });
      setIdemKey(newIdemKey());
      setLotForm({
        item_id: '', lot_number: '', received_date: today(), quantity: '', unit_cost: '', batch_specs: '',
        work_type: lotForm.work_type, lot_category: lotForm.lot_category, qc_status: 'OK',
        pack_type: '', qty_per_pack: '', pack_count: '', loose_qty: '', packing_text: '',
        rack_location: '', supplier_name: '', bill_ref: '', notes: '',
      });
      await refresh();
      await props.onRefresh();
      props.onMessage(`Stock receipt saved as ${result.number}; quantity becomes available after approval.`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not create stock receipt.'); }
    finally { setBusy(false); }
  };

  const totalValuation = lots.reduce((sum, lot) => sum + Number(lot.available_quantity || 0) * Number(lot.unit_cost || 0), 0);
  const lowStockCount = items.filter((it) => it.category !== 'UTILITY' && Number(it.available_stock || 0) <= 5).length;
  const filteredItemsList = items.filter((it) => {
    const q = searchItem.trim().toLowerCase();
    return !q || `${it.sku} ${it.name} ${it.category || ''} ${it.hsn_code || ''} ${it.batch_specs}`.toLowerCase().includes(q);
  });
  const activeLots = lots.filter((lot) => Number(lot.available_quantity || 0) > 0);
  const activeLotsByItem = activeLots.reduce<Map<number, Lot[]>>((map, lt) => {
    const list = map.get(lt.item_id) || [];
    list.push(lt);
    map.set(lt.item_id, list);
    return map;
  }, new Map());
  const multiLotItems = items.filter((it) => (activeLotsByItem.get(it.id)?.length || 0) > 1);
  const visibleLedgerLots = lots.filter((lt) => !selectedItemFilter || lt.item_id === Number(selectedItemFilter));

  return <section className="panel">
    <div className="panel-heading">
      <div>
        <h3>{props.module === 'stock_ledger' ? 'Lot-wise stock movement ledger' : 'Stock Items & FIFO Inventory Master'}</h3>
        <p>FIFO lots stay separate; stock changes only when the associated balanced voucher is approved.</p>
      </div>
      {props.module === 'stock' ? (
        <div className="button-row">
          <button
            type="button"
            className="button primary"
            style={{ background: '#0369a1', borderColor: '#0369a1' }}
            onClick={() => setShowInwardGrn(true)}
          >
            <Plus size={15} /> Inward / GRN (No Rates)
          </button>
          <button
            type="button"
            className={showReceiveLot ? 'button primary' : 'button secondary'}
            onClick={() => setShowReceiveLot((v) => !v)}
          >
            <Plus size={15} /> {showReceiveLot ? 'Hide Receive Lot' : 'Receive FIFO Lot'}
          </button>
          <button
            type="button"
            className={showLotsRegister ? 'button primary' : 'button secondary'}
            onClick={() => setShowLotsRegister((v) => !v)}
          >
            <Layers size={15} /> FIFO Lots ({lots.length})
          </button>
          {features.a4_stickers && lots.length > 0 && (
            <button
              type="button"
              className="button secondary"
              onClick={() => setStickerModalLot('OPEN')}
            >
              <Printer size={15} /> A4 Stickers
            </button>
          )}
          <button
            type="button"
            className="button secondary"
            title="Scan Lot Sticker Barcode / QR or search by SKU"
            onClick={() => setShowBarcodeModal(true)}
          >
            <QrCode size={15} /> Scan Barcode
          </button>
          {props.costCentres.length > 1 && (
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                setModalError('');
                const fromDef = props.staffLocked ? (props.company.default_cost_centre || props.costCentres[0].code) : (props.costCentre === 'ALL' ? (props.costCentres.find((c) => c.code === 'FACTORY')?.code || props.costCentres[0].code) : props.costCentre);
                const toDef = props.costCentres.find((c) => c.code !== fromDef)?.code || props.costCentres[0].code;
                setTrfForm({
                  from_cost_centre: fromDef,
                  to_cost_centre: toDef,
                  lot_id: activeLots[0] ? String(activeLots[0].id) : '',
                  quantity: '',
                  date: today(),
                  narration: '',
                });
                setShowTransferModal(true);
              }}
            >
              <ArrowLeftRight size={15} /> Transfer Stock (Unit to Unit)
            </button>
          )}
          <button type="button" className="button primary" onClick={openNewItemModal}>
            <Plus size={15} /> + New Item
          </button>
        </div>
      ) : (
        <span className="draft-badge">LOT-WISE</span>
      )}
    </div>
    {error && <div className="error-box">{error}</div>}
    {props.module === 'stock' && showReceiveLot && (
      <form className="form-grid" style={{ marginBottom: '16px', padding: '14px', border: '1px solid #cbd5e1', borderRadius: '10px', background: '#f8fafc' }} onSubmit={(event) => void submitLot(event)}>
        <h4 className="form-wide" style={{ margin: 0 }}>Receive a New, Distinct FIFO Lot (Opening / Manual Stock)</h4>
        <label>Item<select required value={lotForm.item_id} onChange={(event) => setLotForm({ ...lotForm, item_id: event.target.value })}><option value="">Select item</option>{items.map((item) => <option key={item.id} value={item.id}>{item.sku} · {item.name} ({item.unit})</option>)}</select></label>
        <label>Work Type<select value={lotForm.work_type} onChange={(event) => setLotForm({ ...lotForm, work_type: event.target.value })}>{WORK_TYPE_OPTIONS.map((w) => <option key={w.value} value={w.value}>{w.label}</option>)}</select></label>
        <label>Lot Category<select value={lotForm.lot_category} onChange={(event) => setLotForm({ ...lotForm, lot_category: event.target.value })}>{LOT_CATEGORY_OPTIONS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></label>
        <label>Lot number<input required value={lotForm.lot_number} onChange={(event) => setLotForm({ ...lotForm, lot_number: event.target.value })} /></label>
        <label>Received date<input type="date" required value={lotForm.received_date} onChange={(event) => setLotForm({ ...lotForm, received_date: event.target.value })} /></label>
        {features.packing_details && <>
          <label>Pack Type<select value={lotForm.pack_type} onChange={(event) => updateLotPackCalc({ pack_type: event.target.value })}><option value="">— Optional —</option>{PACK_TYPE_OPTIONS.map((p) => <option key={p} value={p}>{p}</option>)}</select></label>
          <label>Qty per 1 Pack<input type="number" min="0" step="0.001" placeholder="e.g. 100 or 5000" value={lotForm.qty_per_pack} onChange={(event) => updateLotPackCalc({ qty_per_pack: event.target.value })} /></label>
          <label>Full Packs<input type="number" min="0" step="1" placeholder="e.g. 10" value={lotForm.pack_count} onChange={(event) => updateLotPackCalc({ pack_count: event.target.value })} /></label>
          <label>Loose Qty<input type="number" min="0" step="0.001" placeholder="e.g. 25" value={lotForm.loose_qty} onChange={(event) => updateLotPackCalc({ loose_qty: event.target.value })} /></label>
        </>}
        <label>Total Quantity<input type="number" min="0.001" step="0.001" required placeholder="Auto-calculates or type" value={lotForm.quantity} onChange={(event) => setLotForm({ ...lotForm, quantity: event.target.value })} /></label>
        <label>Unit cost ({props.company.currency})<input type="number" min="0.0001" step="0.0001" required value={lotForm.unit_cost} onChange={(event) => setLotForm({ ...lotForm, unit_cost: event.target.value })} /></label>
        {features.packing_details && <>
          <label>Rack / Bin Location<input placeholder="e.g. A-01" value={lotForm.rack_location} onChange={(event) => setLotForm({ ...lotForm, rack_location: event.target.value })} /></label>
          <label>Sticker Packing Text (auto if blank)<input placeholder="e.g. 1 Roll = 100 Mtr | 10 Roll" value={lotForm.packing_text} onChange={(event) => setLotForm({ ...lotForm, packing_text: event.target.value })} /></label>
        </>}
        <label>Supplier / Source<input placeholder="Optional supplier name" value={lotForm.supplier_name} onChange={(event) => setLotForm({ ...lotForm, supplier_name: event.target.value })} /></label>
        <label>Bill / Challan #<input placeholder="e.g. INV-1042" value={lotForm.bill_ref} onChange={(event) => setLotForm({ ...lotForm, bill_ref: event.target.value })} /></label>
        {features.qc_and_month_color && (
          <label>QC Status<select value={lotForm.qc_status} onChange={(event) => setLotForm({ ...lotForm, qc_status: event.target.value })}>{QC_STATUS_OPTIONS.map((q) => <option key={q.value} value={q.value}>{q.label}</option>)}</select></label>
        )}
        <label>Grade / Batch specs<input value={lotForm.batch_specs} onChange={(event) => setLotForm({ ...lotForm, batch_specs: event.target.value })} /></label>
        <label>Remarks / Notes<input placeholder="Optional godown note" value={lotForm.notes} onChange={(event) => setLotForm({ ...lotForm, notes: event.target.value })} /></label>
        <div className="form-actions form-wide"><span>Creates balanced inventory / payable draft · zero GL impact for packing fields</span><button className="button primary" disabled={busy}>Create receipt draft</button></div>
      </form>
    )}
    {props.module === 'stock' && showLotsRegister && lots.length > 0 && (
      <div style={{ marginBottom: '16px', padding: '14px', border: '1px solid #cbd5e1', borderRadius: '10px', background: '#f8fafc' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
          <h4 style={{ margin: 0 }}>FIFO Lots Register ({lots.length})</h4>
          {features.a4_stickers && (
            <button type="button" className="button primary small-button" onClick={() => setStickerModalLot('OPEN')}>
              <Printer size={14} /> Print A4 Stickers (6–18/pg)
            </button>
          )}
        </div>
        <div className="table-scroll">
          <table>
            <thead><tr><th>Item</th><th>Lot No.</th><th>Type</th>{features.packing_details && <th>Packing / Rack</th>}<th>Date</th><th>Available Qty</th><th>Unit Cost</th><th>Lot Value</th><th>Actions</th></tr></thead>
            <tbody>
              {lots.map((lt) => {
                const mColor = features.qc_and_month_color ? getMonthFifoColor(lt.received_date) : null;
                const catMeta = getLotCategoryMeta(lt.lot_category);
                const packStr = features.packing_details ? buildPackSummary(lt) : '';
                return (
                  <tr key={lt.id}>
                    <td>
                      <strong>{lt.item}</strong>
                      <div style={{ fontSize: '11px', color: '#64748b' }}>
                        {lt.sku}{lt.bill_ref ? ` · Ref: ${lt.bill_ref}` : ''}{lt.batch_specs ? ` · ${lt.batch_specs}` : ''}
                      </div>
                      {lt.notes && lt.notes.includes('GRN Approved by') && (
                        <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#15803d', marginTop: '2px' }}>
                          ✓ {lt.notes}
                        </div>
                      )}
                    </td>
                    <td className="mono">
                      {mColor && <span title={`${mColor.name} FIFO Month`} style={{ display: 'inline-block', width: '8px', height: '8px', borderRadius: '2px', background: mColor.hex, marginRight: '6px' }} />}
                      {lt.lot_number}
                    </td>
                    <td>
                      {lt.work_type && <span style={{ fontSize: '11px', fontWeight: 700, marginRight: '4px' }}>{lt.work_type}</span>}
                      {catMeta && <span style={{ fontSize: '10px', fontWeight: 800, padding: '1px 5px', borderRadius: '4px', color: catMeta.color, background: catMeta.bg }}>{catMeta.badge}</span>}
                      {!lt.work_type && !catMeta && '—'}
                    </td>
                    {features.packing_details && (
                      <td style={{ fontSize: '11.5px' }}>
                        {packStr || '—'}
                        {lt.rack_location && <div style={{ color: '#0369a1', fontWeight: 600 }}>Rack: {lt.rack_location}</div>}
                      </td>
                    )}
                    <td>{lt.received_date}</td>
                    <td>{lt.available_quantity} {lt.unit}</td>
                    <td>{lt.unit_cost}</td>
                    <td><strong>{fmt.format(Number(lt.available_quantity) * Number(lt.unit_cost))}</strong></td>
                    <td>
                      <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                        {features.sub_lot_pieces && (
                          <button type="button" className="button secondary small-button" onClick={() => void openPiecesModal(lt)} title="Sub-Lot Pieces (/1, /2, /3)">
                            Pcs{(lt.pieces_total || 0) > 0 ? ` (${lt.pieces_in_stock || 0}/${lt.pieces_total})` : ''}
                          </button>
                        )}
                        <button type="button" className="button secondary small-button" onClick={() => openEditLotModal(lt)} title="Edit packing, rack, QC"><Edit2 size={12} /></button>
                        {features.a4_stickers && (
                          <button type="button" className="button secondary small-button" onClick={() => setStickerModalLot(lt)} title="Queue A4 Sticker"><Printer size={12} /></button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    )}
    {props.module === 'stock' && <>
      <div className="opening-cards" style={{ marginBottom: '16px', marginTop: 0 }}>
        <div><strong>Total SKUs</strong><small style={{ fontSize: '18px', fontWeight: 800, color: '#0f172a' }}>{items.length} Products</small><small>Active Company Catalog</small></div>
        <div><strong>FIFO Inventory Valuation</strong><small style={{ fontSize: '18px', fontWeight: 800, color: '#0284c7' }}>{fmt.format(totalValuation)}</small><small>Exact Lot Sum(Qty × Cost)</small></div>
        <div><strong>Low / Out of Stock Alert</strong><small style={{ fontSize: '18px', fontWeight: 800, color: lowStockCount > 0 ? '#dc2626' : '#15803d' }}>{lowStockCount} Item{lowStockCount === 1 ? '' : 's'}</small><small>{lowStockCount > 0 ? 'Stock ≤ 5 units' : 'All stock levels healthy'}</small></div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
        <h4 style={{ margin: 0 }}>Stock Items Master ({filteredItemsList.length})</h4>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button type="button" className="button secondary small-button" onClick={() => void openMonthlyStatement()}>
            Monthly Stock Statement (Print / CSV)
          </button>
          <div className="audit-search-wrap" style={{ minWidth: '260px' }}>
            <Search size={14} />
            <input
              type="search"
              className="audit-search-input"
              placeholder="Search Code, Item Name, HSN..."
              value={searchItem}
              onChange={(e) => setSearchItem(e.target.value)}
            />
          </div>
        </div>
      </div>

      {filteredItemsList.length === 0 ? <PanelEmpty text={items.length === 0 ? 'No stock items yet. Click + New Item to add one.' : 'No stock items match your search.'} /> : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Item Name</th>
                <th>Category</th>
                <th>Rate (Cost / Sell)</th>
                <th>Current Stock</th>
                <th>Stock Value ({props.company.currency})</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredItemsList.map((item) => {
                const avail = Number(item.available_stock || 0);
                const factor = Number(item.alt_unit_factor || 1);
                const itemVal = Number(item.stock_value || 0);
                const isUtility = item.category === 'UTILITY';
                return (
                  <tr key={item.id}>
                    <td className="mono">{item.sku}</td>
                    <td>
                      <strong>{item.name}</strong>
                      {isUtility ? (
                        <div className="muted" style={{ fontSize: '12px' }}>Free / Utility</div>
                      ) : (item.hsn_code || item.gst_rate) ? (
                        <div className="muted" style={{ fontSize: '12px' }}>
                          {item.hsn_code ? `HSN: ${item.hsn_code} · ` : ''}GST {item.gst_rate || '18'}%{item.batch_specs ? ` · ${item.batch_specs}` : ''}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      <span className="status info">
                        {isUtility ? 'Free / Utility' : (ITEM_CATEGORY_LABELS[item.category || 'RAW_MATERIAL'] || item.category || 'Raw Material')}
                      </span>
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {isUtility ? (
                        <span>{fmt.format(0)} / {item.unit}</span>
                      ) : (
                        <>{fmt.format(Number(item.purchase_rate || 0))} / <strong>{fmt.format(Number(item.selling_rate || 0))}</strong></>
                      )}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {isUtility ? (
                        <strong style={{ color: '#0f172a' }}>Unlimited ({item.unit})</strong>
                      ) : (
                        <>
                          <strong style={{ color: avail <= 5 ? '#dc2626' : '#0f172a' }}>
                            {avail.toFixed(3)} {item.unit}
                          </strong>
                          {item.alt_unit && factor > 0 && (
                            <span className="count-chip" style={{ marginLeft: '6px', padding: '2px 7px', fontSize: '11px' }}>
                              {(avail * factor).toFixed(2)} {item.alt_unit}
                            </span>
                          )}
                        </>
                      )}
                    </td>
                    <td style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{fmt.format(isUtility ? 0 : itemVal)}</td>
                    <td>
                      <div className="button-row" style={{ flexWrap: 'nowrap' }}>
                        <button type="button" className="button secondary small-button" onClick={() => setLotsModalItem(item)}>
                          <Layers size={13} /> Lots
                        </button>
                        <button type="button" className="button secondary small-button" onClick={() => openEditItemModal(item)}>
                          <Edit2 size={13} /> Edit
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {showMonthlyStatement && (
        <div className="modal-backdrop" onClick={() => setShowMonthlyStatement(false)}>
          <div
            className="modal-card"
            style={{
              maxWidth: '1120px',
              width: '96vw',
              maxHeight: '88vh',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', marginBottom: '12px', flexShrink: 0 }}>
              <div>
                <p className="eyebrow" style={{ marginBottom: '2px' }}>MONTHLY PHYSICAL STOCK VERIFICATION</p>
                <h3 style={{ margin: 0 }}>Monthly Stock Statement · {statementMonth}</h3>
              </div>
              <button
                type="button"
                className="button secondary small-button"
                aria-label="Close"
                style={{ padding: '6px 8px', flexShrink: 0 }}
                onClick={() => setShowMonthlyStatement(false)}
              >
                <X size={16} />
              </button>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '12px', flexShrink: 0 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'max-content 34px 34px 175px', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontWeight: 600, whiteSpace: 'nowrap', fontSize: '13px', paddingRight: '4px' }}>Select Month:</span>
                <button
                  type="button"
                  className="button secondary small-button"
                  title="Previous Month"
                  style={{ width: '34px', height: '34px', minHeight: '34px', padding: 0, display: 'grid', placeItems: 'center' }}
                  onClick={() => {
                    const [yy, mm] = (statementMonth || '2027-01').split('-').map(Number);
                    const prev = new Date(yy, (mm || 1) - 2, 1);
                    const nextVal = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
                    setStatementMonth(nextVal);
                    void openMonthlyStatement(nextVal);
                  }}
                >
                  ◀
                </button>
                <button
                  type="button"
                  className="button secondary small-button"
                  title="Next Month"
                  style={{ width: '34px', height: '34px', minHeight: '34px', padding: 0, display: 'grid', placeItems: 'center' }}
                  onClick={() => {
                    const [yy, mm] = (statementMonth || '2027-01').split('-').map(Number);
                    const next = new Date(yy, mm || 1, 1);
                    const nextVal = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`;
                    setStatementMonth(nextVal);
                    void openMonthlyStatement(nextVal);
                  }}
                >
                  ▶
                </button>
                <input
                  type="month"
                  value={statementMonth}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) return;
                    setStatementMonth(val);
                    void openMonthlyStatement(val);
                  }}
                  style={{ height: '34px', minHeight: '34px', margin: 0 }}
                />
              </div>
              <div className="button-row" style={{ margin: 0 }}>
                <button type="button" className="button primary small-button" onClick={() => void saveMonthlyCounts()} disabled={statementLoading || statementSaving}>
                  {statementSaving ? 'Saving…' : 'Save Physical Counts (DB)'}
                </button>
                <button type="button" className="button secondary small-button" onClick={() => void openMonthlyStatement(statementMonth)} disabled={statementLoading}>
                  {statementLoading ? 'Loading…' : 'Refresh'}
                </button>
                <button type="button" className="button secondary small-button" onClick={downloadMonthlyCsv} disabled={statementLoading}>
                  Download CSV (Excel)
                </button>
                <button type="button" className="button small-button" onClick={printMonthlyStatement} disabled={statementLoading}>
                  <Printer size={14} /> Print A4 Statement
                </button>
              </div>
            </div>
            {statementError && (
              <div className="error-banner" style={{ marginBottom: '10px', flexShrink: 0 }}>{statementError}</div>
            )}
            <div className="table-scroll" style={{ flex: 1, minHeight: 0, overflow: 'auto', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
              <table>
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Item Name</th>
                    <th>Unit</th>
                    <th style={{ textAlign: 'right' }}>Opening</th>
                    <th style={{ textAlign: 'right' }}>Inward (+)</th>
                    <th style={{ textAlign: 'right' }}>Despatch (-)</th>
                    <th style={{ textAlign: 'right' }}>Book Closing</th>
                    <th style={{ textAlign: 'right' }}>Physical Stock</th>
                    <th style={{ textAlign: 'right' }}>Variance</th>
                  </tr>
                </thead>
                <tbody>
                  {statementLoading ? (
                    <tr><td colSpan={9} style={{ textAlign: 'center', padding: '24px', color: '#475569' }}>Loading monthly stock movements…</td></tr>
                  ) : buildMonthlyRows().map(({ item, isUtility, opening, inward, outward, closing, physStr, variance }) => (
                    <tr key={item.id}>
                      <td className="mono">{item.sku}</td>
                      <td><strong>{item.name}</strong></td>
                      <td>{item.unit}</td>
                      <td style={{ textAlign: 'right' }}>{isUtility ? 'Unlimited' : opening.toFixed(3)}</td>
                      <td style={{ textAlign: 'right', color: '#15803d', fontWeight: 600 }}>{isUtility ? '0.000' : `+${inward.toFixed(3)}`}</td>
                      <td style={{ textAlign: 'right', color: '#b91c1c', fontWeight: 600 }}>{isUtility ? '0.000' : `-${outward.toFixed(3)}`}</td>
                      <td style={{ textAlign: 'right', fontWeight: 700 }}>{isUtility ? 'Unlimited' : closing.toFixed(3)}</td>
                      <td style={{ textAlign: 'right' }}>
                        {isUtility ? '—' : (
                          <input
                            type="number"
                            step="0.001"
                            placeholder="Count"
                            value={physStr}
                            onChange={(e) => setPhysicalCounts({ ...physicalCounts, [item.id]: e.target.value })}
                            style={{ width: '100px', textAlign: 'right', padding: '4px 6px' }}
                          />
                        )}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 700, color: variance === null ? '#64748b' : variance === 0 ? '#15803d' : '#dc2626' }}>
                        {variance === null ? '—' : (variance > 0 ? `+${variance.toFixed(3)}` : variance.toFixed(3))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '12px', flexShrink: 0, gap: '12px' }}>
              <small style={{ color: '#475569' }}>
                Saved permanently in PostgreSQL &amp; included in Backup/Restore · Month <strong>{statementMonth}</strong>
              </small>
              <button type="button" className="button secondary" onClick={() => setShowMonthlyStatement(false)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </>}
    {props.module === 'stock_ledger' && (
      <>
        <div className="form-grid" style={{ marginBottom: '12px' }}>
          <label>
            Filter by Item (Multi-Lot Indicator)
            <select
              value={selectedItemFilter}
              onChange={(event) => {
                setSelectedItemFilter(event.target.value);
                setSelectedLotFilter('');
              }}
            >
              <option value="">All Stock Items ({items.length})</option>
              {items.map((it) => {
                const count = activeLotsByItem.get(it.id)?.length || 0;
                const totalLotsForItem = lots.filter((l) => l.item_id === it.id).length;
                return (
                  <option key={it.id} value={it.id}>
                    {it.sku} · {it.name} {count > 1 ? `(${count} Active Lots — FIFO Oldest 1st)` : totalLotsForItem > 0 ? `(${count} active / ${totalLotsForItem} total)` : '(No lots)'}
                  </option>
                );
              })}
            </select>
          </label>
          <label>
            Filter by FIFO Lot (Oldest Listed First)
            <select value={selectedLotFilter} onChange={(event) => setSelectedLotFilter(event.target.value)}>
              <option value="">
                {selectedItemFilter
                  ? `All Lots for Selected Item (${visibleLedgerLots.length})`
                  : `All Lots (${lots.length})`}
              </option>
              {visibleLedgerLots.map((lot) => {
                const itemActiveList = activeLotsByItem.get(lot.item_id) || [];
                const fifoRank = itemActiveList.findIndex((x) => x.id === lot.id);
                const fifoTag = itemActiveList.length > 1 && fifoRank === 0
                  ? ' [OLDEST — DELIVER 1st]'
                  : itemActiveList.length > 1 && fifoRank > 0
                    ? ` [FIFO #${fifoRank + 1}]`
                    : '';
                return (
                  <option key={lot.id} value={lot.id}>
                    {lot.lot_number} · {lot.item} · {lot.received_date} ({lot.available_quantity} {lot.unit}){fifoTag}
                  </option>
                );
              })}
            </select>
          </label>
        </div>

        {(selectedItemFilter ? activeLotsByItem.get(Number(selectedItemFilter)) || [] : []).length > 1 && (
          <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '10px', padding: '10px 14px', marginBottom: '12px' }}>
            <div style={{ fontSize: '13px', fontWeight: 800, color: '#92400e', marginBottom: '6px' }}>
              Multiple Active Lots Detected — Deliver Oldest Lot First (FIFO Dispatch Order):
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {(activeLotsByItem.get(Number(selectedItemFilter)) || []).map((lt, rank) => (
                <button
                  key={lt.id}
                  type="button"
                  onClick={() => setSelectedLotFilter(String(lt.id))}
                  style={{
                    padding: '5px 10px',
                    borderRadius: '8px',
                    border: rank === 0 ? '1px solid #d97706' : '1px solid #cbd5e1',
                    background: String(lt.id) === selectedLotFilter ? '#0f172a' : rank === 0 ? '#fef3c7' : '#fff',
                    color: String(lt.id) === selectedLotFilter ? '#fff' : '#0f172a',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  #{rank + 1} {rank === 0 ? 'OLDEST (Deliver 1st): ' : ''}{lt.lot_number} ({lt.received_date} · {lt.available_quantity} {lt.unit})
                </button>
              ))}
            </div>
          </div>
        )}

        {!selectedItemFilter && multiLotItems.length > 0 && (
          <div style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: '10px', padding: '10px 14px', marginBottom: '12px' }}>
            <div style={{ fontSize: '13px', fontWeight: 800, color: '#0369a1', marginBottom: '6px' }}>
              Items with Multiple Lots ({multiLotItems.length}) — Click to inspect Oldest Lot First:
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {multiLotItems.map((it) => {
                const itLots = activeLotsByItem.get(it.id) || [];
                const oldest = itLots[0];
                return (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => {
                      setSelectedItemFilter(String(it.id));
                      setSelectedLotFilter('');
                    }}
                    style={{
                      padding: '5px 10px',
                      borderRadius: '8px',
                      border: '1px solid #bae6fd',
                      background: '#fff',
                      color: '#0f172a',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {it.sku} · {it.name} ({itLots.length} lots) → Deliver <span className="mono">{oldest.lot_number}</span> 1st ({oldest.received_date})
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {movements.length === 0 ? <PanelEmpty text="No approved stock movements yet." /> : <div className="table-scroll"><table><thead><tr><th><button type="button" onClick={() => setMovementDateAsc((v) => !v)} style={{ background: 'transparent', border: 'none', padding: 0, font: 'inherit', fontWeight: 700, color: 'inherit', cursor: 'pointer' }} title="Click to reverse date order">DATE {movementDateAsc ? '▴' : '▾'}</button></th><th>Item</th><th>Lot No.</th><th>Voucher</th><th>Cost Centre</th><th>In (+)</th><th>Out (-)</th><th>Balance</th></tr></thead><tbody>
          {(movementDateAsc ? movements : [...movements].reverse()).map((row, index) => <tr key={`${row.id}-${index}`}><td>{row.date}</td><td>{row.item}</td><td className="mono">{row.lot}</td><td className="mono">{row.voucher}</td><td>{row.cost_centre}</td><td style={{ color: Number(row.quantity_in) > 0 ? '#15803d' : undefined, fontWeight: 700 }}>{Number(row.quantity_in) > 0 ? `+${row.quantity_in}` : '—'}</td><td style={{ color: Number(row.quantity_out) > 0 ? '#dc2626' : undefined, fontWeight: 700 }}>{Number(row.quantity_out) > 0 ? `-${row.quantity_out}` : '—'}</td><td style={{ fontWeight: 800 }}>{row.balance}</td></tr>)}
        </tbody></table></div>}
      </>
    )}
    {props.module === 'stock' && lots.length > 0 && (
      <div style={{ marginTop: '18px' }}>
        <h4>FIFO Lots Register ({lots.length})</h4>
        <div className="table-scroll">
          <table>
            <thead><tr><th>Item</th><th>Lot No.</th><th>Date</th><th>Available Qty</th><th>Unit Cost</th><th>Lot Value</th><th>Batch Specs</th></tr></thead>
            <tbody>{lots.map((lot) => <tr key={lot.id}><td>{lot.item} ({lot.sku})</td><td className="mono">{lot.lot_number}</td><td>{lot.received_date}</td><td>{lot.available_quantity} {lot.unit}</td><td>{lot.unit_cost}</td><td><strong>{fmt.format(Number(lot.available_quantity || 0) * Number(lot.unit_cost || 0))}</strong></td><td>{lot.batch_specs || '—'}</td></tr>)}</tbody>
          </table>
        </div>
      </div>
    )}

    {showItemModal && (
      <div
        className="modal-backdrop"
        style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', overflowY: 'auto' }}
        onClick={() => setShowItemModal(false)}
      >
        <section className="modal-card" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
          <div className="dialog-heading">
            <div>
              <p className="eyebrow">STOCK ITEM MASTER</p>
              <h2 style={{ margin: 0 }}>{editingItemId ? `Edit Item · ${itemForm.sku}` : 'New Stock Item'}</h2>
            </div>
            <button type="button" className="icon-button" aria-label="Close item modal" onClick={() => setShowItemModal(false)}>
              <X size={16} />
            </button>
          </div>
          {modalError && <div className="error-box" style={{ marginBottom: '12px' }}>{modalError}</div>}
          <form className="form-grid" onSubmit={(event) => void submitItem(event)}>
            <label>
              SKU Code *
              <input required value={itemForm.sku} onChange={(event) => setItemForm({ ...itemForm, sku: event.target.value })} placeholder="e.g. RM-101" />
            </label>
            <label>
              Item Name *
              <input required value={itemForm.name} onChange={(event) => setItemForm({ ...itemForm, name: event.target.value })} placeholder="e.g. Stainless Steel Coil" />
            </label>
            <label>
              Category
              <select
                value={itemForm.category}
                onChange={(event) => {
                  const nextCat = event.target.value;
                  const currentSku = itemForm.sku.trim();
                  const isAutoSku = !currentSku || /^(RM|FG|PKG|CON|UTL|ITM)-\d+$/i.test(currentSku);
                  setItemForm({
                    ...itemForm,
                    category: nextCat,
                    sku: (!editingItemId || isAutoSku) ? nextSkuForCategory(nextCat) : itemForm.sku,
                  });
                }}
              >
                {ITEM_CATEGORY_OPTIONS.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
              </select>
            </label>
            <label>
              Primary Unit *
              <select
                required
                value={itemForm.unit}
                onChange={(event) => {
                  const val = event.target.value;
                  if (val === '__CUSTOM__') {
                    const custom = window.prompt('Enter custom Primary Unit (e.g., Bundle, Crate, Pair):');
                    if (custom && custom.trim()) {
                      setItemForm({ ...itemForm, unit: custom.trim() });
                    }
                    return;
                  }
                  setItemForm({ ...itemForm, unit: val });
                }}
              >
                {['Nos', 'Pcs', 'Kg', 'Ltr', 'Mtr', 'Gm', 'Ton', 'Bag', 'Box', 'Loose', 'Barrel', 'Tin', 'Bunch', 'Roll', 'Sheet', 'Coil', 'Drum'].map((u) => (
                  <option key={u} value={u}>{u}</option>
                ))}
                {itemForm.unit && !['Nos', 'Pcs', 'Kg', 'Ltr', 'Mtr', 'Gm', 'Ton', 'Bag', 'Box', 'Loose', 'Barrel', 'Tin', 'Bunch', 'Roll', 'Sheet', 'Coil', 'Drum'].includes(itemForm.unit) && (
                  <option value={itemForm.unit}>{itemForm.unit}</option>
                )}
                <option value="__CUSTOM__">+ Custom Unit...</option>
              </select>
            </label>
            <label>
              HSN / SAC Code
              <input value={itemForm.hsn_code} onChange={(event) => setItemForm({ ...itemForm, hsn_code: event.target.value })} placeholder="e.g. 72141000 (4, 6 or 8 digits)" />
              <small className="muted" style={{ fontSize: '11px' }}>Enter full 4, 6, or 8-digit HSN here. Invoice display digits (4/6/8) are set in <strong>Company Settings → Company Profile</strong>.</small>
              {(() => {
                if (itemForm.hsn_code.trim()) return null;
                const nm = itemForm.name.toLowerCase();
                const match: [RegExp, string, string, string][] = [
                  [/bolt|nut|screw|washer|rivet|stud|fastener/, '73181500', '18.00', 'Screws, Bolts, Nuts & Washers'],
                  [/clamp|clip|bracket|hook/, '73269099', '18.00', 'Articles of Iron / Steel'],
                  [/weld|electrode/, '83111000', '18.00', 'Welding Rods / Electrodes'],
                  [/paint|epoxy|primer|enamel|varnish|coating/, '32089090', '18.00', 'Paints & Varnishes'],
                  [/resin|polymer/, '39073010', '18.00', 'Resins / Polymers'],
                  [/polyester|lycra|synthetic/, '54071090', '18.00', 'Synthetic / Lycra Fabrics'],
                  [/cotton|denim|yarn|fabric/, '52081100', '5.00', 'Cotton Fabrics / Yarn'],
                  [/iron rod|steel rod|tmt|rebar/, '72141000', '18.00', 'Iron / Steel Bars & Rods'],
                  [/raw iron|row iron|ingot/, '72061000', '18.00', 'Iron & Non-Alloy Steel Ingots'],
                  [/pipe|tube/, '73063090', '18.00', 'Steel Pipes & Tubes'],
                  [/sheet|coil|plate/, '72191100', '18.00', 'Stainless Steel Flat Products'],
                  [/box|carton/, '48191010', '18.00', 'Cartons / Boxes'],
                  [/bag|sack|pouch/, '39232990', '18.00', 'Plastic Bags / Packaging'],
                  [/oil|grease|lubricant/, '27101980', '18.00', 'Industrial Oils / Lubricants'],
                  [/water/, '22019090', '0.00', 'Water'],
                ];
                const hit = match.find(([re]) => re.test(nm));
                if (!hit) return null;
                const invDigits = props.company.features?.hsn_digits || 8;
                return (
                  <button
                    type="button"
                    onClick={() => setItemForm({ ...itemForm, hsn_code: hit[1], gst_rate: hit[2] })}
                    style={{
                      marginTop: '4px',
                      alignSelf: 'flex-start',
                      background: '#eff6ff',
                      color: '#1d4ed8',
                      border: '1px solid #bfdbfe',
                      borderRadius: '6px',
                      padding: '2px 8px',
                      fontSize: '11.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Suggest HSN: {hit[1]} (prints {invDigits}d: {hit[1].slice(0, invDigits)} · GST {hit[2]}%) — {hit[3]} · Click to apply
                  </button>
                );
              })()}
            </label>
            <label>
              GST / Tax Rate (%)
              <input type="number" min="0" max="100" step="0.01" required value={itemForm.gst_rate} onChange={(event) => setItemForm({ ...itemForm, gst_rate: event.target.value })} />
            </label>
            <label>
              Alternate Unit (Optional)
              <select
                value={itemForm.alt_unit}
                onChange={(event) => {
                  const val = event.target.value;
                  if (val === '__CUSTOM__') {
                    const custom = window.prompt('Enter custom Alternate Unit (e.g., Bundle, Crate, Pair):');
                    if (custom && custom.trim()) {
                      setItemForm({ ...itemForm, alt_unit: custom.trim() });
                    }
                    return;
                  }
                  setItemForm({ ...itemForm, alt_unit: val });
                }}
              >
                <option value="">None (Optional)</option>
                {['Box', 'Bag', 'Loose', 'Barrel', 'Tin', 'Bunch', 'Roll', 'Sheet', 'Coil', 'Drum', 'Nos', 'Pcs', 'Kg', 'Ltr', 'Mtr'].map((u) => (
                  <option key={u} value={u}>{u}</option>
                ))}
                {itemForm.alt_unit && !['Box', 'Bag', 'Loose', 'Barrel', 'Tin', 'Bunch', 'Roll', 'Sheet', 'Coil', 'Drum', 'Nos', 'Pcs', 'Kg', 'Ltr', 'Mtr'].includes(itemForm.alt_unit) && (
                  <option value={itemForm.alt_unit}>{itemForm.alt_unit}</option>
                )}
                <option value="__CUSTOM__">+ Custom Unit...</option>
              </select>
            </label>
            <label>
              Alt Unit Factor (per 1 {itemForm.unit || 'unit'})
              <input type="number" min="0.0001" step="0.0001" required value={itemForm.alt_unit_factor} onChange={(event) => setItemForm({ ...itemForm, alt_unit_factor: event.target.value })} />
            </label>
            <label>
              Purchase Rate ({props.company.currency})
              <input type="number" min="0" step="0.01" required value={itemForm.purchase_rate} onChange={(event) => setItemForm({ ...itemForm, purchase_rate: event.target.value })} />
            </label>
            <label>
              Selling Rate ({props.company.currency})
              <input type="number" min="0" step="0.01" required value={itemForm.selling_rate} onChange={(event) => setItemForm({ ...itemForm, selling_rate: event.target.value })} />
            </label>
            <label className="form-wide">
              Specs / Batch Notes
              <input value={itemForm.batch_specs} onChange={(event) => setItemForm({ ...itemForm, batch_specs: event.target.value })} placeholder="Grade, thickness, packaging specs" />
            </label>
            <div className="dialog-actions form-wide">
              <button type="button" className="button secondary" onClick={() => setShowItemModal(false)}>Cancel</button>
              <button type="submit" className="button primary" disabled={busy}>
                {busy ? 'Saving…' : editingItemId ? 'Update Item' : 'Save Item'}
              </button>
            </div>
          </form>
        </section>
      </div>
    )}

    {lotsModalItem && (
      <div
        className="modal-backdrop"
        style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', overflowY: 'auto' }}
        onClick={() => setLotsModalItem(null)}
      >
        <section className="modal-card" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
          <div className="dialog-heading">
            <div>
              <p className="eyebrow">FIFO LOTS BREAKDOWN · {lotsModalItem.sku}</p>
              <h2 style={{ margin: 0 }}>{lotsModalItem.name}</h2>
            </div>
            <button type="button" className="icon-button" aria-label="Close lots modal" onClick={() => setLotsModalItem(null)}>
              <X size={16} />
            </button>
          </div>
          {lots.filter((l) => l.item_id === lotsModalItem.id).length === 0 ? (
            <PanelEmpty text="No FIFO lots received for this item yet." />
          ) : (
            <div className="table-scroll">
              <table>
                <thead><tr><th>Lot No.</th><th>Received</th>{features.packing_details && <th>Packing / Rack</th>}<th>Available</th><th>Unit Cost</th><th>Lot Value</th><th>Actions</th></tr></thead>
                <tbody>
                  {lots.filter((l) => l.item_id === lotsModalItem.id).map((lot) => (
                    <tr key={lot.id}>
                      <td className="mono">{lot.lot_number}</td>
                      <td>{lot.received_date}</td>
                      {features.packing_details && (
                        <td style={{ fontSize: '11.5px' }}>
                          {buildPackSummary(lot) || lot.batch_specs || '—'}
                          {lot.rack_location && <div style={{ color: '#0369a1', fontWeight: 600 }}>Rack: {lot.rack_location}</div>}
                        </td>
                      )}
                      <td><strong>{lot.available_quantity} {lot.unit}</strong></td>
                      <td>{fmt.format(Number(lot.unit_cost || 0))}</td>
                      <td><strong>{fmt.format(Number(lot.available_quantity || 0) * Number(lot.unit_cost || 0))}</strong></td>
                      <td>
                        <div style={{ display: 'flex', gap: '4px' }}>
                          <button type="button" className="button secondary small-button" onClick={() => openEditLotModal(lot)} title="Edit details"><Edit2 size={12} /></button>
                          {features.a4_stickers && (
                            <button type="button" className="button secondary small-button" onClick={() => setStickerModalLot(lot)} title="Print Sticker"><Printer size={12} /></button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="dialog-actions">
            <button type="button" className="button secondary" onClick={() => setLotsModalItem(null)}>Close</button>
          </div>
        </section>
      </div>
    )}

    {editingLot && (
      <div
        className="modal-backdrop"
        style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.58)', zIndex: 75, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', overflowY: 'auto' }}
        onClick={() => setEditingLot(null)}
      >
        <section className="modal-card" role="dialog" aria-modal="true" style={{ width: 'min(760px, 96vw)' }} onClick={(e) => e.stopPropagation()}>
          <div className="dialog-heading">
            <div>
              <p className="eyebrow">LOT METADATA (NO GL CHANGE) · {editingLot.lot_number}</p>
              <h2 style={{ margin: 0 }}>{editingLot.item}</h2>
            </div>
            <button type="button" className="icon-button" aria-label="Close edit lot" onClick={() => setEditingLot(null)}>
              <X size={16} />
            </button>
          </div>
          {modalError && <div className="error-box">{modalError}</div>}
          <form className="form-grid" onSubmit={(e) => void submitEditLot(e)}>
            <label>Work Type<select value={editLotForm.work_type} onChange={(e) => setEditLotForm({ ...editLotForm, work_type: e.target.value })}><option value="">— Optional —</option>{WORK_TYPE_OPTIONS.map((w) => <option key={w.value} value={w.value}>{w.label}</option>)}</select></label>
            <label>Lot Category<select value={editLotForm.lot_category} onChange={(e) => setEditLotForm({ ...editLotForm, lot_category: e.target.value })}><option value="">— Optional —</option>{LOT_CATEGORY_OPTIONS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></label>
            <label>QC Status<select value={editLotForm.qc_status} onChange={(e) => setEditLotForm({ ...editLotForm, qc_status: e.target.value })}>{QC_STATUS_OPTIONS.map((q) => <option key={q.value} value={q.value}>{q.label}</option>)}</select></label>
            <label>Pack Type<select value={editLotForm.pack_type} onChange={(e) => setEditLotForm({ ...editLotForm, pack_type: e.target.value })}><option value="">— Optional —</option>{PACK_TYPE_OPTIONS.map((p) => <option key={p} value={p}>{p}</option>)}</select></label>
            <label>Qty per 1 Pack<input type="number" min="0" step="0.001" value={editLotForm.qty_per_pack} onChange={(e) => setEditLotForm({ ...editLotForm, qty_per_pack: e.target.value })} /></label>
            <label>Full Packs<input type="number" min="0" step="1" value={editLotForm.pack_count} onChange={(e) => setEditLotForm({ ...editLotForm, pack_count: e.target.value })} /></label>
            <label>Loose Qty<input type="number" min="0" step="0.001" value={editLotForm.loose_qty} onChange={(e) => setEditLotForm({ ...editLotForm, loose_qty: e.target.value })} /></label>
            <label>Rack / Bin Location<input value={editLotForm.rack_location} onChange={(e) => setEditLotForm({ ...editLotForm, rack_location: e.target.value })} /></label>
            <label className="form-wide">Sticker Packing Text (leave blank to auto-build)<input value={editLotForm.packing_text} onChange={(e) => setEditLotForm({ ...editLotForm, packing_text: e.target.value })} /></label>
            <label>Supplier / Source<input value={editLotForm.supplier_name} onChange={(e) => setEditLotForm({ ...editLotForm, supplier_name: e.target.value })} /></label>
            <label>Bill / Challan #<input value={editLotForm.bill_ref} onChange={(e) => setEditLotForm({ ...editLotForm, bill_ref: e.target.value })} /></label>
            <label className="form-wide">Grade / Batch Specs<input value={editLotForm.batch_specs} onChange={(e) => setEditLotForm({ ...editLotForm, batch_specs: e.target.value })} /></label>
            <label className="form-wide">Remarks / Notes<input value={editLotForm.notes} onChange={(e) => setEditLotForm({ ...editLotForm, notes: e.target.value })} /></label>
            <div className="dialog-actions form-wide">
              <button type="button" className="button secondary" onClick={() => setEditingLot(null)}>Cancel</button>
              <button type="submit" className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save Lot Details'}</button>
            </div>
          </form>
        </section>
      </div>
    )}

    {piecesModalLot && (
      <div
        className="modal-backdrop"
        style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.58)', zIndex: 76, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', overflowY: 'auto' }}
        onClick={() => setPiecesModalLot(null)}
      >
        <section className="modal-card" role="dialog" aria-modal="true" style={{ width: 'min(760px, 96vw)', maxHeight: '90vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
          <div className="dialog-heading">
            <div>
              <p className="eyebrow">SUB-LOT PIECE TRACKING (/1, /2, /3…) · {piecesModalLot.lot_number}</p>
              <h2 style={{ margin: 0 }}>{piecesModalLot.item}</h2>
            </div>
            <button type="button" className="icon-button" aria-label="Close pieces modal" onClick={() => setPiecesModalLot(null)}>
              <X size={16} />
            </button>
          </div>
          {modalError && <div className="error-box">{modalError}</div>}
          <form className="form-grid" onSubmit={(e) => void generateLotPieces(e)} style={{ marginBottom: '12px', padding: '12px', border: '1px solid #cbd5e1', borderRadius: '8px', background: '#f8fafc' }}>
            <label>Full Packs<input type="number" min="0" step="1" value={genPackCount} onChange={(e) => setGenPackCount(e.target.value)} placeholder="e.g. 10" /></label>
            <label>Qty per 1 Pack ({piecesModalLot.unit})<input type="number" min="0" step="0.001" value={genQtyPerPack} onChange={(e) => setGenQtyPerPack(e.target.value)} placeholder="e.g. 100" /></label>
            <label>Loose / Cut Qty<input type="number" min="0" step="0.001" value={genLooseQty} onChange={(e) => setGenLooseQty(e.target.value)} placeholder="e.g. 50" /></label>
            <div style={{ display: 'flex', alignItems: 'end' }}>
              <button type="submit" className="button primary" disabled={busy}>{busy ? 'Generating…' : '+ Generate Pieces'}</button>
            </div>
          </form>
          {piecesLoading ? <p>Loading pieces…</p> : lotPieces.length === 0 ? (
            <PanelEmpty text="No sub-lot pieces yet. Enter pack count & qty per pack above to generate /1, /2, /3…" />
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {lotPieces.map((p) => {
                const isOut = p.status !== 'IN_STOCK';
                return (
                  <span
                    key={p.id}
                    title={isOut ? `${p.status}${p.dispatched_voucher ? ` · ${p.dispatched_voucher}` : ''}${p.dispatched_date ? ` (${p.dispatched_date})` : ''}` : 'In Stock'}
                    style={{
                      padding: '5px 8px',
                      borderRadius: '6px',
                      fontSize: '12px',
                      fontWeight: 700,
                      border: `1px solid ${isOut ? '#cbd5e1' : '#86efac'}`,
                      background: isOut ? '#f1f5f9' : '#dcfce7',
                      color: isOut ? '#64748b' : '#166534',
                      textDecoration: isOut ? 'line-through' : 'none',
                    }}
                  >
                    /{p.piece_no} ({Number(p.quantity)})
                  </span>
                );
              })}
            </div>
          )}
          <div className="dialog-actions" style={{ marginTop: '14px' }}>
            <button type="button" className="button secondary" onClick={() => setPiecesModalLot(null)}>Close</button>
          </div>
        </section>
      </div>
    )}

    {stickerModalLot && (
      <StickerPrinterModal
        company={props.company}
        lots={lots}
        initialLot={stickerModalLot === 'OPEN' ? null : stickerModalLot}
        onClose={() => setStickerModalLot(null)}
      />
    )}

    {showInwardGrn && (
      <InwardGrnModal
        company={props.company}
        items={items}
        suppliers={suppliers}
        defaultCostCentre={props.staffLocked ? (props.company.default_cost_centre || 'FACTORY') : (props.costCentre === 'ALL' ? 'FACTORY' : props.costCentre)}
        onClose={() => setShowInwardGrn(false)}
        onCreated={async (grn) => {
          props.onMessage(`Inward ${grn.number} saved (0 GL impact · Pending Bill in Buying)!`);
          await Promise.all([refresh(), props.onRefresh()]);
        }}
      />
    )}
    {showBarcodeModal && (
      <BarcodeLookupModal
        company={props.company}
        lots={lots}
        items={items}
        onClose={() => setShowBarcodeModal(false)}
        onPrintSticker={(lot) => setStickerModalLot(lot)}
        onEditLot={(lot) => openEditLotModal(lot)}
      />
    )}

    {showTransferModal && (
      <div
        className="modal-backdrop"
        style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', overflowY: 'auto' }}
        onClick={() => setShowTransferModal(false)}
      >
        <section className="modal-card" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
          <div className="dialog-heading">
            <div>
              <p className="eyebrow">INTER-UNIT FIFO TRANSFER</p>
              <h2 style={{ margin: 0 }}>Transfer Stock (Unit to Unit)</h2>
            </div>
            <button type="button" className="icon-button" aria-label="Close transfer modal" onClick={() => setShowTransferModal(false)}>
              <X size={16} />
            </button>
          </div>
          {modalError && <div className="error-box" style={{ marginBottom: '12px' }}>{modalError}</div>}
          <form className="form-grid" onSubmit={(event) => void submitTransfer(event)}>
            <label>
              From Unit *
              <select
                disabled={props.staffLocked}
                value={trfForm.from_cost_centre}
                onChange={(event) => {
                  const nextFrom = event.target.value;
                  const altTo = trfForm.to_cost_centre === nextFrom
                    ? (props.costCentres.find((c) => c.code !== nextFrom)?.code || '')
                    : trfForm.to_cost_centre;
                  setTrfForm({ ...trfForm, from_cost_centre: nextFrom, to_cost_centre: altTo });
                }}
              >
                {props.costCentres.map((c) => <option key={c.code} value={c.code}>{c.name} ({c.code})</option>)}
              </select>
            </label>
            <label>
              To Unit *
              <select required value={trfForm.to_cost_centre} onChange={(event) => setTrfForm({ ...trfForm, to_cost_centre: event.target.value })}>
                {props.costCentres.filter((c) => c.code !== trfForm.from_cost_centre).map((c) => (
                  <option key={c.code} value={c.code}>{c.name} ({c.code})</option>
                ))}
              </select>
            </label>
            <label className="form-wide">
              Source FIFO Lot *
              <select required value={trfForm.lot_id} onChange={(event) => setTrfForm({ ...trfForm, lot_id: event.target.value })}>
                <option value="">Select lot with available stock</option>
                {activeLots.map((lot) => (
                  <option key={lot.id} value={lot.id}>
                    {lot.lot_number} · {lot.item} ({lot.available_quantity} {lot.unit} @ {fmt.format(Number(lot.unit_cost))})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Quantity *
              <input type="number" min="0.001" step="0.001" required value={trfForm.quantity} onChange={(event) => setTrfForm({ ...trfForm, quantity: event.target.value })} />
            </label>
            <label>
              Transfer Date *
              <input type="date" required value={trfForm.date} onChange={(event) => setTrfForm({ ...trfForm, date: event.target.value })} />
            </label>
            <label className="form-wide">
              Remarks
              <input value={trfForm.narration} onChange={(event) => setTrfForm({ ...trfForm, narration: event.target.value })} placeholder="e.g. Dispatched finished stock from Factory to Trading" />
            </label>
            <div className="dialog-actions form-wide">
              <button type="button" className="button secondary" onClick={() => setShowTransferModal(false)}>Cancel</button>
              <button type="submit" className="button primary" disabled={busy || activeLots.length === 0}>
                {busy ? 'Transferring…' : 'Submit Stock Transfer'}
              </button>
            </div>
          </form>
        </section>
      </div>
    )}
  </section>;
}

export function LedgerPanel({ company, costCentre, onMessage }: {
  company: CompanyDetails; costCentre: string; onMessage: (value: string) => void;
}) {
  const [data, setData] = useState<{
    totals: { debit: string; credit: string; variance: string };
    entries: { date: string; voucher: string; voucher_type?: string; account: string; cost_centre: string; debit: string; credit: string; gross: string; base: string; tax: string; other_cuts: string; payment_status: 'PAID' | 'UNPAID' | 'PARTIAL' | 'POSTED'; party: string; narration: string }[];
  } | null>(null);
  const [folder, setFolder] = useState('ALL');
  const [accountCode, setAccountCode] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('ALL');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [print, setPrint] = useState(false);
  const [showJournalModal, setShowJournalModal] = useState(false);
  const [expandedVouchers, setExpandedVouchers] = useState<Record<string, boolean>>({});
  const [viewVoucher, setViewVoucher] = useState<string | null>(null);
  const [fullVoucher, setFullVoucher] = useState<any | null>(null);
  const [itemMap, setItemMap] = useState<Record<number, { name: string; hsn?: string }>>({});
  const [loadingVoucher, setLoadingVoucher] = useState(false);
  const openVoucherModal = (vNo: string) => {
    setViewVoucher(vNo);
    setFullVoucher(null);
    setLoadingVoucher(true);
    void Promise.all([
      request<any[]>(`/companies/${company.id}/vouchers/`).catch(() => []),
      Object.keys(itemMap).length === 0
        ? request<any[]>(`/companies/${company.id}/items/`).catch(() => [])
        : Promise.resolve(null),
    ])
      .then(([list, items]) => {
        const found = (Array.isArray(list) ? list : []).find((v) => v.number === vNo) || null;
        setFullVoucher(found);
        if (Array.isArray(items) && items.length > 0) {
          const map: Record<number, { name: string; hsn?: string }> = {};
          items.forEach((it: any) => {
            map[Number(it.id)] = { name: String(it.name || `Item #${it.id}`), hsn: it.hsn_code || it.hsn || '' };
          });
          setItemMap(map);
        }
      })
      .finally(() => setLoadingVoucher(false));
  };
  const toggleVoucher = (vNo: string) => setExpandedVouchers((prev) => ({ ...prev, [vNo]: !prev[vNo] }));
  useEffect(() => {
    const params = new URLSearchParams();
    if (costCentre !== 'ALL') params.set('cost_centre', costCentre);
    if (folder !== 'ALL') params.set('folder', folder);
    if (accountCode) params.set('account', accountCode);
    if (paymentStatus !== 'ALL') params.set('payment_status', paymentStatus);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    void request<typeof data>(`/companies/${company.id}/ledger/?${params.toString()}`)
      .then(setData).catch((error: unknown) => onMessage(error instanceof Error ? error.message : 'Could not load ledger.'));
  }, [company.id, costCentre, folder, accountCode, paymentStatus, from, to]);
  const setPreset = (preset: string) => {
    const now = new Date();
    const format = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    if (preset === 'ALL') { setFrom(''); setTo(''); return; }
    if (preset === 'DAY') { setFrom(format(now)); setTo(format(now)); return; }
    if (preset === 'MONTH') {
      setFrom(format(new Date(now.getFullYear(), now.getMonth(), 1)));
      setTo(format(new Date(now.getFullYear(), now.getMonth() + 1, 0)));
      return;
    }
    if (preset === 'YEAR') {
      setFrom(`${now.getFullYear()}-01-01`);
      setTo(`${now.getFullYear()}-12-31`);
      return;
    }
    const startYear = now.getMonth() + 1 < company.fy_start_month ? now.getFullYear() - 1 : now.getFullYear();
    setFrom(`${startYear}-${String(company.fy_start_month).padStart(2, '0')}-01`);
    setTo(format(new Date(startYear + 1, company.fy_start_month - 1, 0)));
  };
  const getLedgerStatus = (entry: { voucher: string; voucher_type?: string; payment_status: string }) => {
    if (
      entry.payment_status === 'POSTED'
      || ['CAP', 'JRN', 'INV'].includes(String(entry.voucher_type || '').toUpperCase())
      || /^#?(CAP|AST|OPN|JRN)-/i.test(String(entry.voucher || ''))
    ) {
      return 'POSTED';
    }
    return entry.payment_status || 'UNPAID';
  };
  const fmt = money(company.currency);
  const printEntries: LedgerPrintEntry[] = (data?.entries || []).map((entry) => ({
    date: entry.date, voucherNumber: entry.voucher, description: entry.narration,
    party: entry.party, grossAmount: Number(entry.gross), baseAmount: Number(entry.base),
    taxAmount: Number(entry.tax), otherCuts: Number(entry.other_cuts),
    debit: Number(entry.debit), credit: Number(entry.credit),
    status: getLedgerStatus(entry) === 'UNPAID' ? 'UNPAID' : 'PAID',
  }));
  return <section className="panel">
    <div className="panel-heading"><div><h3>Unified General Ledger &amp; folders</h3><p>All folders read the same company-wide double-entry ledger — click any folder card below to filter instantly.</p></div><div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}><button type="button" className="button primary" onClick={() => setShowJournalModal(true)}><Plus size={15} /> New Journal / Misc Entry</button><div className="ledger-totals">Dr {fmt.format(Number(data?.totals.debit || 0))}<br />Cr {fmt.format(Number(data?.totals.credit || 0))}<small>Variance {fmt.format(Number(data?.totals.variance || 0))}</small></div></div></div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))', gap: '10px', marginBottom: '14px' }}>
      {([
        ['ALL', 'All Ledgers', 'Complete chart & parties', '#334155', '#f1f5f9'],
        ['DEBTORS', 'Sundry Debtors', 'Customer receivables (AR)', '#0284c7', '#e0f2fe'],
        ['CREDITORS', 'Sundry Creditors', 'Supplier payables (AP)', '#dc2626', '#fee2e2'],
        ['WORKERS', 'Staff & Workers', 'Salaries, wages & advances', '#15803d', '#dcfce7'],
        ['EXPENSES_TAX', 'Expenses & Tax', 'Purchases, GST/VAT & ops', '#4f46e5', '#e0e7ff'],
        ['BANK_CASH', 'Bank & Cash', 'Operating, reserve & petty', '#7c3aed', '#ede9fe'],
        ['PARTNERS', 'Partners & Loans', 'Capital, equity & loans', '#b45309', '#fef3c7'],
      ] as const).map(([key, label, desc, accent, bg]) => {
        const active = folder === key;
        return (
          <button
            key={key}
            type="button"
            onClick={() => setFolder(key)}
            style={{
              textAlign: 'left',
              padding: '11px 13px',
              borderRadius: '10px',
              border: active ? `2px solid ${accent}` : '1px solid #e2e8f0',
              borderLeft: `4px solid ${accent}`,
              background: active ? bg : '#fff',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              gap: '3px',
              boxShadow: active ? '0 2px 6px rgba(15,23,42,0.08)' : '0 1px 2px rgba(15,23,42,0.03)',
            }}
          >
            <strong style={{ fontSize: '12px', color: active ? accent : '#0f172a', textTransform: 'uppercase', letterSpacing: '0.02em' }}>{label}</strong>
            <span style={{ fontSize: '11px', color: '#64748b' }}>{desc}</span>
          </button>
        );
      })}
    </div>
    <div className="form-grid">
      <label>Folder<select value={folder} onChange={(event) => setFolder(event.target.value)}>{[['ALL', 'All Ledgers'], ['DEBTORS', 'Sundry Debtors'], ['CREDITORS', 'Sundry Creditors'], ['WORKERS', 'Staff & Workers'], ['EXPENSES_TAX', 'Expenses / Tax'], ['BANK_CASH', 'Bank / Cash'], ['PARTNERS', 'Partners']].map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>
      <label>Ledger account<select value={accountCode} onChange={(event) => setAccountCode(event.target.value)}><option value="">All accounts in folder</option>{company.accounts.map((account) => <option key={account.code} value={account.code}>{account.code} · {account.name}</option>)}</select></label>
      <label>Payment status<select value={paymentStatus} onChange={(event) => setPaymentStatus(event.target.value)}><option value="ALL">Paid &amp; Unpaid</option><option value="PAID">PAID</option><option value="UNPAID">UNPAID</option><option value="PARTIAL">PARTIAL</option></select></label>
      <label>Period<select defaultValue="ALL" onChange={(event) => setPreset(event.target.value)}><option value="ALL">All dates</option><option value="DAY">Day</option><option value="MONTH">Month</option><option value="YEAR">Year</option><option value="FY">Financial year</option></select></label>
      <label>From date<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
      <label>To date<input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
      <button className="button secondary" type="button" onClick={() => setPrint((value) => !value)}><Printer size={15} />{print ? 'Hide print preview' : 'Print ledger statement'}</button>
    </div>
    {showJournalModal && (
      <JournalEntryModal
        company={company}
        costCentre={costCentre}
        accounts={company.accounts}
        onClose={() => setShowJournalModal(false)}
        onSaved={(msg) => { setShowJournalModal(false); onMessage(msg); }}
      />
    )}
    {!data ? <PanelEmpty text="Loading ledger…" /> : data.entries.length === 0 ? <PanelEmpty text="No posted transactions match these filters." /> : (() => {
      const grouped = Object.values(data.entries.reduce((acc, entry) => {
        const key = entry.voucher;
        if (!acc[key]) acc[key] = { voucher: key, lines: [] as typeof data.entries };
        acc[key].lines.push(entry);
        return acc;
      }, {} as Record<string, { voucher: string; lines: typeof data.entries }>));
      return <div className="table-scroll"><table><thead><tr><th style={{ width: 38 }}></th><th>Date</th><th>Voucher</th><th>Account / party</th><th>Cost Centre</th><th>Gross / Base</th><th>Tax</th><th>Other Cuts</th><th>Status</th><th>Debit</th><th>Credit</th></tr></thead><tbody>
        {grouped.flatMap((group) => {
          const first = group.lines[0];
          const badgeStatus = getLedgerStatus(first);
          const hasMulti = group.lines.length > 1;
          const isOpen = !!expandedVouchers[group.voucher];
          const sumDr = group.lines.reduce((s, l) => s + Number(l.debit || 0), 0);
          const sumCr = group.lines.reduce((s, l) => s + Number(l.credit || 0), 0);
          const summaryRow = (
            <tr key={`sum-${group.voucher}`} style={{ background: isOpen ? '#f8fafc' : undefined }}>
              <td style={{ textAlign: 'center', padding: '6px 4px' }}>
                {hasMulti && (
                  <button
                    type="button"
                    onClick={() => toggleVoucher(group.voucher)}
                    title={isOpen ? 'Collapse entries' : `Expand ${group.lines.length} entries`}
                    style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontSize: 19, fontWeight: 700, color: '#1e293b', padding: '0 4px', lineHeight: 1 }}
                  >
                    {isOpen ? '▾' : '▸'}
                  </button>
                )}
              </td>
              <td>{first.date}</td>
              <td className="mono">
                <button
                  type="button"
                  onClick={() => openVoucherModal(group.voucher)}
                  style={{ border: 'none', background: 'transparent', color: '#2563eb', fontWeight: 700, cursor: 'pointer', padding: 0, textDecoration: 'underline', fontFamily: 'inherit' }}
                >
                  {group.voucher}
                </button>
              </td>
              <td>{first.party ? first.party : first.account}{hasMulti ? <small style={{ color: '#64748b', marginLeft: 6 }}>({group.lines.length} lines)</small> : null}</td>
              <td>{first.cost_centre}</td>
              <td>{fmt.format(Number(first.gross || 0))} / {fmt.format(Number(first.base || 0))}</td>
              <td>{fmt.format(Number(first.tax || 0))}</td>
              <td>{fmt.format(Number(first.other_cuts || 0))}</td>
              <td><span className={`status ${badgeStatus.toLowerCase()}`}>{badgeStatus}</span></td>
              <td><b>{fmt.format(sumDr)}</b></td>
              <td><b>{fmt.format(sumCr)}</b></td>
            </tr>
          );
          if (!isOpen || !hasMulti) return [summaryRow];
          const detailRows = group.lines.map((entry, idx) => (
            <tr key={`det-${group.voucher}-${idx}`} style={{ background: '#f1f5f9', fontSize: 12.5 }}>
              <td></td>
              <td style={{ color: '#64748b' }}>↳</td>
              <td className="mono" style={{ color: '#64748b' }}>{entry.voucher}</td>
              <td>{entry.account}{entry.party ? ` · ${entry.party}` : ''}</td>
              <td>{entry.cost_centre}</td>
              <td>{fmt.format(Number(entry.gross || 0))} / {fmt.format(Number(entry.base || 0))}</td>
              <td>{fmt.format(Number(entry.tax || 0))}</td>
              <td>{fmt.format(Number(entry.other_cuts || 0))}</td>
              <td></td>
              <td>{fmt.format(Number(entry.debit))}</td>
              <td>{fmt.format(Number(entry.credit))}</td>
            </tr>
          ));
          return [summaryRow, ...detailRows];
        })}
      </tbody></table></div>;
    })()}
    {viewVoucher && data && (() => {
      const vLines = data.entries.filter((e) => e.voucher === viewVoucher);
      if (vLines.length === 0) return null;
      const head = vLines[0];
      const meta = (fullVoucher?.metadata || {}) as Record<string, any>;
      const lineItems = Array.isArray(meta.line_items) ? meta.line_items : [];
      const totalDr = vLines.reduce((s, l) => s + Number(l.debit || 0), 0);
      const totalCr = vLines.reduce((s, l) => s + Number(l.credit || 0), 0);
      const supInv = meta.supplier_bill_no || meta.supplier_invoice_no || meta.invoice_no || '—';
      const recMode = meta.receipt_mode || meta.transport_mode || '—';
      const vehNo = meta.vehicle_lr_no || meta.transport_ref || meta.vehicle_no || '—';
      const dueDate = meta.due_date || '—';
      return (
        <div style={{ position: 'fixed', top: 64, left: 0, right: 0, bottom: 0, background: '#f8fafc', zIndex: 9999, overflowY: 'auto', padding: '14px 24px', borderTop: '1px solid #cbd5e1' }}>
          <div style={{ background: '#fff', borderRadius: 12, maxWidth: 1280, margin: '0 auto', width: '100%', padding: '18px 24px', boxShadow: '0 4px 20px rgba(15,23,42,0.08)', border: '1px solid #e2e8f0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, borderBottom: '1px solid #e2e8f0', paddingBottom: 10 }}>
              <div>
                <h3 style={{ margin: 0 }}>Invoice / Voucher: <span className="mono">{head.voucher}</span></h3>
                <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>{head.party || '—'} · {head.cost_centre} · {head.voucher_type || '—'}</div>
              </div>
              <button className="button small-button" type="button" onClick={() => setViewVoucher(null)} style={{ fontWeight: 600 }}>← Back</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, fontSize: 12.5, background: '#f8fafc', padding: 12, borderRadius: 8, marginBottom: 14, border: '1px solid #e2e8f0' }}>
              <div><b>Date:</b> {head.date}</div>
              <div><b>Due Date:</b> {dueDate}</div>
              <div><b>Status:</b> {fullVoucher?.status || head.payment_status || 'POSTED'}</div>
              <div><b>Supplier Inv #:</b> {supInv}</div>
              <div><b>Transport Mode:</b> {recMode}</div>
              <div><b>Vehicle / LR No.:</b> {vehNo}</div>
              <div><b>Gross / Base:</b> {fmt.format(Number(head.gross || 0))} / {fmt.format(Number(head.base || 0))}</div>
              <div><b>Tax / Cuts:</b> {fmt.format(Number(head.tax || 0))} / {fmt.format(Number(head.other_cuts || 0))}</div>
              <div><b>Cost Centre:</b> {head.cost_centre}</div>
              <div style={{ gridColumn: '1 / -1' }}><b>Narration:</b> {fullVoucher?.narration || head.narration || '—'}</div>
            </div>
            {loadingVoucher ? (
              <div style={{ fontSize: 13, color: '#64748b', marginBottom: 12 }}>Loading invoice line items…</div>
            ) : lineItems.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: '#334155', marginBottom: 6 }}>Itemized Invoice Details</div>
                <table style={{ width: '100%', fontSize: 12.5, borderCollapse: 'collapse', border: '1px solid #e2e8f0' }}>
                  <thead>
                    <tr style={{ background: '#f1f5f9', textAlign: 'left', color: '#475569' }}>
                      <th style={{ padding: '6px 8px' }}>Item / Description</th>
                      <th style={{ padding: '6px 8px' }}>Lot #</th>
                      <th style={{ padding: '6px 8px', textAlign: 'right' }}>Qty</th>
                      <th style={{ padding: '6px 8px', textAlign: 'right' }}>Rate</th>
                      <th style={{ padding: '6px 8px', textAlign: 'right' }}>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lineItems.map((it: any, idx: number) => {
                      const info = itemMap[Number(it.item_id)];
                      const displayName = it.item_name || info?.name || `Item #${it.item_id || ''}`;
                      const hsn = it.hsn_code || info?.hsn || '';
                      const qtyNum = Number(it.billed_qty || it.quantity || 0);
                      const rateNum = Number(it.unit_cost || it.unit_price || 0);
                      const amtNum = it.line_total ? Number(it.line_total) : (qtyNum * rateNum);
                      return (
                        <tr key={idx} style={{ borderTop: '1px solid #e2e8f0' }}>
                          <td style={{ padding: '6px 8px' }}>{displayName}{hsn ? ` (HSN ${hsn})` : ''}</td>
                          <td style={{ padding: '6px 8px' }} className="mono">{it.lot_number || '—'}</td>
                          <td style={{ padding: '6px 8px', textAlign: 'right' }}>{it.billed_qty || it.quantity || '—'} {it.billed_unit || it.unit || ''}</td>
                          <td style={{ padding: '6px 8px', textAlign: 'right' }}>{rateNum > 0 ? fmt.format(rateNum) : '—'}</td>
                          <td style={{ padding: '6px 8px', textAlign: 'right' }}><b>{amtNum > 0 ? fmt.format(amtNum) : '—'}</b></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <div style={{ fontSize: 12.5, fontWeight: 700, color: '#334155', marginBottom: 6 }}>General Ledger Posting (Double-Entry)</div>
            <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse', marginBottom: 14 }}>
              <thead>
                <tr style={{ borderBottom: '2px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                  <th style={{ padding: '6px 4px' }}>Account</th>
                  <th style={{ padding: '6px 4px', textAlign: 'right' }}>Debit</th>
                  <th style={{ padding: '6px 4px', textAlign: 'right' }}>Credit</th>
                </tr>
              </thead>
              <tbody>
                {vLines.map((l, i) => (
                  <tr key={i} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '6px 4px' }}>{l.account}</td>
                    <td style={{ padding: '6px 4px', textAlign: 'right' }}>{fmt.format(Number(l.debit || 0))}</td>
                    <td style={{ padding: '6px 4px', textAlign: 'right' }}>{fmt.format(Number(l.credit || 0))}</td>
                  </tr>
                ))}
                <tr style={{ borderTop: '2px solid #cbd5e1', fontWeight: 700, background: '#f8fafc' }}>
                  <td style={{ padding: '8px 4px' }}>Total</td>
                  <td style={{ padding: '8px 4px', textAlign: 'right' }}>{fmt.format(totalDr)}</td>
                  <td style={{ padding: '8px 4px', textAlign: 'right' }}>{fmt.format(totalCr)}</td>
                </tr>
              </tbody>
            </table>

          </div>
        </div>
      );
    })()}
    {print && <LedgerStatementPrint company={{ name: company.name }} accountName={company.accounts.find((account) => account.code === accountCode)?.name || folder} period={`${from || 'Beginning'} — ${to || 'Today'}`} currency={company.currency} entries={printEntries} />}
  </section>;
}

export function ReportPanel({ company, costCentre, module }: { company: CompanyDetails; costCentre: string; module: 'reports' | 'tax' }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [reportTab, setReportTab] = useState<'statements' | 'cost_centre' | 'aging' | 'trial_balance'>('statements');
  const [data, setData] = useState<ReportData | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const params = new URLSearchParams({ view: module === 'tax' ? 'tax' : 'reports' });
    if (costCentre !== 'ALL') params.set('cost_centre', costCentre);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    void request<ReportData>(`/companies/${company.id}/reports/?${params.toString()}`)
      .then(setData).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Could not load report.'));
  }, [company.id, costCentre, from, to, module]);
  if (error) return <section className="panel"><div className="error-box">{error}</div></section>;

  const fmt = money(company.currency);
  const tbRows = data?.trial_balance || [];
  const pnlSource = data?.pnl_accounts && data.pnl_accounts.length > 0
    ? data.pnl_accounts
    : tbRows.filter((r) => r.type === 'INCOME' || r.type === 'EXPENSE').map((r) => ({
        code: r.code, account: r.account, type: r.type as 'INCOME' | 'EXPENSE', amount: r.balance,
      }));
  const incomeAccounts = pnlSource.filter((r) => r.type === 'INCOME');
  const expenseAccounts = pnlSource.filter((r) => r.type === 'EXPENSE');
  const assetAccounts = tbRows.filter((r) => r.type === 'ASSET');
  const liabilityAccounts = tbRows.filter((r) => r.type === 'LIABILITY');
  const equityAccounts = tbRows.filter((r) => r.type === 'EQUITY');

  const totalAssets = assetAccounts.reduce((s, r) => s + Number(r.balance || 0), 0);
  const totalLiabilities = liabilityAccounts.reduce((s, r) => s + Number(r.balance || 0), 0);
  const totalEquityAccounts = equityAccounts.reduce((s, r) => s + Number(r.balance || 0), 0);
  const retainedNetProfit = Number(data?.balance_sheet?.EQUITY || 0) - totalEquityAccounts;
  const totalLiabAndEquity = totalLiabilities + totalEquityAccounts + retainedNetProfit;

  const ccRows = data?.cost_centre_pnl || [];
  const ccTotals = ccRows.reduce(
    (acc, r) => ({
      income: acc.income + Number(r.income || 0),
      expenses: acc.expenses + Number(r.expenses || 0),
      net: acc.net + Number(r.net || 0),
    }),
    { income: 0, expenses: 0, net: 0 },
  );
  const tbTotals = tbRows.reduce(
    (acc, r) => ({ debit: acc.debit + Number(r.debit || 0), credit: acc.credit + Number(r.credit || 0) }),
    { debit: 0, credit: 0 },
  );

  const printFinancialStatements = () => {
    if (!data) return;
    const win = window.open('', '_blank', 'width=1024,height=800');
    if (!win) return;
    const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const rowHtml = (code: string, label: string, amt: number) =>
      `<tr><td style="font-family:monospace;color:#64748b;">${esc(code)}</td><td>${esc(label)}</td><td class="num">${esc(fmt.format(amt))}</td></tr>`;
    win.document.write(`<!doctype html><html><head><title>Financial Statements — ${esc(company.name)}</title><style>
      body{font-family:Arial,sans-serif;font-size:11px;color:#111;margin:18px;}
      h1{font-size:16px;margin:0 0 2px;} .sub{font-size:11px;color:#444;margin-bottom:12px;}
      .grid{display:grid;grid-template-columns:1fr 1fr;gap:14px;}
      h2{font-size:13px;margin:0 0 6px;border-bottom:2px solid #0f172a;padding-bottom:3px;}
      table{width:100%;border-collapse:collapse;margin-bottom:10px;} td,th{border:1px solid #cbd5e1;padding:4px 6px;text-align:left;}
      th{background:#f1f5f9;font-size:10px;text-transform:uppercase;} .num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;}
      .tot td{font-weight:700;background:#f8fafc;} .net td{font-weight:800;background:#eef2ff;font-size:12px;}
      .sig{margin-top:28px;display:flex;justify-content:space-between;font-size:11px;}
      @media print{@page{size:A4 landscape;margin:10mm;}}
    </style></head><body>
      <h1>${esc(company.name)} — Profit &amp; Loss &amp; Balance Sheet</h1>
      <div class="sub">Scope: ${esc(costCentre === 'ALL' ? 'Consolidated' : costCentre)} · Currency: ${esc(company.currency)} · Period: ${esc(from || 'Start')} to ${esc(to || 'Today')}</div>
      <div class="grid">
        <div>
          <h2>Income Statement (Profit &amp; Loss)</h2>
          <table><thead><tr><th>Code</th><th>Income</th><th>Amount</th></tr></thead><tbody>
            ${incomeAccounts.map((r) => rowHtml(r.code, r.account, Number(r.amount || 0))).join('') || '<tr><td colspan="3">No income entries</td></tr>'}
            <tr class="tot"><td colspan="2">Total Income</td><td class="num">${esc(fmt.format(Number(data.profit_and_loss.income || 0)))}</td></tr>
          </tbody></table>
          <table><thead><tr><th>Code</th><th>Expenses &amp; COGS</th><th>Amount</th></tr></thead><tbody>
            ${expenseAccounts.map((r) => rowHtml(r.code, r.account, Number(r.amount || 0))).join('') || '<tr><td colspan="3">No expense entries</td></tr>'}
            <tr class="tot"><td colspan="2">Total Expenses</td><td class="num">${esc(fmt.format(Number(data.profit_and_loss.expenses || 0)))}</td></tr>
            <tr class="net"><td colspan="2">Net Profit / (Loss)</td><td class="num">${esc(fmt.format(Number(data.profit_and_loss.net || 0)))}</td></tr>
          </tbody></table>
        </div>
        <div>
          <h2>Balance Sheet (Assets = Liabilities + Equity)</h2>
          <table><thead><tr><th>Code</th><th>Assets</th><th>Amount</th></tr></thead><tbody>
            ${assetAccounts.map((r) => rowHtml(r.code, r.account, Number(r.balance || 0))).join('')}
            <tr class="tot"><td colspan="2">Total Assets</td><td class="num">${esc(fmt.format(totalAssets))}</td></tr>
          </tbody></table>
          <table><thead><tr><th>Code</th><th>Liabilities &amp; Equity</th><th>Amount</th></tr></thead><tbody>
            ${liabilityAccounts.map((r) => rowHtml(r.code, r.account, Number(r.balance || 0))).join('')}
            ${equityAccounts.map((r) => rowHtml(r.code, r.account, Number(r.balance || 0))).join('')}
            <tr><td>—</td><td>Current Period Net Profit / (Loss)</td><td class="num">${esc(fmt.format(retainedNetProfit))}</td></tr>
            <tr class="net"><td colspan="2">Total Liabilities &amp; Equity</td><td class="num">${esc(fmt.format(totalLiabAndEquity))}</td></tr>
          </tbody></table>
        </div>
      </div>
      <div class="sig"><span>Prepared By</span><span>Checked By (CA / Auditor)</span><span>Authorized Signatory</span></div>
      <script>window.onload=()=>window.print();</script>
    </body></html>`);
    win.document.close();
  };

  return <section className="panel">
    <div className="panel-heading">
      <div>
        <h3>{module === 'tax' ? `${company.tax_regime} tax register` : 'P&L, Balance Sheet & Trial Balance'}</h3>
        <p>Totals derive only from posted General Ledger entries.</p>
      </div>
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
        <span className="count-chip">{costCentre === 'ALL' ? 'Consolidated' : costCentre}</span>
        {module === 'reports' && data && (
          <button type="button" className="button primary small-button" onClick={printFinancialStatements}>
            <Printer size={14} /> Print Statements (PDF)
          </button>
        )}
      </div>
    </div>
    <div className="form-grid"><label>From<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label><label>To<input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label></div>
    {!data ? <PanelEmpty text="Loading financial report…" /> : <>
      {module === 'reports' && <>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', margin: '14px 0 16px' }}>
          {([
            ['statements', 'P&L & Balance Sheet', '#0284c7', '#e0f2fe', '#0369a1'],
            ['cost_centre', `Cost Centre P&L (${ccRows.length})`, '#7c3aed', '#ede9fe', '#6d28d9'],
            ['aging', 'AR / AP Aging', '#d97706', '#fef3c7', '#b45309'],
            ['trial_balance', `Trial Balance (${tbRows.length})`, '#059669', '#d1fae5', '#047857'],
          ] as const).map(([key, label, activeBg, softBg, softText]) => {
            const isActive = reportTab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setReportTab(key)}
                style={{
                  padding: '10px 18px',
                  fontSize: '13.5px',
                  fontWeight: 700,
                  borderRadius: '10px',
                  cursor: 'pointer',
                  border: `2px solid ${activeBg}`,
                  background: isActive ? activeBg : softBg,
                  color: isActive ? '#ffffff' : softText,
                  boxShadow: isActive ? '0 3px 8px rgba(15,23,42,0.16)' : 'none',
                  transition: 'all 0.15s ease',
                }}
              >
                {label}
              </button>
            );
          })}
        </div>

        {reportTab === 'statements' && <div className="report-statements-grid">
          <div className="report-statement-card">
            <h4 className="report-statement-title">
              <span>Income Statement (Profit &amp; Loss)</span>
              <span className="count-chip">{incomeAccounts.length + expenseAccounts.length} accounts</span>
            </h4>
            <div className="report-section-label">Income Accounts</div>
            {incomeAccounts.length === 0 ? (
              <div className="report-line"><span className="muted">No income entries in this period</span><strong>{fmt.format(0)}</strong></div>
            ) : incomeAccounts.map((row) => (
              <div className="report-line" key={`inc-${row.code}`}>
                <span><span className="report-line-code">{row.code}</span>{row.account}</span>
                <strong>{fmt.format(Number(row.amount || 0))}</strong>
              </div>
            ))}
            <div className="report-subtotal"><span>Total Income</span><span>{fmt.format(Number(data.profit_and_loss.income || 0))}</span></div>

            <div className="report-section-label">Expenses &amp; COGS Accounts</div>
            {expenseAccounts.length === 0 ? (
              <div className="report-line"><span className="muted">No expense entries in this period</span><strong>{fmt.format(0)}</strong></div>
            ) : expenseAccounts.map((row) => (
              <div className="report-line" key={`exp-${row.code}`}>
                <span><span className="report-line-code">{row.code}</span>{row.account}</span>
                <strong>{fmt.format(Number(row.amount || 0))}</strong>
              </div>
            ))}
            <div className="report-subtotal"><span>Total Expenses</span><span>{fmt.format(Number(data.profit_and_loss.expenses || 0))}</span></div>

            <div className="report-net-total">
              <span>Net Profit / (Loss)</span>
              <span style={{ color: Number(data.profit_and_loss.net || 0) >= 0 ? '#15803d' : '#dc2626' }}>
                {fmt.format(Number(data.profit_and_loss.net || 0))}
              </span>
            </div>
          </div>

          <div className="report-statement-card">
            <h4 className="report-statement-title bs">
              <span>Balance Sheet</span>
              <span className="count-chip">{assetAccounts.length + liabilityAccounts.length + equityAccounts.length} accounts</span>
            </h4>
            <div className="report-section-label">Assets</div>
            {assetAccounts.length === 0 ? (
              <div className="report-line"><span className="muted">No asset balances</span><strong>{fmt.format(0)}</strong></div>
            ) : assetAccounts.map((row) => (
              <div className="report-line" key={`ast-${row.code}`}>
                <span><span className="report-line-code">{row.code}</span>{row.account}</span>
                <strong>{fmt.format(Number(row.balance || 0))}</strong>
              </div>
            ))}
            <div className="report-subtotal"><span>Total Assets</span><span>{fmt.format(totalAssets)}</span></div>

            <div className="report-section-label">Liabilities</div>
            {liabilityAccounts.length === 0 ? (
              <div className="report-line"><span className="muted">No liability balances</span><strong>{fmt.format(0)}</strong></div>
            ) : liabilityAccounts.map((row) => (
              <div className="report-line" key={`lia-${row.code}`}>
                <span><span className="report-line-code">{row.code}</span>{row.account}</span>
                <strong>{fmt.format(Number(row.balance || 0))}</strong>
              </div>
            ))}
            <div className="report-subtotal"><span>Total Liabilities</span><span>{fmt.format(totalLiabilities)}</span></div>

            <div className="report-section-label">Equity &amp; Retained Earnings</div>
            {equityAccounts.map((row) => (
              <div className="report-line" key={`eq-${row.code}`}>
                <span><span className="report-line-code">{row.code}</span>{row.account}</span>
                <strong>{fmt.format(Number(row.balance || 0))}</strong>
              </div>
            ))}
            <div className="report-line">
              <span>Current Period Net Profit / (Loss)</span>
              <strong style={{ color: retainedNetProfit >= 0 ? '#15803d' : '#dc2626' }}>{fmt.format(retainedNetProfit)}</strong>
            </div>
            <div className="report-net-total">
              <span>Total Liabilities &amp; Equity</span>
              <span style={{ color: '#0f172a' }}>{fmt.format(totalLiabAndEquity)}</span>
            </div>
          </div>
        </div>}

        {reportTab === 'cost_centre' && (<>
        <h4>Cost Centre P&amp;L Bifurcation (HO / Trading / Factory)</h4>
        {ccRows.length === 0 ? (
          <PanelEmpty text="No cost centres configured for P&L bifurcation." />
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Cost Centre</th>
                  <th>Code</th>
                  <th>Income</th>
                  <th>Expenses</th>
                  <th>Net Profit / (Loss)</th>
                  <th>Margin %</th>
                </tr>
              </thead>
              <tbody>
                {ccRows.map((row) => {
                  const inc = Number(row.income || 0);
                  const exp = Number(row.expenses || 0);
                  const net = Number(row.net || 0);
                  const margin = inc > 0 ? `${((net / inc) * 100).toFixed(1)}%` : '—';
                  return (
                    <tr key={row.code}>
                      <td style={{ fontWeight: 600, color: '#0f172a' }}>{row.name}</td>
                      <td className="mono">{row.code}</td>
                      <td>{fmt.format(inc)}</td>
                      <td>{fmt.format(exp)}</td>
                      <td style={{ fontWeight: 700, color: net >= 0 ? '#15803d' : '#dc2626' }}>{fmt.format(net)}</td>
                      <td><span className={`status ${net >= 0 ? 'posted' : 'unpaid'}`}>{margin}</span></td>
                    </tr>
                  );
                })}
                <tr style={{ background: '#f8fafc', fontWeight: 700 }}>
                  <td>Consolidated Total</td>
                  <td className="mono">ALL</td>
                  <td>{fmt.format(ccTotals.income)}</td>
                  <td>{fmt.format(ccTotals.expenses)}</td>
                  <td style={{ color: ccTotals.net >= 0 ? '#15803d' : '#dc2626' }}>{fmt.format(ccTotals.net)}</td>
                  <td>{ccTotals.income > 0 ? `${((ccTotals.net / ccTotals.income) * 100).toFixed(1)}%` : '—'}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
        </>)}

        {reportTab === 'aging' && <AgingReportPanel company={company} />}

        {reportTab === 'trial_balance' && (<>
        <h4>Trial Balance</h4>{tbRows.length === 0 ? <PanelEmpty text="No posted ledger entries." /> : <div className="table-scroll"><table><thead><tr><th>Code</th><th>Account</th><th>Type</th><th>Debit</th><th>Credit</th><th>Balance</th></tr></thead><tbody>
          {tbRows.map((row) => <tr key={row.code}><td className="mono">{row.code}</td><td>{row.account}</td><td><span className="status neutral">{row.type}</span></td><td>{fmt.format(Number(row.debit))}</td><td>{fmt.format(Number(row.credit))}</td><td style={{ fontWeight: 600 }}>{fmt.format(Number(row.balance))}</td></tr>)}
          <tr style={{ background: '#f8fafc', fontWeight: 700 }}>
            <td colSpan={3}>Total Trial Balance</td>
            <td>{fmt.format(tbTotals.debit)}</td>
            <td>{fmt.format(tbTotals.credit)}</td>
            <td><span className={`status ${Math.abs(tbTotals.debit - tbTotals.credit) < 0.005 ? 'posted' : 'unpaid'}`}>{Math.abs(tbTotals.debit - tbTotals.credit) < 0.005 ? 'Dr == Cr' : fmt.format(tbTotals.debit - tbTotals.credit)}</span></td>
          </tr>
        </tbody></table></div>}
        </>)}
      </>}
      {module === 'tax' && <>
        {data.tax_summary && (
          <div className="opening-cards" style={{ marginBottom: '14px' }}>
            <div>
              <strong>Output Tax Payable</strong>
              <small style={{ fontSize: '15px', fontWeight: 800, color: '#b91c1c' }}>{fmt.format(Number(data.tax_summary.output_tax || 0))}</small>
              <small>CGST {fmt.format(Number(data.tax_summary.output_cgst || 0))} · SGST {fmt.format(Number(data.tax_summary.output_sgst || 0))} · IGST {fmt.format(Number(data.tax_summary.output_igst || 0))}</small>
            </div>
            <div>
              <strong>Input Tax Credit (ITC)</strong>
              <small style={{ fontSize: '15px', fontWeight: 800, color: '#0369a1' }}>{fmt.format(Number(data.tax_summary.input_itc || 0))}</small>
              <small>CGST {fmt.format(Number(data.tax_summary.input_cgst || 0))} · SGST {fmt.format(Number(data.tax_summary.input_sgst || 0))} · IGST {fmt.format(Number(data.tax_summary.input_igst || 0))}</small>
            </div>
            <div>
              <strong>Net Tax Payable</strong>
              <small style={{ fontSize: '15px', fontWeight: 800, color: '#0f172a' }}>{fmt.format(Number(data.tax_summary.net_payable || 0))}</small>
              <small>Output Tax minus Eligible ITC</small>
            </div>
            <div>
              <strong>ITC Carry Forward</strong>
              <small style={{ fontSize: '15px', fontWeight: 800, color: '#15803d' }}>{fmt.format(Number(data.tax_summary.itc_carry_forward || 0))}</small>
              <small>Available input tax credit</small>
            </div>
          </div>
        )}
        {data.tax_register.length === 0 ? <PanelEmpty text="No posted taxable vouchers in this period." /> : <div className="table-scroll"><table><thead><tr><th>Date</th><th>Voucher</th><th>Party</th><th>Gross</th><th>Base</th><th>Tax</th><th>Other Cuts</th><th>Status</th></tr></thead><tbody>
          {data.tax_register.map((row) => <tr key={row.number}><td>{row.date}</td><td className="mono">{row.number}</td><td>{row.party || '—'}</td><td>{fmt.format(Number(row.gross))}</td><td>{fmt.format(Number(row.base))}</td><td>{fmt.format(Number(row.tax))}</td><td>{fmt.format(Number(row.other_cuts))}</td><td><span className={`status ${String(row.status || 'unpaid').toLowerCase()}`}>{row.status}</span></td></tr>)}
        </tbody></table></div>}
      </>}
    </>}
  </section>;
}

type ReportData = {
  profit_and_loss: { income: string; expenses: string; net: string };
  pnl_accounts?: { code: string; account: string; type: 'INCOME' | 'EXPENSE'; amount: string }[];
  cost_centre_pnl?: { code: string; name: string; income: string; expenses: string; net: string }[];
  balance_sheet: Record<string, string>;
  trial_balance: { code: string; account: string; type: string; debit: string; credit: string; balance: string }[];
  tax_summary?: {
    output_tax: string; input_itc: string; net_payable: string; itc_carry_forward: string;
    output_cgst: string; output_sgst: string; output_igst: string; output_hst: string;
    input_cgst: string; input_sgst: string; input_igst: string; input_hst: string;
  };
  tax_register: { date: string; number: string; party: string; gross: string; base: string; tax: string; other_cuts: string; status: string }[];
};

export function PayrollPanel(props: PanelProps & { canPay: boolean }) {
  const [workers, setWorkers] = useState<Party[]>([]);
  const [runs, setRuns] = useState<PayrollRun[]>([]);
  const [form, setForm] = useState({
    period_start: today().slice(0, 8) + '01', period_end: today(), worker_id: '',
    calc_mode: 'MONTHLY' as 'MONTHLY' | 'PER_DAY', days_worked: '26', daily_rate: '',
    gross_amount: '', tax_amount: '0', other_cuts: '0', pay_from_account: '1010',
  });
  const [workerName, setWorkerName] = useState('');
  const [salaryLines, setSalaryLines] = useState<{ worker_id: number; worker: string; gross_amount: string; tax_amount: string; other_cuts: string }[]>([]);
  const [slips, setSlips] = useState<PayslipPrintData[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [idemKey, setIdemKey] = useState(() => newIdemKey());
  const refresh = async () => {
    const [workerRows, payrollRows] = await Promise.all([
      request<Party[]>(`/companies/${props.company.id}/parties/?type=WORKER`),
      request<PayrollRun[]>(`/companies/${props.company.id}/payroll/`),
    ]);
    setWorkers(workerRows);
    setRuns(payrollRows);
  };
  useEffect(() => {
    void refresh().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Could not load payroll.'));
  }, [props.company.id]);
  const createWorker = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await request(`/companies/${props.company.id}/parties/`, { method: 'POST', body: JSON.stringify({ party_type: 'WORKER', name: workerName }) });
      setWorkerName('');
      await refresh();
      props.onMessage('Staff / Worker added.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not add worker.'); }
    finally { setBusy(false); }
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (salaryLines.length === 0) throw new Error('Add at least one worker to the salary sheet.');
      await request(`/companies/${props.company.id}/payroll/`, {
        method: 'POST',
        headers: { 'Idempotency-Key': idemKey },
        body: JSON.stringify({
          period_start: form.period_start, period_end: form.period_end,
          cost_centre: props.staffLocked ? props.company.default_cost_centre : props.costCentre === 'ALL' ? 'HO' : props.costCentre,
          pay_from_account: form.pay_from_account,
          workers: salaryLines.map(({ worker_id, gross_amount, tax_amount, other_cuts }) => ({
            worker_id, gross_amount, tax_amount, other_cuts,
          })),
        }),
      });
      setIdemKey(newIdemKey());
      await refresh();
      await props.onRefresh();
      setForm({ ...form, daily_rate: '', gross_amount: '', tax_amount: '0', other_cuts: '0' });
      setSalaryLines([]);
      props.onMessage('Salary draft created. It has no General Ledger effect until an authorized user approves payment.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not create salary draft.'); }
    finally { setBusy(false); }
  };
  const effectiveGross = form.calc_mode === 'PER_DAY'
    ? (Number(form.days_worked || 0) * Number(form.daily_rate || 0)).toFixed(2)
    : form.gross_amount;
  const effectiveNet = Math.max(0, Number(effectiveGross || 0) - Number(form.tax_amount || 0) - Number(form.other_cuts || 0));
  const stageSalaryLine = () => {
    const worker = workers.find((item) => String(item.id) === form.worker_id);
    if (!worker || Number(effectiveGross) <= 0) {
      setError('Select a Staff / Worker and enter a positive gross salary (or days × daily rate) before adding the line.');
      return;
    }
    if (salaryLines.some((line) => line.worker_id === worker.id)) {
      setError('A worker can appear only once in this salary sheet.');
      return;
    }
    setError('');
    setSalaryLines((lines) => [...lines, {
      worker_id: worker.id, worker: worker.name, gross_amount: String(effectiveGross),
      tax_amount: form.tax_amount || '0', other_cuts: form.other_cuts || '0',
    }]);
    setForm({ ...form, worker_id: '', daily_rate: '', gross_amount: '', tax_amount: '0', other_cuts: '0' });
  };
  const payRun = async (run: PayrollRun, lineIds?: number[]) => {
    setBusy(true);
    setError('');
    try {
      await request(`/companies/${props.company.id}/payroll/${run.id}/pay/`, {
        method: 'POST', body: JSON.stringify(lineIds ? { line_ids: lineIds } : {}),
      });
      await refresh();
      await props.onRefresh();
      props.onMessage('Selected salary vouchers approved and paid from the verified live Cash / Bank balance.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not pay salary run.'); }
    finally { setBusy(false); }
  };
  const toSlipData = (run: PayrollRun, worker: PayrollRun['workers'][number]): PayslipPrintData => ({
    employee: { name: worker.worker },
    payPeriod: `${run.period_start} — ${run.period_end}`,
    paymentDate: run.period_end,
    currency: props.company.currency,
    grossAmount: Number(worker.gross),
    baseAmount: Number(worker.gross),
    taxAmount: Number(worker.tax),
    otherCuts: Number(worker.other_cuts),
    netPay: Number(worker.net),
    status: worker.voucher_status === 'POSTED' ? 'PAID' : 'UNPAID',
  });
  return <>
    <section className="panel">
      <div className="panel-heading"><div><h3>Petty Cash, Advances &amp; Salary</h3><p>Salary vouchers are temporary drafts until approved and checked against live cash / bank balance.</p></div><span className="draft-badge">TMP-SAL / TMP-EXP</span></div>
      {error && <div className="error-box">{error}</div>}
      <form className="form-grid" onSubmit={(event) => void createWorker(event)}><label className="form-wide">Add worker / staff party<input required value={workerName} onChange={(event) => setWorkerName(event.target.value)} /></label><button className="button secondary" disabled={busy}>{busy ? 'Adding…' : 'Add worker'}</button></form>
      <form className="form-grid" onSubmit={(event) => void submit(event)}>
        <label>Period start<input type="date" required value={form.period_start} onChange={(event) => setForm({ ...form, period_start: event.target.value })} /></label>
        <label>Period end<input type="date" required value={form.period_end} onChange={(event) => setForm({ ...form, period_end: event.target.value })} /></label>
        <label>Staff / Worker<select value={form.worker_id} onChange={(event) => setForm({ ...form, worker_id: event.target.value })}><option value="">Select Staff / Worker</option>{workers.map((worker) => <option key={worker.id} value={worker.id}>{worker.name}</option>)}</select></label>
        <label>Calculation basis<select value={form.calc_mode} onChange={(event) => setForm({ ...form, calc_mode: event.target.value as 'MONTHLY' | 'PER_DAY' })}><option value="MONTHLY">Monthly Fixed Salary</option><option value="PER_DAY">Per-Day Wage (Days × Rate)</option></select></label>
        {form.calc_mode === 'PER_DAY' ? (
          <>
            <label>Days worked<input type="number" min="0.5" step="0.5" value={form.days_worked} onChange={(event) => setForm({ ...form, days_worked: event.target.value })} /></label>
            <label>Daily rate ({props.company.currency})<input type="number" min="0.01" step="0.01" value={form.daily_rate} onChange={(event) => setForm({ ...form, daily_rate: event.target.value })} /></label>
          </>
        ) : (
          <label>Gross salary ({props.company.currency})<input type="number" min="0.01" step="0.01" value={form.gross_amount} onChange={(event) => setForm({ ...form, gross_amount: event.target.value })} /></label>
        )}
        <label>Tax withheld<input type="number" min="0" step="0.01" value={form.tax_amount} onChange={(event) => setForm({ ...form, tax_amount: event.target.value })} /></label>
        <label>Other cuts / advance recovery<input type="number" min="0" step="0.01" value={form.other_cuts} onChange={(event) => setForm({ ...form, other_cuts: event.target.value })} /></label>
        <label>Pay from<select value={form.pay_from_account} onChange={(event) => setForm({ ...form, pay_from_account: event.target.value })}>{props.company.accounts.filter((account) => account.is_cash_or_bank || ['1000', '1010'].includes(account.code)).map((account) => <option key={account.code} value={account.code}>{account.code} · {account.name}</option>)}</select></label>
        <div className="form-actions">
          <span>Cost centre: {props.staffLocked ? props.company.default_cost_centre : props.costCentre} · Net Payable: <strong>{money(props.company.currency).format(effectiveNet)}</strong></span>
          <div className="button-row">
            <button type="button" className="button secondary" disabled={busy} onClick={stageSalaryLine}>Add worker to sheet</button>
            <button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Create salary draft'}</button>
          </div>
        </div>
      </form>
      {salaryLines.length > 0 && <div className="table-scroll"><table><thead><tr><th>Worker</th><th>Gross</th><th>Tax</th><th>Other cuts</th><th>Net</th><th></th></tr></thead><tbody>
        {salaryLines.map((line) => <tr key={line.worker_id}><td>{line.worker}</td><td>{line.gross_amount}</td><td>{line.tax_amount}</td><td>{line.other_cuts}</td><td>{Math.max(0, Number(line.gross_amount) - Number(line.tax_amount) - Number(line.other_cuts)).toFixed(2)}</td><td><button type="button" className="button secondary small-button" onClick={() => setSalaryLines((current) => current.filter((item) => item.worker_id !== line.worker_id))}>Remove</button></td></tr>)}
      </tbody></table></div>}
      <h4>Salary sheets</h4>{runs.length === 0 ? <PanelEmpty text="No salary sheets created." /> : runs.map((run) => <div className="payroll-run" key={run.id}>
        <div className="panel-heading">
          <strong>{run.period_start} — {run.period_end} · {run.cost_centre} · <span className={`status ${String(run.status || 'draft').toLowerCase()}`}>{run.status}</span></strong>
          <div className="button-row">
            {run.workers.length > 0 && (
              <button type="button" className="button secondary small-button" onClick={() => setSlips(run.workers.map((w) => toSlipData(run, w)))}>
                <Printer size={14} /> Print All Payslips (3/page A4)
              </button>
            )}
            {props.canPay && run.workers.some((worker) => worker.voucher_status === 'DRAFT') && (
              <button type="button" className="button primary small-button" disabled={busy} onClick={() => void payRun(run)}>Pay all eligible workers</button>
            )}
          </div>
        </div>
        <div className="table-scroll"><table><thead><tr><th>Worker</th><th>Gross</th><th>Tax</th><th>Other cuts</th><th>Net</th><th>Voucher</th><th>Action</th></tr></thead><tbody>
          {run.workers.map((worker) => <tr key={worker.id}><td>{worker.worker}</td><td>{worker.gross}</td><td>{worker.tax}</td><td>{worker.other_cuts}</td><td>{worker.net}</td><td className="mono">{worker.voucher}</td><td><div className="button-row">{props.canPay && worker.voucher_status === 'DRAFT' && <button type="button" className="button primary small-button" disabled={busy} onClick={() => void payRun(run, [worker.id])}>Pay</button>}<button type="button" className="button secondary small-button" onClick={() => setSlips([toSlipData(run, worker)])}><Printer size={14} />Payslip</button></div></td></tr>)}
        </tbody></table></div>
      </div>)}
    </section>
    {slips && <div className="print-preview"><button className="button secondary" onClick={() => setSlips(null)}>Close payslip preview</button><PayslipPrint company={{ name: props.company.name }} slips={slips} /></div>}
  </>;
}

type PayrollRun = {
  id: number; period_start: string; period_end: string; cost_centre: string; status: string;
  workers: { id: number; worker: string; gross: string; tax: string; other_cuts: string; net: string; voucher: string; voucher_status: string }[];
};

export function ReconciliationPanel({ company, vouchers, onMessage }: {
  company: CompanyDetails; vouchers: Voucher[]; onMessage: (value: string) => void;
}) {
  const [rows, setRows] = useState<Reconciliation[]>([]);
  const [form, setForm] = useState({ voucher_id: '', bank_account: '1000', utr_or_cheque: '', cleared_date: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = async () => setRows(await request<Reconciliation[]>(`/companies/${company.id}/bank-reconciliation/`));
  useEffect(() => {
    void refresh().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Could not load bank reconciliation.'));
  }, [company.id]);
  const posted = vouchers.filter((voucher) => voucher.status === 'POSTED' && ['PAY', 'REC'].includes(voucher.type));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await request(`/companies/${company.id}/bank-reconciliation/`, {
        method: 'POST',
        body: JSON.stringify({ ...form, voucher_id: Number(form.voucher_id), cleared_date: form.cleared_date || null }),
      });
      setForm({ ...form, voucher_id: '', utr_or_cheque: '', cleared_date: '' });
      await refresh();
      onMessage('Bank reconciliation reference saved.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not reconcile transaction.'); }
    finally { setBusy(false); }
  };
  return <section className="panel">
    <div className="panel-heading"><div><h3>Bank Reconciliation</h3><p>Customer receipts and supplier payments are matched by UTR / cheque and cleared date.</p></div></div>
    {error && <div className="error-box">{error}</div>}
    <form className="form-grid" onSubmit={(event) => void submit(event)}>
      <label>Posted payment / receipt<select required value={form.voucher_id} onChange={(event) => setForm({ ...form, voucher_id: event.target.value })}><option value="">Select posted transaction</option>{posted.map((voucher) => <option key={voucher.id} value={voucher.id}>{voucher.number} · {voucher.date} · {voucher.party} · {voucher.gross}</option>)}</select></label>
      <label>Bank account<select value={form.bank_account} onChange={(event) => setForm({ ...form, bank_account: event.target.value })}>{company.accounts.filter((account) => account.is_cash_or_bank || ['1000', '1010'].includes(account.code)).map((account) => <option key={account.code} value={account.code}>{account.code} · {account.name}</option>)}</select></label>
      <label>UTR / Cheque No<input required value={form.utr_or_cheque} onChange={(event) => setForm({ ...form, utr_or_cheque: event.target.value })} /></label>
      <label>Cleared date<input type="date" value={form.cleared_date} onChange={(event) => setForm({ ...form, cleared_date: event.target.value })} /></label>
      <div className="form-actions"><span>Leave cleared date blank to keep pending.</span><button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save reconciliation'}</button></div>
    </form>
    {rows.length === 0 ? <PanelEmpty text="No reconciliations recorded." /> : <div className="table-scroll"><table><thead><tr><th>Date</th><th>Voucher</th><th>Party</th><th>Amount</th><th>Bank account</th><th>UTR / Cheque</th><th>Cleared date</th><th>Status</th></tr></thead><tbody>
      {rows.map((row) => <tr key={row.id}><td>{row.date}</td><td className="mono">{row.number}</td><td>{row.party}</td><td>{row.amount}</td><td>{row.bank_account}</td><td className="mono">{row.utr_or_cheque}</td><td>{row.cleared_date || '—'}</td><td><span className={`status ${String(row.status || 'pending').toLowerCase()}`}>{row.status}</span></td></tr>)}
    </tbody></table></div>}
  </section>;
}

type Reconciliation = { id: number; number: string; date: string; party: string; amount: string; bank_account: string; utr_or_cheque: string; cleared_date: string; status: string };

const moduleLabels: [ModuleKey, string][] = [
  ['approvals', 'Approvals & Query Hub'], ['petty_cash', 'Petty Cash, Advances & Salary'],
  ['crm', 'CRM (Leads, Follow-ups, WA & Email)'],
  ['selling', 'Selling (Challan & Invoice)'], ['buying', 'Buying (Bills & Inward Lots)'],
  ['customers', 'Customers (Debtors)'], ['suppliers', 'Suppliers (Creditors)'],
  ['returns', 'Credit & Debit Notes (Returns)'], ['stock', 'Stock Items & Master'],
  ['stock_ledger', 'Stock Movement Ledger (Lot-Wise)'], ['production', 'Factory BOM & Production Orders'],
  ['payments', 'Payments & Bank Reconciliation'], ['capital', 'Partner Capital, Fixed Assets & Loans (in Settings)'],
  ['ledger', 'General Ledger & Folders'], ['reports', 'P&L, Balance Sheet & Trial Balance'],
  ['tax', 'GST / HST Tax Returns & Register'], ['users', 'Users Management & RBAC'],
  ['settings', 'Company Settings, Opening Balances & Audit Trail'],
];

type Member = {
  id: number; username: string; email: string; role: string; cost_centre: string | null;
  first_name: string; last_name: string; phone: string; address: string;
  approval_limit: string; permissions: ModuleKey[]; company_ids?: number[]; active: boolean;
};
type Signup = {
  id: number; username: string; email: string; requested_cost_centre: string; created_at: string;
  request_type?: 'SIGNUP' | 'PROFILE_UPDATE';
  requested_role?: string;
  profile_data?: { full_name?: string; phone?: string; email?: string; address?: string };
};
const CROSS_COMPANY_ROLES = ['ADMIN', 'OWNER', 'CA', 'CEO', 'GM'];
type RoleLimits = { MANAGER: string; GM: string; CEO: string; CA: string };
const makeTempPassword = () => {
  // 12-char unambiguous cryptographically random password (no predictable prefix)
  const alphabet = 'ACDEFGHJKMNPQRTUVWXYacdefghjkmnpqrtuvwxy34679@#$';
  const limit = Math.floor(256 / alphabet.length) * alphabet.length;
  let out = '';
  while (out.length < 12) {
    const buf = crypto.getRandomValues(new Uint8Array(16));
    for (const byte of buf) {
      if (byte < limit && out.length < 12) out += alphabet[byte % alphabet.length];
    }
  }
  return out;
};

const ALL_MODULE_KEYS: ModuleKey[] = moduleLabels.map(([key]) => key);

const buildAutoUserPrefix = (role: string, costCentre: string) => {
  const upperRole = String(role || 'STAFF').toUpperCase();
  if (upperRole !== 'STAFF') return `${upperRole.toLowerCase()}_`;
  const upperCentre = String(costCentre || 'HO').toUpperCase();
  if (upperCentre === 'FACTORY') return 'factory_staff_';
  if (upperCentre === 'TRADING') return 'sales_staff_';
  if (upperCentre === 'HO') return 'ho_staff_';
  return `${upperCentre.toLowerCase()}_staff_`;
};

const buildAutoUsername = (role: string, costCentre: string, fullName: string) => {
  const prefix = buildAutoUserPrefix(role, costCentre);
  const firstToken = fullName.trim().split(/\s+/)[0] || '';
  const cleanName = firstToken.toLowerCase().replace(/[^a-z0-9]/g, '');
  return `${prefix}${cleanName}`;
};

function getEffectivePermissions(member: Pick<Member, 'role' | 'permissions'>): ModuleKey[] {
  const role = String(member.role || '').toUpperCase();
  if (role === 'ADMIN' || role === 'OWNER') return ALL_MODULE_KEYS;
  if (Array.isArray(member.permissions)) return member.permissions;
  if (role === 'ACCOUNTANT' || role === 'CA') {
    return ALL_MODULE_KEYS.filter((key) => !['users', 'settings'].includes(key));
  }
  if (role === 'STAFF') {
    return ['petty_cash', 'selling', 'buying', 'customers', 'suppliers', 'returns', 'stock', 'stock_ledger', 'production'];
  }
  return ['approvals', 'ledger', 'reports', 'tax'];
}

export function UserAccessPanel({ company, onMessage, onRefreshCompanies, currentUserId }: {
  company: CompanyDetails; onMessage: (value: string) => void; onRefreshCompanies: () => Promise<void>; currentUserId: number;
}) {
  const [members, setMembers] = useState<Member[]>([]);
  const [signups, setSignups] = useState<Signup[]>([]);
  const [adminCompanies, setAdminCompanies] = useState<Company[]>([]);
  const [form, setForm] = useState({
    username: 'ho_staff_', full_name: '', phone: '', address: '', email: '', role: 'STAFF',
    cost_centre: 'HO', temporary_password: makeTempPassword(), approval_limit: '0.00',
  });
  const [usernameManual, setUsernameManual] = useState(false);
  const [permissions, setPermissions] = useState<ModuleKey[]>(['selling', 'stock', 'stock_ledger']);
  const [editing, setEditing] = useState<Member | null>(null);
  const [editPermissions, setEditPermissions] = useState<ModuleKey[]>([]);
  const [detailModal, setDetailModal] = useState<(Member & { full_name: string }) | null>(null);
  const [resetModal, setResetModal] = useState<{ member: Member; password: string } | null>(null);
  const [showResetPw, setShowResetPw] = useState(true);
  const [viewPwModal, setViewPwModal] = useState<{
    member: Member;
    loading: boolean;
    password: string;
    has_password: boolean;
    show: boolean;
    error: string;
  } | null>(null);
  const [tempPassword, setTempPassword] = useState('');
  const [copiedTemp, setCopiedTemp] = useState(false);
  const [limits, setLimits] = useState<RoleLimits>({ MANAGER: '25000.00', GM: '100000.00', CEO: '500000.00', CA: '1000000.00' });
  const [activeTab, setActiveTab] = useState<'users' | 'create' | 'limits'>('users');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const admin = ['ADMIN', 'OWNER'].includes(company.role || '');
  const refreshMembers = async () => {
    if (!admin) return;
    const [users, queue, allCompanies] = await Promise.all([
      request<Member[]>(`/companies/${company.id}/users/`),
      request<Signup[]>(`/companies/${company.id}/signups/`),
      request<Company[]>('/companies/'),
    ]);
    setMembers(users);
    setSignups(queue);
    setAdminCompanies(allCompanies.filter((item) => ['ADMIN', 'OWNER'].includes(item.role || '') || item.id === company.id));
    const result = await request<{ limits: RoleLimits }>(`/companies/${company.id}/approval-limits/`);
    setLimits(result.limits);
  };
  useEffect(() => {
    void refreshMembers().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Could not load user access.'));
  }, [company.id, admin]);
  const create = async (event: FormEvent) => {
    event.preventDefault();
    const fallbackDial = defaultPhoneCode(company);
    if (!isValidPhoneDigits(form.phone, fallbackDial)) {
      setError('Phone number must be exactly 10 numeric digits.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await request<{ id: number; temporary_password: string; message: string }>(`/companies/${company.id}/users/`, {
        method: 'POST', body: JSON.stringify({ ...form, permissions }),
      });
      setTempPassword(result.temporary_password || '');
      if (result.temporary_password) {
        setCopiedTemp(true);
        if (navigator.clipboard) {
          await navigator.clipboard.writeText(result.temporary_password).catch(() => undefined);
        }
      }
      setForm({
        username: 'ho_staff_', full_name: '', phone: '', address: '', email: '', role: 'STAFF',
        cost_centre: 'HO', temporary_password: makeTempPassword(), approval_limit: '0.00',
      });
      setUsernameManual(false);
      await refreshMembers();
      onMessage(result.message);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not create user.'); }
    finally { setBusy(false); }
  };
  const updateMember = async (member: Member & { full_name?: string }, explicitPermissions?: ModuleKey[]) => {
    const fallbackDial = defaultPhoneCode(company);
    if (!isValidPhoneDigits(member.phone, fallbackDial)) {
      setError('Phone number must be exactly 10 numeric digits.');
      return;
    }
    const splitName = (member.full_name !== undefined ? member.full_name : [member.first_name, member.last_name].filter(Boolean).join(' ')).trim();
    const [firstPart, ...restParts] = splitName ? splitName.split(/\s+/) : [''];
    const firstName = firstPart || '';
    const lastName = restParts.join(' ');
    setBusy(true);
    setError('');
    try {
      const nextPerms = explicitPermissions ?? getEffectivePermissions(member);
      const targetCentre = member.role === 'STAFF'
        ? (member.cost_centre || company.cost_centres[0]?.code || 'HO')
        : null;
      const targetCompanyIds = CROSS_COMPANY_ROLES.includes(member.role)
        ? Array.from(new Set([...(member.company_ids || [company.id]), company.id]))
        : [company.id];
      await request(`/companies/${company.id}/users/${member.id}/`, {
        method: 'PATCH',
        body: JSON.stringify({
          user_id: member.id, role: member.role, cost_centre: targetCentre,
          approval_limit: member.approval_limit, permissions: nextPerms, active: member.active,
          first_name: firstName, last_name: lastName, email: member.email,
          phone: member.phone, address: member.address || '',
          company_ids: targetCompanyIds,
        }),
      });
      setEditing(null);
      setDetailModal(null);
      await Promise.all([refreshMembers(), onRefreshCompanies()]);
      onMessage(`User details and access updated for ${member.username}.`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update company user.'); }
    finally { setBusy(false); }
  };
  const review = async (id: number, action: 'APPROVE' | 'REJECT') => {
    setBusy(true);
    try {
      await request(`/companies/${company.id}/signups/${id}/review/`, { method: 'POST', body: JSON.stringify({ action }) });
      await refreshMembers();
      onMessage(action === 'APPROVE' ? 'Request approved and applied.' : 'Request rejected.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not review request.'); }
    finally { setBusy(false); }
  };
  const saveLimits = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await request<{ limits: RoleLimits }>(`/companies/${company.id}/approval-limits/`, {
        method: 'POST', body: JSON.stringify({ limits }),
      });
      setLimits(result.limits);
      onMessage(`Approval limits saved in ${company.currency}.`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save approval limits.'); }
    finally { setBusy(false); }
  };
  const saveApproval = async (member: Member, active: boolean) => {
    setBusy(true);
    setError('');
    try {
      await request(`/companies/${company.id}/users/`, {
        method: 'PATCH',
        body: JSON.stringify({
          user_id: member.id, role: member.role, cost_centre: member.cost_centre,
          approval_limit: member.approval_limit, permissions: member.permissions, active,
          first_name: member.first_name, last_name: member.last_name, email: member.email, phone: member.phone,
        }),
      });
      await refreshMembers();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update user status.'); }
    finally { setBusy(false); }
  };
  const resetPassword = (member: Member) => {
    setError('');
    setCopiedTemp(false);
    setShowResetPw(true);
    setResetModal({ member, password: makeTempPassword() });
  };
  const submitResetPassword = async (event: FormEvent) => {
    event.preventDefault();
    if (!resetModal) return;
    const cleanPw = resetModal.password.trim();
    if (cleanPw.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await request(`/companies/${company.id}/users/`, {
        method: 'PATCH',
        body: JSON.stringify({ user_id: resetModal.member.id, reset_password: cleanPw }),
      });
      setTempPassword(cleanPw);
      if (navigator.clipboard) await navigator.clipboard.writeText(cleanPw).catch(() => undefined);
      setCopiedTemp(true);
      onMessage(`Password reset for ${resetModal.member.username}. New password is ready to use.`);
      setResetModal(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not reset the password.');
    } finally {
      setBusy(false);
    }
  };
  const openViewPassword = async (member: Member) => {
    setCopiedTemp(false);
    setViewPwModal({ member, loading: true, password: '', has_password: false, show: true, error: '' });
    try {
      const data = await request<{ username: string; password: string; has_password: boolean }>(
        `/companies/${company.id}/users/${member.id}/view-password/`,
      );
      setViewPwModal({
        member,
        loading: false,
        password: data.password || '',
        has_password: Boolean(data.has_password),
        show: true,
        error: '',
      });
    } catch (reason) {
      setViewPwModal({
        member,
        loading: false,
        password: '',
        has_password: false,
        show: true,
        error: reason instanceof Error ? reason.message : 'Could not retrieve saved password.',
      });
    }
  };
  const beginEdit = (member: Member) => {
    setError('');
    setDetailModal(null);
    setEditing({ ...member });
    setEditPermissions(getEffectivePermissions(member));
  };
  const openDetailModal = (member: Member) => {
    setError('');
    setEditing(null);
    setDetailModal({
      ...member,
      full_name: [member.first_name, member.last_name].filter(Boolean).join(' '),
      cost_centre: member.role === 'STAFF' ? (member.cost_centre || company.cost_centres[0]?.code || 'HO') : member.cost_centre,
      company_ids: member.company_ids && member.company_ids.length > 0 ? member.company_ids : [company.id],
    });
  };
  const roleOptions = ['STAFF', 'ACCOUNTANT', 'CA', 'MANAGER', 'GM', 'CEO', 'OWNER', 'ADMIN'];
  const tabButtonStyle = (selected: boolean) => ({
    display: 'inline-flex',
    alignItems: 'center',
    gap: '7px',
    padding: '9px 16px',
    borderRadius: '8px',
    border: selected ? '1px solid #0f172a' : '1px solid #cbd5e1',
    background: selected ? '#0f172a' : '#f8fafc',
    color: selected ? '#ffffff' : '#1e293b',
    fontWeight: selected ? 700 : 600,
    fontSize: '13px',
    cursor: 'pointer',
    transition: 'all 0.15s ease',
  } as const);
  return <section className="panel">
    <div className="panel-heading"><div><h3>Users Management &amp; RBAC</h3><p>Role, approval limits, cost-centre lock and explicit module permissions are enforced server-side.</p></div><span className="count-chip">{members.length} users</span></div>
    {admin && (
      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '18px', borderBottom: '1px solid #e2e8f0', paddingBottom: '14px' }}>
        <button type="button" style={tabButtonStyle(activeTab === 'users')} onClick={() => setActiveTab('users')}>
          <ShieldCheck size={15} /> Approved Users &amp; Access
        </button>
        <button type="button" style={tabButtonStyle(activeTab === 'create')} onClick={() => setActiveTab('create')}>
          <Plus size={15} /> + Create Sub-User
        </button>
        <button type="button" style={tabButtonStyle(activeTab === 'limits')} onClick={() => setActiveTab('limits')}>
          <Code2 size={15} /> Approval Limit Matrix
        </button>
      </div>
    )}
    {error && <div className="error-box">{error}</div>}
    {tempPassword && (
      <div className="notice" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        <span>
          New temporary password (share securely):{' '}
          <strong className="mono" style={{ fontSize: '16px', letterSpacing: '1px', background: '#ffffff', padding: '2px 8px', borderRadius: '6px', border: '1px solid #bae6fd' }}>
            {tempPassword}
          </strong>
        </span>
        <button
          type="button"
          className="button secondary small-button"
          onClick={() => {
            if (navigator.clipboard) {
              void navigator.clipboard.writeText(tempPassword).then(() => setCopiedTemp(true)).catch(() => undefined);
            }
          }}
        >
          {copiedTemp ? 'Copied Password!' : 'Copy Password'}
        </button>
      </div>
    )}
    {admin && activeTab === 'limits' && <div className="approval-matrix">
      <div className="panel-heading"><div><h3>Approval Limit Matrix</h3><p>Limits apply in {company.currency}; zero blocks approval at that role. Owner / Admin is unlimited.</p></div><button className="button primary" disabled={busy} onClick={() => void saveLimits()}>{busy ? 'Saving…' : 'Save Approval Limits'}</button></div>
      <div className="form-grid">{(['MANAGER', 'GM', 'CEO', 'CA'] as const).map((role) => <label key={role}>{role === 'GM' ? 'General Manager' : role} limit ({company.currency})
        <input type="number" min="0" step="0.01" value={limits[role]} onChange={(event) => setLimits({ ...limits, [role]: event.target.value })} />
      </label>)}<div className="role-notice"><strong>Owner / Admin</strong><span>UNLIMITED · Final authority</span></div></div>
    </div>}
    {admin && activeTab === 'create' && (
      <form className="user-create" onSubmit={(event) => void create(event)}><h3>Create Sub-User</h3><div className="form-grid">
        <label>
          Fixed User ID
          <input
            required
            value={form.username}
            onChange={(event) => {
              const val = event.target.value;
              if (!val) {
                setUsernameManual(false);
                setForm({ ...form, username: buildAutoUsername(form.role, form.cost_centre, form.full_name) });
              } else {
                setUsernameManual(true);
                setForm({ ...form, username: val });
              }
            }}
          />
          <small className="muted">Auto prefix: <code>{buildAutoUserPrefix(form.role, form.cost_centre)}</code> · editable override</small>
        </label>
        <label>
          Staff Full Name
          <input
            required
            value={form.full_name}
            onChange={(event) => {
              const nextName = event.target.value;
              setForm({
                ...form,
                full_name: nextName,
                username: usernameManual ? form.username : buildAutoUsername(form.role, form.cost_centre, nextName),
              });
            }}
          />
        </label>
        <PhoneWithCodeField
          value={form.phone}
          fallbackCode={defaultPhoneCode(company)}
          onChange={(nextPhone) => setForm({ ...form, phone: nextPhone })}
        />
        <label>Email ID<input type="email" required value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>
        <label>Address<input value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} placeholder="City / Plant / Unit address" /></label>
        <label>
          Role
          <select
            value={form.role}
            onChange={(event) => {
              const nextRole = event.target.value;
              setForm({
                ...form,
                role: nextRole,
                username: usernameManual ? form.username : buildAutoUsername(nextRole, form.cost_centre, form.full_name),
              });
            }}
          >
            {roleOptions.map((role) => <option key={role} value={role}>{role === 'OWNER' ? 'Owner Unlimited' : role}</option>)}
          </select>
        </label>
        <label>
          Cost Centre Lock
          <select
            disabled={form.role !== 'STAFF'}
            required={form.role === 'STAFF'}
            value={form.cost_centre}
            onChange={(event) => {
              const nextCentre = event.target.value;
              setForm({
                ...form,
                cost_centre: nextCentre,
                username: usernameManual ? form.username : buildAutoUsername(form.role, nextCentre, form.full_name),
              });
            }}
          >
            {company.cost_centres.map((centre) => <option key={centre.code} value={centre.code}>{centre.name} ({centre.code})</option>)}
          </select>
        </label>
        <label>Temp Password<div className="password-generator"><input required value={form.temporary_password} onChange={(event) => setForm({ ...form, temporary_password: event.target.value })} /><button type="button" className="button secondary small-button" onClick={() => setForm({ ...form, temporary_password: makeTempPassword() })}>Generate</button></div></label>
        <div className="form-actions"><span>Permissions {permissions.length}/{moduleLabels.length} · Staff is locked to this company and cost centre.</span><button className="button primary" disabled={busy}>Create &amp; Copy Login</button></div>
      </div>
        <h4>Permissions ({permissions.length}/{moduleLabels.length})</h4><div className="permission-grid">{moduleLabels.map(([key, title]) => <label key={key}><input type="checkbox" checked={permissions.includes(key)} onChange={(event) => setPermissions((current) => event.target.checked ? [...current, key] : current.filter((value) => value !== key))} />{title}</label>)}</div>
      </form>
    )}
    {admin && activeTab === 'users' && <>
      <h3 className="user-list-title">Approved / Active Users ({members.filter((member) => member.active).length})</h3><div className="user-card-grid user-grid">
        {members.filter((member) => member.active).map((member) => {
          const effectiveCount = getEffectivePermissions(member).length;
          const displayName = [member.first_name, member.last_name].filter(Boolean).join(' ') || member.username;
          const initials = `${member.first_name?.[0] || member.username[0]}${member.last_name?.[0] || ''}`.toUpperCase();
          const isAdminRole = ['ADMIN', 'OWNER'].includes(member.role);
          return <article className="user-card" key={member.id}>
            <button
              type="button"
              className="user-card-head"
              onClick={() => openDetailModal(member)}
              title="Click to view and edit user details"
              style={{ background: 'transparent', border: 'none', padding: 0, textAlign: 'left', cursor: 'pointer' }}
            >
              <span className="user-avatar">{initials}</span>
              <div>
                <strong title={displayName}>{displayName}</strong>
                <small title={`ID: ${member.username} · ${member.phone || 'No phone'} · ${member.email}`}>
                  ID: <b>{member.username}</b> · {member.phone || 'No phone'} · {member.email}
                </small>
                <small title={member.address || 'No address added'}>{member.address || '\u00A0'}</small>
              </div>
            </button>
            <div className="user-card-controls">
              <span className={`user-pill ${isAdminRole ? 'admin' : 'role'}`}>
                {member.role === 'OWNER' ? 'OWNER' : member.role}
              </span>
              <span className="user-pill unit">
                {member.cost_centre || 'All Centres'}
              </span>
              <span
                className="user-pill company"
                title={(member.company_ids && member.company_ids.length > 0
                  ? member.company_ids.map((cid) => adminCompanies.find((c) => c.id === cid)?.code || String(cid)).join(', ')
                  : (company.code || company.name))}
              >
                {member.company_ids && member.company_ids.length > 1
                  ? member.company_ids.map((cid) => adminCompanies.find((c) => c.id === cid)?.code || String(cid)).join(', ')
                  : (company.code || company.name)}
              </span>
              <button type="button" className="user-btn perm" onClick={() => beginEdit(member)}>
                <Lock size={13} /> Permissions ({effectiveCount}/{moduleLabels.length})
              </button>
              <button type="button" className="user-btn reset" disabled={busy} onClick={() => void resetPassword(member)}>
                <KeyRound size={13} /> Reset Password
              </button>
              <button type="button" className="user-btn viewpw" onClick={() => void openViewPassword(member)}>
                <Eye size={13} /> View Password
              </button>
              <button type="button" className="user-btn edit" onClick={() => openDetailModal(member)}>
                <Edit2 size={13} /> Edit &amp; Save
              </button>
              <button type="button" className="user-btn danger" disabled={busy || member.id === currentUserId} onClick={() => void saveApproval(member, false)}>
                Deactivate
              </button>
            </div>
          </article>;
        })}
      </div>
      {members.some((member) => !member.active) && <div className="opening-cards"><div><strong>Deactivated Users</strong><small>Membership is locked; historical vouchers remain unchanged.</small></div>{members.filter((member) => !member.active).map((member) => <div key={member.id}><strong>{member.username} · {member.role}</strong><button className="button secondary small-button" disabled={busy} onClick={() => void saveApproval(member, true)}>Reactivate</button></div>)}</div>}
      <h3 className="user-list-title">Pending Signups &amp; Profile Updates</h3>
      {signups.length === 0 ? (
        <p className="muted">No pending signup or profile update requests.</p>
      ) : (
        signups.map((item) => {
          const isProfileUpdate = item.request_type === 'PROFILE_UPDATE';
          return (
            <div className="role-notice" key={item.id}>
              <div>
                <span className={`status ${isProfileUpdate ? 'info' : 'draft'}`} style={{ marginRight: '8px' }}>
                  {isProfileUpdate ? 'PROFILE UPDATE' : 'NEW SIGNUP'}
                </span>
                <strong>{item.username}</strong>
                {isProfileUpdate && item.profile_data ? (
                  <span>
                    {' · '}
                    {[item.profile_data.full_name, item.profile_data.phone, item.profile_data.email || item.email, item.profile_data.address]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                ) : (
                  <span> · {item.email} · {item.requested_cost_centre}</span>
                )}
              </div>
              <span className="button-row">
                <button className="button primary small-button" disabled={busy} onClick={() => void review(item.id, 'APPROVE')}>Approve</button>
                <button className="button secondary small-button" disabled={busy} onClick={() => void review(item.id, 'REJECT')}>Reject</button>
              </span>
            </div>
          );
        })
      )}
    </>}
    {!admin && <p className="muted">Company administrators manage accounts and permissions. You can view this role guidance but cannot change membership.</p>}
    {detailModal && (
      <div
        className="modal-backdrop"
        style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', overflowY: 'auto' }}
        onClick={() => setDetailModal(null)}
      >
        <section
          className="modal-card"
          role="dialog"
          aria-modal="true"
          aria-labelledby="user-detail-modal-title"
          onClick={(event) => event.stopPropagation()}
        >
          <div className="dialog-heading">
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <span className="user-avatar">
                {`${detailModal.first_name?.[0] || detailModal.username[0]}${detailModal.last_name?.[0] || ''}`.toUpperCase()}
              </span>
              <div>
                <p className="eyebrow">USER DETAILS &amp; ACCESS</p>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <h2 id="user-detail-modal-title" style={{ margin: 0 }}>
                    {detailModal.full_name || detailModal.username}
                  </h2>
                  <span className="count-chip mono" title="Fixed User ID (Read-Only)">
                    User ID: {detailModal.username}
                  </span>
                </div>
              </div>
            </div>
            <button
              type="button"
              className="icon-button"
              aria-label="Close user details dialog"
              onClick={() => setDetailModal(null)}
            >
              <X size={16} />
            </button>
          </div>
          {error && <div className="error-box" style={{ marginBottom: '12px' }}>{error}</div>}
          <form
            className="form-grid"
            onSubmit={(event) => {
              event.preventDefault();
              void updateMember(detailModal);
            }}
          >
            <label>
              User ID (Read-Only)
              <input readOnly disabled value={detailModal.username} className="mono" />
            </label>
            <label>
              Role
              <select
                value={detailModal.role}
                onChange={(event) => {
                  const nextRole = event.target.value;
                  const multiAllowed = CROSS_COMPANY_ROLES.includes(nextRole);
                  setDetailModal({
                    ...detailModal,
                    role: nextRole,
                    cost_centre: nextRole === 'STAFF' ? (detailModal.cost_centre || company.cost_centres[0]?.code || 'HO') : null,
                    company_ids: multiAllowed ? (detailModal.company_ids || [company.id]) : [company.id],
                  });
                }}
              >
                {roleOptions.map((role) => (
                  <option key={role} value={role}>
                    {role === 'OWNER' ? 'Owner / Admin (UNLIMITED)' : role}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Cost Centre Lock
              <select
                disabled={detailModal.role !== 'STAFF'}
                value={detailModal.cost_centre || ''}
                onChange={(event) => setDetailModal({ ...detailModal, cost_centre: event.target.value || null })}
              >
                <option value="">All centres</option>
                {company.cost_centres.map((centre) => (
                  <option key={centre.code} value={centre.code}>{centre.name} ({centre.code})</option>
                ))}
              </select>
            </label>
            <label>
              Full Name
              <input
                required
                value={detailModal.full_name}
                onChange={(event) => setDetailModal({ ...detailModal, full_name: event.target.value })}
                placeholder="Enter full name"
              />
            </label>
            <PhoneWithCodeField
              label="Phone (10 digits)"
              value={detailModal.phone || ''}
              fallbackCode={defaultPhoneCode(company)}
              onChange={(nextPhone) => setDetailModal({ ...detailModal, phone: nextPhone })}
            />
            <label>
              Email
              <input
                type="email"
                required
                value={detailModal.email || ''}
                onChange={(event) => setDetailModal({ ...detailModal, email: event.target.value })}
                placeholder="name@company.com"
              />
            </label>
            <label className="form-wide">
              Address
              <input
                value={detailModal.address || ''}
                onChange={(event) => setDetailModal({ ...detailModal, address: event.target.value })}
                placeholder="City / Plant / Unit address"
              />
            </label>
            <div className="form-wide" style={{ padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0', background: '#f8fafc' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '6px' }}>
                <strong style={{ fontSize: '12.5px', color: '#0f172a' }}>Company Access</strong>
                <span className="muted" style={{ fontSize: '11.5px' }}>
                  {CROSS_COMPANY_ROLES.includes(detailModal.role)
                    ? `Multi-company enabled for ${detailModal.role} — check or uncheck companies.`
                    : `Single-company role (${detailModal.role}) — locked to ${company.code || company.name}.`}
                </span>
              </div>
              <div className="permission-grid">
                {(adminCompanies.length > 0 ? adminCompanies : [company]).map((item) => {
                  const isCurrent = item.id === company.id;
                  const multiAllowed = CROSS_COMPANY_ROLES.includes(detailModal.role);
                  const selectedIds = detailModal.company_ids || [company.id];
                  const checked = multiAllowed ? selectedIds.includes(item.id) : isCurrent;
                  return (
                    <label key={item.id}>
                      <input
                        type="checkbox"
                        disabled={isCurrent || !multiAllowed}
                        checked={checked}
                        onChange={(event) => {
                          if (!multiAllowed || isCurrent) return;
                          const nextIds = event.target.checked
                            ? Array.from(new Set([...selectedIds, item.id]))
                            : selectedIds.filter((cid) => cid !== item.id);
                          setDetailModal({ ...detailModal, company_ids: nextIds });
                        }}
                      />
                      <span>{item.code ? `${item.code} · ` : ''}{item.name}{isCurrent ? ' (Current)' : ''}</span>
                    </label>
                  );
                })}
              </div>
            </div>
            <div className="dialog-actions form-wide" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="button secondary"
                onClick={() => beginEdit(detailModal)}
              >
                Module Permissions ({getEffectivePermissions(detailModal).length}/{moduleLabels.length})
              </button>
              <div className="button-row">
                <button type="button" className="button secondary" onClick={() => setDetailModal(null)}>
                  Cancel
                </button>
                <button type="submit" className="button primary" disabled={busy}>
                  {busy ? 'Saving…' : 'Save Changes'}
                </button>
              </div>
            </div>
          </form>
        </section>
      </div>
    )}
    {editing && <div className="overlay"><section className="dialog" role="dialog" aria-modal="true">
      <div className="dialog-heading"><div><p className="eyebrow">USER ACCESS</p><h2>{editing.username}</h2></div><button type="button" className="icon-button" onClick={() => setEditing(null)}>×</button></div>
      {error && <div className="error-box" style={{ marginBottom: '12px' }}>{error}</div>}
      <div className="form-grid">
        <label>Staff Full Name<input value={[editing.first_name, editing.last_name].filter(Boolean).join(' ')} onChange={(event) => { const [first, ...rest] = event.target.value.split(/\s+/); setEditing({ ...editing, first_name: first || '', last_name: rest.join(' ') }); }} /></label>
        <PhoneWithCodeField
          value={editing.phone || ''}
          fallbackCode={defaultPhoneCode(company)}
          onChange={(nextPhone) => setEditing({ ...editing, phone: nextPhone })}
        />
        <label>Email ID<input type="email" value={editing.email} onChange={(event) => setEditing({ ...editing, email: event.target.value })} /></label>
        <label>Address<input value={editing.address || ''} onChange={(event) => setEditing({ ...editing, address: event.target.value })} /></label>
        <label>Role<select value={editing.role} onChange={(event) => {
          const nextRole = event.target.value;
          const updated = { ...editing, role: nextRole, cost_centre: nextRole === 'STAFF' ? (editing.cost_centre || company.cost_centres[0]?.code || 'HO') : null };
          setEditing(updated);
          if (nextRole === 'ADMIN' || nextRole === 'OWNER') setEditPermissions(ALL_MODULE_KEYS);
        }}>{roleOptions.map((role) => <option key={role} value={role}>{role === 'OWNER' ? 'Owner / Admin (UNLIMITED)' : role}</option>)}</select></label>
        <label>Cost Centre Lock<select disabled={editing.role !== 'STAFF'} value={editing.cost_centre || ''} onChange={(event) => setEditing({ ...editing, cost_centre: event.target.value })}><option value="">All centres</option>{company.cost_centres.map((centre) => <option key={centre.code} value={centre.code}>{centre.name} ({centre.code})</option>)}</select></label>
        <label>Approval Limit ({company.currency})<input type="number" min="0" step="0.01" value={editing.approval_limit} onChange={(event) => setEditing({ ...editing, approval_limit: event.target.value })} /></label>
      </div>
      <h4>Permissions ({['ADMIN', 'OWNER'].includes(editing.role) ? moduleLabels.length : editPermissions.length}/{moduleLabels.length})</h4>
      <div className="permission-grid">{moduleLabels.map(([key, title]) => <label key={key}><input type="checkbox" disabled={['ADMIN', 'OWNER'].includes(editing.role)} checked={['ADMIN', 'OWNER'].includes(editing.role) || editPermissions.includes(key)} onChange={(event) => setEditPermissions((current) => event.target.checked ? [...current, key] : current.filter((value) => value !== key))} />{title}</label>)}</div>
      <div className="dialog-actions"><button className="button secondary" onClick={() => setEditing(null)}>Cancel</button><button className="button primary" disabled={busy} onClick={() => void updateMember(editing, ['ADMIN', 'OWNER'].includes(editing.role) ? ALL_MODULE_KEYS : editPermissions)}>Save</button></div>
    </section></div>}
    {resetModal && (
      <div
        className="modal-backdrop"
        style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 70, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
        onClick={() => setResetModal(null)}
      >
        <section className="modal-card" style={{ width: '100%', maxWidth: '460px' }} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
          <div className="dialog-heading">
            <div>
              <p className="eyebrow">RESET USER PASSWORD</p>
              <h2 style={{ margin: 0 }}>{resetModal.member.username}</h2>
              <div className="muted" style={{ fontSize: '13px' }}>
                {[resetModal.member.first_name, resetModal.member.last_name].filter(Boolean).join(' ') || resetModal.member.email}
              </div>
            </div>
            <button type="button" className="icon-button" aria-label="Close reset modal" onClick={() => setResetModal(null)}>×</button>
          </div>
          {error && <div className="error-box" style={{ marginBottom: '12px' }}>{error}</div>}
          <form onSubmit={(e) => void submitResetPassword(e)} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <label>
              New Password (minimum 6 characters) *
              <div style={{ display: 'flex', gap: '8px', marginTop: '4px', alignItems: 'center' }}>
                <div style={{ position: 'relative', flex: 1 }}>
                  <input
                    required
                    minLength={6}
                    type={showResetPw ? 'text' : 'password'}
                    className="mono"
                    style={{ fontSize: '16px', letterSpacing: '0.8px', fontWeight: 700, paddingRight: '58px' }}
                    value={resetModal.password}
                    onChange={(e) => setResetModal({ ...resetModal, password: e.target.value })}
                  />
                  <button
                    type="button"
                    onClick={() => setShowResetPw((v) => !v)}
                    style={{
                      position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)',
                      border: 'none', background: 'transparent', color: '#0369a1', fontWeight: 700, fontSize: '12px',
                      display: 'inline-flex', alignItems: 'center', gap: '4px',
                    }}
                  >
                    {showResetPw ? <><EyeOff size={14} /> Hide</> : <><Eye size={14} /> Show</>}
                  </button>
                </div>
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => setResetModal({ ...resetModal, password: makeTempPassword() })}
                >
                  Generate
                </button>
              </div>
            </label>
            <div className="dialog-actions" style={{ justifyContent: 'space-between' }}>
              <button
                type="button"
                className="button secondary"
                onClick={() => {
                  if (navigator.clipboard) {
                    void navigator.clipboard.writeText(resetModal.password.trim()).then(() => setCopiedTemp(true)).catch(() => undefined);
                  }
                }}
              >
                {copiedTemp ? 'Copied!' : 'Copy Password'}
              </button>
              <div className="button-row">
                <button type="button" className="button secondary" onClick={() => setResetModal(null)}>Cancel</button>
                <button type="submit" className="button primary" disabled={busy}>
                  {busy ? 'Saving…' : 'Save New Password'}
                </button>
              </div>
            </div>
          </form>
        </section>
      </div>
    )}
    {viewPwModal && (
      <div
        className="modal-backdrop"
        style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 70, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
        onClick={() => setViewPwModal(null)}
      >
        <section className="modal-card" style={{ width: '100%', maxWidth: '470px' }} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
          <div className="dialog-heading">
            <div>
              <p className="eyebrow">ADMIN CREDENTIAL VAULT (ENCRYPTED)</p>
              <h2 style={{ margin: 0 }}>{[viewPwModal.member.first_name, viewPwModal.member.last_name].filter(Boolean).join(' ') || viewPwModal.member.username}</h2>
            </div>
            <button type="button" className="icon-button" aria-label="Close view password modal" onClick={() => setViewPwModal(null)}>×</button>
          </div>
          {viewPwModal.error && <div className="error-box" style={{ marginBottom: '12px' }}>{viewPwModal.error}</div>}
          <div style={{ display: 'grid', gap: '12px' }}>
            <div style={{ background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '8px', padding: '12px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <div>
                <div className="muted" style={{ fontSize: '12px', marginBottom: '2px' }}>USERNAME / USER ID</div>
                <strong className="mono" style={{ fontSize: '16px' }}>{viewPwModal.member.username}</strong>
              </div>
              <button
                type="button"
                className="button secondary small-button"
                onClick={() => {
                  if (navigator.clipboard) {
                    void navigator.clipboard.writeText(viewPwModal.member.username).catch(() => undefined);
                  }
                }}
              >
                Copy ID
              </button>
            </div>
            {viewPwModal.loading ? (
              <div style={{ padding: '16px', textAlign: 'center', color: '#334155' }}>Decrypting stored credential…</div>
            ) : viewPwModal.has_password ? (
              <div style={{ background: '#f0fdf4', border: '1px solid #86efac', borderRadius: '8px', padding: '14px' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#166534', marginBottom: '4px' }}>CURRENT LOGIN PASSWORD</div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                  <strong className="mono" style={{ fontSize: '20px', letterSpacing: '1px', color: '#0f172a' }}>
                    {viewPwModal.show ? viewPwModal.password : '••••••••'}
                  </strong>
                  <div className="button-row">
                    <button
                      type="button"
                      className="button secondary small-button"
                      onClick={() => setViewPwModal({ ...viewPwModal, show: !viewPwModal.show })}
                    >
                      {viewPwModal.show ? <><EyeOff size={13} /> Hide</> : <><Eye size={13} /> Show</>}
                    </button>
                    <button
                      type="button"
                      className="button primary small-button"
                      onClick={() => {
                        if (navigator.clipboard) {
                          void navigator.clipboard.writeText(viewPwModal.password).then(() => setCopiedTemp(true)).catch(() => undefined);
                        }
                      }}
                    >
                      {copiedTemp ? 'Copied!' : 'Copy'}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '8px', padding: '12px 14px', fontSize: '13.5px', color: '#78350f' }}>
                This legacy account was created before the Admin credential vault was enabled. Set a password once via <strong>Reset Password</strong>, and it will stay permanently viewable here.
              </div>
            )}
          </div>
          <div className="dialog-actions" style={{ marginTop: '14px' }}>
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                const target = viewPwModal.member;
                setViewPwModal(null);
                resetPassword(target);
              }}
            >
              <KeyRound size={14} /> Reset Password
            </button>
            <button type="button" className="button primary" onClick={() => setViewPwModal(null)}>Close</button>
          </div>
        </section>
      </div>
    )}
  </section>;
}

type FinancialYear = { id: number; start_date: string; end_date: string; is_locked: boolean };
type AuditEntry = { date: string; actor: string; action: string; entity: string; entity_id: string; details: Record<string, unknown> };

const AUDIT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatAuditTimestamp(value: string): string {
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return value;
  const day = String(dt.getDate()).padStart(2, '0');
  const month = AUDIT_MONTHS[dt.getMonth()];
  const year = dt.getFullYear();
  const rawHours = dt.getHours();
  const ampm = rawHours >= 12 ? 'PM' : 'AM';
  const hours = String(rawHours % 12 || 12).padStart(2, '0');
  const minutes = String(dt.getMinutes()).padStart(2, '0');
  return `${day}-${month}-${year} ${hours}:${minutes} ${ampm}`;
}

function formatAuditDateOnly(value: string): string {
  const parts = String(value || '').split('-');
  if (parts.length !== 3) return value;
  const monthIdx = Number(parts[1]) - 1;
  if (monthIdx < 0 || monthIdx > 11) return value;
  return `${parts[2]}-${AUDIT_MONTHS[monthIdx]}-${parts[0]}`;
}

function getAuditActionBadge(action: string): { label: string; tone: string } {
  const upper = String(action || '').toUpperCase();
  const label = upper.replace(/_/g, ' ');
  if (upper.includes('POSTED') || upper.includes('RECONCILED')) return { label, tone: 'posted' };
  if (upper.includes('DRAFT')) return { label, tone: 'draft' };
  if (upper.includes('LOCKED') && !upper.includes('UNLOCKED')) return { label, tone: 'locked' };
  if (upper.includes('UNLOCKED')) return { label, tone: 'open' };
  if (upper.includes('UPDATED') || upper.includes('LIMITS')) return { label, tone: 'info' };
  return { label, tone: 'neutral' };
}

function humanizeToken(value: string): string {
  return String(value || '')
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function buildAuditDetailChips(
  entry: AuditEntry,
  currency: string,
): { text: string; kind?: 'voucher' | 'amount' | 'default' }[] {
  const details = entry.details || {};
  const chips: { text: string; kind?: 'voucher' | 'amount' | 'default' }[] = [];
  const moneyFmt = money(currency);

  const voucherNo = String(details.voucher || details.number || '').trim();
  const rawType = String(details.type || (voucherNo.includes('-') ? voucherNo.split('-')[0] : '')).trim();
  if (rawType && entry.action !== 'PARTY_CREATED') {
    chips.push({ text: rawType.toUpperCase(), kind: 'default' });
  }
  if (voucherNo) {
    chips.push({ text: voucherNo.startsWith('#') ? voucherNo : `#${voucherNo}`, kind: 'voucher' });
  }
  if (details.entry_type) {
    chips.push({ text: humanizeToken(String(details.entry_type)), kind: 'default' });
  }
  if (details.amount !== undefined && details.amount !== null && !Number.isNaN(Number(details.amount))) {
    chips.push({ text: moneyFmt.format(Number(details.amount)), kind: 'amount' });
  }
  if (details.start_date && details.end_date) {
    chips.push({
      text: `${formatAuditDateOnly(String(details.start_date))} → ${formatAuditDateOnly(String(details.end_date))}`,
      kind: 'default',
    });
  }
  if (details.username) {
    chips.push({ text: `User: ${String(details.username)}`, kind: 'default' });
  }
  if (details.role) {
    chips.push({ text: `Role: ${String(details.role)}`, kind: 'default' });
  }
  if (typeof details.active === 'boolean') {
    chips.push({ text: details.active ? 'Active' : 'Inactive', kind: 'default' });
  }
  if (details.utr_or_cheque) {
    chips.push({ text: `UTR/Cheque: ${String(details.utr_or_cheque)}`, kind: 'voucher' });
  }
  if (details.sku) {
    chips.push({ text: `SKU: ${String(details.sku)}`, kind: 'voucher' });
  }
  if (details.code) {
    chips.push({ text: `BOM: ${String(details.code)}`, kind: 'voucher' });
  }
  if (entry.action === 'PARTY_CREATED' && details.type) {
    chips.push({ text: humanizeToken(String(details.type)), kind: 'default' });
  }
  if (details.name) {
    chips.push({ text: String(details.name), kind: 'default' });
  }
  if (details.status && !voucherNo) {
    chips.push({ text: String(details.status), kind: 'default' });
  } else if (details.status && voucherNo && String(details.status).toUpperCase() !== 'POSTED') {
    chips.push({ text: String(details.status), kind: 'default' });
  }

  if (entry.action === 'APPROVAL_LIMITS_UPDATED') {
    for (const [roleKey, limitVal] of Object.entries(details)) {
      if (!Number.isNaN(Number(limitVal))) {
        chips.push({ text: `${roleKey}: ${moneyFmt.format(Number(limitVal))}`, kind: 'amount' });
      }
    }
  }

  if (chips.length === 0) {
    for (const [k, v] of Object.entries(details)) {
      if (v !== undefined && v !== null && String(v).trim() !== '') {
        chips.push({ text: `${humanizeToken(k)}: ${String(v)}`, kind: 'default' });
      }
    }
  }
  return chips;
}

type BankAccountRow = {
  id: number;
  code: string;
  name: string;
  is_restricted: boolean;
  is_invoice_default?: boolean;
  bank_branch?: string;
  bank_account_name?: string;
  bank_account_no?: string;
  bank_ifsc?: string;
  upi_id?: string;
  active: boolean;
  balance: string;
  total_inflow?: string;
  total_outflow?: string;
};

export function CompanyProfilePanel({
  company,
  onMessage,
  onRefreshCompany,
}: {
  company: CompanyDetails;
  onMessage: (value: string) => void;
  onRefreshCompany?: () => Promise<void>;
}) {
  const canConfigure = ['ADMIN', 'OWNER'].includes(company.role || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [profileForm, setProfileForm] = useState({
    address: company.address || '',
    factory_address: company.factory_address || '',
    phone: company.phone || '',
    email: company.email || '',
    gstin: company.gstin || '',
    pan: company.pan || '',
    state: company.state || '',
    msme_no: company.msme_no || '',
    cin_no: company.cin_no || '',
    logo_data_url: company.logo_data_url || '',
  });
  const [invPrefs, setInvPrefs] = useState({
    invoice_style: (company.features?.invoice_style || 'classic') as 'classic' | 'modern',
    inv_show_logo: company.features?.inv_show_logo ?? true,
    inv_show_phone_email: company.features?.inv_show_phone_email ?? true,
    inv_show_factory_address: company.features?.inv_show_factory_address ?? false,
    inv_show_pan: company.features?.inv_show_pan ?? false,
    inv_show_msme: company.features?.inv_show_msme ?? false,
    inv_show_cin: company.features?.inv_show_cin ?? false,
    inv_show_bank_qr: company.features?.inv_show_bank_qr ?? true,
    inv_show_hsn_summary: company.features?.inv_show_hsn_summary ?? true,
    hsn_digits: (company.features?.hsn_digits || 8) as 4 | 6 | 8,
  });
  useEffect(() => {
    setProfileForm({
      address: company.address || '',
      factory_address: company.factory_address || '',
      phone: company.phone || '',
      email: company.email || '',
      gstin: company.gstin || '',
      pan: company.pan || '',
      state: company.state || '',
      msme_no: company.msme_no || '',
      cin_no: company.cin_no || '',
      logo_data_url: company.logo_data_url || '',
    });
    setInvPrefs({
      invoice_style: (company.features?.invoice_style || 'classic') as 'classic' | 'modern',
      inv_show_logo: company.features?.inv_show_logo ?? true,
      inv_show_phone_email: company.features?.inv_show_phone_email ?? true,
      inv_show_factory_address: company.features?.inv_show_factory_address ?? false,
      inv_show_pan: company.features?.inv_show_pan ?? false,
      inv_show_msme: company.features?.inv_show_msme ?? false,
      inv_show_cin: company.features?.inv_show_cin ?? false,
      inv_show_bank_qr: company.features?.inv_show_bank_qr ?? true,
      inv_show_hsn_summary: company.features?.inv_show_hsn_summary ?? true,
      hsn_digits: (company.features?.hsn_digits || 8) as 4 | 6 | 8,
    });
  }, [company.id, company.address, company.factory_address, company.phone, company.email, company.gstin, company.pan, company.state, company.msme_no, company.cin_no, company.logo_data_url, company.features]);
  const handleLogoFile = (file?: File | null) => {
    if (!file) return;
    if (file.size > 300 * 1024) {
      setError('Logo image must be smaller than 300 KB (PNG, JPG, or WebP).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setProfileForm((prev) => ({ ...prev, logo_data_url: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };
  const saveCompanyProfile = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await request(`/companies/${company.id}/`, {
        method: 'PATCH',
        body: JSON.stringify({ ...profileForm, features: invPrefs }),
      });
      if (onRefreshCompany) await onRefreshCompany();
      onMessage('Company profile, logo & invoice display settings saved.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save company profile.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h3>Company Profile, Logo &amp; Invoice Display Options</h3>
          <p>Tick only the fields you want printed on Tax Invoices &amp; Proforma Invoices — unticked items stay hidden.</p>
        </div>
        <span className="draft-badge">PROFILE</span>
      </div>
      {error && <div className="error-box">{error}</div>}
      <form className="form-grid" onSubmit={(e) => void saveCompanyProfile(e)}>
        <div className="form-wide" style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', padding: '10px', border: '1px solid #cbd5e1', borderRadius: '8px', background: '#f8fafc' }}>
          <div style={{ width: '64px', height: '64px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0 }}>
            {profileForm.logo_data_url ? (
              <img src={profileForm.logo_data_url} alt="Company Logo" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
            ) : company.name.toLowerCase().includes('unitbiz') ? (
              <img src={`${import.meta.env.BASE_URL}unitbiz-logo.svg`} alt="UnitBiz Logo" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
            ) : (
              <span style={{ fontWeight: 900, fontSize: '20px', color: '#0284c7' }}>
                {(company.name || 'UB').split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase()}
              </span>
            )}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <strong style={{ fontSize: '12.5px' }}>Company Logo (PNG / JPG / WebP · max 300 KB)</strong>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={!canConfigure}
                onChange={(e) => handleLogoFile(e.target.files?.[0])}
                style={{ fontSize: '12px' }}
              />
              {canConfigure && profileForm.logo_data_url && (
                <button type="button" className="button secondary small-button" onClick={() => setProfileForm({ ...profileForm, logo_data_url: '' })}>
                  Remove Logo
                </button>
              )}
            </div>
          </div>
        </div>
        <label className="form-wide">Registered / Shipping Address<input disabled={!canConfigure} value={profileForm.address} onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })} placeholder="e.g. Plot 101, Demo Industrial Park, Ahmedabad, Gujarat - 382415" /></label>
        <label className="form-wide">Factory / Branch Address (Optional)<input disabled={!canConfigure} value={profileForm.factory_address} onChange={(e) => setProfileForm({ ...profileForm, factory_address: e.target.value })} placeholder="e.g. Unit 2, Demo GIDC Road, Ahmedabad - 382418" /></label>
        <label>Contact Phone<input disabled={!canConfigure} value={profileForm.phone} onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })} placeholder="e.g. +91 90000 00001" /></label>
        <label>Email<input type="email" disabled={!canConfigure} value={profileForm.email} onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })} placeholder="e.g. billing@demoerp.example" /></label>
        <label>GSTIN / UIN<input disabled={!canConfigure} value={profileForm.gstin} onChange={(e) => setProfileForm({ ...profileForm, gstin: e.target.value.toUpperCase() })} placeholder="e.g. 24AAACD0000A1Z5" /></label>
        <label>PAN<input disabled={!canConfigure} value={profileForm.pan} onChange={(e) => setProfileForm({ ...profileForm, pan: e.target.value.toUpperCase() })} placeholder="e.g. AAACD0000A" /></label>
        <label>State &amp; Code<input disabled={!canConfigure} value={profileForm.state} onChange={(e) => setProfileForm({ ...profileForm, state: e.target.value })} placeholder="e.g. Gujarat, Code : 24" /></label>
        <label>MSME / Udyam No. (Optional)<input disabled={!canConfigure} value={profileForm.msme_no} onChange={(e) => setProfileForm({ ...profileForm, msme_no: e.target.value.toUpperCase() })} placeholder="e.g. UDYAM-GJ-00-0000000 (MICRO)" /></label>
        <label>CIN / LLP No. (Optional)<input disabled={!canConfigure} value={profileForm.cin_no} onChange={(e) => setProfileForm({ ...profileForm, cin_no: e.target.value.toUpperCase() })} placeholder="e.g. DEMO-0001" /></label>

        <div className="form-wide" style={{ padding: '12px', border: '1px solid #cbd5e1', borderRadius: '8px', background: '#f8fafc', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
            <div>
              <strong style={{ fontSize: '13px', color: '#0f172a' }}>Invoice Style &amp; Visible Fields (Tick to Show)</strong>
              <div className="muted" style={{ fontSize: '11.5px' }}>Keep only what you need on printed invoices for a clean, professional layout.</div>
            </div>
            <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', margin: 0, fontSize: '12px', fontWeight: 700 }}>
                HSN Digits:
                <select
                  disabled={!canConfigure}
                  value={invPrefs.hsn_digits}
                  onChange={(e) => setInvPrefs({ ...invPrefs, hsn_digits: Number(e.target.value) as 4 | 6 | 8 })}
                  style={{ width: 'auto', minWidth: '120px' }}
                >
                  <option value={4}>4 Digits (≤ ₹5 Cr)</option>
                  <option value={6}>6 Digits (&gt; ₹5 Cr)</option>
                  <option value={8}>8 Digits (Full)</option>
                </select>
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', margin: 0, fontSize: '12px', fontWeight: 700 }}>
                Invoice Style:
                <select
                  disabled={!canConfigure}
                  value={invPrefs.invoice_style}
                  onChange={(e) => setInvPrefs({ ...invPrefs, invoice_style: e.target.value as 'classic' | 'modern' })}
                  style={{ width: 'auto', minWidth: '185px' }}
                >
                  <option value="classic">Classic GST Grid (Tally Style)</option>
                  <option value="modern">Modern Blue Card Style</option>
                </select>
              </label>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '8px', fontSize: '12px' }}>
            {([
              ['inv_show_logo', 'Show Company Logo'],
              ['inv_show_phone_email', 'Show Phone & Email'],
              ['inv_show_factory_address', 'Show Factory Address'],
              ['inv_show_pan', 'Show PAN (inside GSTIN)'],
              ['inv_show_msme', 'Show MSME / Udyam No.'],
              ['inv_show_cin', 'Show CIN / LLP No.'],
              ['inv_show_bank_qr', 'Show Bank Details & UPI QR'],
              ['inv_show_hsn_summary', 'Show HSN/SAC Summary Table'],
            ] as const).map(([key, label]) => (
              <label key={key} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '7px 10px', border: '1px solid #e2e8f0', borderRadius: '6px', background: '#fff', margin: 0, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  disabled={!canConfigure}
                  checked={invPrefs[key]}
                  onChange={(e) => setInvPrefs({ ...invPrefs, [key]: e.target.checked })}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </div>

        {canConfigure && (
          <div className="form-actions form-wide">
            <button type="submit" className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save Company Profile & Invoice Settings'}</button>
          </div>
        )}
      </form>
    </section>
  );
}

export function CompanyFeaturesPanel({
  company,
  onMessage,
  onRefreshCompany,
}: {
  company: CompanyDetails;
  onMessage: (value: string) => void;
  onRefreshCompany?: () => Promise<void>;
}) {
  const canConfigure = ['ADMIN', 'OWNER'].includes(company.role || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [featuresForm, setFeaturesForm] = useState<CompanyFeatures>(() => ({
    business_preset: company.features?.business_preset ?? 'custom',
    crm_enabled: company.features?.crm_enabled ?? true,
    packing_details: company.features?.packing_details ?? true,
    qc_and_month_color: company.features?.qc_and_month_color ?? true,
    sub_lot_pieces: company.features?.sub_lot_pieces ?? false,
    a4_stickers: company.features?.a4_stickers ?? true,
    default_stickers_per_page: (company.features?.default_stickers_per_page ?? 6) as StickersPerPage,
  }));
  useEffect(() => {
    setFeaturesForm({
      business_preset: company.features?.business_preset ?? 'custom',
      crm_enabled: company.features?.crm_enabled ?? true,
      packing_details: company.features?.packing_details ?? true,
      qc_and_month_color: company.features?.qc_and_month_color ?? true,
      sub_lot_pieces: company.features?.sub_lot_pieces ?? false,
      a4_stickers: company.features?.a4_stickers ?? true,
      default_stickers_per_page: (company.features?.default_stickers_per_page ?? 6) as StickersPerPage,
    });
  }, [company.id, company.features]);
  const PRESETS: { id: NonNullable<CompanyFeatures['business_preset']>; label: string; desc: string; apply: Partial<CompanyFeatures> }[] = [
    {
      id: 'trading',
      label: 'Trading / Wholesale',
      desc: 'Selling, Buying, CRM, Simple Stock & GST (hides Production/BOM clutter)',
      apply: { business_preset: 'trading', crm_enabled: true, packing_details: true, qc_and_month_color: false, sub_lot_pieces: false, a4_stickers: false },
    },
    {
      id: 'manufacturing',
      label: 'Manufacturing / Factory',
      desc: 'Full BOM, RM/WIP/FG, QC, Rack, Stickers, Pieces & Dispatch Gate Pass',
      apply: { business_preset: 'manufacturing', crm_enabled: true, packing_details: true, qc_and_month_color: true, sub_lot_pieces: true, a4_stickers: true },
    },
    {
      id: 'jobwork',
      label: 'Job Work / Fab / Assembly',
      desc: 'SAC 9988, Fabrication, Assembly, Packing, Stickers & Pieces',
      apply: { business_preset: 'jobwork', crm_enabled: true, packing_details: true, qc_and_month_color: true, sub_lot_pieces: true, a4_stickers: true },
    },
    {
      id: 'services',
      label: 'Service / Agency',
      desc: 'CRM, Proforma, SAC Invoices, Expenses & P&L (hides Stock & Production)',
      apply: { business_preset: 'services', crm_enabled: true, packing_details: false, qc_and_month_color: false, sub_lot_pieces: false, a4_stickers: false },
    },
    {
      id: 'custom',
      label: 'Custom Setup',
      desc: 'Manually pick any module or warehouse toggle below',
      apply: { business_preset: 'custom' },
    },
  ];
  const saveCompanyFeatures = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await request(`/companies/${company.id}/`, {
        method: 'PATCH',
        body: JSON.stringify({ features: { ...(company.features || {}), ...featuresForm } }),
      });
      if (onRefreshCompany) await onRefreshCompany();
      onMessage('Business preset, CRM & A4 sticker settings saved.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save business features.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h3>Business Type Preset &amp; Feature Toggles (All Business Types)</h3>
          <p>Pick a 1-click preset for your business type, or toggle individual CRM &amp; warehouse features below.</p>
        </div>
        <span className="draft-badge">OPTIONAL</span>
      </div>
      {error && <div className="error-box">{error}</div>}
      <form onSubmit={(e) => void saveCompanyFeatures(e)} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div>
          <div style={{ fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
            1-Click Business Type Preset
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(195px, 1fr))', gap: '8px' }}>
            {PRESETS.map((p) => {
              const active = (featuresForm.business_preset || 'custom') === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={!canConfigure}
                  onClick={() => setFeaturesForm((prev) => ({ ...prev, ...p.apply }))}
                  style={{
                    textAlign: 'left', padding: '10px 12px', borderRadius: '9px', cursor: canConfigure ? 'pointer' : 'default',
                    border: active ? '2px solid #0284c7' : '1px solid #cbd5e1',
                    background: active ? '#f0f9ff' : '#fff',
                  }}
                >
                  <div style={{ fontWeight: 800, fontSize: '12.5px', color: active ? '#0369a1' : '#0f172a' }}>{p.label}</div>
                  <div style={{ fontSize: '11px', color: '#475569', marginTop: '3px', lineHeight: 1.35 }}>{p.desc}</div>
                </button>
              );
            })}
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '10px' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '12px', border: '1px solid #cbd5e1', borderRadius: '8px', cursor: 'pointer', background: '#f8fafc' }}>
            <input type="checkbox" disabled={!canConfigure} checked={featuresForm.crm_enabled ?? true} onChange={(e) => setFeaturesForm({ ...featuresForm, crm_enabled: e.target.checked, business_preset: 'custom' })} />
            <span><strong>CRM (Leads, Follow-ups, WA &amp; Email)</strong><br /><small className="muted">IndiaMART, TradeIndia, Justdial &amp; custom sources</small></span>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '12px', border: '1px solid #cbd5e1', borderRadius: '8px', cursor: 'pointer', background: '#f8fafc' }}>
            <input type="checkbox" disabled={!canConfigure} checked={featuresForm.packing_details} onChange={(e) => setFeaturesForm({ ...featuresForm, packing_details: e.target.checked, business_preset: 'custom' })} />
            <span><strong>Packing &amp; Rack Details</strong><br /><small className="muted">Pack Type, Qty/Pack, Packs, Loose, Rack/Bin</small></span>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '12px', border: '1px solid #cbd5e1', borderRadius: '8px', cursor: 'pointer', background: '#f8fafc' }}>
            <input type="checkbox" disabled={!canConfigure} checked={featuresForm.qc_and_month_color} onChange={(e) => setFeaturesForm({ ...featuresForm, qc_and_month_color: e.target.checked, business_preset: 'custom' })} />
            <span><strong>QC Status &amp; Month Color Tag</strong><br /><small className="muted">Jan–Dec FIFO color swatch &amp; QC OK/Hold</small></span>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '12px', border: '1px solid #cbd5e1', borderRadius: '8px', cursor: 'pointer', background: '#f8fafc' }}>
            <input type="checkbox" disabled={!canConfigure} checked={featuresForm.sub_lot_pieces} onChange={(e) => setFeaturesForm({ ...featuresForm, sub_lot_pieces: e.target.checked, business_preset: 'custom' })} />
            <span><strong>Sub-Lot Piece Tracking (/1, /2, /3)</strong><br /><small className="muted">Individual roll/box tracking &amp; dispatch picker</small></span>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '12px', border: '1px solid #cbd5e1', borderRadius: '8px', cursor: 'pointer', background: '#f8fafc' }}>
            <input type="checkbox" disabled={!canConfigure} checked={featuresForm.a4_stickers} onChange={(e) => setFeaturesForm({ ...featuresForm, a4_stickers: e.target.checked, business_preset: 'custom' })} />
            <span><strong>A4 Sticker Printing (6–18 / page)</strong><br /><small className="muted">Barcode, packing bar &amp; dotted cut lines</small></span>
          </label>
        </div>
        <label style={{ maxWidth: '300px', fontSize: '12px', fontWeight: 600 }}>
          Default Stickers per A4 Page
          <select
            disabled={!canConfigure || !featuresForm.a4_stickers}
            value={featuresForm.default_stickers_per_page}
            onChange={(e) => setFeaturesForm({ ...featuresForm, default_stickers_per_page: Number(e.target.value) as StickersPerPage })}
          >
            {(Object.keys(STICKER_LAYOUTS) as unknown as StickersPerPage[]).map((n) => (
              <option key={n} value={n}>{STICKER_LAYOUTS[n].label}</option>
            ))}
          </select>
        </label>
        {canConfigure && (
          <div>
            <button type="submit" className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save Business Features'}</button>
          </div>
        )}
      </form>
    </section>
  );
}

export function CompanyGovernancePanel({
  company,
  onMessage,
  refreshTrigger = 0,
  onRefreshCompany,
}: {
  company: CompanyDetails;
  onMessage: (value: string) => void;
  refreshTrigger?: number;
  onRefreshCompany?: () => Promise<void>;
}) {
  const [years, setYears] = useState<FinancialYear[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccountRow[]>([]);
  const [bankForm, setBankForm] = useState({ code: '', name: '', is_restricted: false });
  const [selectedInvoiceBankId, setSelectedInvoiceBankId] = useState<string>('');
  const [showInvoiceBank, setShowInvoiceBank] = useState(false);
  const [showBankAccounts, setShowBankAccounts] = useState(false);
  const [invoiceBankForm, setInvoiceBankForm] = useState({
    bank_name: company.bank_name || '',
    bank_branch: company.bank_branch || '',
    bank_account_name: company.bank_account_name || company.name || '',
    bank_account_no: company.bank_account_no || '',
    bank_ifsc: company.bank_ifsc || '',
    upi_id: company.upi_id || '',
  });
  const loadBankIntoForm = (bk: BankAccountRow) => {
    setSelectedInvoiceBankId(String(bk.id));
    setInvoiceBankForm({
      bank_name: bk.name || '',
      bank_branch: bk.bank_branch || '',
      bank_account_name: bk.bank_account_name || company.name || '',
      bank_account_no: bk.bank_account_no || '',
      bank_ifsc: bk.bank_ifsc || '',
      upi_id: bk.upi_id || '',
    });
  };
  const [editingBank, setEditingBank] = useState<BankAccountRow | null>(null);
  const [isAuditOpen, setIsAuditOpen] = useState(false);
  const [auditSearch, setAuditSearch] = useState('');
  const [expandedAudit, setExpandedAudit] = useState<Record<number, boolean>>({});
  const [form, setForm] = useState({ start_date: '', end_date: '', is_locked: true });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const canManage = ['ADMIN', 'OWNER', 'CA'].includes(company.role || '');
  const canConfigureBanks = ['ADMIN', 'OWNER'].includes(company.role || '');
  const moneyFmt = money(company.currency);
  const refresh = async () => {
    const [yearRows, auditRows, bankRows] = await Promise.all([
      request<FinancialYear[]>(`/companies/${company.id}/financial-years/`),
      request<AuditEntry[]>(`/companies/${company.id}/audit-trail/`),
      request<BankAccountRow[]>(`/companies/${company.id}/bank-accounts/`).catch(() => []),
    ]);
    setYears(yearRows);
    setAudit(auditRows);
    setBankAccounts(bankRows);
    if (bankRows.length > 0) {
      const preferred = bankRows.find((b) => b.is_invoice_default) || bankRows.find((b) => !b.is_restricted) || bankRows[0];
      if (preferred) loadBankIntoForm(preferred);
    }
  };
  useEffect(() => {
    void refresh().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Could not load company governance.'));
  }, [company.id, refreshTrigger]);
  const savePeriod = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await request(`/companies/${company.id}/financial-years/`, { method: 'POST', body: JSON.stringify(form) });
      await refresh();
      onMessage(`Financial year ${form.is_locked ? 'locked' : 'unlocked'}.`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save financial year.'); }
    finally { setBusy(false); }
  };
  const toggle = async (year: FinancialYear) => {
    setBusy(true);
    try {
      await request(`/companies/${company.id}/financial-years/`, {
        method: 'POST', body: JSON.stringify({ start_date: year.start_date, end_date: year.end_date, is_locked: !year.is_locked }),
      });
      await refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update financial year.'); }
    finally { setBusy(false); }
  };

  const saveInvoiceBankDetails = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (selectedInvoiceBankId) {
        await request(`/companies/${company.id}/bank-accounts/`, {
          method: 'PATCH',
          body: JSON.stringify({
            id: Number(selectedInvoiceBankId),
            name: invoiceBankForm.bank_name.trim(),
            bank_branch: invoiceBankForm.bank_branch.trim(),
            bank_account_name: invoiceBankForm.bank_account_name.trim(),
            bank_account_no: invoiceBankForm.bank_account_no.trim(),
            bank_ifsc: invoiceBankForm.bank_ifsc.trim().toUpperCase(),
            upi_id: invoiceBankForm.upi_id.trim(),
            is_invoice_default: true,
          }),
        });
      } else {
        await request(`/companies/${company.id}/`, {
          method: 'PATCH',
          body: JSON.stringify(invoiceBankForm),
        });
      }
      await Promise.all([refresh(), onRefreshCompany ? onRefreshCompany() : Promise.resolve()]);
      onMessage('Bank & UPI QR details saved to this bank account and set as active for Invoices.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save invoice bank details.');
    } finally {
      setBusy(false);
    }
  };

  const setActiveInvoiceBank = async (bk: BankAccountRow) => {
    setBusy(true);
    setError('');
    try {
      await request(`/companies/${company.id}/bank-accounts/`, {
        method: 'PATCH',
        body: JSON.stringify({ id: bk.id, is_invoice_default: true }),
      });
      await Promise.all([refresh(), onRefreshCompany ? onRefreshCompany() : Promise.resolve()]);
      onMessage(`${bk.code} · ${bk.name} is now active on Tax & Proforma Invoices.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not switch invoice bank.');
    } finally {
      setBusy(false);
    }
  };

  const addBankAccount = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await request(`/companies/${company.id}/bank-accounts/`, {
        method: 'POST',
        body: JSON.stringify(bankForm),
      });
      setBankForm({ code: '', name: '', is_restricted: false });
      await Promise.all([refresh(), onRefreshCompany ? onRefreshCompany() : Promise.resolve()]);
      onMessage(`Bank account ${bankForm.code} added (${bankForm.is_restricted ? 'Admin & CA Restricted' : 'Operating Bank'}).`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not add bank account.');
    } finally {
      setBusy(false);
    }
  };

  const toggleBankRestricted = async (bk: BankAccountRow) => {
    setBusy(true);
    setError('');
    try {
      await request(`/companies/${company.id}/bank-accounts/`, {
        method: 'PATCH',
        body: JSON.stringify({ id: bk.id, is_restricted: !bk.is_restricted }),
      });
      await Promise.all([refresh(), onRefreshCompany ? onRefreshCompany() : Promise.resolve()]);
      onMessage(`${bk.code} · ${bk.name} updated to ${!bk.is_restricted ? 'Admin & CA Restricted' : 'Operating Bank'}.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update bank visibility.');
    } finally {
      setBusy(false);
    }
  };

  const saveBankEdit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editingBank) return;
    setBusy(true);
    setError('');
    try {
      await request(`/companies/${company.id}/bank-accounts/`, {
        method: 'PATCH',
        body: JSON.stringify({
          id: editingBank.id,
          name: editingBank.name.trim(),
          is_restricted: editingBank.is_restricted,
          is_invoice_default: Boolean(editingBank.is_invoice_default),
          bank_branch: (editingBank.bank_branch || '').trim(),
          bank_account_name: (editingBank.bank_account_name || '').trim(),
          bank_account_no: (editingBank.bank_account_no || '').trim(),
          bank_ifsc: (editingBank.bank_ifsc || '').trim().toUpperCase(),
          upi_id: (editingBank.upi_id || '').trim(),
        }),
      });
      const updatedName = editingBank.name.trim();
      const updatedCode = editingBank.code;
      setEditingBank(null);
      await Promise.all([refresh(), onRefreshCompany ? onRefreshCompany() : Promise.resolve()]);
      onMessage(`${updatedCode} · ${updatedName} updated.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update bank account.');
    } finally {
      setBusy(false);
    }
  };

  const query = auditSearch.trim().toLowerCase();
  const filteredAudit = query
    ? audit.filter((entry) => {
        const chipsText = buildAuditDetailChips(entry, company.currency).map((c) => c.text).join(' ').toLowerCase();
        const rawText = JSON.stringify(entry.details || {}).toLowerCase();
        return (
          entry.actor.toLowerCase().includes(query)
          || entry.action.toLowerCase().includes(query)
          || entry.action.replace(/_/g, ' ').toLowerCase().includes(query)
          || entry.entity.toLowerCase().includes(query)
          || entry.entity_id.toLowerCase().includes(query)
          || chipsText.includes(query)
          || rawText.includes(query)
        );
      })
    : audit;

  return <section className="panel">
    <div className="panel-heading"><div><h3>Two-Tier Bank Accounts, FY Period Lock &amp; Audit Trail</h3><p>Control Admin/CA-restricted reserve banks vs operating banks, lock accounting periods, and inspect all audit events.</p></div><button type="button" className="count-chip" style={{ cursor: 'pointer', border: '1px solid #cbd5e1' }} aria-expanded={isAuditOpen} onClick={() => setIsAuditOpen((prev) => !prev)} title={isAuditOpen ? 'Collapse Audit Trail' : 'Expand Audit Trail'}>{audit.length} audit events {isAuditOpen ? '▴' : '▾'}</button></div>
    {error && <div className="error-box">{error}</div>}

    {bankAccounts.length > 0 && (
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '12px', marginBottom: '18px' }}>
        {bankAccounts.map((bk) => {
          const bal = Number(bk.balance || 0);
          const inflow = Number(bk.total_inflow || 0);
          const outflow = Number(bk.total_outflow || 0);
          return (
            <div
              key={bk.id}
              style={{
                border: `1px solid ${bk.is_restricted ? '#c4b5fd' : '#cbd5e1'}`,
                borderRadius: '12px',
                padding: '14px 16px',
                background: '#ffffff',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                boxShadow: '0 1px 2px rgba(15,23,42,0.04)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                <span style={{ fontSize: '10.5px', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', background: bk.is_restricted ? '#ede9fe' : '#e0f2fe', color: bk.is_restricted ? '#6d28d9' : '#0369a1' }}>
                  {bk.is_restricted ? 'Admin & CA Restricted' : 'Operating Bank'}
                </span>
                <span className="mono" style={{ fontSize: '11px', color: '#64748b', fontWeight: 700 }}>{bk.code}</span>
              </div>
              <div>
                <div style={{ fontWeight: 800, fontSize: '15px', color: '#0f172a' }}>{bk.name}</div>
                <div style={{ fontSize: '11.5px', color: '#64748b' }}>
                  {[bk.bank_account_no ? `A/C ${bk.bank_account_no}` : '', bk.bank_ifsc ? `IFSC ${bk.bank_ifsc}` : '', bk.upi_id ? `UPI ${bk.upi_id}` : ''].filter(Boolean).join(' · ') || 'No bank details saved yet'}
                </div>
              </div>
              <div style={{ background: '#f8fafc', borderRadius: '8px', padding: '10px 12px', border: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: '10px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Current Statement Balance</div>
                <div className="mono" style={{ fontSize: '19px', fontWeight: 800, color: bal >= 0 ? '#15803d' : '#dc2626', marginTop: '2px' }}>{moneyFmt.format(bal)}</div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#475569', marginTop: '6px', gap: '8px' }}>
                  <span>Inflow (Dr): <strong>{moneyFmt.format(inflow)}</strong></span>
                  <span>Outflow (Cr): <strong>{moneyFmt.format(outflow)}</strong></span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    )}

    <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginBottom: '16px' }}>
      <button
        type="button"
        className={showInvoiceBank ? 'button primary' : 'button secondary'}
        onClick={() => setShowInvoiceBank((v) => !v)}
      >
        {showInvoiceBank ? '▾ Hide Invoice Bank & UPI QR' : '▸ Invoice Bank & UPI Payment Details (QR)'}
      </button>
      <button
        type="button"
        className={showBankAccounts ? 'button primary' : 'button secondary'}
        onClick={() => setShowBankAccounts((v) => !v)}
      >
        {showBankAccounts ? '▾ Hide Company Bank Accounts' : `▸ Company Bank Accounts (2-Tier · ${bankAccounts.length})`}
      </button>
    </div>

    {showInvoiceBank && (
    <div style={{ marginBottom: '20px', padding: '14px', borderRadius: '10px', border: '1px solid #cbd5e1', background: '#ffffff' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
        <div>
          <h4 style={{ margin: 0 }}>Invoice Bank &amp; UPI Payment Details (with QR Code)</h4>
          <p className="muted" style={{ margin: '2px 0 0', fontSize: '12px' }}>
            Shown on Tax Invoices &amp; Proforma Invoices along with Scan &amp; Pay UPI QR code.
          </p>
        </div>
        {invoiceBankForm.upi_id && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#f8fafc', padding: '6px 10px', borderRadius: '8px', border: '1px solid #cbd5e1' }}>
            <LocalQrImage
              value={`upi://pay?pa=${invoiceBankForm.upi_id}&pn=${invoiceBankForm.bank_account_name || company.name}&cu=${company.currency || 'INR'}`}
              size={48}
              alt="UPI QR Preview"
              style={{ borderRadius: '4px' }}
            />
            <div style={{ fontSize: '11px', color: '#0369a1', fontWeight: 700 }}>Live UPI QR<br /><span className="mono">{invoiceBankForm.upi_id}</span></div>
          </div>
        )}
      </div>
      <form className="form-grid" onSubmit={(event) => void saveInvoiceBankDetails(event)}>
        {bankAccounts.length > 0 && (
          <label className="form-wide">
            Select Bank Account (Each bank saves its own details)
            <select
              disabled={!canConfigureBanks}
              value={selectedInvoiceBankId}
              onChange={(e) => {
                const found = bankAccounts.find((b) => String(b.id) === e.target.value);
                if (found) loadBankIntoForm(found);
              }}
            >
              {bankAccounts.map((bk) => (
                <option key={bk.id} value={bk.id}>
                  {bk.code} · {bk.name} {bk.is_restricted ? '(Admin/CA Only)' : '(Operating Bank)'}{bk.is_invoice_default ? ' ★ Active on Invoice' : ''}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>Bank Name
          <input disabled={!canConfigureBanks} value={invoiceBankForm.bank_name} onChange={(e) => setInvoiceBankForm({ ...invoiceBankForm, bank_name: e.target.value })} placeholder="e.g. HDFC Bank" />
        </label>
        <label>Branch
          <input disabled={!canConfigureBanks} value={invoiceBankForm.bank_branch} onChange={(e) => setInvoiceBankForm({ ...invoiceBankForm, bank_branch: e.target.value })} placeholder="e.g. Vastral Branch, Ahmedabad" />
        </label>
        <label>A/c Holder Name
          <input disabled={!canConfigureBanks} value={invoiceBankForm.bank_account_name} onChange={(e) => setInvoiceBankForm({ ...invoiceBankForm, bank_account_name: e.target.value })} placeholder={company.name} />
        </label>
        <label>Account Number
          <input disabled={!canConfigureBanks} className="mono" value={invoiceBankForm.bank_account_no} onChange={(e) => setInvoiceBankForm({ ...invoiceBankForm, bank_account_no: e.target.value })} placeholder="e.g. 50200012345678" />
        </label>
        <label>IFSC Code
          <input disabled={!canConfigureBanks} className="mono" value={invoiceBankForm.bank_ifsc} onChange={(e) => setInvoiceBankForm({ ...invoiceBankForm, bank_ifsc: e.target.value.toUpperCase() })} placeholder="e.g. HDFC0000240" />
        </label>
        <label>UPI ID (for QR Code)
          <input disabled={!canConfigureBanks} value={invoiceBankForm.upi_id} onChange={(e) => setInvoiceBankForm({ ...invoiceBankForm, upi_id: e.target.value })} placeholder="e.g. business@okaxis" />
        </label>
        {canConfigureBanks && (
          <div className="form-actions form-wide">
            <button type="submit" className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save Bank & UPI Details'}</button>
          </div>
        )}
      </form>
    </div>
    )}

    {showBankAccounts && (
    <div style={{ marginBottom: '20px', padding: '14px', borderRadius: '10px', border: '1px solid #e2e8f0', background: '#f8fafc' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
        <div>
          <h4 style={{ margin: 0 }}>Company Bank Accounts (2-Tier Control)</h4>
          <p className="muted" style={{ margin: '2px 0 0', fontSize: '12px' }}>
            Operating banks are visible to Accountant, Manager, CA &amp; Admin. Restricted banks are strictly hidden from Accountant and Staff.
          </p>
        </div>
        <span className="count-chip">{bankAccounts.length} bank account(s)</span>
      </div>

      {canConfigureBanks && (
        <form className="form-grid" style={{ marginBottom: '12px' }} onSubmit={(event) => void addBankAccount(event)}>
          <label>Bank A/C Code *
            <input required maxLength={16} value={bankForm.code} onChange={(e) => setBankForm({ ...bankForm, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '') })} placeholder="e.g. 1006" />
          </label>
          <label>Bank Account Name *
            <input required value={bankForm.name} onChange={(e) => setBankForm({ ...bankForm, name: e.target.value })} placeholder="e.g. ICICI Reserve Bank" />
          </label>
          <div className="form-actions">
            <label className="check-inline">
              <input type="checkbox" checked={bankForm.is_restricted} onChange={(e) => setBankForm({ ...bankForm, is_restricted: e.target.checked })} />
              <span>Admin &amp; CA Restricted (Hidden from Accountant/Staff)</span>
            </label>
            <button className="button primary" disabled={busy}>{busy ? 'Saving…' : '+ Add Bank Account'}</button>
          </div>
        </form>
      )}

      {bankAccounts.length === 0 ? (
        <PanelEmpty text="No bank accounts visible for your role." />
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Account Name</th>
                <th>Visibility Tier</th>
                <th>Ledger Balance</th>
                {canConfigureBanks && <th>Action</th>}
              </tr>
            </thead>
            <tbody>
              {bankAccounts.map((bk) => (
                <tr key={bk.id}>
                  <td className="mono">{bk.code}</td>
                  <td>
                    <strong>{bk.name}</strong>
                    {(bk.bank_account_no || bk.bank_ifsc || bk.upi_id) && (
                      <div className="muted" style={{ fontSize: '11.5px', marginTop: '2px' }}>
                        {[bk.bank_account_no ? `A/c: ${bk.bank_account_no}` : '', bk.bank_ifsc ? `IFSC: ${bk.bank_ifsc}` : '', bk.upi_id ? `UPI: ${bk.upi_id}` : ''].filter(Boolean).join(' · ')}
                      </div>
                    )}
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                      <span className={`status ${bk.is_restricted ? 'locked' : 'posted'}`}>
                        {bk.is_restricted ? 'Admin & CA Only' : 'Operating Bank'}
                      </span>
                      {bk.is_invoice_default && (
                        <span className="status posted" style={{ background: '#e0f2fe', color: '#0369a1', border: '1px solid #bae6fd' }}>
                          Active for Invoice
                        </span>
                      )}
                    </div>
                  </td>
                  <td><strong>{moneyFmt.format(Number(bk.balance || 0))}</strong></td>
                  {canConfigureBanks && (
                    <td>
                      <div className="button-row">
                        <button
                          type="button"
                          className="button secondary small-button"
                          disabled={busy}
                          onClick={() => {
                            setError('');
                            setEditingBank({ ...bk });
                          }}
                        >
                          Edit
                        </button>
                        {!bk.is_invoice_default && (
                          <button
                            type="button"
                            className="button primary small-button"
                            disabled={busy}
                            onClick={() => void setActiveInvoiceBank(bk)}
                          >
                            Set for Invoice
                          </button>
                        )}
                        <button
                          type="button"
                          className="button secondary small-button"
                          disabled={busy}
                          onClick={() => void toggleBankRestricted(bk)}
                        >
                          {bk.is_restricted ? 'Make Operating Bank' : 'Restrict to Admin/CA'}
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
    )}

    {editingBank && (
      <div
        className="modal-backdrop"
        style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', overflowY: 'auto' }}
        onClick={() => setEditingBank(null)}
      >
        <section
          className="modal-card"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-bank-modal-title"
          onClick={(event) => event.stopPropagation()}
        >
          <div className="dialog-heading">
            <div>
              <p className="eyebrow">COMPANY BANK ACCOUNT</p>
              <h2 id="edit-bank-modal-title" style={{ margin: 0 }}>Edit Bank Account · {editingBank.code}</h2>
            </div>
            <button type="button" className="icon-button" aria-label="Close bank editor" onClick={() => setEditingBank(null)}>
              <X size={16} />
            </button>
          </div>
          {error && <div className="error-box" style={{ marginBottom: '12px' }}>{error}</div>}
          <form className="form-grid" onSubmit={(event) => void saveBankEdit(event)}>
            <label>
              Bank A/C Code (Read-Only)
              <input readOnly disabled value={editingBank.code} className="mono" />
            </label>
            <label>
              Bank Account Name *
              <input
                required
                value={editingBank.name}
                onChange={(event) => setEditingBank({ ...editingBank, name: event.target.value })}
                placeholder="e.g. HDFC Operating Current Bank"
              />
            </label>
            <label>
              Branch
              <input
                value={editingBank.bank_branch || ''}
                onChange={(event) => setEditingBank({ ...editingBank, bank_branch: event.target.value })}
                placeholder="e.g. Vastral Branch, Ahmedabad"
              />
            </label>
            <label>
              A/c Holder Name
              <input
                value={editingBank.bank_account_name || ''}
                onChange={(event) => setEditingBank({ ...editingBank, bank_account_name: event.target.value })}
                placeholder={company.name}
              />
            </label>
            <label>
              Account Number
              <input
                className="mono"
                value={editingBank.bank_account_no || ''}
                onChange={(event) => setEditingBank({ ...editingBank, bank_account_no: event.target.value })}
                placeholder="e.g. 50200012345678"
              />
            </label>
            <label>
              IFSC Code
              <input
                className="mono"
                value={editingBank.bank_ifsc || ''}
                onChange={(event) => setEditingBank({ ...editingBank, bank_ifsc: event.target.value.toUpperCase() })}
                placeholder="e.g. HDFC0000240"
              />
            </label>
            <label>
              UPI ID (for QR Code)
              <input
                value={editingBank.upi_id || ''}
                onChange={(event) => setEditingBank({ ...editingBank, upi_id: event.target.value })}
                placeholder="e.g. business@okaxis"
              />
            </label>
            <label className="check-inline form-wide">
              <input
                type="checkbox"
                checked={Boolean(editingBank.is_invoice_default)}
                onChange={(event) => setEditingBank({ ...editingBank, is_invoice_default: event.target.checked })}
              />
              <span>Use this bank account on Tax &amp; Proforma Invoices (Active for Invoice)</span>
            </label>
            <div className="form-actions form-wide">
              <label className="check-inline">
                <input
                  type="checkbox"
                  checked={editingBank.is_restricted}
                  onChange={(event) => setEditingBank({ ...editingBank, is_restricted: event.target.checked })}
                />
                <span>Admin &amp; CA Restricted (Hidden from Accountant/Staff)</span>
              </label>
              <div className="button-row">
                <button type="button" className="button secondary" onClick={() => setEditingBank(null)}>Cancel</button>
                <button type="submit" className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save Bank Account'}</button>
              </div>
            </div>
          </form>
        </section>
      </div>
    )}

    {canManage && <form className="form-grid" onSubmit={(event) => void savePeriod(event)}>
      <label>Start date<input type="date" required value={form.start_date} onChange={(event) => setForm({ ...form, start_date: event.target.value })} /></label>
      <label>End date<input type="date" required value={form.end_date} onChange={(event) => setForm({ ...form, end_date: event.target.value })} /></label>
      <div className="form-actions">
        <label className="check-inline">
          <input type="checkbox" checked={form.is_locked} onChange={(event) => setForm({ ...form, is_locked: event.target.checked })} />
          <span>Lock this period</span>
        </label>
        <button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save financial year'}</button>
      </div>
    </form>}
    <h4>Financial years</h4>{years.length === 0 ? <PanelEmpty text="No financial year period locks configured." /> : <div className="table-scroll"><table><thead><tr><th>Start</th><th>End</th><th>Status</th><th>Action</th></tr></thead><tbody>{years.map((year) => <tr key={year.id}><td>{formatAuditDateOnly(year.start_date)}</td><td>{formatAuditDateOnly(year.end_date)}</td><td><span className={`status ${year.is_locked ? 'locked' : 'open'}`}>{year.is_locked ? 'Locked' : 'Open'}</span></td><td>{canManage && <button className="button secondary small-button" disabled={busy} onClick={() => void toggle(year)}>{year.is_locked ? 'Unlock' : 'Lock'}</button>}</td></tr>)}</tbody></table></div>}

    <div className="audit-toolbar">
      <h4>
        <ShieldCheck size={16} color="#0284c7" />
        <span>Audit Trail</span>
        <button
          type="button"
          className="count-chip"
          style={{ cursor: 'pointer', border: '1px solid #cbd5e1' }}
          aria-expanded={isAuditOpen}
          onClick={() => setIsAuditOpen((prev) => !prev)}
          title={isAuditOpen ? 'Click to collapse audit trail' : 'Click to expand audit trail'}
        >
          {isAuditOpen && query ? `${filteredAudit.length} of ${audit.length}` : `${audit.length} audit events`} {isAuditOpen ? '▴' : '▾'}
        </button>
      </h4>
      {isAuditOpen && (
        <div className="audit-search-wrap">
          <Search size={14} />
          <input
            type="search"
            className="audit-search-input"
            value={auditSearch}
            onChange={(event) => setAuditSearch(event.target.value)}
            placeholder="Search by Actor, Action, or Voucher #..."
            aria-label="Filter audit trail by actor, action, or voucher number"
          />
        </div>
      )}
    </div>

    {isAuditOpen && (filteredAudit.length === 0 ? (
      <PanelEmpty text={audit.length === 0 ? 'No audit events recorded.' : 'No audit events match your search.'} />
    ) : (
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Timestamp</th>
              <th>Actor</th>
              <th>Action</th>
              <th>Entity</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            {filteredAudit.map((entry, index) => {
              const badge = getAuditActionBadge(entry.action);
              const chips = buildAuditDetailChips(entry, company.currency);
              const isExpanded = Boolean(expandedAudit[index]);
              return (
                <tr key={`${entry.entity}-${entry.entity_id}-${index}`}>
                  <td style={{ fontWeight: 600, color: '#334155' }}>{formatAuditTimestamp(entry.date)}</td>
                  <td style={{ fontWeight: 600, color: '#0f172a' }}>{entry.actor}</td>
                  <td><span className={`status ${badge.tone}`}>{badge.label}</span></td>
                  <td>
                    <span className="audit-chip">{entry.entity} #{entry.entity_id}</span>
                  </td>
                  <td className="audit-details-cell">
                    <div className="audit-summary-row">
                      <div className="audit-summary-badges">
                        {chips.map((chip, chipIdx) => (
                          <span key={chipIdx} className={`audit-chip ${chip.kind && chip.kind !== 'default' ? chip.kind : ''}`}>
                            {chip.text}
                          </span>
                        ))}
                      </div>
                      <button
                        type="button"
                        className="audit-json-toggle"
                        onClick={() => setExpandedAudit((prev) => ({ ...prev, [index]: !prev[index] }))}
                        title="Toggle raw JSON payload"
                      >
                        <Code2 size={11} style={{ verticalAlign: 'middle', marginRight: '3px' }} />
                        {isExpanded ? 'Hide JSON' : 'JSON'}
                      </button>
                    </div>
                    {isExpanded && (
                      <pre className="audit-json-pre">{JSON.stringify(entry.details, null, 2)}</pre>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    ))}
  </section>;
}
