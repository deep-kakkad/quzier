import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export default function QR({ text, className = '' }: { text: string; className?: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    QRCode.toDataURL(text, { margin: 0, width: 512, errorCorrectionLevel: 'M', color: { dark: '#111111', light: '#ffffff' } })
      .then(setSrc)
      .catch(() => setSrc(''));
  }, [text]);
  return src ? <img src={src} alt={`QR code for ${text}`} className={className} /> : null;
}
