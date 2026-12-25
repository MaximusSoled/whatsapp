'use client';

import { useState } from 'react';
import { Send, ChevronDown, ChevronUp, RotateCcw } from 'lucide-react';

export interface SimContext {
  nome: string;
  produto: string;
  valor: string;
  plataforma: string;
  pixCode: string;
  isBuyer: boolean;
  tags: string;
  crmStage: string;
}

export const DEFAULT_SIM_CONTEXT: SimContext = {
  nome: 'Mariana Costa',
  produto: 'Mentoria Escala Pro',
  valor: 'R$ 497,00',
  plataforma: 'Hotmart',
  pixCode: '00020126580014BR.GOV.BCB.PIX...',
  isBuyer: false,
  tags: 'lead-quente',
  crmStage: 'pending_pay',
};

interface FunnelSimulatorPanelProps {
  messages: Array<{ from: 'bot' | 'user'; text: string }>;
  simNodeId: string | null;
  simInput: string;
  simContext: SimContext;
  onChangeInput: (val: string) => void;
  onChangeContext: (next: SimContext) => void;
  onSendReply: (e: React.FormEvent) => void;
  onRestart: () => void;
}

export function FunnelSimulatorPanel({
  messages,
  simNodeId,
  simInput,
  simContext,
  onChangeInput,
  onChangeContext,
  onSendReply,
  onRestart,
}: FunnelSimulatorPanelProps) {
  const [showCtx, setShowCtx] = useState(false);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {/* Collapsible Lead Context */}
      <div className="rounded-xl border border-zinc-800/90 bg-[#09090b]">
        <button
          type="button"
          onClick={() => setShowCtx((v) => !v)}
          className="flex w-full items-center justify-between px-3 py-2 text-[11px] font-medium text-zinc-300 hover:text-zinc-100"
        >
          <span>Contexto simulado ({simContext.nome.split(' ')[0]} · {simContext.valor})</span>
          {showCtx ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>

        {showCtx && (
          <div className="space-y-2 border-t border-zinc-800/80 p-3 text-[11px]">
            <div className="grid grid-cols-2 gap-2">
              <input
                value={simContext.nome}
                onChange={(e) => onChangeContext({ ...simContext, nome: e.target.value })}
                placeholder="Nome"
                className="rounded-lg border border-zinc-800 bg-[#111113] px-2 py-1 text-zinc-100"
              />
              <input
                value={simContext.plataforma}
                onChange={(e) => onChangeContext({ ...simContext, plataforma: e.target.value })}
                placeholder="Plataforma"
                className="rounded-lg border border-zinc-800 bg-[#111113] px-2 py-1 text-zinc-100"
              />
              <input
                value={simContext.produto}
                onChange={(e) => onChangeContext({ ...simContext, produto: e.target.value })}
                placeholder="Produto"
                className="rounded-lg border border-zinc-800 bg-[#111113] px-2 py-1 text-zinc-100"
              />
              <input
                value={simContext.valor}
                onChange={(e) => onChangeContext({ ...simContext, valor: e.target.value })}
                placeholder="Valor (R$)"
                className="rounded-lg border border-zinc-800 bg-[#111113] px-2 py-1 text-zinc-100"
              />
            </div>
            <input
              value={simContext.tags}
              onChange={(e) => onChangeContext({ ...simContext, tags: e.target.value })}
              placeholder="Tags (separadas por vírgula)"
              className="w-full rounded-lg border border-zinc-800 bg-[#111113] px-2 py-1 text-zinc-100"
            />
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-1.5 text-zinc-300">
                <input
                  type="checkbox"
                  checked={simContext.isBuyer}
                  onChange={(e) => onChangeContext({ ...simContext, isBuyer: e.target.checked })}
                  className="accent-emerald-500"
                />
                Já é comprador
              </label>
              <button
                type="button"
                onClick={onRestart}
                className="inline-flex items-center gap-1 text-[10.5px] font-medium text-emerald-400 hover:underline"
              >
                <RotateCcw className="h-3 w-3" /> Reiniciar teste
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Chat Transcript */}
      <div className="min-h-[260px] flex-1 space-y-2 overflow-y-auto rounded-xl border border-zinc-800 bg-[#0b141a] p-3">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 py-8 text-center">
            <p className="text-xs text-zinc-400">Clique em &ldquo;Testar&rdquo; acima para simular este fluxo.</p>
            <p className="text-[10.5px] text-zinc-600">
              Variáveis de compra e condições são avaliadas com o contexto simulado.
            </p>
          </div>
        ) : (
          messages.map((m, idx) => (
            <div
              key={idx}
              className={`max-w-[88%] whitespace-pre-wrap rounded-lg px-3 py-2 text-xs leading-relaxed ${
                m.from === 'bot'
                  ? 'border border-zinc-800/80 bg-[#005c4b] text-[#e9edef]'
                  : 'ml-auto bg-[#202c33] text-zinc-100'
              }`}
            >
              {m.text}
            </div>
          ))
        )}
      </div>

      {/* Input */}
      <form onSubmit={onSendReply} className="flex gap-1.5">
        <input
          type="text"
          value={simInput}
          onChange={(e) => onChangeInput(e.target.value)}
          placeholder="Responder como lead..."
          disabled={!simNodeId}
          className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-[#111113] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={!simNodeId}
          className="shrink-0 rounded-lg bg-emerald-500 p-2 text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
    </div>
  );
}
