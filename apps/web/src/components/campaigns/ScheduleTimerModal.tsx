'use client';

import { useEffect, useMemo, useState } from 'react';
import { AlarmClock, Copy, Trash2, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { ObsidianSelect } from '@/components/ui/ObsidianSelect';
import type { CampaignDetail, ScheduleItem } from './types';

interface ScheduleTimerModalProps {
  open: boolean;
  campaign: CampaignDetail;
  item: ScheduleItem | null;
  createDefaults?: { scheduledFor?: string; phaseTag?: string } | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onFeedback: (fb: { type: 'ok' | 'err'; text: string }) => void;
  onDuplicate: (item: ScheduleItem) => void;
  onDelete: (item: ScheduleItem) => void;
}

const WEEKDAYS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'] as const;
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

function toDateInput(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function toTimeInput(d: Date): string {
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${min}`;
}

function toLocalDatetimeInput(d: Date): string {
  return `${toDateInput(d)}T${toTimeInput(d)}`;
}

export function ScheduleTimerModal({
  open,
  campaign,
  item,
  createDefaults,
  onClose,
  onSaved,
  onFeedback,
  onDuplicate,
  onDelete,
}: ScheduleTimerModalProps) {
  const isCreateMode = !item && Boolean(createDefaults);
  const [scheduleMode, setScheduleMode] = useState<'fixed' | 'relative'>('fixed');
  const [dateVal, setDateVal] = useState('');
  const [timeVal, setTimeVal] = useState('09:00');
  const [hasExpiresAt, setHasExpiresAt] = useState(false);
  const [expiresAt, setExpiresAt] = useState('');
  const [relativeToId, setRelativeToId] = useState('');
  const [relativeOffsetMin, setRelativeOffsetMin] = useState(15);
  const [recurrenceRule, setRecurrenceRule] = useState<'none' | 'daily' | 'weekdays' | 'weekly'>('none');
  const [weekdays, setWeekdays] = useState<number[]>(ALL_DAYS);
  const [targetFilter, setTargetFilter] = useState<'inherit' | 'only_open' | 'only_first' | 'paused'>('inherit');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (!item) {
      const parsed = createDefaults?.scheduledFor ? new Date(createDefaults.scheduledFor) : null;
      const d =
        parsed && !Number.isNaN(parsed.getTime()) ? parsed : new Date(Date.now() + 60 * 60 * 1000);
      setDateVal(toDateInput(d));
      setTimeVal(toTimeInput(d));
      setHasExpiresAt(false);
      setExpiresAt('');
      setScheduleMode('fixed');
      setRelativeToId('');
      setRelativeOffsetMin(15);
      setRecurrenceRule('none');
      setWeekdays(ALL_DAYS);
      setTargetFilter('inherit');
      return;
    }
    const d = new Date(item.scheduledFor);
    setDateVal(toDateInput(d));
    setTimeVal(toTimeInput(d));
    const rawExp = item.payload?.expiresAt;
    if (rawExp && !Number.isNaN(new Date(rawExp).getTime())) {
      setHasExpiresAt(true);
      setExpiresAt(toLocalDatetimeInput(new Date(rawExp)));
    } else {
      setHasExpiresAt(false);
      setExpiresAt('');
    }
    setScheduleMode(item.payload?.scheduleMode === 'relative' ? 'relative' : 'fixed');
    setRelativeToId(item.payload?.relativeToId || '');
    setRelativeOffsetMin(item.payload?.relativeOffsetMin || 15);
    const rec =
      item.recurrenceRule === 'daily' ||
      item.recurrenceRule === 'weekdays' ||
      item.recurrenceRule === 'weekly'
        ? item.recurrenceRule
        : 'none';
    setRecurrenceRule(rec);
    setWeekdays(
      Array.isArray(item.payload?.weekdays) && item.payload.weekdays.length > 0
        ? item.payload.weekdays
        : rec === 'weekdays'
          ? [1, 2, 3, 4, 5]
          : ALL_DAYS,
    );
    const tf = item.payload?.targetFilter;
    setTargetFilter(
      tf === 'only_open' || tf === 'only_first' || tf === 'paused' ? tf : 'inherit',
    );
  }, [open, item, createDefaults]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const parentCandidates = useMemo(() => {
    return [...campaign.scheduledActions]
      .filter((s) => !item || s.id !== item.id)
      .sort((a, b) => new Date(a.scheduledFor).getTime() - new Date(b.scheduledFor).getTime())
      .map((s) => {
        const d = new Date(s.scheduledFor);
        const short = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        return {
          value: s.id,
          label: `${short} · ${s.payload?.title || 'Etapa'}`,
        };
      });
  }, [campaign.scheduledActions, item]);

  const previewRelative = useMemo(() => {
    if (scheduleMode !== 'relative' || !relativeToId) return null;
    const parent = campaign.scheduledActions.find((s) => s.id === relativeToId);
    if (!parent) return null;
    const next = new Date(
      new Date(parent.scheduledFor).getTime() + Math.max(1, relativeOffsetMin) * 60_000,
    );
    return `${String(next.getDate()).padStart(2, '0')}/${String(next.getMonth() + 1).padStart(2, '0')}/${next.getFullYear()} às ${String(next.getHours()).padStart(2, '0')}:${String(next.getMinutes()).padStart(2, '0')}`;
  }, [scheduleMode, relativeToId, relativeOffsetMin, campaign.scheduledActions]);

  if (!open || (!item && !isCreateMode)) return null;

  const isHeld = isCreateMode
    ? false
    : item?.payload?.disconnected === true || targetFilter === 'paused';

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!item && !isCreateMode) return;
    if (scheduleMode === 'relative' && !relativeToId) {
      onFeedback({ type: 'err', text: 'Escolha o horário anterior para calcular o disparo.' });
      return;
    }
    const parsedDate = new Date(`${dateVal}T${timeVal}:00`);
    if (scheduleMode === 'fixed' && Number.isNaN(parsedDate.getTime())) {
      onFeedback({ type: 'err', text: 'Informe uma data e horário válidos.' });
      return;
    }

    setSaving(true);
    try {
      let nextExpiresAt: string | null = null;
      if (hasExpiresAt && expiresAt) {
        const expDate = new Date(expiresAt);
        if (Number.isNaN(expDate.getTime())) {
          onFeedback({ type: 'err', text: 'Informe um horário limite válido.' });
          setSaving(false);
          return;
        }
        nextExpiresAt = expDate.toISOString();
      }
      if (isCreateMode) {
        // Standalone Horário draft stays paused + disconnected until a message is attached
        await apiFetch('/api/schedules', {
          method: 'POST',
          body: JSON.stringify({
            campaignId: campaign.id,
            actionType: 'send_message',
            scheduledFor:
              scheduleMode === 'fixed' ? parsedDate.toISOString() : undefined,
            recurrenceRule,
            payload: {
              title: 'Horário programado',
              phaseTag: createDefaults?.phaseTag || undefined,
              messageType: 'text',
              text: '',
              scheduleMode,
              relativeToId: scheduleMode === 'relative' ? relativeToId : null,
              relativeOffsetMin: Math.max(1, Math.min(10080, Number(relativeOffsetMin) || 15)),
              weekdays: weekdays.length > 0 ? weekdays : ALL_DAYS,
              targetFilter: 'paused',
              disconnected: true,
              standaloneTimer: true,
              expiresAt: nextExpiresAt,
            },
          }),
        });
        onFeedback({
          type: 'ok',
          text: 'Horário criado! Arraste a bolinha para conectar a uma mensagem ou ação do WhatsApp.',
        });
      } else if (item) {
        await apiFetch(`/api/schedules/${item.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            ...(scheduleMode === 'fixed' ? { scheduledFor: parsedDate.toISOString() } : {}),
            recurrenceRule,
            payload: {
              ...item.payload,
              scheduleMode,
              relativeToId: scheduleMode === 'relative' ? relativeToId : null,
              relativeOffsetMin: Math.max(1, Math.min(10080, Number(relativeOffsetMin) || 15)),
              weekdays: weekdays.length > 0 ? weekdays : ALL_DAYS,
              targetFilter,
              expiresAt: nextExpiresAt,
            },
          }),
        });
        onFeedback({ type: 'ok', text: 'Horário atualizado com sucesso.' });
      }
      await onSaved();
      onClose();
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao salvar horário.',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-md sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
    >
      <form
        onSubmit={(e) => void handleSave(e)}
        className="flex max-h-[90vh] w-full max-w-[520px] flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-[#141417] shadow-2xl"
      >
        <div className="flex shrink-0 items-start justify-between gap-2 px-5 py-3.5">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-sky-400">
              <AlarmClock className="h-3.5 w-3.5" />
              {isCreateMode ? 'Novo horário' : 'Horário da etapa'}
            </p>
            <h2 className="mt-0.5 truncate text-base font-medium text-zinc-100">
              {isCreateMode
                ? 'Programar horário separado'
                : item?.payload?.title || 'Configurar Horário'}
            </h2>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {item && (
              <button
                type="button"
                onClick={() => {
                  onDuplicate(item);
                  onClose();
                }}
                title="Duplicar este horário"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              title="Fechar (Esc)"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-3.5 overflow-y-auto px-5 pb-4">
          {isCreateMode ? (
            <div className="rounded-xl border border-sky-500/25 bg-sky-500/10 px-3.5 py-2 text-[11px] text-sky-200">
              Este card define <strong>apenas o horário</strong> (data, repetição e limite) e é salvo pausado até você adicionar ou ligar uma mensagem do WhatsApp.
            </div>
          ) : isHeld ? (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-[11px] text-amber-200">
              <strong>Pausado:</strong>{' '}
              {targetFilter === 'paused'
                ? 'esta etapa não será enviada enquanto estiver pausada.'
                : 'reconecte este horário à campanha no fluxo para voltar a enviar.'}
            </div>
          ) : (
            <div className="flex items-center justify-between rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2 text-[11px]">
              <span className="truncate text-zinc-200">
                <strong className="text-emerald-300">Campanha:</strong> {campaign.name}
              </span>
              <span className="shrink-0 font-mono text-emerald-300">
                {campaign.groups.length} {campaign.groups.length === 1 ? 'grupo' : 'grupos'}
              </span>
            </div>
          )}

          {/* Fixed vs Relative toggle */}
          <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5">
            <div className="inline-flex rounded-lg border border-zinc-800 bg-[#0e0e11] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setScheduleMode('fixed')}
                className={`rounded-md px-2.5 py-1 transition ${
                  scheduleMode === 'fixed'
                    ? 'bg-zinc-800 font-medium text-zinc-100'
                    : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                Data e hora fixa
              </button>
              <button
                type="button"
                onClick={() => {
                  setScheduleMode('relative');
                  if (!relativeToId && parentCandidates[0]) {
                    setRelativeToId(parentCandidates[0].value);
                  }
                }}
                className={`rounded-md px-2.5 py-1 transition ${
                  scheduleMode === 'relative'
                    ? 'bg-zinc-800 font-medium text-sky-300'
                    : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                Depois do horário anterior
              </button>
            </div>

            {scheduleMode === 'fixed' ? (
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="block text-[10.5px] text-zinc-500">Data</label>
                  <input
                    type="date"
                    required
                    value={dateVal}
                    onChange={(e) => setDateVal(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-[#0e0e11] px-2.5 py-1.5 font-mono text-xs text-zinc-100 outline-none focus:border-emerald-500/60"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[10.5px] text-zinc-500">Horário</label>
                  <input
                    type="time"
                    required
                    value={timeVal}
                    onChange={(e) => setTimeVal(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-[#0e0e11] px-2.5 py-1.5 font-mono text-xs text-zinc-100 outline-none focus:border-emerald-500/60"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="space-y-1">
                  <label className="block text-[10.5px] text-zinc-500">Horário base</label>
                  <ObsidianSelect
                    ariaLabel="Horário base"
                    value={relativeToId}
                    onChange={setRelativeToId}
                    options={parentCandidates}
                    placeholder="Escolha uma etapa anterior..."
                  />
                </div>
                <div className="flex items-center gap-2 text-xs text-zinc-300">
                  <span>Disparar</span>
                  <input
                    type="number"
                    min={1}
                    max={10080}
                    value={relativeOffsetMin}
                    onChange={(e) => setRelativeOffsetMin(Math.max(1, Number(e.target.value) || 15))}
                    className="w-20 rounded-lg border border-zinc-800 bg-[#0e0e11] px-2.5 py-1.5 text-center font-mono text-zinc-100 outline-none focus:border-emerald-500/60"
                  />
                  <span>min depois.</span>
                </div>
                {previewRelative && (
                  <p className="font-mono text-[11px] text-emerald-400">
                    Previsto: {previewRelative}
                  </p>
                )}
              </div>
            )}

            {/* Recurrence + circular weekdays */}
            <div className="space-y-2.5 border-t border-zinc-800/70 pt-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-zinc-400">Recorrência</span>
                <ObsidianSelect
                  compact
                  className="min-w-[190px]"
                  ariaLabel="Recorrência"
                  value={recurrenceRule}
                  onChange={(val) => {
                    const next = val as 'none' | 'daily' | 'weekdays' | 'weekly';
                    setRecurrenceRule(next);
                    if (next === 'weekdays') setWeekdays([1, 2, 3, 4, 5]);
                    else if (next === 'daily' || next === 'none') setWeekdays(ALL_DAYS);
                  }}
                  options={[
                    { value: 'none', label: 'Uma vez' },
                    { value: 'daily', label: 'Diária' },
                    { value: 'weekdays', label: 'Dias úteis (Seg–Sex)' },
                    { value: 'weekly', label: 'Semanal (escolher dias)' },
                  ]}
                />
              </div>

              {recurrenceRule !== 'none' && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10.5px] text-zinc-500">Dias ativos:</span>
                  <div className="flex items-center gap-1">
                    {WEEKDAYS.map((lbl, i) => {
                      const active = weekdays.includes(i);
                      return (
                        <button
                          key={i}
                          type="button"
                          onClick={() => {
                            setWeekdays((prev) =>
                              prev.includes(i)
                                ? prev.length > 1
                                  ? prev.filter((d) => d !== i)
                                  : prev
                                : [...prev, i].sort((a, b) => a - b),
                            );
                          }}
                          className={`flex h-6 w-6 items-center justify-center rounded-full border text-[10px] font-semibold transition ${
                            active
                              ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                              : 'border-zinc-800 bg-[#0e0e11] text-zinc-500 hover:text-zinc-300'
                          }`}
                        >
                          {lbl}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Target Filter ("Enviar para") */}
          <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950/60 px-3.5 py-2.5 text-xs">
            <span className="text-zinc-400">Enviar para</span>
            <ObsidianSelect
              compact
              className="min-w-[205px]"
              ariaLabel="Enviar para"
              value={targetFilter}
              onChange={(val) =>
                setTargetFilter(val as 'inherit' | 'only_open' | 'only_first' | 'paused')
              }
              options={[
                { value: 'inherit', label: `Todos os grupos (${campaign.groups.length})` },
                { value: 'only_open', label: 'Só grupos abertos' },
                { value: 'only_first', label: 'Só o primeiro grupo' },
                { value: 'paused', label: 'Pausado (não enviar)' },
              ]}
            />
          </div>

          {/* Expiration ("Não enviar se atrasar depois de...") */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 px-3.5 py-2.5 text-xs">
            <label className="flex cursor-pointer items-center justify-between gap-2 text-zinc-300">
              <span>Não enviar se atrasar depois de...</span>
              <input
                type="checkbox"
                checked={hasExpiresAt}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setHasExpiresAt(checked);
                  if (checked && !expiresAt) {
                    const base = new Date(`${dateVal}T${timeVal}:00`);
                    const fallback = Number.isNaN(base.getTime())
                      ? new Date(Date.now() + 90 * 60 * 1000)
                      : new Date(base.getTime() + 30 * 60 * 1000);
                    setExpiresAt(toLocalDatetimeInput(fallback));
                  }
                }}
                className="h-4 w-4 accent-amber-500"
              />
            </label>
            {hasExpiresAt && (
              <input
                type="datetime-local"
                required
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                aria-label="Data e hora limite"
                className="mt-2 w-full rounded-lg border border-amber-500/30 bg-[#0e0e11] px-2.5 py-1.5 text-xs text-zinc-100 focus:border-amber-500/60 focus:outline-none"
              />
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-zinc-800/80 px-5 py-3">
          {item ? (
            <button
              type="button"
              onClick={() => {
                onDelete(item);
                onClose();
              }}
              className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Excluir
            </button>
          ) : (
            <span className="text-[11px] text-zinc-500">Salvo pausado até ligar mensagem</span>
          )}
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-emerald-600 px-5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
          >
            {saving ? 'Salvando...' : isCreateMode ? 'CRIAR HORÁRIO' : 'SALVAR'}
          </button>
        </div>
      </form>
    </div>
  );
}
