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

export function renderMessageTemplate(
  template: string,
  variables: Record<string, string | undefined> = {},
): string {
  const enriched: Record<string, string | undefined> = { ...variables };
  if (!enriched.primeiro_nome && enriched.nome) {
    enriched.primeiro_nome = enriched.nome.trim().split(/\s+/)[0] || enriched.nome;
  }
  let output = template;
  for (const [key, value] of Object.entries(enriched)) {
    const regex = new RegExp(`\\{\\{\\s*${key}\\s*\\}\\}`, 'gi');
    output = output.replace(regex, value ?? '');
  }
  return resolveSpintax(output);
}
