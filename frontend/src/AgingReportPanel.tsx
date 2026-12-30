import { useEffect, useState } from 'react';
import { Download, Mail, MessageCircle, RefreshCw, X } from 'lucide-react';
import { request } from './api';
import {
  buildMailtoUrl, buildPaymentReminderMsg, buildWhatsAppUrl, type CommLang,
} from './commTemplates';
import type { CompanyDetails } from './types';

type AgingInvoice = {
  id: number;
  number: string;
  date: string;
  due_date: string;
  days_overdue: number;
  amount: string;
  bucket: 'b0_30' | 'b31_60' | 'b61_90' | 'b90_plus';
};

type AgingParty = {
  party_id: number | null;
  party_name: string;
  phone: string;
  email: string;
  b0_30: string;
  b31_60: string;
  b61_90: string;
  b90_plus: string;
  total: string;
  invoices: AgingInvoice[];
};

type AgingData = {
  type: 'RECEIVABLE' | 'PAYABLE';
  as_of: string;
  summary: { b0_30: string; b31_60: string; b61_90: string; b90_plus: string; total: string };
  parties: AgingParty[];
};

const csvCell = (val: unknown) => {
  let s = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

export function AgingReportPanel({ company }: { company: CompanyDetails }) {
  const fmt = new Intl.NumberFormat(company.currency === 'INR' ? 'en-IN' : undefined, {
    style: 'currency', currency: company.currency || 'INR', minimumFractionDigits: 2,
  });
  const [kind, setKind] = useState<'RECEIVABLE' | 'PAYABLE'>('RECEIVABLE');
  const [data, setData] = useState<AgingData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [expandedParty, setExpandedParty] = useState<number | null>(null);
  const [remindParty, setRemindParty] = useState<AgingParty | null>(null);
  const [remindLang, setRemindLang] = useState<CommLang>('gu');

  const load = async (targetKind = kind) => {
    setLoading(true);
    setError('');
    try {
      const res = await request<AgingData>(`/companies/${company.id}/aging-report/?type=${targetKind}`);
      setData(res);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load aging report.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(kind);
  }, [company.id, kind]);

  const exportCsv = () => {
    if (!data) return;
    const headers = ['Party Name', 'Phone', 'Email', '0-30 Days', '31-60 Days', '61-90 Days', '90+ Days', 'Total Outstanding', 'Pending Invoices'];
    const rows = data.parties.map((p) => [
      p.party_name, p.phone, p.email, p.b0_30, p.b31_60, p.b61_90, p.b90_plus, p.total,
      p.invoices.map((i) => `${i.number} (₹${i.amount}, due ${i.due_date})`).join('; '),
    ]);
    const csv = ['\uFEFF' + headers.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Aging_${kind}_${company.code || 'COMPANY'}_${data.as_of}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const s = data?.summary;

  return (
    <div style={{ marginTop: '18px', borderTop: '2px solid #e2e8f0', paddingTop: '18px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '12px' }}>
        <div>
          <h3 style={{ margin: 0 }}>Receivables / Payables Aging (0–30 / 31–60 / 61–90 / 90+ Days)</h3>
          <p className="muted" style={{ margin: '2px 0 0', fontSize: '12.5px' }}>
            Track overdue unpaid invoices as of <strong>{data?.as_of || 'today'}</strong> with 1-click ₹0 WhatsApp &amp; Email Payment Reminders.
          </p>
        </div>
        <div className="button-row" style={{ gap: '8px' }}>
          <button type="button" className={`button small-button ${kind === 'RECEIVABLE' ? 'primary' : 'secondary'}`} onClick={() => setKind('RECEIVABLE')}>
            Receivables (Customers)
          </button>
          <button type="button" className={`button small-button ${kind === 'PAYABLE' ? 'primary' : 'secondary'}`} onClick={() => setKind('PAYABLE')}>
            Payables (Suppliers)
          </button>
          <button type="button" className="button secondary small-button" onClick={() => void load(kind)}><RefreshCw size={13} /></button>
          <button type="button" className="button secondary small-button" disabled={!data || data.parties.length === 0} onClick={exportCsv}><Download size={13} /> CSV</button>
        </div>
      </div>

      {error && <div className="error-box">{error}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px', marginBottom: '12px' }}>
        <div style={{ padding: '12px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px' }}><div className="muted" style={{ fontSize: '11px', fontWeight: 700 }}>0–30 DAYS</div><strong style={{ fontSize: '17px', color: '#15803d' }}>{fmt.format(Number(s?.b0_30 || 0))}</strong></div>
        <div style={{ padding: '12px', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '10px' }}><div className="muted" style={{ fontSize: '11px', fontWeight: 700, color: '#b45309' }}>31–60 DAYS</div><strong style={{ fontSize: '17px', color: '#d97706' }}>{fmt.format(Number(s?.b31_60 || 0))}</strong></div>
        <div style={{ padding: '12px', background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: '10px' }}><div className="muted" style={{ fontSize: '11px', fontWeight: 700, color: '#c2410c' }}>61–90 DAYS</div><strong style={{ fontSize: '17px', color: '#ea580c' }}>{fmt.format(Number(s?.b61_90 || 0))}</strong></div>
        <div style={{ padding: '12px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '10px' }}><div className="muted" style={{ fontSize: '11px', fontWeight: 700, color: '#b91c1c' }}>90+ DAYS</div><strong style={{ fontSize: '17px', color: '#dc2626' }}>{fmt.format(Number(s?.b90_plus || 0))}</strong></div>
        <div style={{ padding: '12px', background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: '10px' }}><div className="muted" style={{ fontSize: '11px', fontWeight: 700, color: '#0369a1' }}>TOTAL OUTSTANDING</div><strong style={{ fontSize: '17px', color: '#0284c7' }}>{fmt.format(Number(s?.total || 0))}</strong></div>
      </div>

      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>{kind === 'RECEIVABLE' ? 'Customer' : 'Supplier'}</th>
              <th style={{ textAlign: 'right' }}>0–30 Days</th>
              <th style={{ textAlign: 'right' }}>31–60 Days</th>
              <th style={{ textAlign: 'right' }}>61–90 Days</th>
              <th style={{ textAlign: 'right' }}>90+ Days</th>
              <th style={{ textAlign: 'right' }}>Total</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={7} style={{ textAlign: 'center', padding: '18px' }}>Loading aging report…</td></tr>
            ) : !data || data.parties.length === 0 ? (
              <tr><td colSpan={7} style={{ textAlign: 'center', padding: '18px', color: '#64748b' }}>No unpaid posted {kind === 'RECEIVABLE' ? 'sales invoices' : 'purchase bills'}!</td></tr>
            ) : data.parties.map((p) => {
              const pk = p.party_id ?? 0;
              const isOpen = expandedParty === pk;
              return (
                <>
                  <tr key={pk}>
                    <td>
                      <button type="button" onClick={() => setExpandedParty(isOpen ? null : pk)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontWeight: 800, color: '#0369a1', fontSize: 'inherit' }}>
                        {isOpen ? '▾ ' : '▸ '}{p.party_name}
                      </button>
                      <div className="muted" style={{ fontSize: '11px' }}>{p.invoices.length} bill(s){p.phone ? ` · ${p.phone}` : ''}</div>
                    </td>
                    <td style={{ textAlign: 'right' }}>{fmt.format(Number(p.b0_30))}</td>
                    <td style={{ textAlign: 'right', color: Number(p.b31_60) > 0 ? '#d97706' : undefined }}>{fmt.format(Number(p.b31_60))}</td>
                    <td style={{ textAlign: 'right', color: Number(p.b61_90) > 0 ? '#ea580c' : undefined }}>{fmt.format(Number(p.b61_90))}</td>
                    <td style={{ textAlign: 'right', color: Number(p.b90_plus) > 0 ? '#dc2626' : undefined, fontWeight: Number(p.b90_plus) > 0 ? 700 : 500 }}>{fmt.format(Number(p.b90_plus))}</td>
                    <td style={{ textAlign: 'right', fontWeight: 800 }}>{fmt.format(Number(p.total))}</td>
                    <td>
                      {kind === 'RECEIVABLE' && (
                        <button type="button" className="button secondary small-button" onClick={() => { setRemindLang('gu'); setRemindParty(p); }}>
                          <MessageCircle size={12} color="#16a34a" /> Remind (WA/Email)
                        </button>
                      )}
                    </td>
                  </tr>
                  {isOpen && (
                    <tr key={`${pk}-inv`}>
                      <td colSpan={7} style={{ background: '#f8fafc', padding: '8px 14px' }}>
                        <div style={{ display: 'grid', gap: '4px', fontSize: '12px' }}>
                          {p.invoices.map((inv) => (
                            <div key={inv.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', borderBottom: '1px dashed #cbd5e1', padding: '3px 0' }}>
                              <span><strong className="mono">{inv.number}</strong> · Date: {inv.date} · Due: {inv.due_date}</span>
                              <span>
                                {inv.days_overdue > 0 && <strong style={{ color: '#dc2626', marginRight: '10px' }}>{inv.days_overdue} days overdue</strong>}
                                <strong>{fmt.format(Number(inv.amount))}</strong>
                              </span>
                            </div>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                </>
              );
            })}
          </tbody>
        </table>
      </div>

      {remindParty && (() => {
        const invList = remindParty.invoices.map((i) => `${i.number} (due ${i.due_date})`).join(', ');
        const tpl = buildPaymentReminderMsg(remindLang, {
          companyName: company.name,
          partyName: remindParty.party_name,
          docNumber: invList,
          amountText: fmt.format(Number(remindParty.total)),
          upiId: company.upi_id,
        });
        return (
          <div className="modal-backdrop" onClick={() => setRemindParty(null)}>
            <section className="modal-card" style={{ maxWidth: '580px' }} onClick={(e) => e.stopPropagation()}>
              <div className="dialog-heading">
                <div>
                  <p className="eyebrow">₹0 FREE PAYMENT REMINDER</p>
                  <h2 style={{ margin: 0 }}>{remindParty.party_name}</h2>
                </div>
                <button type="button" className="icon-button" onClick={() => setRemindParty(null)}><X size={16} /></button>
              </div>
              <div style={{ display: 'flex', gap: '6px', marginBottom: '10px' }}>
                {(['gu', 'en', 'hi'] as CommLang[]).map((lc) => (
                  <button key={lc} type="button" className={`button small-button ${remindLang === lc ? 'primary' : 'secondary'}`} onClick={() => setRemindLang(lc)}>
                    {lc === 'gu' ? 'ગુજરાતી' : lc === 'hi' ? 'हिन्दी' : 'English'}
                  </button>
                ))}
              </div>
              <div style={{ padding: '10px 12px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', fontSize: '12.5px', whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>
                <strong>Subject:</strong> {tpl.subject}{'\n\n'}{tpl.body}
              </div>
              <div className="dialog-actions">
                <button type="button" className="button primary" disabled={!remindParty.phone} style={{ background: '#16a34a' }} onClick={() => { window.open(buildWhatsAppUrl(remindParty.phone, tpl.body), '_blank', 'noopener,noreferrer'); setRemindParty(null); }}>
                  <MessageCircle size={14} /> Open WhatsApp (Free)
                </button>
                <button type="button" className="button secondary" disabled={!remindParty.email} onClick={() => { window.open(buildMailtoUrl(remindParty.email, tpl.subject, tpl.body), '_self'); setRemindParty(null); }}>
                  <Mail size={14} /> Open Email
                </button>
                <button type="button" className="button secondary" onClick={() => setRemindParty(null)}>Close</button>
              </div>
            </section>
          </div>
        );
      })()}
    </div>
  );
}
