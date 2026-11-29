/** Month index = year * 12 + (month - 1). */
export function toMonth(v: unknown, now: Date): number | null {
  if (v === "present") return now.getUTCFullYear() * 12 + now.getUTCMonth();
  if (typeof v === "number" && Number.isInteger(v) && v >= 1900 && v <= 2200) return v * 12;
  if (typeof v !== "string") return null;
  const m = /^(\d{4})-(\d{2})$/.exec(v.trim());
  if (!m) return null;
  const month = Number(m[2]);
  if (month < 1 || month > 12) return null;
  return Number(m[1]) * 12 + month - 1;
}

export function fromMonth(i: number): string {
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
}
