'use client';

import { Plus, Trash2 } from 'lucide-react';
import { ObsidianSelect } from '@/components/ui/ObsidianSelect';
import { TagPicker } from '@/components/tags/TagPicker';
import {
  CRM_ACTION_OPTIONS,
  CRM_STAGES,
  inferTagNodeVariant,
  LEGACY_TAG_ACTION_OPTIONS,
  TAG_ACTION_TYPES,
  TAG_PRESETS,
  TEMPERATURE_OPTIONS,
} from '../funnel-catalog';
import { VariablePicker } from '../VariablePicker';
import type { CustomNodeData } from '../FunnelNodeCard';

export interface CrmActionItem {
  type: string;
  key?: string;
  value?: string;
}

interface FunnelTagCrmSectionProps {
  data: CustomNodeData;
  campaigns: Array<{ id: string; name: string }>;
  onUpdateData: (key: string, value: unknown) => void;
}

export function FunnelTagCrmSection({ data, campaigns, onUpdateData }: FunnelTagCrmSectionProps) {
  const actions: CrmActionItem[] = Array.isArray(data.actions)
    ? (data.actions as CrmActionItem[])
    : [{ type: 'add_tag', value: String(data.tag || '') }];
  const variant = inferTagNodeVariant(data);
  const isTagsVariant = variant === 'tags';
  const isTagOp = (t: string) => (TAG_ACTION_TYPES as readonly string[]).includes(t);
  const stageLabelById = new Map<string, string>(CRM_STAGES.map((st) => [st.id, st.label]));
  const updateActions = (next: CrmActionItem[]) => onUpdateData('actions', next);

  return (
    <div className="space-y-3">
      <p className="text-[11px] leading-relaxed text-zinc-400">
        {isTagsVariant
          ? 'Aplique ou remova etiquetas do lead silenciosamente, sem enviar mensagem:'
          : 'Execute ações silenciosas no CRM, pontuação e grupos sem enviar mensagem:'}
      </p>

      {actions.map((op, idx) => {
        const rowIsTag = isTagOp(op.type);
        const crmOptions = rowIsTag
          ? [...LEGACY_TAG_ACTION_OPTIONS, ...CRM_ACTION_OPTIONS]
          : [...CRM_ACTION_OPTIONS];

        return (
          <div
            key={idx}
            className="space-y-2.5 rounded-xl border border-zinc-800/90 bg-[#09090b] p-3"
          >
            <div className="flex items-center justify-between gap-2">
              {isTagsVariant && rowIsTag ? (
                <div className="inline-flex flex-1 rounded-lg border border-zinc-800 bg-[#111113] p-0.5 text-[11px] font-medium">
                  <button
                    type="button"
                    onClick={() => {
                      const next = [...actions];
                      next[idx] = { ...op, type: 'add_tag' };
                      updateActions(next);
                    }}
                    className={`flex-1 rounded-md px-2 py-1 transition ${
                      op.type === 'add_tag'
                        ? 'bg-emerald-500/20 text-emerald-300 shadow-sm'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    + Aplicar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = [...actions];
                      next[idx] = { ...op, type: 'remove_tag' };
                      updateActions(next);
                    }}
                    className={`flex-1 rounded-md px-2 py-1 transition ${
                      op.type === 'remove_tag'
                        ? 'bg-rose-500/20 text-rose-300 shadow-sm'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    − Remover
                  </button>
                </div>
              ) : (
                <ObsidianSelect
                  compact
                  ariaLabel="Tipo de ação CRM"
                  className="min-w-0 flex-1"
                  value={op.type}
                  onChange={(nextType) => {
                    const next = [...actions];
                    next[idx] = {
                      type: nextType,
                      key: '',
                      value:
                        nextType === 'set_stage'
                          ? 'qualified'
                          : nextType === 'set_temperature'
                            ? 'hot'
                            : '',
                    };
                    updateActions(next);
                  }}
                  options={crmOptions.map((item) => ({
                    value: item.value,
                    label: item.label,
                    hint: item.hint,
                  }))}
                />
              )}

              {actions.length > 1 && (
                <button
                  type="button"
                  onClick={() => updateActions(actions.filter((_, i) => i !== idx))}
                  title="Remover ação"
                  className="shrink-0 rounded-lg border border-zinc-800/80 p-1.5 text-zinc-500 transition hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {isTagsVariant && !rowIsTag && (
              <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-300">
                Ação CRM legada preservada neste bloco (
                {op.type === 'set_stage'
                  ? stageLabelById.get(op.value || '') || op.value || 'etapa'
                  : op.type}
                ).
              </p>
            )}

            {op.type === 'add_lead_score' && (
              <div className="space-y-1.5">
                <input
                  type="number"
                  value={op.value || ''}
                  onChange={(e) => {
                    const next = [...actions];
                    next[idx] = { ...op, value: e.target.value };
                    updateActions(next);
                  }}
                  placeholder="Ex: 20 ou -10"
                  className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs tabular-nums text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                />
                <div className="flex flex-wrap gap-1">
                  {[-20, -10, 10, 20, 50].map((delta) => {
                    const lbl = delta > 0 ? `+${delta}` : String(delta);
                    const active = Number(op.value) === delta;
                    return (
                      <button
                        key={delta}
                        type="button"
                        onClick={() => {
                          const next = [...actions];
                          next[idx] = { ...op, value: String(delta) };
                          updateActions(next);
                        }}
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-medium tabular-nums transition ${
                          active
                            ? delta > 0
                              ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                              : 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                        }`}
                      >
                        {lbl} pts
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {op.type === 'set_temperature' && (
              <div className="grid grid-cols-3 gap-1.5">
                {TEMPERATURE_OPTIONS.map((t) => {
                  const active = (op.value || 'hot') === t.value;
                  return (
                    <button
                      key={t.value}
                      type="button"
                      onClick={() => {
                        const next = [...actions];
                        next[idx] = { ...op, value: t.value };
                        updateActions(next);
                      }}
                      className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition ${
                        active
                          ? t.activeClass
                          : 'border-zinc-800 bg-[#111113] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>
            )}

            {op.type === 'set_stage' && (
              <ObsidianSelect
                ariaLabel="Etapa do funil no CRM"
                value={op.value || 'buyer'}
                onChange={(val) => {
                  const next = [...actions];
                  next[idx] = { ...op, value: val };
                  updateActions(next);
                }}
                options={CRM_STAGES.map((st) => ({
                  value: st.id,
                  label: st.label,
                }))}
              />
            )}

            {op.type === 'remove_from_campaign_group' && (
              <ObsidianSelect
                ariaLabel="Campanha para remover o lead"
                value={op.value || ''}
                placeholder="Selecione a campanha..."
                onChange={(val) => {
                  const next = [...actions];
                  next[idx] = { ...op, value: val };
                  updateActions(next);
                }}
                options={campaigns.map((c) => ({
                  value: c.id,
                  label: c.name,
                }))}
              />
            )}

            {(op.type === 'set_field' || op.type === 'clear_field') && (
              <input
                type="text"
                value={op.key || ''}
                onChange={(e) => {
                  const next = [...actions];
                  next[idx] = { ...op, key: e.target.value };
                  updateActions(next);
                }}
                placeholder="Nome do campo (ex: plano)"
                className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
              />
            )}

            {op.type === 'notify_team' && (
              <div className="space-y-2">
                <input
                  type="text"
                  value={op.value || ''}
                  onChange={(e) => {
                    const next = [...actions];
                    next[idx] = { ...op, value: e.target.value };
                    updateActions(next);
                  }}
                  placeholder="WhatsApp do atendente (5511...)"
                  className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                />
                <input
                  type="text"
                  value={op.key || ''}
                  onChange={(e) => {
                    const next = [...actions];
                    next[idx] = { ...op, key: e.target.value };
                    updateActions(next);
                  }}
                  placeholder="Nota (ex: Comprou {{produto}} - {{valor}})"
                  className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                />
                <VariablePicker
                  compact
                  onInsert={(tok) => {
                    const next = [...actions];
                    next[idx] = { ...op, key: `${op.key || ''}${tok}` };
                    updateActions(next);
                  }}
                />
              </div>
            )}

            {(rowIsTag || op.type === 'set_field') && (
              <div className="space-y-1.5">
                {rowIsTag ? (
                  <>
                    <TagPicker
                      ariaLabel="Selecionar ou criar etiqueta"
                      value={op.value || ''}
                      onChange={(nextTag) => {
                        const next = [...actions];
                        next[idx] = { ...op, value: nextTag };
                        updateActions(next);
                      }}
                    />
                    <div className="flex flex-wrap gap-1">
                      {TAG_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => {
                            const next = [...actions];
                            next[idx] = { ...op, value: preset };
                            updateActions(next);
                          }}
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-medium transition ${
                            (op.value || '').trim().toLowerCase() === preset
                              ? op.type === 'remove_tag'
                                ? 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                                : 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                              : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  <>
                    <input
                      type="text"
                      value={op.value || ''}
                      onChange={(e) => {
                        const next = [...actions];
                        next[idx] = { ...op, value: e.target.value };
                        updateActions(next);
                      }}
                      placeholder="Valor (ex: VIP ou {{produto}})"
                      className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                    />
                    <VariablePicker
                      compact
                      onInsert={(tok) => {
                        const next = [...actions];
                        next[idx] = { ...op, value: `${op.value || ''}${tok}` };
                        updateActions(next);
                      }}
                    />
                  </>
                )}
              </div>
            )}

            {op.type === 'stop_other_funnels' && (
              <p className="text-[10.5px] leading-relaxed text-zinc-500">
                Encerra automaticamente qualquer outro fluxo paralelo rodando para este lead.
              </p>
            )}

            {op.type === 'pause_bot' && (
              <p className="text-[10.5px] leading-relaxed text-zinc-500">
                Pausa este fluxo para este lead (retome ou encerre em Monitoramento Ao Vivo).
              </p>
            )}
          </div>
        );
      })}

      <button
        type="button"
        onClick={() =>
          updateActions([
            ...actions,
            isTagsVariant ? { type: 'add_tag', value: '' } : { type: 'set_stage', value: 'qualified' },
          ])
        }
        className={`flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed py-2 text-[11px] font-medium transition ${
          isTagsVariant
            ? 'border-zinc-700 text-teal-300 hover:border-teal-500/50 hover:bg-teal-500/5'
            : 'border-zinc-700 text-sky-300 hover:border-sky-500/50 hover:bg-sky-500/5'
        }`}
      >
        <Plus className="h-3.5 w-3.5" />
        {isTagsVariant ? 'Adicionar Etiqueta' : 'Adicionar Ação CRM'}
      </button>
    </div>
  );
}
