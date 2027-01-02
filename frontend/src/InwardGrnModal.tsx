import { useState } from 'react';
import type { FormEvent } from 'react';
import { CheckCircle2, Plus, Printer, Trash2, Truck, X } from 'lucide-react';
import { request } from './api';
import { PACK_TYPE_OPTIONS, QC_STATUS_OPTIONS, StickerPrinterModal } from './StickerPrinterModal';
import type { CompanyDetails, InventoryLotRecord, PartyRecord, StockItemRecord } from './types';

export interface GrnLineItem {
  item_id: number;
  item_name: string;
  sku: string;
  unit: string;
  hsn_code?: string;
  pack_type: string;
  qty_per_pack: string;
  pack_count: number;
  loose_qty: string;
  quantity: string;
  weight_kg: string;
  rack_location: string;
  qc_status: string;
  lot_category?: string;
  lot_id: number;
  lot_number: string;
  pieces_created: number;
}

export interface GrnRecord {
  id: number;
  number: string;
  date: string;
  supplier_id: number | null;
  supplier_name: string;
  challan_no: string;
  challan_date?: string;
  vehicle_lr_no: string;
  cost_centre: string;
  qc_status: string;
  line_items: GrnLineItem[];
  remarks: string;
  status: 'PENDING_BILL' | 'BILLED' | 'CANCELLED';
  is_approved?: boolean;
  approved_by_id?: number | null;
  approved_by?: string;
  approved_at?: string;
  converted_voucher_id: number | null;
  converted_voucher_number: string;
  converted_voucher_status: string;
  created_by: string;
  created_at: string;
}

interface DraftLine {
  item_id: string;
  lot_category: string;
  pack_type: string;
  qty_per_pack: string;
  pack_count: string;
  loose_qty: string;
  quantity: string;
  weight_kg: string;
  rack_location: string;
  qc_status: string;
  generate_pieces: boolean;
}

const emptyLine = (): DraftLine => ({
  item_id: '', lot_category: 'RM', pack_type: 'Roll', qty_per_pack: '', pack_count: '', loose_qty: '',
  quantity: '', weight_kg: '', rack_location: '', qc_status: 'OK', generate_pieces: true,
});

function defaultCatForItem(item?: StockItemRecord): string {
  const c = String(item?.category || '').toUpperCase();
  if (c === 'FINISHED_GOODS') return 'FG';
  if (c === 'RAW_MATERIAL' || c === 'PACKAGING' || c === 'CONSUMABLES') return 'RM';
  return 'TDR';
}

