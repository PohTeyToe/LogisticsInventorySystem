/** The largest count that the API can hold. */
export const MOST = 2_147_483_647;

/** Reads a typed count. Not a number unless all of it is one: "1.5" must not become 15, and an empty field is not 0. */
export const wholeNumber = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text) : NaN);

/** Reads a typed amount of money, with a point. */
export const amount = (text: string) => (/^(\d+\.?\d*|\.\d+)$/.test(text.trim()) ? Number(text) : NaN);

/** Why this count cannot be saved, or nothing. */
export function wholeProblem(value: number, least = 0) {
  if (!Number.isInteger(value) || value < least) return `Enter a whole number, ${least} or more.`;
  return value > MOST ? `Enter ${MOST.toLocaleString()} or less.` : '';
}

export const amountProblem = (value: number, least = 0) =>
  (!Number.isFinite(value) || value < least ? `Enter an amount like 12.50${least > 0 ? `, ${least.toFixed(2)} or more` : ''}.` : '');
