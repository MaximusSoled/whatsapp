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
 * Returns formatted date/time variables in America/Sao_Paulo timezone.
 */
export function getBrazilDateVars(now: Date = new Date()): {
  data: string;
  hora: string;
  dia_semana: string;
} {
  const data = now.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'America/Sao_Paulo',
  });
  const hora = now.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  });
  const dia_semana = now.toLocaleDateString('pt-BR', {
    weekday: 'long',
    timeZone: 'America/Sao_Paulo',
  });
  return { data, hora, dia_semana };
}

/**
 * Single-pass O(N) template renderer safe against ReDoS (no dynamic RegExp from keys),
 * safe against `$&` / `$$` replacement corruption, and supports fallback values
 * like `{{primeiro_nome|amigo}}`.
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

  const output = template.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (match, rawExpr: string) => {
    const pipeIdx = rawExpr.indexOf('|');
    const rawKey = (pipeIdx >= 0 ? rawExpr.slice(0, pipeIdx) : rawExpr).trim();
    const fallback = pipeIdx >= 0 ? rawExpr.slice(pipeIdx + 1).trim() : undefined;
    if (!rawKey || /\s/.test(rawKey)) return match;

    const normalizedKey = rawKey.toLowerCase();
    const val = lookup.get(normalizedKey);
    if (val !== undefined && val !== '') return val;
    if (fallback !== undefined) return fallback;
    return lookup.has(normalizedKey) ? '' : match;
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
