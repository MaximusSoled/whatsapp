'use client';

import { Handle, Position, type NodeProps } from '@xyflow/react';
import {
  Zap,
  MessageSquare,
  Mic,
  Image as ImageIcon,
  Video,
  FileText,
  Clock,
  Hourglass,
  GitBranch,
  Shuffle,
  Tag,
  Link2,
  Globe,
  ListChecks,
  CheckCircle2,
  XCircle,
  AlertCircle,
} from 'lucide-react';

export interface ContentStepItem {
  id: string;
  kind: 'text' | 'ptt' | 'image' | 'video' | 'file' | 'delay' | 'menu';
  text?: string;
  fileUrl?: string;
  fileName?: string;
  seconds?: number;
  choices?: string[];
}

export interface CustomNodeData extends Record<string, unknown> {
  nodeType:
    | 'start'
    | 'content'
    | 'message'
    | 'audio'
    | 'menu'
    | 'delay'
    | 'wait_reply'
    | 'condition'
    | 'randomizer'
    | 'tag'
    | 'subfunnel'
    | 'webhook';
  label: string;
  text?: string;
  fileUrl?: string;
  fileName?: string;
  seconds?: number;
  windowStartHour?: number;
  windowEndHour?: number;
  timeoutSeconds?: number;
  splitPercent?: number;
  targetFunnelId?: string;
  webhookUrl?: string;
  expectedReply?: string;
  tag?: string;
  choices?: string[];
  items?: ContentStepItem[];
}

const NODE_META: Record<
  CustomNodeData['nodeType'],
  {
    title: string;
    category: string;
    iconBgClass: string;
    Icon: React.ComponentType<{ className?: string }>;
  }
> = {
  start: {
    title: 'Bloco Inicial',
    category: 'Início',
    iconBgClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
    Icon: Zap,
  },
  content: {
    title: 'Enviar mensagem',
    category: 'WhatsApp',
    iconBgClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
    Icon: MessageSquare,
  },
  message: {
    title: 'Enviar mensagem',
    category: 'WhatsApp',
    iconBgClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
    Icon: MessageSquare,
  },
  audio: {
    title: 'Áudio PTT',
    category: 'Mídia',
    iconBgClass: 'bg-purple-500/15 text-purple-400 border-purple-500/25',
    Icon: Mic,
  },
  menu: {
    title: 'Menu / Botões',
    category: 'Interativo',
    iconBgClass: 'bg-sky-500/15 text-sky-400 border-sky-500/25',
    Icon: ListChecks,
  },
  delay: {
    title: 'Atraso inteligente',
    category: 'Tempo',
    iconBgClass: 'bg-amber-500/15 text-amber-400 border-amber-500/25',
    Icon: Clock,
  },
  wait_reply: {
    title: 'Aguardar resposta',
    category: 'Interação',
    iconBgClass: 'bg-orange-500/15 text-orange-400 border-orange-500/25',
    Icon: Hourglass,
  },
  condition: {
    title: 'Condição',
    category: 'Lógica',
    iconBgClass: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/25',
    Icon: GitBranch,
  },
  randomizer: {
    title: 'Randomizador',
    category: 'Split A/B',
    iconBgClass: 'bg-fuchsia-500/15 text-fuchsia-400 border-fuchsia-500/25',
    Icon: Shuffle,
  },
  tag: {
    title: 'Ação / Tag',
    category: 'CRM',
    iconBgClass: 'bg-teal-500/15 text-teal-400 border-teal-500/25',
    Icon: Tag,
  },
  subfunnel: {
    title: 'Conexão de fluxo',
    category: 'Fluxo',
    iconBgClass: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/25',
    Icon: Link2,
  },
  webhook: {
    title: 'Integração',
    category: 'Webhook',
    iconBgClass: 'bg-pink-500/15 text-pink-400 border-pink-500/25',
    Icon: Globe,
  },
};

