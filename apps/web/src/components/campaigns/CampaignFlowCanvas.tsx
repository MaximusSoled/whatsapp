'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlarmClock,
  Copy,
  Link2,
  Lock,
  Maximize2,
  MessageCircle,
  Minus,
  PanelLeftOpen,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Settings,
  Trash2,
  Type,
  Unlock,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import type { CampaignDetail, ScheduleItem } from './types';

type QuickDropKind = 'send_message' | 'update_meta' | 'open_group' | 'close_group' | 'timer';

interface CampaignFlowCanvasProps {
  campaign: CampaignDetail;
  schedules: ScheduleItem[];
  onEdit: (item: ScheduleItem) => void;
  onEditTimer?: (item: ScheduleItem) => void;
  onDuplicate: (item: ScheduleItem) => void | Promise<ScheduleItem | null | void>;
  onDelete: (item: ScheduleItem) => void;
  onQuickCreate: (kind: QuickDropKind, suggestedDateIso?: string, suggestedPhaseTag?: string) => void;
  onRunNow?: (item: ScheduleItem) => void;
  onDuplicateDay?: (dayItems: ScheduleItem[], dayLabel: string) => void;
  onOpenGroups?: () => void;
  onOpenSettings?: () => void;
  onOpenFullScreen?: () => void;
  fullScreen?: boolean;
  phaseFilter?: string;
  onSynced?: () => void;
  onFeedback?: (fb: { type: 'ok' | 'err'; text: string }) => void;
  resetSignal?: number;
  undoSignal?: number;
  onUndoAvailableChange?: (canUndo: boolean) => void;
  focusScheduleId?: string | null;
  onFocusHandled?: () => void;
}

interface NodePos {
  x: number;
  y: number;
}

interface LocalNote {
  id: string;
  x: number;
  y: number;
  text: string;
}

interface EdgeOverride {
  id: string;
  from: string;
  to: string;
}

interface CanvasSnapshot {
  positions: Record<string, NodePos>;
  removedDefaultEdges: string[];
  customEdges: EdgeOverride[];
  notes: LocalNote[];
}

interface DayGroup {
  dayKey: string;
  label: string;
  subtitle: string;
  items: ScheduleItem[];
}

const NODE_W = 190;
const ICON_SIZE = 54;
const PORT_OFFSET_X = NODE_W / 2 + ICON_SIZE / 2 + 12; // 134 — matches prototype portPos exactly
const PORT_OFFSET_Y = ICON_SIZE / 2; // 27
const MIN_ZOOM = 0.12;
const MAX_ZOOM = 1.6;

