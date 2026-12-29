'use client';

import { useEffect, useRef } from 'react';
import {
  MessageSquare,
  ListChecks,
  Clock,
  Hourglass,
  GitBranch,
  Shuffle,
  Tag,
  Link2,
  Users,
  Globe,
  OctagonX,
  X,
} from 'lucide-react';
import {
  BLOCK_CATALOG,
  BLOCK_CATEGORIES,
  type BlockCatalogItem,
} from './funnel-catalog';
import type { CustomNodeData } from './FunnelNodeCard';

interface FunnelBlockPaletteProps {
  onSelect: (type: CustomNodeData['nodeType']) => void;
  onClose: () => void;
}

function getBlockIcon(type: BlockCatalogItem['type']) {
  switch (type) {
    case 'content':
      return <MessageSquare className="h-3.5 w-3.5" />;
    case 'menu':
      return <ListChecks className="h-3.5 w-3.5" />;
    case 'delay':
      return <Clock className="h-3.5 w-3.5" />;
    case 'wait_reply':
      return <Hourglass className="h-3.5 w-3.5" />;
    case 'condition':
      return <GitBranch className="h-3.5 w-3.5" />;
    case 'randomizer':
      return <Shuffle className="h-3.5 w-3.5" />;
    case 'tag':
      return <Tag className="h-3.5 w-3.5" />;
    case 'subfunnel':
      return <Link2 className="h-3.5 w-3.5" />;
    case 'group_action':
      return <Users className="h-3.5 w-3.5" />;
    case 'webhook':
      return <Globe className="h-3.5 w-3.5" />;
    case 'end':
      return <OctagonX className="h-3.5 w-3.5" />;
  }
}

export function FunnelBlockPalette({ onSelect, onClose }: FunnelBlockPaletteProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    }
    document.addEventListener('keydown', handleKey);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      className="fixed bottom-16 left-4 z-40 max-h-[82vh] w-[min(820px,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-zinc-800 bg-[#111114]/98 p-3.5 shadow-2xl backdrop-blur-md"
    >
      <div className="mb-2.5 flex items-center justify-between border-b border-zinc-800/80 pb-2">
        <div>
          <h3 className="text-xs font-semibold text-zinc-100">Adicionar Bloco ao Fluxo</h3>
          <p className="text-[10.5px] text-zinc-500">
            Escolha uma etapa e conecte arrastando da bolinha verde até a cinza.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-3">
        {BLOCK_CATEGORIES.map((cat) => {
          const items = BLOCK_CATALOG.filter((b) => b.category === cat.id);
          return (
            <div key={cat.id} className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                {cat.label}
              </div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((item) => (
                  <button
                    key={item.type}
                    type="button"
                    onClick={() => {
                      onSelect(item.type);
                      onClose();
                    }}
                    className="flex min-w-0 items-start gap-2 rounded-xl border border-zinc-800/80 bg-[#0b0b0e] p-2 text-left transition hover:border-emerald-500/40 hover:bg-zinc-900/70"
                  >
                    <div
                      className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border ${item.accentClass}`}
                    >
                      {getBlockIcon(item.type)}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-[11.5px] font-semibold text-zinc-100">{item.label}</p>
                      <p className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-zinc-500">
                        {item.desc}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
