'use client';

import { Handle, Position, type NodeProps } from '@xyflow/react';
import { sanitizeImageUrl } from '@/lib/format';
import {
  Zap,
  Mic,
  Image as ImageIcon,
  FileText,
  Clock,
  Hourglass,
  GitBranch,
  Shuffle,
  Tag,
  Link2,
  Globe,
  CheckCheck,
  Play,
  Reply,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Users,
  OctagonX,
  QrCode,
  SlidersHorizontal,
} from 'lucide-react';
import {
  CRM_STAGES,
  formatDurationPtBr,
  inferTagNodeVariant,
  TEMPERATURE_OPTIONS,
  TRIGGER_MAP,
} from './funnel-catalog';

export interface ContentStepItem {
  id: string;
  kind: 'text' | 'ptt' | 'image' | 'video' | 'file' | 'delay' | 'menu' | 'link' | 'pix';
  text?: string;
  fileUrl?: string;
  fileName?: string;
  seconds?: number;
  choices?: string[];
  label?: string;
  url?: string;
  pixKey?: string;
  pixKeyType?: 'cpf' | 'cnpj' | 'email' | 'phone' | 'random' | 'copia_cola';
  pixName?: string;
  pixAmount?: string;
}

export interface CustomNodeData extends Record<string, unknown> {
  nodeType:
    | 'start'
    | 'content'
    | 'message'
    | 'audio'
    | 'menu'
    | 'delay'
    | 'wait_reply'
    | 'condition'
    | 'randomizer'
    | 'tag'
    | 'subfunnel'
    | 'webhook'
    | 'group_action'
    | 'end';
  label: string;
  text?: string;
  fileUrl?: string;
  fileName?: string;
  seconds?: number;
  windowStartHour?: number;
  windowEndHour?: number;
  skipWeekends?: boolean;
  timeoutSeconds?: number;
  splitPercent?: number;
  targetFunnelId?: string;
  targetFunnelName?: string;
  webhookUrl?: string;
  authHeader?: string;
  campaignId?: string;
  groupAction?: 'send_message' | 'open_group' | 'close_group' | 'remove_lead';
  triggerType?: string;
  triggerKey?: string;
  triggerTargetLabel?: string;
  productFilter?: string;
  excludeBuyers?: boolean;
  excludeTags?: string[] | string;
  checkoutConnected?: boolean;
  expectedReply?: string;
  tag?: string;
  variant?: 'tags' | 'crm';
  choices?: string[];
  items?: ContentStepItem[];
}

function WhatsAppTextBubble({ text }: { text: string }) {
  const formatted = (text || '')
    .replace(/\{([^|}]+)\|[^}]+\}/g, '$1')
    .replace(/\{\{nome\}\}/gi, 'Maria Silva')
    .replace(/\{\{primeiro_nome\}\}/gi, 'Maria')
    .replace(/\{\{produto\}\}/gi, 'Mentoria Pro')
    .replace(/\{\{valor\}\}/gi, 'R$ 497,00')
    .replace(/\{\{plataforma\}\}/gi, 'Hotmart')
    .replace(/\{\{pix_copia_cola\}\}/gi, '00020126580014BR.GOV...')
    .replace(/\{\{checkout_url\}\}/gi, 'https://pay.exemplo.com/...');

  return (
    <div className="ml-3 rounded-lg rounded-tr-none bg-[#005c4b] px-3 py-2 text-[#e9edef] shadow-sm">
      <p className="line-clamp-4 whitespace-pre-wrap text-[11.5px] leading-relaxed">
        {formatted || 'Digite sua mensagem...'}
      </p>
      <div className="mt-1 flex items-center justify-end gap-1 text-[9.5px] text-[#8696a0]">
        <span>agora</span>
        <CheckCheck className="h-3 w-3 text-[#53bdeb]" />
      </div>
    </div>
  );
}

