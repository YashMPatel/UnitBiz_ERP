import { useMemo, useState } from 'react';

export interface ChartVoucherRow {
  type: string;
  date: string;
  gross?: string | number;
  base?: string | number;
  status: string;
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatShortMoney(val: number, currency: string): string {
  const sym = currency === 'INR' ? '₹' : currency === 'CAD' ? 'CA$' : '$';
  const abs = Math.abs(val);
  if (currency === 'INR') {
    if (abs >= 1_00_00_000) return `${sym}${(val / 1_00_00_000).toFixed(2)} Cr`;
    if (abs >= 1_00_000) return `${sym}${(val / 1_00_000).toFixed(2)} L`;
    if (abs >= 1_000) return `${sym}${(val / 1_000).toFixed(1)} K`;
    return `${sym}${Math.round(val)}`;
  }
  if (abs >= 1_000_000) return `${sym}${(val / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sym}${(val / 1_000).toFixed(1)}K`;
  return `${sym}${Math.round(val)}`;
}

export function SalesPurchaseChart({
  vouchers,
  currency,
}: {
  vouchers: ChartVoucherRow[];
  currency: string;
}) {
  const [mode, setMode] = useState<'monthly' | 'yearly'>('monthly');

  const series = useMemo(() => {
    const map = new Map<string, { key: string; label: string; sales: number; purchases: number }>();
    for (const v of vouchers) {
      if (v.status !== 'POSTED') continue;
      if (v.type !== 'SAL' && v.type !== 'PUR') continue;
      const d = String(v.date || '');
      if (d.length < 7) continue;
      const key = mode === 'monthly' ? d.slice(0, 7) : d.slice(0, 4);
      const yr = d.slice(0, 4);
      const mIdx = Math.max(0, Math.min(11, parseInt(d.slice(5, 7), 10) - 1));
      const label = mode === 'monthly' ? `${MONTH_NAMES[mIdx]} ${yr}` : yr;
      const cur = map.get(key) || { key, label, sales: 0, purchases: 0 };
      const amt = Number(v.base ?? v.gross ?? 0) || 0;
      if (v.type === 'SAL') cur.sales += amt;
      else cur.purchases += amt;
      map.set(key, cur);
    }
    const rows = Array.from(map.values()).sort((a, b) => a.key.localeCompare(b.key));
    return mode === 'monthly' ? rows.slice(-12) : rows.slice(-8);
  }, [vouchers, mode]);

  const maxVal = Math.max(1, ...series.flatMap((s) => [s.sales, s.purchases]));
  const niceMax = Math.ceil((maxVal * 1.15) / 100) * 100 || 100;
  const ticks = [1, 0.75, 0.5, 0.25, 0].map((f) => niceMax * f);

  return (
    <section className="panel" style={{ padding: '14px 16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '15px', color: '#0f172a' }}>
            {mode === 'monthly' ? 'Monthly' : 'Yearly'} Performance: Sales vs Purchases
          </h3>
          <p className="muted" style={{ margin: '2px 0 0', fontSize: '12px' }}>
            Taxable turnover comparison across posted {mode === 'monthly' ? 'months' : 'years'}
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '11.5px', fontWeight: 600, color: '#334155' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ width: '10px', height: '10px', borderRadius: '2px', background: '#0284c7', display: 'inline-block' }} />
              Sales Turnover
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ width: '10px', height: '10px', borderRadius: '2px', background: '#dc2626', display: 'inline-block' }} />
              Purchases
            </span>
          </div>
          <div style={{ display: 'inline-flex', border: '1px solid #cbd5e1', borderRadius: '7px', overflow: 'hidden', background: '#f8fafc' }}>
            <button
              type="button"
              onClick={() => setMode('monthly')}
              style={{
                border: 'none', padding: '5px 11px', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer',
                background: mode === 'monthly' ? '#0f172a' : 'transparent',
                color: mode === 'monthly' ? '#ffffff' : '#475569',
              }}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setMode('yearly')}
              style={{
                border: 'none', padding: '5px 11px', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer',
                background: mode === 'yearly' ? '#0f172a' : 'transparent',
                color: mode === 'yearly' ? '#ffffff' : '#475569',
              }}
            >
              Yearly
            </button>
          </div>
        </div>
      </div>

      {series.length === 0 ? (
        <div className="empty-state" style={{ padding: '24px' }}>
          <span>No posted Sales or Purchase invoices yet to chart.</span>
        </div>
      ) : (
        <div style={{ position: 'relative', height: '215px', display: 'flex', gap: '8px', alignItems: 'stretch' }}>
          {/* Y-axis ticks */}
          <div style={{ width: '68px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', alignItems: 'flex-end', paddingBottom: '26px', paddingTop: '14px', fontSize: '10.5px', color: '#64748b', fontWeight: 600, flexShrink: 0 }}>
            {ticks.map((t, i) => (
              <span key={i}>{formatShortMoney(t, currency)}</span>
            ))}
          </div>

          {/* Plot area */}
          <div style={{ flex: 1, position: 'relative', display: 'flex', flexDirection: 'column', minWidth: 0, overflowX: 'auto' }}>
            <div style={{ flex: 1, position: 'relative', display: 'flex', alignItems: 'flex-end', gap: '18px', padding: '14px 16px 0', minWidth: `${Math.max(320, series.length * 92)}px`, borderBottom: '1px solid #cbd5e1' }}>
              {/* Grid lines */}
              {[0, 0.25, 0.5, 0.75, 1].map((f) => (
                <div
                  key={f}
                  style={{
                    position: 'absolute', left: 0, right: 0, bottom: `${f * 100}%`,
                    borderTop: '1px dashed #e2e8f0', pointerEvents: 'none',
                  }}
                />
              ))}

              {series.map((row) => {
                const sPct = Math.max(row.sales > 0 ? 3 : 0, (row.sales / niceMax) * 100);
                const pPct = Math.max(row.purchases > 0 ? 3 : 0, (row.purchases / niceMax) * 100);
                return (
                  <div
                    key={row.key}
                    style={{ position: 'relative', flex: '0 0 auto', width: '76px', height: '100%', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: '8px', zIndex: 1 }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end', width: '28px' }}>
                      {row.sales > 0 && (
                        <span style={{ fontSize: '9.5px', fontWeight: 700, color: '#0284c7', marginBottom: '3px', whiteSpace: 'nowrap' }}>
                          {formatShortMoney(row.sales, currency)}
                        </span>
                      )}
                      <div
                        title={`${row.label} Sales: ${formatShortMoney(row.sales, currency)}`}
                        style={{
                          width: '100%', height: `${sPct}%`,
                          background: 'linear-gradient(180deg, #0ea5e9, #0369a1)',
                          borderRadius: '4px 4px 0 0',
                          transition: 'height 0.25s ease',
                        }}
                      />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end', width: '28px' }}>
                      {row.purchases > 0 && (
                        <span style={{ fontSize: '9.5px', fontWeight: 700, color: '#dc2626', marginBottom: '3px', whiteSpace: 'nowrap' }}>
                          {formatShortMoney(row.purchases, currency)}
                        </span>
                      )}
                      <div
                        title={`${row.label} Purchases: ${formatShortMoney(row.purchases, currency)}`}
                        style={{
                          width: '100%', height: `${pPct}%`,
                          background: 'linear-gradient(180deg, #f87171, #b91c1c)',
                          borderRadius: '4px 4px 0 0',
                          transition: 'height 0.25s ease',
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* X-axis labels */}
            <div style={{ display: 'flex', gap: '18px', padding: '6px 16px 0', minWidth: `${Math.max(320, series.length * 92)}px`, height: '26px', flexShrink: 0 }}>
              {series.map((row) => (
                <div key={row.key} style={{ flex: '0 0 auto', width: '76px', textAlign: 'center', fontSize: '11px', fontWeight: 700, color: '#334155', whiteSpace: 'nowrap' }}>
                  {row.label}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
