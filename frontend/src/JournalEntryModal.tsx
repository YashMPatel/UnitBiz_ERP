import { useState } from 'react';
import type { FormEvent } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { request } from './api';
import { enqueueOfflineVoucher, isNetworkFailure } from './db/offlineSyncEngine';
import type { CompanyDetails } from './types';

interface AccountOption {
  code: string;
  name: string;
  account_type?: string;
}

interface LineRow {
  account_code: string;
  debit: string;
  credit: string;
  description: string;
}

interface Props {
  company: CompanyDetails;
  costCentre: string;
  accounts: AccountOption[];
  onClose: () => void;
  onSaved: (message: string) => void;
}

const TEMPLATES: { label: string; narration: string; lines: LineRow[] }[] = [
  {
    label: 'Depreciation',
    narration: 'Monthly depreciation adjustment on fixed assets',
    lines: [
      { account_code: '5100', debit: '', credit: '', description: 'Depreciation expense' },
      { account_code: '1500', debit: '', credit: '', description: 'Accumulated depreciation' },
    ],
  },
  {
    label: 'Bank Charges',
    narration: 'Bank charges / SMS / NEFT fee adjustment',
    lines: [
      { account_code: '5400', debit: '', credit: '', description: 'Bank & finance charges' },
      { account_code: '1000', debit: '', credit: '', description: 'Operating bank deduction' },
    ],
  },
  {
    label: 'Bad Debt Write-off',
    narration: 'Unrecoverable receivable write-off',
    lines: [
      { account_code: '5100', debit: '', credit: '', description: 'Bad debt write-off' },
      { account_code: '1100', debit: '', credit: '', description: 'Accounts receivable adjustment' },
    ],
  },
  {
    label: 'Expense Accrual',
    narration: 'Month-end accrued operating expense',
    lines: [
      { account_code: '5100', debit: '', credit: '', description: 'Accrued expense' },
      { account_code: '2100', debit: '', credit: '', description: 'Payable liability' },
    ],
  },
];

