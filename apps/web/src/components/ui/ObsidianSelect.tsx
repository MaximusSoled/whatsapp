'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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

interface DropdownCoords {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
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
  const [coords, setCoords] = useState<DropdownCoords | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const listboxRef = useRef<HTMLDivElement | null>(null);

  const selected = options.find((o) => o.value === value);

  const updateCoords = useCallback(() => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8;
    const desiredMin = compact ? 150 : 180;
    const width = Math.min(Math.max(rect.width, desiredMin), vw - margin * 2);
    const left = Math.max(margin, Math.min(rect.left, vw - width - margin));
    const spaceBelow = vh - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const openUp = spaceBelow < 220 && spaceAbove > spaceBelow;
    if (openUp) {
      setCoords({
        left,
        width,
        bottom: vh - rect.top + 6,
        maxHeight: Math.max(120, Math.min(256, spaceAbove - 6)),
      });
    } else {
      setCoords({
        left,
        width,
        top: rect.bottom + 6,
        maxHeight: Math.max(120, Math.min(256, spaceBelow - 6)),
      });
    }
  }, [compact]);

  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open]);

  useEffect(() => {
    if (!open) return;
    updateCoords();
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (rootRef.current?.contains(target)) return;
      if (listboxRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        setOpen(false);
      }
    };
    const onScrollOrResize = (e: Event) => {
      if (e.type === 'scroll' && listboxRef.current?.contains(e.target as Node)) return;
      updateCoords();
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open, updateCoords]);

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

      {open &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={listboxRef}
            role="listbox"
            style={{
              position: 'fixed',
              left: coords.left,
              width: coords.width,
              top: coords.top,
              bottom: coords.bottom,
              maxHeight: coords.maxHeight,
              zIndex: 85,
            }}
            className="overflow-y-auto rounded-xl border border-zinc-700/90 bg-[#111114] p-1 shadow-2xl"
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
                        key={opt.value || '__empty__'}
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
          </div>,
          document.body,
        )}
    </div>
  );
}
