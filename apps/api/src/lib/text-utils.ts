/**
 * Resolves Spintax patterns like "{Oi|Olá|Opa}" (requires at least one "|")
 * and replaces "{{var}}" placeholders without colliding with single braces.
 */
export function resolveSpintax(text: string): string {
  return text.replace(/\{([^{}]+\|[^{}]+)\}/g, (_match, group: string) => {
    const options = group.split('|');
    return options[Math.floor(Math.random() * options.length)] ?? '';
  });
}

/**
 * Single-pass O(N) template renderer safe against ReDoS (no dynamic RegExp from keys)
 * and safe against `$&` / `$$` replacement corruption when variable values contain `$`.
 */
export function renderMessageTemplate(
  template: string,
  variables: Record<string, string | undefined> = {},
): string {
  const lookup = new Map<string, string>();
  for (const [key, value] of Object.entries(variables)) {
    lookup.set(key.toLowerCase(), value ?? '');
  }

  if (!lookup.get('primeiro_nome') && lookup.get('nome')) {
    const fullName = lookup.get('nome')!.trim();
    lookup.set('primeiro_nome', fullName.split(/\s+/)[0] || fullName);
  }

  const output = template.replace(/\{\{\s*([^{}\s]+)\s*\}\}/g, (match, rawKey: string) => {
    const normalizedKey = rawKey.toLowerCase();
    return lookup.has(normalizedKey) ? (lookup.get(normalizedKey) ?? '') : match;
  });

  return resolveSpintax(output);
}

/**
 * Neutralizes spreadsheet CSV formula injection (=, +, -, @, tab, CR) and safely quotes cells.
 */
export function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}
