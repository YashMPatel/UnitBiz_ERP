import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, MessageSquareWarning, X } from 'lucide-react';
import { request } from './api';

export interface DocumentQueryRow {
  id: number;
  voucher_id: number;
  voucher_number: string;
  voucher_type: string;
  question: string;
  status: 'OPEN' | 'RESOLVED';
  resolution_note: string;
  raised_by: string;
  resolved_by: string;
  resolved_at: string;
  created_at: string;
}

export function DocumentQueryModal({
  voucherId,
  voucherNumber,
  onClose,
  onChanged,
}: {
  voucherId: number;
  voucherNumber: string;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const [rows, setRows] = useState<DocumentQueryRow[]>([]);
  const [question, setQuestion] = useState('');
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const data = await request<DocumentQueryRow[]>(`/vouchers/${voucherId}/queries/`);
      setRows(data);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to load queries.');
    }
  }, [voucherId]);

  useEffect(() => {
    void load();
  }, [load]);

  const raiseQuery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    setBusy(true);
    setError('');
    try {
      await request<DocumentQueryRow>(`/vouchers/${voucherId}/queries/`, {
        method: 'POST',
        body: JSON.stringify({ question: question.trim() }),
      });
      setQuestion('');
      await load();
      onChanged?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not raise query.');
    } finally {
      setBusy(false);
    }
  };

  const toggleStatus = async (row: DocumentQueryRow, nextStatus: 'OPEN' | 'RESOLVED') => {
    setBusy(true);
    setError('');
    try {
      await request<DocumentQueryRow>(`/vouchers/${voucherId}/queries/${row.id}/`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: nextStatus,
          resolution_note: notes[row.id] ?? row.resolution_note ?? '',
        }),
      });
      await load();
      onChanged?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update query.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="overlay" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="dialog" role="dialog" aria-modal="true" style={{ maxWidth: '580px' }}>
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">Maker-Checker Review Flags</p>
            <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <MessageSquareWarning size={18} color="#d97706" /> Queries on {voucherNumber}
            </h3>
          </div>
          <button type="button" className="icon-button" onClick={onClose}><X size={18} /></button>
        </div>

        {error && <div className="error-box" style={{ marginBottom: '10px' }}>{error}</div>}

        <form onSubmit={(e) => void raiseQuery(e)} style={{ display: 'flex', gap: '8px', marginBottom: '14px' }}>
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Flag a question (e.g. Confirm tax rate, attach invoice copy, check rate)…"
            style={{ flex: 1 }}
            required
          />
          <button type="submit" className="button primary small-button" disabled={busy}>
            Raise Flag
          </button>
        </form>

        {rows.length === 0 ? (
          <p style={{ color: '#64748b', fontSize: '13px', padding: '10px 0' }}>
            No review queries raised on this document yet.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '340px', overflowY: 'auto' }}>
            {rows.map((r) => (
              <div
                key={r.id}
                style={{
                  border: `1px solid ${r.status === 'OPEN' ? '#fcd34d' : '#bbf7d0'}`,
                  background: r.status === 'OPEN' ? '#fffbeb' : '#f0fdf4',
                  borderRadius: '10px',
                  padding: '10px 12px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                  <strong style={{ fontSize: '13px', color: '#0f172a' }}>{r.question}</strong>
                  <span className={`status ${r.status === 'OPEN' ? 'draft' : 'posted'}`}>{r.status}</span>
                </div>
                <div style={{ fontSize: '11px', color: '#64748b', marginBottom: '6px' }}>
                  Raised by <strong>{r.raised_by}</strong> · {r.created_at.slice(0, 16).replace('T', ' ')}
                  {r.resolved_by && ` · Resolved by ${r.resolved_by}`}
                </div>
                {r.status === 'OPEN' ? (
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <input
                      value={notes[r.id] ?? ''}
                      onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })}
                      placeholder="Resolution reply / note…"
                      style={{ flex: 1, fontSize: '12px', padding: '5px 8px' }}
                    />
                    <button
                      type="button"
                      className="button primary small-button"
                      disabled={busy}
                      onClick={() => void toggleStatus(r, 'RESOLVED')}
                    >
                      <CheckCircle2 size={13} /> Resolve
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: '12px', color: '#166534' }}>
                      {r.resolution_note ? `Reply: ${r.resolution_note}` : 'Marked resolved.'}
                    </span>
                    <button
                      type="button"
                      className="button secondary small-button"
                      disabled={busy}
                      onClick={() => void toggleStatus(r, 'OPEN')}
                    >
                      Reopen
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
