'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Copy,
  Layers,
  Lock,
  Maximize2,
  MessageSquare,
  Minus,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Send,
  Trash2,
  Unlock,
  Users,
} from 'lucide-react';
import type { CampaignDetail, ScheduleItem } from './types';

type QuickDropKind = 'send_message' | 'update_meta' | 'open_group' | 'close_group';

interface CampaignFlowCanvasProps {
  campaign: CampaignDetail;
  schedules: ScheduleItem[];
  onEdit: (item: ScheduleItem) => void;
  onDuplicate: (item: ScheduleItem) => void;
  onDelete: (item: ScheduleItem) => void;
  onQuickCreate: (kind: QuickDropKind, suggestedDateIso?: string) => void;
  onRunNow?: (item: ScheduleItem) => void;
  onDuplicateDay?: (dayItems: ScheduleItem[], dayLabel: string) => void;
  onOpenGroups?: () => void;
  onOpenFullScreen?: () => void;
  fullScreen?: boolean;
  resetSignal?: number;
  focusScheduleId?: string | null;
  onFocusHandled?: () => void;
}

interface NodePos {
  x: number;
  y: number;
}

interface DayGroup {
  dayKey: string;
  label: string;
  items: ScheduleItem[];
}

const RAIL_ITEMS: Array<{
  kind: QuickDropKind;
  label: string;
  hint: string;
  icon: typeof Send;
  accent: string;
}> = [
  {
    kind: 'send_message',
    label: 'Mensagem',
    hint: 'Texto, áudio, mídia ou enquete',
    icon: MessageSquare,
    accent: 'text-emerald-400',
  },
  {
    kind: 'update_meta',
    label: 'Capa e nome',
    hint: 'Trocar identidade do grupo',
    icon: Layers,
    accent: 'text-sky-400',
  },
  {
    kind: 'open_group',
    label: 'Abrir grupo',
    hint: 'Liberar mensagens de todos',
    icon: Unlock,
    accent: 'text-emerald-300',
  },
  {
    kind: 'close_group',
    label: 'Fechar grupo',
    hint: 'Apenas admins enviam',
    icon: Lock,
    accent: 'text-amber-400',
  },
];

const CAMP_W = 248;
const CAMP_H = 128;
const TIMER_W = 148;
const TIMER_H = 82;
const ACTION_W = 236;
const ACTION_H = 112;
const ROW_GAP = 178;
const PAIR_GAP = 220;
const DAY_START_X = 340;
const DAY_TOP_Y = 54;
const MIN_ZOOM = 0.12;
const MAX_ZOOM = 1.6;

function getItemTitle(item: ScheduleItem): string {
  if (item.payload?.title?.trim()) return item.payload.title.trim();
  if (item.actionType === 'open_group') return 'Abrir grupos';
  if (item.actionType === 'close_group') return 'Fechar grupos';
  if (item.actionType === 'update_meta') return 'Trocar capa / nome';
  const mt = item.payload?.blocks?.[0]?.type || item.payload?.messageType || 'text';
  if (mt === 'poll') return 'Enquete nos grupos';
  if (mt === 'ptt' || mt === 'audio') return 'Áudio nos grupos';
  if (mt === 'image') return 'Imagem nos grupos';
  if (mt === 'video') return 'Vídeo nos grupos';
  if (mt === 'document') return 'PDF nos grupos';
  return 'Mensagem nos grupos';
}

function getItemPreview(item: ScheduleItem): string {
  const txt =
    item.payload?.text ||
    item.payload?.blocks?.find((b) => b.text?.trim())?.text ||
    item.payload?.followUpText ||
    '';
  if (txt.trim()) return txt.trim();
  if (item.actionType === 'open_group') return 'Todos os participantes podem enviar.';
  if (item.actionType === 'close_group') return 'Somente administradores enviam.';
  if (item.actionType === 'update_meta') return item.payload?.nameTemplate || 'Atualiza nome, capa ou descrição.';
  return 'Mídia ou ação programada';
}

function cubicPath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.max(46, Math.abs(x2 - x1) * 0.45);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

