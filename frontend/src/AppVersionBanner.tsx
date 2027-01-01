import { useEffect, useState } from 'react';
import { CheckCircle2, DownloadCloud, RefreshCw } from 'lucide-react';
import pkg from '../package.json';
import localVersionMeta from '../public/version.json';

interface RemoteVersionInfo {
  version: string;
  build?: string;
  appUrl?: string;
  releaseNotes?: string;
}

function compareSemver(remote: string, current: string): number {
  const rParts = remote.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const cParts = current.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(rParts.length, cParts.length);
  for (let i = 0; i < len; i++) {
    const r = rParts[i] || 0;
    const c = cParts[i] || 0;
    if (r > c) return 1;
    if (r < c) return -1;
  }
  return 0;
}

function isNewerBuildOrVersion(remote: RemoteVersionInfo, currentVersion: string, currentBuild: string): boolean {
  const cmp = compareSemver(remote.version, currentVersion);
  if (cmp > 0) return true;
  if (cmp < 0) return false;
  const rBuild = String(remote.build || '').trim();
  const cBuild = String(currentBuild || '').trim();
  return Boolean(rBuild && (!cBuild || rBuild > cBuild));
}

export function AppVersionBanner({ inline = false }: { inline?: boolean }) {
  const currentVersion = pkg.version || '1.2.0';
  const currentBuild = String((localVersionMeta as RemoteVersionInfo)?.build || '');
  const [remoteInfo, setRemoteInfo] = useState<RemoteVersionInfo | null>(null);
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    let active = true;
    const checkUrl = `./version.json?t=${Date.now()}`;
    fetch(checkUrl, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: RemoteVersionInfo | null) => {
        if (!active || !data?.version) return;
        if (isNewerBuildOrVersion(data, currentVersion, currentBuild)) {
          setRemoteInfo(data);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [currentVersion, currentBuild]);

  const handleReloadLatest = async () => {
    setUpdating(true);
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.update().catch(() => {})));
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      window.location.reload();
    } catch {
      window.location.reload();
    }
  };

  if (inline) {
    if (remoteInfo) {
      return (
        <button
          type="button"
          onClick={() => void handleReloadLatest()}
          disabled={updating}
          title={remoteInfo.releaseNotes || 'New version available — click to reload latest'}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            fontSize: '11px',
            fontWeight: 800,
            color: '#92400e',
            background: '#fef3c7',
            border: '1px solid #f59e0b',
            padding: '2px 9px',
            borderRadius: '999px',
            cursor: updating ? 'wait' : 'pointer',
            verticalAlign: 'middle',
          }}
        >
          <DownloadCloud size={12} />
          <span>{updating ? 'Updating…' : `Update: v${remoteInfo.version}`}</span>
        </button>
      );
    }
    return (
      <span
        className="version-badge"
        title={`Running latest UnitBiz ERP build (${currentBuild || 'dev'})`}
        style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
      >
        <CheckCircle2 size={11} style={{ color: '#10b981' }} />
        <span>v{currentVersion} · Latest</span>
      </span>
    );
  }

  if (remoteInfo) {
    return (
      <div
        style={{
          background: 'linear-gradient(90deg, #fef3c7 0%, #fde68a 100%)',
          border: '1px solid #f59e0b',
          borderRadius: '10px',
          padding: '9px 14px',
          marginBottom: '12px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          color: '#78350f',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
          <DownloadCloud size={18} style={{ color: '#d97706', flexShrink: 0 }} />
          <div>
            <div style={{ fontSize: '12.5px', fontWeight: 800 }}>
              New Version v{remoteInfo.version} Available! (Current: v{currentVersion})
            </div>
            <div style={{ fontSize: '11px', color: '#92400e' }}>
              {remoteInfo.releaseNotes || 'Reload to load the latest update & clear old cache.'}
            </div>
          </div>
        </div>
        <button
          type="button"
          disabled={updating}
          onClick={() => void handleReloadLatest()}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            background: '#d97706',
            color: '#fff',
            border: 'none',
            borderRadius: '7px',
            padding: '6px 12px',
            fontSize: '12px',
            fontWeight: 800,
            cursor: updating ? 'wait' : 'pointer',
          }}
        >
          <RefreshCw size={13} />
          <span>{updating ? 'Updating…' : 'Update Now'}</span>
        </button>
      </div>
    );
  }

  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        fontSize: '11.5px',
        fontWeight: 800,
        color: '#065f46',
        background: '#d1fae5',
        border: '1px solid #34d399',
        padding: '4px 11px',
        borderRadius: '999px',
        marginBottom: '12px',
      }}
      title={`Build: ${currentBuild || 'local'}`}
    >
      <CheckCircle2 size={13} style={{ color: '#059669' }} />
      <span>App Version: v{currentVersion} (Latest)</span>
    </div>
  );
}
