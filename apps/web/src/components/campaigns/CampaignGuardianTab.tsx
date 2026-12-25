'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  GitBranch,
  Plus,
  Save,
  Shield,
  Trash2,
  UserX,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import type { CampaignDetail, DuplicateLead, FunnelOption } from './types';

interface CampaignGuardianTabProps {
  campaign: CampaignDetail;
  linkedFunnels: FunnelOption[];
  availableFunnels: FunnelOption[];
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
    <div className="space-y-2 rounded-xl border border-zinc-800/80 bg-zinc-950 p-4">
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
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
        >
          <Plus className="h-3.5 w-3.5" />
          Adicionar
        </button>
      </div>

      {phones.length === 0 ? (
        <p className="pt-1 text-[11px] text-zinc-600">Nenhum número cadastrado ainda.</p>
      ) : (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {phones.map((p) => (
            <span
              key={p}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] ${
                tone === 'rose'
                  ? 'border-rose-500/25 bg-rose-500/10 text-rose-300'
                  : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
              }`}
            >
              {p}
              <button
                type="button"
                onClick={() => onChange(phones.filter((x) => x !== p))}
                className="opacity-70 hover:opacity-100"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function CampaignGuardianTab({
  campaign,
  linkedFunnels,
  availableFunnels,
  onUpdated,
  onFeedback,
}: CampaignGuardianTabProps) {
  const [antiSpam, setAntiSpam] = useState(campaign.antiSpamEnabled);
  const [welcomeMessage, setWelcomeMessage] = useState(campaign.welcomeMessage || '');
  const [goodbyeMessage, setGoodbyeMessage] = useState(campaign.goodbyeMessage || '');
  const [whitelist, setWhitelist] = useState<string[]>(campaign.whitelistPhones || []);
  const [blacklist, setBlacklist] = useState<string[]>(campaign.blacklistPhones || []);
  const [joinFunnelId, setJoinFunnelId] = useState('');
  const [leaveFunnelId, setLeaveFunnelId] = useState('');
  const [saving, setSaving] = useState(false);

  // Duplicates scanner
  const [scanning, setScanning] = useState(false);
  const [duplicates, setDuplicates] = useState<DuplicateLead[] | null>(null);
  const [removingAll, setRemovingAll] = useState(false);

  useEffect(() => {
    setAntiSpam(campaign.antiSpamEnabled);
    setWelcomeMessage(campaign.welcomeMessage || '');
    setGoodbyeMessage(campaign.goodbyeMessage || '');
    setWhitelist(campaign.whitelistPhones || []);
    setBlacklist(campaign.blacklistPhones || []);
  }, [campaign]);

  useEffect(() => {
    const j = linkedFunnels.find((f) => f.triggerType === 'group_join');
    const l = linkedFunnels.find((f) => f.triggerType === 'group_leave');
    setJoinFunnelId(j?.id || '');
    setLeaveFunnelId(l?.id || '');
  }, [linkedFunnels]);

  async function handleSaveAll(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await Promise.all([
        apiFetch(`/api/campaigns/${campaign.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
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
      onFeedback({ type: 'ok', text: 'Guardiã, mensagens automáticas e ponte com 1x1 salvas!' });
      await onUpdated();
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao salvar regras.',
      });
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
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao escanear duplicados.',
      });
    } finally {
      setScanning(false);
    }
  }

  async function handleRemoveSingleDuplicate(phone: string, groupJid: string) {
    try {
      await apiFetch(`/api/campaigns/${campaign.id}/duplicates/remove`, {
        method: 'POST',
        body: JSON.stringify({ phone, groupJid }),
      });
      setDuplicates((prev) =>
        prev
          ? prev
              .map((d) =>
                d.phone === phone ? { ...d, groups: d.groups.filter((g) => g.groupJid !== groupJid) } : d,
              )
              .filter((d) => d.groups.length > 1)
          : null,
      );
      onFeedback({ type: 'ok', text: `Número ${phone} removido do grupo extra.` });
    } catch (err) {
      onFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao remover.' });
    }
  }

  async function handleRemoveAllDuplicates() {
    if (!window.confirm('Remover automaticamente todas as entradas duplicadas mantendo cada pessoa apenas no primeiro grupo?')) {
      return;
    }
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
    <div className="space-y-6">
      <form onSubmit={handleSaveAll} className="space-y-6">
        {/* Guardiã Anti-Golpe */}
        <section className="space-y-4 rounded-2xl border border-zinc-800/80 bg-[#111114] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400">
                <Shield className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-zinc-100">Guardiã Anti-Golpe</h2>
                <p className="text-xs text-zinc-400">
                  Remove automaticamente quem mandar links suspeitos, estiver na Blacklist ou falar em grupo fechado.
                </p>
              </div>
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-xs font-medium text-zinc-200">
              <span>{antiSpam ? 'Proteção ativada' : 'Proteção desligada'}</span>
              <input
                type="checkbox"
                checked={antiSpam}
                onChange={(e) => setAntiSpam(e.target.checked)}
                className="h-4 w-4 accent-emerald-500"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <PhoneChipList
              label="Equipe autorizada (Whitelist)"
              hint="Admins e time que podem enviar links sem serem removidos."
              phones={whitelist}
              tone="emerald"
              onChange={setWhitelist}
            />
            <PhoneChipList
              label="Bloqueados (Blacklist)"
              hint="Removidos automaticamente ao entrar ou mandar mensagem."
              phones={blacklist}
              tone="rose"
              onChange={setBlacklist}
            />
          </div>
        </section>

        {/* Welcome / Goodbye + 1x1 Funnel Bridge */}
        <section className="space-y-4 rounded-2xl border border-zinc-800/80 bg-[#111114] p-5">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/10 text-sky-400">
              <GitBranch className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">
                Boas-vindas, Recuperação &amp; Ponte com Funis 1x1
              </h2>
              <p className="text-xs text-zinc-400">
                Automatize o que acontece no privado no exato segundo em que alguém entra ou sai do grupo.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="space-y-3 rounded-xl border border-zinc-800/80 bg-zinc-950 p-4">
              <p className="text-xs font-semibold text-emerald-400">Quando alguém ENTRAR no grupo</p>
              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">
                  Mensagem rápida de boas-vindas no privado (opcional)
                </label>
                <textarea
                  rows={3}
                  value={welcomeMessage}
                  onChange={(e) => setWelcomeMessage(e.target.value)}
                  placeholder="{Oi|Olá}! Bem-vindo(a) ao {{grupo}}. Deixe as notificações ativadas!"
                  className="w-full rounded-lg border border-zinc-800 bg-[#111114] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">
                  Ou disparar um Funil 1x1 completo
                </label>
                <select
                  value={joinFunnelId}
                  onChange={(e) => setJoinFunnelId(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-[#111114] px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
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

            <div className="space-y-3 rounded-xl border border-zinc-800/80 bg-zinc-950 p-4">
              <p className="text-xs font-semibold text-amber-400">Quando alguém SAIR do grupo</p>
              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">
                  Mensagem rápida de recuperação no privado (opcional)
                </label>
                <textarea
                  rows={3}
                  value={goodbyeMessage}
                  onChange={(e) => setGoodbyeMessage(e.target.value)}
                  placeholder="{Oi|Olá}! Vi que você saiu do {{grupo}}. Aconteceu alguma coisa? Posso te ajudar?"
                  className="w-full rounded-lg border border-zinc-800 bg-[#111114] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">
                  Ou disparar um Funil 1x1 completo
                </label>
                <select
                  value={leaveFunnelId}
                  onChange={(e) => setLeaveFunnelId(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-[#111114] px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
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
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <Link
              href="/funnels"
              className="text-xs font-medium text-sky-400 hover:underline"
            >
              Criar ou editar Funis 1x1 →
            </Link>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Salvando...' : 'Salvar Todas as Regras'}
            </button>
          </div>
        </section>
      </form>

      {/* Duplicates Scanner */}
      <section className="space-y-4 rounded-2xl border border-zinc-800/80 bg-[#111114] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-500/10 text-rose-400">
              <UserX className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">Limpeza de Contatos Duplicados</h2>
              <p className="text-xs text-zinc-400">
                Encontra pessoas que entraram em mais de um grupo da mesma campanha para liberar vagas.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {duplicates && duplicates.length > 0 && (
              <button
                type="button"
                disabled={removingAll}
                onClick={() => void handleRemoveAllDuplicates()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {removingAll ? 'Removendo...' : 'Remover todos os extras'}
              </button>
            )}
            <button
              type="button"
              disabled={scanning || campaign.groups.length < 2}
              onClick={() => void handleScanDuplicates()}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
            >
              {scanning ? 'Escaneando...' : 'Escanear duplicados'}
            </button>
          </div>
        </div>

        {duplicates && (
          duplicates.length === 0 ? (
            <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-4 py-3 text-xs text-emerald-400">
              Tudo limpo! Nenhum contato duplicado encontrado entre os grupos desta campanha.
            </div>
          ) : (
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {duplicates.map((d) => (
                <div
                  key={d.phone}
                  className="flex flex-col gap-2 rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                >
                  <span className="font-mono font-semibold text-zinc-100">{d.phone}</span>
                  <div className="flex flex-wrap gap-1.5">
                    {d.groups.map((g, idx) => (
                      <span
                        key={g.groupJid}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111114] px-2 py-1 text-[11px] text-zinc-300"
                      >
                        {g.name}
                        {idx > 0 && (
                          <button
                            type="button"
                            onClick={() => void handleRemoveSingleDuplicate(d.phone, g.groupJid)}
                            className="font-medium text-rose-400 hover:underline"
                          >
                            Remover
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )
        )}
      </section>
    </div>
  );
}
