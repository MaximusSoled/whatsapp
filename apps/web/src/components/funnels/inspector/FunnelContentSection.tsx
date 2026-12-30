'use client';

import type { MutableRefObject } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Clock,
  FileText,
  Image as ImageIcon,
  Link2,
  MessageSquare,
  Mic,
  Plus,
  QrCode,
  Square,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
import { ObsidianSelect } from '@/components/ui/ObsidianSelect';
import { VariablePicker } from '../VariablePicker';
import type { ContentStepItem, CustomNodeData } from '../FunnelNodeCard';

interface FunnelContentSectionProps {
  data: CustomNodeData;
  uploadingStepId: string | null;
  recordingStepId: string | null;
  textareaRefs: MutableRefObject<Record<string, HTMLTextAreaElement | null>>;
  insertAtCursor: (
    el: HTMLTextAreaElement | null | undefined,
    current: string,
    token: string,
  ) => string;
  onUpdateData: (key: string, value: unknown) => void;
  onMoveStep: (idx: number, dir: -1 | 1) => void;
  onAddStep: (kind: ContentStepItem['kind']) => void;
  onUpdateStep: (stepId: string, patch: Partial<ContentStepItem>) => void;
  onRemoveStep: (stepId: string) => void;
  onUploadFile: (stepId: string | '__root__', file: File) => Promise<void>;
  onToggleRecordAudio: (stepId: string | '__root__') => Promise<void>;
}

export function FunnelContentSection({
  data,
  uploadingStepId,
  recordingStepId,
  textareaRefs,
  insertAtCursor,
  onUpdateData,
  onMoveStep,
  onAddStep,
  onUpdateStep,
  onRemoveStep,
  onUploadFile,
  onToggleRecordAudio,
}: FunnelContentSectionProps) {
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
                  onClick={() => onMoveStep(idx, -1)}
                  title="Mover para cima"
                  className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-30"
                >
                  <ArrowUp className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  disabled={idx === items.length - 1}
                  onClick={() => onMoveStep(idx, 1)}
                  title="Mover para baixo"
                  className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-30"
                >
                  <ArrowDown className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveStep(item.id)}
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
                  onChange={(e) => onUpdateStep(item.id, { text: e.target.value })}
                  placeholder="{Oi|Olá} {{primeiro_nome}}..."
                  className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-2 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
                />
                <VariablePicker
                  onInsert={(tok) =>
                    onUpdateStep(item.id, {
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
                    onUpdateStep(item.id, {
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
                  onChange={(e) => onUpdateStep(item.id, { label: e.target.value })}
                  placeholder="Rótulo (ex.: form-diagnostico, pagina-oferta)"
                  className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100"
                />
                <input
                  type="url"
                  value={item.url || ''}
                  onChange={(e) => onUpdateStep(item.id, { url: e.target.value })}
                  placeholder="https://destino.com/..."
                  className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100"
                />
                <input
                  type="text"
                  value={item.text || ''}
                  onChange={(e) => onUpdateStep(item.id, { text: e.target.value })}
                  placeholder="Texto antes do link (opcional)"
                  className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100"
                />
                <p className="text-[10px] text-zinc-500">
                  Cada lead recebe uma URL única que registra clique, data e aciona o gatilho
                  &ldquo;Clicou no Link&rdquo;.
                </p>
              </div>
            )}

            {item.kind === 'pix' && (
              <div className="space-y-2 text-xs">
                <ObsidianSelect
                  compact
                  ariaLabel="Tipo da chave PIX"
                  value={item.pixKeyType || 'email'}
                  onChange={(val) =>
                    onUpdateStep(item.id, {
                      pixKeyType: val as ContentStepItem['pixKeyType'],
                    })
                  }
                  options={[
                    { value: 'email', label: 'E-mail' },
                    { value: 'cpf', label: 'CPF' },
                    { value: 'cnpj', label: 'CNPJ' },
                    { value: 'phone', label: 'Telefone / Celular' },
                    { value: 'random', label: 'Chave Aleatória' },
                    { value: 'copia_cola', label: 'PIX Copia e Cola (dinâmico)' },
                  ]}
                />
                <input
                  type="text"
                  value={item.pixKey || ''}
                  onChange={(e) => onUpdateStep(item.id, { pixKey: e.target.value })}
                  placeholder="Chave PIX ou {{pix_copia_cola}}"
                  className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 font-mono text-[11px] text-zinc-100"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    value={item.pixName || ''}
                    onChange={(e) => onUpdateStep(item.id, { pixName: e.target.value })}
                    placeholder="Recebedor"
                    className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100"
                  />
                  <input
                    type="text"
                    value={item.pixAmount || ''}
                    onChange={(e) => onUpdateStep(item.id, { pixAmount: e.target.value })}
                    placeholder="Valor (ex.: R$ 297)"
                    className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100"
                  />
                </div>
                <input
                  type="text"
                  value={item.text || ''}
                  onChange={(e) => onUpdateStep(item.id, { text: e.target.value })}
                  placeholder="Introdução (opcional)"
                  className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100"
                />
                <p className="text-[10px] text-zinc-500">
                  Envia 2 mensagens compatíveis com iOS/Android/Web: resumo + chave isolada para
                  copiar em 1 toque.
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
                        if (file) void onUploadFile(item.id, file);
                        e.target.value = '';
                      }}
                    />
                  </label>

                  {item.kind === 'ptt' && (
                    <button
                      type="button"
                      onClick={() => void onToggleRecordAudio(item.id)}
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
                      onChange={(e) => onUpdateStep(item.id, { text: e.target.value })}
                      placeholder="Legenda opcional..."
                      className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2.5 py-1.5 text-xs text-zinc-100"
                    />
                    <VariablePicker
                      compact
                      onInsert={(tok) =>
                        onUpdateStep(item.id, { text: `${item.text || ''}${tok}` })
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
            onClick={() => onAddStep(kind)}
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
            <ObsidianSelect
              compact
              ariaLabel="Formato das opções"
              value={String(data.buttonMode || 'poll')}
              onChange={(val) => onUpdateData('buttonMode', val)}
              options={[
                { value: 'poll', label: 'Enquete Nativa (mais estável)' },
                { value: 'text_menu', label: 'Menu Numerado (1, 2, 3)' },
                { value: 'native_buttons', label: 'Botões Nativos' },
              ]}
            />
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
}
