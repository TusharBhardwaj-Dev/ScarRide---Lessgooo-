import type { SharedTrip } from '@scarride/geo-core';

export interface CardText {
  title: string;
  times: string;
  rows: { line: string; color?: string | undefined; text: string }[];
  note: string;
  /** Set in Demo mode: written across the picture (ADR-004). */
  demo?: string | undefined;
}

const W = 1080;
const FONT = '"Segoe UI", Roboto, "Noto Sans", "Noto Sans Devanagari", sans-serif';

function wrap(c: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && c.measureText(next).width > width) {
      out.push(line);
      line = word;
    } else line = next;
  }
  return [...out, line];
}

/** Draws the trip as a picture on this device. The logo is the supplied file, unchanged. */
export async function drawCard(trip: SharedTrip, text: CardText): Promise<File> {
  const logo = new Image();
  logo.src = '/brand/logo_512x512.png';
  await logo.decode();
  const canvas = document.createElement('canvas');
  const c = canvas.getContext('2d');
  if (!c) throw new Error('no canvas');
  c.font = `34px ${FONT}`;
  const rows = text.rows.map((r) => ({ ...r, lines: wrap(c, r.text, r.line ? 700 : 900) }));
  c.font = `700 52px ${FONT}`;
  const title = wrap(c, text.title, W - 160);
  const H =
    300 + title.length * 64 + 110 + rows.reduce((a, r) => a + r.lines.length * 46 + 34, 0) + 110;
  canvas.width = W;
  canvas.height = H;
  c.fillStyle = '#FFFFFF';
  c.fillRect(0, 0, W, H);
  c.textBaseline = 'top';
  c.drawImage(logo, 80, 70, 130, 130);
  c.fillStyle = '#0F1B2D';
  c.font = `800 50px ${FONT}`;
  c.fillText('ScarRide', 240, 105);
  let y = 260;
  c.font = `700 52px ${FONT}`;
  for (const l of title) {
    c.fillText(l, 80, y);
    y += 64;
  }
  c.font = `600 42px ${FONT}`;
  c.fillText(text.times, 80, y + 14);
  y += 110;
  for (const r of rows) {
    let x = 80;
    if (r.line) {
      c.font = `700 32px ${FONT}`;
      const w = Math.min(190, c.measureText(r.line).width + 32);
      c.fillStyle = r.color ?? '#4A5872';
      c.fillRect(80, y - 4, w, 48);
      c.fillStyle = '#FFFFFF';
      c.fillText(r.line, 96, y + 2, w - 32);
      x = 300;
    }
    c.fillStyle = '#0F1B2D';
    c.font = `34px ${FONT}`;
    for (const l of r.lines) {
      c.fillText(l, x, y);
      y += 46;
    }
    y += 34;
  }
  c.fillStyle = '#4A5872';
  c.font = `28px ${FONT}`;
  for (const l of wrap(c, text.note, W - 160)) {
    c.fillText(l, 80, y + 20);
    y += 38;
  }
  if (text.demo) {
    c.save();
    c.translate(W / 2, H / 2);
    c.rotate(-Math.PI / 8);
    c.textAlign = 'center';
    c.globalAlpha = 0.16;
    c.fillStyle = '#B42318';
    c.font = `800 120px ${FONT}`;
    c.fillText(text.demo, 0, -60, W * 1.05);
    c.restore();
  }
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
  if (!blob) throw new Error('no picture');
  return new File([blob], `${trip.demo ? 'demo-' : ''}trip.png`, { type: 'image/png' });
}
