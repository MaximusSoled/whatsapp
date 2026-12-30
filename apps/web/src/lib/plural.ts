/**
 * Formats a count with the proper singular/plural Portuguese word.
 * Example: pluralPt(1, 'grupo', 'grupos') -> '1 grupo'
 */
export function pluralPt(count: number, singular: string, plural?: string): string {
  const word = count === 1 ? singular : plural ?? `${singular}s`;
  return `${count} ${word}`;
}
