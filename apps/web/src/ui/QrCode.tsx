import { qrModules } from "@openkedai/escpos";
import { useMemo } from "react";

/** A QR code as an SVG, with its quiet zone, crisp at any size. */
export function QrCode({
  value,
  size = 220,
  label,
  className = "",
}: {
  value: string;
  size?: number;
  label: string;
  /** Extra classes, e.g. a size that follows the screen. */
  className?: string;
}) {
  const path = useMemo(() => {
    const modules = qrModules(value);
    return modules
      .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x + 4} ${y + 4}h1v1h-1z` : "")))
      .join("");
  }, [value]);
  const count = useMemo(() => qrModules(value).length + 8, [value]);
  return (
    <svg
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox={`0 0 ${count} ${count}`}
      shapeRendering="crispEdges"
      className={`rounded-lg bg-paper ${className}`}
    >
      <rect width={count} height={count} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
