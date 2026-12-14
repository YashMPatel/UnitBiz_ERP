import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  CheckCircle, Download, FileText, Landmark, Plus, Printer, Search, X, XCircle,
} from 'lucide-react';
import { request } from './api';
import {
  PaymentVoucherPrint, PurchaseBillPrint, ReturnNotePrint, SalesInvoicePrint,
} from './PrintSuite';
import type { CompanyDetails } from './types';

const newIdemKey = () => (typeof crypto !== 'undefined' && crypto.randomUUID
  ? crypto.randomUUID()
  : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

const today = () => new Date().toISOString().slice(0, 10);
const addDays = (iso: string, days: number) => {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  dt.setDate(dt.getDate() + days);
  return dt.toISOString().slice(0, 10);
};
const GST_SLABS = ['0', '5', '12', '18', '28'];

const exportCsv = (rows: Record<string, string | number>[], filename: string) => {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const csv = [
    headers.join(','),
    ...rows.map((r) => headers.map((h) => `"${String(r[h] ?? '').replace(/"/g, '""')}"`).join(',')),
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

type Party = { id: number; party_type: string; name: string; email: string; phone: string; tax_id: string };
type Item = { id: number; sku: string; name: string; unit: string; batch_specs: string; available_stock?: string };
type Lot = {
  id: number; item_id: number; sku: string; item: string; unit: string; unit_cost: string;
  lot_number: string; received_date: string; available_quantity: string; batch_specs: string;
};
type VoucherRow = {
  id: number; number: string; type: string; date: string; status: 'DRAFT' | 'POSTED' | 'REJECTED';
  narration: string; cost_centre: string; party_id?: number | null; party: string; party_tax_id?: string;
  gross: string; base: string; tax: string; other_cuts: string;
  payment_status: 'PAID' | 'UNPAID' | 'PARTIAL'; utr_or_cheque?: string; cleared_date?: string | null;
  created_by?: string; approved_by?: string;
  metadata?: {
    due_date?: string; tax_rate?: string; tax_type?: string; payment_mode?: string;
    return_kind?: string; ref_voucher?: string;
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
  ].filter((line) => Number(line.debit || line.credit) > 0);
};

/* ============================================================================
   1. FULL MULTI-LINE SELLING PANEL (FIFO Lot Picker + GST/HST + A4 Print)
   ============================================================================ */
type SaleLineDraft = { item_id: string; unit_price: string; selectedLots: Record<number, string> };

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
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'POSTED' | 'DRAFT'>('ALL');
  const [showModal, setShowModal] = useState(false);
  const [printVoucher, setPrintVoucher] = useState<VoucherRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [idemKey, setIdemKey] = useState(() => newIdemKey());

  const [form, setForm] = useState({
    date: today(), due_date: addDays(today(), 30), cost_centre: defaultCC,
    party_id: '', payment_mode: 'CREDIT' as 'CREDIT' | 'CASH' | 'BANK',
    tax_rate: '18', tax_type: 'CGST_SGST', narration: '',
  });
  const [lines, setLines] = useState<SaleLineDraft[]>([{ item_id: '', unit_price: '', selectedLots: {} }]);

  const refresh = async () => {
    const [partyRows, itemRows, lotRows, vRows] = await Promise.all([
      request<Party[]>(`/companies/${props.company.id}/parties/?type=CUSTOMER`),
      request<Item[]>(`/companies/${props.company.id}/items/`),
      request<Lot[]>(`/companies/${props.company.id}/lots/`),
      request<VoucherRow[]>(`/companies/${props.company.id}/vouchers/`),
    ]);
    setCustomers(partyRows);
    setItems(itemRows);
    setLots(lotRows);
    setVouchers(vRows.filter((v) => v.type === 'SAL' && !v.number.includes('-SAL-')));
  };

  useEffect(() => {
    void refresh().catch((r: unknown) => setError(r instanceof Error ? r.message : 'Could not load sales register.'));
  }, [props.company.id]);

  // Totals across lines
  const computedLines = lines.map((ln) => {
    const itemObj = items.find((it) => String(it.id) === ln.item_id);
    const itemLots = lots.filter((lt) => lt.item_id === itemObj?.id);
    const picked = itemLots.filter((lt) => Number(ln.selectedLots[lt.id] || 0) > 0);
    const qty = picked.reduce((s, lt) => s + Number(ln.selectedLots[lt.id]), 0);
    const cogs = picked.reduce((s, lt) => s + Number(ln.selectedLots[lt.id]) * Number(lt.unit_cost), 0);
    const lineBase = Math.round(qty * Number(ln.unit_price || 0) * 100) / 100;
    return { ...ln, itemObj, itemLots, picked, qty, cogs, lineBase };
  });
  const totalBase = Math.round(computedLines.reduce((s, l) => s + l.lineBase, 0) * 100) / 100;
  const totalTax = Math.round(totalBase * Number(form.tax_rate || 0)) / 100;
  const totalGross = Math.round((totalBase + totalTax) * 100) / 100;
  const totalQty = computedLines.reduce((s, l) => s + l.qty, 0);
  const totalCogs = Math.round(computedLines.reduce((s, l) => s + l.cogs, 0) * 100) / 100;

  const submitSale = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (!form.party_id) throw new Error('Choose a Customer.');
      if (computedLines.length === 0 || computedLines.some((l) => !l.itemObj || l.qty <= 0 || Number(l.unit_price) <= 0)) {
        throw new Error('Each line needs an item, unit price, and exact positive quantities picked from FIFO lots.');
      }
      const lotMap = new Map<number, number>();
      for (const l of computedLines) {
        for (const lt of l.picked) {
          const pickedQty = Number(l.selectedLots[lt.id] || 0);
          const prevSum = lotMap.get(lt.id) || 0;
          if (pickedQty + prevSum > Number(lt.available_quantity || 0)) {
            throw new Error(`Lot ${lt.lot_number} only has ${lt.available_quantity} available.`);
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
      if (totalCogs > 0) {
        glLines.push(
          { account_code: '5300', debit: totalCogs.toFixed(2), credit: '0', description: 'Cost of goods sold' },
          { account_code: '1200', debit: '0', credit: totalCogs.toFixed(2), description: 'Inventory cost' },
        );
      }
      const lotAllocations = Array.from(lotMap.entries()).map(([lot_id, qty]) => ({
        lot_id, quantity: qty.toFixed(3), direction: 'OUT',
      }));
      const lineItemsMeta = computedLines.map((l) => ({
        item_id: l.itemObj!.id,
        item_name: l.itemObj!.name,
        sku: l.itemObj!.sku,
        unit: l.itemObj!.unit,
        quantity: l.qty.toFixed(3),
        unit_price: Number(l.unit_price).toFixed(2),
        line_total: l.lineBase.toFixed(2),
      }));

      const res = await request<{ id: number; number: string }>(`/companies/${props.company.id}/vouchers/`, {
        method: 'POST',
        headers: { 'Idempotency-Key': idemKey },
        body: JSON.stringify({
          voucher_type: 'SAL',
          date: form.date,
          cost_centre: props.staffLocked ? props.company.default_cost_centre : form.cost_centre,
          party_id: Number(form.party_id),
          narration: form.narration.trim() || `Sales: ${lineItemsMeta.map((x) => `${x.item_name} (${x.quantity})`).join(', ')}`,
          lines: glLines,
          gross_amount: totalGross.toFixed(2),
          base_amount: totalBase.toFixed(2),
          tax_amount: totalTax.toFixed(2),
          payment_status: form.payment_mode === 'CREDIT' ? 'UNPAID' : 'PAID',
          lot_allocations: lotAllocations,
          metadata: {
            ...(lineItemsMeta.length === 1 ? { item_id: lineItemsMeta[0].item_id, quantity: lineItemsMeta[0].quantity } : {}),
            total_quantity: totalQty.toFixed(3),
            stock_direction: 'OUT',
            payment_mode: form.payment_mode,
            due_date: form.due_date,
            tax_rate: form.tax_rate,
            tax_type: form.tax_type,
            line_items: lineItemsMeta,
          },
        }),
      });
      setIdemKey(newIdemKey());
      setShowModal(false);
      setLines([{ item_id: '', unit_price: '', selectedLots: {} }]);
      setForm({ ...form, narration: '' });
      await refresh();
      await props.onRefresh();
      props.onMessage(`Sales draft ${res.number} saved (0 GL impact until approved). Click Print in the table for A4 preview.`);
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
    if (statusFilter !== 'ALL' && v.status !== statusFilter) return false;
    const q = search.trim().toLowerCase();
    return !q || `${v.number} ${v.party} ${v.narration}`.toLowerCase().includes(q);
  });
  const postedSales = visibleVouchers.filter((v) => v.status === 'POSTED').reduce((s, v) => s + Number(v.gross || 0), 0);
  const draftCount = visibleVouchers.filter((v) => v.status === 'DRAFT').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h3>Sales Orders &amp; Tax Invoices (Multi-Line + FIFO Lots)</h3>
            <p>Saves as TMP-INV-* draft for Checker approval; deducts exact picked FIFO lots &amp; posts GL once approved.</p>
          </div>
          <div className="button-row">
            <button type="button" className="button secondary small-button" onClick={() => exportCsv(visibleVouchers.map((v) => ({
              Invoice: v.number, Customer: v.party, Date: v.date, DueDate: v.metadata?.due_date || '',
              Net: v.base, Tax: v.tax, Gross: v.gross, Status: v.status, Payment: v.payment_status,
            })), 'UnitBiz_Sales')}>
              <Download size={14} /> Export CSV
            </button>
            <button type="button" className="button primary" onClick={() => { setError(''); setShowModal(true); }}>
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
            {(['ALL', 'POSTED', 'DRAFT'] as const).map((s) => (
              <button key={s} type="button" className={statusFilter === s ? 'button primary small-button' : 'button secondary small-button'} onClick={() => setStatusFilter(s)}>
                {s === 'ALL' ? 'All' : s === 'POSTED' ? 'Posted (#INV)' : 'Drafts (TMP-INV)'}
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
                {visibleVouchers.map((v) => (
                  <tr key={v.id}>
                    <td className="mono">{v.number}</td>
                    <td>{v.party || 'Customer'}</td>
                    <td>{v.date}</td>
                    <td>{v.metadata?.due_date || v.date}</td>
                    <td>{v.cost_centre}</td>
                    <td>{fmt.format(Number(v.base || 0))}</td>
                    <td>{fmt.format(Number(v.tax || 0))}</td>
                    <td><strong>{fmt.format(Number(v.gross || 0))}</strong></td>
                    <td style={{ fontSize: '11.5px' }}>{v.created_by || '—'} / {v.approved_by || 'Pending'}</td>
                    <td><span className={`status ${v.status.toLowerCase()}`}>{v.status}</span></td>
                    <td><span className={`status ${v.payment_status.toLowerCase()}`}>{v.payment_status}</span></td>
                    <td>
                      <div className="button-row">
                        <button type="button" className="button secondary small-button" onClick={() => setPrintVoucher(v)}>
                          <Printer size={12} /> Print
                        </button>
                        {canApprove && v.status === 'DRAFT' && (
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

      {showModal && (
        <div className="modal-backdrop">
          <section className="modal-card" style={{ width: '940px', maxWidth: '96vw', maxHeight: '92vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <h3>Create Sales Invoice (Multi-Line + FIFO Lot Picker)</h3>
              <button type="button" className="button secondary small-button" onClick={() => setShowModal(false)}><X size={15} /></button>
            </div>
            {error && <div className="error-box">{error}</div>}
            <form onSubmit={(e) => void submitSale(e)} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div className="form-grid">
                <label>Customer *
                  <select required value={form.party_id} onChange={(e) => setForm({ ...form, party_id: e.target.value })}>
                    <option value="">Select customer</option>
                    {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </label>
                <label>Cost Centre *
                  <select disabled={props.staffLocked} value={form.cost_centre} onChange={(e) => setForm({ ...form, cost_centre: e.target.value })}>
                    {props.costCentres.map((c) => <option key={c.code} value={c.code}>{c.name} ({c.code})</option>)}
                  </select>
                </label>
                <label>Payment Mode
                  <select value={form.payment_mode} onChange={(e) => setForm({ ...form, payment_mode: e.target.value as any })}>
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

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>Invoice Line Items ({lines.length})</strong>
                <button type="button" className="button secondary small-button" onClick={() => setLines([...lines, { item_id: '', unit_price: '', selectedLots: {} }])}>
                  + Add Item Row
                </button>
              </div>

              {computedLines.map((ln, idx) => (
                <div key={idx} style={{ border: '1px solid #cbd5e1', borderRadius: '8px', padding: '12px', background: '#f8fafc' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: lines.length > 1 ? '2fr 1fr 1fr auto' : '2fr 1fr 1fr', gap: '10px', alignItems: 'end', marginBottom: '10px' }}>
                    <label>Stock Item *
                      <select required value={ln.item_id} onChange={(e) => { const n = [...lines]; n[idx] = { item_id: e.target.value, unit_price: ln.unit_price, selectedLots: {} }; setLines(n); }}>
                        <option value="">Select item</option>
                        {items.map((it) => <option key={it.id} value={it.id}>{it.sku} · {it.name} (Avail: {it.available_stock ?? '0'} {it.unit})</option>)}
                      </select>
                    </label>
                    <label>Unit Sale Price ({props.company.currency}) *
                      <input type="number" min="0.01" step="0.01" required value={ln.unit_price} onChange={(e) => { const n = [...lines]; n[idx] = { ...ln, unit_price: e.target.value }; setLines(n); }} />
                    </label>
                    <div>
                      <span className="muted" style={{ fontSize: '11px' }}>Line Qty / Base Total</span>
                      <div style={{ fontWeight: 700, marginTop: '4px' }}>{ln.qty.toFixed(3)} {ln.itemObj?.unit || ''} · {fmt.format(ln.lineBase)}</div>
                    </div>
                    {lines.length > 1 && (
                      <button type="button" className="button danger small-button" onClick={() => setLines(lines.filter((_, i) => i !== idx))}><XCircle size={14} /></button>
                    )}
                  </div>

                  {ln.itemObj && (
                    <div className="table-scroll" style={{ background: '#fff' }}>
                      <table>
                        <thead><tr><th>FIFO Lot No.</th><th>Received</th><th>Available Qty</th><th>Unit Cost</th><th>Batch Specs</th><th>Pick Exact Qty</th></tr></thead>
                        <tbody>
                          {ln.itemLots.length === 0 ? (
                            <tr><td colSpan={6}>No lots available for {ln.itemObj.name}.</td></tr>
                          ) : ln.itemLots.map((lt) => (
                            <tr key={lt.id}>
                              <td className="mono">{lt.lot_number}</td>
                              <td>{lt.received_date}</td>
                              <td>{lt.available_quantity} {lt.unit}</td>
                              <td>{lt.unit_cost}</td>
                              <td>{lt.batch_specs || '—'}</td>
                              <td>
                                <input
                                  aria-label={`Qty from ${lt.lot_number}`}
                                  type="number" min="0" step="0.001" max={lt.available_quantity}
                                  value={ln.selectedLots[lt.id] || ''}
                                  onChange={(e) => {
                                    const n = [...lines];
                                    n[idx] = { ...ln, selectedLots: { ...ln.selectedLots, [lt.id]: e.target.value } };
                                    setLines(n);
                                  }}
                                />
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

              <div style={{ background: '#f1f5f9', padding: '12px 16px', borderRadius: '8px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', fontSize: '13px' }}>
                <span>Taxable Base: <strong>{fmt.format(totalBase)}</strong></span>
                <span>Tax ({form.tax_rate}%): <strong>{fmt.format(totalTax)}</strong></span>
                <span>FIFO COGS: <strong>{fmt.format(totalCogs)}</strong></span>
                <span style={{ fontSize: '15px' }}>Grand Total: <strong style={{ color: '#0284c7' }}>{fmt.format(totalGross)}</strong></span>
              </div>

              <div className="dialog-actions">
                <button type="button" className="button secondary" onClick={() => setShowModal(false)}>Cancel</button>
                <button type="submit" className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save TMP-INV Draft'}</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {printVoucher && (
        <div className="print-preview">
          <button className="button secondary" onClick={() => setPrintVoucher(null)}>Close invoice preview</button>
          <SalesInvoicePrint
            company={{ name: props.company.name }}
            customer={{ name: printVoucher.party || 'Customer', taxId: printVoucher.party_tax_id }}
            invoiceNumber={printVoucher.number}
            invoiceDate={printVoucher.date}
            dueDate={printVoucher.metadata?.due_date}
            currency={props.company.currency}
            lines={(printVoucher.metadata?.line_items || [{
              item_name: printVoucher.narration, quantity: 1, unit: 'Lot', unit_price: printVoucher.base, line_total: printVoucher.base,
            }]).map((li) => ({
              description: li.item_name || printVoucher.narration,
              quantity: Number(li.quantity || 1),
              unit: li.unit || '',
              unitPrice: Number(li.unit_price || printVoucher.base || 0),
              taxAmount: 0,
              lineTotal: Number(li.line_total || printVoucher.base || 0),
            }))}
            grossAmount={Number(printVoucher.gross || 0)}
            baseAmount={Number(printVoucher.base || 0)}
            taxAmount={Number(printVoucher.tax || 0)}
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
type BuyLineDraft = { item_id: string; lot_number: string; quantity: string; unit_cost: string; batch_specs: string };

export function BuyingPanel(props: PanelProps) {
  const fmt = new Intl.NumberFormat(props.company.currency === 'INR' ? 'en-IN' : undefined, {
    style: 'currency', currency: props.company.currency, minimumFractionDigits: 2,
  });
  const defaultCC = props.staffLocked ? (props.company.default_cost_centre || 'FACTORY') : (props.costCentre === 'ALL' ? 'FACTORY' : props.costCentre);
  const canApprove = ['ADMIN', 'OWNER', 'ACCOUNTANT', 'CA', 'MANAGER', 'GM', 'CEO'].includes(props.company.role || '');

  const [suppliers, setSuppliers] = useState<Party[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [lots, setLots] = useState<Lot[]>([]);
  const [bills, setBills] = useState<VoucherRow[]>([]);
  const [search, setSearch] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [printBill, setPrintBill] = useState<VoucherRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [idemKey, setIdemKey] = useState(() => newIdemKey());

  const [form, setForm] = useState({
    supplier_id: '', received_date: today(), due_date: addDays(today(), 30),
    tax_rate: '18', tax_type: 'CGST_SGST', cost_centre: defaultCC, narration: '',
  });
  const [lines, setLines] = useState<BuyLineDraft[]>([{ item_id: '', lot_number: '', quantity: '', unit_cost: '', batch_specs: '' }]);

  const refresh = async () => {
    const [partyRows, itemRows, lotRows, vRows] = await Promise.all([
      request<Party[]>(`/companies/${props.company.id}/parties/?type=SUPPLIER`),
      request<Item[]>(`/companies/${props.company.id}/items/`),
      request<Lot[]>(`/companies/${props.company.id}/lots/`),
      request<VoucherRow[]>(`/companies/${props.company.id}/vouchers/`),
    ]);
    setSuppliers(partyRows);
    setItems(itemRows);
    setLots(lotRows);
    setBills(vRows.filter((v) => v.type === 'PUR'));
  };

  useEffect(() => {
    void refresh().catch((r: unknown) => setError(r instanceof Error ? r.message : 'Could not load purchases.'));
  }, [props.company.id]);

  const totalBase = Math.round(lines.reduce((s, l) => s + Number(l.quantity || 0) * Number(l.unit_cost || 0), 0) * 100) / 100;
  const totalTax = Math.round(totalBase * Number(form.tax_rate || 0)) / 100;
  const totalGross = Math.round((totalBase + totalTax) * 100) / 100;

  const submitBill = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (!form.supplier_id) throw new Error('Choose a Supplier.');
      if (lines.some((l) => !l.item_id || !l.lot_number.trim() || Number(l.quantity) <= 0 || Number(l.unit_cost) <= 0)) {
        throw new Error('Each line needs an item, unique lot number, positive qty, and positive unit cost.');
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
      const res = await request<{ number: string }>(`/companies/${props.company.id}/lots/`, {
        method: 'POST',
        headers: { 'Idempotency-Key': idemKey },
        body: JSON.stringify({
          voucher_type: 'PUR',
          party_id: Number(form.supplier_id),
          received_date: form.received_date,
          due_date: form.due_date,
          tax_rate: form.tax_rate,
          tax_type: form.tax_type,
          tax_amount: totalTax.toFixed(2),
          tax_lines: taxLines,
          cost_centre: props.staffLocked ? props.company.default_cost_centre : form.cost_centre,
          narration: form.narration.trim(),
          items: lines.map((l) => ({
            item_id: Number(l.item_id),
            lot_number: l.lot_number.trim(),
            quantity: l.quantity,
            unit_cost: l.unit_cost,
            batch_specs: l.batch_specs.trim(),
          })),
        }),
      });
      setIdemKey(newIdemKey());
      setShowModal(false);
      setLines([{ item_id: '', lot_number: '', quantity: '', unit_cost: '', batch_specs: '' }]);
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
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h3>Purchase Bills &amp; Inward Lots (Multi-Line + ITC)</h3>
            <p>Each line creates a unique FIFO Lot (stock = 0 until Checker approves TMP-PUR-* draft).</p>
          </div>
          <div className="button-row">
            <button type="button" className="button secondary small-button" onClick={() => exportCsv(visibleBills.map((b) => ({
              BillNo: b.number, Supplier: b.party, Date: b.date, Base: b.base, InputTax: b.tax, Gross: b.gross, Status: b.status,
            })), 'UnitBiz_Purchases')}>
              <Download size={14} /> Export CSV
            </button>
            <button type="button" className="button primary" onClick={() => { setError(''); setShowModal(true); }}>
              <Plus size={15} /> + New Purchase Bill &amp; Lots
            </button>
          </div>
        </div>

        <div style={{ position: 'relative', width: '280px', marginBottom: '12px' }}>
          <Search size={14} style={{ position: 'absolute', left: '10px', top: '10px', color: '#94a3b8' }} />
          <input type="text" placeholder="Search bill # or supplier..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ width: '100%', paddingLeft: '30px' }} />
        </div>

        {error && <div className="error-box">{error}</div>}
        {visibleBills.length === 0 ? (
          <div className="empty-state"><span>No purchase bills recorded yet. Click <strong>+ New Purchase Bill &amp; Lots</strong>.</span></div>
        ) : (
          <div className="table-scroll">
            <table>
              <thead><tr><th>Bill #</th><th>Supplier</th><th>Date</th><th>Centre</th><th>Net</th><th>Input Tax</th><th>Total Payable</th><th>Approval</th><th>Payment</th><th>Actions</th></tr></thead>
              <tbody>
                {visibleBills.map((b) => (
                  <tr key={b.id}>
                    <td className="mono">{b.number}</td>
                    <td>{b.party || 'Supplier'}</td>
                    <td>{b.date}</td>
                    <td>{b.cost_centre}</td>
                    <td>{fmt.format(Number(b.base || 0))}</td>
                    <td>{fmt.format(Number(b.tax || 0))}</td>
                    <td><strong>{fmt.format(Number(b.gross || 0))}</strong></td>
                    <td><span className={`status ${b.status.toLowerCase()}`}>{b.status}</span></td>
                    <td><span className={`status ${b.payment_status.toLowerCase()}`}>{b.payment_status}</span></td>
                    <td>
                      <div className="button-row">
                        <button type="button" className="button secondary small-button" onClick={() => setPrintBill(b)}><Printer size={12} /> Print</button>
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
        <div className="panel-heading"><div><h3>Inward FIFO Lot Register ({lots.length})</h3><p>Distinct lots remain separate (never pooled).</p></div></div>
        {lots.length === 0 ? <div className="empty-state"><span>No inward lots recorded yet.</span></div> : (
          <div className="table-scroll">
            <table>
              <thead><tr><th>SKU · Item</th><th>Lot Number</th><th>Received</th><th>Available Qty</th><th>Unit Cost</th><th>Specs</th></tr></thead>
              <tbody>
                {lots.map((l) => <tr key={l.id}><td>{l.sku} · {l.item}</td><td className="mono">{l.lot_number}</td><td>{l.received_date}</td><td>{l.available_quantity} {l.unit}</td><td>{l.unit_cost}</td><td>{l.batch_specs || '—'}</td></tr>)}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {showModal && (
        <div className="modal-backdrop">
          <section className="modal-card" style={{ width: '940px', maxWidth: '96vw', maxHeight: '92vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <h3>Record Purchase Bill &amp; Distinct Inward Lots</h3>
              <button type="button" className="button secondary small-button" onClick={() => setShowModal(false)}><X size={15} /></button>
            </div>
            {error && <div className="error-box">{error}</div>}
            <form onSubmit={(e) => void submitBill(e)} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div className="form-grid">
                <label>Supplier *
                  <select required value={form.supplier_id} onChange={(e) => setForm({ ...form, supplier_id: e.target.value })}>
                    <option value="">Select supplier</option>
                    {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </label>
                <label>Cost Centre *
                  <select disabled={props.staffLocked} value={form.cost_centre} onChange={(e) => setForm({ ...form, cost_centre: e.target.value })}>
                    {props.costCentres.map((c) => <option key={c.code} value={c.code}>{c.name} ({c.code})</option>)}
                  </select>
                </label>
                <label>Received Date *<input type="date" required value={form.received_date} onChange={(e) => setForm({ ...form, received_date: e.target.value })} /></label>
                <label>Due Date<input type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} /></label>
                <label>Input Tax %
                  <select value={form.tax_rate} onChange={(e) => setForm({ ...form, tax_rate: e.target.value })}>
                    {GST_SLABS.map((s) => <option key={s} value={s}>{s}%</option>)}
                  </select>
                </label>
                {props.company.tax_regime === 'GST' && (
                  <label>GST Split
                    <select value={form.tax_type} onChange={(e) => setForm({ ...form, tax_type: e.target.value })}>
                      <option value="CGST_SGST">CGST + SGST ITC</option>
                      <option value="IGST">IGST ITC</option>
                    </select>
                  </label>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>Bill Line Items &amp; Distinct Lots ({lines.length})</strong>
                <button type="button" className="button secondary small-button" onClick={() => setLines([...lines, { item_id: '', lot_number: '', quantity: '', unit_cost: '', batch_specs: '' }])}>
                  + Add Lot Line
                </button>
              </div>

              {lines.map((ln, idx) => (
                <div key={idx} style={{ border: '1px solid #cbd5e1', borderRadius: '8px', padding: '10px', background: '#f8fafc', display: 'grid', gridTemplateColumns: lines.length > 1 ? '1.6fr 1fr 0.8fr 0.9fr 1fr auto' : '1.6fr 1fr 0.8fr 0.9fr 1fr', gap: '8px', alignItems: 'end' }}>
                  <label>Stock Item *
                    <select required value={ln.item_id} onChange={(e) => { const n = [...lines]; n[idx].item_id = e.target.value; setLines(n); }}>
                      <option value="">Select item</option>
                      {items.map((it) => <option key={it.id} value={it.id}>{it.sku} · {it.name}</option>)}
                    </select>
                  </label>
                  <label>Lot Number *<input required value={ln.lot_number} onChange={(e) => { const n = [...lines]; n[idx].lot_number = e.target.value; setLines(n); }} placeholder="e.g. LOT-101" /></label>
                  <label>Qty *<input type="number" min="0.001" step="0.001" required value={ln.quantity} onChange={(e) => { const n = [...lines]; n[idx].quantity = e.target.value; setLines(n); }} /></label>
                  <label>Unit Cost *<input type="number" min="0.0001" step="0.0001" required value={ln.unit_cost} onChange={(e) => { const n = [...lines]; n[idx].unit_cost = e.target.value; setLines(n); }} /></label>
                  <label>Batch Specs<input value={ln.batch_specs} onChange={(e) => { const n = [...lines]; n[idx].batch_specs = e.target.value; setLines(n); }} placeholder="GSM / Color" /></label>
                  {lines.length > 1 && <button type="button" className="button danger small-button" onClick={() => setLines(lines.filter((_, i) => i !== idx))}><XCircle size={14} /></button>}
                </div>
              ))}

              <label className="form-wide">Narration / Bill Reference<input value={form.narration} onChange={(e) => setForm({ ...form, narration: e.target.value })} /></label>

              <div style={{ background: '#f1f5f9', padding: '12px 16px', borderRadius: '8px', display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
                <span>Taxable Base: <strong>{fmt.format(totalBase)}</strong></span>
                <span>Input Tax ({form.tax_rate}%): <strong>{fmt.format(totalTax)}</strong></span>
                <span style={{ fontSize: '15px' }}>Total Payable: <strong style={{ color: '#0284c7' }}>{fmt.format(totalGross)}</strong></span>
              </div>

              <div className="dialog-actions">
                <button type="button" className="button secondary" onClick={() => setShowModal(false)}>Cancel</button>
                <button type="submit" className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save TMP-PUR Draft & Lots'}</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {printBill && (
        <div className="print-preview">
          <button className="button secondary" onClick={() => setPrintBill(null)}>Close bill preview</button>
          <PurchaseBillPrint
            company={{ name: props.company.name }}
            supplier={{ name: printBill.party || 'Supplier', taxId: printBill.party_tax_id }}
            billNumber={printBill.number}
            billDate={printBill.date}
            dueDate={printBill.metadata?.due_date}
            currency={props.company.currency}
            lines={(printBill.metadata?.line_items || [{
              item_name: printBill.narration, quantity: 1, unit: 'Lot', unit_cost: printBill.base, line_total: printBill.base,
            }]).map((li) => ({
              description: li.item_name || printBill.narration,
              lotNumber: li.lot_number,
              batchSpecs: li.batch_specs,
              quantity: Number(li.quantity || 1),
              unit: li.unit || '',
              unitPrice: Number(li.unit_cost || printBill.base || 0),
              lineTotal: Number(li.line_total || printBill.base || 0),
            }))}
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [idemKey, setIdemKey] = useState(() => newIdemKey());

  const [form, setForm] = useState({
    transaction: 'REC' as 'REC' | 'PAY', date: today(), cost_centre: defaultCC,
    party_id: '', account_code: '1000', ref_voucher: '', amount: '',
    utr_or_cheque: '', cleared_date: '', narration: '',
  });
  const [recoForm, setRecoForm] = useState({ voucher_id: '', bank_account: '1000', utr_or_cheque: '', cleared_date: today() });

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
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h3>Customer Receipts, Supplier Payments &amp; Bank Reconciliation</h3>
            <p>Settle receivables/payables against posted invoices &amp; match UTR / Cheque numbers with bank cleared dates.</p>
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
        {payVouchers.length === 0 ? <div className="empty-state"><span>No payment or receipt entries yet.</span></div> : (
          <div className="table-scroll">
            <table>
              <thead><tr><th>Voucher #</th><th>Date</th><th>Type</th><th>Party</th><th>Mode</th><th>UTR / Cheque</th><th>Amount</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {payVouchers.map((v) => (
                  <tr key={v.id}>
                    <td className="mono">{v.number}</td><td>{v.date}</td>
                    <td>{v.type === 'REC' ? 'Receipt (In)' : 'Payment (Out)'}</td>
                    <td>{v.party || '—'}</td>
                    <td>{v.metadata?.payment_mode || 'BANK'}</td>
                    <td className="mono">{v.utr_or_cheque || '—'}</td>
                    <td style={{ fontWeight: 700, color: v.type === 'REC' ? '#15803d' : '#dc2626' }}>{fmt.format(Number(v.gross || 0))}</td>
                    <td><span className={`status ${v.status.toLowerCase()}`}>{v.status}</span></td>
                    <td>
                      <div className="button-row">
                        <button type="button" className="button secondary small-button" onClick={() => setPrintPay(v)}><Printer size={12} /> Print</button>
                        {canApprove && v.status === 'DRAFT' && (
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

      <section className="panel">
        <div className="panel-heading"><div><h3>Bank Reconciliation Register ({recos.length})</h3><p>UTR / Cheque matching and cleared dates on posted bank vouchers.</p></div></div>
        {recos.length === 0 ? <div className="empty-state"><span>No bank reconciliations recorded yet.</span></div> : (
          <div className="table-scroll">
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
  const fmt = new Intl.NumberFormat(company.currency === 'INR' ? 'en-IN' : undefined, {
    style: 'currency', currency: company.currency, minimumFractionDigits: 2,
  });
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [selectedMonth, setSelectedMonth] = useState('ALL');
  const [subTab, setSubTab] = useState<'summary' | 'register'>('summary');
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const params = new URLSearchParams({ view: 'tax' });
    if (costCentre !== 'ALL') params.set('cost_centre', costCentre);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    void request(`/companies/${company.id}/reports/?${params.toString()}`)
      .then(setData).catch((r: unknown) => setError(r instanceof Error ? r.message : 'Could not load tax report.'));
  }, [company.id, costCentre, from, to]);

  if (error) return <section className="panel"><div className="error-box">{error}</div></section>;

  const monthly: any[] = data?.monthly_tax || [];
  const activeMonths = selectedMonth === 'ALL' ? monthly : monthly.filter((m) => m.month === selectedMonth);
  const register: any[] = (data?.tax_register || []).filter((r: any) => selectedMonth === 'ALL' || String(r.date).startsWith(selectedMonth));

  const sumKey = (k: string) => activeMonths.reduce((s, r) => s + Number(r[k] || 0), 0);
  const outTax = monthly.length ? sumKey('output_tax') : Number(data?.tax_summary?.output_tax || 0);
  const inTax = monthly.length ? sumKey('input_itc') : Number(data?.tax_summary?.input_itc || 0);
  const netPayable = Math.max(0, outTax - inTax);
  const itcCf = Math.max(0, inTax - outTax);

  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h3>{company.tax_regime === 'GST' ? 'GST Returns & Tax Compliance (GSTR-1 / 3B / ITC)' : 'HST / VAT Tax Returns & Register'}</h3>
          <p>Computed directly from posted GL tax accounts (2210/2220/2230/2200 Output vs 1310/1320/1330/1300 ITC).</p>
        </div>
        <button type="button" className="button secondary small-button" onClick={() => exportCsv(register, 'UnitBiz_Tax_Register')}>
          <Download size={14} /> Export Tax CSV
        </button>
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
        <div>
          <strong>Output Tax Payable</strong>
          <small style={{ fontSize: '16px', fontWeight: 800, color: '#dc2626' }}>{fmt.format(outTax)}</small>
          <small>Collected on posted Sales</small>
        </div>
        <div>
          <strong>Eligible Input Tax Credit (ITC)</strong>
          <small style={{ fontSize: '16px', fontWeight: 800, color: '#15803d' }}>{fmt.format(inTax)}</small>
          <small>Claimed on posted Purchases</small>
        </div>
        <div>
          <strong>Net Tax Cash Payable</strong>
          <small style={{ fontSize: '16px', fontWeight: 800, color: '#0369a1' }}>{fmt.format(netPayable)}</small>
          <small>Output Tax minus Eligible ITC</small>
        </div>
        <div>
          <strong>Closing ITC Carry Forward</strong>
          <small style={{ fontSize: '16px', fontWeight: 800, color: '#7c3aed' }}>{fmt.format(itcCf)}</small>
          <small>Excess input credit available</small>
        </div>
      </div>

      <div className="button-row" style={{ marginBottom: '12px' }}>
        <button type="button" className={subTab === 'summary' ? 'button primary small-button' : 'button secondary small-button'} onClick={() => setSubTab('summary')}>
          <FileText size={13} /> Monthly Tax Return Summary ({activeMonths.length})
        </button>
        <button type="button" className={subTab === 'register' ? 'button primary small-button' : 'button secondary small-button'} onClick={() => setSubTab('register')}>
          <CheckCircle size={13} /> Taxable Voucher Register ({register.length})
        </button>
      </div>

      {subTab === 'summary' ? (
        activeMonths.length === 0 ? <div className="empty-state"><span>No posted taxable periods yet.</span></div> : (
          <div className="table-scroll">
            <table>
              <thead><tr><th>Month</th><th>Out CGST</th><th>Out SGST</th><th>Out IGST / HST</th><th>Total Output</th><th>Input CGST</th><th>Input SGST</th><th>Input IGST / HST</th><th>Total ITC</th><th>Net Payable</th><th>ITC C/F</th></tr></thead>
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
