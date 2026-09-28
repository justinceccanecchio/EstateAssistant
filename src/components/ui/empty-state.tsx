import type { ReactNode } from "react";

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed border-stone-300 bg-white/60 px-6 py-14 text-center">
      {icon ? <div className="mb-3 rounded-full bg-brand-50 p-3 text-brand-600">{icon}</div> : null}
      <h2 className="text-lg font-semibold text-stone-900">{title}</h2>
      {children ? <div className="mt-1 max-w-md text-[15px] text-stone-600">{children}</div> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
