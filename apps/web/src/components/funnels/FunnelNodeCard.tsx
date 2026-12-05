'use client';

import { Handle, Position, type NodeProps } from '@xyflow/react';
import {
  Zap,
  MessageSquare,
  Mic,
  Image as ImageIcon,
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
  kind: 'text' | 'ptt' | 'image' | 'delay' | 'menu';
  text?: string;
  fileUrl?: string;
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
    accentClass: string;
    iconBgClass: string;
    Icon: React.ComponentType<{ className?: string }>;
  }
> = {
  start: {
    title: 'Gatilho Inicial',
    category: 'Início',
    accentClass: 'text-emerald-400',
    iconBgClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
    Icon: Zap,
  },
  content: {
    title: 'Enviar Mensagem',
    category: 'WhatsApp',
    accentClass: 'text-sky-400',
    iconBgClass: 'bg-sky-500/15 text-sky-400 border-sky-500/25',
    Icon: MessageSquare,
  },
  message: {
    title: 'Texto WhatsApp',
    category: 'WhatsApp',
    accentClass: 'text-sky-400',
    iconBgClass: 'bg-sky-500/15 text-sky-400 border-sky-500/25',
    Icon: MessageSquare,
  },
  audio: {
    title: 'Áudio Gravado (PTT)',
    category: 'Mídia',
    accentClass: 'text-purple-400',
    iconBgClass: 'bg-purple-500/15 text-purple-400 border-purple-500/25',
    Icon: Mic,
  },
  menu: {
    title: 'Menu / Botões',
    category: 'Interativo',
    accentClass: 'text-indigo-400',
    iconBgClass: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/25',
    Icon: ListChecks,
  },
  delay: {
    title: 'Espera Inteligente',
    category: 'Tempo',
    accentClass: 'text-amber-400',
    iconBgClass: 'bg-amber-500/15 text-amber-400 border-amber-500/25',
    Icon: Clock,
  },
  wait_reply: {
    title: 'Aguardar Resposta',
    category: 'Interação',
    accentClass: 'text-orange-400',
    iconBgClass: 'bg-orange-500/15 text-orange-400 border-orange-500/25',
    Icon: Hourglass,
  },
  condition: {
    title: 'Condição (Se / Senão)',
    category: 'Lógica',
    accentClass: 'text-rose-400',
    iconBgClass: 'bg-rose-500/15 text-rose-400 border-rose-500/25',
    Icon: GitBranch,
  },
  randomizer: {
    title: 'Teste A/B',
    category: 'Otimização',
    accentClass: 'text-fuchsia-400',
    iconBgClass: 'bg-fuchsia-500/15 text-fuchsia-400 border-fuchsia-500/25',
    Icon: Shuffle,
  },
  tag: {
    title: 'Aplicar Tag CRM',
    category: 'CRM',
    accentClass: 'text-teal-400',
    iconBgClass: 'bg-teal-500/15 text-teal-400 border-teal-500/25',
    Icon: Tag,
  },
  subfunnel: {
    title: 'Conectar Fluxo',
    category: 'Fluxo',
    accentClass: 'text-cyan-400',
    iconBgClass: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/25',
    Icon: Link2,
  },
  webhook: {
    title: 'Webhook HTTP',
    category: 'Integração',
    accentClass: 'text-zinc-300',
    iconBgClass: 'bg-zinc-800 text-zinc-300 border-zinc-700',
    Icon: Globe,
  },
};

function AudioWaveformPreview() {
  const bars = [35, 65, 90, 50, 80, 100, 60, 40, 85, 70, 45, 95, 55, 35, 65];
  return (
    <div className="flex items-center gap-2.5 rounded-xl border border-purple-500/20 bg-purple-500/10 px-3 py-2">
      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-purple-500/20 text-purple-300">
        <Mic className="h-3.5 w-3.5" />
      </div>
      <div className="flex flex-1 items-center gap-[3px]">
        {bars.map((h, i) => (
          <span
            key={i}
            className="w-[2.5px] rounded-full bg-purple-300/70"
            style={{ height: `${Math.max(4, Math.round(h * 0.16))}px` }}
          />
        ))}
      </div>
      <span className="text-[10px] font-medium text-purple-300">PTT</span>
    </div>
  );
}