export function printGrnGateSlip(company: CompanyDetails, grn: GrnRecord) {
  const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const win = window.open('', '_blank', 'width=920,height=680');
  if (!win) return;
  const rowsHtml = (grn.line_items || []).map((ln, idx) => `
    <tr>
      <td style="text-align:center">${idx + 1}</td>
      <td><strong>${esc(ln.item_name)}</strong><br><span style="color:#475569;font-size:10px">${esc(ln.sku)} · Lot: ${esc(ln.lot_number)}</span></td>
      <td style="text-align:right"><strong>${Number(ln.quantity || 0)}</strong> ${esc(ln.unit)}</td>
      <td>${esc(ln.pack_type || '-')} ${ln.pack_count ? `(${ln.pack_count} × ${Number(ln.qty_per_pack || 0)})` : ''}${Number(ln.loose_qty || 0) > 0 ? ` + ${Number(ln.loose_qty)} Loose` : ''}</td>
      <td>${esc(ln.rack_location || '-')}</td>
      <td style="text-align:center">${esc(ln.qc_status || 'OK')}</td>
      <td style="text-align:center">${ln.pieces_created > 0 ? `1–${ln.pieces_created}` : '-'}</td>
    </tr>
  `).join('');
  win.document.write(`<!doctype html><html><head><title>${esc(grn.number)} — Inward Gate Receipt</title>
    <style>
      body{font-family:Arial,sans-serif;color:#0f172a;margin:18px;font-size:11.5px}
      h2{margin:0 0 2px;font-size:17px} .sub{color:#475569;font-size:11px;margin-bottom:10px}
      .meta{display:grid;grid-template-columns:1fr 1fr;gap:6px 16px;padding:10px;border:1px solid #334155;margin-bottom:12px;background:#f8fafc}
      table{width:100%;border-collapse:collapse} th,td{border:1px solid #334155;padding:6px 7px}
      th{background:#e2e8f0;font-size:10.5px;text-transform:uppercase}
      .sigs{display:flex;justify-content:space-between;margin-top:48px}
      .sig{width:210px;text-align:center;border-top:1px solid #0f172a;padding-top:5px;font-weight:700}
    </style></head><body>
    <h2>${esc(company.name)} — Material Inward Slip / GRN (No Rates)</h2>
    <div class="sub">Factory Gate Entry · Pending Purchase Bill in Accounts</div>
    <div class="meta">
      <div><strong>GRN No:</strong> ${esc(grn.number)}</div>
      <div><strong>Received Date:</strong> ${esc(grn.date)}</div>
      <div><strong>Supplier:</strong> ${esc(grn.supplier_name)}</div>
      <div><strong>Challan No:</strong> ${esc(grn.challan_no || '-')}${grn.challan_date ? ` (${esc(grn.challan_date)})` : ''}</div>
      <div><strong>Vehicle / LR #:</strong> ${esc(grn.vehicle_lr_no || '-')}</div>
      <div><strong>Cost Centre:</strong> ${esc(grn.cost_centre)}</div>
      ${grn.approved_by ? `<div><strong>Verified / Approved By:</strong> ${esc(grn.approved_by)}</div>` : ''}
    </div>
    <table>
      <thead><tr><th>#</th><th>Item &amp; Lot</th><th>Qty</th><th>Packing</th><th>Rack</th><th>QC</th><th>Stickers</th></tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    ${grn.remarks ? `<p style="margin-top:10px"><strong>Remarks:</strong> ${esc(grn.remarks)}</p>` : ''}
    <div class="sigs">
      <div class="sig">Store Keeper / Received By</div>
      <div class="sig">Driver / Security Gate</div>
      <div class="sig">Accounts Verification</div>
    </div>
    <script>window.onload=()=>window.print()</script></body></html>`);
  win.document.close();
}

interface Props {
  company: CompanyDetails;
  items: StockItemRecord[];
  suppliers: PartyRecord[];
  defaultCostCentre?: string;
  onClose: () => void;
  onCreated: (grn: GrnRecord) => void;
}

export async function fetchGrnLots(companyId: number, grn: GrnRecord): Promise<{ allLots: InventoryLotRecord[]; grnLots: InventoryLotRecord[] }> {
  const allLots = await request<InventoryLotRecord[]>(`/companies/${companyId}/lots/`);
  const idSet = new Set((grn.line_items || []).map((ln) => Number(ln.lot_id)).filter((x) => x > 0));
  const numSet = new Set((grn.line_items || []).map((ln) => String(ln.lot_number || '').toLowerCase()).filter(Boolean));
  const grnLots = (allLots || []).filter((lt) => idSet.has(lt.id) || numSet.has(lt.lot_number.toLowerCase()));
  return { allLots: allLots || [], grnLots };
}

