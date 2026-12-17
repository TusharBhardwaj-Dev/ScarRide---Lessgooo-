import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import { findRepoRoot } from '@scarride/config';
import { brand } from '@scarride/design-tokens';
import { getRuntime } from '@/lib/server';

export const alt = 'ScarRide - Lessgooo!';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const dynamic = 'force-dynamic';

/** Share card: supplied logo (unchanged) + name. Watermarked in Demo mode (ADR-004 §3). */
export default function OpengraphImage() {
  const logo = readFileSync(
    join(/* turbopackIgnore: true */ findRepoRoot(), 'assets', 'brand', 'logo_512x512.png'),
  );
  const src = `data:image/png;base64,${logo.toString('base64')}`;
  const demo = getRuntime().appMode === 'demo';
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        gap: 56,
        padding: 80,
        background: '#FFFFFF',
        color: brand.navy,
        position: 'relative',
      }}
    >
      <img src={src} width={280} height={280} alt="" />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ fontSize: 76, fontWeight: 800, letterSpacing: -1 }}>ScarRide</div>
        <div style={{ fontSize: 44, fontWeight: 600, color: '#4A5872' }}>Lessgooo!</div>
        <div style={{ fontSize: 30, maxWidth: 640, color: '#0F1B2D' }}>
          Metro, bus, train, auto and cab across India. Every price labelled.
        </div>
      </div>
      {demo && (
        <div
          style={{
            position: 'absolute',
            right: 40,
            top: 40,
            padding: '10px 24px',
            border: '4px dashed #9A3412',
            color: '#9A3412',
            background: '#FFEDD5',
            fontSize: 40,
            fontWeight: 800,
          }}
        >
          DEMO
        </div>
      )}
    </div>,
    size,
  );
}
