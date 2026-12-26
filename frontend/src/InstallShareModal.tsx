import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface Props {
  onClose: () => void;
}

export function InstallShareModal({ onClose }: Props) {
  const [qr, setQr] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const shareUrl = window.location.origin && window.location.origin !== 'null'
    ? `${window.location.origin}${window.location.pathname}`
    : 'https://yashmpatel.github.io/UnitBiz_ERP/';

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(shareUrl, { width: 220, margin: 2 })
      .then((value) => { if (active) setQr(value); })
      .catch(() => { if (active) setError('Could not generate the share QR code.'); });
    return () => { active = false; };
  }, [shareUrl]);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('Copy link:', shareUrl);
    }
  };

  return (
    <div className="overlay" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="dialog compact" role="dialog" aria-modal="true" aria-labelledby="share-title">
        <div className="dialog-heading">
          <div><p className="eyebrow">UNITBIZ ERP</p><h2 id="share-title">Install App / Share Link</h2></div>
          <button className="icon-button" onClick={onClose} aria-label="Close">×</button>
        </div>
        {qr ? <img className="qr-image" src={qr} alt="QR code for the UnitBiz ERP sign-in link" /> : <p>{error || 'Preparing QR code...'}</p>}
        <p className="muted center">Scan to open the UnitBiz ERP sign-in page.</p>
        <div className="share-link">
          <span>{shareUrl}</span>
          <button className="button secondary" onClick={() => void copyLink()}>{copied ? 'Copied!' : 'Copy link'}</button>
        </div>
        <button className="button primary full" onClick={onClose}>Done</button>
      </section>
    </div>
  );
}