export function InwardGrnModal({ company, items, suppliers, defaultCostCentre = 'FACTORY', onClose, onCreated }: Props) {
  const today = new Date().toISOString().slice(0, 10);
  const [date, setDate] = useState(today);
  const [supplierId, setSupplierId] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [challanNo, setChallanNo] = useState('');
  const [challanDate, setChallanDate] = useState(today);
  const [vehicleLr, setVehicleLr] = useState('');
  const [remarks, setRemarks] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([emptyLine()]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedGrn, setSavedGrn] = useState<GrnRecord | null>(null);
  const [stickerData, setStickerData] = useState<{ allLots: InventoryLotRecord[]; grnLots: InventoryLotRecord[] } | null>(null);
  const [loadingStickers, setLoadingStickers] = useState(false);

  const updateLine = (idx: number, patch: Partial<DraftLine>) => {
    setLines((prev) => prev.map((row, i) => {
      if (i !== idx) return row;
      const next = { ...row, ...patch };
      if ('qty_per_pack' in patch || 'pack_count' in patch || 'loose_qty' in patch) {
        const qpp = Number(next.qty_per_pack || 0);
        const pc = Number(next.pack_count || 0);
        const lq = Number(next.loose_qty || 0);
        const auto = qpp * pc + lq;
        if (auto > 0) next.quantity = Number(auto.toFixed(3)).toString();
      }
      return next;
    }));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const effSupplier = supplierName.trim() || suppliers.find((s) => String(s.id) === supplierId)?.name || '';
    if (!effSupplier) {
      setError('Select a Supplier or enter Supplier name.');
      return;
    }
    const cleanLines = lines
      .filter((l) => l.item_id)
      .map((l) => ({
        item_id: Number(l.item_id),
        lot_category: l.lot_category || 'RM',
        pack_type: l.pack_type,
        qty_per_pack: l.qty_per_pack || '0',
        pack_count: Number(l.pack_count || 0),
        loose_qty: l.loose_qty || '0',
        quantity: l.quantity || '0',
        weight_kg: l.weight_kg || '0',
        rack_location: l.rack_location.trim(),
        qc_status: l.qc_status,
        generate_pieces: l.generate_pieces,
      }));
    if (cleanLines.length === 0) {
      setError('Add at least one received item.');
      return;
    }
    if (cleanLines.some((l) => Number(l.quantity) <= 0)) {
      setError('Every item row needs a quantity greater than 0.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const res = await request<GrnRecord>(`/companies/${company.id}/grns/`, {
        method: 'POST',
        body: JSON.stringify({
          date,
          supplier_id: supplierId ? Number(supplierId) : null,
          supplier_name: effSupplier,
          challan_no: challanNo.trim(),
          challan_date: challanNo.trim() ? (challanDate || date) : '',
          vehicle_lr_no: vehicleLr.trim(),
          cost_centre: defaultCostCentre,
          remarks: remarks.trim(),
          line_items: cleanLines,
        }),
      });
      setSavedGrn(res);
      onCreated(res);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save Inward GRN.');
    } finally {
      setSaving(false);
    }
  };

  if (stickerData) {
    return (
      <StickerPrinterModal
        company={company}
        lots={stickerData.allLots}
        initialLots={stickerData.grnLots}
        onClose={() => setStickerData(null)}
      />
    );
  }

  if (savedGrn) {
    return (
      <div className="modal-backdrop" onClick={onClose}>
        <section className="modal-card" style={{ maxWidth: '620px' }} onClick={(e) => e.stopPropagation()}>
          <div className="dialog-heading">
            <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px', color: '#15803d' }}>
              <CheckCircle2 size={20} /> Inward GRN Saved · {savedGrn.number}
            </h2>
            <button type="button" className="icon-button" onClick={onClose}><X size={16} /></button>
          </div>
          <p style={{ fontSize: '13px', color: '#334155', lineHeight: 1.55 }}>
            <strong>{savedGrn.supplier_name}</strong>{savedGrn.challan_no ? ` · Challan: ${savedGrn.challan_no}${savedGrn.challan_date ? ` (${savedGrn.challan_date})` : ''}` : ''}<br />
            Permanent FIFO Lot # &amp; <code>/1, /2…</code> stickers booked! <strong>Print stickers right now</strong>, paste on each roll/bag, and move goods to the Rack Zone immediately.<br />
            Sent to <strong>Approvals &amp; Query Hub</strong> for Manager/Accountant verification &amp; <strong>Buying → Pending GRNs</strong> for Purchase Bill conversion whenever ready.
          </p>
          {error && <div className="error-box" style={{ marginBottom: '10px' }}>{error}</div>}
          <div className="dialog-actions" style={{ justifyContent: 'flex-end', gap: '8px', flexWrap: 'wrap' }}>
            <button type="button" className="button secondary" onClick={() => printGrnGateSlip(company, savedGrn)}>
              <Printer size={14} /> Print Gate Slip
            </button>
            <button
              type="button"
              className="button primary"
              style={{ background: '#0369a1', borderColor: '#0369a1' }}
              disabled={loadingStickers}
              onClick={async () => {
                setLoadingStickers(true);
                setError('');
                try {
                  const data = await fetchGrnLots(company.id, savedGrn);
                  if (data.grnLots.length === 0) throw new Error('No GRN lots found to print.');
                  setStickerData(data);
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Could not load lot stickers.');
                } finally {
                  setLoadingStickers(false);
                }
              }}
            >
              <Printer size={14} /> {loadingStickers ? 'Loading Stickers…' : 'Print A4 Lot Stickers'}
            </button>
            <button type="button" className="button secondary" onClick={onClose}>Done</button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section className="modal-card" style={{ maxWidth: '980px' }} onClick={(e) => e.stopPropagation()}>
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">FACTORY GATE INWARD · NO RATES / NO GST</p>
            <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Truck size={20} /> + Inward / GRN (Challan-Wise)
            </h2>
          </div>
          <button type="button" className="icon-button" onClick={onClose}><X size={16} /></button>
        </div>
        <p className="muted" style={{ marginTop: 0, fontSize: '12.5px' }}>
          Record incoming raw material / stock against Supplier Challan without entering prices. Accounts adds Rate &amp; GST later in <strong>Buying → Pending GRNs</strong>.
        </p>

        {error && <div className="error-box" style={{ marginBottom: '12px' }}>{error}</div>}

        <form onSubmit={(e) => void handleSubmit(e)}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '10px', marginBottom: '12px' }}>
            <label>Received Date *<input type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></label>
            <label>
              Supplier (Master)
              <select
                value={supplierId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSupplierId(id);
                  const found = suppliers.find((s) => String(s.id) === id);
                  if (found) setSupplierName(found.name);
                }}
              >
                <option value="">— Select or type below —</option>
                {suppliers.filter((s) => s.party_type === 'SUPPLIER').map((s) => (
                  <option key={s.id} value={s.id}>{s.name}{s.city ? ` (${s.city})` : ''}</option>
                ))}
              </select>
            </label>
            <label>Supplier Name *<input required value={supplierName} onChange={(e) => setSupplierName(e.target.value)} placeholder="e.g. Gujarat Steel Corp" /></label>
            <label>Challan / DC No.<input value={challanNo} onChange={(e) => setChallanNo(e.target.value)} placeholder="e.g. DC-2027-045" /></label>
            <label>Challan Date<input type="date" value={challanDate} onChange={(e) => setChallanDate(e.target.value)} /></label>
            <label>Vehicle / LR No.<input value={vehicleLr} onChange={(e) => setVehicleLr(e.target.value)} placeholder="e.g. GJ-01-XX-1234" /></label>
            <label style={{ gridColumn: '1 / -1' }}>Remarks / Weighbridge<input value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Optional gate note" /></label>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <strong style={{ fontSize: '13px', color: '#0f172a' }}>Received Items ({lines.length})</strong>
            <button type="button" className="button secondary small-button" onClick={() => setLines((prev) => [...prev, emptyLine()])}>
              <Plus size={14} /> Add Item Row
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '14px' }}>
            {lines.map((row, idx) => {
              const itObj = items.find((i) => String(i.id) === row.item_id);
              return (
                <div key={idx} style={{ padding: '10px 12px', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '10px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <strong style={{ fontSize: '12px', color: '#0369a1' }}>Item #{idx + 1}{itObj ? ` · ${itObj.unit}` : ''}</strong>
                    {lines.length > 1 && (
                      <button type="button" className="icon-button" onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}><Trash2 size={14} /></button>
                    )}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, minmax(0, 1fr))', gap: '8px' }}>
                    <label style={{ gridColumn: 'span 3' }}>
                      Item *
                      <select
                        required
                        value={row.item_id}
                        onChange={(e) => {
                          const itId = e.target.value;
                          const found = items.find((i) => String(i.id) === itId);
                          updateLine(idx, { item_id: itId, lot_category: found ? defaultCatForItem(found) : row.lot_category });
                        }}
                      >
                        <option value="">Select item…</option>
                        {items.filter((i) => i.category !== 'UTILITY').map((i) => (
                          <option key={i.id} value={i.id}>{i.sku} · {i.name} ({i.unit})</option>
                        ))}
                      </select>
                    </label>
                    <label style={{ gridColumn: 'span 2' }}>
                      Category
                      <select value={row.lot_category} onChange={(e) => updateLine(idx, { lot_category: e.target.value })}>
                        <option value="RM">RM (Raw Material)</option>
                        <option value="FG">FG (Ready Goods)</option>
                        <option value="TDR">TDR (Trading)</option>
                        <option value="WIP">WIP</option>
                      </select>
                    </label>
                    <label>
                      Pack Type
                      <select value={row.pack_type} onChange={(e) => updateLine(idx, { pack_type: e.target.value })}>
                        <option value="">—</option>
                        {PACK_TYPE_OPTIONS.map((p) => <option key={p} value={p}>{p}</option>)}
                      </select>
                    </label>
                    <label>Qty/Pack<input type="number" min="0" step="0.001" placeholder="250" value={row.qty_per_pack} onChange={(e) => updateLine(idx, { qty_per_pack: e.target.value })} /></label>
                    <label>Full Packs<input type="number" min="0" step="1" placeholder="10" value={row.pack_count} onChange={(e) => updateLine(idx, { pack_count: e.target.value })} /></label>
                    <label>Loose Qty<input type="number" min="0" step="0.001" placeholder="0" value={row.loose_qty} onChange={(e) => updateLine(idx, { loose_qty: e.target.value })} /></label>
                    <label>Total Qty *<input type="number" min="0.001" step="0.001" required value={row.quantity} onChange={(e) => updateLine(idx, { quantity: e.target.value })} /></label>
                    <label>Rack / Bin<input placeholder="e.g. RACK-A2" value={row.rack_location} onChange={(e) => updateLine(idx, { rack_location: e.target.value })} /></label>
                    <label>Weight (Kg)<input type="number" min="0" step="0.01" placeholder="Opt." value={row.weight_kg} onChange={(e) => updateLine(idx, { weight_kg: e.target.value })} /></label>
                    <label style={{ gridColumn: 'span 2' }}>
                      QC Status
                      <select value={row.qc_status} onChange={(e) => updateLine(idx, { qc_status: e.target.value })}>
                        {QC_STATUS_OPTIONS.map((q) => <option key={q.value} value={q.value}>{q.label}</option>)}
                      </select>
                    </label>
                    <label
                      style={{
                        gridColumn: 'span 4',
                        display: 'grid',
                        gridTemplateColumns: '18px minmax(0, 1fr)',
                        alignItems: 'center',
                        gap: '8px',
                        paddingTop: '18px',
                        fontSize: '12.5px',
                        fontWeight: 600,
                        color: '#0f172a',
                        cursor: 'pointer',
                        margin: 0,
                      }}
                    >
                      <input
                        type="checkbox"
                        style={{ width: '16px', height: '16px', margin: 0, padding: 0 }}
                        checked={row.generate_pieces}
                        onChange={(e) => updateLine(idx, { generate_pieces: e.target.checked })}
                      />
                      <span style={{ whiteSpace: 'normal', lineHeight: 1.3 }}>
                        Auto-generate <code>/1, /2, /3…</code> sticker pieces (ready for A4 Sticker print!)
                      </span>
                    </label>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="dialog-actions" style={{ justifyContent: 'flex-end', gap: '8px' }}>
            <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="button primary" disabled={saving}>
              {saving ? 'Saving GRN…' : 'Save Inward GRN (No Rates · Send to Buying)'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
