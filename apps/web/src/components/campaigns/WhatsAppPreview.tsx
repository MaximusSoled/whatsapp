'use client';

import type { ReactNode } from 'react';
import { FileText, Mic, Lock, Unlock, Image as ImageIcon, CheckCheck, Users } from 'lucide-react';
import { resolveSpintaxPreview, sanitizeImageUrl } from '@/lib/format';
import { previewGroupName } from './types';

export interface WhatsAppPreviewProps {
  actionType: 'send_message' | 'open_group' | 'close_group' | 'update_meta';
  messageType?: 'text' | 'image' | 'video' | 'audio' | 'ptt' | 'document' | 'poll';
  groupName?: string;
  groupSortOrder?: number;
  campaignName?: string;
  text?: string;
  fileUrl?: string;
  fileName?: string;
  choices?: string[];
  metaKind?: 'rename' | 'description' | 'photo' | 'bundle';
  namePrefix?: string;
  nameTemplate?: string;
  description?: string;
  photoUrl?: string;
  groupAccess?: 'keep' | 'open' | 'close';
  followUpText?: string;
}

function renderWhatsAppInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const regex = /(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const inner = token.slice(1, -1);
    if (token.startsWith('*')) {
      nodes.push(
        <strong key={key++} className="font-semibold text-zinc-50">
          {inner}
        </strong>,
      );
    } else if (token.startsWith('_')) {
      nodes.push(
        <em key={key++} className="italic text-zinc-100">
          {inner}
        </em>,
      );
    } else {
      nodes.push(
        <s key={key++} className="text-zinc-300">
          {inner}
        </s>,
      );
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

export function WhatsAppPreview({
  actionType,
  messageType = 'text',
  groupName = 'Lançamento VIP #01',
  groupSortOrder = 1,
  campaignName = 'Sua Campanha',
  text = '',
  fileUrl = '',
  fileName = '',
  choices = [],
  metaKind = 'bundle',
  namePrefix = '',
  nameTemplate = '',
  description = '',
  photoUrl = '',
  groupAccess = 'keep',
  followUpText = '',
}: WhatsAppPreviewProps) {
  const effectiveNameTemplate = (nameTemplate || namePrefix || '').trim();
  const displayGroupTitle =
    actionType === 'update_meta' &&
    (metaKind === 'rename' || metaKind === 'bundle') &&
    effectiveNameTemplate
      ? previewGroupName(effectiveNameTemplate, groupName, campaignName, groupSortOrder)
      : groupName;

  const replaceVars = (raw: string) =>
    resolveSpintaxPreview(raw)
      .replace(/\{\{\s*grupo\s*\}\}/gi, displayGroupTitle)
      .replace(/\{\{\s*nome_atual\s*\}\}/gi, groupName)
      .replace(/\{\{\s*campanha\s*\}\}/gi, campaignName)
      .replace(/\{\{\s*numero\s*\}\}/gi, String(groupSortOrder).padStart(2, '0'));

  const previewText = replaceVars(text);
  const previewFollowUp = replaceVars(followUpText);
  const previewDescription = replaceVars(description);

  const safeMediaUrl = sanitizeImageUrl(fileUrl);
  const safeMetaPhotoUrl = sanitizeImageUrl(photoUrl);
  const showHeaderPhoto =
    safeMetaPhotoUrl && actionType === 'update_meta' && (metaKind === 'photo' || metaKind === 'bundle');

  const isBundle = actionType === 'update_meta' && metaKind === 'bundle';
  const showNameChange =
    actionType === 'update_meta' && ((metaKind === 'rename' && effectiveNameTemplate) || (isBundle && effectiveNameTemplate));
  const showDescChange =
    actionType === 'update_meta' && ((metaKind === 'description' && previewDescription.trim()) || (isBundle && previewDescription.trim()));
  const showPhotoChange =
    actionType === 'update_meta' && (metaKind === 'photo' || (isBundle && Boolean(safeMetaPhotoUrl)));
  const showAccessChange = isBundle && (groupAccess === 'open' || groupAccess === 'close');

  return (
    <div className="overflow-hidden rounded-2xl border border-zinc-800/80 bg-[#0b141a]">
      {/* WhatsApp-style top header */}
      <div className="flex items-center gap-3 border-b border-white/10 bg-[#1f2c34] px-3.5 py-2.5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-emerald-600/25 text-emerald-300">
          {showHeaderPhoto ? (
            <img
              src={safeMetaPhotoUrl}
              alt="Capa do grupo"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          ) : (
            <Users className="h-4 w-4" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold text-zinc-100">{displayGroupTitle}</p>
          <p className="truncate text-[10px] text-zinc-400">
            {showAccessChange
              ? groupAccess === 'close'
                ? 'Apenas admins podem enviar mensagens'
                : 'Todos os participantes podem falar'
              : 'Você, equipe e participantes'}
          </p>
        </div>
      </div>

      {/* Chat canvas */}
      <div className="min-h-[260px] space-y-2.5 bg-[#0b141a] p-4">
        <div className="flex justify-center">
          <span className="rounded-lg bg-[#182229] px-2.5 py-0.5 text-[10px] font-medium text-zinc-400">
            Pré-visualização
          </span>
        </div>

        {actionType === 'open_group' && (
          <div className="flex justify-center pt-6">
            <div className="flex max-w-[92%] items-center gap-2 rounded-xl border border-emerald-500/20 bg-[#182229] px-3.5 py-2.5 text-center text-xs text-emerald-300">
              <Unlock className="h-4 w-4 shrink-0" />
              <span>Todos os participantes podem enviar mensagens.</span>
            </div>
          </div>
        )}

        {actionType === 'close_group' && (
          <div className="flex justify-center pt-6">
            <div className="flex max-w-[92%] items-center gap-2 rounded-xl border border-amber-500/20 bg-[#182229] px-3.5 py-2.5 text-center text-xs text-amber-300">
              <Lock className="h-4 w-4 shrink-0" />
              <span>Somente administradores podem enviar mensagens.</span>
            </div>
          </div>
        )}

        {actionType === 'update_meta' && (
          <div className="space-y-2">
            {!showNameChange && !showDescChange && !showPhotoChange && !showAccessChange && !previewFollowUp.trim() && (
              <div className="rounded-xl border border-dashed border-zinc-700/80 bg-[#182229]/60 px-4 py-8 text-center text-xs text-zinc-400">
                Marque ao menos uma alteração ao lado para visualizar como ficará no WhatsApp.
              </div>
            )}

            {showNameChange && (
              <div className="mx-auto w-fit max-w-[95%] rounded-lg bg-[#182229] px-3 py-1.5 text-center text-[11px] text-zinc-300">
                Você mudou o nome para{' '}
                <strong className="font-semibold text-emerald-300">{displayGroupTitle}</strong>
              </div>
            )}

            {showPhotoChange && (
              <div className="mx-auto w-fit rounded-xl bg-[#182229] px-4 py-2.5 text-center">
                <p className="mb-1.5 text-[10.5px] font-medium text-sky-300">
                  Você alterou a foto do grupo
                </p>
                {safeMetaPhotoUrl ? (
                  <img
                    src={safeMetaPhotoUrl}
                    alt="Nova capa"
                    referrerPolicy="no-referrer"
                    className="mx-auto h-16 w-16 rounded-full border border-zinc-700 object-cover"
                  />
                ) : (
                  <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-dashed border-zinc-700 bg-[#0b141a] text-zinc-500">
                    <ImageIcon className="h-5 w-5" />
                  </div>
                )}
              </div>
            )}

            {showDescChange && (
              <div className="rounded-xl border border-white/5 bg-[#182229] p-2.5 text-left">
                <p className="mb-1 text-[10px] font-medium text-sky-300">
                  Descrição atualizada
                </p>
                <p className="whitespace-pre-wrap break-words rounded-lg bg-[#0b141a] p-2 text-[11px] leading-relaxed text-zinc-300">
                  {previewDescription}
                </p>
              </div>
            )}

            {showAccessChange && (
              <div
                className={`mx-auto flex w-fit items-center gap-1.5 rounded-lg bg-[#182229] px-3 py-1.5 text-[11px] ${
                  groupAccess === 'open' ? 'text-emerald-300' : 'text-amber-300'
                }`}
              >
                {groupAccess === 'open' ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                <span>
                  {groupAccess === 'open'
                    ? 'Grupo aberto para todos os participantes'
                    : 'Grupo fechado (somente admins falam)'}
                </span>
              </div>
            )}

            {previewFollowUp.trim() && (
              <div className="flex justify-end pt-1">
                <div className="w-full max-w-[92%] space-y-1 rounded-xl rounded-tr-sm bg-[#005c4b] p-2.5 text-xs text-zinc-100 shadow-sm">
                  <p className="whitespace-pre-wrap break-words text-[12px] leading-relaxed">
                    {renderWhatsAppInline(previewFollowUp)}
                  </p>
                  <div className="flex items-center justify-end gap-1 text-[10px] text-emerald-100/75">
                    <span className="tabular-nums">20:00</span>
                    <CheckCheck className="h-3.5 w-3.5 text-sky-300" />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {actionType === 'send_message' && (
          <div className="flex justify-end">
            <div className="w-full max-w-[92%] space-y-2 rounded-xl rounded-tr-sm bg-[#005c4b] p-2.5 text-xs text-zinc-100 shadow-sm">
              {messageType === 'image' && (
                <div className="overflow-hidden rounded-lg bg-black/30">
                  {safeMediaUrl ? (
                    <img
                      src={safeMediaUrl}
                      alt="Prévia da imagem"
                      referrerPolicy="no-referrer"
                      className="max-h-48 w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-32 items-center justify-center gap-2 text-[11px] text-zinc-300/70">
                      <ImageIcon className="h-4 w-4" />
                      Envie uma imagem para visualizar
                    </div>
                  )}
                </div>
              )}

              {messageType === 'video' && (
                <div className="overflow-hidden rounded-lg bg-black/40">
                  {safeMediaUrl ? (
                    <video src={safeMediaUrl} controls className="max-h-48 w-full rounded-lg" />
                  ) : (
                    <div className="flex h-28 items-center justify-center text-[11px] text-zinc-300/70">
                      Envie um vídeo MP4 para visualizar
                    </div>
                  )}
                </div>
              )}

              {(messageType === 'ptt' || messageType === 'audio') && (
                <div className="flex items-center gap-2.5 rounded-lg bg-black/20 p-2">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-400 text-zinc-950">
                    <Mic className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    {safeMediaUrl ? (
                      <audio src={safeMediaUrl} controls className="h-7 w-full" />
                    ) : (
                      <div className="flex h-6 items-center gap-1">
                        {Array.from({ length: 18 }).map((_, idx) => (
                          <span
                            key={idx}
                            className="w-1 rounded-full bg-emerald-200/50"
                            style={{ height: `${6 + ((idx * 7) % 14)}px` }}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {messageType === 'document' && (
                <div className="flex items-center gap-2.5 rounded-lg bg-black/20 p-2.5">
                  <FileText className="h-6 w-6 shrink-0 text-emerald-200" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11px] font-medium text-zinc-100">
                      {fileName || 'documento.pdf'}
                    </p>
                    <p className="text-[10px] text-emerald-100/70">Arquivo PDF / Documento</p>
                  </div>
                </div>
              )}

              {messageType === 'poll' ? (
                <div className="space-y-2">
                  <p className="whitespace-pre-wrap break-words text-[13px] font-semibold leading-snug text-white">
                    {previewText || 'Pergunta da enquete...'}
                  </p>
                  <p className="text-[10px] text-emerald-100/70">Selecione uma opção</p>
                  <div className="space-y-1.5">
                    {(choices.filter(Boolean).length > 0
                      ? choices.filter(Boolean)
                      : ['Opção 1', 'Opção 2']
                    ).map((opt, idx) => (
                      <div
                        key={idx}
                        className="flex items-center gap-2 rounded-lg bg-black/20 px-2.5 py-1.5 text-[11px]"
                      >
                        <span className="h-3.5 w-3.5 shrink-0 rounded-full border border-emerald-200/60" />
                        <span className="truncate">{opt}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                (previewText || messageType === 'text') && (
                  <p className="whitespace-pre-wrap break-words text-[12px] leading-relaxed text-zinc-100">
                    {previewText
                      ? renderWhatsAppInline(previewText)
                      : 'Sua mensagem aparecerá aqui em tempo real...'}
                  </p>
                )
              )}

              <div className="flex items-center justify-end gap-1 text-[10px] text-emerald-100/75">
                <span className="tabular-nums">20:00</span>
                <CheckCheck className="h-3.5 w-3.5 text-sky-300" />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
