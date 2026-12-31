// Zero-dependency native IndexedDB store for UnitBiz ERP Offline Sync Queue

export interface OfflineVoucher {
  id?: number;
  localRef: string;
  companyId: number;
  label: string;
  voucherType: string;
  endpoint: string;
  method: 'POST' | 'PUT' | 'PATCH';
  payload: unknown;
  status: 'PENDING' | 'SYNCING' | 'FAILED';
  errorMessage?: string;
  createdAt: number;
}

const DB_NAME = 'unitbiz_offline_db';
const DB_VERSION = 1;
const STORE_NAME = 'offline_vouchers';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not supported in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
        store.createIndex('companyId', 'companyId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open offline database.'));
  });
}

export async function idbAddOfflineVoucher(entry: Omit<OfflineVoucher, 'id'>): Promise<OfflineVoucher> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.add(entry);
    req.onsuccess = () => resolve({ ...entry, id: Number(req.result) });
    req.onerror = () => reject(req.error || new Error('Failed to save offline voucher.'));
  });
}

export async function idbListOfflineVouchers(companyId?: number): Promise<OfflineVoucher[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = companyId
      ? store.index('companyId').getAll(companyId)
      : store.getAll();
    req.onsuccess = () => {
      const rows = (req.result || []) as OfflineVoucher[];
      resolve(rows.sort((a, b) => a.createdAt - b.createdAt));
    };
    req.onerror = () => reject(req.error || new Error('Failed to read offline queue.'));
  });
}

export async function idbUpdateOfflineVoucher(id: number, patch: Partial<OfflineVoucher>): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const getReq = store.get(id);
    getReq.onsuccess = () => {
      const current = getReq.result as OfflineVoucher | undefined;
      if (!current) {
        resolve();
        return;
      }
      const putReq = store.put({ ...current, ...patch, id });
      putReq.onsuccess = () => resolve();
      putReq.onerror = () => reject(putReq.error);
    };
    getReq.onerror = () => reject(getReq.error);
  });
}

export async function idbDeleteOfflineVoucher(id: number): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const req = tx.objectStore(STORE_NAME).delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}
