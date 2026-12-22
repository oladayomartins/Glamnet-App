import type { ReactNode } from "react";

/** The console's container: a grey panel, matching the rest of the site. */
export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-glam-lg bg-sunken ${className}`}>{children}</div>;
}

/** Page heading used across the console. */
export function AdminHeader({ title, lede, action }: { title: string; lede: string; action?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-display text-[2.25rem] font-extrabold leading-[0.95] tracking-[-0.045em] text-ink sm:text-[2.75rem]">{title}</h1>
        <p className="mt-3 max-w-2xl text-[15px] text-ink-muted">{lede}</p>
      </div>
      {action}
    </div>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  /** "key": a figure to act on, outlined so it stands out from the rest. */
  tone?: "gold" | "warning" | "key";
}) {
  return (
    <Panel className={`p-4 sm:p-5 ${tone === "key" ? "ring-2 ring-inset ring-ink" : ""}`}>
      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">{label}</p>
      <p
        data-numeric
        className={`mt-2 font-display text-[1.75rem] font-extrabold leading-none tracking-[-0.03em] tabular-nums sm:text-[2rem] ${
          tone === "gold" ? "text-ink" : tone === "warning" ? "text-warning" : "text-ink"
        }`}
      >
        {value}
      </p>
      {hint ? <p className="mt-1.5 text-xs text-ink-muted">{hint}</p> : null}
    </Panel>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="rise-in rounded-glam-lg border-l-4 border-warning bg-sunken p-4 text-sm text-ink">
      {children}
    </p>
  );
}

export const fieldClass =
  "mt-1 min-h-10 w-full rounded-glam-sm border border-line bg-surface px-3 py-2 text-sm text-ink outline-none transition focus:border-ink";

export { LiveSwitch } from "./live-switch";
