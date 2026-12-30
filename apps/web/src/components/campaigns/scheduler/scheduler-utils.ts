import { FileText, Image as ImageIcon, ListChecks, Mic, Video } from 'lucide-react';
import type { ScheduleItem } from '../types';

export type MsgType = 'text' | 'image' | 'video' | 'ptt' | 'document' | 'poll';

export interface ComposerBlock {
  id: string;
  type: MsgType;
  text: string;
  fileUrl: string;
  fileName: string;
  choices: string[];
  mentionAll: boolean;
  delaySec: number;
}

export const MAX_SCHEDULE_BLOCKS = 8;

let blockIdCounter = 0;
export function nextBlockId(): string {
  blockIdCounter += 1;
  return `blk_${Date.now()}_${blockIdCounter}`;
}

export function createEmptyBlock(overrides?: Partial<ComposerBlock>): ComposerBlock {
  return {
    id: nextBlockId(),
    type: 'text',
    text: '',
    fileUrl: '',
    fileName: '',
    choices: ['Sim, vou participar!', 'Quero saber mais'],
    mentionAll: true,
    delaySec: 2,
    ...overrides,
  };
}

export const MEDIA_TYPES: Array<{ id: MsgType; label: string; icon: typeof FileText }> = [
  { id: 'text', label: 'Texto', icon: FileText },
  { id: 'image', label: 'Imagem', icon: ImageIcon },
  { id: 'video', label: 'Vídeo', icon: Video },
  { id: 'ptt', label: 'Áudio', icon: Mic },
  { id: 'document', label: 'PDF', icon: FileText },
  { id: 'poll', label: 'Enquete', icon: ListChecks },
];

export const PHASE_STRIP = [
  { key: 'captacao', label: 'Captação', phaseTag: '', hint: 'Grupos enchem com nome normal' },
  { key: 'aula_20h', label: 'Aula / Aquecimento', phaseTag: 'aula_20h', hint: 'Trocar capa/título para aula' },
  { key: 'ao_vivo', label: 'AO VIVO', phaseTag: 'ao_vivo', hint: 'Sinalizar transmissão no ar' },
  { key: 'carrinho_aberto', label: 'Carrinho Aberto', phaseTag: 'carrinho_aberto', hint: 'Oferta + abrir dúvidas' },
  { key: 'ultimas_horas', label: 'Últimas Horas', phaseTag: 'ultimas_horas', hint: 'Urgência de encerramento' },
  { key: 'encerrado', label: 'Encerrado', phaseTag: 'encerrado', hint: 'Fechar e agradecer turma' },
] as const;

export const PHASE_TAG_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Sem fase' },
  { value: 'captacao', label: 'Captação' },
  { value: 'aquecimento', label: 'Aquecimento' },
  { value: 'engajamento', label: 'Engajamento' },
  { value: 'aula_20h', label: 'Aula / Antecipação' },
  { value: 'ao_vivo', label: 'AO VIVO' },
  { value: 'carrinho_aberto', label: 'Oferta / Carrinho' },
  { value: 'ultimas_horas', label: 'Escassez / Últimas Horas' },
  { value: 'encerrado', label: 'Fechamento' },
  { value: 'pos_venda', label: 'Pós-fechamento' },
];

export function toLocalDatetimeInput(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatClockLimit(iso?: string | null): { short: string; full: string } | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const short = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const full = d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  return { short, full };
}

export function getTrafficCounts(
  item: ScheduleItem,
  totalCampaignGroups: number,
): { pending: number; delivered: number; failed: number; targetCount: number } {
  const targetCount = item.payload?.targetGroupIds?.length
    ? item.payload.targetGroupIds.length
    : totalCampaignGroups;
  const report = item.payload?.executionReport;
  if (report) {
    const delivered = report.delivered ?? 0;
    const failed = report.failed ?? 0;
    const pending =
      item.status === 'pending' || item.status === 'processing'
        ? Math.max((report.total || targetCount) - delivered - failed, 0)
        : 0;
    return { pending, delivered, failed, targetCount };
  }
  if (item.status === 'done') {
    return { pending: 0, delivered: targetCount, failed: 0, targetCount };
  }
  if (item.status === 'failed') {
    return { pending: 0, delivered: 0, failed: targetCount, targetCount };
  }
  return { pending: targetCount, delivered: 0, failed: 0, targetCount };
}

export function getCardPreviewText(item: ScheduleItem): string {
  return (
    item.payload?.text ||
    item.payload?.blocks?.find((b) => b.text?.trim())?.text ||
    item.payload?.followUpText ||
    ''
  );
}

export function getActionLabel(item: ScheduleItem): string {
  if (item.payload?.title) return item.payload.title;
  switch (item.actionType) {
    case 'open_group':
      return 'Abrir grupos';
    case 'close_group':
      return 'Fechar grupos';
    case 'update_meta':
      if (item.payload?.metaKind === 'bundle') return 'Virada de identidade nos grupos';
      if (item.payload?.metaKind === 'photo') return 'Trocar capa dos grupos';
      if (item.payload?.metaKind === 'description') return 'Trocar descrição dos grupos';
      return 'Renomear grupos';
    default: {
      const mt = item.payload?.blocks?.[0]?.type || item.payload?.messageType || 'text';
      if (mt === 'poll') return 'Enquete nos grupos';
      if (mt === 'image') return 'Imagem com legenda';
      if (mt === 'video') return 'Vídeo nos grupos';
      if (mt === 'ptt' || mt === 'audio') return 'Áudio nos grupos';
      if (mt === 'document') return 'PDF / Documento';
      return 'Mensagem nos grupos';
    }
  }
}
