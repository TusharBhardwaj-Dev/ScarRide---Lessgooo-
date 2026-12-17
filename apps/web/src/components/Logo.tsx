/**
 * The supplied ScarRide logo, served unchanged from /brand (copied from assets/brand).
 * Never recolour, redraw or stretch it: always square, minimum 24 px (docs/brand.md).
 */
export function Logo({ size = 32, alt }: { size?: number; alt: string }) {
  const px = Math.max(size, 24);
  return (
    <img
      src="/brand/logo.svg"
      width={px}
      height={px}
      alt={alt}
      className="shrink-0"
      style={{ width: px, height: px }}
    />
  );
}
