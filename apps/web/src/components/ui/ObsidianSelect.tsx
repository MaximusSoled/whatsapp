'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface ObsidianSelectOption {
  value: string;
  label: string;
  hint?: string;
  group?: string;
}

interface ObsidianSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: ObsidianSelectOption[];
  placeholder?: string;
  emptyText?: string;
  ariaLabel?: string;
  className?: string;
  compact?: boolean;
  disabled?: boolean;
}

export function ObsidianSelect({
  value,
  onChange,
  options,
  placeholder = 'Selecionar...',
  emptyText = 'Nenhuma opção disponível',
  ariaLabel,
  className = '',
  compact = false,
  disabled = false,
}: ObsidianSelectProps) {
  const [open, setOpen] = useState(false);
  const [openUp, setOpenUp] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const selected = options.find((o) => o.value === value);

  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open]);

  useEffect(() => {
    if (!open) return;
    const rect = rootRef.current?.getBoundingClientRect();
    if (rect) {
      const spaceBelow = window.innerHeight - rect.bottom;
      setOpenUp(spaceBelow < 240 && rect.top > spaceBelow);
    }
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  const hasGroups = options.some((o) => Boolean(o.group));
  const groupedEntries = hasGroups
    ? options.reduce<Array<{ group: string; items: ObsidianSelectOption[] }>>((acc, opt) => {
        const g = opt.group || '';
        const existing = acc.find((entry) => entry.group === g);
        if (existing) existing.items.push(opt);
        else acc.push({ group: g, items: [opt] });
        return acc;
      }, [])
    : [{ group: '', items: options }];

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => {
          if (!disabled) setOpen((v) => !v);
        }}
        className={`flex w-full items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-950 text-left text-zinc-200 transition hover:border-zinc-700 focus:border-emerald-500/60 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 ${
          compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-2 text-xs'
        }`}
      >
        <span className={`truncate ${selected ? 'text-zinc-100' : 'text-zinc-500'}`}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-zinc-500 transition-transform ${
            open ? 'rotate-180 text-emerald-400' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className={`absolute left-0 right-0 z-[80] max-h-64 min-w-[180px] overflow-y-auto rounded-xl border border-zinc-700/90 bg-[#111114] p-1 shadow-2xl ${
            openUp ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
          }`}
        >
          {options.length === 0 ? (
            <p className="px-2.5 py-3 text-center text-[11px] text-zinc-500">{emptyText}</p>
          ) : (
            groupedEntries.map((section) => (
              <div key={section.group || 'default'}>
                {section.group && (
                  <p className="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    {section.group}
                  </p>
                )}
                {section.items.map((opt) => {
                  const active = opt.value === value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onClick={() => {
                        onChange(opt.value);
                        setOpen(false);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition ${
                        active
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'text-zinc-300 hover:bg-zinc-800/80 hover:text-zinc-100'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium">{opt.label}</p>
                        {opt.hint && (
                          <p className="truncate text-[10px] text-zinc-500">{opt.hint}</p>
                        )}
                      </div>
                      {active && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
