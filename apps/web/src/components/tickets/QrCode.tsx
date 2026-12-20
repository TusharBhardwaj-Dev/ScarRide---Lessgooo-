import { qrCode } from '@scarride/geo-core';
import { useMemo } from 'react';

/** Always dark on white with a white edge, so that a scanner can read it in either theme. */
export function QrCode({ text, label }: { text: string; label: string }) {
  const { d, size } = useMemo(() => {
    const m = qrCode(text);
    const path = m.flatMap((row, r) =>
      row.flatMap((dark, c) => (dark ? [`M${c + 4} ${r + 4}h1v1h-1z`] : [])),
    );
    return { d: path.join(''), size: m.length + 8 };
  }, [text]);
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
      className="block w-full rounded-md"
      data-testid="qr-code"
    >
      <rect width={size} height={size} fill="#FFFFFF" />
      <path d={d} fill="#000000" />
    </svg>
  );
}
