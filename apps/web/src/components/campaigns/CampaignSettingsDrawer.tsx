'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  GitBranch,
  Link2,
  Plus,
  Save,
  Settings,
  Shield,
  Trash2,
  UserX,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import { apiFetch } from '@/lib/api';
import { copyToClipboard } from '@/lib/format';
import type { CampaignDetail, DuplicateLead, FunnelOption } from './types';

interface CampaignSettingsDrawerProps {
  open: boolean;
  initialSection?: 'link' | 'bridge' | 'guardian';
  campaign: CampaignDetail;
  linkedFunnels: FunnelOption[];
  availableFunnels: FunnelOption[];
  onClose: () => void;
  onUpdated: () => Promise<void>;
  onFeedback: (fb: { type: 'ok' | 'err'; text: string }) => void;
}

function PhoneChipList({
  label,
  hint,
  phones,
  tone,
  onChange,
}: {
  label: string;
  hint: string;
  phones: string[];
  tone: 'emerald' | 'rose';
  onChange: (next: string[]) => void;
}) {
  const [input, setInput] = useState('');

  function addPhone() {
    const cleaned = input.replace(/\D/g, '');
    if (cleaned.length < 10) return;
    if (!phones.includes(cleaned)) {
      onChange([...phones, cleaned]);
    }
    setInput('');
  }

  return (
    <div className="space-y-2 rounded-xl border border-zinc-800/80 bg-zinc-950 p-3.5">
      <div>
        <p className={`text-xs font-semibold ${tone === 'rose' ? 'text-rose-400' : 'text-emerald-400'}`}>
          {label}
        </p>
        <p className="text-[11px] text-zinc-500">{hint}</p>
      </div>
      <div className="flex gap-2">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addPhone();
            }
          }}
          placeholder="5511999990001"
          className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-[#111114] px-3 py-1.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
        />
        <button
          type="button"
          onClick={addPhone}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
        >
          <Plus className="h-3.5 w-3.5" />
          Add
        </button>
      </div>
      {phones.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {phones.map((p) => (
            <span
              key={p}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10.5px] ${
                tone === 'rose'
                  ? 'border-rose-500/25 bg-rose-500/10 text-rose-300'
                  : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
              }`}
            >
              {p}
              <button type="button" onClick={() => onChange(phones.filter((x) => x !== p))}>
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function CampaignSettingsDrawer({
  open,
  initialSection = 'link',
  campaign,
  linkedFunnels,
  availableFunnels,
  onClose,
  onUpdated,
  onFeedback,
}: CampaignSettingsDrawerProps) {
  const [section, setSection] = useState<'link' | 'bridge' | 'guardian'>(initialSection);
  const primaryLink = campaign.redirectLinks[0];

  // Link & campaign settings
  const [name, setName] = useState(campaign.name);
  const [status, setStatus] = useState<CampaignDetail['status']>(campaign.status);
  const [slug, setSlug] = useState(primaryLink?.slug || '');
  const [fallbackUrl, setFallbackUrl] = useState(primaryLink?.fallbackUrl || '');
  const [redirectActive, setRedirectActive] = useState(primaryLink?.active ?? true);
  const [maxMembers, setMaxMembers] = useState(campaign.maxMembersPerGroup);
  const [maxClicks, setMaxClicks] = useState(campaign.maxClicksPerGroup);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Guardian & 1x1 bridge
  const [antiSpam, setAntiSpam] = useState(campaign.antiSpamEnabled);
  const [welcomeMessage, setWelcomeMessage] = useState(campaign.welcomeMessage || '');
  const [goodbyeMessage, setGoodbyeMessage] = useState(campaign.goodbyeMessage || '');
  const [whitelist, setWhitelist] = useState<string[]>(campaign.whitelistPhones || []);
  const [blacklist, setBlacklist] = useState<string[]>(campaign.blacklistPhones || []);
  const [joinFunnelId, setJoinFunnelId] = useState('');
  const [leaveFunnelId, setLeaveFunnelId] = useState('');

  // Duplicates
  const [scanning, setScanning] = useState(false);
  const [duplicates, setDuplicates] = useState<DuplicateLead[] | null>(null);
  const [removingAll, setRemovingAll] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSection(initialSection);
    const link = campaign.redirectLinks[0];
    setName(campaign.name);
    setStatus(campaign.status);
    setSlug(link?.slug || '');
    setFallbackUrl(link?.fallbackUrl || '');
    setRedirectActive(link?.active ?? true);
    setMaxMembers(campaign.maxMembersPerGroup);
    setMaxClicks(campaign.maxClicksPerGroup);
    setAntiSpam(campaign.antiSpamEnabled);
    setWelcomeMessage(campaign.welcomeMessage || '');
    setGoodbyeMessage(campaign.goodbyeMessage || '');
    setWhitelist(campaign.whitelistPhones || []);
    setBlacklist(campaign.blacklistPhones || []);
    setJoinFunnelId(linkedFunnels.find((f) => f.triggerType === 'group_join')?.id || '');
    setLeaveFunnelId(linkedFunnels.find((f) => f.triggerType === 'group_leave')?.id || '');
  }, [open, initialSection, campaign, linkedFunnels]);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://zap.fluxohub.tech';
  const baseSmartUrl = slug ? `${origin}/g/${slug}` : '';

  useEffect(() => {
    if (!open || !baseSmartUrl) return;
    QRCode.toDataURL(baseSmartUrl, {
      width: 220,
      margin: 2,
      color: { dark: '#09090b', light: '#ffffff' },
    })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [open, baseSmartUrl]);

  if (!open) return null;

  async function handleSave() {
    setSaving(true);
    try {
      await Promise.all([
        apiFetch(`/api/campaigns/${campaign.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: name.trim(),
            status,
            maxMembersPerGroup: Number(maxMembers),
            maxClicksPerGroup: Number(maxClicks),
            slug: slug.trim() || undefined,
            fallbackUrl: fallbackUrl.trim(),
            redirectActive,
            antiSpamEnabled: antiSpam,
            welcomeMessage: welcomeMessage.trim() || null,
            goodbyeMessage: goodbyeMessage.trim() || null,
            whitelistPhones: whitelist,
            blacklistPhones: blacklist,
          }),
        }),
        apiFetch(`/api/campaigns/${campaign.id}/funnel-links`, {
          method: 'PUT',
          body: JSON.stringify({
            joinFunnelId: joinFunnelId || null,
            leaveFunnelId: leaveFunnelId || null,
          }),
        }),
      ]);
      onFeedback({ type: 'ok', text: 'Regras do lançamento, ponte 1x1 e Guardiã salvas!' });
      await onUpdated();
      onClose();
    } catch (err) {
      onFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao salvar regras.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleScanDuplicates() {
    setScanning(true);
    try {
      const res = await apiFetch<{ duplicates: DuplicateLead[] }>(
        `/api/campaigns/${campaign.id}/duplicates`,
      );
      setDuplicates(res.duplicates || []);
    } catch (err) {
      onFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao escanear duplicados.' });
    } finally {
      setScanning(false);
    }
  }

  async function handleRemoveAllDuplicates() {
    if (!window.confirm('Remover todas as entradas duplicadas mantendo cada pessoa no primeiro grupo?')) return;
    setRemovingAll(true);
    try {
      const res = await apiFetch<{ removed: number; failed: number }>(
        `/api/campaigns/${campaign.id}/duplicates/remove-all`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      onFeedback({
        type: 'ok',
        text: `Limpeza concluída: ${res.removed} duplicado(s) removido(s)${res.failed > 0 ? `, ${res.failed} falha(s)` : ''}.`,
      });
      await handleScanDuplicates();
    } catch (err) {
      onFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro na limpeza.' });
    } finally {
      setRemovingAll(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm">
      <div className="flex h-full w-full max-w-2xl flex-col overflow-hidden border-l border-zinc-800 bg-[#0d0d10] shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-zinc-800/80 bg-[#111114] px-5 py-4">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <Settings className="h-4 w-4 text-emerald-400" />
              Regras &amp; Guardiã
            </h2>
            <p className="text-[11px] text-zinc-400">
              Configurações de link inteligente, boas-vindas no 1x1 e proteção anti-golpe.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-800 p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Drawer Sub-Nav */}
        <div className="flex shrink-0 gap-1 border-b border-zinc-800/80 bg-[#111114]/60 px-5 py-2.5 text-xs">
          {(
            [
              { id: 'link', label: 'Link & Virada', icon: Link2 },
              { id: 'bridge', label: 'Entrada / Saída 1x1', icon: GitBranch },
              { id: 'guardian', label: 'Guardiã & Duplicados', icon: Shield },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSection(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
                  section === tab.id
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${section === tab.id ? 'text-emerald-400' : 'text-zinc-500'}`} />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Content */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {section === 'link' && (
            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">Nome do lançamento</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-xl border border-zinc-800 bg-[#111114] px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as CampaignDetail['status'])}
                    className="w-full rounded-xl border border-zinc-800 bg-[#111114] px-3 py-2 text-xs text-zinc-100"
                  >
                    <option value="draft">Rascunho</option>
                    <option value="active">Ativo</option>
                    <option value="finished">Encerrado</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">Slug do link</label>
                  <div className="flex items-center overflow-hidden rounded-xl border border-zinc-800 bg-[#111114]">
                    <span className="border-r border-zinc-800 bg-zinc-900 px-2.5 py-2 font-mono text-[11px] text-zinc-400">
                      /g/
                    </span>
                    <input
                      type="text"
                      value={slug}
                      onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                      className="min-w-0 flex-1 bg-transparent px-2.5 py-2 font-mono text-xs text-zinc-100 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">Máx. membros / grupo</label>
                  <input
                    type="number"
                    min={10}
                    max={1024}
                    value={maxMembers}
                    onChange={(e) => setMaxMembers(Number(e.target.value))}
                    className="w-full rounded-xl border border-zinc-800 bg-[#111114] px-3 py-2 text-xs tabular-nums text-zinc-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">Máx. cliques / grupo</label>
                  <input
                    type="number"
                    min={10}
                    max={10000}
                    value={maxClicks}
                    onChange={(e) => setMaxClicks(Number(e.target.value))}
                    className="w-full rounded-xl border border-zinc-800 bg-[#111114] px-3 py-2 text-xs tabular-nums text-zinc-100"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">
                  Link reserva se todos lotarem (opcional)
                </label>
                <input
                  type="url"
                  value={fallbackUrl}
                  onChange={(e) => setFallbackUrl(e.target.value)}
                  placeholder="https://seusite.com/lista-espera"
                  className="w-full rounded-xl border border-zinc-800 bg-[#111114] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600"
                />
              </div>

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-800 bg-[#111114] px-4 py-3 text-xs">
                <span className="text-zinc-200">Link de redirecionamento ativo</span>
                <input
                  type="checkbox"
                  checked={redirectActive}
                  onChange={(e) => setRedirectActive(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>

              {baseSmartUrl && (
                <div className="flex flex-col items-center gap-4 rounded-xl border border-zinc-800 bg-[#111114] p-4 sm:flex-row">
                  {qrDataUrl && (
                    <img
                      src={qrDataUrl}
                      alt="QR Code"
                      className="h-24 w-24 shrink-0 rounded-lg border border-zinc-800 bg-white p-1"
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-2">
                    <p className="truncate font-mono text-xs text-sky-400">{baseSmartUrl}</p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await copyToClipboard(baseSmartUrl);
                          if (ok) {
                            setCopiedKey('link');
                            setTimeout(() => setCopiedKey(null), 1800);
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-zinc-800 px-3 py-1.5 text-[11px] font-medium text-zinc-100 hover:bg-zinc-700"
                      >
                        {copiedKey === 'link' ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                        {copiedKey === 'link' ? 'Copiado' : 'Copiar Link'}
                      </button>
                      <a
                        href={baseSmartUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 px-3 py-1.5 text-[11px] text-zinc-300 hover:bg-zinc-900"
                      >
                        <ExternalLink className="h-3 w-3" /> Testar
                      </a>
                      {qrDataUrl && (
                        <a
                          href={qrDataUrl}
                          download={`qrcode-${slug}.png`}
                          className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 px-3 py-1.5 text-[11px] text-zinc-300 hover:bg-zinc-900"
                        >
                          <Download className="h-3 w-3 text-emerald-400" /> QR PNG
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {section === 'bridge' && (
            <div className="space-y-4">
              <div className="space-y-3 rounded-xl border border-zinc-800 bg-[#111114] p-4">
                <p className="text-xs font-semibold text-emerald-400">Quando alguém ENTRAR no grupo</p>
                <textarea
                  rows={3}
                  value={welcomeMessage}
                  onChange={(e) => setWelcomeMessage(e.target.value)}
                  placeholder="{Oi|Olá}! Bem-vindo(a) ao {{grupo}}. Já aproveita para responder nossa pesquisa rápida!"
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600"
                />
                <div>
                  <label className="mb-1 block text-[11px] text-zinc-400">Ou disparar um Funil 1x1</label>
                  <select
                    value={joinFunnelId}
                    onChange={(e) => setJoinFunnelId(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"
                  >
                    <option value="">Nenhum funil vinculado</option>
                    {availableFunnels.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} {!f.active ? '(pausado)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-3 rounded-xl border border-zinc-800 bg-[#111114] p-4">
                <p className="text-xs font-semibold text-amber-400">Quando alguém SAIR do grupo</p>
                <textarea
                  rows={3}
                  value={goodbyeMessage}
                  onChange={(e) => setGoodbyeMessage(e.target.value)}
                  placeholder="{Oi|Olá}! Vi que você saiu do {{grupo}}. Posso te ajudar em alguma coisa?"
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600"
                />
                <div>
                  <label className="mb-1 block text-[11px] text-zinc-400">Ou disparar um Funil 1x1</label>
                  <select
                    value={leaveFunnelId}
                    onChange={(e) => setLeaveFunnelId(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"
                  >
                    <option value="">Nenhum funil vinculado</option>
                    {availableFunnels.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} {!f.active ? '(pausado)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <Link href="/funnels" className="inline-flex text-xs font-medium text-sky-400 hover:underline">
                Gerenciar todos os Funis 1x1 →
              </Link>
            </div>
          )}

          {section === 'guardian' && (
            <div className="space-y-4">
              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-[#111114] p-4 text-xs">
                <div>
                  <p className="font-semibold text-zinc-100">Guardiã Anti-Golpe</p>
                  <p className="text-[11px] text-zinc-400">
                    Remove automaticamente quem mandar links suspeitos, estiver bloqueado ou falar em grupo fechado.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={antiSpam}
                  onChange={(e) => setAntiSpam(e.target.checked)}
                  className="h-4 w-4 shrink-0 accent-emerald-500"
                />
              </label>

              <PhoneChipList
                label="Equipe autorizada (Whitelist)"
                hint="Pode enviar links sem ser removida."
                phones={whitelist}
                tone="emerald"
                onChange={setWhitelist}
              />

              <PhoneChipList
                label="Bloqueados (Blacklist)"
                hint="Removidos ao entrar ou enviar mensagem."
                phones={blacklist}
                tone="rose"
                onChange={setBlacklist}
              />

              <div className="space-y-3 rounded-xl border border-zinc-800 bg-[#111114] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <UserX className="h-4 w-4 text-rose-400" />
                    <p className="text-xs font-semibold text-zinc-100">Contatos duplicados nos grupos</p>
                  </div>
                  <div className="flex gap-2">
                    {duplicates && duplicates.length > 0 && (
                      <button
                        type="button"
                        disabled={removingAll}
                        onClick={() => void handleRemoveAllDuplicates()}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                      >
                        <Trash2 className="h-3 w-3" />
                        Remover extras
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={scanning || campaign.groups.length < 2}
                      onClick={() => void handleScanDuplicates()}
                      className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                    >
                      {scanning ? 'Escaneando...' : 'Escanear'}
                    </button>
                  </div>
                </div>
                {duplicates &&
                  (duplicates.length === 0 ? (
                    <p className="text-xs text-emerald-400">Nenhum contato duplicado encontrado.</p>
                  ) : (
                    <div className="max-h-48 space-y-1.5 overflow-y-auto">
                      {duplicates.map((d) => (
                        <div
                          key={d.phone}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-[11px]"
                        >
                          <span className="font-mono text-zinc-200">{d.phone}</span>
                          <span className="text-zinc-400">{d.groups.map((g) => g.name).join(', ')}</span>
                        </div>
                      ))}
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 justify-end gap-2 border-t border-zinc-800/80 bg-[#111114] px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs text-zinc-300 hover:bg-zinc-800"
          >
            Fechar
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Salvando...' : 'Salvar Regras'}
          </button>
        </div>
      </div>
    </div>
  );
}
