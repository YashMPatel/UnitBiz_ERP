import { useEffect, useState } from 'react';
import { CloudOff, RefreshCw, Trash2, Wifi, X } from 'lucide-react';
import {
  getPendingVouchers,
  OFFLINE_QUEUE_EVENT,
  removePendingVoucher,
  syncPendingVouchers,
} from './db/offlineSyncEngine';
import type { OfflineVoucher } from './db/unitbizDb';

interface Props {
  companyId: number;
  onSynced?: (message: string) => void;
}

export function OfflineQueueBadge({ companyId, onSynced }: Props) {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [queue, setQueue] = useState<OfflineVoucher[]>([]);
  const [open, setOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const reload = async () => {
    const rows = await getPendingVouchers(companyId);
    setQueue(rows);
  };

  useEffect(() => {
    void reload();
    const onQueue = () => void reload();
    const onOnline = async () => {
      setOnline(true);
      const res = await syncPendingVouchers(companyId);
      if (res.synced > 0 && onSynced) {
        onSynced(`Back online! Synced ${res.synced} queued offline entr${res.synced === 1 ? 'y' : 'ies'}.`);
      }
      await reload();
    };
    const onOffline = () => setOnline(false);

    window.addEventListener(OFFLINE_QUEUE_EVENT, onQueue);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener(OFFLINE_QUEUE_EVENT, onQueue);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [companyId]);

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      const res = await syncPendingVouchers(companyId);
      if (onSynced) {
        if (res.synced > 0 || res.failed > 0) {
          onSynced(`Offline sync: ${res.synced} synced, ${res.failed} failed.`);
        } else {
          onSynced(online ? 'No pending entries left to sync.' : 'Still offline — entries remain queued safely.');
        }
      }
      await reload();
    } finally {
      setSyncing(false);
    }
  };

  if (online && queue.length === 0) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={online ? 'Pending offline sync entries' : 'Offline Mode — new entries queue safely in IndexedDB'}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          padding: '5px 10px',
          borderRadius: 999,
          border: `1px solid ${online ? '#f59e0b' : '#ef4444'}`,
          background: online ? '#fef3c7' : '#fef2f2',
          color: online ? '#92400e' : '#b91c1c',
          fontSize: 11.5,
          fontWeight: 700,
          cursor: 'pointer',
          whiteSpace: 'nowrap',
        }}
      >
        {online ? <Wifi size={13} /> : <CloudOff size={13} />}
        <span>{online ? `Sync Queue (${queue.length})` : `Offline${queue.length ? ` · ${queue.length}` : ''}`}</span>
      </button>

      {open && (
        <div className="overlay" role="presentation">
          <section className="dialog" role="dialog" aria-modal="true" style={{ maxWidth: 640, width: '94vw' }}>
            <div className="dialog-heading">
              <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                {online ? <Wifi size={18} /> : <CloudOff size={18} />} Offline Sync Queue ({queue.length})
              </h2>
              <button type="button" className="icon-button" onClick={() => setOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <p className="muted" style={{ fontSize: 12.5, marginTop: 0 }}>
              {online
                ? 'Connection is active. Queued offline entries can be synced to the database below.'
                : 'No internet detected. New draft entries saved offline stay safely queued in this browser (IndexedDB) and auto-sync when online.'}
            </p>
            <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
              <button
                type="button"
                className="button primary"
                disabled={syncing || !online || queue.length === 0}
                onClick={() => void handleSyncNow()}
              >
                <RefreshCw size={14} /> {syncing ? 'Syncing…' : 'Sync All Now'}
              </button>
              <button type="button" className="button secondary" onClick={() => setOpen(false)}>
                Close
              </button>
            </div>
            {queue.length === 0 ? (
              <div className="empty-state">All entries are synced with the server.</div>
            ) : (
              <div className="table-scroll" style={{ maxHeight: 320 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Ref</th>
                      <th>Entry</th>
                      <th>Status</th>
                      <th>Queued</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {queue.map((item) => (
                      <tr key={item.id}>
                        <td className="mono">{item.localRef}</td>
                        <td>
                          <strong>{item.label}</strong>
                          <div className="muted" style={{ fontSize: 11 }}>{item.voucherType} · {item.endpoint}</div>
                          {item.errorMessage && (
                            <div style={{ color: '#b91c1c', fontSize: 11, marginTop: 2 }}>{item.errorMessage}</div>
                          )}
                        </td>
                        <td>
                          <span
                            className={`pill ${
                              item.status === 'FAILED' ? 'danger' : item.status === 'SYNCING' ? 'warning' : 'neutral'
                            }`}
                          >
                            {item.status}
                          </span>
                        </td>
                        <td style={{ fontSize: 11.5, whiteSpace: 'nowrap' }}>
                          {new Date(item.createdAt).toLocaleTimeString()}
                        </td>
                        <td>
                          {item.id && (
                            <button
                              type="button"
                              className="icon-button"
                              title="Remove from queue"
                              onClick={() => void removePendingVoucher(item.id!)}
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
            )}
          </section>
        </div>
      )}
    </>
  );
}
