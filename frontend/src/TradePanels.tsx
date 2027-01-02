import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  CheckCircle, Download, FileText, Landmark, Mail, MessageCircle, Plus, Printer, Search, Trash2, X, XCircle,
} from 'lucide-react';
import { request } from './api';
import {
  buildMailtoUrl, buildPaymentReminderMsg, buildQuotationMsg, buildWhatsAppUrl, type CommLang,
} from './commTemplates';
import {
  PaymentVoucherPrint, PurchaseBillPrint, ReturnNotePrint, SalesInvoicePrint,
} from './PrintSuite';
import {
  LOT_CATEGORY_OPTIONS, PACK_TYPE_OPTIONS, QC_STATUS_OPTIONS, WORK_TYPE_OPTIONS,
} from './StickerPrinterModal';
import { SalesPurchaseChart } from './SalesPurchaseChart';
import { PaymentAllocationPanel } from './PaymentAllocationPanel';
import { BankStatementPanel } from './BankStatementPanel';
import { fetchGrnLots, printGrnGateSlip } from './InwardGrnModal';
import type { GrnRecord } from './InwardGrnModal';
import { StickerPrinterModal } from './StickerPrinterModal';
import type { CompanyDetails, InventoryLotRecord, LotPieceRecord, PartyPrintPrefs } from './types';

const newIdemKey = () => (typeof crypto !== 'undefined' && crypto.randomUUID
  ? crypto.randomUUID()
  : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const addDays = (iso: string, days: number) => {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  dt.setDate(dt.getDate() + days);
  return dt.toISOString().slice(0, 10);
};
const GST_SLABS = ['0', '5', '12', '18', '28'];

const exportCsv = (rows: Record<string, string | number>[], filename: string) => {
  if (!rows.length) return;
  const csvCell = (val: unknown) => {
    const s = String(val ?? '');
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const headers = Object.keys(rows[0]);
  const csv = [
    headers.map(csvCell).join(','),
    ...rows.map((r) => headers.map((h) => csvCell(r[h])).join(',')),
  ].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
};

type Party = {
  id: number; party_type: string; name: string; email: string; phone: string;
  tax_id: string; gst_category?: string; city?: string; postal_code?: string; address?: string;
  pan_no?: string; state?: string; contact_person?: string;
  print_prefs?: PartyPrintPrefs;
};
type Item = {
  id: number; sku: string; name: string; category?: string;
  unit: string; alt_unit?: string; alt_unit_factor?: string;
  hsn_code?: string; gst_rate?: string; purchase_rate?: string; selling_rate?: string;
  batch_specs: string; available_stock?: string;
};
type Lot = InventoryLotRecord;

const snapGstSlab = (rate?: string | number): string => {
  const num = Number(rate ?? 18);
  if (!Number.isFinite(num)) return '18';
  return GST_SLABS.reduce((best, slab) =>
    Math.abs(Number(slab) - num) < Math.abs(Number(best) - num) ? slab : best
  );
};

const inferGstSplitFromParty = (
  company: CompanyDetails,
  party?: Party,
): { taxType: 'CGST_SGST' | 'IGST'; note: string } => {
  if (company.tax_regime !== 'GST') return { taxType: 'CGST_SGST', note: 'HST / VAT' };
  if (!party) return { taxType: 'CGST_SGST', note: '' };
  const gstin = String(party.tax_id || '').trim().toUpperCase();
  if (party.gst_category === 'SEZ') {
    return { taxType: 'IGST', note: `${gstin || 'SEZ'} · SEZ Supply → Auto IGST` };
  }
  const stateMatch = /^(\d{2})/.exec(gstin);
  if (stateMatch) {
    const stateCode = stateMatch[1];
    if (stateCode !== '24') {
      return { taxType: 'IGST', note: `GSTIN ${gstin} (State ${stateCode} ≠ 24) → Auto IGST` };
    }
    return { taxType: 'CGST_SGST', note: `GSTIN ${gstin} (State 24) → Auto CGST + SGST` };
  }
  return { taxType: 'CGST_SGST', note: `${party.gst_category || 'Unregistered'} → CGST + SGST` };
};

const generateDefaultLotNumber = (
  sku: string | undefined,
  recDate: string,
  existingLots: Lot[],
  extraUsed: string[],
): string => {
  const prefix = (sku || 'PUR').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 8) || 'PUR';
  const ymd = (recDate || today()).replace(/-/g, '').slice(2);
  const taken = new Set([
    ...existingLots.map((l) => l.lot_number.trim().toUpperCase()),
    ...extraUsed.map((x) => x.trim().toUpperCase()).filter(Boolean),
  ]);
  for (let i = 1; i < 9999; i += 1) {
    const candidate = `LOT-${prefix}-${ymd}-${String(i).padStart(2, '0')}`;
    if (!taken.has(candidate.toUpperCase())) return candidate;
  }
  return `LOT-${prefix}-${Date.now()}`;
};

const itemHasAltUnit = (it?: Item | null) => {
  if (!it) return false;
  const conv = Number(it.alt_unit_factor || 0);
  return Boolean(
    it.alt_unit && conv > 0 && it.alt_unit.trim().toLowerCase() !== (it.unit || '').trim().toLowerCase()
  );
};

function QuickNewItemModal(props: {
  company: CompanyDetails;
  existingItems: Item[];
  onClose: () => void;
  onCreated: (created: Item) => void;
}) {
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
    for (const it of props.existingItems) {
      const m = re.exec(String(it.sku || '').trim());
      if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
    }
    return `${prefix}-${String(maxNum + 1).padStart(3, '0')}`;
  };
  const [form, setForm] = useState({
    sku: nextSkuForCategory('RAW_MATERIAL'),
    name: '',
    category: 'RAW_MATERIAL',
    unit: 'Kg',
    alt_unit: '',
    alt_unit_factor: '1',
    hsn_code: '',
    gst_rate: '18',
    purchase_rate: '0',
    selling_rate: '0',
    batch_specs: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const created = await request<Item>(`/companies/${props.company.id}/stock-items/`, {
        method: 'POST',
        body: JSON.stringify(form),
      });
      props.onCreated(created);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not create item.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" style={{ zIndex: 90 }} onClick={props.onClose}>
      <section className="modal-card" style={{ width: '560px', maxWidth: '95vw' }} onClick={(e) => e.stopPropagation()}>
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">STOCK ITEM MASTER</p>
            <h3 style={{ margin: 0 }}>+ Add New Item</h3>
          </div>
          <button type="button" className="icon-button" onClick={props.onClose}><X size={16} /></button>
        </div>
        {error && <div className="error-box" style={{ marginBottom: '10px' }}>{error}</div>}
        <form className="form-grid" onSubmit={(e) => void submit(e)}>
          <label>SKU / Code *<input required value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} /></label>
          <label>Item Name *<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Poly Yarn 20D" /></label>
          <label>Category
            <select
              value={form.category}
              onChange={(e) => {
                const nextCat = e.target.value;
                setForm({ ...form, category: nextCat, sku: nextSkuForCategory(nextCat) });
              }}
            >
              <option value="RAW_MATERIAL">Raw Material</option>
              <option value="FINISHED_GOODS">Finished Goods</option>
              <option value="PACKAGING">Packaging</option>
              <option value="CONSUMABLES">Consumables</option>
              <option value="UTILITY">Free / Utility</option>
            </select>
          </label>
          <label>Primary Unit *
            <select value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}>
              {['Kg', 'Ltr', 'Mtr', 'Nos', 'Pcs', 'Box', 'Drum', 'Roll', 'Ton'].map((u) => (
                <option key={u} value={u}>{u}</option>
              ))}
            </select>
          </label>
          <label>Alt Unit (Optional)
            <input
              list="quick-alt-unit-options"
              value={form.alt_unit}
              onChange={(e) => setForm({ ...form, alt_unit: e.target.value })}
              placeholder="Select or type: Box / Loose / Nos / Kg..."
            />
            <datalist id="quick-alt-unit-options">
              {['Box', 'Loose', 'Barrel', 'Tin', 'Bunch', 'Roll', 'Sheet', 'Coil', 'Bag', 'Drum', 'Nos', 'Pcs', 'Kg', 'Ltr', 'Mtr'].map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </label>
          <label>1 Primary = Alt Factor<input type="number" min="0.0001" step="0.0001" value={form.alt_unit_factor} onChange={(e) => setForm({ ...form, alt_unit_factor: e.target.value })} /></label>
          <label>HSN / SAC<input value={form.hsn_code} onChange={(e) => setForm({ ...form, hsn_code: e.target.value })} placeholder="e.g. 3907" /></label>
          <label>GST %
            <select value={form.gst_rate} onChange={(e) => setForm({ ...form, gst_rate: e.target.value })}>
              {GST_SLABS.map((s) => <option key={s} value={s}>{s}%</option>)}
            </select>
          </label>
          <label>Purchase Rate ({props.company.currency})<input type="number" min="0" step="0.01" value={form.purchase_rate} onChange={(e) => setForm({ ...form, purchase_rate: e.target.value })} /></label>
          <label>Selling Rate ({props.company.currency})<input type="number" min="0" step="0.01" value={form.selling_rate} onChange={(e) => setForm({ ...form, selling_rate: e.target.value })} /></label>
          <label className="form-wide">Specs / Notes<input value={form.batch_specs} onChange={(e) => setForm({ ...form, batch_specs: e.target.value })} placeholder="Grade / GSM / Color" /></label>
          <div className="dialog-actions form-wide">
            <button type="button" className="button secondary" onClick={props.onClose}>Cancel</button>
            <button type="submit" className="button primary" disabled={saving}>{saving ? 'Saving…' : 'Save & Select Item'}</button>
          </div>
        </form>
      </section>
    </div>
  );
}
type VoucherRow = {
  id: number; number: string; type: string; date: string; status: 'DRAFT' | 'POSTED' | 'REJECTED';
  narration: string; cost_centre: string; party_id?: number | null; party: string; party_tax_id?: string;
  gross: string; base: string; tax: string; other_cuts: string;
  payment_status: 'PAID' | 'UNPAID' | 'PARTIAL'; utr_or_cheque?: string; cleared_date?: string | null;
  created_by?: string; approved_by?: string;
  lot_allocations?: { lot_id: number; item_id: number; quantity: string; direction: 'IN' | 'OUT' }[];
  metadata?: {
    due_date?: string; tax_rate?: string; tax_type?: string; payment_mode?: string;
    return_kind?: string; ref_voucher?: string; doc_type?: string;
    line_items?: {
      item_id?: number; item_name?: string; sku?: string; unit?: string;
      lot_id?: number; lot_number?: string; batch_specs?: string;
      quantity?: string | number; unit_price?: string | number; unit_cost?: string | number; line_total?: string | number;
    }[];
  };
};

interface PanelProps {
  company: CompanyDetails;
  costCentres: CompanyDetails['cost_centres'];
  costCentre: string;
  staffLocked: boolean;
  onCostCentre: (value: string) => void;
  onMessage: (value: string) => void;
  onRefresh: () => Promise<void>;
}

const buildTaxLines = (
  company: CompanyDetails,
  taxType: string,
  amount: number,
  debit: boolean,
  inputTax: boolean,
) => {
  if (amount <= 0) return [];
  if (company.tax_regime !== 'GST') {
    return [{
      account_code: inputTax ? '1300' : '2200',
      debit: debit ? amount.toFixed(2) : '0',
      credit: debit ? '0' : amount.toFixed(2),
      description: inputTax ? 'HST / VAT input tax' : 'HST / VAT payable',
    }];
  }
  if (taxType === 'IGST') {
    return [{
      account_code: inputTax ? '1330' : '2230',
      debit: debit ? amount.toFixed(2) : '0',
      credit: debit ? '0' : amount.toFixed(2),
      description: inputTax ? 'IGST input tax' : 'IGST payable',
    }];
  }
  const cgst = Math.floor(amount * 50) / 100;
  const sgst = Number((amount - cgst).toFixed(2));
  return [
    { account_code: inputTax ? '1310' : '2210', debit: debit ? cgst.toFixed(2) : '0', credit: debit ? '0' : cgst.toFixed(2), description: inputTax ? 'CGST ITC' : 'CGST Payable' },
    { account_code: inputTax ? '1320' : '2220', debit: debit ? sgst.toFixed(2) : '0', credit: debit ? '0' : sgst.toFixed(2), description: inputTax ? 'SGST ITC' : 'SGST Payable' },
  ].filter((line) => Number(line.debit) > 0 || Number(line.credit) > 0);
};

/* ============================================================================
   1. FULL MULTI-LINE SELLING PANEL (FIFO Lot Picker + GST/HST + A4 Print)
   ============================================================================ */
type SaleLineDraft = {
  item_id: string; unit_price: string; is_foc?: boolean; discount_percentage?: string;
  pkgs_text?: string;
  selectedLots: Record<number, string>;
  selectedPieces?: Record<number, number[]>;
};

const parsePieceRange = (raw: string): number[] => {
  const out = new Set<number>();
  String(raw || '').split(/[,;\s]+/).forEach((tok) => {
    const t = tok.trim().replace(/^\//, '');
    if (!t) return;
    if (t.includes('-')) {
      const [a, b] = t.split('-').map((x) => parseInt(x.trim(), 10));
      if (!Number.isNaN(a) && !Number.isNaN(b) && a > 0 && b >= a && b - a <= 500) {
        for (let i = a; i <= b; i += 1) out.add(i);
      }
    } else {
      const n = parseInt(t, 10);
      if (!Number.isNaN(n) && n > 0) out.add(n);
    }
  });
  return Array.from(out).sort((x, y) => x - y);
};

const formatPieceRanges = (nums: number[]): string => {
  if (!nums.length) return '';
  const sorted = [...new Set(nums)].sort((a, b) => a - b);
  const parts: string[] = [];
  let start = sorted[0], end = sorted[0];
  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i] === end + 1) end = sorted[i];
    else { parts.push(start === end ? `/${start}` : `/${start}-${end}`); start = end = sorted[i]; }
  }
  parts.push(start === end ? `/${start}` : `/${start}-${end}`);
  return parts.join(', ');
};

