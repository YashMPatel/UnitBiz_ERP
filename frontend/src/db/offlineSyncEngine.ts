import { authorizedFetch } from '../api';
import {
  idbAddOfflineVoucher,
  idbDeleteOfflineVoucher,
  idbListOfflineVouchers,
  idbUpdateOfflineVoucher,
} from './unitbizDb';
import type { OfflineVoucher } from './unitbizDb';

export const OFFLINE_QUEUE_EVENT = 'unitbiz:offline-queue-changed';

function notifyQueueChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OFFLINE_QUEUE_EVENT));
  }
}

export function isNetworkFailure(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (err instanceof TypeError) return true;
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes('unable to reach the backend server') ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed')
  );
}

export async function enqueueOfflineVoucher(input: {
  companyId: number;
  label: string;
  voucherType: string;
  endpoint: string;
  method?: 'POST' | 'PUT' | 'PATCH';
  payload: unknown;
}): Promise<OfflineVoucher> {
  const localRef = `OFFLINE-${Date.now().toString().slice(-6)}`;
  const entry = await idbAddOfflineVoucher({
    localRef,
    companyId: input.companyId,
    label: input.label,
    voucherType: input.voucherType,
    endpoint: input.endpoint,
    method: input.method || 'POST',
    payload: input.payload,
    status: 'PENDING',
    createdAt: Date.now(),
  });
  notifyQueueChanged();
  return entry;
}

export async function getPendingVouchers(companyId?: number): Promise<OfflineVoucher[]> {
  try {
    return await idbListOfflineVouchers(companyId);
  } catch {
    return [];
  }
}

export async function removePendingVoucher(id: number): Promise<void> {
  await idbDeleteOfflineVoucher(id);
  notifyQueueChanged();
}

let activeSyncPromise: Promise<{ synced: number; failed: number }> | null = null;

export async function syncPendingVouchers(
  companyId?: number,
): Promise<{ synced: number; failed: number }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { synced: 0, failed: 0 };
  }
  if (activeSyncPromise) return activeSyncPromise;

  activeSyncPromise = (async () => {
    let synced = 0;
    let failed = 0;
    try {
      const queue = await getPendingVouchers(companyId);
      if (queue.length === 0) return { synced: 0, failed: 0 };

      for (const item of queue) {
        if (!item.id) continue;
        await idbUpdateOfflineVoucher(item.id, { status: 'SYNCING', errorMessage: undefined });
        notifyQueueChanged();

        try {
          const res = await authorizedFetch(item.endpoint, {
            method: item.method,
            body: JSON.stringify(item.payload),
          });
          if (!res.ok) {
            const errBody = await res.text().catch(() => '');
            await idbUpdateOfflineVoucher(item.id, {
              status: 'FAILED',
              errorMessage: `HTTP ${res.status}: ${errBody.slice(0, 140) || 'Server rejected entry'}`,
            });
            failed++;
          } else {
            await idbDeleteOfflineVoucher(item.id);
            synced++;
          }
        } catch (netErr) {
          if (isNetworkFailure(netErr)) {
            await idbUpdateOfflineVoucher(item.id, {
              status: 'PENDING',
              errorMessage: 'Waiting for internet connection',
            });
            break;
          }
          await idbUpdateOfflineVoucher(item.id, {
            status: 'FAILED',
            errorMessage: netErr instanceof Error ? netErr.message : 'Sync failed',
          });
          failed++;
        }
        notifyQueueChanged();
      }
    } finally {
      activeSyncPromise = null;
      notifyQueueChanged();
    }
    return { synced, failed };
  })();

  return activeSyncPromise;
}
