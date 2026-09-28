import { AlertTriangle, BadgeCheck, CircleDashed, CircleDot, Loader2, ScanSearch } from "lucide-react";
import { STATUS_LABELS, EVIDENCE_LABELS } from "@/lib/status";
import type { EvidenceQuality, ItemStatus } from "@/lib/types";
import { Badge } from "./ui/badge";
import { cn } from "@/lib/cn";

const STATUS_STYLE: Record<ItemStatus, { tone: Parameters<typeof Badge>[0]["tone"]; Icon: typeof CircleDot; spin?: boolean }> = {
  draft: { tone: "neutral", Icon: CircleDashed },
  analyzing: { tone: "blue", Icon: Loader2, spin: true },
  needs_review: { tone: "amber", Icon: ScanSearch },
  ready: { tone: "brand", Icon: CircleDot },
  approved: { tone: "green", Icon: BadgeCheck },
  error: { tone: "red", Icon: AlertTriangle },
};

/** Status is always communicated with an icon and text, never color alone. */
export function StatusBadge({ status, className }: { status: ItemStatus; className?: string }) {
  const { tone, Icon, spin } = STATUS_STYLE[status];
  return (
    <Badge tone={tone} className={className}>
      <Icon className={cn("size-3.5", spin && "animate-spin")} aria-hidden />
      {STATUS_LABELS[status]}
    </Badge>
  );
}

const EVIDENCE_BARS: Record<EvidenceQuality, number> = { strong: 4, moderate: 3, weak: 2, insufficient: 0 };
const EVIDENCE_COLOR: Record<EvidenceQuality, string> = {
  strong: "bg-emerald-600",
  moderate: "bg-brand-500",
  weak: "bg-amber-500",
  insufficient: "bg-stone-400",
};

export function EvidenceMeter({ quality, compact }: { quality: EvidenceQuality | null; compact?: boolean }) {
  if (!quality) return <span className="text-xs text-stone-500">No price research yet</span>;
  const bars = EVIDENCE_BARS[quality];
  return (
    <span className="inline-flex items-center gap-1.5" title={EVIDENCE_LABELS[quality]}>
      <span className="flex items-end gap-0.5" aria-hidden>
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={cn("w-1 rounded-sm", i < bars ? EVIDENCE_COLOR[quality] : "bg-stone-200")} style={{ height: 5 + i * 3 }} />
        ))}
      </span>
      <span className={cn("font-medium text-stone-700", compact ? "text-xs" : "text-sm")}>{compact ? EVIDENCE_LABELS[quality].replace(" evidence", "") : EVIDENCE_LABELS[quality]}</span>
    </span>
  );
}
