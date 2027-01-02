'use client';

import { useEffect, useState } from 'react';
import { CalendarClock, CheckCircle2, Copy, Link2, ShieldCheck, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { ObsidianSelect } from '@/components/ui/ObsidianSelect';
import { MediaUploadField } from './MediaUploadField';
import type { AutoProvisionConfig, InstanceOption, RedirectLinkItem } from './types';

export interface DuplicableCampaignSource {
  id: string;
  name: string;
  description?: string | null;
  photoUrl?: string | null;
  maxMembersPerGroup: number;
  maxClicksPerGroup: number;
  autoProvisionConfig?: AutoProvisionConfig | null;
  instance: InstanceOption | null;
  redirectLinks: RedirectLinkItem[];
  schedulesCount?: number;
}

interface DuplicateCampaignModalProps {
  open: boolean;
  source: DuplicableCampaignSource | null;
  instances: InstanceOption[];
  folders?: string[];
  onClose: () => void;
  onDuplicated: (newCampaignId: string, duplicatedSchedules: number) => void;
}

function slugifyText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

function getTomorrowLocalIsoDate(): string {
  const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function DuplicateCampaignModal({
  open,
  source,
  instances,
  folders = ['Geral', 'Lançamento', 'Captação Contínua', 'Grupos VIP'],
  onClose,
  onDuplicated,
}: DuplicateCampaignModalProps) {
  const [name, setName] = useState('');
  const [folder, setFolder] = useState('Geral');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [fallbackUrl, setFallbackUrl] = useState('');
  const [autoProvisionEnabled, setAutoProvisionEnabled] = useState(true);
  const [bufferThresholdPct, setBufferThresholdPct] = useState(80);
  const [maxMembers, setMaxMembers] = useState(1000);
  const [maxClicks, setMaxClicks] = useState(1800);
  const [createInitialGroup, setCreateInitialGroup] = useState(false);

  const [groupNamePrefix, setGroupNamePrefix] = useState('');
  const [groupNameTouched, setGroupNameTouched] = useState(false);
  const [description, setDescription] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');

  const [shiftDates, setShiftDates] = useState(true);
  const [newStartDateBrt, setNewStartDateBrt] = useState(getTomorrowLocalIsoDate);
  const [startPaused, setStartPaused] = useState(true);

  const [instanceId, setInstanceId] = useState('');
  // NO-04: backupInstanceIds ALWAYS starts empty [] — explicit opt-in only!
  const [backupInstanceIds, setBackupInstanceIds] = useState<string[]>([]);
  const [adminPhonesInput, setAdminPhonesInput] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const compatibleInstances = instances.filter((i) => i.provider !== 'meta_cloud');

  useEffect(() => {
    if (!open || !source) return;
    const nextName = `${source.name} (Cópia)`.slice(0, 100);
    const baseLink = source.redirectLinks?.[0];
    const suffix = Date.now().toString(36).slice(-3);
    const baseSlug = baseLink?.slug
      ? `${baseLink.slug.slice(0, 46)}-copia-${suffix}`
      : `${slugifyText(nextName)}-${suffix}`;

    setName(nextName);
    setFolder((source.autoProvisionConfig?.folder || '').trim() || 'Geral');
    setSlug(slugifyText(baseSlug));
    setSlugTouched(false);
    setFallbackUrl(baseLink?.fallbackUrl || '');
    setAutoProvisionEnabled(source.autoProvisionConfig?.enabled !== false);
    setBufferThresholdPct(source.autoProvisionConfig?.bufferThresholdPct ?? 80);
    setMaxMembers(source.maxMembersPerGroup || 1000);
    setMaxClicks(source.maxClicksPerGroup || 1800);
    setCreateInitialGroup(false);

    setGroupNamePrefix(
      (source.autoProvisionConfig?.groupNamePrefix || source.name || '').trim().slice(0, 80),
    );
    setGroupNameTouched(false);
    setDescription((source.description || '').trim());
    setPhotoUrl((source.photoUrl || '').trim());

    setShiftDates(true);
    setNewStartDateBrt(getTomorrowLocalIsoDate());
    setStartPaused(true);

    const validSourceInst =
      source.instance && compatibleInstances.some((i) => i.id === source.instance?.id)
        ? source.instance.id
        : compatibleInstances.find((i) => i.status === 'connected')?.id ||
          compatibleInstances[0]?.id ||
          '';
    setInstanceId(validSourceInst);
    setBackupInstanceIds([]);
    setAdminPhonesInput((source.autoProvisionConfig?.adminPhones || []).join(', '));
    setError(null);
  }, [open, source?.id]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !e.defaultPrevented && !submitting) {
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, onClose]);

  if (!open || !source) return null;

  const originPreview =
    typeof window !== 'undefined' ? window.location.origin : 'https://zap.fluxohub.tech';

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!source) return;

    const cleanName = name.trim();
    const cleanGroupPrefix = (groupNamePrefix || cleanName).trim();
    const cleanSlug = slug.trim().toLowerCase();

    if (cleanName.length < 2) {
      setError('Informe o nome da nova campanha (mínimo 2 caracteres).');
      return;
    }
    if (cleanSlug.length < 2) {
      setError('Confira e informe o final do link de entrada nos grupos (mínimo 2 caracteres).');
      return;
    }
    if (cleanGroupPrefix.length < 2) {
      setError('Informe o nome base dos grupos (mínimo 2 caracteres).');
      return;
    }
    if (!description.trim()) {
      setError('Informe a descrição dos grupos (aparece no WhatsApp e na tela do link).');
      return;
    }
    if (!photoUrl.trim()) {
      setError('Envie ou mantenha a foto dos grupos (aparece no WhatsApp e na tela do link).');
      return;
    }
    if (!instanceId && createInitialGroup) {
      setError(
        'Selecione um WhatsApp principal para criar o Grupo #01 agora, ou desmarque essa opção para salvar como rascunho.',
      );
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const adminPhones = adminPhonesInput
        .split(/[\n,;]+/)
        .map((p) => p.replace(/\D/g, ''))
        .filter((p) => p.length >= 10);
      const safeBackupIds = backupInstanceIds.filter((id) => id !== instanceId);

      const res = await apiFetch<{
        campaign: { id: string };
        duplicatedSchedules: number;
      }>(`/api/campaigns/${source.id}/duplicate`, {
        method: 'POST',
        body: JSON.stringify({
          name: cleanName,
          groupNamePrefix: cleanGroupPrefix,
          description: description.trim(),
          photoUrl: photoUrl.trim(),
          slug: cleanSlug,
          fallbackUrl: fallbackUrl.trim() || null,
          instanceId: instanceId || null,
          backupInstanceIds: safeBackupIds,
          adminPhones,
          maxMembersPerGroup: Math.max(10, Math.min(1024, Number(maxMembers) || 1000)),
          maxClicksPerGroup: Math.max(10, Math.min(10000, Number(maxClicks) || 1800)),
          autoProvisionEnabled,
          bufferThresholdPct,
          folder: folder.trim() || 'Geral',
          newStartDateBrt: shiftDates && newStartDateBrt ? newStartDateBrt : null,
          startPaused,
          createInitialGroup,
        }),
      });

      onDuplicated(res.campaign.id, res.duplicatedSchedules);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao duplicar fluxo para nova campanha.');
    } finally {
      setSubmitting(false);
    }
  }

  const folderOptions = Array.from(new Set([...folders, folder])).map((f) => ({
    value: f,
    label: f,
  }));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Duplicar fluxo para nova campanha"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-md sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="flex max-h-[92vh] w-full max-w-[600px] flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-[#141417] shadow-2xl">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-zinc-800/80 bg-[#111114] px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <Copy className="h-4 w-4 text-emerald-400" />
              Duplicar fluxo para nova campanha
            </h2>
            <p className="truncate text-[11px] text-zinc-400">
              Copiando estrutura de &ldquo;{source.name}&rdquo;
              {typeof source.schedulesCount === 'number'
                ? ` (${source.schedulesCount} ${source.schedulesCount === 1 ? 'etapa' : 'etapas'})`
                : ''}
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Fechar"
            className="rounded-lg border border-zinc-800 p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          id="duplicate-campaign-form"
          onSubmit={handleSubmit}
          className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5"
        >
          {/* 1. AUTOMATIC GROUP CREATION LINK CHECK (highlighted in foreground!) */}
          <div className="space-y-3 rounded-xl border border-emerald-500/35 bg-emerald-500/[0.06] p-3.5">
            <div className="flex items-start gap-2.5">
              <Link2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-emerald-200">
                  Confira o link de criação automática de grupos *
                </p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-300">
                  Esta nova campanha terá seu próprio link exclusivo para criar e lotar os grupos automaticamente (#01, #02, #03...).
                </p>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-200">
                Link de entrada nos grupos *
              </label>
              <div className="flex items-center overflow-hidden rounded-xl border border-emerald-500/40 bg-[#111114]">
                <span className="shrink-0 border-r border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-[11px] text-zinc-400">
                  /g/
                </span>
                <input
                  type="text"
                  required
                  value={slug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 60));
                  }}
                  placeholder="novo-lancamento"
                  className="min-w-0 flex-1 bg-transparent px-3 py-2 font-mono text-xs text-zinc-100 focus:outline-none"
                />
              </div>
              <p className="mt-1 truncate font-mono text-[10.5px] text-emerald-300/90">
                {originPreview}/g/{slug || 'novo-lancamento'}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-zinc-800 bg-[#111114] p-2.5">
                <input
                  type="checkbox"
                  checked={autoProvisionEnabled}
                  onChange={(e) => setAutoProvisionEnabled(e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 accent-emerald-500"
                />
                <div>
                  <p className="text-[11px] font-medium text-zinc-100">
                    Auto-Escala em {bufferThresholdPct}%
                  </p>
                  <p className="text-[10px] text-zinc-500">
                    Cria #02, #03... sozinho ao lotar.
                  </p>
                </div>
              </label>

              <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-zinc-800 bg-[#111114] p-2.5">
                <input
                  type="checkbox"
                  checked={createInitialGroup}
                  onChange={(e) => setCreateInitialGroup(e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 accent-emerald-500"
                />
                <div>
                  <p className="text-[11px] font-medium text-zinc-100">Criar Grupo #01 agora</p>
                  <p className="text-[10px] text-zinc-500">
                    Deixe desmarcado se quiser revisar primeiro.
                  </p>
                </div>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-[10.5px] text-zinc-400">
                  Virar grupo com (membros)
                </label>
                <input
                  type="number"
                  min={10}
                  max={1024}
                  value={maxMembers}
                  onChange={(e) => setMaxMembers(Number(e.target.value))}
                  className="w-full rounded-lg border border-zinc-800 bg-[#111114] px-2.5 py-1.5 text-xs tabular-nums text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10.5px] text-zinc-400">
                  Virar grupo com (cliques)
                </label>
                <input
                  type="number"
                  min={10}
                  max={10000}
                  value={maxClicks}
                  onChange={(e) => setMaxClicks(Number(e.target.value))}
                  className="w-full rounded-lg border border-zinc-800 bg-[#111114] px-2.5 py-1.5 text-xs tabular-nums text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* 2. NEW CAMPAIGN NAME + FOLDER */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-zinc-300">
                Nome da nova campanha *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => {
                  const v = e.target.value;
                  setName(v);
                  if (!groupNameTouched) setGroupNamePrefix(v.slice(0, 80));
                  if (!slugTouched) {
                    const base = slugifyText(v);
                    setSlug(base || 'novo-lancamento');
                  }
                }}
                placeholder="Ex: Desafio 21D — Turma Fevereiro"
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-300">Pasta</label>
              <ObsidianSelect
                ariaLabel="Pasta da nova campanha"
                value={folder}
                onChange={setFolder}
                options={folderOptions}
              />
            </div>
          </div>

          {/* 3. FLOW DATES & SAFE PAUSE */}
          <div className="space-y-2.5 rounded-xl border border-zinc-800/80 bg-[#111114] p-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
              <CalendarClock className="h-3.5 w-3.5 text-sky-400" />
              Datas e segurança do fluxo copiado
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-200">
                <input
                  type="checkbox"
                  checked={shiftDates}
                  onChange={(e) => setShiftDates(e.target.checked)}
                  className="h-3.5 w-3.5 accent-emerald-500"
                />
                Ajustar datas a partir de um novo Dia 1
              </label>
              {shiftDates && (
                <input
                  type="date"
                  aria-label="Data do Dia 1"
                  value={newStartDateBrt}
                  onChange={(e) => setNewStartDateBrt(e.target.value)}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                />
              )}
            </div>
            <p className="text-[10.5px] text-zinc-500">
              Mantém os horários exatos (HH:mm) e a distância entre os dias do fluxo original.
            </p>

            <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-zinc-800 bg-zinc-950 p-2.5">
              <input
                type="checkbox"
                checked={startPaused}
                onChange={(e) => setStartPaused(e.target.checked)}
                className="mt-0.5 h-3.5 w-3.5 accent-emerald-500"
              />
              <div>
                <p className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-100">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                  Manter envios pausados para revisão (recomendado)
                </p>
                <p className="text-[10px] text-zinc-500">
                  Evita disparos automáticos antes de você revisar as mensagens no Canvas.
                </p>
              </div>
            </label>
          </div>

          {/* 4. MANDATORY GROUP IDENTITY (MUST-01) */}
          <div className="space-y-3 rounded-xl border border-zinc-800/80 bg-[#111114] p-3.5">
            <div>
              <p className="text-xs font-semibold text-zinc-100">
                Identidade dos grupos &amp; tela do link *
              </p>
              <p className="text-[10.5px] text-zinc-500">
                Já preenchido com os dados da campanha anterior — altere se for outra oferta.
              </p>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-300">
                Nome do grupo *
              </label>
              <input
                type="text"
                required
                value={groupNamePrefix}
                onChange={(e) => {
                  setGroupNameTouched(true);
                  setGroupNamePrefix(e.target.value);
                }}
                placeholder="Ex: VIP Desafio 21D"
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-300">
                Descrição dos grupos *
              </label>
              <textarea
                rows={2}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Regras, boas-vindas e informações da aula ao vivo..."
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
              />
            </div>

            <MediaUploadField
              kind="image"
              label="Foto do grupo *"
              value={photoUrl}
              onChange={(url) => setPhotoUrl(url)}
            />
          </div>

          {/* 5. PRIMARY CHIP & EXPLICIT OPT-IN BACKUP CHIPS (NO-04) */}
          <div className="space-y-3 rounded-xl border border-zinc-800/80 bg-[#111114] p-3.5">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-300">
                Chip Principal (criador dos grupos)
              </label>
              <ObsidianSelect
                ariaLabel="Chip principal da nova campanha"
                value={instanceId}
                onChange={(nextId) => {
                  setInstanceId(nextId);
                  setBackupInstanceIds((prev) => prev.filter((id) => id !== nextId));
                }}
                placeholder="Selecione um WhatsApp..."
                emptyText="Nenhum WhatsApp compatível conectado"
                options={[
                  { value: '', label: 'Sem WhatsApp agora (salvar como rascunho)' },
                  ...compatibleInstances.map((i) => ({
                    value: i.id,
                    label: `${i.name} (${i.status === 'connected' ? 'Conectado' : 'Desconectado'})`,
                  })),
                ]}
              />
            </div>

            {compatibleInstances.filter((i) => i.id !== instanceId).length > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-zinc-300">
                    Chips Administradores Reserva (opcional)
                  </span>
                  <span className="text-[10px] text-zinc-500">
                    {backupInstanceIds.length}{' '}
                    {backupInstanceIds.length === 1 ? 'marcado' : 'marcados'}
                  </span>
                </div>
                {compatibleInstances
                  .filter((i) => i.id !== instanceId)
                  .map((inst) => {
                    const checked = backupInstanceIds.includes(inst.id);
                    return (
                      <label
                        key={inst.id}
                        className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition ${
                          checked
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-zinc-100'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setBackupInstanceIds((prev) =>
                                prev.includes(inst.id)
                                  ? prev.filter((id) => id !== inst.id)
                                  : [...prev, inst.id],
                              )
                            }
                            className="h-3.5 w-3.5 accent-emerald-500"
                          />
                          <span className="truncate font-medium">{inst.name}</span>
                        </span>
                        <span
                          className={`shrink-0 text-[10px] ${
                            inst.status === 'connected' ? 'text-emerald-400' : 'text-zinc-500'
                          }`}
                        >
                          {inst.status === 'connected' ? 'Online' : 'Offline'}
                        </span>
                      </label>
                    );
                  })}
              </div>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
            >
              {error}
            </div>
          )}
        </form>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-zinc-800/80 bg-[#111114] px-5 py-3.5">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs text-zinc-300 hover:bg-zinc-800"
          >
            Cancelar
          </button>
          <button
            type="submit"
            form="duplicate-campaign-form"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            {submitting ? 'Duplicando fluxo...' : 'Confirmar link e abrir Canvas'}
          </button>
        </div>
      </div>
    </div>
  );
}
