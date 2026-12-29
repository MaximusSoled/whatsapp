'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Plus,
  Trash2,
  Mic,
  Image as ImageIcon,
  Video,
  FileText,
  Clock,
  Upload,
  Square,
  MessageSquare,
  Link2,
  QrCode,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { MediaUploadField } from '@/components/campaigns/MediaUploadField';
import { ObsidianSelect } from '@/components/ui/ObsidianSelect';
import { TagPicker } from '@/components/tags/TagPicker';
import {
  CRM_ACTION_OPTIONS,
  CRM_STAGES,
  formatDurationPtBr,
  inferTagNodeVariant,
  LEGACY_TAG_ACTION_OPTIONS,
  TAG_ACTION_TYPES,
  TAG_PRESETS,
  TEMPERATURE_OPTIONS,
} from './funnel-catalog';
import { VariablePicker } from './VariablePicker';
import type { ContentStepItem, CustomNodeData } from './FunnelNodeCard';

function insertAtCursor(
  el: HTMLTextAreaElement | null | undefined,
  current: string,
  token: string,
): string {
  if (!el || typeof el.selectionStart !== 'number') {
    return `${current}${token}`;
  }
  const start = el.selectionStart;
  const end = el.selectionEnd ?? start;
  const next = `${current.slice(0, start)}${token}${current.slice(end)}`;
  requestAnimationFrame(() => {
    try {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    } catch {
      // ignore focus error
    }
  });
  return next;
}

interface FunnelBlockInspectorProps {
  nodeId: string;
  data: CustomNodeData;
  campaigns: Array<{ id: string; name: string }>;
  funnelsList: Array<{ id: string; name: string; folder: string }>;
  currentFunnelId: string;
  onUpdateData: (key: string, value: unknown) => void;
  onNotify: (msg: string) => void;
}

interface ConditionRuleItem {
  field: string;
  operator: string;
  value?: string;
}

interface CrmActionItem {
  type: string;
  key?: string;
  value?: string;
}

function resolveMimeExtension(mimeType: string): string {
  const low = mimeType.toLowerCase();
  if (low.includes('ogg')) return 'ogg';
  if (low.includes('mp4') || low.includes('m4a')) return 'm4a';
  if (low.includes('mpeg') || low.includes('mp3')) return 'mp3';
  if (low.includes('wav')) return 'wav';
  return 'webm';
}

function getCleanMimeType(raw: string): string {
  return (raw || 'audio/webm').split(';')[0].trim().toLowerCase();
}

