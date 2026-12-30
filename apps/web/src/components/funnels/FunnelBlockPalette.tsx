'use client';

import { useState } from 'react';
import {
  MessageSquare,
  ListChecks,
  Clock,
  Hourglass,
  GitBranch,
  Shuffle,
  Tag,
  SlidersHorizontal,
  Link2,
  Users,
  Globe,
  OctagonX,
  GripVertical,
  X,
} from 'lucide-react';
import {
  BLOCK_CATALOG,
  BLOCK_CATEGORIES,
  type BlockCatalogItem,
} from './funnel-catalog';
import type { CustomNodeData } from './FunnelNodeCard';

export const FUNNEL_NODE_DRAG_MIME = 'application/x-zaplaunch-node';

interface FunnelBlockPaletteProps {
  onSelect: (type: CustomNodeData['nodeType'], variant?: 'tags' | 'crm') => void;
  onClose: () => void;
}

function getBlockIcon(item: BlockCatalogItem) {
  if (item.key === 'crm') return <SlidersHorizontal className="h-3.5 w-3.5" />;
  switch (item.type) {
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
  const [draggingKey, setDraggingKey] = useState<string | null>(null);

  function handleDragStart(e: React.DragEvent<HTMLButtonElement>, item: BlockCatalogItem) {
    setDraggingKey(item.key);
    e.dataTransfer.setData(
      FUNNEL_NODE_DRAG_MIME,
      JSON.stringify({ type: item.type, variant: item.variant }),
    );
    e.dataTransfer.effectAllowed = 'copy';

    // Render a crisp floating icon card as the native drag preview (off-screen, no opacity:0)
    if (typeof document !== 'undefined') {
      const ghost = document.createElement('div');
      ghost.style.position = 'fixed';
      ghost.style.left = '-9999px';
      ghost.style.top = '-9999px';
      ghost.style.zIndex = '9999';
      ghost.style.pointerEvents = 'none';
      ghost.style.display = 'flex';
      ghost.style.alignItems = 'center';
      ghost.style.gap = '10px';
      ghost.style.padding = '8px 12px';
      ghost.style.borderRadius = '12px';
      ghost.style.background = '#111114';
      ghost.style.border = '1px solid rgba(52, 211, 153, 0.75)';
      ghost.style.boxShadow = '0 14px 36px rgba(0, 0, 0, 0.7), 0 0 0 1px rgba(16, 185, 129, 0.18)';

      const iconSource = e.currentTarget.querySelector('[data-palette-icon="true"]');
      if (iconSource) {
        const iconClone = iconSource.cloneNode(true) as HTMLElement;
        iconClone.style.width = '30px';
        iconClone.style.height = '30px';
        iconClone.style.flexShrink = '0';
        ghost.appendChild(iconClone);
      }

      const labelEl = document.createElement('span');
      labelEl.textContent = item.label;
      labelEl.style.fontSize = '12px';
      labelEl.style.fontWeight = '600';
      labelEl.style.color = '#f4f4f5';
      labelEl.style.whiteSpace = 'nowrap';
      ghost.appendChild(labelEl);

      document.body.appendChild(ghost);
      try {
        e.dataTransfer.setDragImage(ghost, 26, 23);
      } catch {
        // Fallback to browser default if setDragImage is unavailable
      }
      requestAnimationFrame(() => {
        ghost.remove();
      });
    }
  }

  return (
    <aside
      aria-label="Paleta de blocos"
      className="fixed inset-y-0 left-0 z-40 flex w-[224px] shrink-0 flex-col border-r border-zinc-800/90 bg-[#111113]/98 shadow-2xl backdrop-blur-md lg:static lg:z-20 lg:w-[216px] lg:bg-[#111113] lg:shadow-none"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-800/80 px-3 py-2.5">
        <div className="min-w-0">
          <h3 className="text-[11.5px] font-semibold tracking-tight text-zinc-100">Blocos</h3>
          <p className="truncate text-[10px] text-zinc-500">Arraste para o fluxo</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Recolher paleta"
          className="rounded-md p-1 text-zinc-500 transition hover:bg-zinc-800 hover:text-zinc-200"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-2 py-2.5">
        {BLOCK_CATEGORIES.map((cat) => {
          const items = BLOCK_CATALOG.filter((b) => b.category === cat.id);
          return (
            <div key={cat.id} className="space-y-1">
              <div className="px-1 text-[9.5px] font-semibold uppercase tracking-wider text-zinc-500">
                {cat.label}
              </div>
              <div className="space-y-1">
                {items.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    draggable
                    onDragStart={(e) => handleDragStart(e, item)}
                    onDragEnd={() => setDraggingKey(null)}
                    onClick={() => {
                      onSelect(item.type, item.variant);
                      if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                        onClose();
                      }
                    }}
                    title={`Arraste ou clique para adicionar ${item.label}`}
                    className={`group flex w-full cursor-grab items-center gap-2 rounded-lg border px-2 py-1.5 text-left transition active:cursor-grabbing ${
                      draggingKey === item.key
                        ? 'scale-[0.98] border-emerald-500/60 bg-emerald-500/10 opacity-60'
                        : 'border-zinc-800/70 bg-[#0b0b0e] hover:border-emerald-500/40 hover:bg-zinc-900/80'
                    }`}
                  >
                    <div
                      data-palette-icon="true"
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border ${item.accentClass}`}
                    >
                      {getBlockIcon(item)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11px] font-medium leading-tight text-zinc-100">
                        {item.label}
                      </p>
                      <p className="truncate text-[9.5px] leading-tight text-zinc-500">
                        {item.desc}
                      </p>
                    </div>
                    <GripVertical className="h-3 w-3 shrink-0 text-zinc-700 opacity-0 transition group-hover:opacity-100" />
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
