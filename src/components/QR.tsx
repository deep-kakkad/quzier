import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export default function QR({ text, className = '' }: { text: string; className?: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    QRCode.toDataURL(text, { margin: 1, width: 480, errorCorrectionLevel: 'M' }).then(setSrc).catch(() => setSrc(''));
  }, [text]);
  return src ? <img src={src} alt={`QR code for ${text}`} className={`rounded-xl bg-white p-2 ${className}`} /> : null;
}
