import Link from "next/link";
import { brand } from "@/config/brand";
import { cn } from "@/lib/cn";

/**
 * EstateAssistant "EA house" monogram. The A's angled strokes (with its
 * crossbar) form the roof; the E's stem and three arms form the house.
 * Drawn on a 32×32 grid with one stroke weight so it stays legible at
 * 24–32 px. Keep in sync with public/brand/*.svg and src/app/icon.svg.
 */
export const LOGO_PATHS = {
  roof: "M3 14.5 L16 3 L29 14.5", // A: angled strokes
  crossbar: "M9.2 9.5 H22.8", // A: crossbar
  house: "M24.5 17.25 H7.5 V29 H24.5 M7.5 23.1 H20.5", // E: stem + arms
} as const;
export const LOGO_STROKE = 3.2;
export const BRAND_GREEN = "#2f6453"; // matches --color-brand-600

type Tone = "brand" | "white";

export function LogoMark({ size = 32, tone = "brand", title, className }: { size?: number; tone?: Tone; title?: string; className?: string }) {
  const color = tone === "white" ? "#ffffff" : BRAND_GREEN;
  return (
    <svg
      viewBox="0 0 32 32"
      width={size}
      height={size}
      className={cn("shrink-0", className)}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      <g fill="none" stroke={color} strokeWidth={LOGO_STROKE} strokeLinecap="square" strokeLinejoin="miter">
        <path d={LOGO_PATHS.roof} />
        <path d={LOGO_PATHS.crossbar} />
        <path d={LOGO_PATHS.house} />
      </g>
    </svg>
  );
}

/** Horizontal logo: monogram + wordmark. The wordmark text is the accessible name. */
export function LogoLockup({ size = 30, tone = "brand", className }: { size?: number; tone?: Tone; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark size={size} tone={tone} />
      <span className={cn("text-[17px] font-semibold tracking-tight", tone === "white" ? "text-white" : "text-stone-900")}>{brand.name}</span>
    </span>
  );
}

/** Logo link used in headers. Navigates Home by default. */
export function Logo({ href = "/", tone = "brand", size = 30, compact = false }: { href?: string; tone?: Tone; size?: number; compact?: boolean }) {
  return (
    <Link href={href} className="inline-flex min-h-11 shrink-0 items-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600" aria-label={`${brand.name} home`}>
      {/* compact: mark only on very narrow phones, full lockup from 360px up */}
      {compact ? (
        <>
          <span className="min-[360px]:hidden">
            <LogoMark size={size} tone={tone} />
          </span>
          <span className="hidden min-[360px]:block">
            <LogoLockup size={size} tone={tone} />
          </span>
        </>
      ) : (
        <LogoLockup size={size} tone={tone} />
      )}
    </Link>
  );
}
