import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { renderMessageTemplate, resolveSpintax } from './text-utils.js';

describe('text-utils (Spintax & Variables)', () => {
  it('resolves spintax options', () => {
    const result = resolveSpintax('{Oi|Olá} mundo');
    assert.ok(result === 'Oi mundo' || result === 'Olá mundo');
  });

  it('replaces checkout and contact variables', () => {
    const rendered = renderMessageTemplate(
      'Oi {{nome}}, seu PIX para {{produto}}: {{pix_copia_cola}}',
      { nome: 'Maria', produto: 'Curso VIP', pix_copia_cola: '000201PIX' },
    );
    assert.equal(rendered, 'Oi Maria, seu PIX para Curso VIP: 000201PIX');
  });
});
