import React, { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Landmark, Plus, X } from 'lucide-react';
import { request } from './api';
import type { CompanyDetails } from './types';

interface LoanRepaymentRow {
  id: number;
  payment_date: string;
  principal_paid: string;
  interest_paid: string;
  total_paid: string;
  bank_account_code: string;
  payment_ref: string;
  notes: string;
  voucher_no: string;
}

interface LoanRow {
  id: number;
  loan_code: string;
  lender_name: string;
  loan_type: string;
  loan_type_label: string;
  principal_amount: string;
  principal_repaid: string;
  interest_paid: string;
  outstanding: string;
  interest_rate: string;
  start_date: string;
  due_date: string;
  status: 'ACTIVE' | 'CLOSED';
  notes: string;
  received_voucher_no: string;
  repayments: LoanRepaymentRow[];
}

interface LoanSummary {
  total_borrowed: string;
  total_repaid: string;
  total_interest: string;
  total_outstanding: string;
  active_count: number;
}

interface BankAccOption {
  code: string;
  name: string;
  is_cash_or_bank?: boolean;
}

const LOAN_TYPES = [
  { value: 'BANK_LOAN', label: 'Bank Term Loan' },
  { value: 'PRIVATE_LOAN', label: 'Private / Unsecured Loan' },
  { value: 'EQUIPMENT_FINANCE', label: 'Equipment / Asset Finance' },
  { value: 'DIRECTOR_LOAN', label: 'Owner / Director Loan' },
  { value: 'CREDIT_LINE', label: 'Working Capital / Credit Line' },
  { value: 'OTHER', label: 'Other Borrowed Fund' },
];

