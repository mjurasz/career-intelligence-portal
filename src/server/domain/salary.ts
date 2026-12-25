/** Salary normalisation helpers. */
export type SalaryPeriod = "month" | "year" | "hour" | "day" | "week" | null | undefined;

export function toMonthly(amount: number | null | undefined, period: SalaryPeriod): number | null {
  if (amount == null || !Number.isFinite(amount)) return null;
  switch (period) {
    case "year":
      return amount / 12;
    case "week":
      return amount * 52 / 12;
    case "hour":
      return amount * 168;
    case "day":
      return amount * 21;
    default:
      return amount;
  }
}

/** Very small static FX table for comparing salaries; good enough for coarse fit, documented as such. */
const FX_TO_PLN: Record<string, number> = { PLN: 1, EUR: 4.3, USD: 4.0, GBP: 5.1, CHF: 4.5 };

export function convertCurrency(amount: number | null, from: string | null | undefined, to: string): number | null {
  if (amount == null) return null;
  const f = FX_TO_PLN[(from ?? to).toUpperCase()];
  const t = FX_TO_PLN[to.toUpperCase()];
  if (!f || !t) return null;
  return (amount * f) / t;
}
