'use client';

import { Handle, Position, type NodeProps } from '@xyflow/react';

export interface ContentStepItem {
  id: string;
  kind: 'text' | 'ptt' | 'image' | 'delay' | 'menu';
  text?: string;
  fileUrl?: string;
  seconds?: number;
  choices?: string[];
}

export interface CustomNodeData extends Record<string, unknown> {
  nodeType: 'start' | 'content' | 'message' | 'audio' | 'menu' | 'delay' | 'condition' | 'tag';
  label: string;
  text?: string;
  fileUrl?: string;
  seconds?: number;
  expectedReply?: string;
  tag?: string;
  choices?: string[];
  items?: ContentStepItem[];
}

const HEADER_STYLES: Record<
  CustomNodeData['nodeType'],
  { accent: string; bg: string; icon: string; title: string }
> = {
  start: { accent: '#10b981', bg: 'rgba(16,185,129,0.12)', icon: '⚡', title: 'Gatilho Inicial' },
  content: { accent: '#38bdf8', bg: 'rgba(56,189,248,0.12)', icon: '💬', title: 'Bloco de Conteúdo' },
  message: { accent: '#38bdf8', bg: 'rgba(56,189,248,0.12)', icon: '💬', title: 'Mensagem' },
  audio: { accent: '#a855f7', bg: 'rgba(168,85,247,0.12)', icon: '🎙️', title: 'Áudio PTT' },
  menu: { accent: '#818cf8', bg: 'rgba(129,140,248,0.12)', icon: '🔘', title: 'Botões / Enquete' },
  delay: { accent: '#fbbf24', bg: 'rgba(251,191,36,0.12)', icon: '⏳', title: 'Espera Inteligente' },
  condition: { accent: '#f43f5e', bg: 'rgba(244,63,94,0.12)', icon: '🔀', title: 'Condição' },
  tag: { accent: '#14b8a6', bg: 'rgba(20,184,166,0.12)', icon: '🏷️', title: 'Ação / Tag' },
};

export function FunnelNodeCard({ data, selected }: NodeProps) {
  const nodeData = data as CustomNodeData;
  const style = HEADER_STYLES[nodeData.nodeType] || HEADER_STYLES.content;
  const items = Array.isArray(nodeData.items) ? nodeData.items : [];

  return (
    <div
      className={`w-[270px] rounded-xl border bg-[#111113] text-zinc-100 shadow-lg transition ${
        selected ? 'border-emerald-500 ring-2 ring-emerald-500/25' : 'border-zinc-800'
      }`}
    >
      {nodeData.nodeType !== 'start' && (
        <Handle
          type="target"
          position={Position.Left}
          className="!h-3 !w-3 !border-2 !border-[#111113] !bg-zinc-400"
        />
      )}

      {/* Colored Header */}
      <div
        className="flex items-center justify-between rounded-t-[11px] border-b border-zinc-800/80 px-3 py-2"
        style={{ background: style.bg }}
      >
        <div className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: style.accent }}>
          <span>{style.icon}</span>
          <span>{style.title}</span>
        </div>
        <span className="text-[10px] text-zinc-500">{nodeData.label}</span>
      </div>

      {/* Body */}
      <div className="space-y-1.5 p-3 text-xs">
        {nodeData.nodeType === 'content' && items.length > 0 ? (
          <div className="space-y-1.5">
            {items.map((item, idx) => (
              <div
                key={item.id || idx}
                className="rounded-lg border border-zinc-800/80 bg-[#09090b] px-2.5 py-1.5 text-[11px] text-zinc-300"
              >
                {item.kind === 'text' && (
                  <p className="line-clamp-2">💬 {item.text || 'Texto vazio'}</p>
                )}
                {item.kind === 'ptt' && (
                  <p className="text-purple-300">🎙️ Áudio gravado na hora (PTT)</p>
                )}
                {item.kind === 'image' && (
                  <p className="text-sky-300">🖼️ Imagem + legenda</p>
                )}
                {item.kind === 'delay' && (
                  <p className="text-amber-300">✍️ Digitando por {item.seconds || 3}s...</p>
                )}
                {item.kind === 'menu' && (
                  <p className="text-indigo-300">🔘 Menu ({item.choices?.length || 0} opções)</p>
                )}
              </div>
            ))}
          </div>
        ) : (
          <>
            {nodeData.text && (
              <p className="line-clamp-3 rounded-lg border border-zinc-800/80 bg-[#09090b] p-2 text-[11px] text-zinc-300">
                {nodeData.text}
              </p>
            )}
            {nodeData.nodeType === 'delay' && (
              <p className="text-[11px] font-medium text-amber-400">
                Aguardar {nodeData.seconds || 60} segundos
              </p>
            )}
            {nodeData.nodeType === 'condition' && (
              <p className="text-[11px] text-rose-400">
                Se resposta contém: &ldquo;{nodeData.expectedReply || 'sim'}&rdquo;
              </p>
            )}
            {nodeData.nodeType === 'tag' && (
              <p className="font-mono text-[11px] text-teal-400">+{nodeData.tag || 'lead-quente'}</p>
            )}
            {nodeData.nodeType === 'start' && (
              <p className="text-[11px] text-zinc-400">Dispara quando o lead entra no funil</p>
            )}
          </>
        )}
      </div>

      {/* Right Output Handles (Horizontal Flow) */}
      {nodeData.nodeType === 'condition' ? (
        <div className="flex flex-col gap-1 border-t border-zinc-800/80 px-3 py-2 text-[10px] font-semibold">
          <div className="relative flex items-center justify-end text-emerald-400">
            <span>✅ Sim (Corresponde)</span>
            <Handle
              type="source"
              id="true"
              position={Position.Right}
              style={{ right: -19, top: '50%' }}
              className="!h-3 !w-3 !border-2 !border-[#111113] !bg-emerald-500"
            />
          </div>
          <div className="relative flex items-center justify-end text-rose-400">
            <span>❌ Não (Outro)</span>
            <Handle
              type="source"
              id="false"
              position={Position.Right}
              style={{ right: -19, top: '50%' }}
              className="!h-3 !w-3 !border-2 !border-[#111113] !bg-rose-500"
            />
          </div>
        </div>
      ) : (
        <Handle
          type="source"
          position={Position.Right}
          className="!h-3 !w-3 !border-2 !border-[#111113] !bg-emerald-500"
        />
      )}
    </div>
  );
}
