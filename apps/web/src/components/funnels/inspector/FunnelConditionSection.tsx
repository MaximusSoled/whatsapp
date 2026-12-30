'use client';

import { Plus } from 'lucide-react';
import { ObsidianSelect } from '@/components/ui/ObsidianSelect';
import { CRM_STAGES } from '../funnel-catalog';
import type { CustomNodeData } from '../FunnelNodeCard';

export interface ConditionRuleItem {
  field: string;
  operator: string;
  value?: string;
}

interface FunnelConditionSectionProps {
  data: CustomNodeData;
  onUpdateData: (key: string, value: unknown) => void;
}

export function FunnelConditionSection({ data, onUpdateData }: FunnelConditionSectionProps) {
  const rules: ConditionRuleItem[] = Array.isArray(data.rules)
    ? (data.rules as ConditionRuleItem[])
    : [
        {
          field: 'last_reply',
          operator: 'contains',
          value: String(data.expectedReply || ''),
        },
      ];
  const updateRules = (next: ConditionRuleItem[]) => onUpdateData('rules', next);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-zinc-400">Combinar regras:</span>
        <ObsidianSelect
          compact
          ariaLabel="Combinar regras"
          value={String(data.combinator || 'AND')}
          onChange={(val) => onUpdateData('combinator', val)}
          options={[
            { value: 'AND', label: 'TODAS (E)' },
            { value: 'OR', label: 'QUALQUER (OU)' },
          ]}
          className="w-40 shrink-0"
        />
      </div>

      {rules.map((r, idx) => {
        const isBooleanOp =
          r.operator === 'is_true' ||
          r.operator === 'is_false' ||
          r.operator === 'filled' ||
          r.operator === 'not_filled';
        return (
          <div key={idx} className="space-y-2 rounded-xl border border-zinc-800 bg-[#09090b] p-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase text-zinc-500">
                Regra {idx + 1}
              </span>
              {rules.length > 1 && (
                <button
                  type="button"
                  onClick={() => updateRules(rules.filter((_, i) => i !== idx))}
                  className="text-[10px] text-rose-400 hover:underline"
                >
                  Remover
                </button>
              )}
            </div>

            <ObsidianSelect
              compact
              ariaLabel="Campo da condição"
              value={r.field.startsWith('customFields.') ? 'custom' : r.field}
              onChange={(f) => {
                const next = [...rules];
                const defaultOp =
                  f === 'tag'
                    ? 'has'
                    : f === 'is_buyer' || f === 'survey_completed' || f === 'replied_ever'
                      ? 'is_true'
                      : f === 'ltv_reais' || f === 'lead_score'
                        ? 'gte'
                        : f === 'business_hours'
                          ? 'in_hours'
                          : f === 'crm_stage' || f === 'lead_temperature'
                            ? 'equals'
                            : 'contains';
                next[idx] = {
                  field: f === 'custom' ? 'customFields.cidade' : f,
                  operator: defaultOp,
                  value:
                    f === 'crm_stage'
                      ? 'buyer'
                      : f === 'lead_temperature'
                        ? 'hot'
                        : f === 'lead_score'
                          ? '70'
                          : f === 'business_hours'
                            ? '08:00-18:00'
                            : '',
                };
                updateRules(next);
              }}
              options={[
                { group: 'Resposta & Lead', value: 'last_reply', label: 'Última Resposta' },
                { group: 'Resposta & Lead', value: 'replied_ever', label: 'Já respondeu alguma vez?' },
                { group: 'Resposta & Lead', value: 'clicked_link', label: 'Clicou no link' },
                { group: 'Resposta & Lead', value: 'name', label: 'Nome do Lead' },
                { group: 'Resposta & Lead', value: 'email', label: 'E-mail do Lead' },
                { group: 'Resposta & Lead', value: 'tag', label: 'Etiqueta' },
                { group: 'Resposta & Lead', value: 'custom', label: 'Campo Personalizado...' },
                { group: 'Pesquisa & Pontuação', value: 'lead_score', label: 'Pontuação do Lead' },
                {
                  group: 'Pesquisa & Pontuação',
                  value: 'lead_temperature',
                  label: 'Temperatura (Quente/Morno/Frio)',
                },
                {
                  group: 'Pesquisa & Pontuação',
                  value: 'survey_completed',
                  label: 'Respondeu Pesquisa?',
                },
                { group: 'Compras & Pagamentos', value: 'is_buyer', label: 'Já é Comprador?' },
                {
                  group: 'Compras & Pagamentos',
                  value: 'ltv_reais',
                  label: 'Valor Total Comprado (R$)',
                },
                { group: 'Compras & Pagamentos', value: 'produto', label: 'Último Produto' },
                {
                  group: 'Compras & Pagamentos',
                  value: 'plataforma',
                  label: 'Plataforma (Hotmart/Kiwify...)',
                },
                { group: 'CRM & Tempo', value: 'crm_stage', label: 'Etapa no CRM' },
                { group: 'CRM & Tempo', value: 'utm_source', label: 'Origem da campanha' },
                { group: 'CRM & Tempo', value: 'business_hours', label: 'Horário Comercial' },
                { group: 'CRM & Tempo', value: 'day_of_week', label: 'Dia da Semana' },
              ]}
            />

            {r.field.startsWith('customFields.') && (
              <input
                type="text"
                value={r.field.replace('customFields.', '')}
                onChange={(e) => {
                  const next = [...rules];
                  next[idx] = {
                    ...r,
                    field: `customFields.${e.target.value.replace(/[^a-zA-Z0-9_]/g, '')}`,
                  };
                  updateRules(next);
                }}
                placeholder="Chave (ex: cidade, plano)"
                className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2 py-1 text-xs text-zinc-100"
              />
            )}

            <div className={isBooleanOp ? 'grid grid-cols-1' : 'grid grid-cols-2 gap-1.5'}>
              <ObsidianSelect
                compact
                ariaLabel="Operador da condição"
                value={r.operator}
                onChange={(val) => {
                  const next = [...rules];
                  next[idx] = { ...r, operator: val };
                  updateRules(next);
                }}
                options={
                  r.field === 'tag'
                    ? [
                        { value: 'has', label: 'Tem a etiqueta' },
                        { value: 'not_has', label: 'Não tem a etiqueta' },
                      ]
                    : r.field === 'is_buyer'
                      ? [
                          { value: 'is_true', label: 'Sim, já comprou' },
                          { value: 'is_false', label: 'Não comprou ainda' },
                        ]
                      : r.field === 'survey_completed'
                        ? [
                            { value: 'is_true', label: 'Sim, respondeu' },
                            { value: 'is_false', label: 'Ainda não respondeu' },
                          ]
                        : r.field === 'replied_ever'
                          ? [
                              { value: 'is_true', label: 'Sim, já respondeu' },
                              { value: 'is_false', label: 'Nunca respondeu' },
                            ]
                          : r.field === 'lead_temperature'
                            ? [
                                { value: 'equals', label: 'É igual a' },
                                { value: 'not_equals', label: 'Diferente de' },
                              ]
                            : r.field === 'ltv_reais' || r.field === 'lead_score'
                              ? [
                                  { value: 'gte', label: 'Maior ou igual a' },
                                  { value: 'gt', label: 'Maior que' },
                                  { value: 'lt', label: 'Menor que' },
                                  { value: 'equals', label: 'Igual a' },
                                ]
                              : r.field === 'business_hours'
                                ? [
                                    { value: 'in_hours', label: 'Dentro do horário' },
                                    { value: 'out_hours', label: 'Fora do horário' },
                                  ]
                                : [
                                    { value: 'contains', label: 'Contém' },
                                    { value: 'not_contains', label: 'Não contém' },
                                    { value: 'equals', label: 'É igual a' },
                                    { value: 'not_equals', label: 'Diferente de' },
                                    { value: 'starts_with', label: 'Começa com' },
                                    { value: 'filled', label: 'Preenchido' },
                                    { value: 'not_filled', label: 'Vazio' },
                                  ]
                }
              />

              {!isBooleanOp &&
                (r.field === 'lead_temperature' ? (
                  <ObsidianSelect
                    compact
                    ariaLabel="Temperatura"
                    value={r.value || 'hot'}
                    onChange={(val) => {
                      const next = [...rules];
                      next[idx] = { ...r, value: val };
                      updateRules(next);
                    }}
                    options={[
                      { value: 'hot', label: 'Quente' },
                      { value: 'warm', label: 'Morno' },
                      { value: 'cold', label: 'Frio' },
                    ]}
                  />
                ) : r.field === 'crm_stage' ? (
                  <ObsidianSelect
                    compact
                    ariaLabel="Etapa do lead"
                    value={r.value || 'buyer'}
                    onChange={(val) => {
                      const next = [...rules];
                      next[idx] = { ...r, value: val };
                      updateRules(next);
                    }}
                    options={CRM_STAGES.map((st) => ({ value: st.id, label: st.label }))}
                  />
                ) : r.field === 'day_of_week' ? (
                  <div className="col-span-2 space-y-1.5">
                    <div className="flex flex-wrap gap-1">
                      {[
                        { id: 'weekday', label: 'Dias úteis (Seg–Sex)' },
                        { id: 'weekend', label: 'Fim de semana' },
                      ].map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            const next = [...rules];
                            next[idx] = { ...r, value: preset.id };
                            updateRules(next);
                          }}
                          className={`rounded-md border px-2 py-1 text-[10px] font-medium ${
                            (r.value || '') === preset.id
                              ? 'border-sky-500/50 bg-sky-500/15 text-sky-300'
                              : 'border-zinc-800 bg-[#111113] text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {(['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'] as const).map((day) => {
                        const currentDays =
                          r.value === 'weekday' || r.value === 'weekend' || !r.value
                            ? []
                            : r.value
                                .split(',')
                                .map((s) => s.trim())
                                .filter(Boolean);
                        const active = currentDays.includes(day);
                        return (
                          <button
                            key={day}
                            type="button"
                            onClick={() => {
                              const toggled = active
                                ? currentDays.filter((d) => d !== day)
                                : [...currentDays, day];
                              const next = [...rules];
                              next[idx] = { ...r, value: toggled.join(',') };
                              updateRules(next);
                            }}
                            className={`rounded border px-1.5 py-0.5 text-[10px] uppercase ${
                              active
                                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                                : 'border-zinc-800 bg-[#111113] text-zinc-500 hover:text-zinc-300'
                            }`}
                          >
                            {day}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <input
                    type="text"
                    value={r.value || ''}
                    onChange={(e) => {
                      const next = [...rules];
                      next[idx] = { ...r, value: e.target.value };
                      updateRules(next);
                    }}
                    placeholder={
                      r.field === 'business_hours'
                        ? '08:00-18:00'
                        : r.field === 'ltv_reais'
                          ? '497'
                          : 'Valor...'
                    }
                    className="rounded-lg border border-zinc-800 bg-[#111113] px-2 py-1.5 text-xs text-zinc-100"
                  />
                ))}
            </div>
          </div>
        );
      })}

      <button
        type="button"
        onClick={() => updateRules([...rules, { field: 'is_buyer', operator: 'is_true' }])}
        className="flex w-full items-center justify-center gap-1 rounded-lg border border-dashed border-zinc-700 py-1.5 text-[11px] font-medium text-sky-300 hover:border-sky-500/50"
      >
        <Plus className="h-3 w-3" /> Adicionar Regra
      </button>
    </div>
  );
}