function WhatsAppAudioBubble({ fileName }: { fileName?: string }) {
  const bars = [35, 65, 90, 50, 80, 100, 60, 40, 85, 70, 45, 95, 55, 35, 65, 50, 80];
  return (
    <div className="ml-3 rounded-lg rounded-tr-none bg-[#005c4b] px-2.5 py-2 text-[#e9edef] shadow-sm">
      <div className="flex items-center gap-2">
        <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#025144] text-[#25d366]">
          <Mic className="h-4 w-4" />
        </div>
        <Play className="h-3.5 w-3.5 shrink-0 fill-[#aebac1] text-[#aebac1]" />
        <div className="flex flex-1 items-center gap-[2px]">
          {bars.map((h, i) => (
            <span
              key={i}
              className="w-[2px] rounded-full bg-[#8696a0]"
              style={{ height: `${Math.max(4, Math.round(h * 0.14))}px` }}
            />
          ))}
        </div>
      </div>
      <div className="mt-1 flex items-center justify-between text-[9.5px] text-[#8696a0]">
        <span className="max-w-[140px] truncate">{fileName || '0:14 · Áudio'}</span>
        <span className="flex items-center gap-1">
          agora <CheckCheck className="h-3 w-3 text-[#53bdeb]" />
        </span>
      </div>
    </div>
  );
}

function WhatsAppImageBubble({
  fileUrl,
  fileName,
  caption,
}: {
  fileUrl?: string;
  fileName?: string;
  caption?: string;
}) {
  const safeUrl = sanitizeImageUrl(fileUrl);
  return (
    <div className="ml-3 overflow-hidden rounded-lg rounded-tr-none bg-[#005c4b] p-1 text-[#e9edef] shadow-sm">
      {safeUrl ? (
        <img
          src={safeUrl}
          alt={fileName || 'Imagem'}
          referrerPolicy="no-referrer"
          className="h-28 w-full rounded-md object-cover"
        />
      ) : (
        <div className="flex h-20 w-full flex-col items-center justify-center gap-1 rounded-md bg-[#025144] text-[#8696a0]">
          <ImageIcon className="h-5 w-5 text-[#25d366]" />
          <span className="text-[10px]">Anexar imagem</span>
        </div>
      )}
      <div className="px-2 pb-0.5 pt-1">
        {caption && <p className="text-[11px] leading-snug text-[#e9edef]">{caption}</p>}
        <div className="flex items-center justify-end gap-1 text-[9.5px] text-[#8696a0]">
          <span>agora</span>
          <CheckCheck className="h-3 w-3 text-[#53bdeb]" />
        </div>
      </div>
    </div>
  );
}

function WhatsAppVideoBubble({ fileName }: { fileName?: string }) {
  return (
    <div className="ml-3 overflow-hidden rounded-lg rounded-tr-none bg-[#005c4b] p-1 text-[#e9edef] shadow-sm">
      <div className="flex h-20 w-full flex-col items-center justify-center gap-1 rounded-md bg-[#025144]">
        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-black/50 text-white">
          <Play className="h-4 w-4 fill-white" />
        </div>
        <span className="max-w-[180px] truncate text-[10px] text-[#aebac1]">
          {fileName || 'Vídeo anexado'}
        </span>
      </div>
      <div className="flex items-center justify-end gap-1 px-2 pt-1 text-[9.5px] text-[#8696a0]">
        <span>agora</span>
        <CheckCheck className="h-3 w-3 text-[#53bdeb]" />
      </div>
    </div>
  );
}

function WhatsAppFileBubble({ fileName }: { fileName?: string }) {
  return (
    <div className="ml-3 rounded-lg rounded-tr-none bg-[#005c4b] p-1.5 text-[#e9edef] shadow-sm">
      <div className="flex items-center gap-2 rounded-md bg-[#025144] px-2.5 py-2">
        <FileText className="h-4 w-4 shrink-0 text-[#25d366]" />
        <span className="truncate text-[11px] font-medium">
          {fileName || 'Documento.pdf'}
        </span>
      </div>
      <div className="mt-1 flex items-center justify-end gap-1 text-[9.5px] text-[#8696a0]">
        <span>agora</span>
        <CheckCheck className="h-3 w-3 text-[#53bdeb]" />
      </div>
    </div>
  );
}

