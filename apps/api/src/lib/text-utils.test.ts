import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getBrazilDateVars,
  renderMessageTemplate,
  resolveSpintax,
  sanitizeCsvCell,
} from './text-utils.js';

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

  it('supports fallback default values when variable is missing or empty', () => {
    const output = renderMessageTemplate(
      '{Oi|Olá}, {{primeiro_nome|amigo(a)}}! Produto: {{produto|nosso treinamento}}',
      { nome: '', produto: undefined },
    );
    assert.match(output, /^(Oi|Olá), amigo\(a\)! Produto: nosso treinamento$/);
  });

  it('formats Brazil date/time variables consistently', () => {
    const vars = getBrazilDateVars(new Date('2026-12-25T23:30:00.000Z'));
    assert.equal(vars.data, '25/12/2026');
    assert.equal(vars.hora, '20:30');
    assert.ok(vars.dia_semana.length > 0);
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
