import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Download, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { request } from './api';
import type { CompanyDetails } from './types';

type JwmEntry = {
  id: number;
  entry_no: string;
  date: string;
  entry_type: 'INWARD' | 'DISPATCH' | 'WASTAGE' | 'RETURN';
  party_id: number | null;
  party_name: string;
  challan_no: string;
  item_name: string;
  unit: string;
  quantity: string;
  lot_ref: string;
  notes: string;
  created_by: string;
};

type JwmBalance = {
  party_name: string;
  item_name: string;
  unit: string;
  inward: string;
  dispatch: string;
  wastage: string;
  returned: string;
  balance: string;
};

const todayIso = () => new Date().toISOString().slice(0, 10);
const csvCell = (val: unknown) => {
  let s = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

const TYPE_BADGE: Record<JwmEntry['entry_type'], { label: string; cls: string }> = {
  INWARD: { label: 'INWARD (RCVD)', cls: 'posted' },
  DISPATCH: { label: 'FG DISPATCH', cls: 'info' },
  WASTAGE: { label: 'WASTAGE', cls: 'unpaid' },
  RETURN: { label: 'RM RETURNED', cls: 'draft' },
};

export function JobWorkMaterialPanel({
  company,
  onMessage,
}: {
  company: CompanyDetails;
  onMessage: (value: string) => void;
}) {
  const canDelete = ['ADMIN', 'OWNER', 'MANAGER', 'GM', 'CEO'].includes(String(company.role || '').toUpperCase());
  const [entries, setEntries] = useState<JwmEntry[]>([]);
  const [balances, setBalances] = useState<JwmBalance[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    date: todayIso(),
    entry_type: 'INWARD' as JwmEntry['entry_type'],
    party_name: '',
    challan_no: '',
    item_name: '',
    unit: 'Kg',
    quantity: '',
    lot_ref: '',
    notes: '',
  });

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await request<{ entries: JwmEntry[]; balances: JwmBalance[] }>(
        `/companies/${company.id}/jobwork-materials/`,
      );
      setEntries(res.entries || []);
      setBalances(res.balances || []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load Job Work material register.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [company.id]);

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.party_name.trim() || !form.item_name.trim() || Number(form.quantity) <= 0) {
      setError('Enter Party Name, Item Name and Quantity > 0.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await request<{ entries: JwmEntry[]; balances: JwmBalance[] }>(
        `/companies/${company.id}/jobwork-materials/`,
        { method: 'POST', body: JSON.stringify(form) },
      );
      setEntries(res.entries || []);
      setBalances(res.balances || []);
      setForm({ ...form, challan_no: '', quantity: '', lot_ref: '', notes: '' });
      onMessage(`Job Work material entry saved for ${form.party_name.trim()} (${form.entry_type}).`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save entry.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (entry: JwmEntry) => {
    if (!window.confirm(`Delete ${entry.entry_no} (${entry.party_name} · ${entry.quantity} ${entry.unit})?`)) return;
    try {
      await request(`/companies/${company.id}/jobwork-materials/${entry.id}/`, { method: 'DELETE' });
      onMessage(`Deleted ${entry.entry_no}.`);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not delete entry.');
    }
  };

  const exportCsv = () => {
    const headers = ['Entry #', 'Date', 'Type', 'Party Name', 'Challan #', 'Item Name', 'Qty', 'Unit', 'Lot Ref', 'Notes', 'By'];
    const rows = entries.map((e) => [e.entry_no, e.date, e.entry_type, e.party_name, e.challan_no, e.item_name, e.quantity, e.unit, e.lot_ref, e.notes, e.created_by]);
    const csv = ['\uFEFF' + headers.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `JobWork_Party_Material_${company.code || 'COMPANY'}_${todayIso()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div style={{ marginTop: '18px', background: '#fff', border: '1px solid #bae6fd', borderRadius: '12px', padding: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '12px' }}>
        <div>
          <h3 style={{ margin: 0, color: '#0369a1' }}>Job Work Party-Material Register (Own Stock થી અલગ · ITC-04 Style)</h3>
          <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: '#475569' }}>
            Track customer-supplied material separately: <strong>Inward − FG Dispatch − Wastage − Returned = Balance Held for Party</strong> (zero GL/own-stock impact).
          </p>
        </div>
        <div className="button-row" style={{ gap: '8px' }}>
          <button type="button" className="button secondary small-button" onClick={() => void load()}><RefreshCw size={13} /> Refresh</button>
          <button type="button" className="button secondary small-button" disabled={entries.length === 0} onClick={exportCsv}><Download size={13} /> Export CSV</button>
        </div>
      </div>

      {error && <div className="error-box" style={{ marginBottom: '10px' }}>{error}</div>}

      {/* Quick Entry Form */}
      <form onSubmit={(e) => void handleAdd(e)} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '12px', marginBottom: '14px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '8px', marginBottom: '8px' }}>
          <label style={{ fontSize: '11.5px', fontWeight: 700 }}>Date<input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>
          <label style={{ fontSize: '11.5px', fontWeight: 700 }}>
            Movement Type
            <select value={form.entry_type} onChange={(e) => setForm({ ...form, entry_type: e.target.value as any })}>
              <option value="INWARD">Inward (Received from Party)</option>
              <option value="DISPATCH">FG Dispatch (to Party)</option>
              <option value="WASTAGE">Process Wastage / Scrap</option>
              <option value="RETURN">RM Returned Unused</option>
            </select>
          </label>
          <label style={{ fontSize: '11.5px', fontWeight: 700 }}>Party Name *<input required placeholder="e.g. Patel Textiles" value={form.party_name} onChange={(e) => setForm({ ...form, party_name: e.target.value })} /></label>
          <label style={{ fontSize: '11.5px', fontWeight: 700 }}>Item Name *<input required placeholder="e.g. Grey Cotton Fabric" value={form.item_name} onChange={(e) => setForm({ ...form, item_name: e.target.value })} /></label>
          <label style={{ fontSize: '11.5px', fontWeight: 700 }}>Qty *<input required type="number" min="0.001" step="0.001" placeholder="500" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} /></label>
          <label style={{ fontSize: '11.5px', fontWeight: 700 }}>Unit<input value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} placeholder="Kg / Mtr / Nos" /></label>
          <label style={{ fontSize: '11.5px', fontWeight: 700 }}>Challan #<input placeholder="Party / JW Ch #" value={form.challan_no} onChange={(e) => setForm({ ...form, challan_no: e.target.value })} /></label>
          <label style={{ fontSize: '11.5px', fontWeight: 700 }}>Lot / Rack Ref<input placeholder="e.g. JW-RACK-1" value={form.lot_ref} onChange={(e) => setForm({ ...form, lot_ref: e.target.value })} /></label>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <input style={{ flex: '1 1 240px' }} placeholder="Notes / process remark (optional)" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          <button type="submit" className="button primary" disabled={busy}><Plus size={14} /> {busy ? 'Saving…' : 'Record Party Material'}</button>
        </div>
      </form>

      {/* Live Balances */}
      {balances.length > 0 && (
        <div style={{ marginBottom: '14px' }}>
          <div style={{ fontSize: '12px', fontWeight: 800, color: '#0f172a', marginBottom: '6px' }}>
            Live Party Material Balances (Held in Godown)
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Party Name</th>
                  <th>Item</th>
                  <th style={{ textAlign: 'right' }}>Inward (+)</th>
                  <th style={{ textAlign: 'right' }}>Dispatch (−)</th>
                  <th style={{ textAlign: 'right' }}>Wastage (−)</th>
                  <th style={{ textAlign: 'right' }}>Returned (−)</th>
                  <th style={{ textAlign: 'right' }}>Balance Held</th>
                </tr>
              </thead>
              <tbody>
                {balances.map((b, idx) => (
                  <tr key={idx}>
                    <td><strong>{b.party_name}</strong></td>
                    <td>{b.item_name} ({b.unit})</td>
                    <td style={{ textAlign: 'right', color: '#15803d', fontWeight: 600 }}>+{Number(b.inward)}</td>
                    <td style={{ textAlign: 'right', color: '#0369a1' }}>−{Number(b.dispatch)}</td>
                    <td style={{ textAlign: 'right', color: '#b91c1c' }}>−{Number(b.wastage)}</td>
                    <td style={{ textAlign: 'right', color: '#b45309' }}>−{Number(b.returned)}</td>
                    <td style={{ textAlign: 'right', fontWeight: 800, color: Number(b.balance) > 0 ? '#0f172a' : '#15803d' }}>
                      {Number(b.balance)} {b.unit}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Entries Table */}
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Entry #</th>
              <th>Date</th>
              <th>Type</th>
              <th>Party Name</th>
              <th>Item</th>
              <th>Challan / Lot</th>
              <th style={{ textAlign: 'right' }}>Qty</th>
              <th>Notes</th>
              {canDelete && <th>Action</th>}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={9} style={{ textAlign: 'center', padding: '18px' }}>Loading…</td></tr>
            ) : entries.length === 0 ? (
              <tr><td colSpan={9} style={{ textAlign: 'center', padding: '18px', color: '#64748b' }}>No party-material entries yet. Record your first received material above.</td></tr>
            ) : entries.map((e) => {
              const badge = TYPE_BADGE[e.entry_type];
              return (
                <tr key={e.id}>
                  <td className="mono" style={{ fontWeight: 700 }}>{e.entry_no}</td>
                  <td>{e.date}</td>
                  <td><span className={`status ${badge.cls}`}>{badge.label}</span></td>
                  <td><strong>{e.party_name}</strong></td>
                  <td>{e.item_name}</td>
                  <td className="muted" style={{ fontSize: '12px' }}>{[e.challan_no ? `Ch: ${e.challan_no}` : '', e.lot_ref].filter(Boolean).join(' · ') || '—'}</td>
                  <td style={{ textAlign: 'right', fontWeight: 700 }}>{Number(e.quantity)} {e.unit}</td>
                  <td style={{ fontSize: '12px' }}>{e.notes || '—'}</td>
                  {canDelete && (
                    <td>
                      <button type="button" className="button danger small-button" onClick={() => void handleDelete(e)}><Trash2 size={12} /></button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