export function FunnelNodeCard({ data, selected }: NodeProps) {
  const nodeData = data as CustomNodeData;
  const meta = NODE_META[nodeData.nodeType] || NODE_META.content;
  const Icon = meta.Icon;
  const items = Array.isArray(nodeData.items) ? nodeData.items : [];

  return (
    <div
      className={`group relative w-[292px] rounded-2xl border bg-[#111113] text-zinc-100 transition-all duration-150 ${
        selected
          ? 'border-emerald-500/80 shadow-[0_0_0_2px_rgba(16,185,129,0.22),0_16px_36px_rgba(0,0,0,0.65)]'
          : 'border-zinc-800/90 shadow-[0_12px_28px_rgba(0,0,0,0.5)] hover:border-zinc-700'
      }`}
    >
      {/* Input Handle */}
      {nodeData.nodeType !== 'start' && (
        <Handle
          type="target"
          position={Position.Left}
          className="!-left-[6px] !h-3 !w-3 !rounded-full !border-2 !border-[#111113] !bg-zinc-400 transition-transform group-hover:scale-110"
        />
      )}

      {/* Card Header */}
      <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 px-3.5 py-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${meta.iconBgClass}`}>
            <Icon className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-zinc-100">
              {nodeData.label || meta.title}
            </p>
            <p className="text-[10px] font-medium text-zinc-500">{meta.category}</p>
          </div>
        </div>
        {nodeData.nodeType === 'content' && items.length > 0 && (
          <span className="shrink-0 rounded-full border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-[10px] font-medium text-zinc-400">
            {items.length} {items.length === 1 ? 'bloco' : 'blocos'}
          </span>
        )}
      </div>

      {/* Card Body */}
      <div className="space-y-2 p-3.5">
        {nodeData.nodeType === 'content' && items.length > 0 ? (
          <div className="space-y-2">
            {items.map((item, idx) => (
              <div key={item.id || idx}>
                {item.kind === 'text' && (
                  <div className="rounded-xl rounded-tl-sm border border-emerald-500/20 bg-[#0d221c] px-3 py-2 text-[11.5px] leading-relaxed text-zinc-200">
                    <p className="line-clamp-3">{item.text || 'Clique para escrever...'}</p>
                  </div>
                )}
                {item.kind === 'ptt' && <AudioWaveformPreview />}
                {item.kind === 'image' && (
                  <div className="flex items-center gap-2.5 rounded-xl border border-sky-500/20 bg-sky-500/10 px-3 py-2 text-[11px] text-sky-300">
                    <ImageIcon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.text || 'Imagem com legenda'}</span>
                  </div>
                )}
                {item.kind === 'delay' && (
                  <div className="flex items-center gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950 px-2.5 py-1.5 text-[11px] text-amber-300/90">
                    <Clock className="h-3 w-3 shrink-0" />
                    <span>Digitando por {item.seconds || 3}s...</span>
                  </div>
                )}
                {item.kind === 'menu' && (
                  <div className="space-y-1">
                    {(item.choices || []).slice(0, 3).map((c, cIdx) => (
                      <div
                        key={cIdx}
                        className="rounded-lg border border-indigo-500/25 bg-indigo-500/10 px-2.5 py-1 text-center text-[11px] font-medium text-indigo-300"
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
              <div className="rounded-xl rounded-tl-sm border border-emerald-500/20 bg-[#0d221c] px-3 py-2 text-[11.5px] leading-relaxed text-zinc-200">
                <p className="line-clamp-3">{nodeData.text}</p>
              </div>
            )}

            {nodeData.nodeType === 'audio' && <AudioWaveformPreview />}

            {nodeData.nodeType === 'delay' && (
              <div className="space-y-1.5 rounded-xl border border-zinc-800 bg-zinc-950 p-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-400">Tempo de espera</span>
                  <span className="font-semibold text-amber-400">
                    {(nodeData.seconds || 60) >= 60
                      ? `${Math.round((nodeData.seconds || 60) / 60)} min`
                      : `${nodeData.seconds || 60}s`}
                  </span>
                </div>
                {nodeData.windowStartHour !== undefined && nodeData.windowEndHour !== undefined && (
                  <p className="text-[10px] text-zinc-500">
                    Janela comercial: {nodeData.windowStartHour}h00 às {nodeData.windowEndHour}h00
                  </p>
                )}
              </div>
            )}

            {nodeData.nodeType === 'wait_reply' && (
              <div className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-[11px] text-zinc-300">
                Aguarda resposta por até{' '}
                <span className="font-semibold text-orange-400">
                  {Math.round((nodeData.timeoutSeconds || 7200) / 60)} min
                </span>
              </div>
            )}

            {nodeData.nodeType === 'condition' && (
              <div className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-[11px] text-zinc-300">
                Se mensagem contiver{' '}
                <span className="rounded bg-rose-500/15 px-1.5 py-0.5 font-mono text-rose-300">
                  {nodeData.expectedReply || 'sim'}
                </span>
              </div>
            )}

            {nodeData.nodeType === 'randomizer' && (
              <div className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-[11px] text-zinc-400">
                Divisão de tráfego{' '}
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
              <div className="rounded-xl border border-cyan-500/20 bg-cyan-500/10 px-3 py-2 text-[11px] text-cyan-300">
                Redirecionar para fluxo:{' '}
                <span className="font-mono font-semibold">
                  {nodeData.targetFunnelId ? nodeData.targetFunnelId.slice(0, 8) : 'Selecionar'}
                </span>
              </div>
            )}

            {nodeData.nodeType === 'webhook' && (
              <div className="truncate rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-[10.5px] text-zinc-400">
                POST {nodeData.webhookUrl || 'https://api.seusite.com/hook'}
              </div>
            )}

            {nodeData.nodeType === 'start' && (
              <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-[11px] text-zinc-300">
                Inicia automaticamente quando o lead acionar o gatilho configurado.
              </div>
            )}
          </>
        )}
      </div>

      {/* Output Branches / Handles */}
      {nodeData.nodeType === 'condition' ? (
        <div className="divide-y divide-zinc-800/70 border-t border-zinc-800/80 bg-zinc-950/60 rounded-b-2xl text-[11px] font-medium">
          <div className="relative flex items-center justify-between px-3.5 py-2 text-emerald-400">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5" /> Sim, corresponde
            </span>
            <Handle
              type="source"
              id="true"
              position={Position.Right}
              className="!-right-[6px] !h-3 !w-3 !rounded-full !border-2 !border-[#111113] !bg-emerald-500"
            />
          </div>
          <div className="relative flex items-center justify-between px-3.5 py-2 text-rose-400">
            <span className="flex items-center gap-1.5">
              <XCircle className="h-3.5 w-3.5" /> Não corresponde
            </span>
            <Handle
              type="source"
              id="false"
              position={Position.Right}
              className="!-right-[6px] !h-3 !w-3 !rounded-full !border-2 !border-[#111113] !bg-rose-500"
            />
          </div>
        </div>
      ) : nodeData.nodeType === 'wait_reply' ? (
        <div className="divide-y divide-zinc-800/70 border-t border-zinc-800/80 bg-zinc-950/60 rounded-b-2xl text-[11px] font-medium">
          <div className="relative flex items-center justify-between px-3.5 py-2 text-emerald-400">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5" /> Lead respondeu
            </span>
            <Handle
              type="source"
              id="replied"
              position={Position.Right}
              className="!-right-[6px] !h-3 !w-3 !rounded-full !border-2 !border-[#111113] !bg-emerald-500"
            />
          </div>
          <div className="relative flex items-center justify-between px-3.5 py-2 text-amber-400">
            <span className="flex items-center gap-1.5">
              <AlertCircle className="h-3.5 w-3.5" /> Sem resposta (Timeout)
            </span>
            <Handle
              type="source"
              id="timeout"
              position={Position.Right}
              className="!-right-[6px] !h-3 !w-3 !rounded-full !border-2 !border-[#111113] !bg-amber-400"
            />
          </div>
        </div>
      ) : nodeData.nodeType === 'randomizer' ? (
        <div className="divide-y divide-zinc-800/70 border-t border-zinc-800/80 bg-zinc-950/60 rounded-b-2xl text-[11px] font-medium">
          <div className="relative flex items-center justify-between px-3.5 py-2 text-fuchsia-300">
            <span>Variante A ({nodeData.splitPercent ?? 50}%)</span>
            <Handle
              type="source"
              id="path_a"
              position={Position.Right}
              className="!-right-[6px] !h-3 !w-3 !rounded-full !border-2 !border-[#111113] !bg-fuchsia-400"
            />
          </div>
          <div className="relative flex items-center justify-between px-3.5 py-2 text-sky-300">
            <span>Variante B ({100 - (nodeData.splitPercent ?? 50)}%)</span>
            <Handle
              type="source"
              id="path_b"
              position={Position.Right}
              className="!-right-[6px] !h-3 !w-3 !rounded-full !border-2 !border-[#111113] !bg-sky-400"
            />
          </div>
        </div>
      ) : (
        <Handle
          type="source"
          position={Position.Right}
          className="!-right-[6px] !h-3 !w-3 !rounded-full !border-2 !border-[#111113] !bg-emerald-500 transition-transform group-hover:scale-110"
        />
      )}
    </div>
  );
}
