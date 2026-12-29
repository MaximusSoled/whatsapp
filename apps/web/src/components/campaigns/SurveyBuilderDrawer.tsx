'use client';

import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ClipboardList,
  Copy,
  ExternalLink,
  Flame,
  Plus,
  Save,
  Trash2,
  Webhook,
  X,
} from 'lucide-react';
import { apiFetch, getApiBaseUrl } from '@/lib/api';
import { copyToClipboard } from '@/lib/format';
import { ObsidianSelect } from '@/components/ui/ObsidianSelect';
import type { CampaignDetail, SurveyConfig, SurveyQuestion } from './types';

interface SurveyBuilderDrawerProps {
  open: boolean;
  campaign: CampaignDetail;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onFeedback: (fb: { type: 'ok' | 'err'; text: string }) => void;
}

export function SurveyBuilderDrawer({
  open,
  campaign,
  onClose,
  onSaved,
  onFeedback,
}: SurveyBuilderDrawerProps) {
  const [tab, setTab] = useState<'form' | 'webhook'>('form');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [surveySlug, setSurveySlug] = useState('');
  const [config, setConfig] = useState<SurveyConfig | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    apiFetch<{ surveySlug: string | null; suggestedSlug: string; surveyConfig: SurveyConfig }>(
      `/api/campaigns/${campaign.id}/survey`,
    )
      .then((res) => {
        setSurveySlug(res.surveySlug || res.suggestedSlug);
        setConfig(res.surveyConfig);
      })
      .catch((err) => {
        onFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao carregar pesquisa.' });
      })
      .finally(() => setLoading(false));
  }, [open, campaign.id]);

  if (!open) return null;

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://zap.fluxohub.tech';
  const publicUrl = surveySlug ? `${origin}/p/${surveySlug}` : '';
  const webhookUrl = surveySlug
    ? `${getApiBaseUrl() || origin}/api/webhooks/survey/${surveySlug}`
    : '';

  async function handleCopy(val: string, key: string) {
    const ok = await copyToClipboard(val);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    }
  }

  function updateQuestion(idx: number, patch: Partial<SurveyQuestion>) {
    if (!config) return;
    setConfig({
      ...config,
      questions: config.questions.map((q, i) => (i === idx ? { ...q, ...patch } : q)),
    });
  }

  function addQuestion() {
    if (!config) return;
    const id = `q_${Date.now()}`;
    setConfig({
      ...config,
      questions: [
        ...config.questions,
        {
          id,
          label: 'Nova pergunta de qualificação',
          type: 'single_choice',
          required: false,
          options: [
            { id: `${id}_a`, label: 'Opção A', points: 30, tag: '' },
            { id: `${id}_b`, label: 'Opção B', points: 10, tag: '' },
          ],
        },
      ],
    });
  }

  function removeQuestion(idx: number) {
    if (!config) return;
    setConfig({
      ...config,
      questions: config.questions.filter((_, i) => i !== idx),
    });
  }

  function moveQuestion(idx: number, dir: -1 | 1) {
    if (!config) return;
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= config.questions.length) return;
    const copy = [...config.questions];
    [copy[idx], copy[nextIdx]] = [copy[nextIdx], copy[idx]];
    setConfig({ ...config, questions: copy });
  }

  async function handleSave() {
    if (!config) return;
    const trimmedTitle = config.title.trim();
    const trimmedButton = config.buttonText.trim();
    const trimmedThankYou = config.thankYouTitle.trim();
    if (!trimmedTitle || !trimmedButton || !trimmedThankYou) {
      onFeedback({ type: 'err', text: 'Preencha o título da pesquisa, texto do botão e mensagem de agradecimento.' });
      return;
    }
    for (let i = 0; i < config.questions.length; i++) {
      const q = config.questions[i];
      if (!q.label.trim()) {
        onFeedback({ type: 'err', text: `Preencha o enunciado da pergunta ${i + 1}.` });
        return;
      }
      if (q.options) {
        for (const opt of q.options) {
          if (!opt.label.trim()) {
            onFeedback({ type: 'err', text: `Preencha todas as opções da pergunta ${i + 1}.` });
            return;
          }
        }
      }
    }

    const sanitizedConfig = {
      ...config,
      title: trimmedTitle,
      buttonText: trimmedButton,
      thankYouTitle: trimmedThankYou,
      hotThreshold: Math.max(1, Number(config.hotThreshold) || 1),
      warmThreshold: Math.max(1, Number(config.warmThreshold) || 1),
      questions: config.questions.map((q) => ({
        ...q,
        label: q.label.trim(),
        options: q.options?.map((o) => ({
          ...o,
          label: o.label.trim(),
          points: Math.max(0, Number(o.points) || 0),
        })),
      })),
    };

    setSaving(true);
    try {
      await apiFetch(`/api/campaigns/${campaign.id}/survey`, {
        method: 'PUT',
        body: JSON.stringify({
          surveySlug: surveySlug.trim().toLowerCase() || undefined,
          surveyConfig: sanitizedConfig,
        }),
      });
      onFeedback({ type: 'ok', text: 'Pesquisa de lançamento e regras de Lead Score salvas!' });
      await onSaved();
      onClose();
    } catch (err) {
      onFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao salvar pesquisa.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm">
      <div className="flex h-full w-full max-w-3xl flex-col overflow-hidden border-l border-zinc-800 bg-[#0d0d10] shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-zinc-800/80 bg-[#111114] px-5 py-4">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <ClipboardList className="h-4 w-4 text-emerald-400" />
              Pesquisa do Lançamento &amp; Lead Score
            </h2>
            <p className="text-[11px] text-zinc-400">
              Cruza automaticamente quem respondeu com o número do WhatsApp nos grupos e pontua o lead.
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

        {/* Tab switch */}
        <div className="flex shrink-0 gap-1 border-b border-zinc-800/80 bg-[#111114]/60 px-5 py-2.5 text-xs">
          <button
            type="button"
            onClick={() => setTab('form')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${
              tab === 'form' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <ClipboardList className="h-3.5 w-3.5 text-emerald-400" />
            Formulário Nativo (/p/{surveySlug || '...'})
          </button>
          <button
            type="button"
            onClick={() => setTab('webhook')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${
              tab === 'webhook' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Webhook className="h-3.5 w-3.5 text-sky-400" />
            Webhook Externo (Tally / Typeform / Forms)
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {loading || !config ? (
            <p className="py-12 text-center text-xs text-zinc-500">Carregando configuração da pesquisa...</p>
          ) : tab === 'webhook' ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-zinc-800 bg-[#111114] p-4 space-y-2.5">
                <p className="text-xs font-semibold text-zinc-100">URL do Webhook da Pesquisa</p>
                <p className="text-[11px] text-zinc-400">
                  Prefere continuar usando Typeform, Tally ou Google Forms (via n8n/Zapier)? Envie um POST para esta URL. O sistema faz o vínculo automático pelo número de WhatsApp (8 ou 9 dígitos BR).
                </p>
                <div className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2">
                  <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-sky-400">
                    {webhookUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopy(webhookUrl, 'wh')}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md bg-zinc-800 px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-zinc-700"
                  >
                    {copiedKey === 'wh' ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                    {copiedKey === 'wh' ? 'Copiado' : 'Copiar'}
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-zinc-800 bg-[#111114] p-4 space-y-2.5">
                <p className="text-xs font-semibold text-zinc-100">Segredo do Webhook (opcional)</p>
                <p className="text-[11px] text-zinc-400">
                  Se preenchido, o webhook exigirá o header <code className="font-mono text-zinc-300">x-webhook-secret</code> ou o parâmetro <code className="font-mono text-zinc-300">?secret=</code> com este valor.
                </p>
                <input
                  type="text"
                  value={config.webhookSecret || ''}
                  onChange={(e) => setConfig({ ...config, webhookSecret: e.target.value })}
                  placeholder="Ex: meu-segredo-123 (deixe vazio para aceitar sem token)"
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-600"
                />
              </div>

              <div className="rounded-xl border border-zinc-800 bg-[#111114] p-4 space-y-2">
                <p className="text-xs font-semibold text-zinc-100">Exemplo de JSON aceito</p>
                <pre className="overflow-x-auto rounded-lg border border-zinc-800 bg-zinc-950 p-3 font-mono text-[11px] text-zinc-300">
{`{
  "name": "Maria Silva",
  "whatsapp": "(11) 99876-5432",
  "email": "maria@exemplo.com",
  "answers": {
    "momento": "Já faturo acima de R$ 20k/mês",
    "desafio": "Escalar com anúncios e grupo"
  }
}`}
                </pre>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Status + Slug */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-800 bg-[#111114] px-4 py-3 text-xs">
                  <div>
                    <p className="font-semibold text-zinc-100">Pesquisa ativa</p>
                    <p className="text-[10.5px] text-zinc-500">Aberta para respostas nos grupos</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={config.enabled}
                    onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
                    className="h-4 w-4 accent-emerald-500"
                  />
                </label>

                <div className="rounded-xl border border-zinc-800 bg-[#111114] px-3.5 py-2.5">
                  <label className="mb-1 block text-[10.5px] font-medium text-zinc-400">
                    Link público da pesquisa
                  </label>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[11px] text-zinc-500">/p/</span>
                    <input
                      type="text"
                      value={surveySlug}
                      onChange={(e) =>
                        setSurveySlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))
                      }
                      className="min-w-0 flex-1 bg-transparent font-mono text-xs text-emerald-400 focus:outline-none"
                    />
                    {publicUrl && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleCopy(publicUrl, 'pub')}
                          className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                          title="Copiar link"
                        >
                          {copiedKey === 'pub' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                        </button>
                        <a
                          href={publicUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                          title="Abrir formulário"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Copy */}
              <div className="space-y-3 rounded-xl border border-zinc-800 bg-[#111114] p-4">
                <p className="text-xs font-semibold text-zinc-100">Apresentação &amp; Página de Obrigado</p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] text-zinc-400">Título</label>
                    <input
                      type="text"
                      value={config.title}
                      onChange={(e) => setConfig({ ...config, title: e.target.value })}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] text-zinc-400">Subtítulo</label>
                    <textarea
                      rows={2}
                      value={config.subtitle}
                      onChange={(e) => setConfig({ ...config, subtitle: e.target.value })}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-zinc-400">Texto do botão</label>
                    <input
                      type="text"
                      value={config.buttonText}
                      onChange={(e) => setConfig({ ...config, buttonText: e.target.value })}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-zinc-400">
                      Link de redirecionamento final (opcional)
                    </label>
                    <input
                      type="url"
                      value={config.redirectUrl || ''}
                      onChange={(e) => setConfig({ ...config, redirectUrl: e.target.value })}
                      placeholder="https://..."
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] text-zinc-400">Título da página de obrigado</label>
                    <input
                      type="text"
                      value={config.thankYouTitle}
                      onChange={(e) => setConfig({ ...config, thankYouTitle: e.target.value })}
                      placeholder="Resposta confirmada!"
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] text-zinc-400">Mensagem de obrigado</label>
                    <textarea
                      rows={2}
                      value={config.thankYouMessage}
                      onChange={(e) => setConfig({ ...config, thankYouMessage: e.target.value })}
                      placeholder="Obrigado por responder! Fique atento(a) ao grupo no WhatsApp."
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"
                    />
                  </div>
                </div>
              </div>

              {/* Scoring thresholds */}
              <div className="rounded-xl border border-zinc-800 bg-[#111114] p-4 space-y-3">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                  <Flame className="h-3.5 w-3.5 text-emerald-400" />
                  Régua de Temperatura (Lead Score)
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] text-emerald-400">
                      Lead Quente a partir de (pts)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={config.hotThreshold}
                      onChange={(e) => setConfig({ ...config, hotThreshold: Number(e.target.value) })}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs tabular-nums text-zinc-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-amber-400">
                      Lead Morno a partir de (pts)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={config.warmThreshold}
                      onChange={(e) => setConfig({ ...config, warmThreshold: Number(e.target.value) })}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs tabular-nums text-zinc-100"
                    />
                  </div>
                </div>
              </div>

              {/* Questions builder */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-zinc-100">
                    Perguntas ({config.questions.length})
                  </p>
                  <button
                    type="button"
                    onClick={addQuestion}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Nova pergunta
                  </button>
                </div>

                {config.questions.map((q, qIdx) => (
                  <div
                    key={q.id}
                    className="space-y-3 rounded-xl border border-zinc-800 bg-[#111114] p-4"
                  >
                    <div className="flex items-start gap-2">
                      <div className="flex shrink-0 flex-col gap-0.5 pt-0.5">
                        <button
                          type="button"
                          disabled={qIdx === 0}
                          onClick={() => moveQuestion(qIdx, -1)}
                          title="Mover para cima"
                          className="rounded border border-zinc-800 p-0.5 text-zinc-400 hover:bg-zinc-800 disabled:opacity-30"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={qIdx === config.questions.length - 1}
                          onClick={() => moveQuestion(qIdx, 1)}
                          title="Mover para baixo"
                          className="rounded border border-zinc-800 p-0.5 text-zinc-400 hover:bg-zinc-800 disabled:opacity-30"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                      </div>
                      <input
                        type="text"
                        value={q.label}
                        onChange={(e) => updateQuestion(qIdx, { label: e.target.value })}
                        className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-100"
                      />
                      <ObsidianSelect
                        compact
                        ariaLabel="Tipo da pergunta"
                        value={q.type}
                        onChange={(val) => {
                          const nextType = val as SurveyQuestion['type'];
                          updateQuestion(qIdx, {
                            type: nextType,
                            options:
                              nextType === 'single_choice' && (!q.options || q.options.length === 0)
                                ? [
                                    { id: `${q.id}_1`, label: 'Opção 1', points: 20 },
                                    { id: `${q.id}_2`, label: 'Opção 2', points: 5 },
                                  ]
                                : q.options,
                          });
                        }}
                        options={[
                          { value: 'single_choice', label: 'Escolha única' },
                          { value: 'short_text', label: 'Texto curto' },
                          { value: 'long_text', label: 'Texto longo' },
                        ]}
                        className="w-36 shrink-0"
                      />
                      <button
                        type="button"
                        onClick={() => removeQuestion(qIdx)}
                        className="rounded-lg border border-zinc-800 p-1.5 text-zinc-500 hover:border-rose-500/30 hover:text-rose-400"
                        title="Remover pergunta"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 pl-7">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-zinc-300">
                        <input
                          type="checkbox"
                          checked={q.required}
                          onChange={(e) => updateQuestion(qIdx, { required: e.target.checked })}
                          className="h-3.5 w-3.5 accent-emerald-500"
                        />
                        Obrigatória
                      </label>
                      {q.type !== 'single_choice' && (
                        <input
                          type="text"
                          value={q.placeholder || ''}
                          onChange={(e) => updateQuestion(qIdx, { placeholder: e.target.value })}
                          placeholder="Texto de ajuda (placeholder)"
                          className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-[11px] text-zinc-200 placeholder:text-zinc-600"
                        />
                      )}
                    </div>

                    {q.type === 'single_choice' && (
                      <div className="space-y-2 pl-7">
                        <div className="grid grid-cols-12 gap-2 px-1 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                          <span className="col-span-6">Opção</span>
                          <span className="col-span-2">Pontos</span>
                          <span className="col-span-3">Tag automática</span>
                          <span className="col-span-1" />
                        </div>
                        {(q.options || []).map((opt, oIdx) => (
                          <div key={opt.id} className="grid grid-cols-12 items-center gap-2">
                            <input
                              type="text"
                              value={opt.label}
                              onChange={(e) =>
                                updateQuestion(qIdx, {
                                  options: (q.options || []).map((o, i) =>
                                    i === oIdx ? { ...o, label: e.target.value } : o,
                                  ),
                                })
                              }
                              placeholder="Texto da opção"
                              className="col-span-6 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-[11px] text-zinc-100"
                            />
                            <input
                              type="number"
                              value={opt.points}
                              onChange={(e) =>
                                updateQuestion(qIdx, {
                                  options: (q.options || []).map((o, i) =>
                                    i === oIdx ? { ...o, points: Number(e.target.value) } : o,
                                  ),
                                })
                              }
                              title="Pontos no Lead Score"
                              className="col-span-2 rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-[11px] tabular-nums text-emerald-400"
                            />
                            <input
                              type="text"
                              value={opt.tag || ''}
                              onChange={(e) =>
                                updateQuestion(qIdx, {
                                  options: (q.options || []).map((o, i) =>
                                    i === oIdx ? { ...o, tag: e.target.value } : o,
                                  ),
                                })
                              }
                              placeholder="Tag auto"
                              className="col-span-3 rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-[11px] text-zinc-300 placeholder:text-zinc-600"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                updateQuestion(qIdx, {
                                  options: (q.options || []).filter((_, i) => i !== oIdx),
                                })
                              }
                              className="col-span-1 flex justify-center text-zinc-500 hover:text-rose-400"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() =>
                            updateQuestion(qIdx, {
                              options: [
                                ...(q.options || []),
                                { id: `${q.id}_${Date.now()}`, label: 'Nova opção', points: 10 },
                              ],
                            })
                          }
                          className="text-[11px] font-medium text-sky-400 hover:underline"
                        >
                          + Adicionar opção
                        </button>
                      </div>
                    )}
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
            Cancelar
          </button>
          <button
            type="button"
            disabled={saving || !config}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Salvando...' : 'Salvar Pesquisa'}
          </button>
        </div>
      </div>
    </div>
  );
}
