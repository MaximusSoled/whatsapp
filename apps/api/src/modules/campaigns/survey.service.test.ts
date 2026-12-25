import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBrPhoneVariants,
  calculateSurveyResult,
  createDefaultLaunchSurveyConfig,
  extractExternalSurveyPayload,
  normalizeBrPhone,
} from './survey.service.js';

describe('survey.service', () => {
  it('normalizes Brazilian phone numbers and generates 8/9 digit match variants', () => {
    assert.equal(normalizeBrPhone('(11) 99888-7766'), '5511998887766');
    assert.equal(normalizeBrPhone('+55 67 9630-7507'), '556796307507');

    const withNine = buildBrPhoneVariants('(11) 99888-7766');
    assert.ok(withNine.includes('5511998887766'));
    assert.ok(withNine.includes('551198887766'));

    const withoutNine = buildBrPhoneVariants('556796307507');
    assert.ok(withoutNine.includes('556796307507'));
    assert.ok(withoutNine.includes('5567996307507'));
  });

  it('scores hot, warm, and cold leads accurately and assigns tags', () => {
    const cfg = createDefaultLaunchSurveyConfig('VIP Maio');

    const hot = calculateSurveyResult(cfg, {
      q_moment: 'm_ready',     // 30
      q_revenue: 'r_high',     // 40
      q_urgency: 'u_now',      // 30
      q_pain: 'Escalar tráfego pago',
    });
    assert.equal(hot.surveyScore, 100);
    assert.equal(hot.temperature, 'hot');
    assert.ok(hot.autoTags.includes('lead-quente'));
    assert.ok(hot.autoTags.includes('respondeu-pesquisa'));
    assert.ok(hot.autoTags.includes('perfil-escala'));

    const warm = calculateSurveyResult(cfg, {
      q_moment: 'm_start',     // 20
      q_revenue: 'r_mid',      // 28
      q_urgency: 'u_later',    // 5
    });
    assert.equal(warm.surveyScore, 53);
    assert.equal(warm.temperature, 'warm');
    assert.ok(warm.autoTags.includes('lead-morno'));

    const cold = calculateSurveyResult(cfg, {
      q_moment: 'm_study',     // 5
      q_revenue: 'r_none',     // 5
      q_urgency: 'u_later',    // 5
    });
    assert.equal(cold.surveyScore, 15);
    assert.equal(cold.temperature, 'cold');
    assert.ok(cold.autoTags.includes('lead-frio'));
  });

  it('extracts phone, name, email, and answers from Tally, Typeform, and generic payloads', () => {
    const tally = extractExternalSurveyPayload({
      data: {
        fields: [
          { label: 'Seu Nome', value: 'Ana Silva' },
          { label: 'WhatsApp com DDD', value: '(11) 98765-4321' },
          { label: 'Faturamento', value: ['opt1'], options: [{ id: 'opt1', text: 'Acima de R$ 20.000 / mês' }] },
        ],
      },
    });
    assert.equal(tally.name, 'Ana Silva');
    assert.equal(tally.phone, '5511987654321');
    assert.equal(tally.answers['Faturamento'], 'Acima de R$ 20.000 / mês');

    const tf = extractExternalSurveyPayload({
      form_response: {
        definition: {
          fields: [
            { id: 'f1', title: 'Qual seu nome?' },
            { id: 'f2', title: 'Seu WhatsApp' },
            { id: 'f3', title: 'Qual sua renda?' },
          ],
        },
        answers: [
          { field: { id: 'f1' }, type: 'text', text: 'Carlos' },
          { field: { id: 'f2' }, type: 'phone_number', phone_number: '+5521999990000' },
          { field: { id: 'f3' }, type: 'choice', choice: { label: 'Entre R$ 5.000 e R$ 20.000 / mês' } },
        ],
      },
    });
    assert.equal(tf.name, 'Carlos');
    assert.equal(tf.phone, '5521999990000');
    assert.equal(tf.answers['Qual sua renda?'], 'Entre R$ 5.000 e R$ 20.000 / mês');

    const generic = extractExternalSurveyPayload({
      nome: 'Mariana',
      whatsapp: '11912345678',
      email: 'mari@teste.com',
      q_moment: 'm_ready',
    });
    assert.equal(generic.name, 'Mariana');
    assert.equal(generic.phone, '5511912345678');
    assert.equal(generic.email, 'mari@teste.com');
    assert.equal(generic.answers.q_moment, 'm_ready');
  });
});
