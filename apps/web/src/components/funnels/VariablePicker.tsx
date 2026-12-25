'use client';

import { useState } from 'react';
import { Braces, ChevronDown, ChevronUp } from 'lucide-react';
import { FUNNEL_VARIABLES } from './funnel-catalog';

interface VariablePickerProps {
  onInsert: (token: string) => void;
  compact?: boolean;
}

export function VariablePicker({ onInsert, compact = false }: VariablePickerProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="mt-1.5">
      <div className="flex flex-wrap items-center gap-1">
        {!compact && (
          <>
            <button
              type="button"
              onClick={() => onInsert('{{primeiro_nome}}')}
              className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] text-emerald-400 hover:border-emerald-500/40"
            >
              +1º nome
            </button>
            <button
              type="button"
              onClick={() => onInsert('{{produto}}')}
              className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] text-amber-300 hover:border-amber-500/40"
            >
              +produto
            </button>
            <button
              type="button"
              onClick={() => onInsert('{{valor}}')}
              className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] text-amber-300 hover:border-amber-500/40"
            >
              +valor
            </button>
            <button
              type="button"
              onClick={() => onInsert('{{pix_copia_cola}}')}
              className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] text-sky-300 hover:border-sky-500/40"
            >
              +pix
            </button>
            <button
              type="button"
              onClick={() => onInsert('{{lead_score}}')}
              className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] text-teal-300 hover:border-teal-500/40"
            >
              +score
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[10px] font-medium text-zinc-300 hover:border-zinc-700 hover:text-zinc-100"
        >
          <Braces className="h-2.5 w-2.5 text-emerald-400" />
          Variáveis
          {open ? <ChevronUp className="h-2.5 w-2.5" /> : <ChevronDown className="h-2.5 w-2.5" />}
        </button>
      </div>

      {open && (
        <div className="mt-2 space-y-2.5 rounded-xl border border-zinc-800 bg-[#09090b] p-2.5">
          {FUNNEL_VARIABLES.map((group) => (
            <div key={group.group} className="space-y-1">
              <p className="text-[9.5px] font-semibold uppercase tracking-wider text-zinc-500">
                {group.group}
              </p>
              <div className="flex flex-wrap gap-1">
                {group.items.map((item) => (
                  <button
                    key={item.token}
                    type="button"
                    onClick={() => {
                      onInsert(item.token);
                      setOpen(false);
                    }}
                    title={item.token}
                    className="rounded-md border border-zinc-800 bg-[#111113] px-2 py-1 text-[10px] font-medium text-zinc-200 transition hover:border-emerald-500/40 hover:text-emerald-300"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