function AudioWaveformPreview({ fileName }: { fileName?: string }) {
  const bars = [35, 65, 90, 50, 80, 100, 60, 40, 85, 70, 45, 95, 55, 35, 65];
  return (
    <div className="flex items-center gap-2 rounded-xl border border-purple-500/20 bg-purple-500/10 px-2.5 py-2">
      <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-purple-500/25 text-purple-300">
        <Mic className="h-3 w-3" />
      </div>
      <div className="flex flex-1 items-center gap-[2.5px]">
        {bars.map((h, i) => (
          <span
            key={i}
            className="w-[2px] rounded-full bg-purple-300/75"
            style={{ height: `${Math.max(4, Math.round(h * 0.14))}px` }}
          />
        ))}
      </div>
      <span className="max-w-[70px] truncate text-[9.5px] font-medium text-purple-300">
        {fileName || 'PTT'}
      </span>
    </div>
  );
}

export function FunnelNodeCard({ data, selected }: NodeProps) {
  const nodeData = data as CustomNodeData;
  const meta = NODE_META[nodeData.nodeType] || NODE_META.content;
  const Icon = meta.Icon;
  const items = Array.isArray(nodeData.items) ? nodeData.items : [];
  const menuChoices = Array.isArray(nodeData.choices) ? nodeData.choices : [];

  return (
    <div
      className={`group relative w-[278px] rounded-2xl border bg-[#111113] text-zinc-100 transition-all duration-150 ${
        selected
          ? 'border-emerald-500 shadow-[0_0_0_2px_rgba(16,185,129,0.22),0_14px_34px_rgba(0,0,0,0.65)]'
          : 'border-zinc-800/90 shadow-[0_10px_24px_rgba(0,0,0,0.45)] hover:border-zinc-700'
      }`}
    >
      {/* Input Handle (Top-left like BotConversa) */}
      {nodeData.nodeType !== 'start' && (
        <Handle
          type="target"
          position={Position.Left}
          className="!-left-[7px] !top-6 !h-3.5 !w-3.5 !rounded-full !border-2 !border-sky-400 !bg-[#111113]"
        />
      )}

      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-zinc-800/70 px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border ${meta.iconBgClass}`}>
            <Icon className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-[11.5px] font-semibold text-zinc-100">
              {nodeData.label || meta.title}
            </p>
            <p className="text-[9.5px] font-medium text-zinc-500">{meta.category}</p>
          </div>
        </div>
      </div>

      {/* Body */}
      <div className="space-y-2 p-3">
        {nodeData.nodeType === 'content' && items.length > 0 ? (
          <div className="space-y-1.5">
            {items.map((item, idx) => (
              <div key={item.id || idx}>
                {item.kind === 'text' && (
                  <div className="rounded-xl rounded-tl-sm border border-emerald-500/20 bg-[#0d221c] px-2.5 py-1.5 text-[11px] leading-relaxed text-zinc-200">
                    <p className="line-clamp-3">{item.text || 'Insira o seu texto...'}</p>
                  </div>
                )}

                {item.kind === 'ptt' && <AudioWaveformPreview fileName={item.fileName} />}

                {item.kind === 'image' && (
                  <div className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950">
                    {item.fileUrl ? (
                      <img
                        src={item.fileUrl}
                        alt={item.fileName || 'Anexo'}
                        className="h-24 w-full object-cover"
                      />
                    ) : (
                      <div className="flex items-center gap-2 px-2.5 py-2 text-[11px] text-sky-400">
                        <ImageIcon className="h-3.5 w-3.5 shrink-0" />
                        <span>Anexar imagem</span>
                      </div>
                    )}
                    {item.text && (
                      <p className="truncate border-t border-zinc-800/80 px-2.5 py-1 text-[10px] text-zinc-300">
                        {item.text}
                      </p>
                    )}
                  </div>
                )}

                {item.kind === 'video' && (
                  <div className="flex items-center gap-2 rounded-xl border border-sky-500/20 bg-sky-500/10 px-2.5 py-2 text-[11px] text-sky-300">
                    <Video className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{item.fileName || 'Vídeo anexado'}</span>
                  </div>
                )}

                {item.kind === 'file' && (
                  <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-[11px] text-zinc-300">
                    <FileText className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <span className="truncate">{item.fileName || 'Arquivo / PDF'}</span>
                  </div>
                )}

                {item.kind === 'delay' && (
                  <div className="flex items-center gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950 px-2.5 py-1 text-[10.5px] text-amber-300">
                    <Clock className="h-3 w-3 shrink-0" />
                    <span>Digitando por {item.seconds || 3}s...</span>
                  </div>
                )}

                {item.kind === 'menu' && (
                  <div className="space-y-1">
                    {(item.choices || []).map((c, cIdx) => (
                      <div
                        key={cIdx}
                        className="rounded-lg border border-sky-500/25 bg-sky-500/10 px-2.5 py-1 text-center text-[10.5px] font-medium text-sky-300"
                      >
                        {c}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <>
            {nodeData.text && (
              <div className="rounded-xl rounded-tl-sm border border-emerald-500/20 bg-[#0d221c] px-2.5 py-1.5 text-[11px] leading-relaxed text-zinc-200">
                <p className="line-clamp-3">{nodeData.text}</p>
              </div>
            )}

            {nodeData.nodeType === 'audio' && <AudioWaveformPreview fileName={nodeData.fileName} />}

            {nodeData.nodeType === 'delay' && (
              <div className="rounded-xl border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">Espera</span>
                  <span className="font-semibold text-amber-400">
                    {(nodeData.seconds || 60) >= 60
                      ? `${Math.round((nodeData.seconds || 60) / 60)} min`
                      : `${nodeData.seconds || 60}s`}
                  </span>
                </div>
                {nodeData.windowStartHour !== undefined && nodeData.windowEndHour !== undefined && (
                  <p className="mt-0.5 text-[9.5px] text-zinc-500">
                    Janela: {nodeData.windowStartHour}h–{nodeData.windowEndHour}h
                  </p>
                )}
              </div>
            )}

            {nodeData.nodeType === 'wait_reply' && (
              <div className="rounded-xl border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-[11px] text-zinc-300">
                Timeout:{' '}
                <span className="font-semibold text-orange-400">
                  {Math.round((nodeData.timeoutSeconds || 7200) / 60)} min
                </span>
              </div>
            )}

            {nodeData.nodeType === 'condition' && (
              <div className="rounded-xl border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-[11px] text-zinc-300">
                Se contiver{' '}
                <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 font-mono text-indigo-300">
                  {nodeData.expectedReply || 'sim'}
                </span>
              </div>
            )}

            {nodeData.nodeType === 'randomizer' && (
              <div className="rounded-xl border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-[11px] text-zinc-400">
                Split:{' '}
                <span className="font-semibold text-fuchsia-300">
                  {nodeData.splitPercent ?? 50}% / {100 - (nodeData.splitPercent ?? 50)}%
                </span>
              </div>
            )}

            {nodeData.nodeType === 'tag' && (
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-teal-500/25 bg-teal-500/10 px-2.5 py-1 font-mono text-[11px] text-teal-300">
                <Tag className="h-3 w-3" /> {nodeData.tag || 'lead-quente'}
              </div>
            )}

            {nodeData.nodeType === 'subfunnel' && (
              <div className="rounded-xl border border-cyan-500/20 bg-cyan-500/10 px-2.5 py-2 text-[11px] text-cyan-300">
                Fluxo: <span className="font-mono font-semibold">{nodeData.targetFunnelId?.slice(0, 8) || 'Selecionar'}</span>
              </div>
            )}

            {nodeData.nodeType === 'webhook' && (
              <div className="truncate rounded-xl border border-zinc-800 bg-zinc-950 px-2.5 py-2 font-mono text-[10px] text-zinc-400">
                POST {nodeData.webhookUrl || 'https://...'}
              </div>
            )}

            {nodeData.nodeType === 'start' && (
              <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-2.5 py-2 text-[10.5px] text-zinc-300">
                Seu fluxo começa por este bloco. Conecte-o com outros blocos.
              </div>
            )}
          </>
        )}
      </div>

      {/* Individual Output Branches (BotConversa style) */}
      {nodeData.nodeType === 'condition' ? (
        <div className="divide-y divide-zinc-800/70 border-t border-zinc-800/80 bg-zinc-950/60 rounded-b-2xl text-[11px] font-medium">
          <div className="relative flex items-center justify-between px-3 py-1.5 text-emerald-400">
            <span className="flex items-center gap-1.5"><CheckCircle2 className="h-3 w-3" /> Sim</span>
            <Handle type="source" id="true" position={Position.Right} className="!-right-[7px] !h-3.5 !w-3.5 !rounded-full !border-2 !border-emerald-400 !bg-[#111113]" />
          </div>
          <div className="relative flex items-center justify-between px-3 py-1.5 text-rose-400">
            <span className="flex items-center gap-1.5"><XCircle className="h-3 w-3" /> Não</span>
            <Handle type="source" id="false" position={Position.Right} className="!-right-[7px] !h-3.5 !w-3.5 !rounded-full !border-2 !border-rose-400 !bg-[#111113]" />
          </div>
        </div>
      ) : nodeData.nodeType === 'wait_reply' ? (
        <div className="divide-y divide-zinc-800/70 border-t border-zinc-800/80 bg-zinc-950/60 rounded-b-2xl text-[11px] font-medium">
          <div className="relative flex items-center justify-between px-3 py-1.5 text-emerald-400">
            <span className="flex items-center gap-1.5"><CheckCircle2 className="h-3 w-3" /> Respondeu</span>
            <Handle type="source" id="replied" position={Position.Right} className="!-right-[7px] !h-3.5 !w-3.5 !rounded-full !border-2 !border-emerald-400 !bg-[#111113]" />
          </div>
          <div className="relative flex items-center justify-between px-3 py-1.5 text-amber-400">
            <span className="flex items-center gap-1.5"><AlertCircle className="h-3 w-3" /> Sem resposta</span>
            <Handle type="source" id="timeout" position={Position.Right} className="!-right-[7px] !h-3.5 !w-3.5 !rounded-full !border-2 !border-amber-400 !bg-[#111113]" />
          </div>
        </div>
      ) : nodeData.nodeType === 'randomizer' ? (
        <div className="divide-y divide-zinc-800/70 border-t border-zinc-800/80 bg-zinc-950/60 rounded-b-2xl text-[11px] font-medium">
          <div className="relative flex items-center justify-between px-3 py-1.5 text-fuchsia-300">
            <span>Opção A ({nodeData.splitPercent ?? 50}%)</span>
            <Handle type="source" id="path_a" position={Position.Right} className="!-right-[7px] !h-3.5 !w-3.5 !rounded-full !border-2 !border-fuchsia-400 !bg-[#111113]" />
          </div>
          <div className="relative flex items-center justify-between px-3 py-1.5 text-sky-300">
            <span>Opção B ({100 - (nodeData.splitPercent ?? 50)}%)</span>
            <Handle type="source" id="path_b" position={Position.Right} className="!-right-[7px] !h-3.5 !w-3.5 !rounded-full !border-2 !border-sky-400 !bg-[#111113]" />
          </div>
        </div>
      ) : nodeData.nodeType === 'menu' && menuChoices.length > 0 ? (
        <div className="divide-y divide-zinc-800/70 border-t border-zinc-800/80 bg-zinc-950/60 rounded-b-2xl text-[11px] font-medium">
          {menuChoices.map((choice, i) => (
            <div key={i} className="relative flex items-center justify-between px-3 py-1.5 text-sky-300">
              <span className="truncate pr-2">{choice}</span>
              <Handle
                type="source"
                id={`choice_${i}`}
                position={Position.Right}
                className="!-right-[7px] !h-3.5 !w-3.5 !rounded-full !border-2 !border-sky-400 !bg-[#111113]"
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="relative flex items-center justify-end border-t border-zinc-800/70 bg-zinc-950/40 px-3 py-1.5 rounded-b-2xl">
          <span className="text-[10px] font-medium text-zinc-500">Próximo passo</span>
          <Handle
            type="source"
            position={Position.Right}
            className="!-right-[7px] !h-3.5 !w-3.5 !rounded-full !border-2 !border-sky-400 !bg-[#111113] transition-transform group-hover:scale-110"
          />
        </div>
      )}
    </div>
  );
}
