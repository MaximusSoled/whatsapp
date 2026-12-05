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
    iconColor: string;
    Icon: React.ComponentType<{ className?: string }>;
  }
> = {
  start: { title: 'Início', iconColor: 'text-emerald-400', Icon: Zap },
  content: { title: 'Grupo de Mensagens', iconColor: 'text-sky-400', Icon: MessageSquare },
  message: { title: 'Mensagem', iconColor: 'text-sky-400', Icon: MessageSquare },
  audio: { title: 'Áudio', iconColor: 'text-purple-400', Icon: Mic },
  menu: { title: 'Botões / Escolha', iconColor: 'text-orange-400', Icon: ListChecks },
  delay: { title: 'Esperar', iconColor: 'text-amber-400', Icon: Clock },
  wait_reply: { title: 'Aguardar Resposta', iconColor: 'text-orange-400', Icon: Hourglass },
  condition: { title: 'Condição', iconColor: 'text-indigo-400', Icon: GitBranch },
  randomizer: { title: 'Teste A/B', iconColor: 'text-fuchsia-400', Icon: Shuffle },
  tag: { title: 'Definir Tag', iconColor: 'text-teal-400', Icon: Tag },
  subfunnel: { title: 'Pular para Fluxo', iconColor: 'text-cyan-400', Icon: Link2 },
  webhook: { title: 'HTTP Webhook', iconColor: 'text-pink-400', Icon: Globe },
};

/**
 * Typebot-inspired GroupNode + Stacked BlockNodesList
 */
