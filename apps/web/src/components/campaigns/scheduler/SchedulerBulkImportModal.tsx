'use client';

import type { FormEvent } from 'react';
import { Upload, X } from 'lucide-react';

interface SchedulerBulkImportModalProps {
  open: boolean;
  bulkJson: string;
  bulkError: string | null;
  bulkSubmitting: boolean;
  onChangeJson: (val: string) => void;
  onClose: () => void;
  onSubmit: (e: FormEvent) => void;
}

export function SchedulerBulkImportModal({
  open,
  bulkJson,
  bulkError,
  bulkSubmitting,
  onChangeJson,
  onClose,
  onSubmit,
}: SchedulerBulkImportModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={onSubmit}
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-[#111114] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              Importar Sequência em Lote (JSON)
            </h2>
            <p className="text-[11px] text-zinc-400">
              Agende até 60 ações de uma vez (mensagens, enquetes, aberturas/fechamentos e viradas
              de fase).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar importação"
            className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          {bulkError && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
              {bulkError}
            </div>
          )}
          <textarea
            rows={12}
            required
            value={bulkJson}
            onChange={(e) => onChangeJson(e.target.value)}
            placeholder={`[\n  {\n    "actionType": "send_message",\n    "scheduledFor": "2026-12-26T12:00:00.000Z",\n    "payload": {\n      "title": "Dia 01 — Boas-vindas",\n      "phaseTag": "captacao",\n      "messageType": "text",\n      "text": "{Oi|Olá}, pessoal!"\n    }\n  }\n]`}
            className="w-full rounded-xl border border-zinc-800 bg-zinc-950 p-3 font-mono text-[11px] leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
          />
        </div>
        <div className="flex justify-end gap-2 border-t border-zinc-800 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs text-zinc-300"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={bulkSubmitting}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            {bulkSubmitting ? 'Importando...' : 'Agendar Lote'}
          </button>
        </div>
      </form>
    </div>
  );
}
