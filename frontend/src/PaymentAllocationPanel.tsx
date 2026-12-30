import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link2, Trash2, Wand2, X } from 'lucide-react';
import { request } from './api';
import type { CompanyDetails } from './types';

interface OpenInvoiceRow {
  id: number;
  number: string;
  date: string;
  due_date: string;
  party_id: number | null;
  party_name: string;
  gross_amount: string;
  allocated_total: string;
  balance_due: string;
  payment_status: string;
}

interface AllocationItem {
  id: number;
  invoice_voucher_id: number;
  invoice_number: string;
  allocated_amount: string;
  notes: string;
  created_at: string;
}

interface PaymentAllocRow {
  id: number;
  number: string;
  date: string;
  party_id: number | null;
  party_name: string;
  gross_amount: string;
  allocated_total: string;
  unallocated_amount: string;
  utr_or_cheque: string;
  allocations: AllocationItem[];
}

export function PaymentAllocationPanel({
  company,
  onMessage,
  onRefresh,
  refreshKey,
}: {
  company: CompanyDetails;
  onMessage: (msg: string) => void;
  onRefresh: () => Promise<void>;
  refreshKey?: number;
}) {
  const fmt = new Intl.NumberFormat(company.currency === 'INR' ? 'en-IN' : undefined, {
    style: 'currency',
    currency: company.currency || 'USD',
    minimumFractionDigits: 2,
  });

  const [kind, setKind] = useState<'RECEIVABLE' | 'PAYABLE'>('RECEIVABLE');
  const [openInvoices, setOpenInvoices] = useState<OpenInvoiceRow[]>([]);
  const [payments, setPayments] = useState<PaymentAllocRow[]>([]);
  const [summary, setSummary] = useState({ total_open_due: '0.00', total_unallocated: '0.00' });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [activePay, setActivePay] = useState<PaymentAllocRow | null>(null);
  const [draftAmts, setDraftAmts] = useState<Record<number, string>>({});

  const canAllocate = ['ADMIN', 'OWNER', 'ACCOUNTANT', 'CA', 'MANAGER', 'GM', 'CEO'].includes(
    String(company.role || '').toUpperCase(),
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await request<{
        open_invoices: OpenInvoiceRow[];
        payments: PaymentAllocRow[];
        summary: { total_open_due: string; total_unallocated: string };
      }>(`/companies/${company.id}/payment-allocations/?type=${kind}`);
      setOpenInvoices(res.open_invoices || []);
      setPayments(res.payments || []);
      setSummary(res.summary || { total_open_due: '0.00', total_unallocated: '0.00' });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to load payment allocations.');
    } finally {
      setLoading(false);
    }
  }, [company.id, kind]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshKey]);

  const matchingInvoices = useMemo(() => {
    if (!activePay || !activePay.party_id) return [];
    return openInvoices.filter((inv) => inv.party_id === activePay.party_id);
  }, [activePay, openInvoices]);

  const draftTotal = useMemo(
    () => Object.values(draftAmts).reduce((s, v) => s + (Number(v) > 0 ? Number(v) : 0), 0),
    [draftAmts],
  );

  const autoFillFifo = () => {
    if (!activePay) return;
    let remaining = Number(activePay.unallocated_amount || 0);
    const next: Record<number, string> = {};
    for (const inv of matchingInvoices) {
      if (remaining <= 0.004) break;
      const due = Number(inv.balance_due || 0);
      const take = Math.min(remaining, due);
      if (take > 0) {
        next[inv.id] = take.toFixed(2);
        remaining -= take;
      }
    }
    setDraftAmts(next);
  };

  const submitAlloc = async () => {
    if (!activePay) return;
    const allocations = Object.entries(draftAmts)
      .filter(([, val]) => Number(val) > 0)
      .map(([invId, val]) => ({ invoice_voucher_id: Number(invId), amount: Number(val).toFixed(2) }));
    if (allocations.length === 0) {
      setError('Enter an amount against at least one open invoice.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await request(`/companies/${company.id}/payment-allocations/`, {
        method: 'POST',
        body: JSON.stringify({ payment_voucher_id: activePay.id, allocations }),
      });
      setActivePay(null);
      setDraftAmts({});
      onMessage(`Allocated ${fmt.format(draftTotal)} from ${activePay.number} to ${allocations.length} invoice(s).`);
      await Promise.all([loadData(), onRefresh()]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Allocation failed.');
    } finally {
      setBusy(false);
    }
  };

  const unlinkAllocation = async (allocId: number, invNo: string, payNo: string) => {
    setBusy(true);
    setError('');
    try {
      await request(`/companies/${company.id}/payment-allocations/${allocId}/`, { method: 'DELETE' });
      onMessage(`Unlinked ${payNo} from ${invNo}. Invoice status updated.`);
      await Promise.all([loadData(), onRefresh()]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not unlink allocation.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel" style={{ marginTop: '14px' }}>
      <div className="panel-heading">
        <div>
          <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Link2 size={18} /> Bill-by-Bill Payment Allocation (Settle Invoices)
          </h3>
          <p>
            Link posted Receipts/Payments against exact open Sales/Purchase invoices. Updates <strong>PAID / PARTIAL / UNPAID</strong> status &amp; live <strong>AR/AP Aging</strong> automatically.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            type="button"
            className={kind === 'RECEIVABLE' ? 'button primary small-button' : 'button secondary small-button'}
            onClick={() => { setKind('RECEIVABLE'); setActivePay(null); setDraftAmts({}); }}
          >
            Customer Receipts (REC ↔ SAL)
          </button>
          <button
            type="button"
            className={kind === 'PAYABLE' ? 'button primary small-button' : 'button secondary small-button'}
            onClick={() => { setKind('PAYABLE'); setActivePay(null); setDraftAmts({}); }}
          >
            Supplier Payments (PAY ↔ PUR)
          </button>
        </div>
      </div>

      {error && <div className="error-box" style={{ marginBottom: '12px' }}>{error}</div>}

      <div className="opening-cards" style={{ marginBottom: '14px', marginTop: '4px' }}>
        <div style={{ borderLeft: '4px solid #0284c7', background: '#fff' }}>
          <strong>OPEN {kind === 'RECEIVABLE' ? 'RECEIVABLE' : 'PAYABLE'} BALANCE</strong>
          <small style={{ fontSize: '18px', fontWeight: 800, color: '#0284c7', fontVariantNumeric: 'tabular-nums' }}>{fmt.format(Number(summary.total_open_due || 0))}</small>
          <small>Unsettled balance across open invoices</small>
        </div>
        <div style={{ borderLeft: '4px solid #d97706', background: '#fff' }}>
          <strong>UNALLOCATED {kind === 'RECEIVABLE' ? 'RECEIPTS' : 'PAYMENTS'}</strong>
          <small style={{ fontSize: '18px', fontWeight: 800, color: '#b45309', fontVariantNumeric: 'tabular-nums' }}>{fmt.format(Number(summary.total_unallocated || 0))}</small>
          <small>Available on-account balance to knock off</small>
        </div>
      </div>

      {loading ? (
        <p style={{ color: '#64748b', fontSize: '13px' }}>Loading allocations…</p>
      ) : payments.length === 0 ? (
        <p style={{ color: '#64748b', fontSize: '13px' }}>
          No posted party {kind === 'RECEIVABLE' ? 'receipts (REC)' : 'payments (PAY)'} yet. Record a payment above to allocate bill-by-bill.
        </p>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Voucher #</th>
                <th>Date</th>
                <th>Party</th>
                <th>Amount</th>
                <th>Allocated</th>
                <th>Unallocated</th>
                <th>Linked Invoices</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {payments.map((p) => (
                <tr key={p.id}>
                  <td className="mono">
                    <strong>{p.number}</strong>
                    {p.utr_or_cheque && <div style={{ fontSize: '10.5px', color: '#64748b' }}>{p.utr_or_cheque}</div>}
                  </td>
                  <td>{p.date}</td>
                  <td>{p.party_name}</td>
                  <td className="mono">{fmt.format(Number(p.gross_amount))}</td>
                  <td className="mono">{fmt.format(Number(p.allocated_total))}</td>
                  <td className="mono" style={{ fontWeight: 700, color: Number(p.unallocated_amount) > 0 ? '#b45309' : '#15803d' }}>
                    {fmt.format(Number(p.unallocated_amount))}
                  </td>
                  <td>
                    {p.allocations.length === 0 ? (
                      <span style={{ fontSize: '11.5px', color: '#64748b' }}>On Account</span>
                    ) : (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                        {p.allocations.map((a) => (
                          <span
                            key={a.id}
                            style={{
                              display: 'inline-flex', alignItems: 'center', gap: '4px',
                              fontSize: '11px', padding: '2px 7px', borderRadius: '999px',
                              background: '#e0f2fe', color: '#0369a1', fontWeight: 600,
                            }}
                          >
                            {a.invoice_number}: {fmt.format(Number(a.allocated_amount))}
                            {canAllocate && (
                              <button
                                type="button"
                                title="Unlink allocation"
                                disabled={busy}
                                onClick={() => void unlinkAllocation(a.id, a.invoice_number, p.number)}
                                style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#dc2626', padding: 0, display: 'inline-flex' }}
                              >
                                <Trash2 size={11} />
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                    )}
                  </td>
                  <td>
                    {canAllocate && Number(p.unallocated_amount) > 0 ? (
                      <button
                        type="button"
                        className="button primary small-button"
                        onClick={() => { setActivePay(p); setDraftAmts({}); setError(''); }}
                      >
                        Allocate
                      </button>
                    ) : (
                      <span style={{ fontSize: '11px', color: '#15803d', fontWeight: 600 }}>Fully Set</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {activePay && (
        <div className="overlay" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setActivePay(null); }}>
          <section className="dialog" role="dialog" aria-modal="true" style={{ maxWidth: '640px' }}>
            <div className="dialog-heading">
              <div>
                <p className="eyebrow">{activePay.party_name} · Available: {fmt.format(Number(activePay.unallocated_amount))}</p>
                <h3>Allocate {activePay.number} Against Open Invoices</h3>
              </div>
              <button type="button" className="icon-button" onClick={() => setActivePay(null)}><X size={18} /></button>
            </div>

            {matchingInvoices.length === 0 ? (
              <p style={{ color: '#64748b', fontSize: '13px', padding: '12px 0' }}>
                No open {kind === 'RECEIVABLE' ? 'Sales' : 'Purchase'} invoices found for <strong>{activePay.party_name}</strong>.
              </p>
            ) : (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '12.5px', color: '#334155' }}>
                    Selected total: <strong style={{ color: draftTotal > Number(activePay.unallocated_amount) + 0.004 ? '#dc2626' : '#15803d' }}>{fmt.format(draftTotal)}</strong> / {fmt.format(Number(activePay.unallocated_amount))}
                  </span>
                  <button type="button" className="button secondary small-button" onClick={autoFillFifo}>
                    <Wand2 size={13} /> Auto-Fill (FIFO Oldest)
                  </button>
                </div>
                <div className="table-scroll" style={{ maxHeight: '300px', overflowY: 'auto' }}>
                  <table>
                    <thead>
                      <tr>
                        <th>Invoice #</th>
                        <th>Date / Due</th>
                        <th>Total</th>
                        <th>Balance Due</th>
                        <th>Status</th>
                        <th style={{ width: '130px' }}>Allocate Amt</th>
                      </tr>
                    </thead>
                    <tbody>
                      {matchingInvoices.map((inv) => (
                        <tr key={inv.id}>
                          <td className="mono"><strong>{inv.number}</strong></td>
                          <td style={{ fontSize: '12px' }}>{inv.date}<div style={{ color: '#64748b' }}>Due: {inv.due_date}</div></td>
                          <td className="mono">{fmt.format(Number(inv.gross_amount))}</td>
                          <td className="mono"><strong>{fmt.format(Number(inv.balance_due))}</strong></td>
                          <td><span className="status draft">{inv.payment_status}</span></td>
                          <td>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              max={inv.balance_due}
                              value={draftAmts[inv.id] ?? ''}
                              placeholder="0.00"
                              onChange={(e) => setDraftAmts({ ...draftAmts, [inv.id]: e.target.value })}
                              style={{ width: '110px' }}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            <div className="dialog-actions" style={{ marginTop: '14px' }}>
              <button type="button" className="button secondary" onClick={() => setActivePay(null)}>Cancel</button>
              {matchingInvoices.length > 0 && (
                <button
                  type="button"
                  className="button primary"
                  disabled={busy || draftTotal <= 0 || draftTotal > Number(activePay.unallocated_amount) + 0.004}
                  onClick={() => void submitAlloc()}
                >
                  {busy ? 'Allocating…' : 'Allocate & Settle'}
                </button>
              )}
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
