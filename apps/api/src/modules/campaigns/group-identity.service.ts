import { z } from 'zod';
import { isAllowedMediaRef } from '../../lib/media-resolver.js';
import { renderMessageTemplate } from '../../lib/text-utils.js';
import type { WhatsAppProvider } from '../../providers/whatsapp-provider.interface.js';

const mediaRefSchema = z
  .string()
  .min(1)
  .refine(isAllowedMediaRef, 'Envie um arquivo ou informe uma URL http(s) válida');

export const groupIdentityPatchSchema = z.object({
  nameTemplate: z.string().trim().max(120).optional(),
  description: z.string().max(512).optional(),
  photoUrl: mediaRefSchema.optional(),
  groupAccess: z.enum(['keep', 'open', 'close']).optional(),
  followUpText: z.string().max(4000).optional(),
});

export const identityPresetSchema = groupIdentityPatchSchema.extend({
  id: z.string().min(1).max(64),
  label: z.string().trim().min(1).max(80),
  phaseTag: z.string().trim().max(60).optional(),
});

export type GroupIdentityPatch = z.infer<typeof groupIdentityPatchSchema>;
export type IdentityPreset = z.infer<typeof identityPresetSchema>;

export interface GroupIdentityTarget {
  id: string;
  groupJid: string;
  name: string;
  sortOrder: number;
  isClosed: boolean;
}

export interface ApplyIdentityResult {
  newName?: string;
  newIsClosed?: boolean;
  stepsApplied: string[];
}

/**
 * Formats a WhatsApp group title preserving the real `sortOrder` number.
 * Supports `{{numero}}`, `{{nome_atual}}`, `{{grupo}}`, and `{{campanha}}`.
 * Legacy plain prefixes without placeholders receive ` #01` based on `sortOrder`.
 */
export function formatGroupNameFromTemplate(
  template: string,
  group: Pick<GroupIdentityTarget, 'name' | 'sortOrder'>,
  campaignName: string,
  fallbackIndex: number,
): string {
  const raw = template.trim();
  if (!raw) return group.name.slice(0, 100);

  const numericOrder = group.sortOrder > 0 ? group.sortOrder : Math.max(1, fallbackIndex);
  const padded = String(numericOrder).padStart(2, '0');
  const hasExplicitPlaceholder = /\{\{\s*(numero|nome_atual|grupo)\s*\}\}/i.test(raw);

  const rendered = renderMessageTemplate(raw, {
    numero: padded,
    nome_atual: group.name,
    grupo: group.name,
    campanha: campaignName,
  }).trim();

  const finalName = hasExplicitPlaceholder ? rendered : `${rendered} #${padded}`;
  return finalName.replace(/\s+/g, ' ').trim().slice(0, 100);
}

/**
 * Applies a composite launch-phase identity update to a single group in safe order:
 * 1) Rename  2) Description  3) Cover Photo  4) Open/Close Access  5) Optional Follow-up Message.
 * Never uses `mentions: 'all'` to preserve WhatsApp Web stability on Evolution API v2.
 */
export async function applyIdentityPatchToGroup(params: {
  provider: Pick<
    WhatsAppProvider,
    'updateGroupName' | 'updateGroupDescription' | 'updateGroupPhoto' | 'setGroupAnnounce' | 'sendText'
  >;
  token: string;
  group: GroupIdentityTarget;
  campaignName: string;
  fallbackIndex: number;
  patch: GroupIdentityPatch;
  resolvedPhotoSource?: string | null;
  onPersistGroupUpdate: (groupId: string, data: { name?: string; isClosed?: boolean }) => Promise<void>;
}): Promise<ApplyIdentityResult> {
  const {
    provider,
    token,
    group,
    campaignName,
    fallbackIndex,
    patch,
    resolvedPhotoSource,
    onPersistGroupUpdate,
  } = params;

  const numericOrder = group.sortOrder > 0 ? group.sortOrder : Math.max(1, fallbackIndex);
  const padded = String(numericOrder).padStart(2, '0');
  const stepsApplied: string[] = [];
  const dbPatch: { name?: string; isClosed?: boolean } = {};
  let effectiveGroupName = group.name;

  if (patch.nameTemplate && patch.nameTemplate.trim()) {
    const newName = formatGroupNameFromTemplate(
      patch.nameTemplate,
      group,
      campaignName,
      fallbackIndex,
    );
    await provider.updateGroupName(token, group.groupJid, newName);
    effectiveGroupName = newName;
    dbPatch.name = newName;
    stepsApplied.push('rename');
  }

  if (patch.description && patch.description.trim()) {
    const renderedDescription = renderMessageTemplate(patch.description.trim(), {
      grupo: effectiveGroupName,
      nome_atual: group.name,
      campanha: campaignName,
      numero: padded,
    }).slice(0, 512);
    await provider.updateGroupDescription(token, group.groupJid, renderedDescription);
    stepsApplied.push('description');
  }

  if (resolvedPhotoSource) {
    await provider.updateGroupPhoto(token, group.groupJid, resolvedPhotoSource);
    stepsApplied.push('photo');
  }

  if (patch.groupAccess === 'open' || patch.groupAccess === 'close') {
    const shouldClose = patch.groupAccess === 'close';
    await provider.setGroupAnnounce(token, group.groupJid, shouldClose);
    dbPatch.isClosed = shouldClose;
    stepsApplied.push(shouldClose ? 'close' : 'open');
  }

  if (Object.keys(dbPatch).length > 0) {
    await onPersistGroupUpdate(group.id, dbPatch);
  }

  if (patch.followUpText && patch.followUpText.trim()) {
    const renderedMsg = renderMessageTemplate(patch.followUpText.trim(), {
      grupo: effectiveGroupName,
      nome_atual: group.name,
      campanha: campaignName,
      numero: padded,
    });
    await provider.sendText(token, { to: group.groupJid, text: renderedMsg });
    stepsApplied.push('message');
  }

  return {
    newName: dbPatch.name,
    newIsClosed: dbPatch.isClosed,
    stepsApplied,
  };
}