export function FunnelNodeCard({ data, selected }: NodeProps) {
  const nodeData = data as CustomNodeData;
  const meta = NODE_META[nodeData.nodeType] || NODE_META.content;
  const HeaderIcon = meta.Icon;
  const items = Array.isArray(nodeData.items) ? nodeData.items : [];
  const menuChoices = Array.isArray(nodeData.choices) ? nodeData.choices : [];

  // Compact Start pill like Typebot
  if (nodeData.nodeType === 'start') {
    return (
      <div
        className={`group relative flex items-center gap-2.5 rounded-xl border bg-[#18181b] px-4 py-3 text-zinc-100 transition-all ${
          selected
            ? 'border-orange-500/90 shadow-[0_0_0_1px_rgba(249,115,22,0.5),0_12px_30px_rgba(0,0,0,0.6)]'
            : 'border-white/[0.1] shadow-[0_8px_24px_rgba(0,0,0,0.45)] hover:border-white/[0.2]'
        }`}
      >
        <div className="flex h-6 w-6 items-center justify-center rounded-md bg-emerald-500/15 text-emerald-400">
          <Zap className="h-3.5 w-3.5" />
        </div>
        <span className="text-[13px] font-medium text-zinc-100">
          {nodeData.label || 'Start'}
        </span>
        <Handle
          type="source"
          position={Position.Right}
          className="!-right-[7px] !h-3.5 !w-3.5 !rounded-full !border-2 !border-[#18181b] !bg-orange-400 transition-transform group-hover:scale-110"
        />
      </div>
    );
  }

  return (
    <div
      className={`group relative w-[296px] select-none rounded-xl border bg-[#18181b] px-3.5 pt-3 pb-3.5 text-zinc-100 transition-all duration-150 ${
        selected
          ? 'border-orange-500/90 shadow-[0_0_0_1px_rgba(249,115,22,0.5),0_16px_40px_rgba(0,0,0,0.65)]'
          : 'border-white/[0.1] shadow-[0_8px_24px_rgba(0,0,0,0.45)] hover:border-white/[0.2]'
      }`}
    >
      {/* Left Target Endpoint (Typebot style) */}
      <Handle
        type="target"
        position={Position.Left}
        className="!-left-[7px] !top-6 !h-3.5 !w-3.5 !rounded-full !border-2 !border-[#18181b] !bg-zinc-400 transition-transform group-hover:scale-110"
      />

      {/* Group Header */}
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <HeaderIcon className={`h-4 w-4 shrink-0 ${meta.iconColor}`} />
          <span className="truncate text-[13px] font-medium tracking-tight text-zinc-100">
            {nodeData.label || meta.title}
          </span>
        </div>
        {nodeData.nodeType === 'content' && items.length > 0 && (
          <span className="text-[10px] font-medium text-zinc-500">
            {items.length} {items.length === 1 ? 'bloco' : 'blocos'}
          </span>
        )}
      </div>

      {/* Stacked BlockNodesList (Typebot elevated #232329 cards) */}
      <div className="space-y-2">
        {nodeData.nodeType === 'content' && items.length > 0 ? (
          items.map((item, idx) => (
            <div
              key={item.id || idx}
              className="flex items-start gap-2.5 rounded-lg border border-white/[0.08] bg-[#232329] p-2.5 text-xs transition hover:border-orange-500/50"
            >
              {item.kind === 'text' && (
                <>
                  <MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" />
                  <p className="line-clamp-3 flex-1 text-[11.5px] leading-relaxed text-zinc-300">
                    {item.text || 'Clique para escrever...'}
                  </p>
                </>
              )}

              {item.kind === 'image' && (
                <div className="w-full space-y-1.5">
                  <div className="flex items-center gap-2 text-[11px] text-sky-400">
                    <ImageIcon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate font-medium">
                      {item.fileName || (item.fileUrl ? 'Imagem anexada' : 'Anexar imagem')}
                    </span>
                  </div>
                  {item.fileUrl && (
                    <img
                      src={item.fileUrl}
                      alt={item.fileName || 'Anexo'}
                      className="h-24 w-full rounded-md border border-white/[0.06] object-cover"
                    />
                  )}
                  {item.text && (
                    <p className="truncate text-[10.5px] text-zinc-400">{item.text}</p>
                  )}
                </div>
              )}

              {item.kind === 'ptt' && (
                <>
                  <Mic className="mt-0.5 h-3.5 w-3.5 shrink-0 text-purple-400" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11.5px] font-medium text-zinc-200">
                      {item.fileName || 'Áudio PTT (gravado)'}
                    </p>
                    <p className="text-[10px] text-zinc-500">
                      {item.fileUrl ? 'Arquivo pronto para envio' : 'Clique para anexar áudio'}
                    </p>
                  </div>
                </>
              )}

              {item.kind === 'video' && (
                <>
                  <Video className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11.5px] font-medium text-zinc-200">
                      {item.fileName || 'Vídeo'}
                    </p>
                    <p className="text-[10px] text-zinc-500">
                      {item.fileUrl ? 'Vídeo anexado' : 'Clique para anexar vídeo'}
                    </p>
                  </div>
                </>
              )}

              {item.kind === 'file' && (
                <>
                  <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11.5px] font-medium text-zinc-200">
                      {item.fileName || 'Documento / PDF'}
                    </p>
                    <p className="text-[10px] text-zinc-500">
                      {item.fileUrl ? 'Arquivo anexado' : 'Clique para anexar arquivo'}
                    </p>
                  </div>
                </>
              )}

              {item.kind === 'delay' && (
                <>
                  <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <span className="text-[11.5px] text-zinc-300">
                    Digitando por <strong className="text-amber-300">{item.seconds || 3}s</strong>
                  </span>
                </>
              )}
            </div>
          ))
        ) : (
          <>
            {nodeData.text && (
              <div className="flex items-start gap-2.5 rounded-lg border border-white/[0.08] bg-[#232329] p-2.5">
                <MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" />
                <p className="line-clamp-3 text-[11.5px] leading-relaxed text-zinc-300">
                  {nodeData.text}
                </p>
              </div>
            )}

            {nodeData.nodeType === 'delay' && (
              <div className="flex items-center justify-between rounded-lg border border-white/[0.08] bg-[#232329] p-2.5 text-[11.5px]">
                <span className="text-zinc-400">Aguardar</span>
                <span className="font-medium text-amber-400">
                  {(nodeData.seconds || 60) >= 60
                    ? `${Math.round((nodeData.seconds || 60) / 60)} min`
                    : `${nodeData.seconds || 60}s`}
                  {nodeData.windowStartHour !== undefined && nodeData.windowEndHour !== undefined
                    ? ` (${nodeData.windowStartHour}h–${nodeData.windowEndHour}h)`
                    : ''}
                </span>
              </div>
            )}

            {nodeData.nodeType === 'wait_reply' && (
              <div className="rounded-lg border border-white/[0.08] bg-[#232329] p-2.5 text-[11.5px] text-zinc-300">
                Timeout: <strong className="text-orange-400">{Math.round((nodeData.timeoutSeconds || 7200) / 60)} min</strong>
              </div>
            )}

            {nodeData.nodeType === 'condition' && (
              <div className="rounded-lg border border-white/[0.08] bg-[#232329] p-2.5 text-[11.5px] text-zinc-300">
                Se contiver <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 font-mono text-indigo-300">{nodeData.expectedReply || 'sim'}</span>
              </div>
            )}

            {nodeData.nodeType === 'randomizer' && (
              <div className="rounded-lg border border-white/[0.08] bg-[#232329] p-2.5 text-[11.5px] text-zinc-300">
                Split <span className="font-medium text-fuchsia-300">{nodeData.splitPercent ?? 50}% / {100 - (nodeData.splitPercent ?? 50)}%</span>
              </div>
            )}

            {nodeData.nodeType === 'tag' && (
              <div className="rounded-lg border border-white/[0.08] bg-[#232329] p-2.5 font-mono text-[11px] text-teal-300">
                +{nodeData.tag || 'lead-quente'}
              </div>
            )}

            {nodeData.nodeType === 'subfunnel' && (
              <div className="rounded-lg border border-white/[0.06] bg-[#111113] p-2.5 text-[11.5px] text-cyan-300">
                Ir para: <span className="font-mono">{nodeData.targetFunnelId?.slice(0, 8) || 'Selecionar'}</span>
              </div>
            )}

            {nodeData.nodeType === 'webhook' && (
              <div className="truncate rounded-lg border border-white/[0.08] bg-[#232329] p-2.5 font-mono text-[10.5px] text-zinc-400">
                POST {nodeData.webhookUrl || 'https://...'}
              </div>
            )}
          </>
        )}

        {/* Branch Items inside Group (Typebot style) */}
        {nodeData.nodeType === 'condition' && (
          <div className="space-y-1 pt-1">
            <div className="relative flex items-center justify-between rounded-lg border border-white/[0.06] bg-[#111113] px-2.5 py-1.5 text-[11px] text-emerald-400">
              <span className="flex items-center gap-1.5"><CheckCircle2 className="h-3 w-3" /> Sim</span>
              <Handle type="source" id="true" position={Position.Right} className="!-right-[19px] !h-3 !w-3 !rounded-full !border-2 !border-[#18181b] !bg-emerald-400" />
            </div>
            <div className="relative flex items-center justify-between rounded-lg border border-white/[0.06] bg-[#111113] px-2.5 py-1.5 text-[11px] text-rose-400">
              <span className="flex items-center gap-1.5"><XCircle className="h-3 w-3" /> Não</span>
              <Handle type="source" id="false" position={Position.Right} className="!-right-[19px] !h-3 !w-3 !rounded-full !border-2 !border-[#18181b] !bg-rose-400" />
            </div>
          </div>
        )}

        {nodeData.nodeType === 'wait_reply' && (
          <div className="space-y-1 pt-1">
            <div className="relative flex items-center justify-between rounded-lg border border-white/[0.06] bg-[#111113] px-2.5 py-1.5 text-[11px] text-emerald-400">
              <span className="flex items-center gap-1.5"><CheckCircle2 className="h-3 w-3" /> Respondeu</span>
              <Handle type="source" id="replied" position={Position.Right} className="!-right-[19px] !h-3 !w-3 !rounded-full !border-2 !border-[#18181b] !bg-emerald-400" />
            </div>
            <div className="relative flex items-center justify-between rounded-lg border border-white/[0.06] bg-[#111113] px-2.5 py-1.5 text-[11px] text-amber-400">
              <span className="flex items-center gap-1.5"><AlertCircle className="h-3 w-3" /> Timeout</span>
              <Handle type="source" id="timeout" position={Position.Right} className="!-right-[19px] !h-3 !w-3 !rounded-full !border-2 !border-[#18181b] !bg-amber-400" />
            </div>
          </div>
        )}

        {nodeData.nodeType === 'randomizer' && (
          <div className="space-y-1 pt-1">
            <div className="relative flex items-center justify-between rounded-lg border border-white/[0.06] bg-[#111113] px-2.5 py-1.5 text-[11px] text-fuchsia-300">
              <span>Caminho A ({nodeData.splitPercent ?? 50}%)</span>
              <Handle type="source" id="path_a" position={Position.Right} className="!-right-[19px] !h-3 !w-3 !rounded-full !border-2 !border-[#18181b] !bg-fuchsia-400" />
            </div>
            <div className="relative flex items-center justify-between rounded-lg border border-white/[0.06] bg-[#111113] px-2.5 py-1.5 text-[11px] text-sky-300">
              <span>Caminho B ({100 - (nodeData.splitPercent ?? 50)}%)</span>
              <Handle type="source" id="path_b" position={Position.Right} className="!-right-[19px] !h-3 !w-3 !rounded-full !border-2 !border-[#18181b] !bg-sky-400" />
            </div>
          </div>
        )}

        {nodeData.nodeType === 'menu' && menuChoices.length > 0 && (
          <div className="space-y-1 pt-1">
            {menuChoices.map((choice, i) => (
              <div
                key={i}
                className="relative flex items-center justify-between rounded-lg border border-white/[0.06] bg-[#111113] px-2.5 py-1.5 text-[11px] text-orange-300"
              >
                <span className="truncate pr-2">{choice}</span>
                <Handle
                  type="source"
                  id={`choice_${i}`}
                  position={Position.Right}
                  className="!-right-[19px] !h-3 !w-3 !rounded-full !border-2 !border-[#18181b] !bg-orange-400"
                />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Default Source Endpoint (right edge, subtle orange/zinc like Typebot) */}
      {nodeData.nodeType !== 'condition' &&
        nodeData.nodeType !== 'wait_reply' &&
        nodeData.nodeType !== 'randomizer' &&
        !(nodeData.nodeType === 'menu' && menuChoices.length > 0) && (
          <Handle
            type="source"
            position={Position.Right}
            className="!-right-[7px] !bottom-5 !top-auto !h-3.5 !w-3.5 !rounded-full !border-2 !border-[#18181b] !bg-orange-400 transition-transform group-hover:scale-110"
          />
        )}
    </div>
  );
}
