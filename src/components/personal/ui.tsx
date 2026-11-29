import type { CSSProperties, ReactNode } from "react";

export const P = { ink: "#0D2B1E", green: "#3D8A30", accent: "#5CB84A", muted: "#6B7280", line: "#E3E7E2", red: "#B42318", redBg: "#FEE2E2", amber: "#92400E", amberBg: "#FEF3C7", okBg: "#DCFCE7", ok: "#166534", soft: "#F3F9F1" };

export const inp: CSSProperties = { height: 40, padding: "0 12px", border: `1px solid ${P.line}`, borderRadius: 8, font: "inherit", fontSize: 14, background: "#fff", minWidth: 0, maxWidth: "100%", boxSizing: "border-box", width: "100%" };
export const card: CSSProperties = { background: "#fff", border: `1px solid ${P.line}`, borderRadius: 14, padding: 18, boxSizing: "border-box", minWidth: 0 };
export const h2: CSSProperties = { fontFamily: "Outfit, sans-serif", fontSize: 17, fontWeight: 600, color: P.ink, margin: "0 0 12px" };
export const btn = (kind: "primary" | "ghost" | "danger" = "ghost", small = false): CSSProperties => ({
  height: small ? 32 : 40,
  padding: small ? "0 11px" : "0 16px",
  borderRadius: 8,
  fontSize: small ? 13 : 14,
  fontWeight: 600,
  cursor: "pointer",
  fontFamily: "inherit",
  border: `1px solid ${kind === "primary" ? P.green : P.line}`,
  background: kind === "primary" ? P.green : "#fff",
  color: kind === "primary" ? "#fff" : kind === "danger" ? P.red : P.ink,
  whiteSpace: "nowrap",
});

export function Field({ label, hint, children, span }: { label: string; hint?: string; children: ReactNode; span?: number }) {
  return (
    <div style={{ minWidth: 0, gridColumn: span ? `span ${span}` : undefined }}>
      <label style={{ display: "block", fontSize: 12, fontWeight: 500, color: P.muted, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 5 }}>{label}</label>
      {children}
      {hint && <div style={{ fontSize: 12, color: P.muted, marginTop: 3 }}>{hint}</div>}
    </div>
  );
}

export const grid = (min = 220): CSSProperties => ({ display: "grid", gridTemplateColumns: `repeat(auto-fit, minmax(${min}px, 1fr))`, gap: 14 });

export function Notice({ children, tone = "amber" }: { children: ReactNode; tone?: "amber" | "red" | "green" }) {
  const t = tone === "red" ? [P.redBg, P.red, "#F5B5B0"] : tone === "green" ? [P.okBg, P.ok, "#A7E3B8"] : [P.amberBg, P.amber, "#F3D58B"];
  return <div style={{ background: t[0], color: t[1], border: `1px solid ${t[2]}`, borderRadius: 10, padding: "10px 14px", fontSize: 14, lineHeight: 1.5 }}>{children}</div>;
}

export function Chip({ children, bg = "#F3F4F6", fg = "#374151" }: { children: ReactNode; bg?: string; fg?: string }) {
  return <span style={{ display: "inline-block", background: bg, color: fg, borderRadius: 999, padding: "2px 10px", fontSize: 12, fontWeight: 600, whiteSpace: "nowrap" }}>{children}</span>;
}

/** Profilbild med initialer som reserv. */
export function PersonAvatar({ url, name, size = 36 }: { url?: string | null; name: string; size?: number }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
  const base: CSSProperties = { width: size, height: size, borderRadius: "50%", flexShrink: 0, display: "block" };
  if (url) return <img src={url} alt="" style={{ ...base, objectFit: "cover" }} />;
  return <div style={{ ...base, background: P.accent, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: size * 0.4 }}>{initials || "?"}</div>;
}