export function FunnelNodeCard({ data, selected }: NodeProps) {
  const nodeData = data as CustomNodeData;
  const items = Array.isArray(nodeData.items) ? nodeData.items : [];
  const menuChoices = Array.isArray(nodeData.choices) ? nodeData.choices : [];

  // Starting Step Card
  if (nodeData.nodeType === 'start') {
    const tType = nodeData.triggerType || 'keyword';
    const tMeta = TRIGGER_MAP.get(tType);
    const tKey = nodeData.triggerKey;
    const tTarget = nodeData.triggerTargetLabel || (tKey ? 'Grupo específico' : 'Qualquer grupo');

    const triggerSummary =
      tType === 'group_join'
        ? `Entrar em: ${tTarget}`
        : tType === 'group_leave'
          ? `Sair de: ${tTarget}`
          : tType === 'keyword'
            ? `Palavra-chave: "${tKey || 'qualquer mensagem'}"`
            : tType === 'tag_added'
              ? `Tag adicionada: ${tKey || 'qualquer tag'}`
              : tType === 'stage_changed'
                ? `Etapa Kanban: ${tTarget || tKey || 'qualquer'}`
                : tMeta?.label || tType;

    return (
      <div
        className={`group relative w-[274px] rounded-xl border bg-[#18181b] text-zinc-100 transition-all ${
          selected
            ? 'border-emerald-500 shadow-[0_0_0_1px_rgba(16,185,129,0.5),0_12px_30px_rgba(0,0,0,0.6)]'
            : 'border-emerald-500/30 shadow-[0_8px_24px_rgba(0,0,0,0.45)] hover:border-emerald-500/60'
        }`}
      >
        <div className="flex items-center justify-between rounded-t-xl border-b border-emerald-500/20 bg-emerald-500/10 px-3.5 py-2">
          <div className="flex items-center gap-2">
            <Zap className="h-3.5 w-3.5 text-emerald-400" />
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-emerald-400">
              Gatilho do Fluxo
            </span>
          </div>
          <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-300">
            INÍCIO
          </span>
        </div>
        <div className="space-y-2 px-3.5 py-2.5">
          <p className="truncate text-[12.5px] font-semibold text-zinc-100">
            {nodeData.label || 'Quando iniciar'}
          </p>
          <p className="rounded-md border border-white/[0.06] bg-[#111113] px-2.5 py-1.5 text-[11px] text-zinc-200">
            {triggerSummary}
          </p>
          {Boolean(nodeData.productFilter) && (
            <p className="truncate rounded border border-zinc-800 bg-zinc-950 px-2 py-1 text-[10px] text-zinc-400">
              Produto: <span className="text-zinc-200">{nodeData.productFilter}</span>
            </p>
          )}
          {(() => {
            const blocked: string[] = [];
            if (nodeData.excludeBuyers) blocked.push('comprador');
            const rawTags = Array.isArray(nodeData.excludeTags)
              ? nodeData.excludeTags.map((t) => String(t || '').trim()).filter(Boolean)
              : typeof nodeData.excludeTags === 'string'
                ? nodeData.excludeTags.split(',').map((t: string) => t.trim()).filter(Boolean)
                : [];
            for (const t of rawTags) {
              if (!blocked.some((b) => b.toLowerCase() === t.toLowerCase())) {
                blocked.push(t);
              }
            }
            if (blocked.length === 0) return null;
            return (
              <div className="space-y-1">
                <div className="truncate rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[10px] font-medium text-amber-300">
                  Bloqueia: {blocked.join(', ')}
                </div>
                {nodeData.excludeBuyers && nodeData.checkoutConnected === false && (
                  <p className="px-0.5 text-[9.5px] font-medium text-amber-400/90">
                    Conecte o pagamento para marcar comprador automaticamente
                  </p>
                )}
              </div>
            );
          })()}
          {tMeta?.requiresIntegration && (
            <div
              className={`flex items-center gap-1.5 rounded-md border px-2 py-1 text-[10px] font-medium ${
                nodeData.checkoutConnected
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
              }`}
            >
              {nodeData.checkoutConnected ? (
                <>
                  <CheckCircle2 className="h-3 w-3 shrink-0" />
                  Checkout conectado
                </>
              ) : (
                <>
                  <AlertCircle className="h-3 w-3 shrink-0" />
                  Clique para conectar checkout
                </>
              )}
            </div>
          )}
        </div>
        <Handle
          type="source"
          position={Position.Right}
          className="!-right-[7px] !h-3.5 !w-3.5 !rounded-full !border-2 !border-[#18181b] !bg-emerald-400 transition-transform group-hover:scale-110"
        />
      </div>
    );
  }

  const isWhatsAppPreviewNode =
    nodeData.nodeType === 'content' ||
    nodeData.nodeType === 'message' ||
    nodeData.nodeType === 'audio' ||
    nodeData.nodeType === 'menu';

  const actionsList = Array.isArray(nodeData.actions)
    ? (nodeData.actions as Array<{ type: string; key?: string; value?: string }>)
    : [];

  return (
    <div
      className={`group relative w-[304px] select-none overflow-visible rounded-xl border bg-[#18181b] text-zinc-100 transition-all duration-150 ${
        selected
          ? 'border-emerald-500 shadow-[0_0_0_1px_rgba(16,185,129,0.45),0_16px_40px_rgba(0,0,0,0.65)]'
          : 'border-white/[0.1] shadow-[0_8px_24px_rgba(0,0,0,0.45)] hover:border-white/[0.2]'
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!-left-[7px] !top-6 !h-3.5 !w-3.5 !rounded-full !border-2 !border-[#18181b] !bg-zinc-400 transition-transform group-hover:scale-110"
      />

      {/* Card Header */}
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          {isWhatsAppPreviewNode ? (
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#25d366]" />
          ) : nodeData.nodeType === 'delay' ? (
            <Clock className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          ) : nodeData.nodeType === 'wait_reply' ? (
            <Hourglass className="h-3.5 w-3.5 shrink-0 text-orange-400" />
          ) : nodeData.nodeType === 'condition' ? (
            <GitBranch className="h-3.5 w-3.5 shrink-0 text-sky-400" />
          ) : nodeData.nodeType === 'randomizer' ? (
            <Shuffle className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
          ) : nodeData.nodeType === 'tag' ? (
            inferTagNodeVariant(nodeData) === 'tags' ? (
              <Tag className="h-3.5 w-3.5 shrink-0 text-teal-400" />
            ) : (
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-sky-400" />
            )
          ) : nodeData.nodeType === 'subfunnel' ? (
            <Link2 className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
          ) : nodeData.nodeType === 'group_action' ? (
            <Users className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          ) : nodeData.nodeType === 'end' ? (
            <OctagonX className="h-3.5 w-3.5 shrink-0 text-rose-400" />
          ) : (
            <Globe className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          )}
          <span className="truncate text-[12.5px] font-semibold text-zinc-100">
            {nodeData.label}
          </span>
        </div>
        {isWhatsAppPreviewNode && (
          <span className="rounded bg-[#25d366]/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-[#25d366]">
            WhatsApp
          </span>
        )}
      </div>

      {/* Body */}
      {isWhatsAppPreviewNode ? (
        <div className="space-y-2 rounded-b-xl bg-[#0b141a] p-3">
          {nodeData.nodeType === 'content' && items.length > 0 ? (
            items.map((item, idx) => (
              <div key={item.id || idx}>
                {item.kind === 'text' && <WhatsAppTextBubble text={item.text || ''} />}
                {item.kind === 'ptt' && <WhatsAppAudioBubble fileName={item.fileName} />}
                {item.kind === 'image' && (
                  <WhatsAppImageBubble
                    fileUrl={item.fileUrl}
                    fileName={item.fileName}
                    caption={item.text}
                  />
                )}
                {item.kind === 'video' && <WhatsAppVideoBubble fileName={item.fileName} />}
                {item.kind === 'file' && <WhatsAppFileBubble fileName={item.fileName} />}
                {item.kind === 'delay' && (
                  <div className="flex items-center gap-1.5 px-1 text-[10.5px] font-medium text-[#25d366]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#25d366]" />
                    digitando... ({item.seconds || 3}s)
                  </div>
                )}
                {item.kind === 'link' && (
                  <div className="ml-3 rounded-lg rounded-tr-none bg-[#005c4b] p-2 text-[#e9edef] shadow-sm">
                    {item.text && (
                      <p className="mb-1.5 line-clamp-2 text-[11px] leading-snug">{item.text}</p>
                    )}
                    <div className="flex items-center gap-2 rounded-md bg-[#025144] px-2.5 py-1.5 text-[10.5px] text-sky-300">
                      <Link2 className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate font-medium">
                        {item.label || item.url || 'Link rastreado'}
                      </span>
                    </div>
                  </div>
                )}
                {item.kind === 'pix' && (
                  <div className="ml-3 space-y-1">
                    <div className="rounded-lg rounded-tr-none bg-[#005c4b] p-2 text-[#e9edef] shadow-sm">
                      <div className="flex items-center gap-1.5 text-[10.5px] font-semibold text-emerald-300">
                        <QrCode className="h-3.5 w-3.5 shrink-0" />
                        <span>PIX{item.pixAmount ? ` • ${item.pixAmount}` : ''}</span>
                      </div>
                      {item.pixName && (
                        <p className="mt-0.5 truncate text-[10.5px] text-zinc-200">
                          {item.pixName}
                        </p>
                      )}
                    </div>
                    <div className="rounded-lg rounded-tr-none bg-[#005c4b]/90 px-2.5 py-1 font-mono text-[10px] text-emerald-200">
                      <span className="block truncate">
                        {item.pixKey || '{{pix_copia_cola}}'}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            ))
          ) : (
            <>
              {(nodeData.nodeType === 'message' || nodeData.nodeType === 'menu') && (
                <WhatsAppTextBubble text={nodeData.text || ''} />
              )}
              {nodeData.nodeType === 'audio' && (
                <WhatsAppAudioBubble fileName={nodeData.fileName} />
              )}
            </>
          )}

          {(nodeData.nodeType === 'menu' || nodeData.nodeType === 'content') &&
            menuChoices.length > 0 && (
              <div className="ml-3 space-y-1 pt-0.5">
                {menuChoices.map((choice, i) => (
                  <div
                    key={i}
                    className="relative flex items-center justify-center rounded-lg bg-[#202c33] px-3 py-1.5 text-[11px] font-medium text-[#00a884] shadow-sm"
                  >
                    <Reply className="mr-1.5 h-3 w-3" />
                    <span className="truncate">{choice}</span>
                    <Handle
                      type="source"
                      id={`choice_${i}`}
                      position={Position.Right}
                      className="!-right-[19px] !h-3 !w-3 !rounded-full !border-2 !border-[#0b141a] !bg-[#25d366]"
                    />
                  </div>
                ))}
              </div>
            )}

          {(Boolean(nodeData.waitForReply) ||
            ((nodeData.nodeType === 'menu' || nodeData.nodeType === 'content') &&
              menuChoices.length > 0)) && (
            <div className="space-y-1 pt-1">
              {Boolean(nodeData.waitForReply) && menuChoices.length === 0 && (
                <div className="relative flex items-center justify-between rounded-lg bg-[#202c33]/90 px-2.5 py-1 text-[10.5px] font-medium text-emerald-400">
                  <span>Respondeu</span>
                  <Handle
                    type="source"
                    id="replied"
                    position={Position.Right}
                    className="!-right-[19px] !h-3 !w-3 !rounded-full !border-2 !border-[#0b141a] !bg-emerald-400"
                  />
                </div>
              )}
              <div className="relative flex items-center justify-between rounded-lg bg-[#202c33]/90 px-2.5 py-1 text-[10.5px] font-medium text-amber-400">
                <span>
                  Sem resposta ({formatDurationPtBr(nodeData.timeoutSeconds || 7200)})
                </span>
                <Handle
                  type="source"
                  id="timeout"
                  position={Position.Right}
                  className="!-right-[19px] !h-3 !w-3 !rounded-full !border-2 !border-[#0b141a] !bg-amber-400"
                />
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2 p-3">
          {nodeData.nodeType === 'delay' && (
            <div className="flex items-center justify-between rounded-lg border border-white/[0.08] bg-[#232329] p-2.5 text-[11.5px]">
              <span className="text-zinc-400">Aguardar</span>
              <span className="font-medium text-amber-400">
                {formatDurationPtBr(nodeData.seconds || 60)}
                {nodeData.windowStartHour !== undefined && nodeData.windowEndHour !== undefined
                  ? ` (${nodeData.windowStartHour}h–${nodeData.windowEndHour}h)`
                  : ''}
                {nodeData.skipWeekends ? ' · seg–sex' : ''}
              </span>
            </div>
          )}

          {nodeData.nodeType === 'wait_reply' && (
            <div className="space-y-2">
              <div className="mr-4 rounded-lg rounded-tl-none bg-[#202c33] px-3 py-2 text-[11px] text-[#aebac1]">
                Aguardando resposta... ({formatDurationPtBr(nodeData.timeoutSeconds || 7200)})
                {Boolean(nodeData.saveToField) && (
                  <span className="mt-1 block font-mono text-[10px] text-emerald-400">
                    Salvar em: {String(nodeData.saveToField).replace('customFields.', '')}
                  </span>
                )}
              </div>
              <div className="space-y-1">
                <div className="relative flex items-center justify-between rounded-lg border border-white/[0.08] bg-[#232329] px-2.5 py-1.5 text-[11px] text-emerald-400">
                  <span className="flex items-center gap-1.5">
                    <CheckCircle2 className="h-3 w-3" /> Respondeu
                  </span>
                  <Handle
                    type="source"
                    id="replied"
                    position={Position.Right}
                    className="!-right-[19px] !h-3 !w-3 !rounded-full !border-2 !border-[#18181b] !bg-emerald-400"
                  />
                </div>
                <div className="relative flex items-center justify-between rounded-lg border border-white/[0.08] bg-[#232329] px-2.5 py-1.5 text-[11px] text-amber-400">
                  <span className="flex items-center gap-1.5">
                    <AlertCircle className="h-3 w-3" /> Sem resposta
                  </span>
                  <Handle
                    type="source"
                    id="timeout"
                    position={Position.Right}
                    className="!-right-[19px] !h-3 !w-3 !rounded-full !border-2 !border-[#18181b] !bg-amber-400"
                  />
                </div>
              </div>
            </div>
          )}

          {nodeData.nodeType === 'condition' && (
            <div className="space-y-1.5">
              <div className="rounded-lg border border-white/[0.08] bg-[#232329] p-2.5 text-[11.5px] text-zinc-300">
                {Array.isArray(nodeData.rules) && nodeData.rules.length > 0 ? (
                  <span>
                    Se{' '}
                    <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-semibold text-sky-300">
                      {nodeData.combinator === 'OR' ? 'QUALQUER' : 'TODAS'}
                    </span>{' '}
                    ({nodeData.rules.length} regra{nodeData.rules.length > 1 ? 's' : ''})
                  </span>
                ) : (
                  <>
                    Se contiver{' '}
                    <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-sky-300">
                      {nodeData.expectedReply || 'sim'}
                    </span>
                  </>
                )}
              </div>
              <div className="relative flex items-center justify-between rounded-lg border border-white/[0.08] bg-[#232329] px-2.5 py-1.5 text-[11px] text-emerald-400">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3 w-3" /> Sim
                </span>
                <Handle
                  type="source"
                  id="true"
                  position={Position.Right}
                  className="!-right-[19px] !h-3 !w-3 !rounded-full !border-2 !border-[#18181b] !bg-emerald-400"
                />
              </div>
              <div className="relative flex items-center justify-between rounded-lg border border-white/[0.08] bg-[#232329] px-2.5 py-1.5 text-[11px] text-rose-400">
                <span className="flex items-center gap-1.5">
                  <XCircle className="h-3 w-3" /> Não
                </span>
                <Handle
                  type="source"
                  id="false"
                  position={Position.Right}
                  className="!-right-[19px] !h-3 !w-3 !rounded-full !border-2 !border-[#18181b] !bg-rose-400"
                />
              </div>
            </div>
          )}

          {nodeData.nodeType === 'randomizer' && (
            <div className="space-y-1">
              <div className="relative flex items-center justify-between rounded-lg border border-white/[0.08] bg-[#232329] px-2.5 py-1.5 text-[11px] text-cyan-300">
                <span>Caminho A ({nodeData.splitPercent ?? 50}%)</span>
                <Handle
                  type="source"
                  id="path_a"
                  position={Position.Right}
                  className="!-right-[19px] !h-3 !w-3 !rounded-full !border-2 !border-[#18181b] !bg-cyan-400"
                />
              </div>
              <div className="relative flex items-center justify-between rounded-lg border border-white/[0.08] bg-[#232329] px-2.5 py-1.5 text-[11px] text-sky-300">
                <span>Caminho B ({100 - (nodeData.splitPercent ?? 50)}%)</span>
                <Handle
                  type="source"
                  id="path_b"
                  position={Position.Right}
                  className="!-right-[19px] !h-3 !w-3 !rounded-full !border-2 !border-[#18181b] !bg-sky-400"
                />
              </div>
            </div>
          )}

          {nodeData.nodeType === 'tag' && (() => {
            const isTags = inferTagNodeVariant(nodeData) === 'tags';
            const stageLabel = new Map<string, string>(CRM_STAGES.map((s) => [s.id, s.label]));
            const tempLabel = new Map<string, string>(
              TEMPERATURE_OPTIONS.map((t) => [t.value, t.label]),
            );
            return (
              <div
                className={`space-y-1.5 rounded-lg border border-white/[0.08] bg-[#232329] p-2.5 text-[11px] ${
                  isTags ? 'text-teal-300' : 'text-sky-300'
                }`}
              >
                {actionsList.length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    {actionsList.slice(0, 4).map((op, i) => {
                      if (op.type === 'add_tag') {
                        return (
                          <span
                            key={i}
                            className="inline-flex max-w-full items-center truncate rounded-md border border-emerald-500/30 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300"
                          >
                            + {op.value || 'etiqueta'}
                          </span>
                        );
                      }
                      if (op.type === 'remove_tag') {
                        return (
                          <span
                            key={i}
                            className="inline-flex max-w-full items-center truncate rounded-md border border-rose-500/30 bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-medium text-rose-300"
                          >
                            − {op.value || 'etiqueta'}
                          </span>
                        );
                      }
                      return (
                        <div key={i} className="w-full truncate text-[10.5px] text-zinc-200">
                          {op.type === 'set_stage' &&
                            `→ Etapa: ${stageLabel.get(op.value || '') || op.value || '...'}`}
                          {op.type === 'add_lead_score' &&
                            `★ Pontos: ${Number(op.value || 0) >= 0 ? `+${op.value || 0}` : op.value}`}
                          {op.type === 'set_temperature' &&
                            `● Temperatura: ${tempLabel.get(op.value || '') || op.value || '...'}`}
                          {op.type === 'set_field' && `= Campo: ${op.key || '...'}`}
                          {op.type === 'clear_field' && `× Limpar: ${op.key || '...'}`}
                          {op.type === 'remove_from_campaign_group' && '− Remover de grupos'}
                          {op.type === 'stop_other_funnels' && '■ Encerrar outros fluxos'}
                          {op.type === 'pause_bot' && '⏸ Pausar automação'}
                          {op.type === 'notify_team' && '🔔 Avisar equipe'}
                        </div>
                      );
                    })}
                    {actionsList.length > 4 && (
                      <div className="w-full text-[10px] text-zinc-500">
                        +{actionsList.length - 4} ação(ões)
                      </div>
                    )}
                  </div>
                ) : (
                  <span className="inline-flex rounded-md border border-teal-500/30 bg-teal-500/15 px-1.5 py-0.5 text-[10px] font-medium text-teal-300">
                    + {nodeData.tag || 'interessado'}
                  </span>
                )}
              </div>
            );
          })()}

          {nodeData.nodeType === 'subfunnel' && (
            <div className="truncate rounded-lg border border-white/[0.08] bg-[#232329] p-2.5 text-[11.5px] text-cyan-300">
              Ir para:{' '}
              <span className="font-medium text-zinc-100">
                {nodeData.targetFunnelName || nodeData.targetFunnelId?.slice(0, 8) || 'Selecionar funil'}
              </span>
            </div>
          )}

          {nodeData.nodeType === 'webhook' && (
            <div className="truncate rounded-lg border border-white/[0.08] bg-[#232329] p-2.5 font-mono text-[10.5px] text-amber-300">
              POST {nodeData.webhookUrl || 'https://...'}
            </div>
          )}

          {nodeData.nodeType === 'group_action' && (
            <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-2.5 text-[11.5px] text-emerald-300">
              {nodeData.groupAction === 'open_group'
                ? 'Abrir grupos da campanha'
                : nodeData.groupAction === 'close_group'
                  ? 'Fechar grupos da campanha'
                  : nodeData.groupAction === 'remove_lead'
                    ? 'Remover lead dos grupos'
                    : `${nodeData.mentionAll ? '[@todos] ' : ''}Enviar nos grupos: ${(nodeData.text || 'Mensagem...').slice(0, 48)}`}
            </div>
          )}

          {nodeData.nodeType === 'end' && (
            <div className="space-y-1 rounded-lg border border-rose-500/25 bg-rose-500/10 p-2.5 text-[11.5px] text-rose-300">
              <p className="font-medium">Encerra a execução deste fluxo</p>
              {nodeData.text && (
                <p className="line-clamp-2 text-[10.5px] text-rose-200/75">{nodeData.text}</p>
              )}
            </div>
          )}
        </div>
      )}

      {nodeData.nodeType !== 'condition' &&
        nodeData.nodeType !== 'wait_reply' &&
        nodeData.nodeType !== 'randomizer' &&
        nodeData.nodeType !== 'end' &&
        !(
          (nodeData.nodeType === 'menu' || nodeData.nodeType === 'content') &&
          menuChoices.length > 0
        ) && (
          <Handle
            type="source"
            position={Position.Right}
            className="!-right-[7px] !top-6 !h-3.5 !w-3.5 !rounded-full !border-2 !border-[#18181b] !bg-[#25d366] transition-transform group-hover:scale-110"
          />
        )}
    </div>
  );
}
