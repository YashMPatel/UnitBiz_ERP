import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export function LocalQrImage({
  value,
  size = 96,
  alt = 'QR Code',
  style,
}: {
  value: string;
  size?: number;
  alt?: string;
  style?: React.CSSProperties;
}) {
  const [dataUrl, setDataUrl] = useState('');

  useEffect(() => {
    let active = true;
    if (!value) {
      setDataUrl('');
      return;
    }
    void QRCode.toDataURL(value, { width: size * 2, margin: 1 })
      .then((url) => { if (active) setDataUrl(url); })
      .catch(() => { if (active) setDataUrl(''); });
    return () => { active = false; };
  }, [value, size]);

  if (!dataUrl) return null;
  return <img src={dataUrl} alt={alt} style={{ width: size, height: size, display: 'block', ...style }} />;
}
