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
  let output = template;
  for (const [key, value] of Object.entries(variables)) {
    const regex = new RegExp(`\\{\\{\\s*${key}\\s*\\}\\}`, 'gi');
    output = output.replace(regex, value ?? '');
  }
  return resolveSpintax(output);
}