export function CampaignFlowCanvas({
  campaign,
  schedules,
  onEdit,
  onDuplicate,
  onDelete,
  onQuickCreate,
  onRunNow,
  onDuplicateDay,
  onOpenGroups,
  onOpenFullScreen,
  fullScreen = false,
  resetSignal,
  focusScheduleId,
  onFocusHandled,
}: CampaignFlowCanvasProps) {
  const storageKey = `zl_grp_flow_pos_${campaign.id}`;
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const dragMovedRef = useRef(false);
  const lastResetRef = useRef<number | undefined>(resetSignal);

  const [zoom, setZoom] = useState(0.86);
  const [pan, setPan] = useState<NodePos>({ x: 24, y: 24 });
  const [positions, setPositions] = useState<Record<string, NodePos>>({});
  const [pulsedId, setPulsedId] = useState<string | null>(null);
  const [draggingNode, setDraggingNode] = useState<{
    id: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);
  const [panning, setPanning] = useState<{
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const [railDrag, setRailDrag] = useState<{
    kind: QuickDropKind;
    label: string;
    x: number;
    y: number;
  } | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    item: ScheduleItem;
    x: number;
    y: number;
  } | null>(null);
  const [dayMenu, setDayMenu] = useState<{
    day: DayGroup;
    dayIndex: number;
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, NodePos>;
        if (parsed && typeof parsed === 'object') setPositions(parsed);
      }
    } catch {
      // ignore storage errors
    }
  }, [storageKey]);

  const persistPositions = (next: Record<string, NodePos>) => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const dayGroups = useMemo<DayGroup[]>(() => {
    const sorted = [...schedules].sort(
      (a, b) => new Date(a.scheduledFor).getTime() - new Date(b.scheduledFor).getTime(),
    );
    const map = new Map<string, DayGroup>();
    for (const item of sorted) {
      const d = new Date(item.scheduledFor);
      const dayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const existing = map.get(dayKey);
      if (existing) {
        existing.items.push(item);
      } else {
        map.set(dayKey, {
          dayKey,
          label: d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }),
          items: [item],
        });
      }
    }
    return Array.from(map.values());
  }, [schedules]);

  const defaultPositions = useMemo(() => {
    const map: Record<string, NodePos> = {};
    const totalHeight = Math.max(1, dayGroups.length) * ROW_GAP;
    map.campaign = { x: 24, y: Math.max(48, Math.round(totalHeight / 2 - CAMP_H / 2)) };

    dayGroups.forEach((day, rowIdx) => {
      const y = DAY_TOP_Y + rowIdx * ROW_GAP;
      day.items.forEach((item, colIdx) => {
        const baseX = DAY_START_X + colIdx * (TIMER_W + ACTION_W + 96);
        map[`timer_${item.id}`] = { x: baseX, y: y + 15 };
        map[`action_${item.id}`] = { x: baseX + TIMER_W + 38, y };
      });
    });
    return map;
  }, [dayGroups]);

  const getPos = (id: string): NodePos => {
    const p = positions[id] || defaultPositions[id] || { x: 100, y: 100 };
    return {
      x: Number.isFinite(p.x) ? p.x : 100,
      y: Number.isFinite(p.y) ? p.y : 100,
    };
  };

  const stageBounds = useMemo(() => {
    const cp = getPos('campaign');
    let minX = cp.x;
    let minY = cp.y;
    let maxX = Math.max(1100, cp.x + CAMP_W + 180);
    let maxY = Math.max(540, cp.y + CAMP_H + 140);
    for (const day of dayGroups) {
      for (const item of day.items) {
        const tp = getPos(`timer_${item.id}`);
        const ap = getPos(`action_${item.id}`);
        minX = Math.min(minX, tp.x, ap.x);
        minY = Math.min(minY, tp.y - 40, ap.y - 40);
        maxX = Math.max(maxX, ap.x + ACTION_W + 180, tp.x + TIMER_W + 180);
        maxY = Math.max(maxY, ap.y + ACTION_H + 140, tp.y + TIMER_H + 140);
      }
    }
    return { minX, minY, w: Math.max(1100, maxX), h: Math.max(540, maxY) };
  }, [dayGroups, positions, defaultPositions]);

  // Smooth wheel pan + Ctrl/Cmd+wheel zoom (down to 12%)
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        setZoom((prev) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number((prev * factor).toFixed(3)))));
      } else {
        e.preventDefault();
        setPan((prev) => ({
          x: prev.x - e.deltaX,
          y: prev.y - e.deltaY,
        }));
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // Global pointer listeners for node drag, canvas pan, and left-rail drop
  useEffect(() => {
    if (!draggingNode && !panning && !railDrag) return;
    const onMove = (e: PointerEvent) => {
      if (draggingNode) {
        const dx = (e.clientX - draggingNode.startClientX) / zoom;
        const dy = (e.clientY - draggingNode.startClientY) / zoom;
        const moved = draggingNode.moved || Math.abs(dx) > 3 || Math.abs(dy) > 3;
        if (moved) dragMovedRef.current = true;
        setDraggingNode((cur) => (cur ? { ...cur, moved } : null));
        setPositions((prev) => ({
          ...prev,
          [draggingNode.id]: {
            x: draggingNode.origX + dx,
            y: draggingNode.origY + dy,
          },
        }));
      } else if (panning) {
        setPan({
          x: panning.origX + (e.clientX - panning.startClientX),
          y: panning.origY + (e.clientY - panning.startClientY),
        });
      } else if (railDrag) {
        setRailDrag((cur) => (cur ? { ...cur, x: e.clientX, y: e.clientY } : null));
      }
    };
    const onUp = (e: PointerEvent) => {
      if (draggingNode) {
        if (draggingNode.moved) {
          setPositions((prev) => {
            persistPositions(prev);
            return prev;
          });
          setTimeout(() => {
            dragMovedRef.current = false;
          }, 0);
        } else {
          dragMovedRef.current = false;
        }
        setDraggingNode(null);
      }
      if (panning) setPanning(null);
      if (railDrag) {
        const rect = viewportRef.current?.getBoundingClientRect();
        if (
          rect &&
          e.clientX >= rect.left &&
          e.clientX <= rect.right &&
          e.clientY >= rect.top &&
          e.clientY <= rect.bottom
        ) {
          // Drops strictly unconnected (NO-05) and opens creator with suggested future slot (NO-06)
          onQuickCreate(railDrag.kind, new Date(Date.now() + 3600_000).toISOString());
        }
        setRailDrag(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setRailDrag(null);
        setContextMenu(null);
        setDayMenu(null);
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [draggingNode, panning, railDrag, zoom, onQuickCreate]);

  useEffect(() => {
    if (!contextMenu && !dayMenu) return;
    const close = () => {
      setContextMenu(null);
      setDayMenu(null);
    };
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [contextMenu, dayMenu]);

  function fitAll() {
    const el = viewportRef.current;
    if (!el) return;
    const contentW = Math.max(400, stageBounds.w - Math.min(0, stageBounds.minX));
    const contentH = Math.max(300, stageBounds.h - Math.min(0, stageBounds.minY));
    const fitW = (el.clientWidth - 48) / contentW;
    const fitH = (el.clientHeight - 48) / contentH;
    const nextZoom = Math.max(MIN_ZOOM, Math.min(1, Math.min(fitW, fitH)));
    setZoom(Number(nextZoom.toFixed(2)));
    setPan({
      x: 24 - Math.min(0, stageBounds.minX) * nextZoom,
      y: 24 - Math.min(0, stageBounds.minY) * nextZoom,
    });
  }

  function resetLayout() {
    setPositions({});
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // ignore
    }
    setZoom(0.86);
    setPan({ x: 24, y: 24 });
  }

  useEffect(() => {
    if (resetSignal !== undefined && resetSignal !== lastResetRef.current) {
      lastResetRef.current = resetSignal;
      resetLayout();
    }
  }, [resetSignal]);

  // Focus & pulse node when picked from quick search (Ctrl+K)
  useEffect(() => {
    if (!focusScheduleId) return;
    const el = viewportRef.current;
    const target = positions[`action_${focusScheduleId}`] || defaultPositions[`action_${focusScheduleId}`];
    if (el && target) {
      const targetZoom = Math.max(zoom, 0.85);
      setZoom(Number(Math.min(1.1, targetZoom).toFixed(2)));
      const effectiveZoom = Math.min(1.1, targetZoom);
      setPan({
        x: el.clientWidth / 2 - (target.x + ACTION_W / 2) * effectiveZoom,
        y: el.clientHeight / 2 - (target.y + ACTION_H / 2) * effectiveZoom,
      });
    }
    setPulsedId(focusScheduleId);
    onFocusHandled?.();
    const t = setTimeout(() => setPulsedId((cur) => (cur === focusScheduleId ? null : cur)), 2400);
    return () => clearTimeout(t);
  }, [focusScheduleId]);

  const campPos = getPos('campaign');
  const isFar = zoom < 0.42;

  return (
    <div
      className={
        fullScreen
          ? 'relative flex h-full w-full min-h-0 flex-1 overflow-hidden bg-[#09090b]'
          : 'relative flex min-h-[600px] overflow-hidden rounded-2xl border border-zinc-800/80 bg-[#09090b]'
      }
    >
      {/* Left Rail — Drag Elements */}
      <aside className="z-10 flex w-44 shrink-0 flex-col gap-2 border-r border-zinc-800/80 bg-[#0d0d10] p-2.5 sm:w-48 sm:p-3">
        <p className="px-1 text-[10.5px] font-semibold uppercase tracking-wider text-zinc-500">
          Arraste para o fluxo
        </p>
        <div className="space-y-1.5">
          {RAIL_ITEMS.map((ri) => {
            const Icon = ri.icon;
            return (
              <div
                key={ri.kind}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.preventDefault();
                  setRailDrag({ kind: ri.kind, label: ri.label, x: e.clientX, y: e.clientY });
                }}
                className="flex cursor-grab touch-none select-none items-start gap-2.5 rounded-xl border border-zinc-800 bg-zinc-950/90 p-2.5 transition hover:border-emerald-500/40 active:cursor-grabbing"
              >
                <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${ri.accent}`} />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-zinc-100">{ri.label}</p>
                  <p className="text-[10px] leading-snug text-zinc-500">{ri.hint}</p>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-auto space-y-2.5 border-t border-zinc-800/80 pt-3">
          {onOpenGroups && (
            <button
              type="button"
              onClick={onOpenGroups}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-3 py-2.5 text-xs font-semibold text-zinc-950 shadow-lg shadow-emerald-500/10 transition hover:bg-emerald-400"
            >
              <Users className="h-4 w-4" />
              Grupos ({campaign.groups.length})
            </button>
          )}
          <div className="space-y-1 text-[10.5px] text-zinc-500">
            <p>• Roda do mouse: mover</p>
            <p>• Ctrl + roda: zoom</p>
            <p>• Botão direito: opções</p>
          </div>
        </div>
      </aside>

      {/* Canvas Viewport */}
      <div
        ref={viewportRef}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          if ((e.target as HTMLElement).closest('[data-flow-node="true"]')) return;
          setContextMenu(null);
          setDayMenu(null);
          setPanning({
            startClientX: e.clientX,
            startClientY: e.clientY,
            origX: pan.x,
            origY: pan.y,
          });
        }}
        className="relative flex-1 cursor-grab overflow-hidden active:cursor-grabbing"
        style={{
          backgroundImage: 'radial-gradient(rgba(113,113,122,0.18) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        }}
      >
        {/* Empty canvas hint */}
        {dayGroups.length === 0 && (
          <div className="pointer-events-none absolute inset-x-0 bottom-14 z-10 flex justify-center px-4">
            <div className="rounded-full border border-zinc-800 bg-[#111114]/90 px-4 py-1.5 text-xs text-zinc-400 backdrop-blur-md">
              Arraste um bloco da esquerda para começar a montar o lançamento.
            </div>
          </div>
        )}

        {/* Top Floating Controls */}
        <div className="absolute right-3 top-3 z-20 flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-[#111114]/95 px-2 py-1.5 shadow-xl backdrop-blur-md">
          <button
            type="button"
            title="Afastar"
            onClick={() => setZoom((z) => Math.max(MIN_ZOOM, Number((z - 0.12).toFixed(2))))}
            className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[44px] text-center font-mono text-[11px] tabular-nums text-zinc-200">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            title="Aproximar"
            onClick={() => setZoom((z) => Math.min(MAX_ZOOM, Number((z + 0.12).toFixed(2))))}
            className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <span className="mx-0.5 h-4 w-px bg-zinc-800" />
          <button
            type="button"
            onClick={fitAll}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800"
          >
            <Maximize2 className="h-3 w-3 text-emerald-400" />
            Ver tudo
          </button>
          <button
            type="button"
            onClick={resetLayout}
            title="Reorganizar"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <RotateCcw className="h-3 w-3" />
          </button>
          {onOpenFullScreen && (
            <>
              <span className="mx-0.5 h-4 w-px bg-zinc-800" />
              <button
                type="button"
                onClick={onOpenFullScreen}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/25"
              >
                Tela cheia
              </button>
            </>
          )}
        </div>

        {/* Transformed Stage */}
        <div
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: '0 0',
            width: stageBounds.w,
            height: stageBounds.h,
            position: 'relative',
          }}
        >
          {/* Smooth Cubic Bézier Wires */}
          <svg
            style={{
              position: 'absolute',
              inset: 0,
              width: stageBounds.w,
              height: stageBounds.h,
              overflow: 'visible',
              pointerEvents: 'none',
            }}
          >
            {dayGroups.map((day) => {
              const first = day.items[0];
              if (!first) return null;
              const firstTimer = getPos(`timer_${first.id}`);
              const campWire = cubicPath(
                campPos.x + CAMP_W,
                campPos.y + CAMP_H / 2,
                firstTimer.x,
                firstTimer.y + TIMER_H / 2,
              );
              return (
                <g key={`wires_${day.dayKey}`}>
                  <path
                    d={campWire}
                    fill="none"
                    stroke="rgba(16,185,129,0.45)"
                    strokeWidth={2}
                  />
                  {day.items.map((item, idx) => {
                    const tp = getPos(`timer_${item.id}`);
                    const ap = getPos(`action_${item.id}`);
                    const pairWire = cubicPath(
                      tp.x + TIMER_W,
                      tp.y + TIMER_H / 2,
                      ap.x,
                      ap.y + ACTION_H / 2,
                    );
                    const next = day.items[idx + 1];
                    const nextTimer = next ? getPos(`timer_${next.id}`) : null;
                    const chainWire = nextTimer
                      ? cubicPath(
                          ap.x + ACTION_W,
                          ap.y + ACTION_H / 2,
                          nextTimer.x,
                          nextTimer.y + TIMER_H / 2,
                        )
                      : null;
                    return (
                      <g key={`pair_${item.id}`}>
                        <path
                          d={pairWire}
                          fill="none"
                          stroke="rgba(161,161,170,0.55)"
                          strokeWidth={2}
                        />
                        {chainWire && (
                          <path
                            d={chainWire}
                            fill="none"
                            stroke="rgba(113,113,122,0.5)"
                            strokeWidth={2}
                            strokeDasharray="6 4"
                          />
                        )}
                      </g>
                    );
                  })}
                </g>
              );
            })}
          </svg>

          {/* Day Pills */}
          {dayGroups.map((day, rowIdx) => {
            const first = day.items[0];
            if (!first) return null;
            const tp = getPos(`timer_${first.id}`);
            return (
              <div
                key={`pill_${day.dayKey}`}
                data-flow-node="true"
                style={{ position: 'absolute', left: tp.x, top: tp.y - 36 }}
                onContextMenu={(e) => {
                  if (!onDuplicateDay) return;
                  e.preventDefault();
                  e.stopPropagation();
                  setContextMenu(null);
                  setDayMenu({ day, dayIndex: rowIdx, x: e.clientX, y: e.clientY });
                }}
                title={onDuplicateDay ? 'Botão direito para duplicar este dia' : undefined}
                className={`flex items-center gap-1.5 rounded-full border border-zinc-800 bg-[#111114] px-2.5 py-0.5 text-[10.5px] font-semibold text-zinc-300 ${
                  onDuplicateDay ? 'cursor-pointer hover:border-emerald-500/45' : ''
                }`}
              >
                <span className="text-emerald-400">Dia {rowIdx + 1}</span>
                <span className="text-zinc-500">· {day.label}</span>
              </div>
            );
          })}

          {/* Campaign Root Node */}
          <div
            data-flow-node="true"
            style={{
              position: 'absolute',
              left: campPos.x,
              top: campPos.y,
              width: CAMP_W,
              minHeight: CAMP_H,
            }}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              setDraggingNode({
                id: 'campaign',
                startClientX: e.clientX,
                startClientY: e.clientY,
                origX: campPos.x,
                origY: campPos.y,
                moved: false,
              });
            }}
            className="cursor-move select-none rounded-2xl border border-emerald-500/45 bg-[#111114] p-4 shadow-2xl"
          >
            <div className="flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-wider text-emerald-400">
              <Users className="h-3.5 w-3.5" />
              Campanha
            </div>
            <p className="mt-1.5 line-clamp-2 text-sm font-bold text-zinc-100">{campaign.name}</p>
            {!isFar && (
              <p className="mt-2 text-[11px] text-zinc-400">
                {campaign.groups.length}{' '}
                {campaign.groups.length === 1 ? 'grupo ativo' : 'grupos ativos'} ·{' '}
                {schedules.length} {schedules.length === 1 ? 'ação' : 'ações'}
              </p>
            )}
          </div>

          {/* Separated Horário + Action Nodes */}
          {dayGroups.flatMap((day) =>
            day.items.map((item) => {
              const tp = getPos(`timer_${item.id}`);
              const ap = getPos(`action_${item.id}`);
              const d = new Date(item.scheduledFor);
              const timeLabel = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
              const dateLabel = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
              const statusColor =
                item.status === 'done'
                  ? 'bg-emerald-400'
                  : item.status === 'failed'
                    ? 'bg-rose-400'
                    : item.status === 'processing'
                      ? 'bg-sky-400'
                      : 'bg-amber-400';

              return (
                <div key={`grp_${item.id}`}>
                  {/* Separate Horário Card */}
                  <div
                    data-flow-node="true"
                    style={{
                      position: 'absolute',
                      left: tp.x,
                      top: tp.y,
                      width: TIMER_W,
                      minHeight: TIMER_H,
                    }}
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      e.stopPropagation();
                      setDraggingNode({
                        id: `timer_${item.id}`,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origX: tp.x,
                        origY: tp.y,
                        moved: false,
                      });
                    }}
                    onClick={() => {
                      if (!dragMovedRef.current) onEdit(item);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setDayMenu(null);
                      setContextMenu({ item, x: e.clientX, y: e.clientY });
                    }}
                    className="cursor-pointer select-none rounded-xl border border-zinc-700/80 bg-zinc-950 p-3 shadow-lg transition hover:border-emerald-500/50"
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px] font-medium text-zinc-400">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3 text-emerald-400" />
                        Horário
                      </span>
                      <span className={`h-2 w-2 rounded-full ${statusColor}`} />
                    </div>
                    <p className="mt-1.5 font-mono text-base font-bold tabular-nums text-zinc-100">
                      {timeLabel}
                    </p>
                    {!isFar && (
                      <p className="text-[10.5px] tabular-nums text-zinc-500">{dateLabel}</p>
                    )}
                  </div>

                  {/* Separate Action Card */}
                  <div
                    data-flow-node="true"
                    style={{
                      position: 'absolute',
                      left: ap.x,
                      top: ap.y,
                      width: ACTION_W,
                      minHeight: ACTION_H,
                    }}
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      e.stopPropagation();
                      setDraggingNode({
                        id: `action_${item.id}`,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origX: ap.x,
                        origY: ap.y,
                        moved: false,
                      });
                    }}
                    onClick={() => {
                      if (!dragMovedRef.current) onEdit(item);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setDayMenu(null);
                      setContextMenu({ item, x: e.clientX, y: e.clientY });
                    }}
                    className={`cursor-pointer select-none rounded-xl border bg-[#111114] p-3.5 shadow-xl transition hover:border-emerald-500/50 ${
                      pulsedId === item.id
                        ? 'border-emerald-400 ring-2 ring-emerald-400/60 ring-offset-2 ring-offset-[#09090b]'
                        : 'border-zinc-800'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                      {item.actionType === 'open_group' ? (
                        <Unlock className="h-3 w-3 text-emerald-400" />
                      ) : item.actionType === 'close_group' ? (
                        <Lock className="h-3 w-3 text-amber-400" />
                      ) : item.actionType === 'update_meta' ? (
                        <Layers className="h-3 w-3 text-sky-400" />
                      ) : (
                        <Send className="h-3 w-3 text-emerald-400" />
                      )}
                      <span>
                        {item.actionType === 'update_meta'
                          ? 'Capa e nome'
                          : item.actionType === 'open_group'
                            ? 'Abrir grupo'
                            : item.actionType === 'close_group'
                              ? 'Fechar grupo'
                              : 'Mensagem'}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-1 text-xs font-semibold text-zinc-100">
                      {getItemTitle(item)}
                    </p>
                    {!isFar && (
                      <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-zinc-400">
                        {getItemPreview(item)}
                      </p>
                    )}
                  </div>
                </div>
              );
            }),
          )}
        </div>
      </div>

      {/* Drag Ghost */}
      {railDrag && (
        <div
          style={{ position: 'fixed', left: railDrag.x + 12, top: railDrag.y + 12 }}
          className="pointer-events-none z-[90] rounded-xl border border-emerald-500/60 bg-[#111114]/95 px-3 py-2 text-xs font-semibold text-emerald-300 shadow-2xl"
        >
          + {railDrag.label}
        </div>
      )}

      {/* Right-Click Context Menu (Card) */}
      {contextMenu && (
        <div
          style={{ position: 'fixed', left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
          className="z-[95] min-w-[175px] rounded-xl border border-zinc-700 bg-[#111114] p-1 shadow-2xl"
        >
          <button
            type="button"
            onClick={() => {
              onEdit(contextMenu.item);
              setContextMenu(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-zinc-200 hover:bg-zinc-800"
          >
            <Pencil className="h-3.5 w-3.5 text-emerald-400" />
            Editar
          </button>
          <button
            type="button"
            onClick={() => {
              onDuplicate(contextMenu.item);
              setContextMenu(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-zinc-200 hover:bg-zinc-800"
          >
            <Copy className="h-3.5 w-3.5 text-sky-400" />
            Duplicar (+1 dia)
          </button>
          {onRunNow && (contextMenu.item.status === 'pending' || contextMenu.item.status === 'failed') && (
            <button
              type="button"
              onClick={() => {
                onRunNow(contextMenu.item);
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-amber-300 hover:bg-amber-500/15"
            >
              <Play className="h-3.5 w-3.5" />
              Enviar agora
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onDelete(contextMenu.item);
              setContextMenu(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-rose-300 hover:bg-rose-500/15"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Excluir
          </button>
        </div>
      )}

      {/* Right-Click Context Menu (Day Pill) */}
      {dayMenu && onDuplicateDay && (
        <div
          style={{ position: 'fixed', left: dayMenu.x, top: dayMenu.y }}
          onClick={(e) => e.stopPropagation()}
          className="z-[95] min-w-[205px] rounded-xl border border-zinc-700 bg-[#111114] p-1 shadow-2xl"
        >
          <p className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Dia {dayMenu.dayIndex + 1} · {dayMenu.day.label} ({dayMenu.day.items.length})
          </p>
          <button
            type="button"
            onClick={() => {
              onDuplicateDay(dayMenu.day.items, `Dia ${dayMenu.dayIndex + 1} (${dayMenu.day.label})`);
              setDayMenu(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-emerald-300 hover:bg-emerald-500/15"
          >
            <Copy className="h-3.5 w-3.5" />
            Duplicar dia (+1 dia)
          </button>
        </div>
      )}
    </div>
  );
}