function formatDateTimeFull(iso: string): string {
  const d = new Date(iso);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

function formatDateTimeShort(iso: string): string {
  const d = new Date(iso);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm} · ${hh}:${min}`;
}

function formatRecurrenceLabel(rule?: string | null): string {
  if (rule === 'daily') return 'Dom. a Sáb.';
  if (rule === 'weekdays') return 'Seg. a Sex.';
  if (rule === 'weekly') return 'Semanal';
  return 'Uma vez';
}

function getActionGroupCount(item: ScheduleItem, totalGroups: number): number {
  const targetIds = item.payload?.targetGroupIds;
  if (Array.isArray(targetIds) && targetIds.length > 0) return targetIds.length;
  return totalGroups;
}

function getSemaphoreCounts(
  item: ScheduleItem,
  targetCount: number,
  connected: boolean,
): { queued: number; ok: number; fail: number } {
  if (!connected) return { queued: 0, ok: 0, fail: 0 };
  const rep = item.payload?.executionReport;
  if (rep) {
    const delivered = Math.max(0, rep.delivered ?? 0);
    const failed = Math.max(0, rep.failed ?? 0);
    const queued = item.status === 'pending' ? Math.max(0, targetCount - delivered - failed) : 0;
    return { queued, ok: delivered, fail: failed };
  }
  if (item.status === 'done') return { queued: 0, ok: targetCount, fail: 0 };
  if (item.status === 'failed') return { queued: 0, ok: 0, fail: Math.max(1, targetCount) };
  return { queued: targetCount, ok: 0, fail: 0 };
}

function isMentionAll(item: ScheduleItem): boolean {
  if (item.payload?.mentionAll) return true;
  if (Array.isArray(item.payload?.blocks)) {
    return item.payload.blocks.some((b) => Boolean(b.mentionAll));
  }
  return false;
}

function getBlockCount(item: ScheduleItem): number {
  return Array.isArray(item.payload?.blocks) ? item.payload.blocks.length : 0;
}

function isStandaloneTimerDraft(item: ScheduleItem): boolean {
  if (item.actionType !== 'send_message') return false;
  const p = item.payload;
  const hasText = Boolean(p?.text?.trim());
  const hasFile = Boolean(p?.fileUrl?.trim());
  const hasBlocks =
    Array.isArray(p?.blocks) &&
    p.blocks.some((b) => Boolean(b.text?.trim() || b.fileUrl?.trim() || b.choices?.length));
  return (
    !hasText &&
    !hasFile &&
    !hasBlocks &&
    p?.disconnected === true &&
    p?.targetFilter === 'paused'
  );
}

function isStandaloneActionDraft(item: ScheduleItem): boolean {
  return item.payload?.standaloneAction === true;
}

function isStandaloneTimerNode(item: ScheduleItem): boolean {
  return item.payload?.standaloneTimer === true || isStandaloneTimerDraft(item);
}

/**
 * Walks backwards through visible edges (cycle-safe) to locate the nearest node
 * that carries a real scheduled timestamp (a timer node or an already-scheduled action).
 * Never treats an unscheduled standalone action as a valid time source.
 */
function findUpstreamScheduleSource(
  startNodeId: string,
  edges: Array<{ from: string; to: string }>,
  schedulesById: Map<string, ScheduleItem>,
  includeSelf = true,
): ScheduleItem | null {
  const incoming = new Map<string, string[]>();
  for (const e of edges) {
    const arr = incoming.get(e.to) || [];
    arr.push(e.from);
    incoming.set(e.to, arr);
  }
  const visited = new Set<string>([startNodeId]);
  const queue: string[] = includeSelf ? [startNodeId] : [...(incoming.get(startNodeId) || [])];
  for (const q of queue) visited.add(q);

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur.startsWith('timer_')) {
      const it = schedulesById.get(cur.slice(6));
      if (it && Number.isFinite(new Date(it.scheduledFor).getTime())) return it;
    } else if (cur.startsWith('action_')) {
      const it = schedulesById.get(cur.slice(7));
      if (it && Number.isFinite(new Date(it.scheduledFor).getTime())) {
        const isUnscheduledStandalone =
          isStandaloneActionDraft(it) &&
          it.status !== 'done' &&
          (it.payload?.targetFilter === 'paused' || it.payload?.disconnected === true);
        if (!isUnscheduledStandalone) return it;
      }
    }
    for (const prev of incoming.get(cur) || []) {
      if (!visited.has(prev)) {
        visited.add(prev);
        queue.push(prev);
      }
    }
  }
  return null;
}

function computeReachableFromCampaign(edges: Array<{ from: string; to: string }>): Set<string> {
  const adj = new Map<string, string[]>();
  for (const e of edges) {
    const arr = adj.get(e.from) || [];
    arr.push(e.to);
    adj.set(e.from, arr);
  }
  const visited = new Set<string>(['campaign']);
  const stack = ['campaign'];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    for (const next of adj.get(cur) || []) {
      if (!visited.has(next)) {
        visited.add(next);
        stack.push(next);
      }
    }
  }
  return visited;
}

function collectDownstreamNodes(
  startNodeId: string,
  edges: Array<{ from: string; to: string }>,
): string[] {
  const adj = new Map<string, string[]>();
  for (const e of edges) {
    const arr = adj.get(e.from) || [];
    arr.push(e.to);
    adj.set(e.from, arr);
  }
  const visited = new Set<string>([startNodeId]);
  const queue = [startNodeId];
  const result: string[] = [];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const next of adj.get(cur) || []) {
      if (!visited.has(next)) {
        visited.add(next);
        result.push(next);
        queue.push(next);
      }
    }
  }
  return result;
}

function getDayShortLabel(day: DayGroup, rowIdx: number): string {
  const rawTitle = day.items[0]?.payload?.title?.trim() || '';
  const cleaned = rawTitle
    .replace(/^dia\s*\d+\s*[-—:·]?\s*/i, '')
    .trim()
    .slice(0, 22);
  const isGeneric = /^(hor[aá]rio programado|nova mensagem|mensagem|em espera)$/i.test(cleaned);
  const base = `DIA ${rowIdx + 1} · ${day.label.toUpperCase()}`;
  return cleaned && !isGeneric ? `${base} · ${cleaned.toUpperCase()}` : base;
}

function cubicWire(x1: number, y1: number, x2: number, y2: number, isCampEdge: boolean): string {
  const dx = isCampEdge
    ? Math.max(58, Math.min(115, Math.abs(x2 - x1) * 0.58))
    : Math.max(40, Math.abs(x2 - x1) * 0.45);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

export function CampaignFlowCanvas({
  campaign,
  schedules,
  onEdit,
  onEditTimer,
  onDuplicate,
  onDelete,
  onQuickCreate,
  onRunNow,
  onDuplicateDay,
  onOpenGroups,
  onOpenSettings,
  onOpenFullScreen,
  fullScreen = false,
  phaseFilter = 'all',
  onSynced,
  onFeedback,
  resetSignal,
  undoSignal,
  onUndoAvailableChange,
  focusScheduleId,
  onFocusHandled,
}: CampaignFlowCanvasProps) {
  const storageKey = `zl_grp_canvas_v2_${campaign.id}`;
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const dragMovedRef = useRef(false);
  const lastResetRef = useRef<number | undefined>(resetSignal);
  const lastUndoRef = useRef<number | undefined>(undoSignal);
  const hydratedRef = useRef(false);
  const skipNextSaveRef = useRef(true);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [syncStatus, setSyncStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  const [zoom, setZoom] = useState(0.86);
  const [pan, setPan] = useState<NodePos>({ x: 24, y: 20 });

  const [positions, setPositions] = useState<Record<string, NodePos>>({});
  const [removedDefaultEdges, setRemovedDefaultEdges] = useState<string[]>([]);
  const [customEdges, setCustomEdges] = useState<EdgeOverride[]>([]);
  const [notes, setNotes] = useState<LocalNote[]>([]);
  const [undoStack, setUndoStack] = useState<CanvasSnapshot[]>([]);

  const [pulsedId, setPulsedId] = useState<string | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);

  const [draggingNode, setDraggingNode] = useState<{
    id: string;
    isNote?: boolean;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    moved: boolean;
    snapshot: CanvasSnapshot;
  } | null>(null);

  const [panning, setPanning] = useState<{
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const [connectingFrom, setConnectingFrom] = useState<string | null>(null);
  const [mouseCanvas, setMouseCanvas] = useState<NodePos>({ x: 0, y: 0 });

  const [railDrag, setRailDrag] = useState<{
    kind: QuickDropKind | 'timer' | 'campaign' | 'note';
    label: string;
    startX: number;
    startY: number;
    x: number;
    y: number;
    moved: boolean;
  } | null>(null);
  const [isOverCanvas, setIsOverCanvas] = useState(false);
  const [dropTargetDayKey, setDropTargetDayKey] = useState<string | null>(null);

  const ghostRef = useRef<HTMLDivElement | null>(null);
  const ghostTextRef = useRef<HTMLSpanElement | null>(null);
  const draggingNodeRef = useRef(draggingNode);
  const panningRef = useRef(panning);
  const connectingFromRef = useRef(connectingFrom);
  const railDragRef = useRef(railDrag);
  const zoomRef = useRef(zoom);
  const panRef = useRef(pan);
  const isOverCanvasRef = useRef(false);
  const dropTargetDayKeyRef = useRef<string | null>(null);
  const dayGroupsRef = useRef<DayGroup[]>([]);
  const getPosRef = useRef<(id: string) => NodePos>(() => ({ x: 100, y: 100 }));
  const phaseFilterRef = useRef(phaseFilter);
  const onQuickCreateRef = useRef(onQuickCreate);
  const onOpenSettingsRef = useRef(onOpenSettings);

  const [nodeMenu, setNodeMenu] = useState<{
    nodeId: string;
    item?: ScheduleItem;
    noteId?: string;
    x: number;
    y: number;
  } | null>(null);

  const [edgeMenu, setEdgeMenu] = useState<{
    edgeId: string;
    isDefault: boolean;
    x: number;
    y: number;
  } | null>(null);

  const [dayMenu, setDayMenu] = useState<{
    day: DayGroup;
    dayIndex: number;
    x: number;
    y: number;
  } | null>(null);

  const [mobileRailOpen, setMobileRailOpen] = useState(false);

  // Persist strictly per campaignId (MUST-16)
  const snapshotNow = useCallback(
    (): CanvasSnapshot => ({
      positions: { ...positions },
      removedDefaultEdges: [...removedDefaultEdges],
      customEdges: [...customEdges],
      notes: notes.map((n) => ({ ...n })),
    }),
    [positions, removedDefaultEdges, customEdges, notes],
  );

  const pushUndo = useCallback((snap?: CanvasSnapshot) => {
    setUndoStack((prev) => [...prev.slice(-29), snap ?? snapshotNow()]);
  }, [snapshotNow]);

  useEffect(() => {
    onUndoAvailableChange?.(undoStack.length > 0);
  }, [undoStack.length, onUndoAvailableChange]);

  // Load persisted canvas layout from server (one-time fallback to legacy localStorage)
  useEffect(() => {
    let active = true;
    hydratedRef.current = false;
    skipNextSaveRef.current = true;

    const applyState = (parsed: Partial<CanvasSnapshot>) => {
      setPositions(parsed.positions && typeof parsed.positions === 'object' ? parsed.positions : {});
      setRemovedDefaultEdges(
        Array.isArray(parsed.removedDefaultEdges) ? parsed.removedDefaultEdges : [],
      );
      setCustomEdges(Array.isArray(parsed.customEdges) ? parsed.customEdges : []);
      setNotes(Array.isArray(parsed.notes) ? parsed.notes : []);
    };

    apiFetch<{ canvasState: Partial<CanvasSnapshot> | null }>(
      `/api/campaigns/${campaign.id}/canvas-state`,
    )
      .then((res) => {
        if (!active) return;
        if (res.canvasState && typeof res.canvasState === 'object') {
          applyState(res.canvasState);
        } else {
          try {
            const raw = localStorage.getItem(storageKey);
            if (raw) {
              applyState(JSON.parse(raw) as Partial<CanvasSnapshot>);
            } else {
              applyState({});
            }
          } catch {
            applyState({});
          }
        }
      })
      .catch(() => {
        if (!active) return;
        try {
          const raw = localStorage.getItem(storageKey);
          if (raw) applyState(JSON.parse(raw) as Partial<CanvasSnapshot>);
        } catch {
          // ignore
        }
      })
      .finally(() => {
        if (!active) return;
        hydratedRef.current = true;
      });

    return () => {
      active = false;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [campaign.id, storageKey]);

  // Persist locally immediately and sync to server debounced (650ms)
  useEffect(() => {
    if (!hydratedRef.current) return;
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }
    const data: CanvasSnapshot = { positions, removedDefaultEdges, customEdges, notes };
    try {
      localStorage.setItem(storageKey, JSON.stringify(data));
    } catch {
      // ignore storage errors
    }

    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    setSyncStatus('saving');
    saveTimerRef.current = setTimeout(() => {
      apiFetch<{ ok: boolean; updatedCount?: number }>(
        `/api/campaigns/${campaign.id}/canvas-state`,
        {
          method: 'PUT',
          body: JSON.stringify(data),
        },
      )
        .then((res) => {
          setSyncStatus('saved');
          if ((res.updatedCount || 0) > 0) {
            onSynced?.();
          }
        })
        .catch((err) => {
          setSyncStatus('error');
          console.error('Erro ao salvar estado do canvas:', err);
        });
    }, 650);
  }, [campaign.id, storageKey, positions, removedDefaultEdges, customEdges, notes, onSynced]);

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setPositions(last.positions);
    setRemovedDefaultEdges(last.removedDefaultEdges);
    setCustomEdges(last.customEdges);
    setNotes(last.notes);

    // Resync pending standaloneAction nodes so Ctrl+Z never leaves them stuck in "Em espera · reconecte"
    const byId = new Map(schedules.map((s) => [s.id, s]));
    const removedSet = new Set(last.removedDefaultEdges);
    const restoredEdges: Array<{ from: string; to: string }> = [...last.customEdges];
    for (const item of schedules) {
      if (!isStandaloneActionDraft(item) && !isStandaloneTimerNode(item)) {
        const pairId = `def_timer_${item.id}__action_${item.id}`;
        if (!removedSet.has(pairId)) {
          restoredEdges.push({ from: `timer_${item.id}`, to: `action_${item.id}` });
        }
      }
    }
    const updates: Array<Promise<unknown>> = [];
    for (const act of schedules) {
      if (!isStandaloneActionDraft(act) || act.status !== 'pending') continue;
      const src = findUpstreamScheduleSource(`action_${act.id}`, restoredEdges, byId, false);
      if (src) {
        const isPast = new Date(src.scheduledFor).getTime() <= Date.now();
        const wantFilter = isPast ? ('paused' as const) : ('inherit' as const);
        if (act.payload?.disconnected || act.payload?.targetFilter !== wantFilter || act.scheduledFor !== src.scheduledFor) {
          updates.push(
            apiFetch(`/api/schedules/${act.id}`, {
              method: 'PATCH',
              body: JSON.stringify({
                scheduledFor: src.scheduledFor,
                recurrenceRule: src.recurrenceRule || 'none',
                payload: {
                  ...act.payload,
                  standaloneAction: true,
                  disconnected: false,
                  targetFilter: wantFilter,
                  expiresAt: src.payload?.expiresAt ?? null,
                },
              }),
            }),
          );
        }
      } else if (!act.payload?.disconnected || act.payload?.targetFilter !== 'paused') {
        updates.push(
          apiFetch(`/api/schedules/${act.id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              payload: {
                ...act.payload,
                standaloneAction: true,
                disconnected: true,
                targetFilter: 'paused' as const,
              },
            }),
          }),
        );
      }
    }
    if (updates.length > 0) {
      void Promise.all(updates)
        .then(() => onSynced?.())
        .catch(() => {});
    }
  }, [undoStack, schedules, onSynced]);

  useEffect(() => {
    if (undoSignal !== undefined && undoSignal !== lastUndoRef.current) {
      lastUndoRef.current = undoSignal;
      handleUndo();
    }
  }, [undoSignal, handleUndo]);

  // Keyboard shortcuts (Ctrl+Z ignored inside inputs/textareas/contentEditable)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey && !isEditable) {
        e.preventDefault();
        handleUndo();
      } else if (e.key === 'Escape') {
        railDragRef.current = null;
        isOverCanvasRef.current = false;
        dropTargetDayKeyRef.current = null;
        setRailDrag(null);
        setIsOverCanvas(false);
        setDropTargetDayKey(null);
        setConnectingFrom(null);
        setNodeMenu(null);
        setEdgeMenu(null);
        setDayMenu(null);
        setEditingNoteId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo]);

  // Group real schedules by day
  const dayGroups = useMemo<DayGroup[]>(() => {
    const sorted = [...schedules].sort((a, b) => {
      const diff = new Date(a.scheduledFor).getTime() - new Date(b.scheduledFor).getTime();
      if (diff !== 0) return diff;
      const aRank = isStandaloneTimerNode(a) ? 0 : isStandaloneActionDraft(a) ? 2 : 1;
      const bRank = isStandaloneTimerNode(b) ? 0 : isStandaloneActionDraft(b) ? 2 : 1;
      return aRank - bRank;
    });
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
          label: d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }),
          subtitle: d.toLocaleDateString('pt-BR', { weekday: 'short' }),
          items: [item],
        });
      }
    }
    return Array.from(map.values());
  }, [schedules]);

  // Default prototype-faithful layout positions
  const defaultPositions = useMemo(() => {
    const map: Record<string, NodePos> = {};
    const totalHeight = Math.max(1, dayGroups.length) * 205;
    map.campaign = { x: 24, y: Math.max(100, Math.round(totalHeight / 2 - 60)) };

    dayGroups.forEach((day, rowIdx) => {
      const rowY = 76 + rowIdx * 205;
      let xCursor = 295;
      day.items.forEach((item) => {
        if (isStandaloneTimerDraft(item)) {
          map[`timer_${item.id}`] = { x: xCursor, y: rowY };
          xCursor += 230;
        } else if (isStandaloneActionDraft(item)) {
          map[`action_${item.id}`] = { x: xCursor, y: rowY };
          xCursor += 230;
        } else {
          map[`timer_${item.id}`] = { x: xCursor, y: rowY };
          map[`action_${item.id}`] = { x: xCursor + 225, y: rowY };
          xCursor += 455;
        }
      });
    });
    return map;
  }, [dayGroups]);

  // Avoid spawning brand-new nodes directly on top of already-positioned/organized cards
  useEffect(() => {
    if (!hydratedRef.current || Object.keys(positions).length === 0) return;
    const missing: Array<{ id: string; preferred: NodePos }> = [];
    for (const day of dayGroups) {
      for (const item of day.items) {
        const ids = isStandaloneActionDraft(item)
          ? [`action_${item.id}`]
          : isStandaloneTimerDraft(item)
            ? [`timer_${item.id}`]
            : [`timer_${item.id}`, `action_${item.id}`];
        for (const nid of ids) {
          if (!positions[nid] && defaultPositions[nid]) {
            missing.push({ id: nid, preferred: defaultPositions[nid] });
          }
        }
      }
    }
    if (missing.length === 0) return;

    const occupied: NodePos[] = Object.values(positions);
    const collides = (x: number, y: number) =>
      occupied.some((p) => Math.abs(p.x - x) < 210 && Math.abs(p.y - y) < 165);
    const updates: Record<string, NodePos> = {};

    for (const m of missing) {
      let x = m.preferred.x;
      let y = m.preferred.y;
      if (collides(x, y)) {
        let placed = false;
        for (let step = 0; step < 5; step++) {
          x += 235;
          if (!collides(x, y)) {
            placed = true;
            break;
          }
        }
        if (!placed) {
          const maxY = occupied.reduce((acc, p) => Math.max(acc, p.y), 76);
          x = 295;
          y = maxY + 205;
        }
      }
      updates[m.id] = { x, y };
      occupied.push({ x, y });
    }

    if (Object.keys(updates).length > 0) {
      setPositions((prev) => ({ ...updates, ...prev }));
    }
  }, [dayGroups, defaultPositions, positions]);

  const phaseOffsetY = useMemo(() => {
    if (phaseFilter === 'all' || dayGroups.length === 0) return 0;
    let minY = Number.POSITIVE_INFINITY;
    for (const day of dayGroups) {
      for (const item of day.items) {
        const tp = positions[`timer_${item.id}`] || defaultPositions[`timer_${item.id}`];
        const ap = positions[`action_${item.id}`] || defaultPositions[`action_${item.id}`];
        if (tp && Number.isFinite(tp.y)) minY = Math.min(minY, tp.y);
        if (ap && Number.isFinite(ap.y)) minY = Math.min(minY, ap.y);
      }
    }
    return Number.isFinite(minY) ? minY - 82 : 0;
  }, [phaseFilter, dayGroups, positions, defaultPositions]);

  useEffect(() => {
    setPan({ x: 24, y: 20 });
  }, [phaseFilter]);

  const getPos = useCallback(
    (id: string): NodePos => {
      const p = positions[id] || defaultPositions[id] || { x: 100, y: 100 };
      const rawX = Number.isFinite(p.x) ? p.x : 100;
      const rawY = Number.isFinite(p.y) ? p.y : 100;
      if (id === 'campaign' || phaseOffsetY === 0) {
        return { x: rawX, y: rawY };
      }
      return { x: rawX, y: rawY - phaseOffsetY };
    },
    [positions, defaultPositions, phaseOffsetY],
  );

  // Build visible edges (default chain + manual overrides)
  const visibleEdges = useMemo(() => {
    const removed = new Set(removedDefaultEdges);
    const list: Array<{ id: string; from: string; to: string; isDefault: boolean }> = [];

    for (const day of dayGroups) {
      const chainableItems = day.items.filter((it) => !isStandaloneActionDraft(it) && !isStandaloneTimerNode(it));
      const first = chainableItems[0];
      if (first) {
        const edgeId = `def_camp__timer_${first.id}`;
        if (!removed.has(edgeId)) {
          list.push({ id: edgeId, from: 'campaign', to: `timer_${first.id}`, isDefault: true });
        }
      }
      chainableItems.forEach((item, idx) => {
        const timerOnly = isStandaloneTimerDraft(item);
        if (!timerOnly) {
          const pairId = `def_timer_${item.id}__action_${item.id}`;
          if (!removed.has(pairId)) {
            list.push({
              id: pairId,
              from: `timer_${item.id}`,
              to: `action_${item.id}`,
              isDefault: true,
            });
          }
        }
        const next = chainableItems[idx + 1];
        if (next) {
          const fromNode = timerOnly ? `timer_${item.id}` : `action_${item.id}`;
          const chainId = `def_${fromNode}__timer_${next.id}`;
          if (!removed.has(chainId)) {
            list.push({
              id: chainId,
              from: fromNode,
              to: `timer_${next.id}`,
              isDefault: true,
            });
          }
        }
      });
    }

    const validIds = new Set<string>(['campaign']);
    for (const day of dayGroups) {
      for (const item of day.items) {
        const timerOnly = isStandaloneTimerDraft(item);
        const actionOnly = isStandaloneActionDraft(item);
        if (!actionOnly) validIds.add(`timer_${item.id}`);
        if (!timerOnly) validIds.add(`action_${item.id}`);
      }
    }

    for (const ce of customEdges) {
      if (validIds.has(ce.from) && validIds.has(ce.to)) {
        list.push({ id: ce.id, from: ce.from, to: ce.to, isDefault: false });
      }
    }

    return list;
  }, [dayGroups, removedDefaultEdges, customEdges]);

  const schedulesById = useMemo(() => {
    const m = new Map<string, ScheduleItem>();
    for (const s of schedules) m.set(s.id, s);
    return m;
  }, [schedules]);

  // Reachability check for honest dimmed state (NO-07)
  const connectedNodeIds = useMemo(
    () => computeReachableFromCampaign(visibleEdges),
    [visibleEdges],
  );

  const stageBounds = useMemo(() => {
    const cp = getPos('campaign');
    let minX = cp.x;
    let minY = cp.y;
    let maxX = Math.max(1600, cp.x + NODE_W + 240);
    let maxY = Math.max(820, cp.y + 220);
    for (const day of dayGroups) {
      for (const item of day.items) {
        const tp = getPos(`timer_${item.id}`);
        const ap = getPos(`action_${item.id}`);
        minX = Math.min(minX, tp.x, ap.x);
        minY = Math.min(minY, tp.y - 46, ap.y - 46);
        maxX = Math.max(maxX, ap.x + NODE_W + 260, tp.x + NODE_W + 260);
        maxY = Math.max(maxY, ap.y + 220, tp.y + 220);
      }
    }
    for (const n of notes) {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + 260);
      maxY = Math.max(maxY, n.y + 180);
    }
    return { minX, minY, w: maxX, h: maxY };
  }, [dayGroups, notes, getPos]);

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

  // Keep latest values in refs so pointer listeners never rebind per pixel
  draggingNodeRef.current = draggingNode;
  panningRef.current = panning;
  connectingFromRef.current = connectingFrom;
  railDragRef.current = railDrag;
  zoomRef.current = zoom;
  panRef.current = pan;
  dayGroupsRef.current = dayGroups;
  getPosRef.current = getPos;
  phaseFilterRef.current = phaseFilter;
  onQuickCreateRef.current = onQuickCreate;
  onOpenSettingsRef.current = onOpenSettings;
  const pushUndoRef = useRef(pushUndo);
  pushUndoRef.current = pushUndo;

  const findTargetDay = useCallback((canvasY: number) => {
    const days = dayGroupsRef.current;
    if (days.length === 0) return null;
    let best: { day: DayGroup; rowIdx: number; dist: number } | null = null;
    for (let i = 0; i < days.length; i += 1) {
      const day = days[i];
      const first = day.items[0];
      if (!first) continue;
      const tp = getPosRef.current(`timer_${first.id}`);
      const rowTop = tp.y - 52;
      const rowBottom = tp.y + 148;
      const dist = canvasY < rowTop ? rowTop - canvasY : canvasY > rowBottom ? canvasY - rowBottom : 0;
      if (dist <= 150 && (!best || dist < best.dist)) {
        best = { day, rowIdx: i, dist };
      }
    }
    if (!best) return null;

    const lastItem = best.day.items[best.day.items.length - 1];
    const baseDate = new Date(lastItem.scheduledFor);
    let suggestedDate = new Date(baseDate.getTime() + 60 * 60 * 1000);
    // Keep drop on the same local calendar day as the lane
    if (
      suggestedDate.getFullYear() !== baseDate.getFullYear() ||
      suggestedDate.getMonth() !== baseDate.getMonth() ||
      suggestedDate.getDate() !== baseDate.getDate()
    ) {
      suggestedDate = new Date(baseDate);
      suggestedDate.setHours(23, 30, 0, 0);
    }

    let suggestedPhaseTag = phaseFilterRef.current !== 'all' ? phaseFilterRef.current : undefined;
    if (!suggestedPhaseTag) {
      const counts = new Map<string, number>();
      for (const it of best.day.items) {
        const tag = it.payload?.phaseTag?.trim();
        if (tag) counts.set(tag, (counts.get(tag) || 0) + 1);
      }
      let bestTag: string | undefined;
      let bestCount = 0;
      for (const [tag, c] of counts.entries()) {
        if (c > bestCount) {
          bestCount = c;
          bestTag = tag;
        }
      }
      suggestedPhaseTag = bestTag;
    }

    return {
      dayKey: best.day.dayKey,
      label: `Dia ${best.rowIdx + 1} (${best.day.label})`,
      suggestedDateIso: suggestedDate.toISOString(),
      suggestedPhaseTag,
    };
  }, []);

  const startRailDrag = useCallback(
    (
      kind: QuickDropKind | 'timer' | 'campaign' | 'note',
      label: string,
      e: React.PointerEvent<HTMLButtonElement>,
    ) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const next = {
        kind,
        label,
        startX: e.clientX,
        startY: e.clientY,
        x: e.clientX,
        y: e.clientY,
        moved: false,
      };
      railDragRef.current = next;
      isOverCanvasRef.current = false;
      dropTargetDayKeyRef.current = null;
      setRailDrag(next);
      setIsOverCanvas(false);
      setDropTargetDayKey(null);
      setMobileRailOpen(false);
    },
    [],
  );

  const isInteracting = Boolean(draggingNode || panning || railDrag || connectingFrom);

  // Stable global pointer drag handlers (never rebind mid-drag)
  useEffect(() => {
    if (!isInteracting) return;

    const clearAllInteractions = () => {
      draggingNodeRef.current = null;
      panningRef.current = null;
      connectingFromRef.current = null;
      railDragRef.current = null;
      isOverCanvasRef.current = false;
      dropTargetDayKeyRef.current = null;
      setDraggingNode(null);
      setPanning(null);
      setConnectingFrom(null);
      setRailDrag(null);
      setIsOverCanvas(false);
      setDropTargetDayKey(null);
    };

    const onMove = (e: PointerEvent) => {
      const dn = draggingNodeRef.current;
      const pn = panningRef.current;
      const rd = railDragRef.current;
      const cf = connectingFromRef.current;
      const curZoom = zoomRef.current;
      const curPan = panRef.current;

      if (dn) {
        const dx = (e.clientX - dn.startClientX) / curZoom;
        const dy = (e.clientY - dn.startClientY) / curZoom;
        const moved = dn.moved || Math.abs(dx) > 3 || Math.abs(dy) > 3;
        if (moved) {
          dragMovedRef.current = true;
          dn.moved = true;
        }
        if (dn.isNote) {
          setNotes((prev) =>
            prev.map((n) =>
              n.id === dn.id ? { ...n, x: dn.origX + dx, y: dn.origY + dy } : n,
            ),
          );
        } else {
          setPositions((prev) => ({
            ...prev,
            [dn.id]: { x: dn.origX + dx, y: dn.origY + dy },
          }));
        }
      } else if (pn) {
        setPan({
          x: pn.origX + (e.clientX - pn.startClientX),
          y: pn.origY + (e.clientY - pn.startClientY),
        });
      } else if (rd) {
        if (!rd.moved && Math.hypot(e.clientX - rd.startX, e.clientY - rd.startY) > 6) {
          rd.moved = true;
        }
        rd.x = e.clientX;
        rd.y = e.clientY;
        if (ghostRef.current) {
          ghostRef.current.style.transform = `translate3d(${e.clientX - 24}px, ${e.clientY - 24}px, 0)`;
        }
        const rect = viewportRef.current?.getBoundingClientRect();
        const over = Boolean(
          rect &&
            e.clientX >= rect.left &&
            e.clientX <= rect.right &&
            e.clientY >= rect.top &&
            e.clientY <= rect.bottom,
        );
        if (over !== isOverCanvasRef.current) {
          isOverCanvasRef.current = over;
          setIsOverCanvas(over);
        }
        let nextDayKey: string | null = null;
        let ghostLabel = rd.label;
        if (over && rect && rd.kind !== 'note' && rd.kind !== 'campaign') {
          const canvasY = (e.clientY - rect.top - curPan.y) / curZoom;
          const target = findTargetDay(canvasY);
          if (target) {
            nextDayKey = target.dayKey;
            ghostLabel = `${rd.label} · ${target.label}`;
          }
        }
        if (ghostTextRef.current) {
          ghostTextRef.current.textContent = ghostLabel;
        }
        if (nextDayKey !== dropTargetDayKeyRef.current) {
          dropTargetDayKeyRef.current = nextDayKey;
          setDropTargetDayKey(nextDayKey);
        }
      } else if (cf) {
        const rect = viewportRef.current?.getBoundingClientRect();
        if (rect) {
          setMouseCanvas({
            x: (e.clientX - rect.left - curPan.x) / curZoom,
            y: (e.clientY - rect.top - curPan.y) / curZoom,
          });
        }
      }
    };

    const onUp = (e: PointerEvent) => {
      const dn = draggingNodeRef.current;
      const pn = panningRef.current;
      const rd = railDragRef.current;
      const cf = connectingFromRef.current;
      const curZoom = zoomRef.current;
      const curPan = panRef.current;

      if (dn) {
        if (dn.moved) {
          pushUndoRef.current(dn.snapshot);
          setTimeout(() => {
            dragMovedRef.current = false;
          }, 0);
        } else {
          dragMovedRef.current = false;
        }
        draggingNodeRef.current = null;
        setDraggingNode(null);
      }
      if (pn) {
        panningRef.current = null;
        setPanning(null);
      }
      if (cf) {
        connectingFromRef.current = null;
        setConnectingFrom(null);
      }
      if (rd) {
        const rect = viewportRef.current?.getBoundingClientRect();
        const insideCanvas = Boolean(
          rect &&
            e.clientX >= rect.left &&
            e.clientX <= rect.right &&
            e.clientY >= rect.top &&
            e.clientY <= rect.bottom,
        );
        const isClick = !rd.moved && Math.hypot(e.clientX - rd.startX, e.clientY - rd.startY) <= 6;

        railDragRef.current = null;
        isOverCanvasRef.current = false;
        dropTargetDayKeyRef.current = null;
        setRailDrag(null);
        setIsOverCanvas(false);
        setDropTargetDayKey(null);

        if (insideCanvas || isClick) {
          if (rd.kind === 'note') {
            pushUndoRef.current();
            const nx =
              insideCanvas && rect
                ? Math.round((e.clientX - rect.left - curPan.x) / curZoom) - 95
                : Math.round(((rect?.width || 600) / 2 - curPan.x) / curZoom) - 95;
            const ny =
              insideCanvas && rect
                ? Math.round((e.clientY - rect.top - curPan.y) / curZoom) - 24
                : Math.round(((rect?.height || 400) / 2 - curPan.y) / curZoom) - 24;
            const newId = `note_${Date.now().toString(36)}`;
            setNotes((prev) => [...prev, { id: newId, x: nx, y: ny, text: 'Nota da equipe...' }]);
            setEditingNoteId(newId);
          } else if (rd.kind === 'campaign') {
            onOpenSettingsRef.current?.();
          } else {
            const target =
              insideCanvas && rect
                ? findTargetDay((e.clientY - rect.top - curPan.y) / curZoom)
                : null;
            const fallbackDate = new Date(Date.now() + 3600_000).toISOString();
            const fallbackPhase = phaseFilterRef.current !== 'all' ? phaseFilterRef.current : undefined;
            onQuickCreateRef.current(
              rd.kind,
              target?.suggestedDateIso || fallbackDate,
              target?.suggestedPhaseTag || fallbackPhase,
            );
          }
        }
      }
    };

    const onCancel = () => {
      clearAllInteractions();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('blur', onCancel);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('blur', onCancel);
    };
  }, [isInteracting, findTargetDay]);

  // Close menus on outside click
  useEffect(() => {
    if (!nodeMenu && !edgeMenu && !dayMenu) return;
    const close = () => {
      setNodeMenu(null);
      setEdgeMenu(null);
      setDayMenu(null);
    };
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [nodeMenu, edgeMenu, dayMenu]);

  function fitAll() {
    const el = viewportRef.current;
    if (!el) return;
    const isMobile = el.clientWidth < 640;
    const topPad = isMobile ? 76 : 20;
    const sidePad = isMobile ? 16 : 24;
    const contentW = Math.max(480, stageBounds.w - Math.min(0, stageBounds.minX));
    const contentH = Math.max(320, stageBounds.h - Math.min(0, stageBounds.minY));
    const fitW = (el.clientWidth - sidePad * 2) / contentW;
    const fitH = (el.clientHeight - topPad - 24) / contentH;
    const nextZoom = Math.max(MIN_ZOOM, Math.min(1, Math.min(fitW, fitH)));
    setZoom(Number(nextZoom.toFixed(2)));
    setPan({
      x: sidePad - Math.min(0, stageBounds.minX) * nextZoom,
      y: topPad - Math.min(0, stageBounds.minY) * nextZoom,
    });
  }

  function resetLayout() {
    pushUndo();
    // Preserve ALL manual connections (customEdges & removedDefaultEdges)!
    // Lay out nodes cleanly using cycle-safe topological chains following visibleEdges.
    const allNodeIds: string[] = [];
    for (const day of dayGroups) {
      for (const item of day.items) {
        if (!isStandaloneActionDraft(item)) allNodeIds.push(`timer_${item.id}`);
        if (!isStandaloneTimerDraft(item)) allNodeIds.push(`action_${item.id}`);
      }
    }
    const validSet = new Set(allNodeIds);
    const outAdj = new Map<string, string[]>();
    const inDeg = new Map<string, number>();
    for (const nid of allNodeIds) inDeg.set(nid, 0);
    for (const e of visibleEdges) {
      if (e.from !== 'campaign' && !validSet.has(e.from)) continue;
      if (!validSet.has(e.to)) continue;
      const arr = outAdj.get(e.from) || [];
      arr.push(e.to);
      outAdj.set(e.from, arr);
      inDeg.set(e.to, (inDeg.get(e.to) || 0) + 1);
    }

    const nextPos: Record<string, NodePos> = {};
    const placed = new Set<string>();
    const ROW_H = 205;
    const COL_W = 235;
    let rowIdx = 0;

    const placeChainFrom = (rootId: string) => {
      if (placed.has(rootId)) return;
      const rowY = 76 + rowIdx * ROW_H;
      let col = 0;
      const stack: Array<{ id: string; col: number }> = [{ id: rootId, col: 0 }];
      while (stack.length > 0) {
        const cur = stack.shift()!;
        if (placed.has(cur.id)) continue;
        placed.add(cur.id);
        nextPos[cur.id] = { x: 295 + cur.col * COL_W, y: rowY };
        col = Math.max(col, cur.col);
        const children = (outAdj.get(cur.id) || []).filter((cid) => !placed.has(cid));
        children.forEach((cid, i) => {
          if (i === 0) {
            stack.push({ id: cid, col: cur.col + 1 });
          } else {
            // Secondary branch gets its own row cleanly underneath
            rowIdx += 1;
            const branchY = 76 + rowIdx * ROW_H;
            let bCol = cur.col + 1;
            let bCur: string | undefined = cid;
            while (bCur && !placed.has(bCur)) {
              placed.add(bCur);
              nextPos[bCur] = { x: 295 + bCol * COL_W, y: branchY };
              bCol += 1;
              bCur = (outAdj.get(bCur) || []).find((x) => !placed.has(x));
            }
          }
        });
      }
      rowIdx += 1;
    };

    // 1. Branches starting directly from campaign
    for (const root of outAdj.get('campaign') || []) {
      placeChainFrom(root);
    }
    // 2. Remaining connected roots (inDeg === 0 or standalone timers first)
    const sortedRemaining = [...allNodeIds].sort((a, b) => {
      const aTimer = a.startsWith('timer_') ? 0 : 1;
      const bTimer = b.startsWith('timer_') ? 0 : 1;
      return (inDeg.get(a) || 0) - (inDeg.get(b) || 0) || aTimer - bTimer;
    });
    for (const nid of sortedRemaining) {
      if (!placed.has(nid)) placeChainFrom(nid);
    }

    const totalHeight = Math.max(1, rowIdx) * ROW_H;
    nextPos.campaign = { x: 24, y: Math.max(100, Math.round(totalHeight / 2 - 60)) };
    setPositions(nextPos);

    // Move local notes cleanly below the last row so they never overlap nodes
    if (notes.length > 0) {
      const noteY = 76 + rowIdx * ROW_H + 16;
      setNotes((prev) =>
        prev.map((n, idx) => ({
          ...n,
          x: 295 + (idx % 4) * 220,
          y: noteY + Math.floor(idx / 4) * 120,
        })),
      );
    }

    setZoom(0.86);
    setPan({ x: 24, y: 20 });
  }

  useEffect(() => {
    if (resetSignal !== undefined && resetSignal !== lastResetRef.current) {
      lastResetRef.current = resetSignal;
      resetLayout();
    }
  }, [resetSignal]);

  const mobileFittedRef = useRef(false);
  useEffect(() => {
    if (mobileFittedRef.current || typeof window === 'undefined') return;
    if (window.innerWidth < 640 && stageBounds.w > 0) {
      mobileFittedRef.current = true;
      const t = window.setTimeout(() => {
        fitAll();
      }, 90);
      return () => window.clearTimeout(t);
    }
  }, [stageBounds.w]);

  // Focus & pulse node from quick search (Ctrl+K)
  useEffect(() => {
    if (!focusScheduleId) return;
    const el = viewportRef.current;
    const target =
      positions[`action_${focusScheduleId}`] || defaultPositions[`action_${focusScheduleId}`];
    if (el && target) {
      const effectiveZoom = Math.min(1.05, Math.max(zoom, 0.86));
      setZoom(Number(effectiveZoom.toFixed(2)));
      setPan({
        x: el.clientWidth / 2 - (target.x + NODE_W / 2) * effectiveZoom,
        y: el.clientHeight / 2 - (target.y + 40) * effectiveZoom,
      });
    }
    setPulsedId(focusScheduleId);
    onFocusHandled?.();
    const t = setTimeout(() => setPulsedId((cur) => (cur === focusScheduleId ? null : cur)), 2400);
    return () => clearTimeout(t);
  }, [focusScheduleId]);

  const handleConnect = (fromId: string, toId: string) => {
    if (fromId === toId) return;
    if (visibleEdges.some((e) => e.from === fromId && e.to === toId)) return;

    // Prevent silent dead wire: Campanha -> unscheduled standalone action has no time yet (NO-07/NO-13)
    if (fromId === 'campaign' && toId.startsWith('action_')) {
      const targetAction = schedulesById.get(toId.slice(7));
      if (targetAction && isStandaloneActionDraft(targetAction)) {
        const alreadyHasUpstream =
          findUpstreamScheduleSource(toId, visibleEdges, schedulesById, false) !== null;
        if (!alreadyHasUpstream) {
          onFeedback?.({
            type: 'err',
            text: 'Conecte primeiro um Horário ou ligue depois de outra etapa já programada.',
          });
          return;
        }
      }
    }

    pushUndo();
    // Freeze current visible positions so updating scheduledFor on backend NEVER teleports cards or scrambles wires!
    setPositions((prev) => ({ ...defaultPositions, ...prev }));

    const defId = `def_${fromId}__${toId}`;
    const newEdge = { id: `ce_${Date.now().toString(36)}`, from: fromId, to: toId, isDefault: false };
    if (removedDefaultEdges.includes(defId)) {
      setRemovedDefaultEdges((prev) => prev.filter((id) => id !== defId));
    } else {
      setCustomEdges((prev) => [...prev, { id: newEdge.id, from: fromId, to: toId }]);
    }

    const nextEdges = [...visibleEdges, newEdge];

    // Honest backend sync (NO-07/NO-09): connecting a Horário OR scheduled action to a standalone action (and downstream chain)
    if ((fromId.startsWith('timer_') || fromId.startsWith('action_')) && toId.startsWith('action_')) {
      const targetNodes = [toId, ...collectDownstreamNodes(toId, nextEdges)].filter((nid) =>
        nid.startsWith('action_'),
      );
      const pendingTargets = targetNodes
        .map((nid) => schedulesById.get(nid.slice(7)))
        .filter((it): it is ScheduleItem => Boolean(it && isStandaloneActionDraft(it) && it.status === 'pending'));

      if (pendingTargets.length > 0) {
        const sourceItem = findUpstreamScheduleSource(fromId, nextEdges, schedulesById, true);
        if (!sourceItem) {
          onFeedback?.({
            type: 'ok',
            text: 'Ligado! Conecte também um Horário antes dessa etapa para programar o envio.',
          });
          return;
        }
        const sourceMs = new Date(sourceItem.scheduledFor).getTime();
        const isPastSource = Number.isFinite(sourceMs) && sourceMs <= Date.now();
        const isReachable = computeReachableFromCampaign(nextEdges).has(toId);
        const formattedWhen = formatDateTimeShort(sourceItem.scheduledFor);
        void Promise.all(
          pendingTargets.map((act) =>
            apiFetch(`/api/schedules/${act.id}`, {
              method: 'PATCH',
              body: JSON.stringify({
                scheduledFor: sourceItem.scheduledFor,
                recurrenceRule: sourceItem.recurrenceRule || 'none',
                payload: {
                  ...act.payload,
                  standaloneAction: true,
                  disconnected: false,
                  // Never auto-fire already-past timestamps with delay: 0 (NO-07/NO-09)
                  targetFilter: isPastSource ? ('paused' as const) : ('inherit' as const),
                  expiresAt: sourceItem.payload?.expiresAt ?? null,
                },
              }),
            }),
          ),
        )
          .then(() => {
            if (isPastSource) {
              onFeedback?.({
                type: 'ok',
                text: `Conectado! Como ${formattedWhen} já passou, o envio ficou em espera. Ajuste a data no Horário para disparar.`,
              });
            } else if (!isReachable) {
              onFeedback?.({
                type: 'ok',
                text: `Conectado ao horário ${formattedWhen}. Conecte também a Campanha nesse Horário para ativar o envio.`,
              });
            } else {
              onFeedback?.({
                type: 'ok',
                text: `Conectado e programado para ${formattedWhen}.`,
              });
            }
            onSynced?.();
          })
          .catch(() => {
            onFeedback?.({ type: 'err', text: 'Não foi possível sincronizar o horário deste bloco.' });
          });
      }
    }
  };

  const handleDisconnect = (edgeId: string, isDefault: boolean) => {
    const edge = visibleEdges.find((e) => e.id === edgeId);
    pushUndo();
    setPositions((prev) => ({ ...defaultPositions, ...prev }));
    if (isDefault) {
      setRemovedDefaultEdges((prev) => (prev.includes(edgeId) ? prev : [...prev, edgeId]));
    } else {
      setCustomEdges((prev) => prev.filter((e) => e.id !== edgeId));
    }
    // Honest backend sync (NO-07): cascade-pause every downstream standalone action that lost ALL valid upstream sources
    if (edge) {
      const remainingEdges = visibleEdges.filter((e) => e.id !== edgeId);
      const affectedIds = [edge.to, ...collectDownstreamNodes(edge.to, remainingEdges)].filter(
        (nid) => nid.startsWith('action_'),
      );
      const toPause = affectedIds
        .map((nid) => schedulesById.get(nid.slice(7)))
        .filter(
          (it): it is ScheduleItem =>
            Boolean(
              it &&
                isStandaloneActionDraft(it) &&
                it.status === 'pending' &&
                findUpstreamScheduleSource(`action_${it.id}`, remainingEdges, schedulesById, false) === null,
            ),
        );
      if (toPause.length > 0) {
        void Promise.all(
          toPause.map((act) =>
            apiFetch(`/api/schedules/${act.id}`, {
              method: 'PATCH',
              body: JSON.stringify({
                payload: {
                  ...act.payload,
                  standaloneAction: true,
                  disconnected: true,
                  targetFilter: 'paused' as const,
                },
              }),
            }),
          ),
        )
          .then(() => onSynced?.())
          .catch(() => {});
      }
    }
  };

  const campPos = getPos('campaign');
  const isFar = zoom < 0.42;
  const totalGroups = campaign.groups.length;

  return (
    <div
      className={
        fullScreen
          ? 'relative flex h-full w-full min-h-0 flex-1 overflow-hidden bg-[#09090b] select-none'
          : 'relative flex min-h-[600px] overflow-hidden rounded-2xl border border-zinc-800/80 bg-[#09090b] select-none'
      }
    >
      {/* MOBILE TOGGLE BUTTON FOR LEFT RAIL */}
      {!mobileRailOpen && (
        <button
          type="button"
          onClick={() => setMobileRailOpen(true)}
          aria-label="Abrir barra de etapas"
          className="absolute left-3 top-3 z-20 inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-[#0c0c0e]/95 px-3 py-2 text-xs font-medium text-zinc-200 shadow-lg backdrop-blur-md transition hover:border-emerald-500/40 hover:text-emerald-300 md:hidden"
        >
          <PanelLeftOpen className="h-3.5 w-3.5 text-emerald-400" />
          Etapas
        </button>
      )}

      {/* SLIM ICONIC LEFT RAIL (compact so all 7 items fit on laptop screens) */}
      <aside
        className={`z-20 w-[82px] shrink-0 flex-col items-center justify-between gap-2 border-r border-zinc-800/80 bg-[#0c0c0e] px-1.5 py-2 sm:w-[90px] ${
          mobileRailOpen ? 'flex' : 'hidden md:flex'
        }`}
      >
        <div className="flex min-h-0 w-full flex-1 flex-col items-center space-y-1 overflow-y-auto pb-1">
          <button
            type="button"
            onClick={() => setMobileRailOpen(false)}
            aria-label="Recolher barra de etapas"
            className="mb-0.5 flex h-7 w-full shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:text-zinc-100 md:hidden"
          >
            <X className="h-3.5 w-3.5" />
          </button>
          <p className="shrink-0 text-center text-[9px] leading-tight text-zinc-500">
            Arraste ou
            <br />
            clique p/ criar
          </p>

          {/* ORIGEM */}
          <div className="flex w-full shrink-0 flex-col items-center space-y-0.5">
            <span className="text-[8.5px] uppercase tracking-wider text-zinc-600">Origem</span>
            <button
              type="button"
              onPointerDown={(e) => startRailDrag('campaign', 'Campanha', e)}
              title="Arraste ou clique para abrir configurações da campanha"
              className="flex w-full cursor-grab touch-none flex-col items-center gap-0.5 rounded-lg py-1 transition hover:bg-zinc-900 active:cursor-grabbing"
            >
              <Link2 className="h-4 w-4 text-zinc-200" />
              <span className="text-center text-[9px] leading-tight text-zinc-400">Campanha</span>
            </button>
          </div>

          {/* AGENDA */}
          <div className="flex w-full shrink-0 flex-col items-center space-y-0.5 border-t border-zinc-800/70 pt-1">
            <span className="text-[8.5px] uppercase tracking-wider text-zinc-600">Agenda</span>
            <button
              type="button"
              onPointerDown={(e) => startRailDrag('timer', 'Horário', e)}
              title="Arraste para um dia ou clique para agendar disparo"
              className="flex w-full cursor-grab touch-none flex-col items-center gap-0.5 rounded-lg py-1 transition hover:bg-zinc-900 active:cursor-grabbing"
            >
              <AlarmClock className="h-4 w-4 text-sky-400" />
              <span className="text-[9px] font-medium text-zinc-300">Horário</span>
            </button>
          </div>

          {/* DISPAROS */}
          <div className="flex w-full shrink-0 flex-col items-center space-y-0.5 border-t border-zinc-800/70 pt-1">
            <span className="text-[8.5px] uppercase tracking-wider text-zinc-600">Disparos</span>
            <button
              type="button"
              onPointerDown={(e) => startRailDrag('update_meta', 'Editar grupos', e)}
              title="Arraste ou clique para agendar troca de capa, nome e descrição"
              className="flex w-full cursor-grab touch-none flex-col items-center gap-0.5 rounded-lg py-1 transition hover:bg-zinc-900 active:cursor-grabbing"
            >
              <Settings className="h-[15px] w-[15px] text-zinc-300" />
              <span className="text-center text-[9px] leading-tight text-zinc-400">
                Editar
                <br />
                grupos
              </span>
            </button>

            <button
              type="button"
              onPointerDown={(e) => startRailDrag('send_message', 'WhatsApp', e)}
              title="Arraste para um dia ou clique para criar mensagem nos grupos"
              className="flex w-full cursor-grab touch-none flex-col items-center gap-0.5 rounded-lg py-1 transition hover:bg-zinc-900 active:cursor-grabbing"
            >
              <MessageCircle className="h-[15px] w-[15px] text-emerald-400" />
              <span className="text-[9px] text-zinc-400">WhatsApp</span>
            </button>

            <button
              type="button"
              onPointerDown={(e) => startRailDrag('open_group', 'Abrir grupo', e)}
              title="Arraste para um dia ou clique para abrir grupos"
              className="flex w-full cursor-grab touch-none flex-col items-center gap-0.5 rounded-lg py-1 transition hover:bg-zinc-900 active:cursor-grabbing"
            >
              <Unlock className="h-[14px] w-[14px] text-teal-400" />
              <span className="text-[9px] text-zinc-400">Abrir</span>
            </button>

            <button
              type="button"
              onPointerDown={(e) => startRailDrag('close_group', 'Fechar grupo', e)}
              title="Arraste para um dia ou clique para fechar grupos"
              className="flex w-full cursor-grab touch-none flex-col items-center gap-0.5 rounded-lg py-1 transition hover:bg-zinc-900 active:cursor-grabbing"
            >
              <Lock className="h-[14px] w-[14px] text-amber-400" />
              <span className="text-[9px] text-zinc-400">Fechar</span>
            </button>
          </div>

          {/* EXTRAS */}
          <div className="flex w-full shrink-0 flex-col items-center space-y-0.5 border-t border-zinc-800/70 pt-1">
            <span className="text-[8.5px] uppercase tracking-wider text-zinc-600">Extras</span>
            <button
              type="button"
              onPointerDown={(e) => startRailDrag('note', 'Nota', e)}
              title="Arraste para o fluxo ou clique para adicionar anotação"
              className="flex w-full cursor-grab touch-none flex-col items-center gap-0.5 rounded-lg py-1 transition hover:bg-zinc-900 active:cursor-grabbing"
            >
              <Type className="h-[14px] w-[14px] text-zinc-300" />
              <span className="text-[9px] text-zinc-400">Nota</span>
            </button>
          </div>
        </div>

        {/* Fixed Green GERENCIAR GRUPOS */}
        <div className="w-full shrink-0 space-y-1 border-t border-zinc-800/70 pt-2">
          {onOpenGroups && (
            <button
              type="button"
              onClick={onOpenGroups}
              className="flex w-full flex-col items-center gap-1 rounded-lg bg-emerald-500 px-1 py-2 text-zinc-950 transition hover:bg-emerald-400"
            >
              <MessageCircle className="h-4 w-4" strokeWidth={2.2} />
              <span className="text-center text-[9px] font-bold uppercase leading-tight tracking-tight">
                Gerenciar
                <br />
                Grupos
              </span>
            </button>
          )}
          <p className="hidden text-center text-[8px] leading-snug text-zinc-600 sm:block">
            Arraste ○→○
            <br />
            Botão direito
            <br />
            desconecta
          </p>
        </div>
      </aside>

      {/* PURE CONTINUOUS DARK DOT CANVAS */}
      <div
        ref={viewportRef}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          if ((e.target as HTMLElement).closest('[data-flow-node="true"], [data-port-btn="true"]')) return;
          setNodeMenu(null);
          setEdgeMenu(null);
          setDayMenu(null);
          setEditingNoteId(null);
          setPanning({
            startClientX: e.clientX,
            startClientY: e.clientY,
            origX: pan.x,
            origY: pan.y,
          });
        }}
        className={`relative flex-1 cursor-grab overflow-hidden active:cursor-grabbing ${
          railDrag && isOverCanvas ? 'ring-2 ring-inset ring-emerald-500/45' : ''
        }`}
        style={{
          backgroundColor: '#09090b',
          backgroundImage: 'radial-gradient(#1f1f24 1px, transparent 1px)',
          backgroundSize: '20px 20px',
        }}
      >
        {/* Active drop-zone banner while dragging from left rail */}
        {railDrag && isOverCanvas && (
          <div className="pointer-events-none absolute inset-x-0 top-3 z-20 flex justify-center px-4">
            <div className="rounded-full border border-emerald-500/45 bg-[#0c0c0e]/95 px-3.5 py-1 text-[11px] font-medium text-emerald-300 shadow-lg backdrop-blur-md">
              Solte para adicionar {railDrag.label}
              {dropTargetDayKey ? ' neste dia' : ''}
            </div>
          </div>
        )}

        {/* Empty canvas hint */}
        {dayGroups.length === 0 && (
          <div className="pointer-events-none absolute inset-x-0 bottom-12 z-10 flex justify-center px-4">
            <div className="rounded-full border border-zinc-800 bg-[#111114]/90 px-4 py-1.5 text-xs text-zinc-400 backdrop-blur-md">
              Arraste um ícone da esquerda para começar a montar o lançamento.
            </div>
          </div>
        )}

        {/* Top-Right Compact Zoom Controls */}
        <div className="absolute right-3 top-3 z-20 flex items-center gap-1 rounded-xl border border-zinc-800/90 bg-[#111114]/90 px-1.5 py-1 shadow-xl backdrop-blur-md">
          {syncStatus !== 'idle' && (
            <>
              <span
                className={`px-1.5 text-[10px] font-medium ${
                  syncStatus === 'error'
                    ? 'text-rose-400'
                    : syncStatus === 'saving'
                      ? 'text-amber-300'
                      : 'text-emerald-400/90'
                }`}
              >
                {syncStatus === 'error'
                  ? 'Erro ao salvar'
                  : syncStatus === 'saving'
                    ? 'Salvando...'
                    : 'Salvo'}
              </span>
              <span className="mx-0.5 h-3.5 w-px bg-zinc-800" />
            </>
          )}
          <button
            type="button"
            title="Afastar"
            onClick={() => setZoom((z) => Math.max(MIN_ZOOM, Number((z - 0.12).toFixed(2))))}
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[40px] text-center font-mono text-[10.5px] tabular-nums text-zinc-200">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            title="Aproximar"
            onClick={() => setZoom((z) => Math.min(MAX_ZOOM, Number((z + 0.12).toFixed(2))))}
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <span className="mx-0.5 h-3.5 w-px bg-zinc-800" />
          <button
            type="button"
            onClick={fitAll}
            title="Ver tudo"
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[10.5px] text-zinc-300 hover:bg-zinc-800"
          >
            <Maximize2 className="h-3 w-3 text-emerald-400" />
            <span className="hidden sm:inline">Ver tudo</span>
          </button>
          <button
            type="button"
            onClick={resetLayout}
            title="Reorganizar"
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <RotateCcw className="h-3 w-3" />
          </button>
          {onOpenFullScreen && (
            <>
              <span className="mx-0.5 h-3.5 w-px bg-zinc-800" />
              <button
                type="button"
                onClick={onOpenFullScreen}
                className="rounded-md bg-emerald-500/15 px-2 py-1 text-[10.5px] font-medium text-emerald-300 hover:bg-emerald-500/25"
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
            width: Math.max(1800, stageBounds.w),
            height: Math.max(980, stageBounds.h),
            position: 'relative',
          }}
        >
          {/* Smooth Cubic Bézier Wires (exact silver/zinc style from image_2.png) */}
          <svg
            style={{
              position: 'absolute',
              inset: 0,
              width: Math.max(1800, stageBounds.w),
              height: Math.max(980, stageBounds.h),
              overflow: 'visible',
              pointerEvents: 'none',
            }}
          >
            {visibleEdges.map((edge) => {
              const pa = getPos(edge.from);
              const pb = getPos(edge.to);
              const x1 = pa.x + PORT_OFFSET_X;
              const y1 = pa.y + PORT_OFFSET_Y;
              const x2 = pb.x + (NODE_W - PORT_OFFSET_X);
              const y2 = pb.y + PORT_OFFSET_Y;
              const isCampEdge = edge.from === 'campaign';
              const active = connectedNodeIds.has(edge.from);
              const d = cubicWire(x1, y1, x2, y2, isCampEdge);

              return (
                <g key={edge.id} className="group">
                  <path
                    d={d}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={18}
                    style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setNodeMenu(null);
                      setDayMenu(null);
                      setEdgeMenu({
                        edgeId: edge.id,
                        isDefault: edge.isDefault,
                        x: Math.min(e.clientX, window.innerWidth - 170),
                        y: Math.min(e.clientY, window.innerHeight - 56),
                      });
                    }}
                  />
                  <path
                    d={d}
                    fill="none"
                    stroke={active ? (isCampEdge ? '#d4d4d8' : '#e4e4e7') : '#52525b'}
                    strokeOpacity={active ? (isCampEdge ? 0.58 : 0.72) : 0.45}
                    strokeWidth={isFar ? 3.2 : isCampEdge ? 1.8 : 2}
                    strokeDasharray={active ? undefined : '4 4'}
                    style={{ pointerEvents: 'none' }}
                    className="transition-colors group-hover:stroke-emerald-400 group-hover:stroke-opacity-100"
                  />
                </g>
              );
            })}

            {/* Live emerald connecting wire while dragging port-to-port */}
            {connectingFrom && (() => {
              const pa = getPos(connectingFrom);
              const x1 = pa.x + PORT_OFFSET_X;
              const y1 = pa.y + PORT_OFFSET_Y;
              const d = cubicWire(x1, y1, mouseCanvas.x, mouseCanvas.y, false);
              return (
                <path
                  d={d}
                  fill="none"
                  stroke="#10b981"
                  strokeWidth={2.2}
                  strokeDasharray="5 4"
                  style={{ pointerEvents: 'none' }}
                />
              );
            })()}
          </svg>

          {/* DAY HEADER PILLS */}
          {(() => {
            const placedPills: Array<{ x: number; y: number }> = [];
            return dayGroups.map((day, rowIdx) => {
              let anchor: NodePos | null = null;
              for (const item of day.items) {
                const candidateId = isStandaloneActionDraft(item)
                  ? `action_${item.id}`
                  : `timer_${item.id}`;
                const pos = getPos(candidateId);
                if (!anchor || pos.x < anchor.x - 10 || (Math.abs(pos.x - anchor.x) <= 10 && pos.y < anchor.y)) {
                  anchor = pos;
                }
              }
              if (!anchor) return null;
              let pillX = anchor.x;
              let pillY = anchor.y - 38;
              while (
                placedPills.some(
                  (p) => Math.abs(p.x - pillX) < 250 && Math.abs(p.y - pillY) < 28,
                )
              ) {
                pillY -= 32;
              }
              placedPills.push({ x: pillX, y: pillY });
              return (
                <div
                  key={`pill_${day.dayKey}`}
                  data-flow-node="true"
                  style={{ position: 'absolute', left: pillX, top: pillY, width: 260 }}
                onContextMenu={(e) => {
                  if (!onDuplicateDay) return;
                  e.preventDefault();
                  e.stopPropagation();
                  setNodeMenu(null);
                  setEdgeMenu(null);
                  setDayMenu({
                    day,
                    dayIndex: rowIdx,
                    x: Math.min(e.clientX, window.innerWidth - 220),
                    y: Math.min(e.clientY, window.innerHeight - 90),
                  });
                }}
                title={onDuplicateDay ? 'Botão direito para duplicar este dia' : undefined}
                className={`truncate rounded-md border px-3 py-1.5 text-center text-[10px] font-semibold tracking-wider transition ${
                  railDrag && isOverCanvas && dropTargetDayKey === day.dayKey
                    ? 'border-emerald-400/85 bg-emerald-500/20 text-emerald-200 shadow-lg shadow-emerald-500/10'
                    : `border-zinc-800/90 bg-[#0d0d10]/90 text-zinc-300 ${
                        onDuplicateDay ? 'cursor-pointer hover:border-zinc-600' : ''
                      }`
                }`}
              >
                {getDayShortLabel(day, rowIdx)}
              </div>
              );
            });
          })()}

          {/* LOCAL NOTES */}
          {notes.map((note) => (
            <div
              key={note.id}
              data-flow-node="true"
              style={{ position: 'absolute', left: note.x, top: note.y, width: 190 }}
              onPointerDown={(e) => {
                if (e.button !== 0 || editingNoteId === note.id) return;
                e.stopPropagation();
                setDraggingNode({
                  id: note.id,
                  isNote: true,
                  startClientX: e.clientX,
                  startClientY: e.clientY,
                  origX: note.x,
                  origY: note.y,
                  moved: false,
                  snapshot: snapshotNow(),
                });
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                setEditingNoteId(note.id);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setEdgeMenu(null);
                setDayMenu(null);
                setNodeMenu({
                  nodeId: note.id,
                  noteId: note.id,
                  x: Math.min(e.clientX, window.innerWidth - 180),
                  y: Math.min(e.clientY, window.innerHeight - 96),
                });
              }}
              className="cursor-pointer rounded-lg border border-zinc-800/90 bg-[#0e0e12]/95 px-3 py-2.5 text-center text-[10.5px] leading-relaxed text-zinc-300 transition hover:border-zinc-600"
            >
              {editingNoteId === note.id ? (
                <textarea
                  autoFocus
                  rows={3}
                  value={note.text}
                  onChange={(e) =>
                    setNotes((prev) =>
                      prev.map((n) => (n.id === note.id ? { ...n, text: e.target.value } : n)),
                    )
                  }
                  onBlur={() => setEditingNoteId(null)}
                  className="w-full resize-none bg-transparent text-center text-[10.5px] text-zinc-100 outline-none"
                />
              ) : (
                <span className="whitespace-pre-line">{note.text}</span>
              )}
            </div>
          ))}

          {/* CAMPAIGN ORIGIN NODE (light rounded square with Link2 icon) */}
          <div
            data-flow-node="true"
            style={{ position: 'absolute', left: campPos.x, top: campPos.y, width: NODE_W }}
            onPointerDown={(e) => {
              if (e.button !== 0 || (e.target as HTMLElement).closest('[data-port-btn="true"]')) return;
              e.stopPropagation();
              setDraggingNode({
                id: 'campaign',
                startClientX: e.clientX,
                startClientY: e.clientY,
                origX: campPos.x,
                origY: campPos.y,
                moved: false,
                snapshot: snapshotNow(),
              });
            }}
            onClick={() => {
              if (!dragMovedRef.current) onOpenSettings?.();
            }}
            className="flex cursor-pointer flex-col items-center text-center"
          >
            <div className="relative flex h-[54px] w-full items-center justify-center">
              <div className="relative flex h-[54px] w-[54px] items-center justify-center rounded-xl border border-white/25 bg-zinc-100 text-zinc-900 shadow-lg">
                <Link2 className="h-[23px] w-[23px]" strokeWidth={2} />
              </div>
              {!isFar && (
                <button
                  type="button"
                  data-port-btn="true"
                  title="Arraste para conectar a um horário"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setConnectingFrom('campaign');
                    setMouseCanvas({ x: campPos.x + PORT_OFFSET_X, y: campPos.y + PORT_OFFSET_Y });
                  }}
                  className="absolute right-[51px] z-10 h-3 w-3 cursor-crosshair rounded-full border-[1.5px] border-zinc-400 bg-[#09090b] transition hover:scale-125 hover:border-emerald-400 hover:bg-emerald-500"
                />
              )}
            </div>
            <p className="mt-2 whitespace-nowrap text-[10.5px] font-medium leading-tight text-zinc-100">
              Campanha
            </p>
            <p className="mt-0.5 max-w-[186px] truncate whitespace-nowrap font-mono text-[10px] leading-tight text-sky-400">
              {campaign.name}
            </p>
            <p className="mt-0.5 max-w-[186px] truncate font-mono text-[9.5px] text-zinc-500">
              {totalGroups} {totalGroups === 1 ? 'grupo ativo' : 'grupos ativos'}
            </p>
          </div>

          {/* ICONIC TIMER + ACTION NODE PAIRS */}
          {dayGroups.flatMap((day) =>
            day.items.map((item) => {
              const timerId = `timer_${item.id}`;
              const actionId = `action_${item.id}`;
              const timerOnly = isStandaloneTimerDraft(item);
              const actionOnly = isStandaloneActionDraft(item);
              const tp = getPos(timerId);
              const ap = getPos(actionId);
              const isPausedFilter = item.payload?.targetFilter === 'paused';
              const targetCount = getActionGroupCount(item, totalGroups);
              const isTimerReachable = connectedNodeIds.has(timerId);
              const isActionReachable = connectedNodeIds.has(actionId);
              const timerConnected = timerOnly
                ? isTimerReachable
                : isTimerReachable && !isPausedFilter;
              const upstreamSource =
                actionOnly && isActionReachable
                  ? findUpstreamScheduleSource(actionId, visibleEdges, schedulesById, false)
                  : null;
              const sourceMs = upstreamSource
                ? new Date(upstreamSource.scheduledFor).getTime()
                : new Date(item.scheduledFor).getTime();
              const isPastSource = Number.isFinite(sourceMs) && sourceMs <= Date.now();
              const isHeldPast = actionOnly && isActionReachable && isPausedFilter && isPastSource;
              const isHeldWaiting = actionOnly && isActionReachable && isPausedFilter && !isPastSource;
              const actionConnected = isActionReachable && !isPausedFilter;
              const timerGroups = timerConnected ? targetCount : 0;
              const actionGroups = actionConnected ? targetCount : 0;
              const timerSem = getSemaphoreCounts(item, targetCount, timerConnected);
              const actionSem = getSemaphoreCounts(item, targetCount, actionConnected);
              const isDimTimer = timerOnly ? !isTimerReachable : !timerConnected;
              const isDimAction = isHeldPast || isHeldWaiting ? false : !actionConnected;
              const isHeldAction = isHeldPast || isHeldWaiting;
              const timerHasLinkedAction =
                timerOnly &&
                visibleEdges.some((e) => e.from === timerId && e.to.startsWith('action_'));
              const mention = isMentionAll(item);
              const blockCount = getBlockCount(item);
              const isPulsed = pulsedId === item.id;
              const gLabel = isHeldAction
                ? 'em espera'
                : `${actionGroups} ${actionGroups === 1 ? 'grupo' : 'grupos'}`;

              const actionIconClass =
                item.actionType === 'update_meta'
                  ? isDimAction
                    ? 'bg-[#17171b] text-zinc-500 border border-zinc-800'
                    : 'bg-[#1c1c21] text-zinc-100 border border-zinc-700/80'
                  : item.actionType === 'open_group'
                    ? isDimAction
                      ? 'bg-teal-950/50 text-teal-500/60 border border-teal-900/70'
                      : 'bg-teal-500/20 text-teal-300 border border-teal-500/45'
                    : item.actionType === 'close_group'
                      ? isDimAction
                        ? 'bg-amber-950/50 text-amber-500/60 border border-amber-900/70'
                        : 'bg-amber-500/20 text-amber-300 border border-amber-500/45'
                      : isDimAction
                        ? 'bg-emerald-950/70 text-emerald-500/70 border border-emerald-900'
                        : 'bg-emerald-500 text-zinc-950';

              const actionTitle =
                item.actionType === 'update_meta'
                  ? `Editar grupos | ${gLabel}`
                  : item.actionType === 'open_group'
                    ? `Abrir grupo | ${gLabel}`
                    : item.actionType === 'close_group'
                      ? `Fechar grupo | ${gLabel}`
                      : `WhatsApp | ${gLabel}`;

              return (
                <div key={`pair_${item.id}`}>
                  {/* HORÁRIO NODE */}
                  {!actionOnly && (
                  <div
                    data-flow-node="true"
                    style={{ position: 'absolute', left: tp.x, top: tp.y, width: NODE_W }}
                    onPointerDown={(e) => {
                      if (e.button !== 0 || (e.target as HTMLElement).closest('[data-port-btn="true"]')) return;
                      e.stopPropagation();
                      setDraggingNode({
                        id: timerId,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origX: tp.x,
                        origY: tp.y,
                        moved: false,
                        snapshot: snapshotNow(),
                      });
                    }}
                    onClick={() => {
                      if (!dragMovedRef.current) {
                        if (onEditTimer) onEditTimer(item);
                        else onEdit(item);
                      }
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setEdgeMenu(null);
                      setDayMenu(null);
                      setNodeMenu({
                        nodeId: timerId,
                        item,
                        x: Math.min(e.clientX, window.innerWidth - 185),
                        y: Math.min(e.clientY, window.innerHeight - 160),
                      });
                    }}
                    className={`flex cursor-pointer flex-col items-center text-center transition ${
                      isDimTimer ? 'opacity-45' : ''
                    }`}
                  >
                    <div className="relative flex h-[54px] w-full items-center justify-center">
                      {!isFar && (
                        <button
                          type="button"
                          data-port-btn="true"
                          title="Solte uma conexão aqui"
                          onPointerUp={(e) => {
                            if (!connectingFrom) return;
                            e.stopPropagation();
                            handleConnect(connectingFrom, timerId);
                            setConnectingFrom(null);
                          }}
                          className="absolute left-[51px] z-10 h-3 w-3 cursor-crosshair rounded-full border-[1.5px] border-zinc-400 bg-[#09090b] transition hover:scale-125 hover:border-emerald-400 hover:bg-emerald-500"
                        />
                      )}
                      <div
                        className={`relative flex h-[54px] w-[54px] items-center justify-center rounded-xl shadow-lg ${
                          isDimTimer
                            ? 'border border-zinc-800 bg-[#121216] text-zinc-500'
                            : 'border border-zinc-700/90 bg-[#111115] text-zinc-100'
                        }`}
                      >
                        <AlarmClock className="h-6 w-6" strokeWidth={1.9} />
                        <span
                          title="Grupos neste horário"
                          className={`absolute -right-2 -top-2 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 font-mono text-[10px] font-bold shadow ${
                            timerGroups > 0
                              ? 'bg-sky-500 text-zinc-950'
                              : 'bg-zinc-700 text-zinc-300'
                          }`}
                        >
                          {timerGroups}
                        </span>
                      </div>
                      {!isFar && (
                        <button
                          type="button"
                          data-port-btn="true"
                          title="Arraste para conectar à próxima etapa"
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setConnectingFrom(timerId);
                            setMouseCanvas({
                              x: tp.x + PORT_OFFSET_X,
                              y: tp.y + PORT_OFFSET_Y,
                            });
                          }}
                          className="absolute right-[51px] z-10 h-3 w-3 cursor-crosshair rounded-full border-[1.5px] border-zinc-400 bg-[#09090b] transition hover:scale-125 hover:border-emerald-400 hover:bg-emerald-500"
                        />
                      )}
                    </div>

                    <p className="mt-2 whitespace-nowrap text-[10.5px] font-medium leading-tight text-zinc-100">
                      Em {formatDateTimeFull(item.scheduledFor)}
                    </p>
                    <p className="mt-0.5 max-w-[186px] truncate whitespace-nowrap font-mono text-[10px] leading-tight text-zinc-400">
                      {formatRecurrenceLabel(item.recurrenceRule)}
                    </p>
                    {timerOnly ? (
                      timerHasLinkedAction ? null : (
                        <p className="mt-0.5 text-[9.5px] font-medium text-sky-400">
                          Sem mensagem ainda
                        </p>
                      )
                    ) : item.status === 'done' ? (
                      <p className="mt-0.5 text-[9px] text-zinc-500">Já enviado</p>
                    ) : null}
                    {!isFar && (
                      <div
                        className="mt-1.5 inline-flex items-center overflow-hidden rounded font-mono text-[10px] font-semibold"
                        title="Na fila / Entregues / Falhas"
                      >
                        <span className="min-w-[20px] bg-amber-600/80 px-1.5 py-0.5 text-zinc-950">
                          {timerSem.queued}
                        </span>
                        <span className="min-w-[20px] bg-emerald-600/90 px-1.5 py-0.5 text-zinc-950">
                          {timerSem.ok}
                        </span>
                        <span
                          className={`min-w-[20px] px-1.5 py-0.5 ${
                            timerSem.fail > 0
                              ? 'bg-rose-600 text-white'
                              : 'bg-rose-950/90 text-rose-300/70'
                          }`}
                        >
                          {timerSem.fail}
                        </span>
                      </div>
                    )}
                  </div>
                  )}

                  {/* ACTION NODE (WhatsApp / Abrir grupo / Fechar grupo / Editar grupos) */}
                  {!timerOnly && (
                  <div
                    data-flow-node="true"
                    style={{ position: 'absolute', left: ap.x, top: ap.y, width: NODE_W }}
                    onPointerDown={(e) => {
                      if (e.button !== 0 || (e.target as HTMLElement).closest('[data-port-btn="true"]')) return;
                      e.stopPropagation();
                      setDraggingNode({
                        id: actionId,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origX: ap.x,
                        origY: ap.y,
                        moved: false,
                        snapshot: snapshotNow(),
                      });
                    }}
                    onClick={() => {
                      if (!dragMovedRef.current) onEdit(item);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setEdgeMenu(null);
                      setDayMenu(null);
                      setNodeMenu({
                        nodeId: actionId,
                        item,
                        x: Math.min(e.clientX, window.innerWidth - 185),
                        y: Math.min(e.clientY, window.innerHeight - 160),
                      });
                    }}
                    className={`flex cursor-pointer flex-col items-center text-center transition ${
                      isDimAction ? 'opacity-45' : ''
                    } ${isPulsed ? 'rounded-xl ring-2 ring-emerald-400/70 ring-offset-4 ring-offset-[#09090b]' : ''}`}
                  >
                    <div className="relative flex h-[54px] w-full items-center justify-center">
                      {!isFar && (
                        <button
                          type="button"
                          data-port-btn="true"
                          title="Solte uma conexão aqui"
                          onPointerUp={(e) => {
                            if (!connectingFrom) return;
                            e.stopPropagation();
                            handleConnect(connectingFrom, actionId);
                            setConnectingFrom(null);
                          }}
                          className="absolute left-[51px] z-10 h-3 w-3 cursor-crosshair rounded-full border-[1.5px] border-zinc-400 bg-[#09090b] transition hover:scale-125 hover:border-emerald-400 hover:bg-emerald-500"
                        />
                      )}
                      <div
                        className={`relative flex h-[54px] w-[54px] items-center justify-center rounded-xl shadow-lg ${actionIconClass}`}
                      >
                        {item.actionType === 'update_meta' ? (
                          <Settings className="h-[23px] w-[23px]" strokeWidth={2} />
                        ) : item.actionType === 'open_group' ? (
                          <Unlock className="h-[22px] w-[22px]" strokeWidth={2} />
                        ) : item.actionType === 'close_group' ? (
                          <Lock className="h-[22px] w-[22px]" strokeWidth={2} />
                        ) : (
                          <MessageCircle className="h-[25px] w-[25px]" strokeWidth={2.1} />
                        )}
                        {mention && item.actionType === 'send_message' && (
                          <span
                            title="Marca @todos"
                            className="absolute -right-1 -top-1 rounded-full border border-zinc-700/90 bg-[#09090b]/95 px-1 text-[8px] font-semibold text-zinc-300"
                          >
                            @
                          </span>
                        )}
                        {blockCount > 1 && (
                          <span className="absolute -bottom-1.5 -right-1.5 rounded-full border border-sky-500/70 bg-[#09090b] px-1.5 font-mono text-[9px] text-sky-400">
                            {blockCount}b
                          </span>
                        )}
                      </div>
                      {!isFar && (
                        <button
                          type="button"
                          data-port-btn="true"
                          title="Arraste para conectar à próxima etapa"
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setConnectingFrom(actionId);
                            setMouseCanvas({
                              x: ap.x + PORT_OFFSET_X,
                              y: ap.y + PORT_OFFSET_Y,
                            });
                          }}
                          className="absolute right-[51px] z-10 h-3 w-3 cursor-crosshair rounded-full border-[1.5px] border-zinc-400 bg-[#09090b] transition hover:scale-125 hover:border-emerald-400 hover:bg-emerald-500"
                        />
                      )}
                    </div>

                    <p className="mt-2 whitespace-nowrap text-[10.5px] font-medium leading-tight text-zinc-100">
                      {actionTitle}
                    </p>
                    {(() => {
                      const directlyFromTimer = visibleEdges.some(
                        (e) => e.to === actionId && e.from.startsWith('timer_'),
                      );
                      const subtitleText = isHeldPast
                        ? `Em espera · ${formatDateTimeShort((upstreamSource || item).scheduledFor)}`
                        : isHeldWaiting
                          ? 'Em espera · reconecte'
                          : actionOnly && isDimAction
                            ? 'Sem horário'
                            : isPausedFilter
                              ? 'Pausado'
                              : isDimAction
                                ? 'Conecte a um horário'
                                : directlyFromTimer
                                  ? null
                                  : `◷ ${formatDateTimeShort(item.scheduledFor)}`;
                      if (!subtitleText) return null;
                      return (
                        <p className="mt-0.5 max-w-[186px] truncate whitespace-nowrap font-mono text-[10px] leading-tight text-zinc-400">
                          {subtitleText}
                        </p>
                      );
                    })()}
                    {!isFar && (
                      <div
                        className="mt-1.5 inline-flex items-center overflow-hidden rounded font-mono text-[10px] font-semibold"
                        title="Na fila / Entregues / Falhas"
                      >
                        <span className="min-w-[20px] bg-amber-600/80 px-1.5 py-0.5 text-zinc-950">
                          {actionSem.queued}
                        </span>
                        <span className="min-w-[20px] bg-emerald-600/90 px-1.5 py-0.5 text-zinc-950">
                          {actionSem.ok}
                        </span>
                        <span
                          className={`min-w-[20px] px-1.5 py-0.5 ${
                            actionSem.fail > 0
                              ? 'bg-rose-600 text-white'
                              : 'bg-rose-950/90 text-rose-300/70'
                          }`}
                        >
                          {actionSem.fail}
                        </span>
                      </div>
                    )}
                  </div>
                  )}
                </div>
              );
            }),
          )}
        </div>
      </div>

      {/* Drag Ghost (animated icon card rendered in portal so it is never clipped) */}
      {railDrag &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={ghostRef}
            style={{
              position: 'fixed',
              left: 0,
              top: 0,
              transform: `translate3d(${railDrag.x - 24}px, ${railDrag.y - 24}px, 0)`,
            }}
            className="pointer-events-none z-[9999] flex flex-col items-center gap-1.5 will-change-transform"
          >
            <div
              className={`zl-drag-pop flex h-12 w-12 items-center justify-center rounded-2xl border shadow-2xl backdrop-blur-md ${
                railDrag.kind === 'send_message'
                  ? 'border-emerald-300/90 bg-emerald-500 text-zinc-950 shadow-emerald-500/35'
                  : railDrag.kind === 'timer'
                    ? 'border-sky-400/80 bg-sky-500/20 text-sky-300 shadow-sky-500/25'
                    : railDrag.kind === 'open_group'
                      ? 'border-teal-400/80 bg-teal-500/20 text-teal-300 shadow-teal-500/25'
                      : railDrag.kind === 'close_group'
                        ? 'border-amber-400/80 bg-amber-500/20 text-amber-300 shadow-amber-500/25'
                        : 'border-zinc-500/80 bg-[#141418]/95 text-zinc-100 shadow-black/60'
              }`}
            >
              {railDrag.kind === 'campaign' && <Link2 className="h-5 w-5" />}
              {railDrag.kind === 'timer' && <AlarmClock className="h-5 w-5" />}
              {railDrag.kind === 'update_meta' && <Settings className="h-5 w-5" />}
              {railDrag.kind === 'send_message' && <MessageCircle className="h-5 w-5" strokeWidth={2.2} />}
              {railDrag.kind === 'open_group' && <Unlock className="h-5 w-5" />}
              {railDrag.kind === 'close_group' && <Lock className="h-5 w-5" />}
              {railDrag.kind === 'note' && <Type className="h-5 w-5" />}
            </div>
            <span
              ref={ghostTextRef}
              className="whitespace-nowrap rounded-full border border-emerald-500/45 bg-[#0c0c0e]/95 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300 shadow-xl"
            >
              {railDrag.label}
            </span>
          </div>,
          document.body,
        )}

      {/* Edge Context Menu (Desconectar) */}
      {edgeMenu && (
        <div
          style={{ position: 'fixed', left: edgeMenu.x, top: edgeMenu.y }}
          onClick={(e) => e.stopPropagation()}
          className="z-[95] min-w-[155px] rounded-lg border border-zinc-700 bg-[#111114] p-1 shadow-2xl"
        >
          <button
            type="button"
            onClick={() => {
              handleDisconnect(edgeMenu.edgeId, edgeMenu.isDefault);
              setEdgeMenu(null);
            }}
            className="w-full rounded-md px-3 py-1.5 text-left text-xs font-medium text-rose-400 hover:bg-rose-500/15"
          >
            Desconectar
          </button>
        </div>
      )}

      {/* Node Right-Click Context Menu */}
      {nodeMenu && (
        <div
          style={{ position: 'fixed', left: nodeMenu.x, top: nodeMenu.y }}
          onClick={(e) => e.stopPropagation()}
          className="z-[95] min-w-[175px] space-y-0.5 rounded-xl border border-zinc-700/90 bg-[#141418] p-1.5 shadow-2xl"
        >
          {nodeMenu.noteId ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setEditingNoteId(nodeMenu.noteId!);
                  setNodeMenu(null);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-zinc-100 hover:bg-zinc-800/90"
              >
                <Pencil className="h-3.5 w-3.5 text-emerald-400" />
                Editar nota
              </button>
              <button
                type="button"
                onClick={() => {
                  pushUndo();
                  setNotes((prev) => prev.filter((n) => n.id !== nodeMenu.noteId));
                  setNodeMenu(null);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-rose-400 hover:bg-rose-500/15"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Excluir nota
              </button>
            </>
          ) : (
            nodeMenu.item && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onEdit(nodeMenu.item!);
                    setNodeMenu(null);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-zinc-100 hover:bg-zinc-800/90"
                >
                  <Pencil className="h-3.5 w-3.5 text-emerald-400" />
                  Editar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const sourceItem = nodeMenu.item!;
                    const sourceNodeId = nodeMenu.nodeId;
                    const origPos = getPos(sourceNodeId);
                    const frozen = { ...defaultPositions, ...positions };
                    setPositions(frozen);
                    setNodeMenu(null);
                    void Promise.resolve(onDuplicate(sourceItem)).then((created) => {
                      if (!created || typeof created !== 'object' || !('id' in created)) return;
                      const createdIsTimer = created.payload?.standaloneTimer === true;
                      const newNodeId = createdIsTimer
                        ? `timer_${created.id}`
                        : `action_${created.id}`;
                      const occupied = Object.values(frozen);
                      let x = origPos.x + 235;
                      const y = origPos.y;
                      while (
                        occupied.some((p) => Math.abs(p.x - x) < 210 && Math.abs(p.y - y) < 165)
                      ) {
                        x += 235;
                      }
                      setPositions((prev) => ({
                        ...frozen,
                        ...prev,
                        [newNodeId]: { x, y },
                      }));
                    });
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-zinc-100 hover:bg-zinc-800/90"
                >
                  <Copy className="h-3.5 w-3.5 text-zinc-400" />
                  Duplicar
                </button>
                {onRunNow &&
                  (nodeMenu.item.status === 'pending' || nodeMenu.item.status === 'failed') && (
                    <button
                      type="button"
                      onClick={() => {
                        onRunNow(nodeMenu.item!);
                        setNodeMenu(null);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-amber-300 hover:bg-amber-500/15"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Enviar agora
                    </button>
                  )}
                <button
                  type="button"
                  onClick={() => {
                    onDelete(nodeMenu.item!);
                    setNodeMenu(null);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-rose-400 hover:bg-rose-500/15"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Excluir
                </button>
              </>
            )
          )}
        </div>
      )}

      {/* Day Pill Right-Click Context Menu */}
      {dayMenu && onDuplicateDay && (
        <div
          style={{ position: 'fixed', left: dayMenu.x, top: dayMenu.y }}
          onClick={(e) => e.stopPropagation()}
          className="z-[95] min-w-[205px] rounded-xl border border-zinc-700/90 bg-[#141418] p-1.5 shadow-2xl"
        >
          <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Dia {dayMenu.dayIndex + 1} · {dayMenu.day.label} ({dayMenu.day.items.length})
          </p>
          <button
            type="button"
            onClick={() => {
              onDuplicateDay(dayMenu.day.items, `Dia ${dayMenu.dayIndex + 1} (${dayMenu.day.label})`);
              setDayMenu(null);
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-emerald-300 hover:bg-emerald-500/15"
          >
            <Copy className="h-3.5 w-3.5" />
            Duplicar dia (+1 dia)
          </button>
        </div>
      )}
    </div>
  );
}