export function JournalEntryModal({ company, costCentre, accounts, onClose, onSaved }: Props) {
  const today = new Date().toISOString().slice(0, 10);
  const [date, setDate] = useState(today);
  const [selectedCc, setSelectedCc] = useState(
    costCentre && costCentre !== 'ALL' ? costCentre : (company.cost_centres[0]?.code || 'HO'),
  );
  const [narration, setNarration] = useState('');
  const [lines, setLines] = useState<LineRow[]>([
    { account_code: accounts[0]?.code || '5100', debit: '', credit: '', description: '' },
    { account_code: accounts[1]?.code || '1000', debit: '', credit: '', description: '' },
  ]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const debitTotal = lines.reduce((sum, l) => sum + (Number(l.debit) || 0), 0);
  const creditTotal = lines.reduce((sum, l) => sum + (Number(l.credit) || 0), 0);
  const diff = Number((debitTotal - creditTotal).toFixed(2));
  const isBalanced = debitTotal > 0 && Math.abs(diff) < 0.005;

  const updateLine = (idx: number, patch: Partial<LineRow>) => {
    setLines((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  };

  const applyTemplate = (tpl: (typeof TEMPLATES)[number]) => {
    setNarration(tpl.narration);
    setLines(
      tpl.lines.map((l) => {
        const exists = accounts.some((a) => a.code === l.account_code);
        return { ...l, account_code: exists ? l.account_code : (accounts[0]?.code || l.account_code) };
      }),
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!narration.trim()) {
      setError('Enter a short narration / reason for this Journal Entry.');
      return;
    }
    const cleanLines = lines
      .map((l) => ({
        account_code: l.account_code,
        debit: Number(l.debit || 0).toFixed(2),
        credit: Number(l.credit || 0).toFixed(2),
        description: l.description.trim() || narration.trim(),
      }))
      .filter((l) => Number(l.debit) > 0 || Number(l.credit) > 0);
    if (cleanLines.length < 2) {
      setError('Add at least 2 valid lines (one Debit and one Credit).');
      return;
    }
    if (!isBalanced) {
      setError(`Journal Entry is not balanced (Difference: ${diff.toFixed(2)}). Total Dr must equal Total Cr.`);
      return;
    }
    setSaving(true);
    setError('');
    const endpoint = `/companies/${company.id}/vouchers/`;
    const payload = {
      voucher_type: 'JRN',
      date,
      cost_centre: selectedCc,
      narration: narration.trim(),
      gross_amount: debitTotal.toFixed(2),
      base_amount: debitTotal.toFixed(2),
      tax_amount: '0.00',
      lines: cleanLines,
      metadata: { entry_kind: 'manual_journal', doc_type: 'JOURNAL' },
    };
    try {
      const res = await request<{ number?: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      onSaved(`Journal Entry draft ${res?.number || ''} created! Review & approve in Approvals & Query Hub.`);
    } catch (reason) {
      if (isNetworkFailure(reason)) {
        const queued = await enqueueOfflineVoucher({
          companyId: company.id,
          label: `Journal Entry — ${narration.trim().slice(0, 40)}`,
          voucherType: 'JRN',
          endpoint,
          method: 'POST',
          payload,
        });
        onSaved(`Offline mode: Journal Entry queued as ${queued.localRef}. It will auto-sync when internet returns.`);
      } else {
        setError(reason instanceof Error ? reason.message : 'Could not save Journal Entry.');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="overlay" role="presentation">
      <section className="dialog" role="dialog" aria-modal="true" style={{ maxWidth: 820, width: '95vw' }}>
        <div className="dialog-heading">
          <h2 style={{ margin: 0 }}>+ New Journal / Misc Entry (JV)</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <p className="muted" style={{ marginTop: 0, fontSize: 12.5 }}>
          Create adjustment, depreciation, bank charge, or accrual entries. Saved as a draft for Maker-Checker approval
          into the unified double-entry ledger.
        </p>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12, alignItems: 'center' }}>
          <span className="muted" style={{ fontSize: 11.5, fontWeight: 700 }}>Quick Templates:</span>
          {TEMPLATES.map((tpl) => (
            <button
              key={tpl.label}
              type="button"
              className="button secondary small-button"
              style={{ fontSize: 11.5, padding: '4px 9px' }}
              onClick={() => applyTemplate(tpl)}
            >
              {tpl.label}
            </button>
          ))}
        </div>

        {error && <div className="error-box" style={{ marginBottom: 12 }}>{error}</div>}

        <form onSubmit={(e) => void handleSubmit(e)}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, marginBottom: 12 }}>
            <label>
              <span>Date *</span>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
            </label>
            <label>
              <span>Cost Centre *</span>
              <select value={selectedCc} onChange={(e) => setSelectedCc(e.target.value)}>
                {company.cost_centres.map((cc) => (
                  <option key={cc.id} value={cc.code}>{cc.name} ({cc.code})</option>
                ))}
              </select>
            </label>
            <label style={{ gridColumn: '1 / -1' }}>
              <span>Narration / Reason *</span>
              <input
                value={narration}
                onChange={(e) => setNarration(e.target.value)}
                placeholder="e.g. Monthly depreciation / Bank charge adjustment / Reclassification"
                required
              />
            </label>
          </div>

          <div className="table-scroll" style={{ marginBottom: 10 }}>
            <table>
              <thead>
                <tr>
                  <th style={{ minWidth: 220 }}>Ledger Account</th>
                  <th style={{ width: 125 }}>Debit (Dr)</th>
                  <th style={{ width: 125 }}>Credit (Cr)</th>
                  <th>Line Note</th>
                  <th style={{ width: 40 }}></th>
                </tr>
              </thead>
              <tbody>
                {lines.map((row, idx) => (
                  <tr key={idx}>
                    <td>
                      <select
                        value={row.account_code}
                        onChange={(e) => updateLine(idx, { account_code: e.target.value })}
                        style={{ width: '100%' }}
                      >
                        {accounts.map((a) => (
                          <option key={a.code} value={a.code}>
                            {a.code} · {a.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="0.00"
                        value={row.debit}
                        onChange={(e) => updateLine(idx, { debit: e.target.value, credit: Number(e.target.value) > 0 ? '' : row.credit })}
                        style={{ textAlign: 'right' }}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="0.00"
                        value={row.credit}
                        onChange={(e) => updateLine(idx, { credit: e.target.value, debit: Number(e.target.value) > 0 ? '' : row.debit })}
                        style={{ textAlign: 'right' }}
                      />
                    </td>
                    <td>
                      <input
                        value={row.description}
                        placeholder="Optional line note"
                        onChange={(e) => updateLine(idx, { description: e.target.value })}
                      />
                    </td>
                    <td>
                      {lines.length > 2 && (
                        <button
                          type="button"
                          className="icon-button"
                          onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
            <button
              type="button"
              className="button secondary small-button"
              onClick={() => setLines((prev) => [...prev, { account_code: accounts[0]?.code || '5100', debit: '', credit: '', description: '' }])}
            >
              <Plus size={14} /> Add Line
            </button>
            <div
              style={{
                display: 'flex',
                gap: 14,
                padding: '7px 12px',
                borderRadius: 8,
                fontSize: 12.5,
                fontWeight: 700,
                background: isBalanced ? '#f0fdf4' : '#fef2f2',
                border: `1px solid ${isBalanced ? '#86efac' : '#fecaca'}`,
                color: isBalanced ? '#166534' : '#b91c1c',
              }}
            >
              <span>Dr: {debitTotal.toFixed(2)}</span>
              <span>Cr: {creditTotal.toFixed(2)}</span>
              <span>Variance: {Math.abs(diff).toFixed(2)} {isBalanced ? '✓' : ''}</span>
            </div>
          </div>

          <div className="dialog-actions">
            <button type="submit" className="button primary" disabled={saving || !isBalanced}>
              {saving ? 'Saving…' : 'Save Journal Draft (For Approval)'}
            </button>
            <button type="button" className="button secondary" onClick={onClose}>
              Cancel
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
