import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Printer } from 'lucide-react';
import { request } from './api';
import type { CompanyDetails } from './types';

interface LedgerLine {
  date: string;
  voucher: string;
  account_code: string;
  account_name?: string;
  party?: string;
  narration?: string;
  debit: string;
  credit: string;
}

interface BankAccOption {
  id: number;
  code: string;
  name: string;
  balance: string;
  bank_account_no?: string;
  bank_ifsc?: string;
  is_restricted?: boolean;
}

const escHtml = (v: unknown) =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const safeCsvCell = (v: unknown) => {
  const s = String(v ?? '');
  const guarded = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${guarded.replace(/"/g, '""')}"`;
};

export function BankStatementPanel({ company }: { company: CompanyDetails }) {
  const fmt = new Intl.NumberFormat(company.currency === 'INR' ? 'en-IN' : undefined, {
    style: 'currency',
    currency: company.currency || 'USD',
    minimumFractionDigits: 2,
  });

  const now = new Date();
  const [banks, setBanks] = useState<BankAccOption[]>([]);
  const [selectedCode, setSelectedCode] = useState('');
  const [mode, setMode] = useState<'MONTH' | 'YEAR'>('MONTH');
  const [monthVal, setMonthVal] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
  const [yearVal, setYearVal] = useState(String(now.getFullYear()));
  const [entries, setEntries] = useState<LedgerLine[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void request<BankAccOption[]>(`/companies/${company.id}/bank-accounts/`)
      .then((rows) => {
        const list = Array.isArray(rows) ? rows : [];
        const fallback = list.length > 0 ? list : [{ id: 0, code: '1010', name: 'Cash-in-Hand', balance: '0.00' }];
        setBanks(fallback);
        setSelectedCode((prev) => prev || fallback[0]?.code || '1000');
      })
      .catch(() => {
        const fb = company.accounts
          .filter((a) => a.is_cash_or_bank)
          .map((a, i) => ({ id: i, code: a.code, name: a.name, balance: '0.00' }));
        setBanks(fb);
        setSelectedCode((prev) => prev || fb[0]?.code || '1000');
      });
  }, [company.id, company.accounts]);

  const loadStatement = useCallback(async () => {
    if (!selectedCode) return;
    setLoading(true);
    setError('');
    try {
      const res = await request<{ entries: LedgerLine[] }>(
        `/companies/${company.id}/ledger/?account=${encodeURIComponent(selectedCode)}`,
      );
      setEntries(Array.isArray(res?.entries) ? res.entries : []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to load bank statement.');
    } finally {
      setLoading(false);
    }
  }, [company.id, selectedCode]);

  useEffect(() => {
    void loadStatement();
  }, [loadStatement]);

  const periodPrefix = mode === 'MONTH' ? monthVal : yearVal;
  const bankObj = banks.find((b) => b.code === selectedCode);

  const statement = useMemo(() => {
    const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date) || a.voucher.localeCompare(b.voucher));
    let opening = 0;
    let totalDr = 0;
    let totalCr = 0;
    const rows: Array<LedgerLine & { drNum: number; crNum: number; running: number }> = [];

    for (const line of sorted) {
      const dr = Number(line.debit || 0);
      const cr = Number(line.credit || 0);
      if (periodPrefix && line.date < (mode === 'MONTH' ? `${periodPrefix}-01` : `${periodPrefix}-01-01`)) {
        opening += dr - cr;
      } else if (!periodPrefix || line.date.startsWith(periodPrefix)) {
        totalDr += dr;
        totalCr += cr;
        rows.push({ ...line, drNum: dr, crNum: cr, running: opening + totalDr - totalCr });
      }
    }
    return {
      opening,
      totalDr,
      totalCr,
      closing: opening + totalDr - totalCr,
      rows,
    };
  }, [entries, mode, periodPrefix]);

  const exportCsv = () => {
    const header = ['Date', 'Voucher', 'Party', 'Narration', 'Deposit (Dr)', 'Withdrawal (Cr)', 'Running Balance'];
    const lines = [
      header.join(','),
      [`Opening Balance (${periodPrefix})`, '', '', '', '', '', statement.opening.toFixed(2)].map(safeCsvCell).join(','),
      ...statement.rows.map((r) => [
        r.date, r.voucher, r.party || '', r.narration || '', r.drNum.toFixed(2), r.crNum.toFixed(2), r.running.toFixed(2),
      ].map(safeCsvCell).join(',')),
      [`Closing Balance (${periodPrefix})`, '', '', '', statement.totalDr.toFixed(2), statement.totalCr.toFixed(2), statement.closing.toFixed(2)].map(safeCsvCell).join(','),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Bank_Statement_${selectedCode}_${periodPrefix}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const printStatement = () => {
    const win = window.open('', '_blank', 'width=1024,height=800');
    if (!win) return;
    const rowsHtml = statement.rows.map((r) => `
      <tr>
        <td>${escHtml(r.date)}</td>
        <td>${escHtml(r.voucher)}</td>
        <td>${escHtml(r.party || '—')}</td>
        <td>${escHtml(r.narration || '—')}</td>
        <td class="num">${r.drNum > 0 ? escHtml(fmt.format(r.drNum)) : '—'}</td>
        <td class="num">${r.crNum > 0 ? escHtml(fmt.format(r.crNum)) : '—'}</td>
        <td class="num"><b>${escHtml(fmt.format(r.running))}</b></td>
      </tr>`).join('');
    win.document.write(`<!doctype html><html><head><title>Bank Statement ${escHtml(selectedCode)} (${escHtml(periodPrefix)})</title><style>
      body{font-family:Arial,sans-serif;font-size:11px;color:#111;margin:18px;}
      h1{font-size:16px;margin:0 0 2px;} .sub{font-size:11px;color:#444;margin-bottom:10px;}
      .sum{display:flex;gap:16px;padding:8px 10px;border:1px solid #333;background:#f8fafc;margin-bottom:10px;}
      table{width:100%;border-collapse:collapse;} th,td{border:1px solid #333;padding:5px 6px;text-align:left;}
      th{background:#f1f5f9;font-size:10px;text-transform:uppercase;} .num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;}
      @media print{@page{size:A4 landscape;margin:10mm;}}
    </style></head><body>
      <h1>${escHtml(company.name)} — Bank Statement Sheet</h1>
      <div class="sub">${escHtml(bankObj?.name || selectedCode)} (${escHtml(selectedCode)})${bankObj?.bank_account_no ? ` · A/C ${escHtml(bankObj.bank_account_no)}` : ''} · Period: <b>${escHtml(periodPrefix)}</b> (${mode === 'MONTH' ? 'Monthly' : 'Yearly'})</div>
      <div class="sum">
        <span><b>Opening:</b> ${escHtml(fmt.format(statement.opening))}</span>
        <span><b>Total Inflow (Dr):</b> ${escHtml(fmt.format(statement.totalDr))}</span>
        <span><b>Total Outflow (Cr):</b> ${escHtml(fmt.format(statement.totalCr))}</span>
        <span><b>Closing:</b> ${escHtml(fmt.format(statement.closing))}</span>
      </div>
      <table>
        <thead><tr><th>Date</th><th>Voucher #</th><th>Party</th><th>Narration</th><th>Deposit (Dr)</th><th>Withdrawal (Cr)</th><th>Balance</th></tr></thead>
        <tbody>
          <tr style="background:#f8fafc;"><td colspan="6"><b>Opening Balance</b></td><td class="num"><b>${escHtml(fmt.format(statement.opening))}</b></td></tr>
          ${rowsHtml || '<tr><td colspan="7">No bank transactions in this period.</td></tr>'}
          <tr style="background:#f1f5f9;"><td colspan="4"><b>Closing Balance (${escHtml(periodPrefix)})</b></td><td class="num"><b>${escHtml(fmt.format(statement.totalDr))}</b></td><td class="num"><b>${escHtml(fmt.format(statement.totalCr))}</b></td><td class="num"><b>${escHtml(fmt.format(statement.closing))}</b></td></tr>
        </tbody>
      </table>
      <script>window.onload=()=>window.print();</script>
    </body></html>`);
    win.document.close();
  };

  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FileSpreadsheet size={18} /> Bank-Wise Statement Sheet (Monthly / Yearly)
          </h3>
          <p>Match your exact running bank balance month-by-month or year-by-year with Print PDF &amp; CSV export.</p>
        </div>
        <div className="button-row">
          <button type="button" className="button secondary small-button" onClick={exportCsv}>
            <Download size={14} /> Export CSV
          </button>
          <button type="button" className="button primary small-button" onClick={printStatement}>
            <Printer size={14} /> Print Statement (PDF)
          </button>
        </div>
      </div>

      {error && <div className="error-box" style={{ marginBottom: '12px' }}>{error}</div>}

      <div className="form-grid" style={{ marginBottom: '14px' }}>
        <label>Bank / Cash Account
          <select value={selectedCode} onChange={(e) => setSelectedCode(e.target.value)}>
            {banks.map((b) => (
              <option key={b.code} value={b.code}>
                {b.code} — {b.name}{b.bank_account_no ? ` (A/C ${b.bank_account_no})` : ''}
              </option>
            ))}
          </select>
        </label>
        <label>Statement Period Type
          <select value={mode} onChange={(e) => setMode(e.target.value as 'MONTH' | 'YEAR')}>
            <option value="MONTH">Monthly Sheet</option>
            <option value="YEAR">Yearly Sheet</option>
          </select>
        </label>
        {mode === 'MONTH' ? (
          <label>Select Month
            <input type="month" value={monthVal} onChange={(e) => setMonthVal(e.target.value)} />
          </label>
        ) : (
          <label>Select Year
            <input type="number" min="2000" max="2100" value={yearVal} onChange={(e) => setYearVal(e.target.value)} />
          </label>
        )}
      </div>

      <div className="opening-cards" style={{ marginBottom: '14px', marginTop: 0 }}>
        <div style={{ borderLeft: '4px solid #64748b', background: '#fff' }}>
          <strong>OPENING BALANCE</strong>
          <small style={{ fontSize: '18px', fontWeight: 800, color: '#334155', fontVariantNumeric: 'tabular-nums' }}>{fmt.format(statement.opening)}</small>
          <small>Brought forward into {periodPrefix}</small>
        </div>
        <div style={{ borderLeft: '4px solid #16a34a', background: '#fff' }}>
          <strong>TOTAL DEPOSITS (DR)</strong>
          <small style={{ fontSize: '18px', fontWeight: 800, color: '#15803d', fontVariantNumeric: 'tabular-nums' }}>{fmt.format(statement.totalDr)}</small>
          <small>Inflow during {periodPrefix}</small>
        </div>
        <div style={{ borderLeft: '4px solid #dc2626', background: '#fff' }}>
          <strong>TOTAL WITHDRAWALS (CR)</strong>
          <small style={{ fontSize: '18px', fontWeight: 800, color: '#dc2626', fontVariantNumeric: 'tabular-nums' }}>{fmt.format(statement.totalCr)}</small>
          <small>Outflow during {periodPrefix}</small>
        </div>
        <div style={{ borderLeft: '4px solid #0284c7', background: '#fff' }}>
          <strong>CLOSING BALANCE</strong>
          <small style={{ fontSize: '18px', fontWeight: 800, color: statement.closing >= 0 ? '#0369a1' : '#dc2626', fontVariantNumeric: 'tabular-nums' }}>{fmt.format(statement.closing)}</small>
          <small>{statement.rows.length} transaction(s)</small>
        </div>
      </div>

      {loading ? (
        <p style={{ color: '#64748b', fontSize: '13px' }}>Loading bank statement…</p>
      ) : (
        <div className="table-scroll" style={{ maxHeight: '520px', overflowY: 'auto' }}>
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Voucher #</th>
                <th>Party</th>
                <th>Narration</th>
                <th style={{ textAlign: 'right' }}>Deposit (Dr)</th>
                <th style={{ textAlign: 'right' }}>Withdrawal (Cr)</th>
                <th style={{ textAlign: 'right' }}>Running Balance</th>
              </tr>
            </thead>
            <tbody>
              <tr style={{ background: '#f8fafc' }}>
                <td colSpan={6}><strong>Opening Balance ({periodPrefix})</strong></td>
                <td className="mono" style={{ textAlign: 'right' }}><strong>{fmt.format(statement.opening)}</strong></td>
              </tr>
              {statement.rows.length === 0 ? (
                <tr><td colSpan={7} style={{ textAlign: 'center', color: '#64748b', padding: '18px' }}>No transactions for {bankObj?.name || selectedCode} in {periodPrefix}.</td></tr>
              ) : (
                statement.rows.map((r, i) => (
                  <tr key={`${r.voucher}-${i}`}>
                    <td style={{ whiteSpace: 'nowrap' }}>{r.date}</td>
                    <td className="mono"><strong>{r.voucher}</strong></td>
                    <td>{r.party || '—'}</td>
                    <td style={{ fontSize: '12px', color: '#475569' }}>{r.narration || '—'}</td>
                    <td className="mono" style={{ textAlign: 'right', color: '#15803d', fontWeight: r.drNum > 0 ? 700 : 400 }}>{r.drNum > 0 ? fmt.format(r.drNum) : '—'}</td>
                    <td className="mono" style={{ textAlign: 'right', color: '#dc2626', fontWeight: r.crNum > 0 ? 700 : 400 }}>{r.crNum > 0 ? fmt.format(r.crNum) : '—'}</td>
                    <td className="mono" style={{ textAlign: 'right', fontWeight: 700 }}>{fmt.format(r.running)}</td>
                  </tr>
                ))
              )}
              <tr style={{ background: '#f1f5f9' }}>
                <td colSpan={4}><strong>Closing Balance ({periodPrefix})</strong></td>
                <td className="mono" style={{ textAlign: 'right', color: '#15803d' }}><strong>{fmt.format(statement.totalDr)}</strong></td>
                <td className="mono" style={{ textAlign: 'right', color: '#dc2626' }}><strong>{fmt.format(statement.totalCr)}</strong></td>
                <td className="mono" style={{ textAlign: 'right' }}><strong>{fmt.format(statement.closing)}</strong></td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
