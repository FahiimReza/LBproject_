/** Bangladesh mobile numbers: +8801[3-9]xxxxxxxx. */
export function normalizeBdPhone(input: string): string | null {
  const digits = input.replace(/[\s\-()]/g, '');
  const m = /^(?:\+?880|0)?(1[3-9]\d{8})$/.exec(digits);
  return m ? `+880${m[1]}` : null;
}

/** +8801711000001 -> 01711 000001 */
export function formatPhone(e164: string): string {
  const m = /^\+880(1[3-9]\d{2})(\d{6})$/.exec(e164);
  return m ? `0${m[1]} ${m[2]}` : e164;
}
