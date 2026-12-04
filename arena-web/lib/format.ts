export const pct = (n: number, digits = 1) => `${n >= 0 ? "+" : ""}${(n * 100).toFixed(digits)}%`;
export const money = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);
export const dateTime = (s: string) => new Intl.DateTimeFormat("en", { month:"short", day:"2-digit", hour:"2-digit", minute:"2-digit", timeZone:"UTC" }).format(new Date(s)) + " UTC";
export const compact = (n: number) => new Intl.NumberFormat("en", { notation:"compact", maximumFractionDigits:1 }).format(n);
export const qty = (n: number) => new Intl.NumberFormat("en", { maximumSignificantDigits: 6 }).format(n);
