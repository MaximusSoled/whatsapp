import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderMessageTemplate, resolveSpintax, sanitizeCsvCell } from './text-utils.js';

describe('text-utils (Spintax, Variables & CSV Safety)', () => {
  it('resolves spintax options', () => {
    const result = resolveSpintax('{Oi|Olá|Opa} mundo!');
    assert.match(result, /^(Oi|Olá|Opa) mundo!$/);
  });

  it('replaces checkout and contact variables', () => {
    const output = renderMessageTemplate(
      'Oi {{primeiro_nome}}! Seu PIX de {{produto}}: {{pix_copia_cola}}',
      {
        nome: 'Carlos Silva',
        produto: 'Curso VIP',
        pix_copia_cola: '000201010212',
      },
    );
    assert.equal(output, 'Oi Carlos! Seu PIX de Curso VIP: 000201010212');
  });

  it('is safe against regex metacharacters in keys and $ replacement patterns in values', () => {
    const output = renderMessageTemplate('Valor: {{preco}} e {{obs}}', {
      'bad(key)+.*': 'should_not_throw',
      preco: 'R$ 100,00 ($& $$)',
      obs: 'ok',
    });
    assert.equal(output, 'Valor: R$ 100,00 ($& $$) e ok');
  });

  it('neutralizes CSV formula injection payloads', () => {
    assert.equal(sanitizeCsvCell('=CMD|"/C calc"!A0'), `"'=CMD|""/C calc""!A0"`);
    assert.equal(sanitizeCsvCell('+5511999999999'), `"' +5511999999999"`.replace("' ", "'"));
    assert.equal(sanitizeCsvCell('-1+2'), `"'-1+2"`);
    assert.equal(sanitizeCsvCell('@SUM(A1:A2)'), `"'@SUM(A1:A2)"`);
    assert.equal(sanitizeCsvCell('Clínica Normal'), '"Clínica Normal"');
  });
});