export function SellingPanel(props: PanelProps) {
  const fmt = new Intl.NumberFormat(props.company.currency === 'INR' ? 'en-IN' : undefined, {
    style: 'currency', currency: props.company.currency, minimumFractionDigits: 2,
  });
  const defaultCC = props.staffLocked ? (props.company.default_cost_centre || 'HO') : (props.costCentre === 'ALL' ? 'TRADING' : props.costCentre);
  const canApprove = ['ADMIN', 'OWNER', 'ACCOUNTANT', 'CA', 'MANAGER', 'GM', 'CEO'].includes(props.company.role || '');

  const [customers, setCustomers] = useState<Party[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [lots, setLots] = useState<Lot[]>([]);
  const [vouchers, setVouchers] = useState<VoucherRow[]>([]);
  const [chartVouchers, setChartVouchers] = useState<VoucherRow[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'POSTED' | 'DRAFT' | 'PROFORMA'>('ALL');
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingNumber, setEditingNumber] = useState<string>('');
  const [editingOrigAllocs, setEditingOrigAllocs] = useState<Record<number, number>>({});
  const [sourcePiRef, setSourcePiRef] = useState<{ id: number; number: string } | null>(null);
  const blankSaleForm = () => ({
    doc_type: 'TAX_INVOICE' as 'TAX_INVOICE' | 'PROFORMA' | 'CHALLAN' | 'JOB_WORK', transport_ref: '',
    date: today(), due_date: addDays(today(), 30), cost_centre: defaultCC,
    party_id: '', payment_mode: 'CREDIT' as 'CREDIT' | 'CASH' | 'BANK',
    tax_rate: '18', tax_type: 'CGST_SGST', narration: '', round_off: '0.00',
    delivery_note: '', payment_terms: '', reference_no: '', buyer_order_no: '', buyer_order_date: '',
    dispatch_doc_no: '', delivery_note_date: '', dispatched_through: '', destination: '',
    terms_of_delivery: '', total_parcels: '',
    ship_to_name: '', ship_to_address: '', ship_to_tax_id: '', ship_to_state: '',
  });
  const resetAndCloseModal = () => {
    setShowModal(false);
    setEditingId(null);
    setEditingNumber('');
    setEditingOrigAllocs({});
    setSourcePiRef(null);
    setOpenPiecePicker(null);
    setError('');
  };
  const openNewSaleModal = () => {
    setEditingId(null);
    setEditingNumber('');
    setEditingOrigAllocs({});
    setSourcePiRef(null);
    setForm(blankSaleForm());
    setLines([{ item_id: '', unit_price: '', is_foc: false, discount_percentage: '0', pkgs_text: '', selectedLots: {}, selectedPieces: {} }]);
    setOpenPiecePicker(null);
    setError('');
    setShowModal(true);
  };
  const [newItemRowIdx, setNewItemRowIdx] = useState<number | null>(null);
  const [printVoucher, setPrintVoucher] = useState<VoucherRow | null>(null);
  const [shareRow, setShareRow] = useState<VoucherRow | null>(null);
  const [shareKind, setShareKind] = useState<'QUOTE' | 'PAYMENT'>('QUOTE');
  const [shareLang, setShareLang] = useState<CommLang>('gu');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [idemKey, setIdemKey] = useState(() => newIdemKey());

  const [form, setForm] = useState({
    doc_type: 'TAX_INVOICE' as 'TAX_INVOICE' | 'PROFORMA' | 'CHALLAN' | 'JOB_WORK', transport_ref: '',
    date: today(), due_date: addDays(today(), 30), cost_centre: defaultCC,
    party_id: '', payment_mode: 'CREDIT' as 'CREDIT' | 'CASH' | 'BANK',
    tax_rate: '18', tax_type: 'CGST_SGST', narration: '', round_off: '0.00',
    delivery_note: '', payment_terms: '', reference_no: '', buyer_order_no: '', buyer_order_date: '',
    dispatch_doc_no: '', delivery_note_date: '', dispatched_through: '', destination: '',
    terms_of_delivery: '', total_parcels: '',
    ship_to_name: '', ship_to_address: '', ship_to_tax_id: '', ship_to_state: '',
  });
  const [showDispatchMeta, setShowDispatchMeta] = useState(false);
  const [lotPiecesCache, setLotPiecesCache] = useState<Record<number, LotPieceRecord[]>>({});
  const [openPiecePicker, setOpenPiecePicker] = useState<{ lineIdx: number; lotId: number } | null>(null);
  const [pieceQuickText, setPieceQuickText] = useState('');
  const [lines, setLines] = useState<SaleLineDraft[]>([{ item_id: '', unit_price: '', is_foc: false, discount_percentage: '0', pkgs_text: '', selectedLots: {}, selectedPieces: {} }]);

  const loadPiecesForLot = async (lineIdx: number, lotId: number) => {
    setOpenPiecePicker({ lineIdx, lotId });
    setPieceQuickText('');
    if (!lotPiecesCache[lotId]) {
      try {
        const rows = await request<LotPieceRecord[]>(`/companies/${props.company.id}/lots/${lotId}/pieces/`);
        setLotPiecesCache((prev) => ({ ...prev, [lotId]: rows }));
      } catch (r) {
        setError(r instanceof Error ? r.message : 'Could not load pieces.');
      }
    }
  };
  const applyPiecesSelection = (lineIdx: number, lot: Lot, nextPieceNos: number[]) => {
    const pieces = (lotPiecesCache[lot.id] || []).filter((p) => p.status === 'IN_STOCK' && nextPieceNos.includes(p.piece_no));
    const sumQty = pieces.reduce((s, p) => s + Number(p.quantity || 0), 0);
    setLines((prev) => prev.map((row, idx) => {
      if (idx !== lineIdx) return row;
      const nextPiecesMap = { ...(row.selectedPieces || {}), [lot.id]: pieces.map((p) => p.piece_no) };
      const nextLotsMap = { ...row.selectedLots, [lot.id]: sumQty > 0 ? sumQty.toFixed(3) : '' };
      const pkgLabel = pieces.length > 0 ? `${pieces.length} ${lot.pack_type || 'Pcs'}` : (row.pkgs_text || '');
      return { ...row, selectedPieces: nextPiecesMap, selectedLots: nextLotsMap, pkgs_text: pkgLabel };
    }));
  };

  const refresh = async () => {
    const [partyRows, itemRows, lotRows, vRows] = await Promise.all([
      request<Party[]>(`/companies/${props.company.id}/parties/?type=CUSTOMER`),
      request<Item[]>(`/companies/${props.company.id}/items/`),
      request<Lot[]>(`/companies/${props.company.id}/lots/`),
      Promise.all([
        request<VoucherRow[]>(`/companies/${props.company.id}/vouchers/`),
        request<any[]>(`/companies/${props.company.id}/proformas/`).catch(() => []),
      ]).then(([vRows, piRows]) => {
        const mappedPis: VoucherRow[] = (piRows || []).map((pi: any) => ({
          id: pi.id,
          number: pi.number,
          type: 'SAL',
          voucher_type: 'SAL',
          voucher_date: pi.date,
          narration: pi.narration || '[PROFORMA INVOICE]',
          party_id: pi.party_id,
          party: pi.party_name || pi.party || '',
          party_name: pi.party_name || '',
          cost_centre_id: pi.cost_centre_id,
          date: pi.date,
          base: pi.base_amount,
          tax: pi.tax_amount,
          gross: pi.gross_amount,
          base_amount: pi.base_amount,
          tax_amount: pi.tax_amount,
          gross_amount: pi.gross_amount,
          payment_status: 'UNPAID',
          created_by: 'Proforma',
          approved_by: '—',
          status: 'DRAFT',
          metadata: {
            _is_proforma_table: true,
            _proforma_id: pi.id,
            _proforma_status: pi.status,
            converted_voucher_id: pi.converted_voucher_id || null,
            converted_voucher_number: pi.converted_voucher_number || '',
            converted_voucher_status: pi.converted_voucher_status || '',
            converted_dispatch_status: pi.converted_dispatch_status || '',
            doc_type: 'PROFORMA',
            due_date: pi.due_date || '',
            tax_rate: String(Number(pi.tax_rate ?? 18)),
            tax_type: pi.tax_type,
            payment_mode: pi.payment_mode,
            line_items: pi.line_items || [],
          },
        } as any));
        return [...mappedPis, ...vRows];
      }),
    ]);
    setCustomers(partyRows);
    setItems(itemRows);
    setLots(lotRows);
    setChartVouchers(vRows);
    setVouchers(vRows.filter((v) => v.type === 'SAL' && !v.number.includes('-SAL-')));
  };

  useEffect(() => {
    void refresh().catch((r: unknown) => setError(r instanceof Error ? r.message : 'Could not load sales register.'));
  }, [props.company.id]);

  const selectedCustomer = customers.find((c) => String(c.id) === form.party_id);
  const gstAutoInfo = inferGstSplitFromParty(props.company, selectedCustomer);

  // Totals across lines
  const computedLines = lines.map((ln) => {
    const itemObj = items.find((it) => String(it.id) === ln.item_id);
    const itemLots = lots.filter((lt) => lt.item_id === itemObj?.id);
    const picked = itemLots.filter((lt) => Number(ln.selectedLots[lt.id] || 0) > 0);
    const qty = form.doc_type === 'PROFORMA' ? Number(ln.selectedLots[0] || 0) : picked.reduce((s, lt) => s + Number(ln.selectedLots[lt.id]), 0);
    const cogs = picked.reduce((s, lt) => s + Number(ln.selectedLots[lt.id]) * Number(lt.unit_cost), 0);
    const rate = ln.is_foc ? 0 : Number(ln.unit_price || 0);
    const disc = ln.is_foc ? 0 : Math.min(100, Math.max(0, Number(ln.discount_percentage || 0)));
    const lineBase = Math.round(qty * rate * (1 - disc / 100) * 100) / 100;
    return { ...ln, itemObj, itemLots, picked, qty, cogs, lineBase };
  });
  const totalBase = Math.round(computedLines.reduce((s, l) => s + l.lineBase, 0) * 100) / 100;
  const totalTax = Math.round(totalBase * Number(form.tax_rate || 0)) / 100;
  const roundOffNum = Math.round((Number(form.round_off || 0) || 0) * 100) / 100;
  const rawGross = Math.round((totalBase + totalTax) * 100) / 100;
  const totalGross = Math.round((rawGross + roundOffNum) * 100) / 100;
  const totalQty = computedLines.reduce((s, l) => s + l.qty, 0);
  const totalCogs = Math.round(computedLines.reduce((s, l) => s + l.cogs, 0) * 100) / 100;

  const submitSale = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (!form.party_id) throw new Error('Choose a Customer.');
      const isProforma = form.doc_type === 'PROFORMA';
      if (computedLines.length === 0 || computedLines.some((l) => !l.itemObj || l.qty <= 0 || (!l.is_foc && Number(l.unit_price) <= 0))) {
        throw new Error(isProforma ? 'Each line needs an item, rate, and quantity.' : 'Each line needs an item, unit price (unless FOC), and exact positive quantities picked from FIFO lots.');
      }
      if (totalGross <= 0) {
        throw new Error('Invoice grand total must be greater than 0.00; keep at least one billed row alongside any FOC item.');
      }
      const lotMap = new Map<number, number>();
      for (const l of computedLines) {
        for (const lt of l.picked) {
          const pickedQty = Number(l.selectedLots[lt.id] || 0);
          const prevSum = lotMap.get(lt.id) || 0;
          if (pickedQty + prevSum > Number(lt.available_quantity || 0) + (editingOrigAllocs[lt.id] || 0)) {
            throw new Error(`Lot ${lt.lot_number} only has ${(Number(lt.available_quantity || 0) + (editingOrigAllocs[lt.id] || 0)).toFixed(3)} available.`);
          }
          lotMap.set(lt.id, prevSum + pickedQty);
        }
      }

      const debitAcc = form.payment_mode === 'CASH' ? '1010' : form.payment_mode === 'BANK' ? '1000' : '1100';
      const debitDesc = form.payment_mode === 'CASH' ? 'Cash sale receipt' : form.payment_mode === 'BANK' ? 'Bank / UPI sale receipt' : 'Customer receivable';
      const glLines: { account_code: string; debit: string; credit: string; description: string }[] = [
        { account_code: debitAcc, debit: totalGross.toFixed(2), credit: '0', description: debitDesc },
        { account_code: '4000', debit: '0', credit: totalBase.toFixed(2), description: 'Sales' },
        ...buildTaxLines(props.company, form.tax_type, totalTax, false, false),
      ];
      if (roundOffNum > 0) {
        glLines.push({ account_code: '5100', debit: '0', credit: roundOffNum.toFixed(2), description: 'Round-off / Adjustment' });
      } else if (roundOffNum < 0) {
        glLines.push({ account_code: '5100', debit: Math.abs(roundOffNum).toFixed(2), credit: '0', description: 'Round-off / Adjustment' });
      }
      if (totalCogs > 0) {
        glLines.push(
          { account_code: '5300', debit: totalCogs.toFixed(2), credit: '0', description: 'Cost of goods sold' },
          { account_code: '1200', debit: '0', credit: totalCogs.toFixed(2), description: 'Inventory cost' },
        );
      }
      const lotAllocations = Array.from(lotMap.entries()).map(([lot_id, qty]) => ({
        lot_id, quantity: qty.toFixed(3), direction: 'OUT',
      }));
      const selectedPiecesMeta: Record<string, number[]> = {};
      for (const l of computedLines) {
        if (l.selectedPieces) {
          Object.entries(l.selectedPieces).forEach(([lid, arr]) => {
            if (arr && arr.length > 0) {
              selectedPiecesMeta[lid] = [...new Set([...(selectedPiecesMeta[lid] || []), ...arr])];
            }
          });
        }
      }
      const lineItemsMeta = computedLines.map((l) => {
        const pieceNosList = l.selectedPieces
          ? Object.values(l.selectedPieces).flat().sort((a, b) => a - b)
          : [];
        return {
          item_id: l.itemObj!.id,
          item_name: l.itemObj!.name,
          sku: l.itemObj!.sku,
          unit: l.itemObj!.unit,
          hsn_code: l.itemObj!.hsn_code || '',
          quantity: l.qty.toFixed(3),
          unit_price: Number(l.unit_price).toFixed(2),
          discount_percentage: l.discount_percentage || '0',
          line_total: l.lineBase.toFixed(2),
          pkgs_text: (l.pkgs_text || '').trim(),
          piece_nos: pieceNosList.length > 0 ? formatPieceRanges(pieceNosList) : '',
        };
      });

      const res = isProforma
        ? await request<{ id: number; number: string }>(
            editingId ? `/companies/${props.company.id}/proformas/${editingId}/` : `/companies/${props.company.id}/proformas/`,
            {
              method: editingId ? 'PATCH' : 'POST',
              body: JSON.stringify({
                date: form.date,
                due_date: form.due_date || null,
                party_id: Number(form.party_id),
                cost_centre_id: props.costCentres.find((cc) => cc.code === (props.staffLocked ? props.company.default_cost_centre : form.cost_centre))?.id,
                payment_mode: form.payment_mode,
                tax_rate: form.tax_rate,
                tax_type: form.tax_type,
                narration: form.narration.trim() || '[PROFORMA INVOICE]',
                line_items: lineItemsMeta,
                base_amount: lineItemsMeta.reduce((sum, x) => sum + Number(x.line_total || 0), 0).toFixed(2),
                tax_amount: Number(totalTax || 0).toFixed(2),
                gross_amount: (lineItemsMeta.reduce((sum, x) => sum + Number(x.line_total || 0), 0) + Number(totalTax || 0)).toFixed(2),
              }),
            }
          )
        : await request<{ id: number; number: string }>(editingId ? `/vouchers/${editingId}/` : `/companies/${props.company.id}/vouchers/`, {
        method: editingId ? 'PATCH' : 'POST',
        headers: { 'Idempotency-Key': idemKey },
        body: JSON.stringify({
          voucher_type: 'SAL',
          date: form.date,
          cost_centre: props.staffLocked ? props.company.default_cost_centre : form.cost_centre,
          party_id: Number(form.party_id),
          narration: [form.doc_type === 'PROFORMA' ? '[PROFORMA INVOICE]' : form.doc_type === 'CHALLAN' ? '[DELIVERY CHALLAN]' : form.doc_type === 'JOB_WORK' ? '[JOB WORK INVOICE · SAC 9988]' : '', form.transport_ref ? `Dispatch/LR: ${form.transport_ref.trim()}` : '', form.narration.trim() || `Sales: ${lineItemsMeta.map((x) => `${x.item_name} (${x.quantity})`).join(', ')}`].filter(Boolean).join(' · '),
          lines: glLines,
          gross_amount: totalGross.toFixed(2),
          base_amount: totalBase.toFixed(2),
          tax_amount: totalTax.toFixed(2),
          payment_status: (form.payment_mode === 'CASH' || form.payment_mode === 'BANK') ? 'PAID' : 'UNPAID',
          lot_allocations: form.doc_type === 'PROFORMA' ? [] : lotAllocations,
          metadata: {
            ...(lineItemsMeta.length === 1 ? { item_id: lineItemsMeta[0].item_id, quantity: lineItemsMeta[0].quantity } : {}),
            total_quantity: totalQty.toFixed(3),
            stock_direction: 'OUT',
            payment_mode: form.payment_mode,
            due_date: form.due_date,
            tax_rate: form.tax_rate,
            tax_type: form.tax_type,
            round_off: roundOffNum.toFixed(2),
            doc_type: form.doc_type,
            ...(sourcePiRef ? { source_proforma_id: sourcePiRef.id, source_proforma_number: sourcePiRef.number } : {}),
            transport_ref: form.transport_ref,
            delivery_note: form.delivery_note.trim(),
            payment_terms: form.payment_terms.trim(),
            reference_no: form.reference_no.trim(),
            buyer_order_no: form.buyer_order_no.trim(),
            buyer_order_date: form.buyer_order_date.trim(),
            dispatch_doc_no: form.dispatch_doc_no.trim(),
            delivery_note_date: form.delivery_note_date.trim(),
            dispatched_through: form.dispatched_through.trim(),
            destination: form.destination.trim(),
            terms_of_delivery: form.terms_of_delivery.trim(),
            total_parcels: form.total_parcels.trim(),
            ship_to_name: form.ship_to_name.trim(),
            ship_to_address: form.ship_to_address.trim(),
            ship_to_tax_id: form.ship_to_tax_id.trim(),
            ship_to_state: form.ship_to_state.trim(),
            ...(Object.keys(selectedPiecesMeta).length > 0 ? { selected_pieces: selectedPiecesMeta } : {}),
            line_items: lineItemsMeta,
          },
        }),
      });
      setIdemKey(newIdemKey());
      const wasEditing = editingId !== null;
      const savedNo = res.number;
      resetAndCloseModal();
      setLines([{ item_id: '', unit_price: '', is_foc: false, discount_percentage: '0', pkgs_text: '', selectedLots: {}, selectedPieces: {} }]);
      setForm(blankSaleForm());
      await refresh();
      await props.onRefresh();
      props.onMessage(
        wasEditing
          ? `Sales invoice ${savedNo} updated successfully.`
          : isProforma
            ? `Proforma ${savedNo} saved under Selling → "Proforma (PI)" tab (not in Approvals). Click "Send to Factory" or "Convert → Tax Invoice" when ready.`
            : `Sales draft ${savedNo} saved (0 GL impact until approved). Click Print in the table for A4 preview.`
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save sales draft.');
    } finally { setBusy(false); }
  };

  const approveOrReject = async (id: number, action: 'approve' | 'reject') => {
    setBusy(true);
    setError('');
    try {
      const res = await request<{ number: string }>(`/vouchers/${id}/${action}/`, { method: 'POST' });
      await refresh();
      await props.onRefresh();
      props.onMessage(`${action === 'approve' ? 'Posted' : 'Rejected'} ${res.number}.`);
    } catch (r) {
      setError(r instanceof Error ? r.message : `Could not ${action} invoice.`);
    } finally { setBusy(false); }
  };

  const visibleVouchers = vouchers.filter((v) => {
    if (props.costCentre !== 'ALL' && !props.staffLocked && v.cost_centre !== props.costCentre) return false;
    const isPI = (v.metadata?.doc_type || '').toUpperCase() === 'PROFORMA' || String(v.narration || '').includes('[PROFORMA INVOICE]');
    if (statusFilter === 'ALL' && isPI) return false;
    if (statusFilter === 'PROFORMA' && !isPI) return false;
    if (statusFilter === 'DRAFT' && (v.status !== 'DRAFT' || isPI)) return false;
    if (statusFilter === 'POSTED' && v.status !== 'POSTED') return false;
    const q = search.trim().toLowerCase();
    return !q || `${v.number} ${v.party} ${v.narration}`.toLowerCase().includes(q);
  });
  const postedSales = visibleVouchers.filter((v) => v.status === 'POSTED').reduce((s, v) => s + Number(v.gross || 0), 0);
  const draftCount = visibleVouchers.filter((v) => v.status === 'DRAFT' && !(v.metadata as Record<string, unknown> | undefined)?._is_proforma_table).length;

  const [showChart, setShowChart] = useState(false);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {showChart && <SalesPurchaseChart vouchers={chartVouchers} currency={props.company.currency} />}
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h3>Sales Orders &amp; Tax Invoices (Multi-Line + FIFO Lots)</h3>
            <p>Saves as TMP-INV-* draft for Checker approval; deducts exact picked FIFO lots &amp; posts GL once approved.</p>
          </div>
          <div className="button-row">
            <button
              type="button"
              className={showChart ? 'button primary small-button' : 'button secondary small-button'}
              onClick={() => setShowChart((v) => !v)}
            >
              {showChart ? '▾ Hide Monthly Performance' : '▸ Monthly Performance: Sales vs Purchases'}
            </button>
            <button type="button" className="button secondary small-button" onClick={() => exportCsv(visibleVouchers.map((v) => ({
              Invoice: v.number, Customer: v.party, Date: v.date, DueDate: v.metadata?.due_date || '',
              Net: v.base, Tax: v.tax, Gross: v.gross, Status: v.status, Payment: v.payment_status,
            })), 'UnitBiz_Sales')}>
              <Download size={14} /> Export CSV
            </button>
            <button type="button" className="button primary" onClick={openNewSaleModal}>
              <Plus size={15} /> + New Sales Invoice
            </button>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', marginBottom: '16px' }}>
          <div style={{ background: '#fff', padding: '14px', borderRadius: '10px', border: '1px solid #e2e8f0', borderLeft: '4px solid #0284c7' }}>
            <span style={{ fontSize: '11px', fontWeight: 700, color: '#64748b' }}>POSTED SALES TURNOVER</span>
            <div style={{ fontSize: '20px', fontWeight: 800, color: '#0284c7', marginTop: '4px' }}>{fmt.format(postedSales)}</div>
          </div>
          <div style={{ background: '#fff', padding: '14px', borderRadius: '10px', border: '1px solid #e2e8f0', borderLeft: '4px solid #d97706' }}>
            <span style={{ fontSize: '11px', fontWeight: 700, color: '#64748b' }}>PENDING TMP-INV APPROVALS</span>
            <div style={{ fontSize: '20px', fontWeight: 800, color: '#b45309', marginTop: '4px' }}>{draftCount} Drafts</div>
          </div>
          <div style={{ background: '#fff', padding: '14px', borderRadius: '10px', border: '1px solid #e2e8f0', borderLeft: '4px solid #16a34a' }}>
            <span style={{ fontSize: '11px', fontWeight: 700, color: '#64748b' }}>ACTIVE FIFO STOCK LOTS</span>
            <div style={{ fontSize: '20px', fontWeight: 800, color: '#15803d', marginTop: '4px' }}>{lots.filter((l) => Number(l.available_quantity) > 0).length} Lots</div>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
          <div style={{ position: 'relative', width: '280px' }}>
            <Search size={14} style={{ position: 'absolute', left: '10px', top: '10px', color: '#94a3b8' }} />
            <input type="text" placeholder="Search invoice # or customer..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ width: '100%', paddingLeft: '30px' }} />
          </div>
          <div className="button-row">
            {(['ALL', 'POSTED', 'DRAFT', 'PROFORMA'] as const).map((s) => (
              <button key={s} type="button" className={statusFilter === s ? 'button primary small-button' : 'button secondary small-button'} onClick={() => setStatusFilter(s)}>
                {s === 'ALL' ? 'All' : s === 'POSTED' ? 'Posted (#INV)' : s === 'PROFORMA' ? 'Proforma (PI)' : 'Drafts (TMP-INV)'}
              </button>
            ))}
          </div>
        </div>

        {error && <div className="error-box">{error}</div>}
        {visibleVouchers.length === 0 ? (
          <div className="empty-state"><span>No sales invoices recorded yet. Click <strong>+ New Sales Invoice</strong> to create a TMP-INV draft.</span></div>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Invoice #</th><th>Customer</th><th>Date</th><th>Due Date</th><th>Centre</th>
                  <th>Net Base</th><th>Tax</th><th>Grand Total</th><th>Maker / Checker</th>
                  <th>Approval</th><th>Payment</th><th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleVouchers.map((v) => {
                  const meta = (v.metadata || {}) as Record<string, any>;
                  const isPiRow = Boolean(meta._is_proforma_table);
                  const linkedVoucher = isPiRow
                    ? vouchers.find((x) =>
                        !((x.metadata as Record<string, any> | undefined)?._is_proforma_table) &&
                        (Number((x.metadata as Record<string, any> | undefined)?.source_proforma_id) === Number(v.id) ||
                          String((x.metadata as Record<string, any> | undefined)?.source_proforma_number || '') === v.number ||
                          (meta.converted_voucher_id && Number(x.id) === Number(meta.converted_voucher_id)))
                      )
                    : undefined;
                  const linkedNum = linkedVoucher?.number || String(meta.converted_voucher_number || '');
                  const linkedStatus = linkedVoucher?.status || String(meta.converted_voucher_status || '');
                  const linkedDispatch = String((linkedVoucher?.metadata as Record<string, any> | undefined)?.dispatch_status || meta.converted_dispatch_status || '');
                  const piInvoiced = isPiRow && (meta._proforma_status === 'CONVERTED' || linkedStatus === 'POSTED');
                  const piApproved = isPiRow && !piInvoiced && (meta._proforma_status === 'APPROVED' || meta._proforma_status === 'SENT_TO_FACTORY' || Boolean(linkedNum));
                  const piSentToFactory = isPiRow && !piInvoiced && (meta._proforma_status === 'SENT_TO_FACTORY' || Boolean(linkedNum));
                  const piDispatched = piSentToFactory && linkedDispatch === 'DISPATCHED';
                  const isWaitingFactoryDispatch = !isPiRow && v.status === 'DRAFT'
                    && String(meta.doc_type || '').toUpperCase() === 'CHALLAN'
                    && String(v.cost_centre || '').toUpperCase() === 'FACTORY'
                    && String(meta.dispatch_status || '').toUpperCase() !== 'DISPATCHED';
                  const srcPiNum = !isPiRow ? String(meta.source_proforma_number || '') : '';
                  return (
                  <tr key={`${isPiRow ? 'pi' : 'v'}-${v.id}`}>
                    <td className="mono">
                      <div>{v.number}</div>
                      {srcPiNum && (
                        <div style={{ fontSize: '10.5px', color: '#0369a1', fontWeight: 700 }}>
                          {srcPiNum}
                        </div>
                      )}
                      {isPiRow && linkedNum && (
                        <div style={{ fontSize: '10.5px', color: piInvoiced ? '#15803d' : '#b45309', fontWeight: 700 }}>
                          → {linkedNum}
                        </div>
                      )}
                    </td>
                    <td>{v.party || 'Customer'}</td>
                    <td>{v.date}</td>
                    <td>{v.metadata?.due_date || v.date}</td>
                    <td>{v.cost_centre}</td>
                    <td>{meta._prices_hidden ? '—' : fmt.format(Number(v.base || 0))}</td>
                    <td>{meta._prices_hidden ? '—' : fmt.format(Number(v.tax || 0))}</td>
                    <td><strong>{meta._prices_hidden ? '—' : fmt.format(Number(v.gross || 0))}</strong></td>
                    <td style={{ fontSize: '11.5px' }}>{v.created_by || '—'} / {v.approved_by || 'Pending'}</td>
                    <td>
                      {isPiRow ? (
                        piInvoiced ? (
                          <span className="status posted">INVOICED{linkedNum ? ` · ${linkedNum}` : ''}</span>
                        ) : piDispatched ? (
                          <span className="status posted" style={{ background: '#e0f2fe', color: '#0369a1', borderColor: '#bae6fd' }}>DISPATCHED (GL POSTED)</span>
                        ) : piSentToFactory ? (
                          <span className="status draft">SENT TO FACTORY</span>
                        ) : piApproved ? (
                          <span className="status posted" style={{ background: '#dcfce7', color: '#15803d', borderColor: '#86efac' }}>APPROVED · READY</span>
                        ) : (
                          <span className="status draft">OPEN · CHECK</span>
                        )
                      ) : isWaitingFactoryDispatch ? (
                        <span className="status draft">WAITING DISPATCH</span>
                      ) : (
                        <span className={`status ${v.status.toLowerCase()}`}>{v.status}</span>
                      )}
                    </td>
                    <td><span className={`status ${v.payment_status.toLowerCase()}`}>{v.payment_status}</span></td>
                    <td>
                      <div className="button-row">
                        {!meta._prices_hidden && (
                        <>
                        <button type="button" className="button secondary small-button" onClick={() => setPrintVoucher(v)}>
                          <Printer size={12} /> Print
                        </button>
                        <button
                          type="button"
                          className="button secondary small-button"
                          title="Send on WhatsApp / Email (₹0 Free)"
                          onClick={() => {
                            const isPi = Boolean((v.metadata as any)?._is_proforma_table || String((v.metadata as any)?.doc_type || '').toUpperCase() === 'PROFORMA');
                            setShareKind(isPi ? 'QUOTE' : 'PAYMENT');
                            setShareLang('gu');
                            setShareRow(v);
                          }}
                        >
                          <MessageCircle size={12} color="#16a34a" /> WA / Email
                        </button>
                        </>
                        )}
                        {meta._prices_hidden && (
                          <span className="muted" style={{ fontSize: '11px', fontWeight: 700 }} title="Selling prices hidden for Factory Staff. Use Production & BOM → Dispatch Queue for Gate Pass & WA LR.">
                            Gate Pass Only
                          </span>
                        )}
                        <button type="button" className="button secondary small-button" onClick={() => {
                          const meta = (v.metadata || {}) as Record<string, any>;
                          const allocs = Array.isArray(v.lot_allocations) ? v.lot_allocations.filter((a) => a.direction === 'OUT') : [];
                          const origAllocMap: Record<number, number> = {};
                          if (v.status === 'POSTED') {
                            allocs.forEach((a) => {
                              origAllocMap[a.lot_id] = (origAllocMap[a.lot_id] || 0) + Number(a.quantity || 0);
                            });
                          }
                          setEditingId(v.id);
                          setEditingNumber(v.number);
                          setEditingOrigAllocs(origAllocMap);
                          setError('');
                          setForm({
                            doc_type: (meta.doc_type || 'TAX_INVOICE') as any,
                            transport_ref: String(meta.transport_ref || ''),
                            date: v.date,
                            due_date: String(meta.due_date || addDays(v.date, 30)),
                            cost_centre: v.cost_centre || defaultCC,
                            party_id: String(v.party_id || ''),
                            payment_mode: (meta.payment_mode && meta.payment_mode !== 'NONE' ? meta.payment_mode : 'CREDIT') as any,
                            tax_rate: String(meta.tax_rate || '18'),
                            tax_type: String(meta.tax_type || 'CGST_SGST'),
                            narration: v.narration || '',
                            round_off: String(meta.round_off || '0.00'),
                            delivery_note: String(meta.delivery_note || ''),
                            payment_terms: String(meta.payment_terms || ''),
                            reference_no: String(meta.reference_no || ''),
                            buyer_order_no: String(meta.buyer_order_no || ''),
                            buyer_order_date: String(meta.buyer_order_date || ''),
                            dispatch_doc_no: String(meta.dispatch_doc_no || ''),
                            delivery_note_date: String(meta.delivery_note_date || ''),
                            dispatched_through: String(meta.dispatched_through || ''),
                            destination: String(meta.destination || ''),
                            terms_of_delivery: String(meta.terms_of_delivery || ''),
                            total_parcels: String(meta.total_parcels || ''),
                            ship_to_name: String(meta.ship_to_name || ''),
                            ship_to_address: String(meta.ship_to_address || ''),
                            ship_to_tax_id: String(meta.ship_to_tax_id || ''),
                            ship_to_state: String(meta.ship_to_state || ''),
                          });
                          const mLines = Array.isArray(meta.line_items) ? meta.line_items : [];
                          const savedPiecesMeta = (meta.selected_pieces && typeof meta.selected_pieces === 'object') ? meta.selected_pieces as Record<string, number[]> : {};
                          if (mLines.length > 0) {
                            const isProforma = (meta.doc_type || '').toUpperCase() === 'PROFORMA' || String(v.narration || '').includes('[PROFORMA INVOICE]');
                            const usedAllocs = new Set<number>();
                            setLines(mLines.map((ml: any) => {
                              const itemIdNum = Number(ml.item_id || 0);
                              const selectedLots: Record<number, string> = {};
                              const selectedPieces: Record<number, number[]> = {};
                              if (isProforma) {
                                if (ml.quantity) selectedLots[0] = String(ml.quantity);
                              } else {
                                const matching = allocs.filter((a) => !usedAllocs.has(a.lot_id) && a.item_id === itemIdNum);
                                if (matching.length > 0) {
                                  matching.forEach((a) => {
                                    selectedLots[a.lot_id] = String(a.quantity);
                                    usedAllocs.add(a.lot_id);
                                    if (Array.isArray(savedPiecesMeta[String(a.lot_id)])) {
                                      selectedPieces[a.lot_id] = savedPiecesMeta[String(a.lot_id)];
                                    }
                                  });
                                } else if (mLines.length === 1 && allocs.length > 0) {
                                  allocs.forEach((a) => {
                                    selectedLots[a.lot_id] = String(a.quantity);
                                    if (Array.isArray(savedPiecesMeta[String(a.lot_id)])) {
                                      selectedPieces[a.lot_id] = savedPiecesMeta[String(a.lot_id)];
                                    }
                                  });
                                }
                              }
                              return {
                                item_id: String(ml.item_id || ''),
                                unit_price: String(ml.unit_price || '0'),
                                is_foc: Number(ml.unit_price || 0) === 0,
                                discount_percentage: String(ml.discount_percentage || '0'),
                                pkgs_text: String(ml.pkgs_text || ''),
                                selectedLots,
                                selectedPieces,
                              };
                            }));
                          }
                          setShowModal(true);
                        }}>Edit</button>
                        <button type="button" className="button danger small-button" disabled={busy} onClick={async () => {
                          if (!window.confirm(`Delete invoice ${v.number}?`)) return;
                          setBusy(true);
                          try {
                            const _isPiRow = Boolean((v.metadata as Record<string, unknown> | undefined)?._is_proforma_table);
                            await request(_isPiRow ? `/companies/${props.company.id}/proformas/${v.id}/` : `/vouchers/${v.id}/`, { method: 'DELETE' });
                            props.onMessage(`Deleted ${v.number}.`);
                            await refresh(); await props.onRefresh();
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Unable to delete invoice.');
                          } finally {
                            setBusy(false);
                          }
                        }}>Delete</button>
                        {String((v.metadata as Record<string, unknown> | undefined)?.doc_type || '') === 'PROFORMA' && !piInvoiced && !piSentToFactory && (
                          <>
                          {canApprove && !piApproved && (
                            <button
                              type="button"
                              className="button primary small-button"
                              disabled={busy}
                              style={{ background: '#15803d', borderColor: '#15803d' }}
                              onClick={async () => {
                                if (busy) return;
                                setBusy(true);
                                try {
                                  await request(`/companies/${props.company.id}/proformas/${v.id}/`, {
                                    method: 'PATCH',
                                    body: JSON.stringify({ status: 'APPROVED' }),
                                  });
                                  props.onMessage(`Proforma ${v.number} approved! Ready to Send to Factory Dispatch Queue.`);
                                  await refresh();
                                } catch (err: any) {
                                  setError(err?.message || 'Failed to approve Proforma.');
                                } finally {
                                  setBusy(false);
                                }
                              }}
                            >
                              ✓ Approve PI
                            </button>
                          )}
                          <button type="button" className="button primary small-button" onClick={() => {
                            const meta = (v.metadata || {}) as Record<string, any>;
                            const metaLines = Array.isArray(meta.line_items) ? meta.line_items : [];
                            setSourcePiRef({ id: v.id, number: v.number });
                            setForm({
                              doc_type: 'TAX_INVOICE',
                              transport_ref: String(meta.transport_ref || ''),
                              date: today(),
                              due_date: addDays(today(), 30),
                              cost_centre: v.cost_centre || defaultCC,
                              party_id: String(v.party_id || ''),
                              payment_mode: (meta.payment_mode && meta.payment_mode !== 'NONE' ? meta.payment_mode : 'CREDIT') as any,
                              tax_rate: String(meta.tax_rate || '18'),
                              tax_type: String(meta.tax_type || 'CGST_SGST'),
                              narration: `Converted from Proforma ${v.number}`,
                              round_off: String(meta.round_off || '0.00'),
                              delivery_note: String(meta.delivery_note || ''),
                              payment_terms: String(meta.payment_terms || ''),
                              reference_no: String(meta.reference_no || ''),
                              buyer_order_no: String(meta.buyer_order_no || ''),
                              buyer_order_date: String(meta.buyer_order_date || ''),
                              dispatch_doc_no: String(meta.dispatch_doc_no || ''),
                              delivery_note_date: String(meta.delivery_note_date || ''),
                              dispatched_through: String(meta.dispatched_through || ''),
                              destination: String(meta.destination || ''),
                              terms_of_delivery: String(meta.terms_of_delivery || ''),
                              total_parcels: String(meta.total_parcels || ''),
                              ship_to_name: String(meta.ship_to_name || ''),
                              ship_to_address: String(meta.ship_to_address || ''),
                              ship_to_tax_id: String(meta.ship_to_tax_id || ''),
                              ship_to_state: String(meta.ship_to_state || ''),
                            });
                            if (metaLines.length > 0) {
                              setLines(metaLines.map((ml: any) => ({
                                item_id: String(ml.item_id || ''),
                                unit_price: String(ml.unit_price || '0'),
                                is_foc: Number(ml.unit_price || 0) === 0,
                                discount_percentage: '0',
                                selectedLots: {},
                              })));
                            }
                            setShowModal(true);
                          }}>Convert → Tax Invoice</button>
                          <button type="button" className="button secondary small-button" disabled={busy} onClick={async () => {
                            if (busy) return;
                            if (!window.confirm(`Send Proforma ${v.number} to Factory Dispatch Queue?`)) return;
                            setBusy(true);
                            try {
                              setError('');
                                                            const meta = (v.metadata || {}) as Record<string, any>;
                              const metaLines = Array.isArray(meta.line_items) ? meta.line_items : [];
                              const taxRate = Number(meta.tax_rate ?? 18);
                              const taxType = String(meta.tax_type || 'CGST_SGST');
                              const paymentMode = (meta.payment_mode && meta.payment_mode !== 'NONE' ? meta.payment_mode : 'CREDIT') as string;
                              let totalBase = 0;
                              let totalCogs = 0;
                              const allocMap = new Map<number, number>();
                              const simAvail = new Map<number, number>();
                              lots.forEach((l: any) => simAvail.set(l.id, Number(l.available_quantity || 0)));
                              const lineItemsMeta: any[] = [];

                              for (const ml of metaLines) {
                                const qty = Number(ml.quantity || 0);
                                const unitPrice = Number(ml.unit_price || 0);
                                const lineBase = Number(ml.line_total ?? (qty * unitPrice));
                                totalBase += lineBase;
                                let remaining = qty;
                                const itemLots = lots.filter((l: any) => String(l.item_id) === String(ml.item_id) && (simAvail.get(l.id) || 0) > 0);
                                for (const lt of itemLots) {
                                  if (remaining <= 0) break;
                                  const avail = simAvail.get(lt.id) || 0;
                                  const take = Math.min(avail, remaining);
                                  if (take > 0) {
                                    allocMap.set(lt.id, (allocMap.get(lt.id) || 0) + take);
                                    simAvail.set(lt.id, avail - take);
                                    totalCogs += take * Number(lt.unit_cost || 0);
                                    remaining = Number((remaining - take).toFixed(3));
                                  }
                                }
                                lineItemsMeta.push({
                                  item_id: Number(ml.item_id),
                                  item_name: ml.item_name || '',
                                  sku: ml.sku || '',
                                  unit: ml.unit || '',
                                  hsn_code: ml.hsn_code || '',
                                  discount_percentage: String(ml.discount_percentage || '0'),
                                  pkgs_text: ml.pkgs_text || '',
                                  piece_nos: ml.piece_nos || '',
                                  quantity: qty.toFixed(3),
                                  unit_price: unitPrice.toFixed(2),
                                  line_total: lineBase.toFixed(2),
                                });
                              }
                              const lotAllocations = Array.from(allocMap.entries()).map(([lot_id, qty]) => ({
                                lot_id, quantity: qty.toFixed(3), direction: 'OUT',
                              }));

                              const totalTax = Number(((totalBase * taxRate) / 100).toFixed(2));
                              const totalGross = Number((totalBase + totalTax).toFixed(2));
                              const debitAcc = paymentMode === 'CASH' ? '1010' : paymentMode === 'BANK' ? '1000' : '1100';
                              const debitDesc = paymentMode === 'CASH' ? 'Cash sale receipt' : paymentMode === 'BANK' ? 'Bank / UPI sale receipt' : 'Customer receivable';
                              const glLines: { account_code: string; debit: string; credit: string; description: string }[] = [
                                { account_code: debitAcc, debit: totalGross.toFixed(2), credit: '0', description: debitDesc },
                                { account_code: '4000', debit: '0', credit: totalBase.toFixed(2), description: 'Sales' },
                                ...buildTaxLines(props.company, taxType, totalTax, false, false),
                              ];
                              if (totalCogs > 0) {
                                glLines.push(
                                  { account_code: '5300', debit: totalCogs.toFixed(2), credit: '0', description: 'Cost of goods sold' },
                                  { account_code: '1200', debit: '0', credit: totalCogs.toFixed(2), description: 'Inventory cost' },
                                );
                              }

                              const res = await request<{ id: number; number: string }>(`/companies/${props.company.id}/vouchers/`, {
                                method: 'POST',
                                body: JSON.stringify({
                                  voucher_type: 'SAL',
                                  date: today(),
                                  due_date: addDays(today(), 30),
                                  party_id: Number(v.party_id),
                                  cost_centre: 'FACTORY',
                                  gross_amount: totalGross.toFixed(2),
                                  base_amount: totalBase.toFixed(2),
                                  tax_amount: totalTax.toFixed(2),
                                  narration: `[DELIVERY CHALLAN] · [FACTORY DISPATCH] From Proforma ${v.number}`,
                                  lines: glLines,
                                  lot_allocations: lotAllocations,
                                  metadata: {
                                    doc_type: 'CHALLAN',
                                    source_proforma_id: v.id,
                                    source_proforma_number: v.number,
                                    payment_mode: paymentMode,
                                    tax_rate: String(taxRate),
                                    tax_type: taxType,
                                    line_items: lineItemsMeta,
                                  },
                                }),
                              });
                              await request(`/companies/${props.company.id}/proformas/${v.id}/`, {
                                method: 'PATCH',
                                body: JSON.stringify({ status: 'SENT_TO_FACTORY', converted_voucher_id: res.id }),
                              }).catch(() => {});
                              alert(`Sent ${v.number} to Factory! Challan ${res.number} created in Dispatch Queue (PENDING LR).`);
                              await refresh();
                              await props.onRefresh();
                            } catch (err: any) {
                              setError(err?.message || 'Failed to send to Factory.');
                            } finally {
                              setBusy(false);
                            }
                          }}>Send to Factory</button>
                          </>
                        )}
                        {canApprove && v.status === 'DRAFT' && !isPiRow && (
                          <>
                            <button
                              type="button"
                              className="button primary small-button"
                              disabled={busy || isWaitingFactoryDispatch}
                              title={isWaitingFactoryDispatch ? 'Waiting for Factory Dispatch (Lot/Rack, Parcels & LR) in Production & BOM → Dispatch Queue' : 'Approve & generate Tax Invoice'}
                              onClick={() => void approveOrReject(v.id, 'approve')}
                            >
                              {isWaitingFactoryDispatch ? 'Awaiting LR' : 'Approve'}
                            </button>
                            <button type="button" className="button danger small-button" disabled={busy} onClick={() => void approveOrReject(v.id, 'reject')}>Reject</button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {showModal && (
        <div className="modal-backdrop">
          <section className="modal-card" style={{ width: '82vw', maxWidth: '1320px', maxHeight: '92vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <h3>{editingId ? `Edit Sales Invoice · ${editingNumber}` : 'Create Sales Invoice (Multi-Line + FIFO Lot Picker)'}</h3>
              <button type="button" className="button secondary small-button" onClick={resetAndCloseModal}><X size={15} /></button>
            </div>
            {error && <div className="error-box">{error}</div>}
            <form onSubmit={(e) => void submitSale(e)} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 1.3fr 0.7fr', gap: '10px', background: '#f8fafc', padding: '10px 12px', borderRadius: '8px', border: '1px solid #cbd5e1' }}>
                <label>Document Type *
                  <select value={form.doc_type} onChange={(e) => setForm({ ...form, doc_type: e.target.value as any })}>
                    <option value="TAX_INVOICE">Tax Invoice (GST + Stock Out)</option>
                    <option value="PROFORMA">Proforma Invoice (PI / Estimate — No Stock Out)</option>
                    <option value="CHALLAN">Delivery Challan (Dispatch + Stock Out)</option>
                    <option value="JOB_WORK">Job Work Invoice (SAC 9988 · Conversion Charges)</option>
                  </select>
                </label>
                <label>Dispatch / Transport / Vehicle / LR No.
                  <input placeholder="e.g. VRL Logistics · LR-8841 · GJ-01-AB-1234" value={form.transport_ref} onChange={(e) => setForm({ ...form, transport_ref: e.target.value })} />
                </label>
                <label>Total Parcels / Pkgs
                  <input placeholder="e.g. 2 Parcels" value={form.total_parcels} onChange={(e) => setForm({ ...form, total_parcels: e.target.value })} />
                </label>
              </div>
              <div className="form-grid">
                <label>Customer *
                  <select
                    required
                    value={form.party_id}
                    onChange={(e) => {
                      const nextPartyId = e.target.value;
                      const partyObj = customers.find((c) => String(c.id) === nextPartyId);
                      const detected = inferGstSplitFromParty(props.company, partyObj);
                      setForm({ ...form, party_id: nextPartyId, tax_type: detected.taxType });
                    }}
                  >
                    <option value="">Select customer</option>
                    {customers.map((c) => <option key={c.id} value={c.id}>{c.name}{c.tax_id ? ` (${c.tax_id})` : ''}</option>)}
                  </select>
                  {gstAutoInfo.note && <small className="muted" style={{ color: '#0369a1', fontWeight: 600 }}>{gstAutoInfo.note}</small>}
                </label>
                <label>Cost Centre *
                  <select disabled={props.staffLocked && form.doc_type !== 'CHALLAN'} value={form.cost_centre} onChange={(e) => setForm({ ...form, cost_centre: e.target.value })}>
                    {props.costCentres.map((c) => <option key={c.code} value={c.code}>{c.name} ({c.code})</option>)}
                  </select>
                </label>
                <label>Payment Mode
                  <select value={form.payment_mode} onChange={(e) => setForm({ ...form, payment_mode: e.target.value as any })}>
                    <option value="NONE">None / Not Applicable (PI / Challan)</option>
                    <option value="CREDIT">Credit (Receivable)</option>
                    <option value="CASH">Cash Counter</option>
                    <option value="BANK">Bank / UPI Transfer</option>
                  </select>
                </label>
                <label>Invoice Date *<input type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>
                <label>Due Date *<input type="date" required value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} /></label>
                <label>Tax / GST %
                  <select value={form.tax_rate} onChange={(e) => setForm({ ...form, tax_rate: e.target.value })}>
                    {GST_SLABS.map((s) => <option key={s} value={s}>{s}%</option>)}
                  </select>
                </label>
                {props.company.tax_regime === 'GST' && (
                  <label>GST Split Type
                    <select value={form.tax_type} onChange={(e) => setForm({ ...form, tax_type: e.target.value })}>
                      <option value="CGST_SGST">CGST + SGST (Intra-State)</option>
                      <option value="IGST">IGST (Inter-State)</option>
                    </select>
                  </label>
                )}
              </div>

              <div style={{ margin: '6px 0 8px' }}>
                <button type="button" className="button secondary small-button" onClick={() => setShowDispatchMeta((v) => !v)}>
                  {showDispatchMeta ? '▾ Hide Order, Dispatch & Parcel Details' : '▸ Order, Dispatch & Parcel Details (Optional · Tally/GST Format)'}
                </button>
              </div>
              {showDispatchMeta && (
                <div className="form-grid" style={{ padding: '10px', border: '1px solid #cbd5e1', borderRadius: '8px', background: '#f8fafc', marginBottom: '10px' }}>
                  <label>Delivery Note<input placeholder="Optional" value={form.delivery_note} onChange={(e) => setForm({ ...form, delivery_note: e.target.value })} /></label>
                  <label>Mode / Terms of Payment<input placeholder="e.g. 100% ADVANCE" value={form.payment_terms} onChange={(e) => setForm({ ...form, payment_terms: e.target.value })} /></label>
                  <label>Reference No. &amp; Date<input placeholder="Optional" value={form.reference_no} onChange={(e) => setForm({ ...form, reference_no: e.target.value })} /></label>
                  <label>Buyer&apos;s Order No.<input placeholder="Optional" value={form.buyer_order_no} onChange={(e) => setForm({ ...form, buyer_order_no: e.target.value })} /></label>
                  <label>Order Date<input type="date" value={form.buyer_order_date} onChange={(e) => setForm({ ...form, buyer_order_date: e.target.value })} /></label>
                  <label>Dispatch Doc No.<input placeholder="LR / Docket #" value={form.dispatch_doc_no} onChange={(e) => setForm({ ...form, dispatch_doc_no: e.target.value })} /></label>
                  <label>Delivery Note Date<input type="date" value={form.delivery_note_date} onChange={(e) => setForm({ ...form, delivery_note_date: e.target.value })} /></label>
                  <label>Dispatched through<input placeholder="e.g. VRL Logistics" value={form.dispatched_through} onChange={(e) => setForm({ ...form, dispatched_through: e.target.value })} /></label>
                  <label>Destination<input placeholder="e.g. Santej / Surat" value={form.destination} onChange={(e) => setForm({ ...form, destination: e.target.value })} /></label>
                  <label>Terms of Delivery<input placeholder="e.g. TO PAY / FOR" value={form.terms_of_delivery} onChange={(e) => setForm({ ...form, terms_of_delivery: e.target.value })} /></label>
                  <label>Ship To Name (leave blank = Bill To)<input placeholder="Consignee Name" value={form.ship_to_name} onChange={(e) => setForm({ ...form, ship_to_name: e.target.value })} /></label>
                  <label>Ship To GSTIN / Tax ID<input placeholder="Optional" value={form.ship_to_tax_id} onChange={(e) => setForm({ ...form, ship_to_tax_id: e.target.value })} /></label>
                  <label>Ship To State<input placeholder="e.g. Gujarat (24)" value={form.ship_to_state} onChange={(e) => setForm({ ...form, ship_to_state: e.target.value })} /></label>
                  <label className="form-wide">Ship To Address (leave blank = Bill To Address)<input placeholder="Delivery / Site / Godown Address" value={form.ship_to_address} onChange={(e) => setForm({ ...form, ship_to_address: e.target.value })} /></label>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <strong>Invoice Line Items ({lines.length})</strong>
                <div className="button-row">
                  <button type="button" className="button secondary small-button" onClick={() => setNewItemRowIdx(lines.length - 1)}>
                    + New Item
                  </button>
                  <button type="button" className="button secondary small-button" onClick={() => setLines([...lines, { item_id: '', unit_price: '', is_foc: false, discount_percentage: '0', selectedLots: {} }])}>
                    + Add Item Row
                  </button>
                </div>
              </div>

              {computedLines.map((ln, idx) => (
                <div key={idx} style={{ border: '1px solid #cbd5e1', borderRadius: '8px', padding: '12px', background: '#f8fafc' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: lines.length > 1 ? '2fr 80px 76px 1fr 56px 76px 1fr auto' : '2fr 80px 76px 1fr 56px 76px 1fr', gap: '8px', alignItems: 'end', marginBottom: '10px' }}>
                    <label>Stock Item *
                      <select
                        required
                        value={ln.item_id}
                        onChange={(e) => {
                          const pickedItem = items.find((it) => String(it.id) === e.target.value);
                          const n = [...lines];
                          n[idx] = {
                            item_id: e.target.value,
                            unit_price: pickedItem && Number(pickedItem.selling_rate || 0) > 0 ? String(pickedItem.selling_rate) : ln.unit_price,
                            is_foc: ln.is_foc || false,
                            discount_percentage: ln.discount_percentage ?? '0',
                            selectedLots: {},
                          };
                          setLines(n);
                          if (pickedItem?.gst_rate !== undefined) {
                            setForm((cur) => ({ ...cur, tax_rate: snapGstSlab(pickedItem.gst_rate) }));
                          }
                        }}
                      >
                        <option value="">Select item</option>
                        {items.map((it) => <option key={it.id} value={it.id}>{it.sku} · {it.name} ({it.unit} · Avail: {it.available_stock ?? '0'})</option>)}
                      </select>
                    </label>
                    <label>HSN
                      <input readOnly value={ln.itemObj?.hsn_code || '—'} style={{ textAlign: 'center', background: '#f1f5f9', color: '#0369a1', fontWeight: 700 }} />
                    </label>
                    <label>Unit
                      <input readOnly value={ln.itemObj?.unit || '—'} style={{ textAlign: 'center', background: '#f1f5f9', fontWeight: 700 }} />
                    </label>
                    <label>Sale Price ({props.company.currency}) *
                      <input type="number" min="0" step="0.01" disabled={Boolean(ln.is_foc)} required={!ln.is_foc} value={ln.is_foc ? '0' : ln.unit_price} onChange={(e) => { const n = [...lines]; n[idx] = { ...ln, unit_price: e.target.value }; setLines(n); }} />
                    </label>
                    <label style={{ textAlign: 'center' }}>FOC
                      <input type="checkbox" checked={Boolean(ln.is_foc)} onChange={(e) => { const n = [...lines]; n[idx] = { ...ln, is_foc: e.target.checked, unit_price: e.target.checked ? '0' : ln.unit_price }; setLines(n); }} style={{ width: '18px', height: '18px', margin: '8px auto 0' }} />
                    </label>
                    <label>Disc %
                      <input type="number" min="0" max="100" step="0.01" disabled={Boolean(ln.is_foc)} value={ln.discount_percentage ?? '0'} onChange={(e) => { const n = [...lines]; n[idx] = { ...ln, discount_percentage: e.target.value }; setLines(n); }} />
                    </label>
                    <div>
                      <span className="muted" style={{ fontSize: '11px' }}>Qty / Line Net</span>
                      <div style={{ fontWeight: 700, marginTop: '4px' }}>{ln.qty.toFixed(3)} {ln.itemObj?.unit || ''} · {fmt.format(ln.lineBase)}</div>
                    </div>
                    {lines.length > 1 && (
                      <button type="button" className="button danger small-button" onClick={() => setLines(lines.filter((_, i) => i !== idx))}><XCircle size={14} /></button>
                    )}
                  </div>
                  {props.company.features?.packing_details !== false && (
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '8px', fontSize: '12px' }}>
                      <strong style={{ color: '#475569', whiteSpace: 'nowrap' }}>No. &amp; Kind of Pkgs.:</strong>
                      <input
                        placeholder="e.g. 10 Box / 3 Roll + 1 loose"
                        value={ln.pkgs_text || ''}
                        onChange={(e) => { const n = [...lines]; n[idx] = { ...ln, pkgs_text: e.target.value }; setLines(n); }}
                        style={{ maxWidth: '260px', padding: '4px 8px', fontSize: '12px' }}
                      />
                    </div>
                  )}

                  {ln.itemObj && form.doc_type === 'PROFORMA' && (
                    <div style={{ display: 'flex', gap: '10px', alignItems: 'center', background: '#eff6ff', padding: '8px 12px', borderRadius: '6px', border: '1px solid #bae6fd' }}>
                      <strong style={{ fontSize: '12.5px', color: '#0369a1' }}>Proforma Order Qty ({ln.itemObj.unit}):</strong>
                      <input type="number" step="0.001" min="0.001" required value={ln.selectedLots[0] || ''} onChange={(e) => { const n = [...lines]; n[idx] = { ...ln, selectedLots: { 0: e.target.value } }; setLines(n); }} style={{ width: '160px', background: '#fff' }} />
                      <span className="muted" style={{ fontSize: '12px' }}>No FIFO stock is deducted on a Proforma Invoice until converted to Tax Invoice.</span>
                    </div>
                  )}
                  {ln.itemObj && form.doc_type !== 'PROFORMA' && (
                    <div className="table-scroll" style={{ background: '#fff' }}>
                      <table>
                        <thead><tr><th>FIFO Lot No.</th><th>Received</th><th>Available Qty</th><th>Unit Cost</th><th>Batch Specs</th><th>Pick Exact Qty</th></tr></thead>
                        <tbody>
                          {ln.itemLots.length === 0 ? (
                            <tr><td colSpan={6}>No lots available for {ln.itemObj.name}.</td></tr>
                          ) : ln.itemLots.map((lt, ltIdx) => (
                            <tr key={lt.id}>
                              <td className="mono">
                                {lt.lot_number}{' '}
                                {ltIdx === 0 && ln.itemLots.filter((x) => Number(x.available_quantity) > 0).length > 1 && Number(lt.available_quantity) > 0 && (
                                  <span style={{ fontSize: '10.5px', background: '#fef3c7', color: '#92400e', padding: '1px 6px', borderRadius: '999px', fontWeight: 800 }}>
                                    OLDEST (Deliver 1st)
                                  </span>
                                )}
                              </td>
                              <td>{lt.received_date}</td>
                              <td>{lt.available_quantity} {lt.unit}</td>
                              <td>{lt.unit_cost}</td>
                              <td>{lt.batch_specs || '—'}</td>
                              <td>
                                <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                                  <input
                                    aria-label={`Qty from ${lt.lot_number}`}
                                    type="number" min="0" step="0.001" max={Number(lt.available_quantity || 0) + (editingOrigAllocs[lt.id] || 0)}
                                    value={ln.selectedLots[lt.id] || ''}
                                    readOnly={Boolean(ln.selectedPieces?.[lt.id]?.length)}
                                    onChange={(e) => {
                                      const n = [...lines];
                                      n[idx] = { ...ln, selectedLots: { ...ln.selectedLots, [lt.id]: e.target.value } };
                                      setLines(n);
                                    }}
                                    style={{ maxWidth: '120px' }}
                                  />
                                  {props.company.features?.sub_lot_pieces && (lt.pieces_in_stock || 0) > 0 && (
                                    <button
                                      type="button"
                                      className="button secondary small-button"
                                      onClick={() => void loadPiecesForLot(idx, lt.id)}
                                    >
                                      Pcs ({ln.selectedPieces?.[lt.id]?.length ? `${ln.selectedPieces[lt.id].length} picked` : `${lt.pieces_in_stock} avail`})
                                    </button>
                                  )}
                                </div>
                                {openPiecePicker?.lineIdx === idx && openPiecePicker.lotId === lt.id && (
                                  <div style={{ marginTop: '6px', padding: '8px', border: '1px solid #0284c7', borderRadius: '6px', background: '#f0f9ff' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px', flexWrap: 'wrap' }}>
                                      <strong style={{ fontSize: '11px', color: '#0369a1' }}>Pick Pieces for {lt.lot_number}</strong>
                                      <div style={{ display: 'flex', gap: '4px' }}>
                                        <input
                                          placeholder="e.g. 1,2,7-9"
                                          value={pieceQuickText}
                                          onChange={(e) => setPieceQuickText(e.target.value)}
                                          style={{ width: '110px', padding: '2px 6px', fontSize: '11px', background: '#fff' }}
                                        />
                                        <button type="button" className="button primary small-button" onClick={() => applyPiecesSelection(idx, lt, parsePieceRange(pieceQuickText))}>Apply</button>
                                        <button type="button" className="button secondary small-button" onClick={() => applyPiecesSelection(idx, lt, [])}>Clear</button>
                                        <button type="button" className="button secondary small-button" onClick={() => setOpenPiecePicker(null)}>Done</button>
                                      </div>
                                    </div>
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', maxHeight: '110px', overflowY: 'auto' }}>
                                      {(lotPiecesCache[lt.id] || []).map((p) => {
                                        const pickedArr = ln.selectedPieces?.[lt.id] || [];
                                        const active = pickedArr.includes(p.piece_no);
                                        const disabled = p.status !== 'IN_STOCK';
                                        return (
                                          <button
                                            key={p.id}
                                            type="button"
                                            disabled={disabled}
                                            onClick={() => {
                                              const next = active ? pickedArr.filter((n) => n !== p.piece_no) : [...pickedArr, p.piece_no];
                                              applyPiecesSelection(idx, lt, next);
                                            }}
                                            style={{
                                              padding: '3px 6px', borderRadius: '4px', fontSize: '11px', fontWeight: 700, cursor: disabled ? 'not-allowed' : 'pointer',
                                              border: `1px solid ${active ? '#0284c7' : disabled ? '#cbd5e1' : '#86efac'}`,
                                              background: active ? '#0284c7' : disabled ? '#f1f5f9' : '#dcfce7',
                                              color: active ? '#fff' : disabled ? '#94a3b8' : '#166534',
                                              textDecoration: disabled ? 'line-through' : 'none',
                                            }}
                                          >
                                            /{p.piece_no} ({Number(p.quantity)})
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              ))}

              <label className="form-wide">Narration / Remarks<input value={form.narration} onChange={(e) => setForm({ ...form, narration: e.target.value })} /></label>

              <div style={{ background: '#f1f5f9', padding: '12px 16px', borderRadius: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', fontSize: '13px' }}>
                <span>Taxable Base: <strong>{fmt.format(totalBase)}</strong></span>
                <span>Tax ({form.tax_rate}%): <strong>{fmt.format(totalTax)}</strong></span>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', margin: 0, fontWeight: 600 }}>
                  Round-Off / Adj (+/-):
                  <input
                    type="number"
                    step="0.01"
                    value={form.round_off}
                    onChange={(e) => setForm({ ...form, round_off: e.target.value })}
                    style={{ width: '82px', padding: '4px 6px', fontSize: '12.5px', textAlign: 'right', background: '#fff' }}
                    title="Positive (+0.24) or negative (-0.24) rounding adjustment"
                  />
                  <button
                    type="button"
                    className="button secondary small-button"
                    onClick={() => {
                      const diff = Math.round((Math.round(rawGross) - rawGross) * 100) / 100;
                      setForm({ ...form, round_off: diff.toFixed(2) });
                    }}
                    title="Auto-round Grand Total to nearest whole rupee"
                  >
                    Auto
                  </button>
                </label>
                <span>FIFO COGS: <strong>{fmt.format(totalCogs)}</strong></span>
                <span style={{ fontSize: '15px' }}>Grand Total: <strong style={{ color: '#0284c7' }}>{fmt.format(totalGross)}</strong></span>
              </div>

              <div className="dialog-actions">
                <button type="button" className="button secondary" onClick={resetAndCloseModal}>Cancel</button>
                <button type="submit" className="button primary" disabled={busy}>
                  {busy ? 'Saving…' : editingId ? `Update Invoice${editingNumber ? ` (${editingNumber})` : ''}` : 'Save TMP-INV Draft'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {newItemRowIdx !== null && (
        <QuickNewItemModal
          company={props.company}
          existingItems={items}
          onClose={() => setNewItemRowIdx(null)}
          onCreated={(created) => {
            setItems((prev) => [...prev, created]);
            setLines((prev) => prev.map((row, rIdx) => (
              rIdx === newItemRowIdx
                ? {
                  ...row,
                  item_id: String(created.id),
                  unit_price: Number(created.selling_rate || 0) > 0 ? String(created.selling_rate) : row.unit_price,
                  selectedLots: {},
                }
                : row
            )));
            if (created.gst_rate !== undefined) {
              setForm((cur) => ({ ...cur, tax_rate: snapGstSlab(created.gst_rate) }));
            }
            setNewItemRowIdx(null);
            props.onMessage(`Created item ${created.sku} · ${created.name} (${created.unit}).`);
          }}
        />
      )}

      {shareRow && (() => {
        const custObj = customers.find((c) => c.id === shareRow.party_id || c.name === shareRow.party);
        const isPi = Boolean((shareRow.metadata as any)?._is_proforma_table || String((shareRow.metadata as any)?.doc_type || '').toUpperCase() === 'PROFORMA');
        const amtTxt = fmt.format(Number(shareRow.gross || 0));
        const tpl = shareKind === 'PAYMENT'
          ? buildPaymentReminderMsg(shareLang, {
              companyName: props.company.name,
              partyName: shareRow.party || custObj?.name || 'Customer',
              docNumber: shareRow.number,
              dueDate: String(shareRow.metadata?.due_date || ''),
              amountText: amtTxt,
              upiId: props.company.upi_id,
            })
          : buildQuotationMsg(shareLang, {
              companyName: props.company.name,
              partyName: shareRow.party || custObj?.name || 'Customer',
              docNumber: shareRow.number,
              date: shareRow.date,
              amountText: amtTxt,
              isProforma: isPi,
            });
        return (
          <div className="modal-backdrop" onClick={() => setShareRow(null)}>
            <section className="modal-card" style={{ maxWidth: '580px' }} onClick={(e) => e.stopPropagation()}>
              <div className="dialog-heading">
                <div>
                  <p className="eyebrow">₹0 FREE WHATSAPP &amp; EMAIL</p>
                  <h2 style={{ margin: 0 }}>{shareRow.number} · {shareRow.party || 'Customer'}</h2>
                </div>
                <button type="button" className="icon-button" onClick={() => setShareRow(null)}><X size={16} /></button>
              </div>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '10px' }}>
                <button type="button" className={`button small-button ${shareKind === 'QUOTE' ? 'primary' : 'secondary'}`} onClick={() => setShareKind('QUOTE')}>
                  {isPi ? 'Quotation / PI' : 'Invoice Summary'}
                </button>
                <button type="button" className={`button small-button ${shareKind === 'PAYMENT' ? 'primary' : 'secondary'}`} onClick={() => setShareKind('PAYMENT')}>
                  Payment Reminder
                </button>
                <span style={{ width: '10px' }} />
                {(['gu', 'en', 'hi'] as CommLang[]).map((lc) => (
                  <button key={lc} type="button" className={`button small-button ${shareLang === lc ? 'primary' : 'secondary'}`} onClick={() => setShareLang(lc)}>
                    {lc === 'gu' ? 'ગુજરાતી' : lc === 'hi' ? 'हिन्दी' : 'English'}
                  </button>
                ))}
              </div>
              <div style={{ padding: '10px 12px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', fontSize: '12.5px', whiteSpace: 'pre-wrap', lineHeight: 1.5, marginBottom: '10px' }}>
                <strong>Subject:</strong> {tpl.subject}{'\n\n'}{tpl.body}
              </div>
              <div className="muted" style={{ fontSize: '11.5px', marginBottom: '8px' }}>
                Phone: <strong>{custObj?.phone || 'Not set'}</strong> · Email: <strong>{custObj?.email || 'Not set'}</strong>
              </div>
              <div className="dialog-actions">
                <button type="button" className="button primary" disabled={!custObj?.phone} style={{ background: '#16a34a' }} onClick={() => { window.open(buildWhatsAppUrl(custObj?.phone, tpl.body), '_blank', 'noopener,noreferrer'); setShareRow(null); }}>
                  <MessageCircle size={15} /> Open WhatsApp (Free)
                </button>
                <button type="button" className="button secondary" disabled={!custObj?.email} onClick={() => { window.open(buildMailtoUrl(custObj?.email, tpl.subject, tpl.body), '_self'); setShareRow(null); }}>
                  <Mail size={15} /> Open Email
                </button>
                <button type="button" className="button secondary" onClick={() => setShareRow(null)}>Close</button>
              </div>
            </section>
          </div>
        );
      })()}

      {printVoucher && (
        <div className="print-preview">
          <SalesInvoicePrint
            onClose={() => setPrintVoucher(null)}
            transportRef={String((printVoucher.metadata as any)?.transport_ref || '')}
            deliveryNote={String((printVoucher.metadata as any)?.delivery_note || '')}
            paymentTerms={String((printVoucher.metadata as any)?.payment_terms || '')}
            referenceNo={String((printVoucher.metadata as any)?.reference_no || '')}
            buyerOrderNo={String((printVoucher.metadata as any)?.buyer_order_no || '')}
            buyerOrderDate={String((printVoucher.metadata as any)?.buyer_order_date || '')}
            dispatchDocNo={String((printVoucher.metadata as any)?.dispatch_doc_no || '')}
            deliveryNoteDate={String((printVoucher.metadata as any)?.delivery_note_date || '')}
            dispatchedThrough={String((printVoucher.metadata as any)?.dispatched_through || '')}
            destination={String((printVoucher.metadata as any)?.destination || '')}
            termsOfDelivery={String((printVoucher.metadata as any)?.terms_of_delivery || '')}
            totalParcels={String((printVoucher.metadata as any)?.total_parcels || '')}
            shipTo={{
              name: String((printVoucher.metadata as any)?.ship_to_name || ''),
              address: String((printVoucher.metadata as any)?.ship_to_address || ''),
              taxId: String((printVoucher.metadata as any)?.ship_to_tax_id || ''),
              state: String((printVoucher.metadata as any)?.ship_to_state || ''),
            }}
            displayPrefs={props.company.features}
            company={{
              name: props.company.name,
              logoDataUrl: props.company.logo_data_url || '',
              address: props.company.address || 'Plot 101, Demo Industrial Park, Ahmedabad, Gujarat - 382415',
              factoryAddress: props.company.factory_address || '',
              taxId: props.company.gstin || '24AAACD0000A1Z5',
              registrationId: props.company.pan || 'AAACD0000A',
              state: props.company.state || (props.company.country === 'IN' ? 'Gujarat, Code : 24' : props.company.country),
              phone: props.company.phone || '+91 90000 00001',
              email: props.company.email || 'billing@demoerp.example',
              msmeNo: props.company.msme_no || '',
              cinNo: props.company.cin_no || '',
              bankName: props.company.bank_name,
              bankBranch: props.company.bank_branch,
              bankAccountName: props.company.bank_account_name,
              bankAccountNo: props.company.bank_account_no,
              bankIfsc: props.company.bank_ifsc,
              upiId: props.company.upi_id,
            }}
            customer={(() => {
              const pObj = customers.find((c) => c.id === printVoucher.party_id || c.name === printVoucher.party);
              const cleanAddr = String(pObj?.address || '').replace(/,\s*,+/g, ', ').replace(/[\s,]+$/, '').trim();
              const cityPin = [pObj?.city, pObj?.postal_code].map((x) => String(x || '').replace(/,\s*,+/g, ', ').replace(/[\s,]+$/, '').trim()).filter(Boolean).join(' - ');
              const fullAddr = [cleanAddr, cityPin].filter(Boolean).join(', ').replace(/,\s*,+/g, ', ');
              return {
                name: printVoucher.party || 'Customer',
                taxId: printVoucher.party_tax_id || pObj?.tax_id,
                address: fullAddr || pObj?.address,
                state: pObj?.state,
                panNo: pObj?.pan_no,
                contactPerson: pObj?.contact_person,
                phone: pObj?.phone,
                email: pObj?.email,
                printPrefs: pObj?.print_prefs,
              };
            })()}
            invoiceNumber={printVoucher.number}
            invoiceDate={printVoucher.date}
            dueDate={printVoucher.metadata?.due_date}
            currency={props.company.currency}
            taxRate={Number(printVoucher.metadata?.tax_rate || 18)}
            taxType={String(printVoucher.metadata?.tax_type || 'CGST_SGST')}
            approvalStatus={printVoucher.status}
            lines={(printVoucher.metadata?.line_items || [{
              item_name: printVoucher.narration, quantity: 1, unit: 'Lot', unit_price: printVoucher.base, line_total: printVoucher.base,
            }]).map((li: any) => {
              const itObj = items.find((it) => it.id === li.item_id || it.sku === li.sku);
              const rawHsn = String(li.hsn_code || '').trim();
              const masterHsn = String(itObj?.hsn_code || '').trim();
              const bestHsn = masterHsn.length > rawHsn.length ? masterHsn : (rawHsn || masterHsn || '-');
              return {
                description: li.item_name || printVoucher.narration,
                hsnCode: bestHsn,
                quantity: Number(li.quantity || 1),
                unit: li.unit || itObj?.unit || '',
                altUnit: itObj?.alt_unit || '',
                altUnitFactor: Number(itObj?.alt_unit_factor || 0),
                unitPrice: Number(li.unit_price || printVoucher.base || 0),
                discountPct: Number(li.discount_percentage || 0),
                taxAmount: 0,
                lineTotal: Number(li.line_total || printVoucher.base || 0),
                pkgsText: li.pkgs_text || '',
                pieceNos: li.piece_nos || '',
                gstRate: Number(li.gst_rate ?? printVoucher.metadata?.tax_rate ?? 18),
              };
            })}
            grossAmount={Number(printVoucher.gross || 0)}
            baseAmount={Number(printVoucher.base || 0)}
            taxAmount={Number(printVoucher.tax || 0)}
            roundOff={Number((printVoucher.metadata as any)?.round_off || 0)}
            grandTotal={Number(printVoucher.gross || 0)}
            status={printVoucher.payment_status === 'PAID' ? 'PAID' : 'UNPAID'}
          />
        </div>
      )}
    </div>
  );
}

/* ============================================================================
   2. FULL MULTI-LINE BUYING PANEL (Distinct Lots + Input Tax + A4 Print)
   ============================================================================ */
type BuyLineDraft = {
  item_id: string;
  billed_unit: string;
  lot_number: string;
  lot_manual?: boolean;
  quantity: string;
  unit_cost: string;
  discount_percentage: string;
  is_foc: boolean;
  batch_specs: string;
  work_type?: string;
  lot_category?: string;
  qc_status?: string;
  pack_type?: string;
  qty_per_pack?: string;
  pack_count?: string;
  loose_qty?: string;
  rack_location?: string;
};

export function BuyingPanel(props: PanelProps) {
  const fmt = new Intl.NumberFormat(props.company.currency === 'INR' ? 'en-IN' : undefined, {
    style: 'currency', currency: props.company.currency, minimumFractionDigits: 2,
  });
  const symbol = props.company.currency === 'INR' ? '₹' : '$';
  const defaultCC = props.staffLocked ? (props.company.default_cost_centre || 'FACTORY') : (props.costCentre === 'ALL' ? 'FACTORY' : props.costCentre);
  const canApprove = ['ADMIN', 'OWNER', 'ACCOUNTANT', 'CA', 'MANAGER', 'GM', 'CEO'].includes(props.company.role || '');

  const [suppliers, setSuppliers] = useState<Party[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [lots, setLots] = useState<Lot[]>([]);
  const [grns, setGrns] = useState<GrnRecord[]>([]);
  const [sourceGrn, setSourceGrn] = useState<GrnRecord | null>(null);
  const [grnStickerData, setGrnStickerData] = useState<{ allLots: Lot[]; grnLots: Lot[] } | null>(null);
  const [bills, setBills] = useState<VoucherRow[]>([]);
  const [search, setSearch] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [showDumpModal, setShowDumpModal] = useState(false);
  const [dumpRows, setDumpRows] = useState<{ item_id: string; quantity: string; unit_cost: string; lot_number: string }[]>([{ item_id: '', quantity: '', unit_cost: '', lot_number: `LOT-OP-${today().replace(/-/g, '').slice(2)}-01` }]);
  const [showLotsRegister, setShowLotsRegister] = useState(false);
  const [newItemRowIdx, setNewItemRowIdx] = useState<number | null>(null);
  const [dualDraft, setDualDraft] = useState<Record<string, string>>({});
  const [printBill, setPrintBill] = useState<VoucherRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [idemKey, setIdemKey] = useState(() => newIdemKey());

  const [form, setForm] = useState({
    supplier_id: '', supplier_bill_no: '', receipt_mode: 'Road Transport (LR / Truck)', vehicle_lr_no: '', received_date: today(), due_date: addDays(today(), 30),
    tax_rate: '18', tax_type: 'CGST_SGST', cost_centre: defaultCC, narration: '',
  });
  const makeBlankLine = (recDate: string, lotRows: Lot[], currentLines: BuyLineDraft[]): BuyLineDraft => ({
    item_id: '',
    billed_unit: '',
    lot_number: generateDefaultLotNumber(undefined, recDate, lotRows, currentLines.map((l) => l.lot_number)),
    lot_manual: false,
    quantity: '1',
    unit_cost: '0',
    discount_percentage: '0',
    is_foc: false,
    batch_specs: '',
    work_type: 'TD',
    lot_category: 'TDR',
    qc_status: 'OK',
    pack_type: '',
    qty_per_pack: '',
    pack_count: '',
    loose_qty: '',
    rack_location: '',
  });
  const [lines, setLines] = useState<BuyLineDraft[]>([makeBlankLine(today(), [], [])]);

  const refresh = async () => {
    const [partyRows, itemRows, lotRows, vRows, grnRows] = await Promise.all([
      request<Party[]>(`/companies/${props.company.id}/parties/?type=SUPPLIER`),
      request<Item[]>(`/companies/${props.company.id}/items/`),
      request<Lot[]>(`/companies/${props.company.id}/lots/`),
      request<VoucherRow[]>(`/companies/${props.company.id}/vouchers/`),
      request<GrnRecord[]>(`/companies/${props.company.id}/grns/?status=PENDING_BILL`).catch(() => [] as GrnRecord[]),
    ]);
    setSuppliers(partyRows);
    setItems(itemRows);
    setLots(lotRows);
    setBills(vRows.filter((v) => v.type === 'PUR'));
    setGrns(grnRows || []);
  };

  useEffect(() => {
    void refresh().catch((r: unknown) => setError(r instanceof Error ? r.message : 'Could not load purchases.'));
  }, [props.company.id]);

  const selectedSupplier = suppliers.find((s) => String(s.id) === form.supplier_id);
  const gstAutoInfo = inferGstSplitFromParty(props.company, selectedSupplier);

  const computedBuyLines = lines.map((ln) => {
    const itemObj = items.find((it) => String(it.id) === ln.item_id);
    const hasAlt = itemHasAltUnit(itemObj);
    const conv = Number(itemObj?.alt_unit_factor || 1);
    const activeUnit = ln.billed_unit || itemObj?.unit || '';
    const isAltSelected = hasAlt && activeUnit.toLowerCase() === String(itemObj?.alt_unit || '').toLowerCase();
    const billedQty = Number(ln.quantity || 0);
    const stockQty = isAltSelected && conv > 0 ? billedQty / conv : billedQty;
    const rateNum = ln.is_foc ? 0 : Number(ln.unit_cost || 0);
    const discNum = ln.is_foc ? 0 : Math.min(100, Math.max(0, Number(ln.discount_percentage || 0)));
    const grossLine = billedQty * rateNum;
    const netLine = Math.max(0, Math.round((grossLine - (grossLine * discNum) / 100) * 100) / 100);
    const stockUnitCost = ln.is_foc || billedQty <= 0 || stockQty <= 0 ? 0 : netLine / stockQty;
    return { ...ln, itemObj, hasAlt, conv, activeUnit, isAltSelected, billedQty, stockQty, netLine, stockUnitCost };
  });

  const totalBase = Math.round(computedBuyLines.reduce((s, l) => s + l.netLine, 0) * 100) / 100;
  const totalTax = Math.round(totalBase * Number(form.tax_rate || 0)) / 100;
  const totalGross = Math.round((totalBase + totalTax) * 100) / 100;

  const selectItemForRow = (idx: number, nextItem: Item | undefined) => {
    setDualDraft((prev) => {
      const n = { ...prev };
      delete n[`${idx}-base`];
      delete n[`${idx}-alt`];
      return n;
    });
    setLines((prev) => {
      const otherLots = prev.filter((_, i) => i !== idx).map((x) => x.lot_number);
      return prev.map((row, i) => {
        if (i !== idx) return row;
        if (!nextItem) return { ...row, item_id: '', billed_unit: '', unit_cost: '0' };
        const defaultRate = Number(nextItem.purchase_rate || 0) > 0 ? String(nextItem.purchase_rate) : row.unit_cost;
        const autoLot = row.lot_manual
          ? row.lot_number
          : generateDefaultLotNumber(nextItem.sku, form.received_date, lots, otherLots);
        return {
          ...row,
          item_id: String(nextItem.id),
          billed_unit: nextItem.unit,
          lot_number: autoLot,
          unit_cost: row.is_foc ? '0' : defaultRate,
          batch_specs: row.batch_specs || nextItem.batch_specs || '',
        };
      });
    });
    if (nextItem?.gst_rate !== undefined) {
      setForm((cur) => ({ ...cur, tax_rate: snapGstSlab(nextItem.gst_rate) }));
    }
  };

  const changeBillUnit = (idx: number, nextUnit: string) => {
    setDualDraft((prev) => {
      const n = { ...prev };
      delete n[`${idx}-base`];
      delete n[`${idx}-alt`];
      return n;
    });
    setLines((prev) => prev.map((row, i) => {
      if (i !== idx) return row;
      const itemObj = items.find((it) => String(it.id) === row.item_id);
      if (!itemObj || !itemHasAltUnit(itemObj)) return { ...row, billed_unit: itemObj?.unit || '' };
      const conv = Number(itemObj.alt_unit_factor || 1);
      const prevUnit = row.billed_unit || itemObj.unit;
      const wasAlt = prevUnit.toLowerCase() === String(itemObj.alt_unit || '').toLowerCase();
      const isAlt = nextUnit.toLowerCase() === String(itemObj.alt_unit || '').toLowerCase();
      if (wasAlt === isAlt) return { ...row, billed_unit: nextUnit };
      const oldQty = parseFloat(row.quantity) || 0;
      const nextQty = oldQty > 0 ? Number((isAlt ? oldQty * conv : oldQty / conv).toFixed(isAlt ? 2 : 4)).toString() : row.quantity;
      const oldRate = parseFloat(row.unit_cost) || 0;
      const baseRate = oldRate > 0 ? oldRate : Number(itemObj.purchase_rate || 0);
      const nextRate = row.is_foc ? '0' : (isAlt ? (oldRate > 0 ? oldRate / conv : baseRate / conv) : (oldRate > 0 ? oldRate * conv : baseRate)).toFixed(2);
      return { ...row, billed_unit: nextUnit, quantity: nextQty, unit_cost: nextRate };
    }));
  };

  const handleDualBuyQty = (idx: number, mode: 'base' | 'alt', rawVal: string, isAltSelected: boolean, conv: number) => {
    const isDirect = (mode === 'alt' && isAltSelected) || (mode === 'base' && !isAltSelected);
    if (isDirect) {
      setDualDraft((prev) => {
        const n = { ...prev };
        delete n[`${idx}-${mode === 'base' ? 'alt' : 'base'}`];
        return n;
      });
      setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: rawVal } : r)));
    } else {
      setDualDraft((prev) => ({ ...prev, [`${idx}-${mode}`]: rawVal }));
      setLines((prev) => prev.map((r, i) => {
        if (i !== idx) return r;
        if (rawVal === '') return { ...r, quantity: '' };
        const num = parseFloat(rawVal);
        if (Number.isNaN(num)) return r;
        const converted = mode === 'base' ? num * conv : num / conv;
        return { ...r, quantity: Number(converted.toFixed(mode === 'base' ? 2 : 4)).toString() };
      }));
    }
  };

  const submitBill = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (!form.supplier_id) throw new Error('Choose a Supplier.');
      if (computedBuyLines.some((l) => !l.item_id || !l.lot_number.trim() || l.stockQty <= 0 || (!l.is_foc && Number(l.unit_cost) <= 0))) {
        throw new Error('Each line needs an item, unique lot number, positive quantity, and positive rate (unless marked FOC).');
      }
      if (totalGross <= 0) {
        throw new Error('Purchase bill total must be greater than 0.00; keep at least one priced row alongside any FOC item.');
      }
      let taxLines: { account_code: string; amount: string }[] = [];
      if (totalTax > 0) {
        if (props.company.tax_regime !== 'GST') {
          taxLines = [{ account_code: '1300', amount: totalTax.toFixed(2) }];
        } else if (form.tax_type === 'IGST') {
          taxLines = [{ account_code: '1330', amount: totalTax.toFixed(2) }];
        } else {
          const cgst = Math.floor(totalTax * 50) / 100;
          taxLines = [
            { account_code: '1310', amount: cgst.toFixed(2) },
            { account_code: '1320', amount: (totalTax - cgst).toFixed(2) },
          ].filter((x) => Number(x.amount) > 0);
        }
      }
      let res: { number: string };
      if (editingId) {
        const netBase = computedBuyLines.reduce((s, l) => s + (l.is_foc ? 0 : l.stockQty * l.stockUnitCost), 0);
        const grossTotal = netBase + totalTax;
        const patchLines = [
          { account_code: '1200', debit: netBase.toFixed(2), credit: '0.00', description: 'Inventory' },
          ...taxLines.map((t) => ({ account_code: t.account_code, debit: t.amount, credit: '0.00', description: 'Input Tax' })),
          { account_code: '2100', debit: '0.00', credit: grossTotal.toFixed(2), description: 'Accounts Payable' },
        ];
        res = await request<{ number: string }>(`/vouchers/${editingId}/`, {
          method: 'PATCH',
          body: JSON.stringify({
            date: form.received_date,
            cost_centre: props.staffLocked ? props.company.default_cost_centre : form.cost_centre,
            party_id: Number(form.supplier_id),
            narration: form.narration.trim(),
            gross_amount: grossTotal.toFixed(2),
            base_amount: netBase.toFixed(2),
            tax_amount: totalTax.toFixed(2),
            payment_status: 'UNPAID',
            lines: patchLines,
            metadata: {
              due_date: form.due_date,
              tax_rate: form.tax_rate,
              tax_type: form.tax_type,
              supplier_bill_no: form.supplier_bill_no,
              receipt_mode: form.receipt_mode,
              vehicle_lr_no: form.vehicle_lr_no,
              line_items: computedBuyLines.map((l) => ({
                item_id: Number(l.item_id),
                lot_number: l.lot_number.trim(),
                quantity: l.stockQty.toFixed(3),
                billed_qty: l.billedQty.toFixed(3),
                billed_unit: l.activeUnit || l.itemObj?.unit || '',
                unit_cost: l.is_foc ? '0.0000' : l.stockUnitCost.toFixed(4),
                discount_percentage: l.is_foc ? '0' : (l.discount_percentage || '0'),
                is_foc: l.is_foc,
                batch_specs: l.batch_specs.trim(),
              })),
            },
          }),
        });
      } else {
        res = await request<{ number: string }>(`/companies/${props.company.id}/lots/`, {
          method: 'POST',
          headers: { 'Idempotency-Key': idemKey },
          body: JSON.stringify({
            voucher_type: 'PUR',
            party_id: Number(form.supplier_id),
            received_date: form.received_date,
            due_date: form.due_date,
            supplier_bill_no: form.supplier_bill_no.trim(),
            receipt_mode: form.receipt_mode,
            vehicle_lr_no: form.vehicle_lr_no.trim(),
            transport_ref: form.vehicle_lr_no.trim(),
            tax_rate: form.tax_rate,
            tax_type: form.tax_type,
            tax_amount: totalTax.toFixed(2),
            tax_lines: taxLines,
            cost_centre: props.staffLocked ? props.company.default_cost_centre : form.cost_centre,
            narration: form.narration.trim(),
            ...(sourceGrn ? { source_grn_id: sourceGrn.id } : {}),
            items: computedBuyLines.map((l) => ({
              item_id: Number(l.item_id),
              lot_number: l.lot_number.trim(),
              quantity: l.stockQty.toFixed(3),
              billed_qty: l.billedQty.toFixed(3),
              billed_unit: l.activeUnit || l.itemObj?.unit || '',
              unit_cost: l.is_foc ? '0.0000' : l.stockUnitCost.toFixed(4),
              discount_percentage: l.is_foc ? '0' : (l.discount_percentage || '0'),
              is_foc: l.is_foc,
              batch_specs: l.batch_specs.trim(),
              work_type: l.work_type || '',
              lot_category: l.lot_category || '',
              qc_status: l.qc_status || 'OK',
              pack_type: l.pack_type || '',
              qty_per_pack: l.qty_per_pack || '',
              pack_count: l.pack_count || '',
              loose_qty: l.loose_qty || '',
              rack_location: l.rack_location || '',
            })),
          }),
        });
      }
      setIdemKey(newIdemKey());
      setShowModal(false); setEditingId(null); setSourceGrn(null);
      setLines([makeBlankLine(form.received_date, lots, [])]);
      await refresh();
      await props.onRefresh();
      props.onMessage(`Supplier bill & distinct lot(s) saved as ${res.number}; stock increases after approval.`);
    } catch (r) {
      setError(r instanceof Error ? r.message : 'Could not save purchase bill.');
    } finally { setBusy(false); }
  };

  const approveOrReject = async (id: number, action: 'approve' | 'reject') => {
    setBusy(true);
    setError('');
    try {
      const res = await request<{ number: string }>(`/vouchers/${id}/${action}/`, { method: 'POST' });
      await refresh();
      await props.onRefresh();
      props.onMessage(`${action === 'approve' ? 'Posted' : 'Rejected'} ${res.number}.`);
    } catch (r) {
      setError(r instanceof Error ? r.message : `Could not ${action} purchase bill.`);
    } finally { setBusy(false); }
  };

  const visibleBills = bills.filter((b) => {
    if (props.costCentre !== 'ALL' && !props.staffLocked && b.cost_centre !== props.costCentre) return false;
    const q = search.trim().toLowerCase();
    return !q || `${b.number} ${b.party} ${b.narration}`.toLowerCase().includes(q);
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {grns.length > 0 && (
        <section className="panel" style={{ borderLeft: '4px solid #0369a1', background: '#f0f9ff' }}>
          <div className="panel-heading" style={{ marginBottom: '10px' }}>
            <div>
              <h3 style={{ color: '#0369a1', margin: 0 }}>Pending Factory GRNs ({grns.length}) — Awaiting Rate &amp; Purchase Bill</h3>
              <p style={{ margin: '2px 0 0' }}>Material already arrived at Factory Gate (0 GL impact). Click <strong>Convert → Purchase Bill</strong> to reuse exact printed Lot # &amp; stickers — just enter Rate &amp; GST%.</p>
            </div>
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
                  <th>Verified By</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {grns.map((g) => (
                  <tr key={g.id} style={{ background: '#fff' }}>
                    <td className="mono" style={{ fontWeight: 700, color: '#0369a1' }}>{g.number}</td>
                    <td>{g.date}</td>
                    <td><strong>{g.supplier_name}</strong></td>
                    <td className="mono">
                      {g.challan_no || '—'}
                      {g.challan_date && <div className="muted" style={{ fontSize: '11px' }}>{g.challan_date}</div>}
                    </td>
                    <td>
                      {(g.line_items || []).map((ln, idx) => (
                        <div key={idx} style={{ fontSize: '12px' }}>
                          {ln.lot_category && <span className="status info" style={{ marginRight: '4px', fontSize: '10px', padding: '1px 5px' }}>{ln.lot_category}</span>}
                          <strong>{ln.item_name}</strong>: {Number(ln.quantity)} {ln.unit} · <span className="mono">{ln.lot_number}</span>
                          {ln.pieces_created > 0 ? ` (${ln.pieces_created} stickers)` : ''}
                        </div>
                      ))}
                    </td>
                    <td>
                      {g.is_approved ? (
                        <span className="status posted" style={{ fontSize: '11px' }}>✓ {g.approved_by}</span>
                      ) : (
                        <span className="status draft" style={{ fontSize: '11px' }}>Pending Check</span>
                      )}
                    </td>
                    <td>
                      <div className="button-row">
                        <button
                          type="button"
                          className="button primary small-button"
                          style={{ background: '#0369a1', borderColor: '#0369a1' }}
                          onClick={() => {
                            const matchedSup = g.supplier_id
                              ? suppliers.find((s) => s.id === g.supplier_id)
                              : suppliers.find((s) => s.name.trim().toLowerCase() === g.supplier_name.trim().toLowerCase());
                            const detected = inferGstSplitFromParty(props.company, matchedSup);
                            setError('');
                            setEditingId(null);
                            setDualDraft({});
                            setSourceGrn(g);
                            setForm({
                              ...form,
                              supplier_id: matchedSup ? String(matchedSup.id) : '',
                              supplier_bill_no: g.challan_no || '',
                              vehicle_lr_no: g.vehicle_lr_no || '',
                              received_date: g.date || today(),
                              due_date: addDays(g.date || today(), 30),
                              cost_centre: props.staffLocked ? (props.company.default_cost_centre || 'FACTORY') : (g.cost_centre || defaultCC),
                              tax_type: detected.taxType,
                              narration: `Against ${g.number}${g.challan_no ? ` · Challan ${g.challan_no}` : ''}${g.remarks ? ` · ${g.remarks}` : ''}`,
                            });
                            setLines((g.line_items || []).map((ln) => {
                              const itemObj = items.find((it) => it.id === ln.item_id);
                              return {
                                ...makeBlankLine(g.date || today(), lots, []),
                                item_id: String(ln.item_id),
                                itemObj,
                                billed_unit: ln.unit || itemObj?.unit || '',
                                lot_number: ln.lot_number,
                                lot_manual: true,
                                quantity: String(Number(ln.quantity || 0)),
                                unit_cost: Number(itemObj?.purchase_rate || 0) > 0 ? String(itemObj?.purchase_rate) : '0',
                                discount_percentage: '0',
                                is_foc: false,
                                batch_specs: `GRN ${g.number}${g.challan_no ? ` · Challan ${g.challan_no}` : ''}`,
                                work_type: 'TD',
                                lot_category: ln.lot_category || 'RM',
                                qc_status: ln.qc_status || 'OK',
                                pack_type: ln.pack_type || '',
                                qty_per_pack: Number(ln.qty_per_pack || 0) > 0 ? String(ln.qty_per_pack) : '',
                                pack_count: Number(ln.pack_count || 0) > 0 ? String(ln.pack_count) : '',
                                loose_qty: Number(ln.loose_qty || 0) > 0 ? String(ln.loose_qty) : '',
                                rack_location: ln.rack_location || '',
                              };
                            }));
                            setShowModal(true);
                          }}
                        >
                          Convert → Purchase Bill
                        </button>
                        <button
                          type="button"
                          className="button secondary small-button"
                          onClick={async () => {
                            try {
                              const data = await fetchGrnLots(props.company.id, g);
                              if (data.grnLots.length > 0) setGrnStickerData(data);
                              else setError('No GRN lots found to print stickers.');
                            } catch (err) {
                              setError(err instanceof Error ? err.message : 'Could not load lot stickers.');
                            }
                          }}
                        >
                          <Printer size={12} /> Stickers
                        </button>
                        <button type="button" className="button secondary small-button" onClick={() => printGrnGateSlip(props.company, g)}>
                          <Printer size={12} /> Print Slip
                        </button>
                        <button
                          type="button"
                          className="button danger small-button"
                          disabled={busy}
                          onClick={async () => {
                            if (!window.confirm(`Delete pending GRN ${g.number}? Unused placeholder lot(s) will also be removed.`)) return;
                            setBusy(true);
                            setError('');
                            try {
                              await request(`/companies/${props.company.id}/grns/${g.id}/`, { method: 'DELETE' });
                              props.onMessage(`Deleted pending GRN ${g.number}.`);
                              await refresh();
                              await props.onRefresh();
                            } catch (err) {
                              setError(err instanceof Error ? err.message : 'Unable to delete GRN.');
                            } finally {
                              setBusy(false);
                            }
                          }}
                        >
                          Delete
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
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h3>Purchase Bills &amp; Inward Lots (Multi-Line + ITC)</h3>
            <p>Each line creates a unique FIFO Lot (stock = 0 until Checker approves TMP-PUR-* draft).</p>
          </div>
          <div className="button-row" style={{ gap: '8px', flexWrap: 'nowrap' }}>
            <button
              type="button"
              className="button secondary"
              style={{ background: '#fef3c7', color: '#92400e', borderColor: '#f59e0b', fontWeight: 700 }}
              onClick={() => {
                setDumpRows([{ item_id: '', quantity: '', unit_cost: '', lot_number: `LOT-OP-${today().replace(/-/g, '').slice(2)}-01` }]);
                setShowDumpModal(true);
              }}
            >
              <Plus size={14} /> Stock Dump
            </button>
            <button type="button" className="button secondary" onClick={() => exportCsv(visibleBills.map((b) => ({
              BillNo: b.number, Supplier: b.party, Date: b.date, Base: b.base, InputTax: b.tax, Gross: b.gross, Status: b.status,
            })), 'UnitBiz_Purchases')}>
              <Download size={14} /> Export CSV
            </button>
            <button
              type="button"
              className="button primary"
              onClick={() => {
                setError('');
                setEditingId(null); setSourceGrn(null); setDualDraft({});
                setLines([makeBlankLine(form.received_date, lots, [])]);
                setShowModal(true);
              }}
            >
              <Plus size={15} /> + New Purchase Bill
            </button>
          </div>
        </div>

        <div style={{ position: 'relative', width: '280px', marginBottom: '12px' }}>
          <Search size={14} style={{ position: 'absolute', left: '10px', top: '10px', color: '#94a3b8' }} />
          <input type="text" placeholder="Search bill # or supplier..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ width: '100%', paddingLeft: '30px' }} />
        </div>

        {error && <div className="error-box">{error}</div>}
        {visibleBills.length === 0 ? (
          <div className="empty-state"><span>No purchase bills recorded yet. Click <strong>+ New Purchase Bill</strong>.</span></div>
        ) : (
          <div className="table-scroll">
            <table>
              <thead><tr><th>Bill #</th><th>Party Inv #</th><th>Supplier</th><th>Posting Date</th><th>Due Date</th><th>Centre</th><th>Net</th><th>Input Tax</th><th>Total Payable</th><th>Approval</th><th>Payment</th><th>Actions</th></tr></thead>
              <tbody>
                {visibleBills.map((b) => (
                  <tr key={b.id}>
                    <td className="mono">{b.number}</td>
                    <td className="mono" style={{ color: '#0369a1', fontWeight: 600 }}>{String((b.metadata as any)?.supplier_bill_no || '—')}</td>
                    <td>{b.party || 'Supplier'}</td>
                    <td>{b.date}</td>
                    <td>{String((b.metadata as any)?.due_date || '—')}</td>
                    <td>{b.cost_centre}</td>
                    <td>{fmt.format(Number(b.base || 0))}</td>
                    <td>{fmt.format(Number(b.tax || 0))}</td>
                    <td><strong>{fmt.format(Number(b.gross || 0))}</strong></td>
                    <td><span className={`status ${b.status.toLowerCase()}`}>{b.status}</span></td>
                    <td><span className={`status ${b.payment_status.toLowerCase()}`}>{b.payment_status}</span></td>
                    <td>
                      <div className="button-row">
                        <button type="button" className="button secondary small-button" onClick={() => setPrintBill(b)}><Printer size={12} /> Print</button>
                        <button type="button" className="button secondary small-button" onClick={() => {
                          const meta = (b.metadata || {}) as Record<string, any>;
                          setEditingId(b.id);
                          setForm({
                            ...form,
                            supplier_bill_no: String(meta.supplier_bill_no || ''),
                            receipt_mode: String(meta.receipt_mode || 'ROAD'),
                            vehicle_lr_no: String(meta.vehicle_lr_no || meta.transport_ref || ''),
                            received_date: b.date,
                            due_date: String(meta.due_date || addDays(b.date, 30)),
                            cost_centre: b.cost_centre || defaultCC,
                            supplier_id: String(b.party_id || ''),
                            tax_rate: String(meta.tax_rate || '18'),
                            tax_type: String(meta.tax_type || 'CGST_SGST'),
                            narration: b.narration || '',
                          });
                          const mLines = Array.isArray(meta.line_items) ? meta.line_items : [];
                          if (mLines.length > 0) {
                            setLines(mLines.map((ml: any, i: number) => ({
                              ...makeBlankLine(b.date, lots, []),
                              item_id: String(ml.item_id || ''),
                              itemObj: items.find((it) => String(it.id) === String(ml.item_id)),
                              quantity: String(ml.quantity || '1'),
                              unit_cost: String(ml.unit_cost || '0'),
                              lot_number: String(ml.lot_number || `LOT-PUR-${i + 1}`),
                              batch_specs: String(ml.batch_specs || ''),
                            })));
                          }
                          setShowModal(true);
                        }}>Edit</button>
                        <button type="button" className="button danger small-button" disabled={busy} onClick={async () => {
                          if (!window.confirm(`Delete purchase bill ${b.number}?`)) return;
                          setBusy(true);
                          try {
                            await request(`/vouchers/${b.id}/`, { method: 'DELETE' });
                            props.onMessage(`Deleted ${b.number}.`);
                            await refresh(); await props.onRefresh();
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Unable to delete bill.');
                          } finally {
                            setBusy(false);
                          }
                        }}>Delete</button>
                        {canApprove && b.status === 'DRAFT' && (
                          <>
                            <button type="button" className="button primary small-button" disabled={busy} onClick={() => void approveOrReject(b.id, 'approve')}>Approve</button>
                            <button type="button" className="button danger small-button" disabled={busy} onClick={() => void approveOrReject(b.id, 'reject')}>Reject</button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-heading" style={{ cursor: 'pointer', marginBottom: showLotsRegister ? '12px' : 0 }} onClick={() => setShowLotsRegister(!showLotsRegister)}>
          <div>
            <h3>Inward FIFO Lot Register ({lots.length})</h3>
            <p>Distinct lots remain separate (never pooled) · Click badge to {showLotsRegister ? 'collapse' : 'expand'}.</p>
          </div>
          <button type="button" className="button secondary small-button">
            {showLotsRegister ? 'Hide Lots ▲' : `View ${lots.length} FIFO Lots ▼`}
          </button>
        </div>
        {showLotsRegister && (lots.length === 0 ? <div className="empty-state"><span>No inward lots recorded yet.</span></div> : (
          <div className="table-scroll">
            <table>
              <thead><tr><th>SKU · Item</th><th>Lot Number</th><th>Received</th><th>Available Qty</th><th>Unit Cost</th><th>Specs</th></tr></thead>
              <tbody>
                {lots.map((l) => <tr key={l.id}><td>{l.sku} · {l.item}</td><td className="mono">{l.lot_number}</td><td>{l.received_date}</td><td>{l.available_quantity} {l.unit}</td><td>{l.unit_cost}</td><td>{l.batch_specs || '—'}</td></tr>)}
              </tbody>
            </table>
          </div>
        ))}
      </section>

      {showModal && (
        <div style={{ position: 'fixed', top: 64, left: 0, right: 0, bottom: 0, background: '#f8fafc', zIndex: 9999, overflowY: 'auto', padding: '8px 16px', borderTop: '1px solid #cbd5e1', boxSizing: 'border-box' }}>
          <section style={{ background: '#fff', width: '100%', maxWidth: '1360px', margin: '0 auto', padding: '12px 20px', borderRadius: 10, boxShadow: '0 4px 16px rgba(15,23,42,0.06)', border: '1px solid #e2e8f0', boxSizing: 'border-box' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '19px' }}>
                  {sourceGrn ? `Convert ${sourceGrn.number} → Purchase Bill` : 'Record Purchase Bill'}
                </h3>
                <span className="muted" style={{ fontSize: '12px' }}>
                  {sourceGrn
                    ? `Reusing ${sourceGrn.number} placeholder lot(s) & printed stickers · Just enter Supplier Inv #, Rate & GST%`
                    : 'Saves as TMP-PUR draft · Auto GSTIN split, HSN, locked Item Unit & default Lot #'}
                </span>
              </div>
              <button type="button" className="icon-button" onClick={() => { setShowModal(false); setSourceGrn(null); }}><X size={16} /></button>
            </div>
            {error && <div className="error-box" style={{ marginBottom: '10px' }}>{error}</div>}
            <form onSubmit={(e) => void submitBill(e)} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: props.company.tax_regime === 'GST' ? '2fr 1.1fr 0.55fr 0.85fr' : '2fr 1.1fr 0.6fr', gap: '12px', alignItems: 'end' }}>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 700, color: '#1e293b', margin: 0 }}>Supplier *
                    <select
                      required
                      style={{ width: '100%', boxSizing: 'border-box', height: '36px', padding: '0 10px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', fontSize: '13.5px', fontWeight: 500, color: '#0f172a' }}
                      value={form.supplier_id}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        const sup = suppliers.find((s) => String(s.id) === nextId);
                        const detected = inferGstSplitFromParty(props.company, sup);
                        setForm({ ...form, supplier_id: nextId, tax_type: detected.taxType });
                      }}
                    >
                      <option value="">-- Choose Supplier --</option>
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}{s.tax_id ? ` · ${s.tax_id}` : ''}</option>
                      ))}
                    </select>
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 700, color: '#1e293b', margin: 0 }}>Cost Centre *
                    <select disabled={props.staffLocked} style={{ width: '100%', boxSizing: 'border-box', height: '36px', padding: '0 10px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', fontSize: '13.5px', fontWeight: 500, color: '#0f172a' }} value={form.cost_centre} onChange={(e) => setForm({ ...form, cost_centre: e.target.value })}>
                      {props.costCentres.map((c) => <option key={c.code} value={c.code}>{c.name} ({c.code})</option>)}
                    </select>
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 700, color: '#1e293b', margin: 0 }}>Tax %
                    <select style={{ width: '100%', boxSizing: 'border-box', height: '36px', padding: '0 10px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', fontSize: '13.5px', fontWeight: 500, color: '#0f172a' }} value={form.tax_rate} onChange={(e) => setForm({ ...form, tax_rate: e.target.value })}>
                      {GST_SLABS.map((s) => <option key={s} value={s}>{s}%</option>)}
                    </select>
                  </label>
                  {props.company.tax_regime === 'GST' && (
                    <label title={gstAutoInfo.note || ''} style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 700, color: '#1e293b', margin: 0 }}>GST Split
                      <select style={{ width: '100%', boxSizing: 'border-box', height: '36px', padding: '0 10px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', fontSize: '13.5px', fontWeight: 500, color: '#0f172a' }} value={form.tax_type} onChange={(e) => setForm({ ...form, tax_type: e.target.value })}>
                        <option value="CGST_SGST">CGST + SGST</option>
                        <option value="IGST">IGST</option>
                      </select>
                    </label>
                  )}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 0.9fr 0.9fr 1.25fr 1.05fr', gap: '12px', alignItems: 'end' }}>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 700, color: '#1e293b', margin: 0 }}>Supplier Inv # *
                    <input required style={{ width: '100%', boxSizing: 'border-box', height: '36px', padding: '0 10px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', fontSize: '13.5px', fontWeight: 500, color: '#0f172a' }} placeholder="e.g. SUP-INV-089" value={form.supplier_bill_no} onChange={(e) => setForm({ ...form, supplier_bill_no: e.target.value })} />
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 700, color: '#1e293b', margin: 0 }}>Posting Date *
                    <input type="date" required style={{ width: '100%', boxSizing: 'border-box', height: '36px', padding: '0 10px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', fontSize: '13.5px', fontWeight: 500, color: '#0f172a' }} value={form.received_date} onChange={(e) => setForm({ ...form, received_date: e.target.value })} />
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 700, color: '#1e293b', margin: 0 }}>Due Date *
                    <input type="date" required style={{ width: '100%', boxSizing: 'border-box', height: '36px', padding: '0 10px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', fontSize: '13.5px', fontWeight: 500, color: '#0f172a' }} value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} />
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 700, color: '#1e293b', margin: 0 }}>Transport Mode
                    <select style={{ width: '100%', boxSizing: 'border-box', height: '36px', padding: '0 10px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', fontSize: '13.5px', fontWeight: 500, color: '#0f172a' }} value={form.receipt_mode} onChange={(e) => setForm({ ...form, receipt_mode: e.target.value })}>
                      <option value="Road Transport (LR / Truck)">Road Transport (LR / Truck)</option>
                      <option value="Tempo / Local Delivery">Tempo / Local Delivery</option>
                      <option value="Courier / Parcel">Courier / Parcel</option>
                      <option value="Self Pickup (Company Vehicle)">Self Pickup (Company Vehicle)</option>
                      <option value="Direct Hand Delivery">Direct Hand Delivery</option>
                    </select>
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', fontWeight: 700, color: '#1e293b', margin: 0 }}>LR / E-Way / Vehicle No.
                    <input style={{ width: '100%', boxSizing: 'border-box', height: '36px', padding: '0 10px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', fontSize: '13.5px', fontWeight: 500, color: '#0f172a' }} placeholder="e.g. GJ-01-XX-1234" value={form.vehicle_lr_no} onChange={(e) => setForm({ ...form, vehicle_lr_no: e.target.value })} />
                  </label>
                </div>
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: '#0f172a' }}>Line Items</span>
                  <span className="muted" style={{ fontSize: '12px' }}>Units (Ltr/Kg/Mtr) &amp; HSN lock to Item Master · use + New Item if unit differs</span>
                </div>
                <div style={{ border: '1px solid #cbd5e1', borderRadius: '8px', overflowX: 'auto', background: '#fff' }}>
                  <table className="purchase-items-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                    <thead style={{ background: '#f8fafc', color: '#334155', borderBottom: '1px solid #e2e8f0' }}>
                      <tr>
                        <th style={{ padding: '8px 10px', textAlign: 'left', minWidth: '240px' }}>Item *</th>
                        <th style={{ padding: '8px 8px', textAlign: 'center', width: '78px' }}>HSN</th>
                        <th style={{ padding: '8px 8px', textAlign: 'center', width: '82px' }}>Bill Unit</th>
                        <th style={{ padding: '8px 8px', textAlign: 'center', minWidth: '150px' }}>Qty (Base / Alt) *</th>
                        <th style={{ padding: '8px 8px', textAlign: 'right', width: '115px' }}>Rate ({symbol}) *</th>
                        <th style={{ padding: '8px 6px', textAlign: 'center', width: '48px' }}>FOC</th>
                        <th style={{ padding: '8px 6px', textAlign: 'center', width: '80px' }}>Disc %</th>
                        <th style={{ padding: '8px 10px', textAlign: 'right', width: '125px' }}>Amount ({symbol})</th>
                        <th style={{ padding: '8px 8px', textAlign: 'center', width: '40px' }}></th>
                      </tr>
                    </thead>
                    <tbody>
                      {computedBuyLines.map((ln, idx) => {
                        const baseQtyDisplay = !ln.isAltSelected
                          ? ln.quantity
                          : dualDraft[`${idx}-base`] !== undefined
                            ? dualDraft[`${idx}-base`]
                            : ln.quantity === '' ? '' : Number((ln.billedQty / ln.conv).toFixed(4)).toString();
                        const altQtyDisplay = ln.isAltSelected
                          ? ln.quantity
                          : dualDraft[`${idx}-alt`] !== undefined
                            ? dualDraft[`${idx}-alt`]
                            : ln.quantity === '' ? '' : Number((ln.billedQty * ln.conv).toFixed(2)).toString();

                        return (
                          <tr key={idx} style={{ borderBottom: '1px solid #e2e8f0' }}>
                            <td style={{ padding: '8px 10px', verticalAlign: 'top' }}>
                              <select
                                required
                                style={{ width: '100%' }}
                                value={ln.item_id}
                                onChange={(e) => selectItemForRow(idx, items.find((it) => String(it.id) === e.target.value))}
                              >
                                <option value="">-- Choose Item --</option>
                                {items.map((it) => (
                                  <option key={it.id} value={it.id}>
                                    {it.name} ({it.sku}) • {it.unit}{it.hsn_code ? ` · HSN ${it.hsn_code}` : ''}{it.gst_rate ? ` · GST ${Number(it.gst_rate)}%` : ''}
                                  </option>
                                ))}
                              </select>
                              <div style={{ display: 'flex', gap: '6px', marginTop: '6px', alignItems: 'center' }}>
                                <span style={{ fontSize: '11px', fontWeight: 700, color: '#475569', whiteSpace: 'nowrap' }}>Lot #:</span>
                                <input
                                  required
                                  className="mono"
                                  value={ln.lot_number}
                                  onChange={(e) => setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, lot_number: e.target.value, lot_manual: true } : r)))}
                                  style={{ padding: '4px 7px', fontSize: '11.5px', flex: '1 1 130px' }}
                                  title="Auto-generated unique FIFO Lot Number (editable)"
                                />
                                <input
                                  value={ln.batch_specs}
                                  onChange={(e) => setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, batch_specs: e.target.value } : r)))}
                                  placeholder="Batch Specs"
                                  style={{ padding: '4px 7px', fontSize: '11.5px', flex: '1 1 100px' }}
                                />
                              </div>
                              {(props.company.features?.packing_details !== false || props.company.features?.qc_and_month_color !== false) && (
                                <div style={{ display: 'flex', gap: '4px', marginTop: '5px', flexWrap: 'wrap', alignItems: 'center' }}>
                                  <select
                                    value={ln.work_type || 'TD'}
                                    onChange={(e) => setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, work_type: e.target.value } : r)))}
                                    style={{ padding: '3px 4px', fontSize: '10.5px', maxWidth: '82px' }}
                                    title="Work Type (MFG/JOB/TD/FAB/ASM)"
                                  >
                                    {WORK_TYPE_OPTIONS.map((w) => <option key={w.value} value={w.value}>{w.value}</option>)}
                                  </select>
                                  <select
                                    value={ln.lot_category || 'TDR'}
                                    onChange={(e) => setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, lot_category: e.target.value } : r)))}
                                    style={{ padding: '3px 4px', fontSize: '10.5px', maxWidth: '72px' }}
                                    title="Lot Category (TDR/RM/WIP/FG)"
                                  >
                                    {LOT_CATEGORY_OPTIONS.map((c) => <option key={c.value} value={c.value}>{c.value}</option>)}
                                  </select>
                                  {props.company.features?.packing_details !== false && <>
                                    <select
                                      value={ln.pack_type || ''}
                                      onChange={(e) => setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, pack_type: e.target.value } : r)))}
                                      style={{ padding: '3px 4px', fontSize: '10.5px', maxWidth: '78px' }}
                                      title="Pack Type"
                                    >
                                      <option value="">Pack</option>
                                      {PACK_TYPE_OPTIONS.map((p) => <option key={p} value={p}>{p}</option>)}
                                    </select>
                                    <input
                                      type="number"
                                      min="0"
                                      step="0.001"
                                      placeholder="Qty/Pk"
                                      value={ln.qty_per_pack || ''}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setLines((prev) => prev.map((r, i) => {
                                          if (i !== idx) return r;
                                          const calc = Number(val || 0) * Number(r.pack_count || 0) + Number(r.loose_qty || 0);
                                          return { ...r, qty_per_pack: val, ...(calc > 0 ? { quantity: Number(calc.toFixed(3)).toString() } : {}) };
                                        }));
                                      }}
                                      style={{ padding: '3px 5px', fontSize: '10.5px', width: '62px' }}
                                      title="Quantity per 1 Pack"
                                    />
                                    <input
                                      type="number"
                                      min="0"
                                      step="1"
                                      placeholder="Pks"
                                      value={ln.pack_count || ''}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setLines((prev) => prev.map((r, i) => {
                                          if (i !== idx) return r;
                                          const calc = Number(r.qty_per_pack || 0) * Number(val || 0) + Number(r.loose_qty || 0);
                                          return { ...r, pack_count: val, ...(calc > 0 ? { quantity: Number(calc.toFixed(3)).toString() } : {}) };
                                        }));
                                      }}
                                      style={{ padding: '3px 5px', fontSize: '10.5px', width: '50px' }}
                                      title="Full Packs Count"
                                    />
                                    <input
                                      type="number"
                                      min="0"
                                      step="0.001"
                                      placeholder="Loose"
                                      value={ln.loose_qty || ''}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setLines((prev) => prev.map((r, i) => {
                                          if (i !== idx) return r;
                                          const calc = Number(r.qty_per_pack || 0) * Number(r.pack_count || 0) + Number(val || 0);
                                          return { ...r, loose_qty: val, ...(calc > 0 ? { quantity: Number(calc.toFixed(3)).toString() } : {}) };
                                        }));
                                      }}
                                      style={{ padding: '3px 5px', fontSize: '10.5px', width: '52px' }}
                                      title="Loose Qty"
                                    />
                                    <input
                                      placeholder="Rack"
                                      value={ln.rack_location || ''}
                                      onChange={(e) => setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, rack_location: e.target.value } : r)))}
                                      style={{ padding: '3px 5px', fontSize: '10.5px', width: '56px' }}
                                      title="Rack / Bin Location"
                                    />
                                  </>}
                                  {props.company.features?.qc_and_month_color !== false && (
                                    <select
                                      value={ln.qc_status || 'OK'}
                                      onChange={(e) => setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, qc_status: e.target.value } : r)))}
                                      style={{ padding: '3px 4px', fontSize: '10.5px', maxWidth: '82px' }}
                                      title="QC Status"
                                    >
                                      {QC_STATUS_OPTIONS.map((q) => <option key={q.value} value={q.value}>QC {q.value}</option>)}
                                    </select>
                                  )}
                                </div>
                              )}
                            </td>
                            <td style={{ padding: '8px 6px', textAlign: 'center', verticalAlign: 'top' }}>
                              <span style={{ display: 'inline-block', padding: '5px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#f8fafc', color: '#0369a1', fontWeight: 700, fontSize: '12px', minWidth: '58px' }}>
                                {ln.itemObj?.hsn_code || '—'}
                              </span>
                            </td>
                            <td style={{ padding: '8px 6px', textAlign: 'center', verticalAlign: 'top', fontWeight: 700, color: '#334155' }}>
                              {ln.hasAlt ? (
                                <select
                                  value={ln.activeUnit}
                                  onChange={(e) => changeBillUnit(idx, e.target.value)}
                                  style={{ padding: '5px 4px', borderRadius: '6px', border: '1px solid #0284c7', background: '#f0f9ff', color: '#0369a1', fontWeight: 700, fontSize: '12px' }}
                                >
                                  <option value={ln.itemObj!.unit}>{ln.itemObj!.unit}</option>
                                  <option value={ln.itemObj!.alt_unit}>{ln.itemObj!.alt_unit}</option>
                                </select>
                              ) : (
                                <span style={{ display: 'inline-block', padding: '5px 8px', borderRadius: '6px', background: '#f1f5f9', fontSize: '12.5px' }}>
                                  {ln.itemObj?.unit || '—'}
                                </span>
                              )}
                            </td>
                            <td style={{ padding: '8px 6px', verticalAlign: 'top' }}>
                              {ln.hasAlt ? (
                                <div style={{ display: 'flex', gap: '5px' }}>
                                  <div style={{ flex: 1 }}>
                                    <input
                                      type="number" step="any" min="0.0001" required={!ln.isAltSelected}
                                      value={baseQtyDisplay}
                                      onChange={(e) => handleDualBuyQty(idx, 'base', e.target.value, ln.isAltSelected, ln.conv)}
                                      style={{ width: '100%', padding: '5px', textAlign: 'center', fontWeight: !ln.isAltSelected ? 700 : 500 }}
                                    />
                                    <div style={{ fontSize: '10.5px', textAlign: 'center', color: '#334155', fontWeight: 700 }}>{ln.itemObj!.unit}</div>
                                  </div>
                                  <div style={{ flex: 1 }}>
                                    <input
                                      type="number" step="any" min="0.0001" required={ln.isAltSelected}
                                      value={altQtyDisplay}
                                      onChange={(e) => handleDualBuyQty(idx, 'alt', e.target.value, ln.isAltSelected, ln.conv)}
                                      style={{ width: '100%', padding: '5px', textAlign: 'center', fontWeight: ln.isAltSelected ? 700 : 500 }}
                                    />
                                    <div style={{ fontSize: '10.5px', textAlign: 'center', color: '#0369a1', fontWeight: 700 }}>{ln.itemObj!.alt_unit}</div>
                                  </div>
                                </div>
                              ) : (
                                <input
                                  type="number" step="0.001" min="0.001" required
                                  value={ln.quantity}
                                  onChange={(e) => setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r)))}
                                  style={{ width: '100%', textAlign: 'center' }}
                                />
                              )}
                            </td>
                            <td style={{ padding: '8px 6px', verticalAlign: 'top' }}>
                              <input
                                type="number" step="0.01" min="0"
                                disabled={ln.is_foc}
                                required={!ln.is_foc}
                                value={ln.is_foc ? '0.00' : ln.unit_cost}
                                onChange={(e) => setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, unit_cost: e.target.value } : r)))}
                                style={{ width: '100%', textAlign: 'right', background: ln.is_foc ? '#f1f5f9' : '#fff' }}
                              />
                            </td>
                            <td style={{ padding: '12px 6px', textAlign: 'center', verticalAlign: 'top' }}>
                              <input
                                type="checkbox"
                                title="Free of Cost (FOC)"
                                checked={ln.is_foc}
                                onChange={(e) => setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, is_foc: e.target.checked, unit_cost: e.target.checked ? '0' : r.unit_cost } : r)))}
                                style={{ width: '17px', height: '17px', cursor: 'pointer' }}
                              />
                            </td>
                            <td style={{ padding: '8px 6px', verticalAlign: 'top' }}>
                              <input
                                type="number" step="0.01" min="0" max="100"
                                disabled={ln.is_foc}
                                value={ln.is_foc ? '0' : ln.discount_percentage}
                                onChange={(e) => setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, discount_percentage: e.target.value } : r)))}
                                style={{ width: '100%', textAlign: 'center', background: ln.is_foc ? '#f1f5f9' : '#fff' }}
                              />
                            </td>
                            <td style={{ padding: '12px 10px', textAlign: 'right', verticalAlign: 'top', fontWeight: 800, color: '#0f172a' }}>
                              {fmt.format(ln.netLine)}
                            </td>
                            <td style={{ padding: '10px 6px', textAlign: 'center', verticalAlign: 'top' }}>
                              {lines.length > 1 && (
                                <button type="button" className="button danger small-button" onClick={() => setLines(lines.filter((_, i) => i !== idx))}><XCircle size={14} /></button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  <div style={{ padding: '8px 10px', background: '#f8fafc', borderTop: '1px solid #e2e8f0', display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                    <button
                      type="button"
                      className="button secondary small-button"
                      onClick={() => setLines([...lines, makeBlankLine(form.received_date, lots, lines)])}
                    >
                      + Add Item Row
                    </button>
                    <button
                      type="button"
                      className="button secondary small-button"
                      style={{ background: '#eff6ff', color: '#0369a1', borderColor: '#bae6fd' }}
                      onClick={() => setNewItemRowIdx(lines.length - 1)}
                    >
                      + New Item (Diff Unit / SKU)
                    </button>
                  </div>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(260px, 1.45fr) minmax(260px, 1fr)', gap: '16px', alignItems: 'stretch' }}>
                <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label style={{ fontSize: '13px', fontWeight: 700, color: '#1e293b', margin: 0 }}>Narration / Bill Reference</label>
                  <textarea
                    rows={2}
                    style={{ width: '100%', boxSizing: 'border-box', flex: 1, minHeight: '54px', padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff', fontSize: '14px', fontWeight: 500, color: '#0f172a', resize: 'none' }}
                    value={form.narration}
                    onChange={(e) => setForm({ ...form, narration: e.target.value })}
                    placeholder="Supplier Invoice No. / Transport / Notes"
                  />
                </div>

                <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '12px 16px', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: '6px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px' }}>
                    <span>Net Total</span><strong>{fmt.format(totalBase)}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px' }}>
                    <span>Input Tax ({form.tax_rate}% · {props.company.tax_regime === 'GST' ? (form.tax_type === 'IGST' ? 'IGST' : 'CGST + SGST') : 'HST / VAT'})</span>
                    <strong>{fmt.format(totalTax)}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid #e2e8f0', paddingTop: '6px', fontSize: '16px' }}>
                    <strong>Total Payable</strong><strong style={{ color: '#0284c7' }}>{fmt.format(totalGross)}</strong>
                  </div>
                </div>
              </div>

              <div className="dialog-actions">
                <button type="button" className="button secondary" onClick={() => setShowModal(false)}>Cancel</button>
                <button type="submit" className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save TMP-PUR Draft & Lots'}</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {newItemRowIdx !== null && (
        <QuickNewItemModal
          company={props.company}
          existingItems={items}
          onClose={() => setNewItemRowIdx(null)}
          onCreated={(created) => {
            setItems((prev) => [...prev, created]);
            selectItemForRow(newItemRowIdx, created);
            setNewItemRowIdx(null);
            props.onMessage(`Created item ${created.sku} · ${created.name} (${created.unit}) and selected it on the bill.`);
          }}
        />
      )}


      {showDumpModal && (
        <div className="modal-backdrop">
          <section className="modal-card" style={{ width: '80vw', maxWidth: '1100px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '18px' }}>Bulk Stock Dump (Opening / Direct Inventory Inward)</h3>
                <span className="muted" style={{ fontSize: '12px' }}>Directly dumps opening or physical stock into FIFO Lot Register with zero GST impact.</span>
              </div>
              <button type="button" className="icon-button" onClick={() => setShowDumpModal(false)}><X size={16} /></button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                setError('');
                try {
                  const valid = dumpRows.filter((r) => r.item_id && Number(r.quantity) > 0);
                  if (!valid.length) throw new Error('Select at least one item with quantity > 0.');
                  const lineItems = valid.map((r) => {
                    const it = items.find((x) => String(x.id) === r.item_id);
                    const qty = Number(r.quantity);
                    const cost = Number(r.unit_cost || 0);
                    return {
                      item_id: Number(r.item_id),
                      item_name: it?.name || 'Opening Stock Item',
                      unit: it?.unit || 'Nos',
                      quantity: qty,
                      unit_cost: cost,
                      line_total: Number((qty * cost).toFixed(2)),
                      lot_number: r.lot_number,
                    };
                  });
                  const totalBase = lineItems.reduce((s, x) => s + x.line_total, 0);
                  const totalQty = lineItems.reduce((s, x) => s + x.quantity, 0);
                  await request(`/companies/${props.company.id}/vouchers/`, {
                    method: 'POST',
                    headers: { 'Idempotency-Key': newIdemKey() },
                    body: JSON.stringify({
                      voucher_type: 'PUR',
                      date: today(),
                      cost_centre: props.staffLocked ? props.company.default_cost_centre : (form.cost_centre || defaultCC),
                      narration: `Opening Stock Dump (${lineItems.length} items)`,
                      lines: [
                        { account_code: '1200', debit: totalBase.toFixed(2), credit: '0.00' },
                        { account_code: '3100', debit: '0.00', credit: totalBase.toFixed(2) },
                      ],
                      gross_amount: totalBase.toFixed(2),
                      base_amount: totalBase.toFixed(2),
                      tax_amount: '0.00',
                      payment_status: 'PAID',
                      inward_lots: lineItems.map((x) => ({
                        item_id: x.item_id,
                        lot_number: x.lot_number,
                        quantity: x.quantity.toFixed(3),
                        unit_cost: x.unit_cost.toFixed(2),
                      })),
                      metadata: {
                        supplier_bill_no: 'OPENING-DUMP',
                        receipt_mode: 'OPENING_STOCK',
                        total_quantity: totalQty.toFixed(3),
                        tax_rate: '0',
                        tax_type: 'EXEMPT',
                        line_items: lineItems,
                      },
                    }),
                  });
                  setShowDumpModal(false);
                  props.onMessage(`Stock Dump saved (${lineItems.length} lots queued for Checker approval).`);
                  await refresh(); await props.onRefresh();
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Stock dump failed.');
                } finally {
                  setBusy(false);
                }
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
            >
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Item *</th>
                      <th style={{ width: '140px' }}>Dump Qty *</th>
                      <th style={{ width: '150px' }}>Unit Cost ({symbol}) *</th>
                      <th style={{ width: '200px' }}>FIFO Lot # *</th>
                      <th style={{ width: '44px' }}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {dumpRows.map((dr, i) => (
                      <tr key={i}>
                        <td>
                          <select required value={dr.item_id} onChange={(e) => setDumpRows((prev) => prev.map((x, idx) => idx === i ? { ...x, item_id: e.target.value } : x))}>
                            <option value="">-- Choose Item --</option>
                            {items.map((it) => <option key={it.id} value={it.id}>{it.name} ({it.sku}) · {it.unit}</option>)}
                          </select>
                        </td>
                        <td><input type="number" step="any" min="0.001" required placeholder="0.00" value={dr.quantity} onChange={(e) => setDumpRows((prev) => prev.map((x, idx) => idx === i ? { ...x, quantity: e.target.value } : x))} /></td>
                        <td><input type="number" step="any" min="0" required placeholder="0.00" value={dr.unit_cost} onChange={(e) => setDumpRows((prev) => prev.map((x, idx) => idx === i ? { ...x, unit_cost: e.target.value } : x))} /></td>
                        <td><input className="mono" required value={dr.lot_number} onChange={(e) => setDumpRows((prev) => prev.map((x, idx) => idx === i ? { ...x, lot_number: e.target.value } : x))} /></td>
                        <td>
                          {dumpRows.length > 1 && (
                            <button type="button" className="icon-button" onClick={() => setDumpRows((prev) => prev.filter((_, idx) => idx !== i))}><Trash2 size={14} /></button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <button type="button" className="button secondary small-button" onClick={() => setDumpRows((prev) => [...prev, { item_id: '', quantity: '', unit_cost: '', lot_number: `LOT-OP-${today().replace(/-/g, '').slice(2)}-0${prev.length + 1}` }])}>
                  + Add Row
                </button>
                <div className="button-row">
                  <button type="button" className="button secondary" onClick={() => setShowDumpModal(false)}>Cancel</button>
                  <button type="submit" className="button primary" disabled={busy}>Dump Stock into Lots</button>
                </div>
              </div>
            </form>
          </section>
        </div>
      )}

      {printBill && (
        <div className="print-preview">
          <PurchaseBillPrint
            onClose={() => setPrintBill(null)}
            supplierInvoiceNo={String((printBill.metadata as any)?.supplier_bill_no || '')}
            transportMode={String((printBill.metadata as any)?.receipt_mode || '')}
            transportRef={String((printBill.metadata as any)?.transport_ref || '')}
            displayPrefs={props.company.features}
            company={{
              name: props.company.name,
              logoDataUrl: props.company.logo_data_url || '',
              address: props.company.address || 'Plot 101, Demo Industrial Park, Ahmedabad, Gujarat - 382415',
              factoryAddress: props.company.factory_address || '',
              taxId: props.company.gstin || '24AAACD0000A1Z5',
              registrationId: props.company.pan || 'AAACD0000A',
              state: props.company.state || (props.company.country === 'IN' ? 'Gujarat, Code : 24' : props.company.country),
              phone: props.company.phone || '+91 90000 00001',
              email: props.company.email || 'billing@demoerp.example',
              msmeNo: props.company.msme_no || '',
              cinNo: props.company.cin_no || '',
              bankName: props.company.bank_name,
              bankBranch: props.company.bank_branch,
              bankAccountName: props.company.bank_account_name,
              bankAccountNo: props.company.bank_account_no,
              bankIfsc: props.company.bank_ifsc,
              upiId: props.company.upi_id,
            }}
            supplier={(() => {
              const sObj = suppliers.find((s) => s.id === printBill.party_id || s.name === printBill.party);
              const cleanAddr = String(sObj?.address || '').replace(/,\s*,+/g, ', ').replace(/\s+/g, ' ').replace(/[\s,]+$/, '').trim();
              const cityRaw = String(sObj?.city || '').replace(/,\s*,+/g, ', ').replace(/\s+/g, ' ').replace(/[\s,]+$/, '').trim();
              const pinRaw = String(sObj?.postal_code || '').trim();
              const includeCity = cityRaw && !cleanAddr.toLowerCase().includes(cityRaw.toLowerCase());
              const cityPin = [includeCity ? cityRaw : '', pinRaw].filter(Boolean).join(' - ');
              const fullAddr = [cleanAddr, cityPin].filter(Boolean).join(includeCity ? ', ' : (pinRaw ? ' - ' : '')).replace(/,\s*,+/g, ', ');
              return {
                name: printBill.party || 'Supplier',
                taxId: printBill.party_tax_id || sObj?.tax_id,
                address: fullAddr || sObj?.address,
                state: sObj?.state,
                phone: sObj?.phone,
              };
            })()}
            billNumber={printBill.number}
            billDate={printBill.date}
            dueDate={printBill.metadata?.due_date}
            currency={props.company.currency}
            taxRate={Number(printBill.metadata?.tax_rate || 18)}
            taxType={String(printBill.metadata?.tax_type || 'CGST_SGST')}
            approvalStatus={printBill.status}
            lines={(printBill.metadata?.line_items || [{
              item_name: printBill.narration, quantity: 1, unit: 'Lot', unit_cost: printBill.base, line_total: printBill.base,
            }]).map((li: any) => {
              const itObj = items.find((it) => it.id === li.item_id || it.sku === li.sku);
              const rawHsn = String(li.hsn_code || '').trim();
              const masterHsn = String(itObj?.hsn_code || '').trim();
              const bestHsn = masterHsn.length > rawHsn.length ? masterHsn : (rawHsn || masterHsn || '-');
              return {
                description: li.item_name || printBill.narration,
                hsnCode: bestHsn,
                lotNumber: li.lot_number,
                batchSpecs: li.batch_specs,
                quantity: Number(li.quantity || 1),
                unit: li.unit || itObj?.unit || '',
                unitPrice: Number(li.unit_cost || printBill.base || 0),
                discountPct: Number(li.discount_percentage || 0),
                lineTotal: Number(li.line_total || printBill.base || 0),
              };
            })}
            baseAmount={Number(printBill.base || 0)}
            taxAmount={Number(printBill.tax || 0)}
            grandTotal={Number(printBill.gross || 0)}
            status={printBill.payment_status === 'PAID' ? 'PAID' : 'UNPAID'}
          />
        </div>
      )}
    </div>
  );
}

/* ============================================================================
   3. CREDIT & DEBIT NOTES (RETURNS) PANEL
   ============================================================================ */
export function ReturnsPanel(props: PanelProps) {
  const fmt = new Intl.NumberFormat(props.company.currency === 'INR' ? 'en-IN' : undefined, {
    style: 'currency', currency: props.company.currency, minimumFractionDigits: 2,
  });
  const defaultCC = props.staffLocked ? (props.company.default_cost_centre || 'HO') : (props.costCentre === 'ALL' ? 'TRADING' : props.costCentre);
  const canApprove = ['ADMIN', 'OWNER', 'ACCOUNTANT', 'CA', 'MANAGER', 'GM', 'CEO'].includes(props.company.role || '');

  const [parties, setParties] = useState<Party[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [lots, setLots] = useState<Lot[]>([]);
  const [returns, setReturns] = useState<VoucherRow[]>([]);
  const [showModal, setShowModal] = useState(false);
  const [printNote, setPrintNote] = useState<VoucherRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [idemKey, setIdemKey] = useState(() => newIdemKey());

  const [form, setForm] = useState({
    return_kind: 'CUSTOMER' as 'CUSTOMER' | 'SUPPLIER',
    date: today(), cost_centre: defaultCC, party_id: '', item_id: '', unit_price: '',
    tax_rate: '18', tax_type: 'CGST_SGST', narration: '',
  });
  const [selectedLots, setSelectedLots] = useState<Record<number, string>>({});

  const refresh = async () => {
    const [pRows, iRows, lRows, vRows] = await Promise.all([
      request<Party[]>(`/companies/${props.company.id}/parties/`),
      request<Item[]>(`/companies/${props.company.id}/items/`),
      request<Lot[]>(`/companies/${props.company.id}/lots/`),
      request<VoucherRow[]>(`/companies/${props.company.id}/vouchers/`),
    ]);
    setParties(pRows);
    setItems(iRows);
    setLots(lRows);
    setReturns(vRows.filter((v) => v.type === 'RET'));
  };

  useEffect(() => {
    void refresh().catch((r: unknown) => setError(r instanceof Error ? r.message : 'Could not load returns.'));
  }, [props.company.id]);

  const partyOptions = parties.filter((p) => p.party_type === form.return_kind);
  const itemObj = items.find((i) => String(i.id) === form.item_id);
  const itemLots = lots.filter((l) => l.item_id === itemObj?.id);
  const pickedLots = itemLots.filter((l) => Number(selectedLots[l.id] || 0) > 0);
  const qty = pickedLots.reduce((s, l) => s + Number(selectedLots[l.id]), 0);
  const baseAmt = Math.round(qty * Number(form.unit_price || 0) * 100) / 100;
  const taxAmt = Math.round(baseAmt * Number(form.tax_rate || 0)) / 100;
  const grossAmt = Math.round((baseAmt + taxAmt) * 100) / 100;

  const submitReturn = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (!form.party_id || !itemObj || qty <= 0 || Number(form.unit_price) <= 0) {
        throw new Error('Select a party, item, unit price, and exact lot quantities.');
      }
      const isCust = form.return_kind === 'CUSTOMER';
      if (!isCust) {
        const over = pickedLots.find((l) => Number(selectedLots[l.id]) > Number(l.available_quantity));
        if (over) throw new Error(`Return qty from ${over.lot_number} exceeds available stock (${over.available_quantity}).`);
      }
      const cogs = Math.round(pickedLots.reduce((s, l) => s + Number(selectedLots[l.id]) * Number(l.unit_cost), 0) * 100) / 100;
      const glLines: { account_code: string; debit: string; credit: string; description: string }[] = isCust
        ? [
            { account_code: '4100', debit: baseAmt.toFixed(2), credit: '0', description: 'Sales return' },
            { account_code: '1100', debit: '0', credit: grossAmt.toFixed(2), description: 'Customer credit note' },
            ...buildTaxLines(props.company, form.tax_type, taxAmt, true, false),
            ...(cogs > 0 ? [
              { account_code: '1200', debit: cogs.toFixed(2), credit: '0', description: 'Returned inventory' },
              { account_code: '5300', debit: '0', credit: cogs.toFixed(2), description: 'Reverse COGS' },
            ] : []),
          ]
        : [
            { account_code: '2100', debit: grossAmt.toFixed(2), credit: '0', description: 'Supplier debit note' },
            { account_code: '1200', debit: '0', credit: baseAmt.toFixed(2), description: 'Return stock to supplier' },
            ...buildTaxLines(props.company, form.tax_type, taxAmt, false, true),
          ];

      const res = await request<{ number: string }>(`/companies/${props.company.id}/vouchers/`, {
        method: 'POST',
        headers: { 'Idempotency-Key': idemKey },
        body: JSON.stringify({
          voucher_type: 'RET',
          date: form.date,
          cost_centre: props.staffLocked ? props.company.default_cost_centre : form.cost_centre,
          party_id: Number(form.party_id),
          narration: form.narration.trim() || `${isCust ? 'Credit Note' : 'Debit Note'}: ${itemObj.name} (${qty} ${itemObj.unit})`,
          lines: glLines,
          gross_amount: grossAmt.toFixed(2),
          base_amount: baseAmt.toFixed(2),
          tax_amount: taxAmt.toFixed(2),
          lot_allocations: pickedLots.map((l) => ({ lot_id: l.id, quantity: selectedLots[l.id], direction: isCust ? 'IN' : 'OUT' })),
          metadata: {
            item_id: itemObj.id, quantity: qty.toFixed(3), stock_direction: isCust ? 'IN' : 'OUT',
            return_kind: form.return_kind,
            line_items: [{ item_id: itemObj.id, item_name: itemObj.name, unit: itemObj.unit, quantity: qty.toFixed(3), unit_price: form.unit_price, line_total: baseAmt.toFixed(2) }],
          },
        }),
      });
      setIdemKey(newIdemKey());
      setShowModal(false);
      setSelectedLots({});
      await refresh();
      await props.onRefresh();
      props.onMessage(`Saved ${res.number} return draft; lot & GL balances update upon approval.`);
    } catch (r) {
      setError(r instanceof Error ? r.message : 'Could not save return note.');
    } finally { setBusy(false); }
  };

  const approveOrReject = async (id: number, action: 'approve' | 'reject') => {
    setBusy(true);
    try {
      const res = await request<{ number: string }>(`/vouchers/${id}/${action}/`, { method: 'POST' });
      await refresh();
      await props.onRefresh();
      props.onMessage(`${action === 'approve' ? 'Posted' : 'Rejected'} ${res.number}.`);
    } catch (r) {
      setError(r instanceof Error ? r.message : `Could not ${action} return note.`);
    } finally { setBusy(false); }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h3>Credit Notes (Sales Return) &amp; Debit Notes (Purchase Return)</h3>
            <p>Restores exact FIFO lot quantities on Sales Return or deducts lot qty on Purchase Return after approval.</p>
          </div>
          <div className="button-row">
            <button type="button" className="button primary" onClick={() => { setError(''); setForm({ ...form, return_kind: 'CUSTOMER', party_id: '' }); setShowModal(true); }}>
              <Plus size={15} /> + New Credit / Debit Note
            </button>
          </div>
        </div>

        {error && <div className="error-box">{error}</div>}
        {returns.length === 0 ? <div className="empty-state"><span>No Credit or Debit Notes created yet.</span></div> : (
          <div className="table-scroll">
            <table>
              <thead><tr><th>Note #</th><th>Date</th><th>Kind</th><th>Party</th><th>Cost Centre</th><th>Base</th><th>Tax</th><th>Total</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {returns.map((r) => (
                  <tr key={r.id}>
                    <td className="mono">{r.number}</td>
                    <td>{r.date}</td>
                    <td>{r.metadata?.return_kind === 'SUPPLIER' ? 'Debit Note (Pur. Return)' : 'Credit Note (Sales Return)'}</td>
                    <td>{r.party || '—'}</td>
                    <td>{r.cost_centre}</td>
                    <td>{fmt.format(Number(r.base || 0))}</td>
                    <td>{fmt.format(Number(r.tax || 0))}</td>
                    <td><strong>{fmt.format(Number(r.gross || 0))}</strong></td>
                    <td><span className={`status ${r.status.toLowerCase()}`}>{r.status}</span></td>
                    <td>
                      <div className="button-row">
                        <button type="button" className="button secondary small-button" onClick={() => setPrintNote(r)}><Printer size={12} /> Print</button>
                        {canApprove && r.status === 'DRAFT' && (
                          <>
                            <button type="button" className="button primary small-button" disabled={busy} onClick={() => void approveOrReject(r.id, 'approve')}>Approve</button>
                            <button type="button" className="button danger small-button" disabled={busy} onClick={() => void approveOrReject(r.id, 'reject')}>Reject</button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {showModal && (
        <div className="modal-backdrop">
          <section className="modal-card" style={{ width: '860px', maxWidth: '96vw', maxHeight: '92vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <h3>New Credit / Debit Note</h3>
              <button type="button" className="button secondary small-button" onClick={() => setShowModal(false)}><X size={15} /></button>
            </div>
            {error && <div className="error-box">{error}</div>}
            <form className="form-grid" onSubmit={(e) => void submitReturn(e)}>
              <label>Return Type *
                <select value={form.return_kind} onChange={(e) => { setForm({ ...form, return_kind: e.target.value as any, party_id: '' }); setSelectedLots({}); }}>
                  <option value="CUSTOMER">Credit Note — Customer Return (Stock In)</option>
                  <option value="SUPPLIER">Debit Note — Supplier Return (Stock Out)</option>
                </select>
              </label>
              <label>{form.return_kind === 'CUSTOMER' ? 'Customer *' : 'Supplier *'}
                <select required value={form.party_id} onChange={(e) => setForm({ ...form, party_id: e.target.value })}>
                  <option value="">Select {form.return_kind === 'CUSTOMER' ? 'customer' : 'supplier'}</option>
                  {partyOptions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
              <label>Cost Centre *
                <select disabled={props.staffLocked} value={form.cost_centre} onChange={(e) => setForm({ ...form, cost_centre: e.target.value })}>
                  {props.costCentres.map((c) => <option key={c.code} value={c.code}>{c.name} ({c.code})</option>)}
                </select>
              </label>
              <label>Date *<input type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>
              <label>Stock Item *
                <select required value={form.item_id} onChange={(e) => { setForm({ ...form, item_id: e.target.value }); setSelectedLots({}); }}>
                  <option value="">Select item</option>
                  {items.map((it) => <option key={it.id} value={it.id}>{it.sku} · {it.name}</option>)}
                </select>
              </label>
              <label>Unit Return Rate *<input type="number" min="0.01" step="0.01" required value={form.unit_price} onChange={(e) => setForm({ ...form, unit_price: e.target.value })} /></label>
              <label>Tax / GST %
                <select value={form.tax_rate} onChange={(e) => setForm({ ...form, tax_rate: e.target.value })}>
                  {GST_SLABS.map((s) => <option key={s} value={s}>{s}%</option>)}
                </select>
              </label>
              {props.company.tax_regime === 'GST' && (
                <label>GST Type
                  <select value={form.tax_type} onChange={(e) => setForm({ ...form, tax_type: e.target.value })}>
                    <option value="CGST_SGST">CGST + SGST</option>
                    <option value="IGST">IGST</option>
                  </select>
                </label>
              )}
              {itemObj && (
                <div className="table-scroll form-wide">
                  <table>
                    <thead><tr><th>Lot No.</th><th>Received</th><th>Available Qty</th><th>Unit Cost</th><th>Pick Exact Qty</th></tr></thead>
                    <tbody>
                      {itemLots.map((lt) => (
                        <tr key={lt.id}>
                          <td className="mono">{lt.lot_number}</td><td>{lt.received_date}</td>
                          <td>{lt.available_quantity} {lt.unit}</td><td>{lt.unit_cost}</td>
                          <td><input type="number" min="0" step="0.001" max={form.return_kind === 'SUPPLIER' ? lt.available_quantity : undefined} value={selectedLots[lt.id] || ''} onChange={(e) => setSelectedLots({ ...selectedLots, [lt.id]: e.target.value })} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <label className="form-wide">Reason / Remarks<input value={form.narration} onChange={(e) => setForm({ ...form, narration: e.target.value })} /></label>
              <div className="dialog-actions form-wide">
                <span>Qty: {qty.toFixed(3)} · Note Total: <strong>{fmt.format(grossAmt)}</strong></span>
                <div className="button-row">
                  <button type="button" className="button secondary" onClick={() => setShowModal(false)}>Cancel</button>
                  <button type="submit" className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save TMP-RET Draft'}</button>
                </div>
              </div>
            </form>
          </section>
        </div>
      )}

      {printNote && (
        <div className="print-preview">
          <button className="button secondary" onClick={() => setPrintNote(null)}>Close note preview</button>
          <ReturnNotePrint
            company={{ name: props.company.name }}
            party={{ name: printNote.party || 'Party', taxId: printNote.party_tax_id }}
            noteType={printNote.metadata?.return_kind === 'SUPPLIER' ? 'DEBIT' : 'CREDIT'}
            noteNumber={printNote.number}
            noteDate={printNote.date}
            currency={props.company.currency}
            lines={(printNote.metadata?.line_items || [{
              item_name: printNote.narration, quantity: 1, unit_price: printNote.base, line_total: printNote.base,
            }]).map((li) => ({
              description: li.item_name || printNote.narration,
              quantity: Number(li.quantity || 1),
              unit: li.unit || '',
              unitPrice: Number(li.unit_price || printNote.base || 0),
              taxAmount: Number(printNote.tax || 0),
              lineTotal: Number(printNote.gross || 0),
            }))}
            baseAmount={Number(printNote.base || 0)}
            taxAmount={Number(printNote.tax || 0)}
            grandTotal={Number(printNote.gross || 0)}
            reason={printNote.narration}
          />
        </div>
      )}
    </div>
  );
}

/* ============================================================================
   4. PAYMENTS & BANK RECONCILIATION PANEL (Module 11)
   ============================================================================ */
type RecoRow = { id: number; number: string; date: string; party: string; amount: string; bank_account: string; utr_or_cheque: string; cleared_date: string; status: string };

export function PaymentsPanel(props: PanelProps) {
  const fmt = new Intl.NumberFormat(props.company.currency === 'INR' ? 'en-IN' : undefined, {
    style: 'currency', currency: props.company.currency, minimumFractionDigits: 2,
  });
  const defaultCC = props.staffLocked ? (props.company.default_cost_centre || 'HO') : (props.costCentre === 'ALL' ? 'HO' : props.costCentre);
  const canApprove = ['ADMIN', 'OWNER', 'ACCOUNTANT', 'CA', 'MANAGER', 'GM', 'CEO'].includes(props.company.role || '');

  const [parties, setParties] = useState<Party[]>([]);
  const [vouchers, setVouchers] = useState<VoucherRow[]>([]);
  const [recos, setRecos] = useState<RecoRow[]>([]);
  const [showPayModal, setShowPayModal] = useState(false);
  const [showRecoModal, setShowRecoModal] = useState(false);
  const [printPay, setPrintPay] = useState<VoucherRow | null>(null);
  const [payTab, setPayTab] = useState<'entries' | 'allocations' | 'reco' | 'statement'>('entries');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [idemKey, setIdemKey] = useState(() => newIdemKey());

  const defaultBankCode = props.company.accounts.find((a) => a.is_cash_or_bank && a.code !== '1010' && !a.is_restricted)?.code
    || props.company.accounts.find((a) => a.is_cash_or_bank)?.code
    || '1010';
  const [form, setForm] = useState({
    transaction: 'REC' as 'REC' | 'PAY', date: today(), cost_centre: defaultCC,
    party_id: '', account_code: defaultBankCode, ref_voucher: '', amount: '',
    utr_or_cheque: '', cleared_date: '', narration: '',
  });
  const [recoForm, setRecoForm] = useState({ voucher_id: '', bank_account: defaultBankCode, utr_or_cheque: '', cleared_date: today() });

  const refresh = async () => {
    const [pRows, vRows, rRows] = await Promise.all([
      request<Party[]>(`/companies/${props.company.id}/parties/`),
      request<VoucherRow[]>(`/companies/${props.company.id}/vouchers/`),
      request<RecoRow[]>(`/companies/${props.company.id}/bank-reconciliation/`),
    ]);
    setParties(pRows);
    setVouchers(vRows);
    setRecos(rRows);
  };

  useEffect(() => {
    void refresh().catch((r: unknown) => setError(r instanceof Error ? r.message : 'Could not load payments.'));
  }, [props.company.id]);

  const payVouchers = vouchers.filter((v) => ['PAY', 'REC'].includes(v.type));
  const openRefs = vouchers.filter((v) => v.status === 'POSTED' && (form.transaction === 'REC' ? v.type === 'SAL' : v.type === 'PUR'));
  const postedForReco = payVouchers.filter((v) => v.status === 'POSTED');

  const submitPayment = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const amt = Number(form.amount || 0);
      if (!form.party_id || amt <= 0) throw new Error('Select a party and positive amount.');
      const isRec = form.transaction === 'REC';
      const lines = isRec
        ? [
            { account_code: form.account_code, debit: amt.toFixed(2), credit: '0', description: 'Customer receipt' },
            { account_code: '1100', debit: '0', credit: amt.toFixed(2), description: 'Receivable settled' },
          ]
        : [
            { account_code: '2100', debit: amt.toFixed(2), credit: '0', description: 'Supplier payment' },
            { account_code: form.account_code, debit: '0', credit: amt.toFixed(2), description: 'Bank / Cash paid' },
          ];
      const res = await request<{ number: string }>(`/companies/${props.company.id}/vouchers/`, {
        method: 'POST',
        headers: { 'Idempotency-Key': idemKey },
        body: JSON.stringify({
          voucher_type: form.transaction,
          date: form.date,
          cost_centre: props.staffLocked ? props.company.default_cost_centre : form.cost_centre,
          party_id: Number(form.party_id),
          narration: form.narration.trim() || `${isRec ? 'Customer Receipt' : 'Supplier Payment'}${form.ref_voucher ? ` against ${form.ref_voucher}` : ''}`,
          lines,
          gross_amount: amt.toFixed(2),
          base_amount: amt.toFixed(2),
          payment_status: 'UNPAID',
          utr_or_cheque: form.utr_or_cheque.trim(),
          cleared_date: form.cleared_date || null,
          metadata: { payment_mode: form.account_code === '1010' ? 'CASH' : 'BANK', ref_voucher: form.ref_voucher },
        }),
      });
      setIdemKey(newIdemKey());
      setShowPayModal(false);
      setForm({ ...form, amount: '', utr_or_cheque: '', narration: '', ref_voucher: '' });
      await refresh();
      await props.onRefresh();
      props.onMessage(`Saved ${res.number} payment draft (pending Checker approval).`);
    } catch (r) {
      setError(r instanceof Error ? r.message : 'Could not save payment.');
    } finally { setBusy(false); }
  };

  const submitReco = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await request(`/companies/${props.company.id}/bank-reconciliation/`, {
        method: 'POST',
        body: JSON.stringify({ ...recoForm, voucher_id: Number(recoForm.voucher_id), cleared_date: recoForm.cleared_date || null }),
      });
      setShowRecoModal(false);
      setRecoForm({ voucher_id: '', bank_account: '1000', utr_or_cheque: '', cleared_date: today() });
      await refresh();
      await props.onRefresh();
      props.onMessage('Bank reconciliation saved (UTR / Cleared Date recorded).');
    } catch (r) {
      setError(r instanceof Error ? r.message : 'Could not save reconciliation.');
    } finally { setBusy(false); }
  };

  const approveOrReject = async (id: number, action: 'approve' | 'reject') => {
    setBusy(true);
    try {
      const res = await request<{ number: string }>(`/vouchers/${id}/${action}/`, { method: 'POST' });
      await refresh();
      await props.onRefresh();
      props.onMessage(`${action === 'approve' ? 'Posted' : 'Rejected'} ${res.number}.`);
    } catch (r) {
      setError(r instanceof Error ? r.message : `Could not ${action} payment.`);
    } finally { setBusy(false); }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          {([
            ['entries', `Payment Entries (${payVouchers.length})`, '#0284c7', '#e0f2fe', '#0369a1'],
            ['allocations', 'Bill-by-Bill Allocation', '#7c3aed', '#ede9fe', '#6d28d9'],
            ['reco', `Bank Reconciliation (${recos.length})`, '#d97706', '#fef3c7', '#b45309'],
            ['statement', 'Bank Statement (Monthly / Yearly)', '#059669', '#d1fae5', '#047857'],
          ] as const).map(([key, label, activeBg, softBg, softText]) => {
            const isActive = payTab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setPayTab(key)}
                style={{
                  padding: '10px 16px',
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
        <div className="button-row">
          <button type="button" className="button secondary" onClick={() => { setError(''); setShowRecoModal(true); }}>
            <Landmark size={15} /> Reconcile Bank / UTR
          </button>
          <button type="button" className="button primary" onClick={() => { setError(''); setShowPayModal(true); }}>
            <Plus size={15} /> + Make / Receive Payment
          </button>
        </div>
      </div>

      {error && <div className="error-box">{error}</div>}

      {payTab === 'entries' && (
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h3>Customer Receipts, Supplier Payments &amp; Bank Transfers</h3>
            <p>All posted and draft receipts, vendor payments &amp; contra bank transfers in one compact scrollable view.</p>
          </div>
          <span className="count-chip">{payVouchers.length} entries</span>
        </div>

        {payVouchers.length === 0 ? <div className="empty-state"><span>No payment or receipt entries yet.</span></div> : (
          <div className="table-scroll" style={{ maxHeight: '540px', overflowY: 'auto' }}>
            <table>
              <thead><tr><th>Voucher #</th><th>Date</th><th>Type</th><th>Party</th><th>Mode</th><th>UTR / Cheque</th><th>Amount</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {payVouchers.map((v) => (
                  <tr key={v.id}>
                    <td className="mono">{v.number}</td><td>{v.date}</td>
                    <td>{v.type === 'REC' ? 'Receipt (In)' : (v.number.includes('CWD') || (v.metadata as any)?.is_contra) ? 'Contra (Bank Transfer)' : 'Payment (Out)'}</td>
                    <td>{v.party || '—'}</td>
                    <td>{v.metadata?.payment_mode || 'BANK'}</td>
                    <td className="mono">{v.utr_or_cheque || '—'}</td>
                    <td style={{ fontWeight: 700, color: v.type === 'REC' ? '#15803d' : '#dc2626' }}>{fmt.format(Number(v.gross || 0))}</td>
                    <td><span className={`status ${v.status.toLowerCase()}`}>{v.status}</span></td>
                    <td>
                      <div className="button-row">
                        <button type="button" className="button secondary small-button" onClick={() => setPrintPay(v)}><Printer size={12} /> Print</button>
                        {canApprove && v.status === 'DRAFT' && !(v.metadata as Record<string, unknown> | undefined)?._is_proforma_table && (
                          <>
                            <button type="button" className="button primary small-button" disabled={busy} onClick={() => void approveOrReject(v.id, 'approve')}>Approve</button>
                            <button type="button" className="button danger small-button" disabled={busy} onClick={() => void approveOrReject(v.id, 'reject')}>Reject</button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      )}

      {payTab === 'reco' && (
      <section className="panel">
        <div className="panel-heading"><div><h3>Bank Reconciliation Register ({recos.length})</h3><p>UTR / Cheque matching and cleared dates on posted bank vouchers.</p></div></div>
        {recos.length === 0 ? <div className="empty-state"><span>No bank reconciliations recorded yet.</span></div> : (
          <div className="table-scroll" style={{ maxHeight: '540px', overflowY: 'auto' }}>
            <table>
              <thead><tr><th>Date</th><th>Voucher</th><th>Party</th><th>Bank A/C</th><th>UTR / Cheque</th><th>Cleared Date</th><th>Amount</th><th>Status</th></tr></thead>
              <tbody>
                {recos.map((r) => (
                  <tr key={r.id}>
                    <td>{r.date}</td><td className="mono">{r.number}</td><td>{r.party || '—'}</td>
                    <td>{r.bank_account}</td><td className="mono">{r.utr_or_cheque}</td>
                    <td>{r.cleared_date || 'Pending'}</td><td><strong>{fmt.format(Number(r.amount || 0))}</strong></td>
                    <td><span className={`status ${r.status.toLowerCase()}`}>{r.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      )}

      {showPayModal && (
        <div className="modal-backdrop">
          <section className="modal-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <h3>Make / Receive Payment</h3>
              <button type="button" className="button secondary small-button" onClick={() => setShowPayModal(false)}><X size={15} /></button>
            </div>
            <form className="form-grid" onSubmit={(e) => void submitPayment(e)}>
              <label>Payment Type *
                <select value={form.transaction} onChange={(e) => setForm({ ...form, transaction: e.target.value as any, party_id: '', ref_voucher: '' })}>
                  <option value="REC">Receive Payment (From Customer)</option>
                  <option value="PAY">Pay Vendor (To Supplier)</option>
                </select>
              </label>
              <label>Cost Centre *
                <select disabled={props.staffLocked} value={form.cost_centre} onChange={(e) => setForm({ ...form, cost_centre: e.target.value })}>
                  {props.costCentres.map((c) => <option key={c.code} value={c.code}>{c.name} ({c.code})</option>)}
                </select>
              </label>
              <label>{form.transaction === 'REC' ? 'Customer *' : 'Supplier *'}
                <select required value={form.party_id} onChange={(e) => setForm({ ...form, party_id: e.target.value })}>
                  <option value="">Select party</option>
                  {parties.filter((p) => p.party_type === (form.transaction === 'REC' ? 'CUSTOMER' : 'SUPPLIER')).map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </label>
              <label>Against Posted Invoice / Bill
                <select
                  value={form.ref_voucher}
                  onChange={(e) => {
                    const num = e.target.value;
                    const inv = openRefs.find((r) => r.number === num);
                    setForm({
                      ...form, ref_voucher: num,
                      party_id: inv?.party_id ? String(inv.party_id) : form.party_id,
                      amount: inv ? String(inv.gross) : form.amount,
                    });
                  }}
                >
                  <option value="">Direct / On-Account Payment</option>
                  {openRefs.filter((r) => !form.party_id || String(r.party_id) === form.party_id).map((r) => (
                    <option key={r.id} value={r.number}>{r.number} · {r.party} ({fmt.format(Number(r.gross))})</option>
                  ))}
                </select>
              </label>
              <label>Bank / Cash Account *
                <select value={form.account_code} onChange={(e) => setForm({ ...form, account_code: e.target.value })}>
                  {props.company.accounts.filter((a) => a.is_cash_or_bank || ['1000', '1010'].includes(a.code)).map((a) => (
                    <option key={a.code} value={a.code}>{a.code} · {a.name}</option>
                  ))}
                </select>
              </label>
              <label>Date *<input type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>
              <label>Amount ({props.company.currency}) *<input type="number" min="0.01" step="0.01" required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></label>
              <label>UTR / Cheque No<input value={form.utr_or_cheque} onChange={(e) => setForm({ ...form, utr_or_cheque: e.target.value })} placeholder="Optional UTR / Chq" /></label>
              <label className="form-wide">Narration<input value={form.narration} onChange={(e) => setForm({ ...form, narration: e.target.value })} /></label>
              <div className="dialog-actions form-wide">
                <button type="button" className="button secondary" onClick={() => setShowPayModal(false)}>Cancel</button>
                <button type="submit" className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save Draft'}</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {showRecoModal && (
        <div className="modal-backdrop">
          <section className="modal-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <h3>Reconcile Posted Bank Transaction</h3>
              <button type="button" className="button secondary small-button" onClick={() => setShowRecoModal(false)}><X size={15} /></button>
            </div>
            <form className="form-grid" onSubmit={(e) => void submitReco(e)}>
              <label className="form-wide">Posted Payment / Receipt *
                <select required value={recoForm.voucher_id} onChange={(e) => setRecoForm({ ...recoForm, voucher_id: e.target.value })}>
                  <option value="">Select posted voucher</option>
                  {postedForReco.map((v) => <option key={v.id} value={v.id}>{v.number} · {v.date} · {v.party} · {fmt.format(Number(v.gross))}</option>)}
                </select>
              </label>
              <label>Bank Account *
                <select value={recoForm.bank_account} onChange={(e) => setRecoForm({ ...recoForm, bank_account: e.target.value })}>
                  {props.company.accounts.filter((a) => a.is_cash_or_bank || ['1000', '1010'].includes(a.code)).map((a) => (
                    <option key={a.code} value={a.code}>{a.code} · {a.name}</option>
                  ))}
                </select>
              </label>
              <label>UTR / Cheque No *<input required value={recoForm.utr_or_cheque} onChange={(e) => setRecoForm({ ...recoForm, utr_or_cheque: e.target.value })} placeholder="e.g. UTR-998877" /></label>
              <label>Cleared Date<input type="date" value={recoForm.cleared_date} onChange={(e) => setRecoForm({ ...recoForm, cleared_date: e.target.value })} /></label>
              <div className="dialog-actions form-wide">
                <button type="button" className="button secondary" onClick={() => setShowRecoModal(false)}>Cancel</button>
                <button type="submit" className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Mark Reconciled'}</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {payTab === 'allocations' && (
        <PaymentAllocationPanel
          company={props.company}
          onMessage={props.onMessage}
          onRefresh={async () => { await Promise.all([refresh(), props.onRefresh()]); }}
          refreshKey={vouchers.length}
        />
      )}

      {payTab === 'statement' && (
        <BankStatementPanel company={props.company} />
      )}

      {printPay && (
        <div className="print-preview">
          <button className="button secondary" onClick={() => setPrintPay(null)}>Close voucher preview</button>
          <PaymentVoucherPrint
            company={{ name: props.company.name }}
            voucherNumber={printPay.number}
            date={printPay.date}
            voucherTitle={printPay.type === 'REC' ? 'CUSTOMER RECEIPT VOUCHER' : 'SUPPLIER PAYMENT VOUCHER'}
            partyName={printPay.party || 'Party'}
            costCentre={printPay.cost_centre}
            paymentMode={printPay.metadata?.payment_mode || 'BANK'}
            currency={props.company.currency}
            amountValue={Number(printPay.gross || 0)}
            narration={printPay.narration}
            utrOrCheque={printPay.utr_or_cheque}
            clearedDate={printPay.cleared_date || undefined}
          />
        </div>
      )}
    </div>
  );
}

/* ============================================================================
   5. GST / HST TAX COMPLIANCE & RETURNS PANEL (Module 15)
   ============================================================================ */
export function TaxCompliancePanel({ company, costCentre }: { company: CompanyDetails; costCentre: string }) {
  const isGst = company.tax_regime === 'GST';
  const fmt = new Intl.NumberFormat(company.currency === 'INR' ? 'en-IN' : undefined, {
    style: 'currency', currency: company.currency, minimumFractionDigits: 2,
  });
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [selectedMonth, setSelectedMonth] = useState('ALL');
  const [subTab, setSubTab] = useState<'summary' | 'gstr1' | 'hsn' | 'gstr2b' | 'register'>('summary');
  const [data, setData] = useState<any>(null);
  const [retData, setRetData] = useState<any>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const params = new URLSearchParams({ view: 'tax' });
    const rParams = new URLSearchParams();
    if (costCentre !== 'ALL') { params.set('cost_centre', costCentre); rParams.set('cost_centre', costCentre); }
    if (from) { params.set('from', from); rParams.set('from', from); }
    if (to) { params.set('to', to); rParams.set('to', to); }
    setError('');
    void Promise.all([
      request(`/companies/${company.id}/reports/?${params.toString()}`),
      request(`/companies/${company.id}/tax-returns/?${rParams.toString()}`),
    ])
      .then(([glRes, trRes]) => { setData(glRes); setRetData(trRes); })
      .catch((r: unknown) => setError(r instanceof Error ? r.message : 'Could not load tax report.'));
  }, [company.id, costCentre, from, to]);

  if (error) return <section className="panel"><div className="error-box">{error}</div></section>;

  const monthly: any[] = data?.monthly_tax || [];
  const activeMonths = selectedMonth === 'ALL' ? monthly : monthly.filter((m) => m.month === selectedMonth);
  const register: any[] = (data?.tax_register || []).filter((r: any) => selectedMonth === 'ALL' || String(r.date).startsWith(selectedMonth));

  const filterByMonth = (arr: any[]) => arr.filter((r) => selectedMonth === 'ALL' || String(r.date || '').startsWith(selectedMonth));
  const b2bSales: any[] = filterByMonth(retData?.b2b_sales || []);
  const b2cSales: any[] = filterByMonth(retData?.b2c_sales || []);
  const itcPurchases: any[] = filterByMonth(retData?.itc_purchases || []);
  const hsnSummary: any[] = retData?.hsn_summary || [];
  const sumR = retData?.summary || {};

  const sumKey = (k: string) => activeMonths.reduce((s, r) => s + Number(r[k] || 0), 0);
  const outTax = monthly.length ? sumKey('output_tax') : Number(sumR.out_total_tax || data?.tax_summary?.output_tax || 0);
  const inTax = monthly.length ? sumKey('input_itc') : Number(sumR.in_total_tax || data?.tax_summary?.input_itc || 0);
  const netPayable = Math.max(0, outTax - inTax);
  const itcCf = Math.max(0, inTax - outTax);

  const safeCsvCell = (v: unknown) => {
    const s = String(v ?? '');
    const guarded = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return `"${guarded.replace(/"/g, '""')}"`;
  };
  const exportCurrentCsv = () => {
    const rows = subTab === 'gstr1' ? [...b2bSales.map((r) => ({ bucket: 'B2B', ...r })), ...b2cSales.map((r) => ({ bucket: 'B2C', ...r }))]
      : subTab === 'hsn' ? hsnSummary
        : subTab === 'gstr2b' ? itcPurchases
          : subTab === 'summary' ? activeMonths
            : register;
    if (!rows.length) return;
    const keys = Object.keys(rows[0]);
    const csv = [keys.join(','), ...rows.map((r) => keys.map((k) => safeCsvCell(r[k])).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `UnitBiz_${subTab.toUpperCase()}_${company.code || company.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const printActiveReport = () => {
    const win = window.open('', '_blank', 'width=1024,height=800');
    if (!win) return;
    const periodLabel = `${from || 'Start'} to ${to || 'Today'}${selectedMonth !== 'ALL' ? ` (Month: ${selectedMonth})` : ''}`;
    let title = isGst ? 'GSTR-3B Monthly Summary' : 'Tax Return Summary (VAT / HST / Sales Tax)';
    let head = '';
    let body = '';
    if (subTab === 'summary') {
      head = '<th>Month</th><th>Out CGST</th><th>Out SGST</th><th>Out IGST/Other</th><th>Total Output</th><th>Input ITC</th><th>Net Payable</th><th>ITC C/F</th>';
      body = activeMonths.map((m) => `<tr><td>${esc(m.month)}</td><td class="num">${esc(fmt.format(Number(m.output_cgst)))}</td><td class="num">${esc(fmt.format(Number(m.output_sgst)))}</td><td class="num">${esc(fmt.format(Number(m.output_igst) + Number(m.output_hst)))}</td><td class="num"><b>${esc(fmt.format(Number(m.output_tax)))}</b></td><td class="num">${esc(fmt.format(Number(m.input_itc)))}</td><td class="num"><b>${esc(fmt.format(Number(m.net_payable)))}</b></td><td class="num">${esc(fmt.format(Number(m.itc_carry_forward)))}</td></tr>`).join('');
    } else if (subTab === 'gstr1') {
      title = isGst ? 'GSTR-1 Sales Return (B2B / B2C)' : 'Sales Tax Register (B2B / B2C)';
      const combined = [...b2bSales.map((r) => ({ ...r, bucket: 'B2B' })), ...b2cSales.map((r) => ({ ...r, bucket: 'B2C' }))];
      head = '<th>Cat</th><th>Date</th><th>Invoice #</th><th>Customer</th><th>Tax ID</th><th>Taxable</th><th>Tax</th><th>Total</th>';
      body = combined.map((r) => `<tr><td>${esc(r.bucket)}</td><td>${esc(r.date)}</td><td>${esc(r.number)}</td><td>${esc(r.party_name)}</td><td>${esc(r.party_tax_id || '—')}</td><td class="num">${esc(fmt.format(Number(r.taxable_value)))}</td><td class="num">${esc(fmt.format(Number(r.total_tax)))}</td><td class="num"><b>${esc(fmt.format(Number(r.gross_amount)))}</b></td></tr>`).join('');
    } else if (subTab === 'hsn') {
      title = isGst ? 'HSN / SAC Table-12 Summary' : 'Product / Tax Code Summary';
      head = '<th>HSN/Code</th><th>Description</th><th>Unit</th><th>Rate %</th><th>Qty</th><th>Taxable</th><th>Tax</th><th>Total Value</th>';
      body = hsnSummary.map((r) => `<tr><td><b>${esc(r.hsn_code)}</b></td><td>${esc(r.description)}</td><td>${esc(r.unit)}</td><td class="num">${esc(r.tax_rate)}%</td><td class="num">${esc(r.quantity)}</td><td class="num">${esc(fmt.format(Number(r.taxable_value)))}</td><td class="num">${esc(fmt.format(Number(r.tax_amount)))}</td><td class="num"><b>${esc(fmt.format(Number(r.total_value)))}</b></td></tr>`).join('');
    } else if (subTab === 'gstr2b') {
      title = isGst ? 'GSTR-2B Input Tax Credit (ITC) Register' : 'Input Tax / Purchase Register';
      head = '<th>Date</th><th>Bill #</th><th>Supplier Bill</th><th>Supplier</th><th>Tax ID</th><th>Taxable</th><th>Tax (ITC)</th><th>Gross</th>';
      body = itcPurchases.map((r) => `<tr><td>${esc(r.date)}</td><td>${esc(r.number)}</td><td>${esc(r.supplier_bill_no || '—')}</td><td>${esc(r.party_name)}</td><td>${esc(r.party_tax_id || '—')}</td><td class="num">${esc(fmt.format(Number(r.taxable_value)))}</td><td class="num">${esc(fmt.format(Number(r.total_tax)))}</td><td class="num"><b>${esc(fmt.format(Number(r.gross_amount)))}</b></td></tr>`).join('');
    } else {
      title = 'Taxable Voucher Register';
      head = '<th>Date</th><th>Voucher</th><th>Type</th><th>Party</th><th>Tax ID</th><th>Base</th><th>Tax</th><th>Gross</th>';
      body = register.map((r) => `<tr><td>${esc(r.date)}</td><td>${esc(r.number)}</td><td>${esc(r.type)}</td><td>${esc(r.party || '—')}</td><td>${esc(r.party_tax_id || '—')}</td><td class="num">${esc(fmt.format(Number(r.base)))}</td><td class="num">${esc(fmt.format(Number(r.tax)))}</td><td class="num"><b>${esc(fmt.format(Number(r.gross)))}</b></td></tr>`).join('');
    }
    win.document.write(`<!doctype html><html><head><title>${esc(title)}</title><style>
      body{font-family:Arial,sans-serif;font-size:11px;color:#111;margin:18px;}
      h1{font-size:16px;margin:0 0 2px;} .sub{font-size:11px;color:#444;margin-bottom:10px;}
      table{width:100%;border-collapse:collapse;margin-top:8px;} th,td{border:1px solid #333;padding:5px 6px;text-align:left;}
      th{background:#f1f5f9;font-size:10px;text-transform:uppercase;} .num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;}
      .sum{display:flex;gap:14px;margin:10px 0;padding:8px 10px;border:1px solid #333;background:#f8fafc;font-size:11px;}
      .sig{margin-top:32px;display:flex;justify-content:space-between;font-size:11px;}
      @media print{@page{size:A4 landscape;margin:10mm;}}
    </style></head><body>
      <h1>${esc(company.name)} — ${esc(title)}</h1>
      <div class="sub">${company.gstin ? `Tax ID / GSTIN: ${esc(company.gstin)} · ` : ''}Regime: ${esc(company.tax_regime)} · Currency: ${esc(company.currency)} · Period: ${esc(periodLabel)}</div>
      <div class="sum"><span><b>Output Tax:</b> ${esc(fmt.format(outTax))}</span><span><b>Input ITC:</b> ${esc(fmt.format(inTax))}</span><span><b>Net Payable:</b> ${esc(fmt.format(netPayable))}</span><span><b>ITC C/F:</b> ${esc(fmt.format(itcCf))}</span></div>
      <table><thead><tr>${head}</tr></thead><tbody>${body || '<tr><td colspan="8">No records in selected period.</td></tr>'}</tbody></table>
      <div class="sig"><span>Prepared By</span><span>Checked By (CA / Auditor)</span><span>Authorized Signatory</span></div>
      <script>window.onload=()=>window.print();</script>
    </body></html>`);
    win.document.close();
  };

  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h3>{isGst ? 'GST Returns & Compliance (GSTR-1 / Table-12 / 2B / 3B)' : 'Global Tax Returns (VAT / HST / Sales Tax)'}</h3>
          <p>Computed from posted General Ledger &amp; invoices — multi-country, multi-currency ready with A4 Print PDF &amp; formula-safe CSV export.</p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button type="button" className="button primary small-button" onClick={printActiveReport}>
            <Printer size={14} /> Print Report (A4 PDF)
          </button>
          <button type="button" className="button secondary small-button" onClick={exportCurrentCsv}>
            <Download size={14} /> Export CSV
          </button>
        </div>
      </div>

      <div className="form-grid" style={{ marginBottom: '14px' }}>
        <label>Month Period
          <select value={selectedMonth} onChange={(e) => setSelectedMonth(e.target.value)}>
            <option value="ALL">All Months ({monthly.length})</option>
            {monthly.map((m) => <option key={m.month} value={m.month}>{m.month}</option>)}
          </select>
        </label>
        <label>From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>

      <div className="opening-cards" style={{ marginBottom: '16px' }}>
        <div style={{ borderLeft: '4px solid #dc2626', background: '#fff' }}>
          <strong>{isGst ? 'OUTPUT GST (GSTR-1)' : 'OUTPUT TAX PAYABLE'}</strong>
          <small style={{ fontSize: '18px', fontWeight: 800, color: '#dc2626', fontVariantNumeric: 'tabular-nums' }}>{fmt.format(outTax)}</small>
          <small>Taxable: {fmt.format(Number(sumR.out_taxable || 0))} · {isGst ? `CGST ${fmt.format(Number(sumR.out_cgst || 0))} · SGST ${fmt.format(Number(sumR.out_sgst || 0))} · IGST ${fmt.format(Number(sumR.out_igst || 0))}` : `Tax ${fmt.format(Number(sumR.out_other || outTax))}`}</small>
        </div>
        <div style={{ borderLeft: '4px solid #16a34a', background: '#fff' }}>
          <strong>{isGst ? 'ELIGIBLE ITC (GSTR-2B)' : 'INPUT TAX CREDIT'}</strong>
          <small style={{ fontSize: '18px', fontWeight: 800, color: '#15803d', fontVariantNumeric: 'tabular-nums' }}>{fmt.format(inTax)}</small>
          <small>Purchases: {fmt.format(Number(sumR.in_taxable || 0))} · {itcPurchases.length} bill(s)</small>
        </div>
        <div style={{ borderLeft: '4px solid #0284c7', background: '#fff' }}>
          <strong>{isGst ? 'NET GST CASH PAYABLE (3B)' : 'NET TAX PAYABLE'}</strong>
          <small style={{ fontSize: '18px', fontWeight: 800, color: '#0369a1', fontVariantNumeric: 'tabular-nums' }}>{fmt.format(netPayable)}</small>
          <small>Output Tax minus Eligible ITC</small>
        </div>
        <div style={{ borderLeft: '4px solid #7c3aed', background: '#fff' }}>
          <strong>CLOSING ITC CREDIT</strong>
          <small style={{ fontSize: '18px', fontWeight: 800, color: '#7c3aed', fontVariantNumeric: 'tabular-nums' }}>{fmt.format(itcCf)}</small>
          <small>B2B Invoices: {b2bSales.length} · B2C: {b2cSales.length}</small>
        </div>
      </div>

      <div className="button-row" style={{ marginBottom: '12px', flexWrap: 'wrap' }}>
        <button type="button" className={subTab === 'summary' ? 'button primary small-button' : 'button secondary small-button'} onClick={() => setSubTab('summary')}>
          <FileText size={13} /> {isGst ? 'GSTR-3B Summary' : 'Tax Return Summary'} ({activeMonths.length})
        </button>
        <button type="button" className={subTab === 'gstr1' ? 'button primary small-button' : 'button secondary small-button'} onClick={() => setSubTab('gstr1')}>
          {isGst ? 'GSTR-1 B2B / B2C' : 'Sales Tax (B2B / B2C)'} ({b2bSales.length + b2cSales.length})
        </button>
        <button type="button" className={subTab === 'hsn' ? 'button primary small-button' : 'button secondary small-button'} onClick={() => setSubTab('hsn')}>
          {isGst ? 'HSN Table-12' : 'Tax Code Summary'} ({hsnSummary.length})
        </button>
        <button type="button" className={subTab === 'gstr2b' ? 'button primary small-button' : 'button secondary small-button'} onClick={() => setSubTab('gstr2b')}>
          {isGst ? 'GSTR-2B ITC' : 'Input Tax Register'} ({itcPurchases.length})
        </button>
        <button type="button" className={subTab === 'register' ? 'button primary small-button' : 'button secondary small-button'} onClick={() => setSubTab('register')}>
          <CheckCircle size={13} /> Voucher Register ({register.length})
        </button>
      </div>

      {subTab === 'summary' ? (
        activeMonths.length === 0 ? <div className="empty-state"><span>No posted taxable periods yet.</span></div> : (
          <div className="table-scroll">
            <table>
              <thead><tr><th>Month</th><th>Out CGST</th><th>Out SGST</th><th>Out IGST / Other</th><th>Total Output</th><th>Input CGST</th><th>Input SGST</th><th>Input IGST / Other</th><th>Total ITC</th><th>Net Payable</th><th>ITC C/F</th></tr></thead>
              <tbody>
                {activeMonths.map((m) => (
                  <tr key={m.month}>
                    <td className="mono">{m.month}</td>
                    <td>{fmt.format(Number(m.output_cgst))}</td>
                    <td>{fmt.format(Number(m.output_sgst))}</td>
                    <td>{fmt.format(Number(m.output_igst) + Number(m.output_hst))}</td>
                    <td style={{ fontWeight: 700, color: '#dc2626' }}>{fmt.format(Number(m.output_tax))}</td>
                    <td>{fmt.format(Number(m.input_cgst))}</td>
                    <td>{fmt.format(Number(m.input_sgst))}</td>
                    <td>{fmt.format(Number(m.input_igst) + Number(m.input_hst))}</td>
                    <td style={{ fontWeight: 700, color: '#15803d' }}>{fmt.format(Number(m.input_itc))}</td>
                    <td style={{ fontWeight: 700, color: '#0369a1' }}>{fmt.format(Number(m.net_payable))}</td>
                    <td style={{ fontWeight: 700, color: '#7c3aed' }}>{fmt.format(Number(m.itc_carry_forward))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : subTab === 'gstr1' ? (
        (b2bSales.length + b2cSales.length) === 0 ? <div className="empty-state"><span>No posted sales invoices in selected period.</span></div> : (
          <div className="table-scroll">
            <table>
              <thead><tr><th>Category</th><th>Date</th><th>Invoice #</th><th>Customer</th><th>Tax ID / GSTIN</th><th>Taxable Value</th><th>CGST</th><th>SGST</th><th>IGST / Other</th><th>Total Tax</th><th>Gross</th></tr></thead>
              <tbody>
                {[...b2bSales.map((r) => ({ ...r, _cat: 'B2B' })), ...b2cSales.map((r) => ({ ...r, _cat: 'B2C' }))].map((r) => (
                  <tr key={r.id}>
                    <td><span className={`status ${r._cat === 'B2B' ? 'posted' : 'draft'}`}>{r._cat}</span></td>
                    <td>{r.date}</td>
                    <td className="mono"><strong>{r.number}</strong></td>
                    <td>{r.party_name}</td>
                    <td className="mono">{r.party_tax_id || '—'}</td>
                    <td className="mono">{fmt.format(Number(r.taxable_value))}</td>
                    <td className="mono">{fmt.format(Number(r.cgst))}</td>
                    <td className="mono">{fmt.format(Number(r.sgst))}</td>
                    <td className="mono">{fmt.format(Number(r.igst) + Number(r.other_tax))}</td>
                    <td className="mono">{fmt.format(Number(r.total_tax))}</td>
                    <td className="mono"><strong>{fmt.format(Number(r.gross_amount))}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : subTab === 'hsn' ? (
        hsnSummary.length === 0 ? <div className="empty-state"><span>No HSN / Tax Code lines in selected period.</span></div> : (
          <div className="table-scroll">
            <table>
              <thead><tr><th>{isGst ? 'HSN / SAC' : 'Tax / Item Code'}</th><th>Description</th><th>Unit</th><th>Rate %</th><th>Total Qty</th><th>Taxable Value</th>{isGst ? <><th>CGST</th><th>SGST</th><th>IGST</th></> : <th>Tax Amount</th>}<th>Total Value</th></tr></thead>
              <tbody>
                {hsnSummary.map((r, i) => (
                  <tr key={`${r.hsn_code}-${r.unit}-${i}`}>
                    <td className="mono"><strong>{r.hsn_code}</strong></td>
                    <td>{r.description || '—'}</td>
                    <td>{r.unit}</td>
                    <td className="mono">{r.tax_rate}%</td>
                    <td className="mono">{r.quantity}</td>
                    <td className="mono">{fmt.format(Number(r.taxable_value))}</td>
                    {isGst ? <>
                      <td className="mono">{fmt.format(Number(r.cgst || 0))}</td>
                      <td className="mono">{fmt.format(Number(r.sgst || 0))}</td>
                      <td className="mono">{fmt.format(Number(r.igst || 0))}</td>
                    </> : <td className="mono">{fmt.format(Number(r.tax_amount))}</td>}
                    <td className="mono"><strong>{fmt.format(Number(r.total_value))}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : subTab === 'gstr2b' ? (
        itcPurchases.length === 0 ? <div className="empty-state"><span>No posted purchase bills in selected period.</span></div> : (
          <div className="table-scroll">
            <table>
              <thead><tr><th>Date</th><th>Bill #</th><th>Supplier Ref</th><th>Supplier</th><th>Tax ID / GSTIN</th><th>Taxable Value</th><th>CGST</th><th>SGST</th><th>IGST / Other</th><th>Input Tax (ITC)</th><th>Gross</th></tr></thead>
              <tbody>
                {itcPurchases.map((r) => (
                  <tr key={r.id}>
                    <td>{r.date}</td>
                    <td className="mono"><strong>{r.number}</strong></td>
                    <td className="mono">{r.supplier_bill_no || '—'}</td>
                    <td>{r.party_name}</td>
                    <td className="mono">{r.party_tax_id || '—'}</td>
                    <td className="mono">{fmt.format(Number(r.taxable_value))}</td>
                    <td className="mono">{fmt.format(Number(r.cgst))}</td>
                    <td className="mono">{fmt.format(Number(r.sgst))}</td>
                    <td className="mono">{fmt.format(Number(r.igst) + Number(r.other_tax))}</td>
                    <td className="mono" style={{ color: '#15803d', fontWeight: 700 }}>{fmt.format(Number(r.total_tax))}</td>
                    <td className="mono"><strong>{fmt.format(Number(r.gross_amount))}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : (
        register.length === 0 ? <div className="empty-state"><span>No posted taxable vouchers in selected period.</span></div> : (
          <div className="table-scroll">
            <table>
              <thead><tr><th>Date</th><th>Voucher</th><th>Type</th><th>Party</th><th>Tax ID</th><th>Base</th><th>Tax</th><th>Gross</th><th>Status</th></tr></thead>
              <tbody>
                {register.map((r) => (
                  <tr key={r.number}>
                    <td>{r.date}</td><td className="mono">{r.number}</td><td>{r.type || 'TAX'}</td>
                    <td>{r.party || '—'}</td><td className="mono">{r.party_tax_id || '—'}</td>
                    <td>{fmt.format(Number(r.base))}</td><td>{fmt.format(Number(r.tax))}</td>
                    <td><strong>{fmt.format(Number(r.gross))}</strong></td>
                    <td><span className={`status ${String(r.status || 'unpaid').toLowerCase()}`}>{r.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
    </section>
  );
}
