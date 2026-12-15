// SPDX-License-Identifier: AGPL-3.0-only
/** `value` in `currency`; a code that is not ISO 4217 falls back to "N CODE". */
export function formatMoney(value: number, currency: string, lng: string): string {
  try {
    return new Intl.NumberFormat(lng, { style: "currency", currency }).format(value);
  } catch {
    return `${new Intl.NumberFormat(lng).format(value)} ${currency}`.trim();
  }
}