export function FunnelBlockInspector({
  nodeId,
  data,
  campaigns,
  funnelsList,
  currentFunnelId,
  onUpdateData,
  onNotify,
}: FunnelBlockInspectorProps) {
  const [uploadingStepId, setUploadingStepId] = useState<string | null>(null);
  const [recordingStepId, setRecordingStepId] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const textareaRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});

  useEffect(() => {
    return () => {
      const rec = mediaRecorderRef.current;
      if (rec && rec.state !== 'inactive') {
        try {
          rec.stop();
        } catch {
          // ignore stop errors on unmount
        }
      }
      rec?.stream?.getTracks().forEach((t) => t.stop());
      mediaRecorderRef.current = null;
    };
  }, []);
  const [delayUnit, setDelayUnit] = useState<'s' | 'm' | 'h' | 'd'>(() => {
    const secs = Number(data.seconds || 300);
    if (secs >= 86400 && secs % 86400 === 0) return 'd';
    if (secs >= 3600 && secs % 3600 === 0) return 'h';
    if (secs >= 60 && secs % 60 === 0) return 'm';
    return 's';
  });

  const unitMultiplier = delayUnit === 'd' ? 86400 : delayUnit === 'h' ? 3600 : delayUnit === 'm' ? 60 : 1;
  const displayDelayValue = Math.max(
    1,
    Math.round(Number(data.seconds || 60) / unitMultiplier),
  );

  function moveContentStep(idx: number, dir: -1 | 1) {
    const currentItems = Array.isArray(data.items) ? [...data.items] : [];
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= currentItems.length) return;
    [currentItems[idx], currentItems[nextIdx]] = [currentItems[nextIdx], currentItems[idx]];
    onUpdateData('items', currentItems);
  }

  function addContentStep(kind: ContentStepItem['kind']) {
    const currentItems = Array.isArray(data.items) ? data.items : [];
    const newItem: ContentStepItem = {
      id: `step_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      kind,
      ...(kind === 'text' ? { text: 'Nova mensagem...' } : {}),
      ...(kind === 'delay' ? { seconds: 3 } : {}),
      ...(kind === 'ptt' || kind === 'image' || kind === 'video' || kind === 'file'
        ? { fileUrl: '', fileName: '' }
        : {}),
    };
    onUpdateData('items', [...currentItems, newItem]);
  }

  function updateContentStep(stepId: string, patch: Partial<ContentStepItem>) {
    const currentItems = Array.isArray(data.items) ? data.items : [];
    onUpdateData(
      'items',
      currentItems.map((it) => (it.id === stepId ? { ...it, ...patch } : it)),
    );
  }

  function removeContentStep(stepId: string) {
    const currentItems = Array.isArray(data.items) ? data.items : [];
    onUpdateData(
      'items',
      currentItems.filter((it) => it.id !== stepId),
    );
  }

  async function handleFileUpload(stepId: string | '__root__', file: File) {
    setUploadingStepId(stepId);
    try {
      const dataBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Falha ao ler arquivo'));
        reader.readAsDataURL(file);
      });

      const uploaded = await apiFetch<{ url: string; filename: string }>('/api/uploads', {
        method: 'POST',
        body: JSON.stringify({
          filename: file.name,
          mimeType: file.type,
          dataBase64,
        }),
      });

      if (stepId === '__root__') {
        onUpdateData('fileUrl', uploaded.url);
        onUpdateData('fileName', uploaded.filename);
      } else {
        updateContentStep(stepId, {
          fileUrl: uploaded.url,
          fileName: uploaded.filename,
        });
      }
      onNotify('Anexo enviado!');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao enviar anexo.');
    } finally {
      setUploadingStepId(null);
    }
  }

  async function toggleRecordAudio(stepId: string | '__root__') {
    if (recordingStepId === stepId && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecordingStepId(null);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const preferredMime = ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find(
        (m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m),
      );
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const actualMime = getCleanMimeType(recorder.mimeType || preferredMime || 'audio/webm');
        const ext = resolveMimeExtension(actualMime);
        const blob = new Blob(chunks, { type: actualMime });

        setUploadingStepId(stepId);
        try {
          const dataBase64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });
          const res = await apiFetch<{ url: string; filename?: string }>('/api/uploads', {
            method: 'POST',
            body: JSON.stringify({
              filename: `gravacao-${Date.now()}.${ext}`,
              mimeType: actualMime,
              dataBase64,
            }),
          });
          if (stepId === '__root__') {
            onUpdateData('fileUrl', res.url);
            onUpdateData('fileName', `Áudio gravado.${ext}`);
          } else {
            updateContentStep(stepId, {
              fileUrl: res.url,
              fileName: `Áudio gravado.${ext}`,
            });
          }
          onNotify('Áudio gravado!');
        } catch (err) {
          onNotify(err instanceof Error ? err.message : 'Erro ao salvar áudio gravado.');
        } finally {
          setUploadingStepId(null);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingStepId(stepId);
    } catch {
      onNotify('Permita o microfone no navegador para gravar áudio.');
    }
  }

  return (
    <div key={nodeId} className="space-y-4">
      {/* Label */}
      <div>
        <label className="text-[11px] font-medium text-zinc-400">Nome do Bloco</label>
        <input
          type="text"
          value={data.label || ''}
          onChange={(e) => onUpdateData('label', e.target.value)}
          className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
        />
      </div>

      {/* CONTENT (Multi-step WhatsApp block) */}
      {data.nodeType === 'content' && (() => {
        const items = Array.isArray(data.items) ? data.items : [];
        const choices = Array.isArray(data.choices) ? data.choices : [];
        return (
          <div className="space-y-3">
            <div className="space-y-2">
              {items.map((item, idx) => (
                <div
                  key={item.id || idx}
                  className="space-y-2 rounded-xl border border-zinc-800 bg-[#09090b] p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] font-semibold uppercase tracking-wider text-emerald-400">
                      {item.kind === 'text'
                        ? 'Texto'
                        : item.kind === 'ptt'
                          ? 'Áudio'
                          : item.kind === 'image'
                            ? 'Imagem'
                            : item.kind === 'video'
                              ? 'Vídeo'
                              : item.kind === 'file'
                                ? 'PDF / Documento'
                                : item.kind === 'link'
                                  ? 'Link rastreado'
                                  : item.kind === 'pix'
                                    ? 'Chave PIX (2 msgs)'
                                    : 'Pausa (digitando)'}
                    </span>
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveContentStep(idx, -1)}
                        title="Mover para cima"
                        className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-30"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === items.length - 1}
                        onClick={() => moveContentStep(idx, 1)}
                        title="Mover para baixo"
                        className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-30"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeContentStep(item.id)}
                        className="rounded p-1 text-zinc-500 hover:bg-rose-500/10 hover:text-rose-400"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  {item.kind === 'text' && (
                    <div>
                      <textarea
                        ref={(el) => {
                          textareaRefs.current[item.id] = el;
                        }}
                        rows={3}
                        value={item.text || ''}
                        onChange={(e) => updateContentStep(item.id, { text: e.target.value })}
                        placeholder="{Oi|Olá} {{primeiro_nome}}..."
                        className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-2 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
                      />
                      <VariablePicker
                        onInsert={(tok) =>
                          updateContentStep(item.id, {
                            text: insertAtCursor(textareaRefs.current[item.id], item.text || '', tok),
                          })
                        }
                      />
                    </div>
                  )}

                  {item.kind === 'delay' && (
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-zinc-400">Digitando por</span>
                      <input
                        type="number"
                        min={1}
                        max={15}
                        value={item.seconds || 3}
                        onChange={(e) =>
                          updateContentStep(item.id, {
                            seconds: Math.max(1, Math.min(15, Number(e.target.value) || 3)),
                          })
                        }
                        className="w-16 rounded-lg border border-zinc-800 bg-[#111113] px-2 py-1 text-center text-xs text-zinc-100"
                      />
                      <span className="text-zinc-400">segundos</span>
                    </div>
                  )}

                  {item.kind === 'link' && (
                    <div className="space-y-2 text-xs">
                      <input
                        type="text"
                        value={item.label || ''}
                        onChange={(e) => updateContentStep(item.id, { label: e.target.value })}
                        placeholder="Rótulo (ex.: form-diagnostico, pagina-oferta)"
                        className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100"
                      />
                      <input
                        type="url"
                        value={item.url || ''}
                        onChange={(e) => updateContentStep(item.id, { url: e.target.value })}
                        placeholder="https://destino.com/..."
                        className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100"
                      />
                      <input
                        type="text"
                        value={item.text || ''}
                        onChange={(e) => updateContentStep(item.id, { text: e.target.value })}
                        placeholder="Texto antes do link (opcional)"
                        className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100"
                      />
                      <p className="text-[10px] text-zinc-500">
                        Cada lead recebe uma URL única que registra clique, data e aciona o gatilho &ldquo;Clicou no Link&rdquo;.
                      </p>
                    </div>
                  )}

                  {item.kind === 'pix' && (
                    <div className="space-y-2 text-xs">
                      <select
                        value={item.pixKeyType || 'email'}
                        onChange={(e) =>
                          updateContentStep(item.id, {
                            pixKeyType: e.target.value as ContentStepItem['pixKeyType'],
                          })
                        }
                        className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100"
                      >
                        <option value="email">E-mail</option>
                        <option value="cpf">CPF</option>
                        <option value="cnpj">CNPJ</option>
                        <option value="phone">Telefone / Celular</option>
                        <option value="random">Chave Aleatória</option>
                        <option value="copia_cola">PIX Copia e Cola (dinâmico)</option>
                      </select>
                      <input
                        type="text"
                        value={item.pixKey || ''}
                        onChange={(e) => updateContentStep(item.id, { pixKey: e.target.value })}
                        placeholder="Chave PIX ou {{pix_copia_cola}}"
                        className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 font-mono text-[11px] text-zinc-100"
                      />
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          value={item.pixName || ''}
                          onChange={(e) => updateContentStep(item.id, { pixName: e.target.value })}
                          placeholder="Recebedor"
                          className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100"
                        />
                        <input
                          type="text"
                          value={item.pixAmount || ''}
                          onChange={(e) => updateContentStep(item.id, { pixAmount: e.target.value })}
                          placeholder="Valor (ex.: R$ 297)"
                          className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100"
                        />
                      </div>
                      <input
                        type="text"
                        value={item.text || ''}
                        onChange={(e) => updateContentStep(item.id, { text: e.target.value })}
                        placeholder="Introdução (opcional)"
                        className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100"
                      />
                      <p className="text-[10px] text-zinc-500">
                        Envia 2 mensagens compatíveis com iOS/Android/Web: resumo + chave isolada para copiar em 1 toque.
                      </p>
                    </div>
                  )}

                  {(item.kind === 'ptt' ||
                    item.kind === 'image' ||
                    item.kind === 'video' ||
                    item.kind === 'file') && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap gap-1.5">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700">
                          <Upload className="h-3 w-3" />
                          {uploadingStepId === item.id ? 'Enviando...' : 'Enviar arquivo'}
                          <input
                            type="file"
                            className="hidden"
                            accept={
                              item.kind === 'image'
                                ? 'image/*'
                                : item.kind === 'video'
                                  ? 'video/*'
                                  : item.kind === 'ptt'
                                    ? 'audio/*'
                                    : '.pdf'
                            }
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) void handleFileUpload(item.id, file);
                              e.target.value = '';
                            }}
                          />
                        </label>

                        {item.kind === 'ptt' && (
                          <button
                            type="button"
                            onClick={() => void toggleRecordAudio(item.id)}
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium ${
                              recordingStepId === item.id
                                ? 'border-rose-500/50 bg-rose-500/20 text-rose-300'
                                : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                            }`}
                          >
                            {recordingStepId === item.id ? (
                              <>
                                <Square className="h-3 w-3 fill-current" /> Parar
                              </>
                            ) : (
                              <>
                                <Mic className="h-3 w-3" /> Gravar áudio
                              </>
                            )}
                          </button>
                        )}
                      </div>

                      {item.fileUrl && (
                        <p className="truncate font-mono text-[10px] text-emerald-400">
                          Anexo: {item.fileName || item.fileUrl}
                        </p>
                      )}

                      {item.kind === 'image' || item.kind === 'video' || item.kind === 'file' ? (
                        <div>
                          <input
                            type="text"
                            value={item.text || ''}
                            onChange={(e) => updateContentStep(item.id, { text: e.target.value })}
                            placeholder="Legenda opcional..."
                            className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100"
                          />
                          <VariablePicker
                            compact
                            onInsert={(tok) =>
                              updateContentStep(item.id, { text: `${item.text || ''}${tok}` })
                            }
                          />
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Add Step Buttons */}
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { kind: 'text', label: 'Texto', icon: MessageSquare },
                  { kind: 'ptt', label: 'Áudio', icon: Mic },
                  { kind: 'image', label: 'Imagem', icon: ImageIcon },
                  { kind: 'video', label: 'Vídeo', icon: Video },
                  { kind: 'file', label: 'PDF', icon: FileText },
                  { kind: 'link', label: 'Link', icon: Link2 },
                  { kind: 'pix', label: 'PIX', icon: QrCode },
                  { kind: 'delay', label: 'Pausa', icon: Clock },
                ] as const
              ).map(({ kind, label, icon: Icon }) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => addContentStep(kind)}
                  className="flex items-center justify-center gap-1 rounded-lg border border-dashed border-zinc-700 bg-[#09090b] py-1.5 text-[10.5px] font-medium text-zinc-300 hover:border-emerald-500/40 hover:text-emerald-300"
                >
                  <Icon className="h-3 w-3" /> {label}
                </button>
              ))}
            </div>

            {/* Optional Interactive Choices */}
            <div className="space-y-2 rounded-xl border border-zinc-800 bg-[#09090b] p-3">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-medium text-zinc-300">
                  Botões / Enquete (opcional)
                </label>
                <button
                  type="button"
                  onClick={() => onUpdateData('choices', [...choices, `Opção ${choices.length + 1}`])}
                  className="inline-flex items-center gap-0.5 text-[10.5px] font-medium text-emerald-400 hover:underline"
                >
                  <Plus className="h-3 w-3" /> Adicionar
                </button>
              </div>
              {choices.length > 0 && (
                <>
                  <input
                    type="text"
                    value={String(data.choicePrompt || '')}
                    onChange={(e) => onUpdateData('choicePrompt', e.target.value)}
                    placeholder="Pergunta dos botões..."
                    className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100"
                  />
                  {choices.map((ch, i) => (
                    <div key={i} className="flex gap-1.5">
                      <input
                        type="text"
                        value={ch}
                        onChange={(e) => {
                          const next = [...choices];
                          next[i] = e.target.value;
                          onUpdateData('choices', next);
                        }}
                        className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1 text-xs text-zinc-100"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateData(
                            'choices',
                            choices.filter((_, idx) => idx !== i),
                          )
                        }
                        className="rounded px-1.5 text-zinc-500 hover:text-rose-400"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                  <select
                    value={String(data.buttonMode || 'poll')}
                    onChange={(e) => onUpdateData('buttonMode', e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2 py-1.5 text-[11px] text-zinc-200"
                  >
                    <option value="poll">Enquete Nativa (mais estável)</option>
                    <option value="text_menu">Menu Numerado (1, 2, 3)</option>
                    <option value="native_buttons">Botões Nativos</option>
                  </select>
                </>
              )}

              <label className="flex items-center gap-2 pt-1 text-xs text-zinc-300">
                <input
                  type="checkbox"
                  checked={Boolean(data.waitForReply)}
                  onChange={(e) => onUpdateData('waitForReply', e.target.checked)}
                  className="accent-emerald-500"
                />
                Aguardar resposta antes de avançar
              </label>

              {Boolean(data.waitForReply || choices.length > 0) && (
                <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                  <span>Timeout:</span>
                  <input
                    type="number"
                    min={1}
                    value={Math.max(1, Math.round(Number(data.timeoutSeconds || 7200) / 60))}
                    onChange={(e) =>
                      onUpdateData('timeoutSeconds', Math.max(60, (Number(e.target.value) || 60) * 60))
                    }
                    className="w-16 rounded border border-zinc-800 bg-[#111113] px-2 py-1 text-center text-zinc-100"
                  />
                  <span>min</span>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* SIMPLE MESSAGE */}
      {data.nodeType === 'message' && (
        <div className="space-y-3">
          <div>
            <label className="text-[11px] font-medium text-zinc-400">Mensagem</label>
            <textarea
              rows={5}
              value={data.text || ''}
              onChange={(e) => onUpdateData('text', e.target.value)}
              placeholder="{Oi|Olá} {{primeiro_nome}}! Seu pedido de {{produto}}..."
              className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
            />
            <VariablePicker
              onInsert={(tok) => onUpdateData('text', `${data.text || ''}${tok}`)}
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-zinc-300">
            <input
              type="checkbox"
              checked={Boolean(data.waitForReply)}
              onChange={(e) => onUpdateData('waitForReply', e.target.checked)}
              className="accent-emerald-500"
            />
            Aguardar resposta do lead após enviar
          </label>
          {Boolean(data.waitForReply) && (
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <span>Sem resposta em</span>
              <input
                type="number"
                min={1}
                value={Math.max(1, Math.round(Number(data.timeoutSeconds || 7200) / 60))}
                onChange={(e) =>
                  onUpdateData('timeoutSeconds', Math.max(60, (Number(e.target.value) || 60) * 60))
                }
                className="w-16 rounded-lg border border-zinc-800 bg-[#09090b] px-2 py-1 text-center text-zinc-100"
              />
              <span>minutos</span>
            </div>
          )}
        </div>
      )}

      {/* LEGACY STANDALONE AUDIO */}
      {data.nodeType === 'audio' && (
        <div className="space-y-3 rounded-xl border border-zinc-800 bg-[#09090b] p-3">
          <p className="text-[11px] text-zinc-400">Envie um áudio ou grave direto pelo microfone:</p>
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-700">
              <Upload className="h-3.5 w-3.5" />
              {uploadingStepId === '__root__' ? 'Enviando...' : 'Subir Áudio'}
              <input
                type="file"
                className="hidden"
                accept="audio/*"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleFileUpload('__root__', file);
                  e.target.value = '';
                }}
              />
            </label>
            <button
              type="button"
              onClick={() => void toggleRecordAudio('__root__')}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs ${
                recordingStepId === '__root__'
                  ? 'border-rose-500/50 bg-rose-500/20 text-rose-300'
                  : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              }`}
            >
              {recordingStepId === '__root__' ? (
                <>
                  <Square className="h-3.5 w-3.5 fill-current" /> Parar
                </>
              ) : (
                <>
                  <Mic className="h-3.5 w-3.5" /> Gravar
                </>
              )}
            </button>
          </div>
          {data.fileUrl && (
            <p className="truncate font-mono text-[10px] text-emerald-400">
              {data.fileName || data.fileUrl}
            </p>
          )}
        </div>
      )}

      {/* MENU / POLL / BUTTONS */}
      {data.nodeType === 'menu' && (() => {
        const choices = Array.isArray(data.choices) ? data.choices : [];
        return (
          <div className="space-y-3">
            <div>
              <label className="text-[11px] font-medium text-zinc-400">Pergunta / Texto</label>
              <textarea
                ref={(el) => {
                  textareaRefs.current['__menu_text'] = el;
                }}
                rows={3}
                value={data.text || ''}
                onChange={(e) => onUpdateData('text', e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100"
              />
              <VariablePicker
                compact
                onInsert={(tok) =>
                  onUpdateData(
                    'text',
                    insertAtCursor(textareaRefs.current['__menu_text'], data.text || '', tok),
                  )
                }
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-medium text-zinc-400">Opções</label>
                <button
                  type="button"
                  onClick={() => onUpdateData('choices', [...choices, `Opção ${choices.length + 1}`])}
                  className="text-[11px] font-medium text-emerald-400 hover:underline"
                >
                  + Opção
                </button>
              </div>
              {choices.map((ch, idx) => (
                <div key={idx} className="flex gap-1.5">
                  <input
                    value={ch}
                    onChange={(e) => {
                      const next = [...choices];
                      next[idx] = e.target.value;
                      onUpdateData('choices', next);
                    }}
                    className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-[#09090b] px-2.5 py-1.5 text-xs text-zinc-100"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateData(
                        'choices',
                        choices.filter((_, i) => i !== idx),
                      )
                    }
                    className="rounded px-2 text-zinc-500 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label className="text-[11px] font-medium text-zinc-400">Formato no WhatsApp</label>
                <select
                  value={String(data.buttonMode || 'poll')}
                  onChange={(e) => onUpdateData('buttonMode', e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#09090b] px-2.5 py-2 text-xs text-zinc-100"
                >
                  <option value="poll">Enquete Nativa (Recomendado)</option>
                  <option value="text_menu">Menu Numerado (1, 2, 3)</option>
                  <option value="native_buttons">Botões Nativos</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-medium text-zinc-400">
                  Tempo sem resposta (min)
                </label>
                <input
                  type="number"
                  min={1}
                  value={Math.max(1, Math.round(Number(data.timeoutSeconds || 7200) / 60))}
                  onChange={(e) =>
                    onUpdateData('timeoutSeconds', Math.max(60, (Number(e.target.value) || 60) * 60))
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#09090b] px-2.5 py-2 text-xs tabular-nums text-zinc-100"
                />
              </div>
            </div>
          </div>
        );
      })()}

      {/* SMART DELAY (Friendly unit selector + weekend skip) */}
      {data.nodeType === 'delay' && (
        <div className="space-y-3">
          <div className="space-y-2 rounded-xl border border-zinc-800 bg-[#09090b] p-3">
            <label className="text-[11px] font-medium text-zinc-400">Tempo de espera</label>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min={1}
                value={displayDelayValue}
                onChange={(e) => {
                  const num = Math.max(1, Number(e.target.value) || 1);
                  onUpdateData('seconds', num * unitMultiplier);
                }}
                className="rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs text-zinc-100"
              />
              <select
                value={delayUnit}
                onChange={(e) => {
                  const nextUnit = e.target.value as 's' | 'm' | 'h' | 'd';
                  const nextMult =
                    nextUnit === 'd' ? 86400 : nextUnit === 'h' ? 3600 : nextUnit === 'm' ? 60 : 1;
                  setDelayUnit(nextUnit);
                  onUpdateData('seconds', displayDelayValue * nextMult);
                }}
                className="rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-2 text-xs text-zinc-100"
              >
                <option value="s">Segundos</option>
                <option value="m">Minutos</option>
                <option value="h">Horas</option>
                <option value="d">Dias</option>
              </select>
            </div>

            <div className="flex flex-wrap gap-1.5 pt-1">
              {[
                { label: '5 min', s: 300, u: 'm' as const },
                { label: '1 hora', s: 3600, u: 'h' as const },
                { label: '24 horas', s: 86400, u: 'd' as const },
                { label: '3 dias', s: 3 * 86400, u: 'd' as const },
                { label: '7 dias', s: 7 * 86400, u: 'd' as const },
                { label: '14 dias', s: 14 * 86400, u: 'd' as const },
                { label: '30 dias', s: 30 * 86400, u: 'd' as const },
                { label: '60 dias', s: 60 * 86400, u: 'd' as const },
                { label: '90 dias', s: 90 * 86400, u: 'd' as const },
                { label: '180 dias', s: 180 * 86400, u: 'd' as const },
                { label: '365 dias', s: 365 * 86400, u: 'd' as const },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setDelayUnit(preset.u);
                    onUpdateData('seconds', preset.s);
                  }}
                  className="rounded border border-zinc-800 bg-[#111113] px-2 py-0.5 text-[10px] text-amber-300 hover:border-amber-500/40"
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <p className="text-[10.5px] text-zinc-500">
              Total: <span className="text-zinc-300">{formatDurationPtBr(Number(data.seconds || 60))}</span>
            </p>
          </div>

          <div className="space-y-2 rounded-xl border border-zinc-800 bg-[#09090b] p-3">
            <label className="text-[11px] font-medium text-zinc-400">
              Janela de envio (Horário de Brasília)
            </label>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="text-[10px] text-zinc-500">Das (hora)</span>
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={data.windowStartHour ?? 8}
                  onChange={(e) => onUpdateData('windowStartHour', Number(e.target.value))}
                  className="mt-0.5 w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100"
                />
              </div>
              <div>
                <span className="text-[10px] text-zinc-500">Até (hora)</span>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={data.windowEndHour ?? 21}
                  onChange={(e) => onUpdateData('windowEndHour', Number(e.target.value))}
                  className="mt-0.5 w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 pt-1 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={Boolean(data.skipWeekends)}
                onChange={(e) => onUpdateData('skipWeekends', e.target.checked)}
                className="accent-emerald-500"
              />
              Não disparar em sábados e domingos
            </label>
          </div>
        </div>
      )}

      {/* WAIT REPLY */}
      {data.nodeType === 'wait_reply' && (
        <div className="space-y-3 rounded-xl border border-zinc-800 bg-[#09090b] p-3">
          <div>
            <label className="text-[11px] font-medium text-zinc-400">
              Timeout sem resposta (minutos)
            </label>
            <input
              type="number"
              min={1}
              value={Math.max(1, Math.round(Number(data.timeoutSeconds || 7200) / 60))}
              onChange={(e) =>
                onUpdateData('timeoutSeconds', Math.max(60, (Number(e.target.value) || 60) * 60))
              }
              className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs text-zinc-100"
            />
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {[
                { label: '2h', s: 7200 },
                { label: '24h', s: 86400 },
                { label: '48h', s: 172800 },
                { label: '72h', s: 259200 },
                { label: '7 dias', s: 604800 },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => onUpdateData('timeoutSeconds', p.s)}
                  className="rounded border border-zinc-800 bg-[#111113] px-2 py-0.5 text-[10px] text-amber-300 hover:border-amber-500/40"
                >
                  {p.label}
                </button>
              ))}
              <span className="ml-auto text-[10px] text-zinc-500">
                {formatDurationPtBr(Number(data.timeoutSeconds || 7200))}
              </span>
            </div>
          </div>
          <div>
            <label className="text-[11px] font-medium text-zinc-400">
              Onde salvar a resposta do lead?
            </label>
            {(() => {
              const rawSave = String(data.saveToField || '');
              const saveMode =
                rawSave === ''
                  ? 'none'
                  : rawSave === 'name'
                    ? 'name'
                    : rawSave === 'email'
                      ? 'email'
                      : 'custom';
              const customKey = rawSave.replace(/^customFields\./, '');
              return (
                <div className="mt-1 space-y-2">
                  <select
                    value={saveMode}
                    onChange={(e) => {
                      const mode = e.target.value;
                      if (mode === 'none') onUpdateData('saveToField', '');
                      else if (mode === 'name') onUpdateData('saveToField', 'name');
                      else if (mode === 'email') onUpdateData('saveToField', 'email');
                      else onUpdateData('saveToField', `customFields.${customKey || 'cidade'}`);
                    }}
                    className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs text-zinc-100"
                  >
                    <option value="none">Não salvar em campo específico</option>
                    <option value="name">Salvar como Nome do Lead</option>
                    <option value="email">Salvar como E-mail do Lead</option>
                    <option value="custom">Salvar em campo personalizado...</option>
                  </select>
                  {saveMode === 'custom' && (
                    <input
                      type="text"
                      value={customKey}
                      onChange={(e) =>
                        onUpdateData(
                          'saveToField',
                          `customFields.${e.target.value.replace(/[^a-zA-Z0-9_]/g, '')}`,
                        )
                      }
                      placeholder="Ex: cidade, profissao, objetivo"
                      className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-3 py-1.5 text-xs text-zinc-100"
                    />
                  )}
                </div>
              );
            })()}
          </div>
          <div>
            <label className="text-[11px] font-medium text-zinc-400">Validação da resposta</label>
            <select
              value={String(data.validationType || 'text')}
              onChange={(e) => onUpdateData('validationType', e.target.value)}
              className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-2 text-xs text-zinc-100"
            >
              <option value="text">Qualquer texto</option>
              <option value="email">E-mail válido</option>
              <option value="number">Número</option>
              <option value="cpf">CPF (11 dígitos)</option>
              <option value="date">Data (DD/MM/AAAA)</option>
            </select>
          </div>
          {String(data.validationType || 'text') !== 'text' && (
            <>
              <div>
                <label className="text-[11px] font-medium text-zinc-400">
                  Tentativas máximas
                </label>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={Number(data.maxRetries || 3)}
                  onChange={(e) => onUpdateData('maxRetries', Number(e.target.value) || 3)}
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-3 py-1.5 text-xs text-zinc-100"
                />
              </div>
              <div>
                <label className="text-[11px] font-medium text-zinc-400">
                  Mensagem se inválido
                </label>
                <input
                  type="text"
                  value={String(data.errorMessage || '')}
                  onChange={(e) => onUpdateData('errorMessage', e.target.value)}
                  placeholder="Resposta inválida. Tente novamente:"
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-3 py-1.5 text-xs text-zinc-100"
                />
              </div>
            </>
          )}
        </div>
      )}

      {/* CONDITION (Rich Purchase / CRM / Reply Rules) */}
      {data.nodeType === 'condition' && (() => {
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
              <select
                value={String(data.combinator || 'AND')}
                onChange={(e) => onUpdateData('combinator', e.target.value)}
                className="rounded-lg border border-zinc-800 bg-[#09090b] px-2.5 py-1 text-[11px] text-zinc-100"
              >
                <option value="AND">TODAS (E)</option>
                <option value="OR">QUALQUER (OU)</option>
              </select>
            </div>

            {rules.map((r, idx) => {
              const isBooleanOp = r.operator === 'is_true' || r.operator === 'is_false' || r.operator === 'filled' || r.operator === 'not_filled';
              return (
                <div
                  key={idx}
                  className="space-y-2 rounded-xl border border-zinc-800 bg-[#09090b] p-2.5"
                >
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
                      { group: 'Pesquisa & Pontuação', value: 'lead_temperature', label: 'Temperatura (Quente/Morno/Frio)' },
                      { group: 'Pesquisa & Pontuação', value: 'survey_completed', label: 'Respondeu Pesquisa?' },
                      { group: 'Compras & Pagamentos', value: 'is_buyer', label: 'Já é Comprador?' },
                      { group: 'Compras & Pagamentos', value: 'ltv_reais', label: 'Valor Total Comprado (R$)' },
                      { group: 'Compras & Pagamentos', value: 'produto', label: 'Último Produto' },
                      { group: 'Compras & Pagamentos', value: 'plataforma', label: 'Plataforma (Hotmart/Kiwify...)' },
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
                    <select
                      value={r.operator}
                      onChange={(e) => {
                        const next = [...rules];
                        next[idx] = { ...r, operator: e.target.value };
                        updateRules(next);
                      }}
                      className="rounded-lg border border-zinc-800 bg-[#111113] px-2 py-1.5 text-[11px] text-zinc-100"
                    >
                      {r.field === 'tag' ? (
                        <>
                          <option value="has">Tem a tag</option>
                          <option value="not_has">Não tem a tag</option>
                        </>
                      ) : r.field === 'is_buyer' ? (
                        <>
                          <option value="is_true">Sim, já comprou</option>
                          <option value="is_false">Não comprou ainda</option>
                        </>
                      ) : r.field === 'survey_completed' ? (
                        <>
                          <option value="is_true">Sim, respondeu</option>
                          <option value="is_false">Ainda não respondeu</option>
                        </>
                      ) : r.field === 'replied_ever' ? (
                        <>
                          <option value="is_true">Sim, já respondeu</option>
                          <option value="is_false">Nunca respondeu</option>
                        </>
                      ) : r.field === 'lead_temperature' ? (
                        <>
                          <option value="equals">É igual a</option>
                          <option value="not_equals">Diferente de</option>
                        </>
                      ) : r.field === 'ltv_reais' || r.field === 'lead_score' ? (
                        <>
                          <option value="gte">Maior ou igual a</option>
                          <option value="gt">Maior que</option>
                          <option value="lt">Menor que</option>
                          <option value="equals">Igual a</option>
                        </>
                      ) : r.field === 'business_hours' ? (
                        <>
                          <option value="in_hours">Dentro do horário</option>
                          <option value="out_hours">Fora do horário</option>
                        </>
                      ) : (
                        <>
                          <option value="contains">Contém</option>
                          <option value="not_contains">Não contém</option>
                          <option value="equals">É igual a</option>
                          <option value="not_equals">Diferente de</option>
                          <option value="starts_with">Começa com</option>
                          <option value="filled">Preenchido</option>
                          <option value="not_filled">Vazio</option>
                        </>
                      )}
                    </select>

                    {!isBooleanOp &&
                      (r.field === 'lead_temperature' ? (
                        <select
                          value={r.value || 'hot'}
                          onChange={(e) => {
                            const next = [...rules];
                            next[idx] = { ...r, value: e.target.value };
                            updateRules(next);
                          }}
                          className="rounded-lg border border-zinc-800 bg-[#111113] px-2 py-1.5 text-[11px] text-zinc-100"
                        >
                          <option value="hot">Quente</option>
                          <option value="warm">Morno</option>
                          <option value="cold">Frio</option>
                        </select>
                      ) : r.field === 'crm_stage' ? (
                        <select
                          value={r.value || 'buyer'}
                          onChange={(e) => {
                            const next = [...rules];
                            next[idx] = { ...r, value: e.target.value };
                            updateRules(next);
                          }}
                          className="rounded-lg border border-zinc-800 bg-[#111113] px-2 py-1.5 text-[11px] text-zinc-100"
                        >
                          {CRM_STAGES.map((st) => (
                            <option key={st.id} value={st.id}>
                              {st.label}
                            </option>
                          ))}
                        </select>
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
                                  : r.value.split(',').map((s) => s.trim()).filter(Boolean);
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
      })()}

      {/* RANDOMIZER */}
      {data.nodeType === 'randomizer' && (
        <div className="space-y-3 rounded-xl border border-zinc-800 bg-[#09090b] p-3">
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-400">Caminho A</span>
            <span className="font-mono font-semibold text-cyan-400">
              {Number(data.splitPercent ?? 50)}%
            </span>
          </div>
          <input
            type="range"
            min={10}
            max={90}
            step={5}
            value={Number(data.splitPercent ?? 50)}
            onChange={(e) => onUpdateData('splitPercent', Number(e.target.value))}
            className="w-full accent-cyan-400"
          />
          <p className="text-[11px] text-zinc-500">
            Caminho B receberá {100 - Number(data.splitPercent ?? 50)}% dos leads.
          </p>
        </div>
      )}

      {/* ETIQUETAS & AÇÕES CRM (nodeType === 'tag' with visual variant separation) */}
      {data.nodeType === 'tag' && (() => {
        const actions: CrmActionItem[] = Array.isArray(data.actions)
          ? (data.actions as CrmActionItem[])
          : [{ type: 'add_tag', value: String(data.tag || '') }];
        const variant = inferTagNodeVariant(data);
        const isTagsVariant = variant === 'tags';
        const isTagOp = (t: string) =>
          (TAG_ACTION_TYPES as readonly string[]).includes(t);
        const stageLabelById = new Map<string, string>(
          CRM_STAGES.map((st) => [st.id, st.label]),
        );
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
                      Ação CRM legada preservada neste bloco ({op.type === 'set_stage' ? (stageLabelById.get(op.value || '') || op.value || 'etapa') : op.type}).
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
                  isTagsVariant
                    ? { type: 'add_tag', value: '' }
                    : { type: 'set_stage', value: 'qualified' },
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
      })()}

      {/* SUBFUNNEL (Real dropdown of funnels) */}
      {data.nodeType === 'subfunnel' && (
        <div className="space-y-2 rounded-xl border border-zinc-800 bg-[#09090b] p-3">
          <label className="text-[11px] font-medium text-zinc-400">Funil de Destino</label>
          <select
            value={data.targetFunnelId || ''}
            onChange={(e) => {
              const target = funnelsList.find((f) => f.id === e.target.value);
              onUpdateData('targetFunnelId', e.target.value);
              onUpdateData('targetFunnelName', target?.name || '');
            }}
            className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs text-zinc-100"
          >
            <option value="">Selecione um funil...</option>
            {funnelsList
              .filter((f) => f.id !== currentFunnelId)
              .map((f) => (
                <option key={f.id} value={f.id}>
                  {f.folder} / {f.name}
                </option>
              ))}
          </select>
          <p className="text-[10px] text-zinc-500">
            Ao chegar neste bloco, a execução atual é concluída e o lead entra imediatamente no funil selecionado.
          </p>
        </div>
      )}

      {/* WEBHOOK */}
      {data.nodeType === 'webhook' && (
        <div className="space-y-3 rounded-xl border border-zinc-800 bg-[#09090b] p-3">
          <div>
            <label className="text-[11px] font-medium text-zinc-400">
              Nome do evento (opcional)
            </label>
            <input
              type="text"
              value={String(data.webhookEvent || '')}
              onChange={(e) => onUpdateData('webhookEvent', e.target.value)}
              placeholder="Ex: pix_enviado, lead_qualificado, reativacao_180d"
              className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs text-zinc-100"
            />
          </div>
          <div>
            <label className="text-[11px] font-medium text-zinc-400">URL de destino (HTTPS)</label>
            <input
              type="url"
              value={data.webhookUrl || ''}
              onChange={(e) => onUpdateData('webhookUrl', e.target.value)}
              placeholder="https://n8n.seudominio.com/webhook/..."
              className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs text-zinc-100"
            />
            <p className="mt-1 text-[10px] text-zinc-500">
              Envia os dados do lead e da última compra para outro sistema (n8n, Make ou Zapier).
            </p>
          </div>
          <details className="rounded-lg border border-zinc-800/80 bg-[#111113] px-3 py-2 text-[11px]">
            <summary className="cursor-pointer select-none font-medium text-zinc-400 hover:text-zinc-200">
              Opções avançadas &amp; formato dos dados
            </summary>
            <div className="mt-2.5 space-y-2.5">
              <div>
                <label className="text-[10.5px] text-zinc-400">
                  Header Authorization (opcional)
                </label>
                <input
                  type="text"
                  value={String(data.authHeader || '')}
                  onChange={(e) => onUpdateData('authHeader', e.target.value)}
                  placeholder="Bearer SEU_TOKEN"
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100"
                />
              </div>
              <pre className="overflow-x-auto rounded-lg border border-zinc-800 bg-zinc-950 p-2 text-[10px] text-zinc-400">
{`{
  "funnelId": "...",
  "contact": { "phone", "name", "email", "ltvCents", "tags", "customFields" },
  "purchase": { "plataforma", "produto", "valor", "codigo_pedido" }
}`}
              </pre>
            </div>
          </details>
        </div>
      )}

      {/* GROUP ACTION (Supports @todos via official Evolution v2 mentionsEveryOne: true) */}
      {data.nodeType === 'group_action' && (
        <div className="space-y-3 rounded-xl border border-zinc-800 bg-[#09090b] p-3">
          <div>
            <label className="text-[11px] font-medium text-zinc-400">Campanha</label>
            <select
              value={data.campaignId || ''}
              onChange={(e) => onUpdateData('campaignId', e.target.value || undefined)}
              className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs text-zinc-100"
            >
              <option value="">Selecione uma campanha...</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[11px] font-medium text-zinc-400">Ação nos Grupos</label>
            <select
              value={data.groupAction || 'send_message'}
              onChange={(e) => onUpdateData('groupAction', e.target.value)}
              className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs text-zinc-100"
            >
              <option value="send_message">Enviar Mensagem nos Grupos</option>
              <option value="open_group">Abrir Grupos (Todos Falam)</option>
              <option value="close_group">Fechar Grupos (Só Admins)</option>
              <option value="remove_lead">Remover Lead dos Grupos</option>
            </select>
          </div>
          {(data.groupAction || 'send_message') === 'send_message' && (
            <div className="space-y-3">
              <div>
                <label className="text-[11px] font-medium text-zinc-400">Mensagem no Grupo</label>
                <textarea
                  ref={(el) => {
                    textareaRefs.current['__group_action_text'] = el;
                  }}
                  rows={4}
                  value={data.text || ''}
                  onChange={(e) => onUpdateData('text', e.target.value)}
                  placeholder="Aviso de abertura de carrinho..."
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs text-zinc-100"
                />
                <VariablePicker
                  onInsert={(tok) =>
                    onUpdateData(
                      'text',
                      insertAtCursor(
                        textareaRefs.current['__group_action_text'],
                        data.text || '',
                        tok,
                      ),
                    )
                  }
                />
              </div>

              <div className="space-y-2 border-t border-zinc-800/80 pt-2.5">
                <label className="block text-[11px] font-medium text-zinc-400">
                  Mídia anexa (opcional)
                </label>
                <select
                  value={String(data.mediaType || 'image')}
                  onChange={(e) => onUpdateData('mediaType', e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100"
                >
                  <option value="image">Imagem</option>
                  <option value="video">Vídeo</option>
                  <option value="ptt">Áudio</option>
                  <option value="document">Documento (PDF)</option>
                </select>
                <MediaUploadField
                  kind={
                    data.mediaType === 'video' ||
                    data.mediaType === 'ptt' ||
                    data.mediaType === 'audio' ||
                    data.mediaType === 'document'
                      ? data.mediaType
                      : 'image'
                  }
                  label="Arquivo ou URL"
                  value={String(data.fileUrl || '')}
                  onChange={(url) => onUpdateData('fileUrl', url)}
                />
              </div>

              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs text-zinc-200">
                <input
                  type="checkbox"
                  checked={Boolean(data.mentionAll)}
                  onChange={(e) => onUpdateData('mentionAll', e.target.checked)}
                  className="accent-emerald-500"
                />
                <span>
                  Marcar todos do grupo (<strong className="text-emerald-400">@todos</strong>)
                </span>
              </label>
            </div>
          )}
          {data.groupAction === 'remove_lead' && (
            <p className="text-[10.5px] text-zinc-500">
              Remove o telefone deste lead de todos os grupos da campanha (ex.: após compra aprovada).
            </p>
          )}
        </div>
      )}

      {/* END FLOW */}
      {data.nodeType === 'end' && (
        <div className="space-y-3 rounded-xl border border-rose-500/25 bg-rose-500/5 p-3">
          <p className="text-[11px] leading-relaxed text-rose-200/90">
            Quando o lead chegar neste bloco, a execução deste fluxo é{' '}
            <strong className="font-semibold text-rose-300">encerrada imediatamente</strong>.
          </p>
          <div>
            <label className="text-[11px] font-medium text-zinc-400">
              Motivo / observação interna (opcional)
            </label>
            <textarea
              rows={3}
              value={String(data.text || '')}
              onChange={(e) => onUpdateData('text', e.target.value)}
              placeholder="Ex.: Lead já comprou, desqualificado, fim da sequência..."
              className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-2 text-xs text-zinc-100 focus:border-rose-500/60 focus:outline-none"
            />
          </div>
        </div>
      )}
    </div>
  );
}