export function LoansPanel({
  company,
  costCentre,
  onMessage,
  onRefresh,
}: {
  company: CompanyDetails;
  costCentre: string;
  onMessage: (msg: string) => void;
  onRefresh: () => Promise<void>;
}) {
  const fmt = new Intl.NumberFormat(company.currency === 'INR' ? 'en-IN' : undefined, {
    style: 'currency',
    currency: company.currency || 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const [loans, setLoans] = useState<LoanRow[]>([]);
  const [summary, setSummary] = useState<LoanSummary>({
    total_borrowed: '0.00',
    total_repaid: '0.00',
    total_interest: '0.00',
    total_outstanding: '0.00',
    active_count: 0,
  });
  const [bankAccounts, setBankAccounts] = useState<BankAccOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const [showAdd, setShowAdd] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    lender_name: '',
    loan_type: 'BANK_LOAN',
    principal_amount: '',
    interest_rate: '0',
    start_date: new Date().toISOString().slice(0, 10),
    due_date: '',
    bank_account_code: '1000',
    notes: '',
    post_to_gl: true,
  });

  const [repayTarget, setRepayTarget] = useState<LoanRow | null>(null);
  const [repayForm, setRepayForm] = useState({
    payment_date: new Date().toISOString().slice(0, 10),
    principal_paid: '',
    interest_paid: '0',
    bank_account_code: '1000',
    payment_ref: '',
    notes: '',
  });

  const canWrite = ['ADMIN', 'OWNER', 'ACCOUNTANT', 'CA', 'CEO', 'GM', 'MANAGER'].includes(
    String(company.role || '').toUpperCase(),
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [loanRes, ledgerRes] = await Promise.all([
        request<{ loans: LoanRow[]; summary: LoanSummary }>(`/companies/${company.id}/loans/`),
        request<{ accounts?: BankAccOption[] }>(`/companies/${company.id}/ledger/`).catch(() => ({ accounts: [] })),
      ]);
      setLoans(loanRes.loans || []);
      if (loanRes.summary) setSummary(loanRes.summary);
      const banks = (ledgerRes.accounts || []).filter((a) => a.is_cash_or_bank);
      setBankAccounts(banks.length > 0 ? banks : [{ code: '1000', name: 'Bank' }, { code: '1010', name: 'Cash-in-Hand' }]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to load loans.');
    } finally {
      setLoading(false);
    }
  }, [company.id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const submitAddLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const created = await request<LoanRow>(`/companies/${company.id}/loans/`, {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          cost_centre: costCentre || 'HO',
        }),
      });
      setShowAdd(false);
      setForm({
        lender_name: '',
        loan_type: 'BANK_LOAN',
        principal_amount: '',
        interest_rate: '0',
        start_date: new Date().toISOString().slice(0, 10),
        due_date: '',
        bank_account_code: bankAccounts[0]?.code || '1000',
        notes: '',
        post_to_gl: true,
      });
      onMessage(`Loan ${created.loan_code} (${created.lender_name}) recorded${created.received_voucher_no ? ` · Posted ${created.received_voucher_no}` : ''}.`);
      await Promise.all([loadData(), onRefresh()]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save loan.');
    } finally {
      setBusy(false);
    }
  };

  const submitRepayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repayTarget) return;
    setBusy(true);
    setError('');
    try {
      const updated = await request<LoanRow>(`/companies/${company.id}/loans/${repayTarget.id}/repay/`, {
        method: 'POST',
        body: JSON.stringify({
          ...repayForm,
          cost_centre: costCentre || 'HO',
        }),
      });
      setRepayTarget(null);
      onMessage(`Repayment posted on ${updated.loan_code} — Outstanding: ${fmt.format(Number(updated.outstanding))}`);
      await Promise.all([loadData(), onRefresh()]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not record repayment.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel" style={{ marginTop: '14px' }}>
      <div className="panel-heading">
        <div>
          <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Landmark size={18} /> Loans &amp; Borrowed Funds Tracker
          </h3>
          <p>
            Track bank loans, private loans, equipment finance &amp; owner loans with automatic balanced double-entry GL (Principal 2000 &amp; Interest 5400).
          </p>
        </div>
        {canWrite && (
          <button type="button" className="button primary small-button" onClick={() => setShowAdd(true)}>
            <Plus size={14} /> Add Loan / Borrowed Fund
          </button>
        )}
      </div>

      {error && <div className="error-box" style={{ marginBottom: '12px' }}>{error}</div>}

      <div className="opening-cards" style={{ marginBottom: '14px', marginTop: '4px' }}>
        <div style={{ borderLeft: '4px solid #0284c7', background: '#fff' }}>
          <strong>TOTAL BORROWED</strong>
          <small style={{ fontSize: '18px', fontWeight: 800, color: '#0284c7', fontVariantNumeric: 'tabular-nums' }}>{fmt.format(Number(summary.total_borrowed || 0))}</small>
          <small>Cumulative principal received</small>
        </div>
        <div style={{ borderLeft: '4px solid #16a34a', background: '#fff' }}>
          <strong>PRINCIPAL REPAID</strong>
          <small style={{ fontSize: '18px', fontWeight: 800, color: '#15803d', fontVariantNumeric: 'tabular-nums' }}>{fmt.format(Number(summary.total_repaid || 0))}</small>
          <small>Posted against 2000 Loans Payable</small>
        </div>
        <div style={{ borderLeft: '4px solid #d97706', background: '#fff' }}>
          <strong>INTEREST PAID</strong>
          <small style={{ fontSize: '18px', fontWeight: 800, color: '#b45309', fontVariantNumeric: 'tabular-nums' }}>{fmt.format(Number(summary.total_interest || 0))}</small>
          <small>Booked to 5400 Finance Charges</small>
        </div>
        <div style={{ borderLeft: '4px solid #7c3aed', background: '#fff' }}>
          <strong>OUTSTANDING ({summary.active_count} ACTIVE)</strong>
          <small style={{ fontSize: '18px', fontWeight: 800, color: '#7c3aed', fontVariantNumeric: 'tabular-nums' }}>{fmt.format(Number(summary.total_outstanding || 0))}</small>
          <small>Remaining principal payable</small>
        </div>
      </div>

      {loading ? (
        <p style={{ color: '#64748b', fontSize: '13px' }}>Loading loans…</p>
      ) : loans.length === 0 ? (
        <p style={{ color: '#64748b', fontSize: '13px', padding: '12px 0' }}>
          No loans or borrowed funds recorded yet. Click <strong>+ Add Loan / Borrowed Fund</strong> to track a loan with auto-GL posting.
        </p>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th style={{ width: '32px' }}></th>
                <th>Loan #</th>
                <th>Lender</th>
                <th>Type</th>
                <th>Rate %</th>
                <th>Borrowed</th>
                <th>Repaid</th>
                <th>Outstanding</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {loans.map((ln) => {
                const isOpen = expandedId === ln.id;
                return (
                  <React.Fragment key={ln.id}>
                    <tr>
                      <td>
                        <button
                          type="button"
                          className="icon-button"
                          onClick={() => setExpandedId(isOpen ? null : ln.id)}
                          aria-label="Toggle repayments"
                        >
                          {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        </button>
                      </td>
                      <td className="mono">
                        <strong>{ln.loan_code}</strong>
                        {ln.received_voucher_no && (
                          <div style={{ fontSize: '10.5px', color: '#64748b' }}>{ln.received_voucher_no}</div>
                        )}
                      </td>
                      <td>
                        <strong>{ln.lender_name}</strong>
                        <div style={{ fontSize: '11px', color: '#64748b' }}>
                          {ln.start_date}{ln.due_date ? ` → ${ln.due_date}` : ''}
                        </div>
                      </td>
                      <td>{ln.loan_type_label}</td>
                      <td>{Number(ln.interest_rate || 0).toFixed(2)}%</td>
                      <td className="mono">{fmt.format(Number(ln.principal_amount))}</td>
                      <td className="mono">{fmt.format(Number(ln.principal_repaid))}</td>
                      <td className="mono" style={{ fontWeight: 700, color: Number(ln.outstanding) > 0 ? '#7c3aed' : '#15803d' }}>
                        {fmt.format(Number(ln.outstanding))}
                      </td>
                      <td>
                        <span className={`status ${ln.status === 'CLOSED' ? 'posted' : 'draft'}`}>
                          {ln.status}
                        </span>
                      </td>
                      <td>
                        {canWrite && ln.status === 'ACTIVE' && Number(ln.outstanding) > 0 ? (
                          <button
                            type="button"
                            className="button primary small-button"
                            onClick={() => {
                              setRepayTarget(ln);
                              setRepayForm({
                                payment_date: new Date().toISOString().slice(0, 10),
                                principal_paid: '',
                                interest_paid: '0',
                                bank_account_code: bankAccounts[0]?.code || '1000',
                                payment_ref: '',
                                notes: '',
                              });
                            }}
                          >
                            Repay / EMI
                          </button>
                        ) : (
                          <span style={{ fontSize: '11px', color: '#64748b' }}>Settled</span>
                        )}
                      </td>
                    </tr>
                    {isOpen && (
                      <tr>
                        <td colSpan={10} style={{ background: '#f8fafc', padding: '10px 16px' }}>
                          {ln.notes && <div style={{ fontSize: '12px', color: '#475569', marginBottom: '8px' }}><strong>Notes:</strong> {ln.notes}</div>}
                          {ln.repayments.length === 0 ? (
                            <div style={{ fontSize: '12px', color: '#64748b' }}>No repayments posted yet for {ln.loan_code}.</div>
                          ) : (
                            <table style={{ fontSize: '12px', margin: 0 }}>
                              <thead>
                                <tr>
                                  <th>Date</th>
                                  <th>Voucher #</th>
                                  <th>Principal</th>
                                  <th>Interest</th>
                                  <th>Total Paid</th>
                                  <th>Account</th>
                                  <th>Ref / Notes</th>
                                </tr>
                              </thead>
                              <tbody>
                                {ln.repayments.map((rep) => (
                                  <tr key={rep.id}>
                                    <td>{rep.payment_date}</td>
                                    <td className="mono">{rep.voucher_no || '—'}</td>
                                    <td className="mono">{fmt.format(Number(rep.principal_paid))}</td>
                                    <td className="mono">{fmt.format(Number(rep.interest_paid))}</td>
                                    <td className="mono"><strong>{fmt.format(Number(rep.total_paid))}</strong></td>
                                    <td className="mono">{rep.bank_account_code}</td>
                                    <td>{[rep.payment_ref, rep.notes].filter(Boolean).join(' · ') || '—'}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {showAdd && (
        <div className="overlay" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setShowAdd(false); }}>
          <section className="dialog" role="dialog" aria-modal="true" style={{ maxWidth: '520px' }}>
            <div className="dialog-heading">
              <div>
                <p className="eyebrow">{company.name}</p>
                <h3>Add Loan / Borrowed Fund</h3>
              </div>
              <button type="button" className="icon-button" onClick={() => setShowAdd(false)}><X size={18} /></button>
            </div>
            <form className="form-grid" onSubmit={(e) => void submitAddLoan(e)}>
              <label>Lender Name *
                <input required value={form.lender_name} onChange={(e) => setForm({ ...form, lender_name: e.target.value })} placeholder="e.g. Bank / Finance Co / Director Name" />
              </label>
              <label>Loan Type
                <select value={form.loan_type} onChange={(e) => setForm({ ...form, loan_type: e.target.value })}>
                  {LOAN_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </label>
              <label>Principal Amount ({company.currency}) *
                <input type="number" step="0.01" min="0.01" required value={form.principal_amount} onChange={(e) => setForm({ ...form, principal_amount: e.target.value })} />
              </label>
              <label>Interest Rate (% / year)
                <input type="number" step="0.01" min="0" max="100" value={form.interest_rate} onChange={(e) => setForm({ ...form, interest_rate: e.target.value })} />
              </label>
              <label>Start Date
                <input type="date" required value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} />
              </label>
              <label>Due / Maturity Date (optional)
                <input type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} />
              </label>
              <label>Deposit Into Bank / Cash Account
                <select value={form.bank_account_code} onChange={(e) => setForm({ ...form, bank_account_code: e.target.value })} disabled={!form.post_to_gl}>
                  {bankAccounts.map((b) => <option key={b.code} value={b.code}>{b.code} — {b.name}</option>)}
                </select>
              </label>
              <label style={{ gridColumn: '1 / -1' }}>Notes
                <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Agreement ref, EMI date, collateral note…" />
              </label>
              <label style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                <input type="checkbox" checked={form.post_to_gl} onChange={(e) => setForm({ ...form, post_to_gl: e.target.checked })} />
                <span>Post receipt directly to General Ledger (Dr Bank/Cash, Cr 2000 Loans Payable)</span>
              </label>
              <div className="dialog-actions" style={{ gridColumn: '1 / -1' }}>
                <button type="button" className="button secondary" onClick={() => setShowAdd(false)}>Cancel</button>
                <button type="submit" className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save Loan'}</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {repayTarget && (
        <div className="overlay" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setRepayTarget(null); }}>
          <section className="dialog" role="dialog" aria-modal="true" style={{ maxWidth: '500px' }}>
            <div className="dialog-heading">
              <div>
                <p className="eyebrow">{repayTarget.loan_code} · Outstanding: {fmt.format(Number(repayTarget.outstanding))}</p>
                <h3>Repay Loan — {repayTarget.lender_name}</h3>
              </div>
              <button type="button" className="icon-button" onClick={() => setRepayTarget(null)}><X size={18} /></button>
            </div>
            <form className="form-grid" onSubmit={(e) => void submitRepayment(e)}>
              <label>Payment Date
                <input type="date" required value={repayForm.payment_date} onChange={(e) => setRepayForm({ ...repayForm, payment_date: e.target.value })} />
              </label>
              <label>Paid From Account
                <select value={repayForm.bank_account_code} onChange={(e) => setRepayForm({ ...repayForm, bank_account_code: e.target.value })}>
                  {bankAccounts.map((b) => <option key={b.code} value={b.code}>{b.code} — {b.name}</option>)}
                </select>
              </label>
              <label>Principal Paid (max {repayTarget.outstanding})
                <input type="number" step="0.01" min="0" max={repayTarget.outstanding} value={repayForm.principal_paid} onChange={(e) => setRepayForm({ ...repayForm, principal_paid: e.target.value })} placeholder="0.00" />
              </label>
              <label>Interest / Finance Charge
                <input type="number" step="0.01" min="0" value={repayForm.interest_paid} onChange={(e) => setRepayForm({ ...repayForm, interest_paid: e.target.value })} placeholder="0.00" />
              </label>
              <label>Ref / UTR / Cheque #
                <input value={repayForm.payment_ref} onChange={(e) => setRepayForm({ ...repayForm, payment_ref: e.target.value })} />
              </label>
              <label>Notes
                <input value={repayForm.notes} onChange={(e) => setRepayForm({ ...repayForm, notes: e.target.value })} />
              </label>
              <div style={{ gridColumn: '1 / -1', fontSize: '12px', background: '#f8fafc', padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1' }}>
                Total Debit to Bank/Cash: <strong>{fmt.format((Number(repayForm.principal_paid) || 0) + (Number(repayForm.interest_paid) || 0))}</strong>
                <span style={{ color: '#64748b', marginLeft: '8px' }}>(Dr 2000 Principal · Dr 5400 Interest)</span>
              </div>
              <div className="dialog-actions" style={{ gridColumn: '1 / -1' }}>
                <button type="button" className="button secondary" onClick={() => setRepayTarget(null)}>Cancel</button>
                <button type="submit" className="button primary" disabled={busy}>{busy ? 'Posting…' : 'Post Repayment'}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
