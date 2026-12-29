import { fetchWithTimeout } from '../lib/http.js';
import { extractPollSecretBase64 } from '../modules/webhooks/poll-crypto.js';
import type {
  ConnectResult,
  CreateGroupInput,
  CreateGroupResult,
  GroupInfoResult,
  InstanceStatusResult,
  SendMediaInput,
  SendMenuInput,
  SendTextInput,
  WhatsAppProvider,
} from './whatsapp-provider.interface.js';

export const EVOLUTION_WEBHOOK_EVENTS = [
  'CONNECTION_UPDATE',
  'MESSAGES_UPSERT',
  'MESSAGES_UPDATE',
  'GROUP_PARTICIPANTS_UPDATE',
] as const;

export class EvolutionProvider implements WhatsAppProvider {
  private readonly baseUrl: string;
  private readonly apiKey: string;

  constructor(
    baseUrl = process.env.EVOLUTION_BASE_URL || 'http://localhost:8080',
    apiKey = process.env.EVOLUTION_API_KEY || '',
  ) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.apiKey = apiKey;
  }

  private async request<T>(
    path: string,
    options: { method?: string; body?: unknown; timeoutMs?: number } = {},
  ): Promise<T> {
    const res = await fetchWithTimeout(
      `${this.baseUrl}${path}`,
      {
        method: options.method || 'GET',
        headers: {
          'Content-Type': 'application/json',
          apikey: this.apiKey,
        },
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      },
      options.timeoutMs ?? 25_000,
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Evolution API ${res.status} on ${path}: ${errText.slice(0, 300)}`);
    }

    return (await res.json()) as T;
  }

  private normalizeRecipient(to: string): string {
    return to.includes('@') ? to : to.replace(/\D/g, '');
  }

  async createInstance(name: string): Promise<{ externalId?: string; token: string }> {
    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 24);
    const instanceName = `${slug || 'chip'}-${Date.now().toString(36)}`;
    const webhookUrl = process.env.APP_PUBLIC_URL
      ? `${process.env.APP_PUBLIC_URL.replace(/\/$/, '')}/api/webhooks/evolution`
      : undefined;
    const webhookSecret = (process.env.EVOLUTION_WEBHOOK_SECRET || '').trim();

    const data = await this.request<{
      instance?: { instanceName?: string; instanceId?: string };
      hash?: { apikey?: string } | string;
    }>('/instance/create', {
      method: 'POST',
      body: {
        instanceName,
        integration: 'WHATSAPP-BAILEYS',
        qrcode: true,
        ...(webhookUrl
          ? {
              webhook: {
                url: webhookUrl,
                byEvents: false,
                base64: false,
                ...(webhookSecret ? { headers: { 'x-webhook-secret': webhookSecret } } : {}),
                events: [...EVOLUTION_WEBHOOK_EVENTS],
              },
            }
          : {}),
      },
    });

    const createdName = data.instance?.instanceName || instanceName;
    return {
      externalId: data.instance?.instanceId || createdName,
      token: createdName,
    };
  }

  async connect(instanceToken: string): Promise<ConnectResult> {
    let data: {
      base64?: string;
      code?: string;
      pairingCode?: string;
      instance?: { state?: string };
    };

    try {
      data = await this.request(`/instance/connect/${encodeURIComponent(instanceToken)}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!msg.includes('Evolution API 404')) {
        throw err;
      }

      const webhookUrl = process.env.APP_PUBLIC_URL
        ? `${process.env.APP_PUBLIC_URL.replace(/\/$/, '')}/api/webhooks/evolution`
        : undefined;
      const webhookSecret = (process.env.EVOLUTION_WEBHOOK_SECRET || '').trim();

      await this.request('/instance/create', {
        method: 'POST',
        body: {
          instanceName: instanceToken,
          integration: 'WHATSAPP-BAILEYS',
          qrcode: true,
          ...(webhookUrl
            ? {
                webhook: {
                  url: webhookUrl,
                  byEvents: false,
                  base64: false,
                  events: [...EVOLUTION_WEBHOOK_EVENTS],
                  ...(webhookSecret ? { headers: { 'x-webhook-secret': webhookSecret } } : {}),
                },
              }
            : {}),
        },
      });

      data = await this.request(`/instance/connect/${encodeURIComponent(instanceToken)}`);
    }

    if (data.instance?.state === 'open') {
      return { status: 'connected' };
    }

    const rawQr = data.base64 || data.code;
    const qrcode =
      rawQr && !rawQr.startsWith('data:') && rawQr.length > 100
        ? `data:image/png;base64,${rawQr}`
        : rawQr;

    return {
      status: 'qr_pending',
      qrcode,
      paircode: data.pairingCode,
    };
  }

  async getStatus(instanceToken: string): Promise<InstanceStatusResult> {
    const data = await this.request<{
      instance?: { instanceName?: string; state?: string; owner?: string; profileName?: string };
    }>(`/instance/connectionState/${encodeURIComponent(instanceToken)}`);

    const state = data.instance?.state;
    const status =
      state === 'open' ? 'connected' : state === 'connecting' ? 'qr_pending' : 'disconnected';

    let phoneNumber = data.instance?.owner?.replace(/@.*$/, '').replace(/\D/g, '') || undefined;
    let profileName = data.instance?.profileName;

    if (status === 'connected' && !phoneNumber) {
      try {
        const list = await this.request<
          Array<{
            name?: string;
            instanceName?: string;
            ownerJid?: string;
            owner?: string;
            number?: string;
            profileName?: string;
            instance?: {
              instanceName?: string;
              owner?: string;
              ownerJid?: string;
              profileName?: string;
            };
          }>
        >(`/instance/fetchInstances?instanceName=${encodeURIComponent(instanceToken)}`);
        const match = Array.isArray(list)
          ? list.find(
              (item) =>
                item.name === instanceToken ||
                item.instanceName === instanceToken ||
                item.instance?.instanceName === instanceToken,
            )
          : undefined;
        const rawOwner =
          match?.ownerJid ||
          match?.owner ||
          match?.number ||
          match?.instance?.ownerJid ||
          match?.instance?.owner ||
          '';
        const cleaned = rawOwner.replace(/@.*$/, '').replace(/\D/g, '');
        if (cleaned.length >= 10) phoneNumber = cleaned;
        if (!profileName) profileName = match?.profileName || match?.instance?.profileName;
      } catch {
        // Non-fatal fallback
      }
    }

    return {
      status,
      phoneNumber,
      profileName,
    };
  }

  async disconnect(instanceToken: string): Promise<void> {
    await this.request(`/instance/logout/${encodeURIComponent(instanceToken)}`, {
      method: 'DELETE',
    });
  }

  private buildMentionsPayload(mentions?: string | string[], to?: string): Record<string, unknown> {
    if (mentions === 'all') {
      return to && to.includes('@g.us') ? { mentionsEveryOne: true } : {};
    }
    if (Array.isArray(mentions) && mentions.length > 0) {
      return {
        mentioned: mentions.map((m) =>
          m.includes('@') ? m : `${m.replace(/\D/g, '')}@s.whatsapp.net`,
        ),
      };
    }
    return {};
  }

  async sendText(instanceToken: string, input: SendTextInput): Promise<{ messageId?: string }> {
    const data = await this.request<{ key?: { id?: string } }>(
      `/message/sendText/${encodeURIComponent(instanceToken)}`,
      {
        method: 'POST',
        body: {
          number: this.normalizeRecipient(input.to),
          text: input.text,
          delay: input.delayMs ?? 1200,
          ...this.buildMentionsPayload(input.mentions, input.to),
        },
      },
    );
    return { messageId: data.key?.id };
  }

  private inferMimeAndName(input: SendMediaInput): { mimetype?: string; fileName?: string } {
    if (input.mimeType) {
      const ext = input.mimeType.split('/')[1]?.split(';')[0] || 'bin';
      return {
        mimetype: input.mimeType,
        fileName: input.docName || `media.${ext === 'jpeg' ? 'jpg' : ext}`,
      };
    }

    const src = input.fileUrl.trim();
    if (!src.startsWith('http://') && !src.startsWith('https://')) {
      if (src.startsWith('iVBOR')) return { mimetype: 'image/png', fileName: input.docName || 'image.png' };
      if (src.startsWith('/9j/')) return { mimetype: 'image/jpeg', fileName: input.docName || 'image.jpg' };
      if (src.startsWith('UklGR')) return { mimetype: 'image/webp', fileName: input.docName || 'image.webp' };
      if (src.startsWith('R0lGOD')) return { mimetype: 'image/gif', fileName: input.docName || 'image.gif' };
      if (input.type === 'image') return { mimetype: 'image/jpeg', fileName: input.docName || 'image.jpg' };
    } else {
      const cleanUrl = src.split('?')[0].toLowerCase();
      if (cleanUrl.endsWith('.png')) return { mimetype: 'image/png', fileName: input.docName || 'image.png' };
      if (cleanUrl.endsWith('.jpg') || cleanUrl.endsWith('.jpeg')) return { mimetype: 'image/jpeg', fileName: input.docName || 'image.jpg' };
      if (cleanUrl.endsWith('.webp')) return { mimetype: 'image/webp', fileName: input.docName || 'image.webp' };
      if (cleanUrl.endsWith('.gif')) return { mimetype: 'image/gif', fileName: input.docName || 'image.gif' };
      if (cleanUrl.endsWith('.mp4')) return { mimetype: 'video/mp4', fileName: input.docName || 'video.mp4' };
      if (cleanUrl.endsWith('.pdf')) return { mimetype: 'application/pdf', fileName: input.docName || 'document.pdf' };
      if (input.type === 'image') return { mimetype: 'image/jpeg', fileName: input.docName || 'image.jpg' };
    }

    return { fileName: input.docName };
  }

  async sendMedia(instanceToken: string, input: SendMediaInput): Promise<{ messageId?: string }> {
    if (input.type === 'ptt') {
      const data = await this.request<{ key?: { id?: string } }>(
        `/message/sendWhatsAppAudio/${encodeURIComponent(instanceToken)}`,
        {
          method: 'POST',
          body: {
            number: this.normalizeRecipient(input.to),
            audio: input.fileUrl,
            delay: input.delayMs ?? 1500,
            encoding: true,
          },
        },
      );
      return { messageId: data.key?.id };
    }

    const mediatype = input.type === 'document' ? 'document' : input.type;
    const { mimetype, fileName } = this.inferMimeAndName(input);
    const data = await this.request<{ key?: { id?: string } }>(
      `/message/sendMedia/${encodeURIComponent(instanceToken)}`,
      {
        method: 'POST',
        body: {
          number: this.normalizeRecipient(input.to),
          mediatype,
          ...(mimetype ? { mimetype } : {}),
          media: input.fileUrl,
          caption: input.caption,
          ...(mediatype === 'document' && fileName ? { fileName } : {}),
          delay: input.delayMs ?? 1200,
          ...this.buildMentionsPayload(input.mentions, input.to),
        },
      },
    );
    return { messageId: data.key?.id };
  }

  async sendMenu(
    instanceToken: string,
    input: SendMenuInput,
  ): Promise<{ messageId?: string; messageSecret?: string; creatorJid?: string }> {
    if (input.type === 'poll') {
      const data = await this.request<{
        key?: { id?: string; participant?: string; remoteJid?: string };
        message?: Record<string, unknown>;
      }>(`/message/sendPoll/${encodeURIComponent(instanceToken)}`, {
        method: 'POST',
        body: {
          number: this.normalizeRecipient(input.to),
          name: input.text,
          selectableCount: input.selectableCount ?? 1,
          values: input.choices,
        },
      });
      return {
        messageId: data.key?.id,
        messageSecret: extractPollSecretBase64(data),
        creatorJid: data.key?.participant || undefined,
      };
    }

    const formatted = `${input.text}\n\n${input.choices
      .map((c, idx) => `${idx + 1}. ${c}`)
      .join('\n')}`;
    return this.sendText(instanceToken, {
      to: input.to,
      text: formatted,
      delayMs: input.delayMs,
    });
  }

  /**
   * Safely merges EVOLUTION_WEBHOOK_EVENTS (including MESSAGES_UPDATE for poll votes)
   * into an existing Evolution instance webhook without overwriting URL, headers, or flags.
   */
  async syncWebhook(instanceToken: string): Promise<{ events: string[] }> {
    const existing = await this.request<{
      url?: string;
      enabled?: boolean;
      webhookByEvents?: boolean;
      webhookBase64?: boolean;
      byEvents?: boolean;
      base64?: boolean;
      headers?: Record<string, string>;
      events?: string[];
    }>(`/webhook/find/${encodeURIComponent(instanceToken)}`).catch(() => ({} as Record<string, unknown>));

    const rec = (existing && typeof existing === 'object' ? existing : {}) as {
      url?: string;
      enabled?: boolean;
      webhookByEvents?: boolean;
      webhookBase64?: boolean;
      byEvents?: boolean;
      base64?: boolean;
      headers?: Record<string, string>;
      events?: string[];
    };

    const fallbackUrl = process.env.APP_PUBLIC_URL
      ? `${process.env.APP_PUBLIC_URL.replace(/\/$/, '')}/api/webhooks/evolution`
      : '';
    const url = (rec.url || fallbackUrl).trim();
    if (!url) {
      throw new Error('URL do webhook não configurada nesta instância');
    }

    const fallbackSecret = (process.env.EVOLUTION_WEBHOOK_SECRET || '').trim();
    const existingHeaders =
      rec.headers && typeof rec.headers === 'object' ? (rec.headers as Record<string, string>) : undefined;
    const hasExistingHeaders = Boolean(existingHeaders && Object.keys(existingHeaders).length > 0);
    const headers = hasExistingHeaders
      ? existingHeaders
      : fallbackSecret
        ? { 'x-webhook-secret': fallbackSecret }
        : undefined;

    const mergedEvents = Array.from(
      new Set([
        ...(Array.isArray(rec.events) ? rec.events.map((e) => String(e).toUpperCase()) : []),
        ...EVOLUTION_WEBHOOK_EVENTS,
      ]),
    );

    await this.request(`/webhook/set/${encodeURIComponent(instanceToken)}`, {
      method: 'POST',
      body: {
        webhook: {
          enabled: rec.enabled ?? true,
          url,
          byEvents: rec.webhookByEvents ?? rec.byEvents ?? false,
          base64: rec.webhookBase64 ?? rec.base64 ?? false,
          ...(headers ? { headers } : {}),
          events: mergedEvents,
        },
      },
    });

    return { events: mergedEvents };
  }

  async createGroup(instanceToken: string, input: CreateGroupInput): Promise<CreateGroupResult> {
    const data = await this.request<{ id?: string; subject?: string }>(
      `/group/create/${encodeURIComponent(instanceToken)}`,
      {
        method: 'POST',
        body: {
          subject: input.name,
          participants: input.participants.map((p) => p.replace(/\D/g, '')),
        },
      },
    );

    const groupJid = data.id || '';
    const inviteUrl = groupJid ? await this.getGroupInviteLink(instanceToken, groupJid).catch(() => '') : '';

    return {
      groupJid,
      inviteUrl,
    };
  }

  async getGroupInviteLink(instanceToken: string, groupJid: string): Promise<string> {
    const data = await this.request<{ inviteUrl?: string; inviteCode?: string }>(
      `/group/inviteCode/${encodeURIComponent(instanceToken)}?groupJid=${encodeURIComponent(groupJid)}`,
    );
    if (data.inviteUrl) return data.inviteUrl;
    if (data.inviteCode) return `https://chat.whatsapp.com/${data.inviteCode}`;
    return '';
  }

  async getGroupInfo(instanceToken: string, groupJid: string): Promise<GroupInfoResult> {
    const data = await this.request<{
      id?: string;
      subject?: string;
      size?: number;
      participants?: unknown[];
      announce?: boolean;
    }>(
      `/group/findGroupInfos/${encodeURIComponent(instanceToken)}?groupJid=${encodeURIComponent(groupJid)}`,
    );

    return {
      groupJid: data.id || groupJid,
      name: data.subject || '',
      memberCount: data.size ?? (Array.isArray(data.participants) ? data.participants.length : 0),
      isClosed: Boolean(data.announce),
    };
  }

  async updateGroupName(instanceToken: string, groupJid: string, name: string): Promise<void> {
    await this.request(
      `/group/updateGroupSubject/${encodeURIComponent(instanceToken)}?groupJid=${encodeURIComponent(groupJid)}`,
      {
        method: 'POST',
        body: { subject: name },
      },
    );
  }

  async updateGroupDescription(
    instanceToken: string,
    groupJid: string,
    description: string,
  ): Promise<void> {
    await this.request(
      `/group/updateGroupDescription/${encodeURIComponent(instanceToken)}?groupJid=${encodeURIComponent(groupJid)}`,
      {
        method: 'POST',
        body: { description },
      },
    );
  }

  async updateGroupPhoto(instanceToken: string, groupJid: string, imageUrl: string): Promise<void> {
    await this.request(
      `/group/updateGroupPicture/${encodeURIComponent(instanceToken)}?groupJid=${encodeURIComponent(groupJid)}`,
      {
        method: 'POST',
        body: { image: imageUrl },
      },
    );
  }

  async setGroupAnnounce(
    instanceToken: string,
    groupJid: string,
    announceOnlyAdmins: boolean,
  ): Promise<void> {
    await this.request(
      `/group/updateSetting/${encodeURIComponent(instanceToken)}?groupJid=${encodeURIComponent(groupJid)}`,
      {
        method: 'POST',
        body: { action: announceOnlyAdmins ? 'announcement' : 'not_announcement' },
      },
    );
  }

  async getGroupParticipants(instanceToken: string, groupJid: string): Promise<string[]> {
    const data = await this.request<{ participants?: Array<{ id?: string; phoneNumber?: string }> }>(
      `/group/participants/${encodeURIComponent(instanceToken)}?groupJid=${encodeURIComponent(groupJid)}`,
    );
    return (data.participants || [])
      .map((p) => {
        const raw = String(p.phoneNumber || p.id || '').trim();
        if (!raw) return '';
        return raw.replace(/@.*$/, '').replace(/\D/g, '');
      })
      .filter(Boolean);
  }

  async removeGroupParticipant(
    instanceToken: string,
    groupJid: string,
    phone: string,
  ): Promise<void> {
    await this.request(
      `/group/updateParticipant/${encodeURIComponent(instanceToken)}?groupJid=${encodeURIComponent(groupJid)}`,
      {
        method: 'POST',
        body: {
          action: 'remove',
          participants: [phone.replace(/\D/g, '')],
        },
      },
    );
  }

  async promoteGroupParticipants(
    instanceToken: string,
    groupJid: string,
    participants: string[],
  ): Promise<void> {
    const clean = Array.from(
      new Set(participants.map((p) => p.replace(/@.*$/, '').replace(/\D/g, '')).filter((p) => p.length >= 10)),
    );
    if (clean.length === 0) return;
    await this.request(
      `/group/updateParticipant/${encodeURIComponent(instanceToken)}?groupJid=${encodeURIComponent(groupJid)}`,
      {
        method: 'POST',
        body: {
          action: 'promote',
          participants: clean,
        },
      },
    );
  }

  async fetchAllGroups(instanceToken: string): Promise<GroupInfoResult[]> {
    const data = await this.request<
      Array<{
        id?: string;
        subject?: string;
        size?: number;
        announce?: boolean;
        participants?: unknown[];
      }>
    >(`/group/fetchAllGroups/${encodeURIComponent(instanceToken)}?getParticipants=false`);

    if (!Array.isArray(data)) return [];
    return data
      .filter((g) => Boolean(g.id))
      .map((g) => ({
        groupJid: String(g.id),
        name: g.subject || 'Grupo sem nome',
        memberCount: g.size ?? (Array.isArray(g.participants) ? g.participants.length : 0),
        isClosed: Boolean(g.announce),
      }));
  }

  async fetchGroupMessages(
    instanceToken: string,
    groupJid: string,
    limit = 10,
  ): Promise<
    Array<{
      id: string;
      fromMe: boolean;
      pushName?: string;
      participant?: string;
      text: string;
      hasAudio?: boolean;
      mentionedJids?: string[];
      timestamp: number;
    }>
  > {
    const raw = await this.request<unknown>(
      `/chat/findMessages/${encodeURIComponent(instanceToken)}`,
      {
        method: 'POST',
        body: {
          where: {
            key: {
              remoteJid: groupJid,
            },
          },
          page: 1,
          offset: limit,
        },
      },
    );

    const records: Array<Record<string, any>> = Array.isArray(raw)
      ? raw
      : Array.isArray((raw as any)?.messages?.records)
        ? (raw as any).messages.records
        : Array.isArray((raw as any)?.records)
          ? (raw as any).records
          : Array.isArray((raw as any)?.messages)
            ? (raw as any).messages
            : [];

    const parsed: Array<{
      id: string;
      fromMe: boolean;
      pushName?: string;
      participant?: string;
      text: string;
      hasAudio?: boolean;
      mentionedJids?: string[];
      timestamp: number;
    }> = [];

    for (const item of records) {
      const key = item?.key || {};
      const msg = item?.message || {};
      const hasAudio = Boolean(msg.audioMessage);
      const text =
        msg.conversation ||
        msg.extendedTextMessage?.text ||
        msg.imageMessage?.caption ||
        msg.videoMessage?.caption ||
        msg.documentMessage?.caption ||
        (hasAudio ? '[Áudio]' : '') ||
        (msg.imageMessage ? '[Imagem]' : '') ||
        (msg.videoMessage ? '[Vídeo]' : '') ||
        (msg.documentMessage ? '[Documento]' : '');

      if (!text) continue;

      const rawMentioned =
        msg.extendedTextMessage?.contextInfo?.mentionedJid ||
        msg.imageMessage?.contextInfo?.mentionedJid ||
        msg.videoMessage?.contextInfo?.mentionedJid ||
        msg.documentMessage?.contextInfo?.mentionedJid ||
        item?.contextInfo?.mentionedJid;

      const mentionedJids = Array.isArray(rawMentioned)
        ? rawMentioned.map((j: unknown) => String(j))
        : undefined;

      const ts = Number(item.messageTimestamp || 0);
      parsed.push({
        id: String(key.id || ''),
        fromMe: Boolean(key.fromMe),
        pushName: item.pushName ? String(item.pushName) : undefined,
        participant: key.participant ? String(key.participant) : undefined,
        text: String(text).trim(),
        hasAudio,
        mentionedJids,
        timestamp: ts > 1e12 ? Math.floor(ts / 1000) : ts,
      });
    }

    return parsed.sort((a, b) => b.timestamp - a.timestamp);
  }

  async getMediaBase64(
    instanceToken: string,
    messageKey: { id: string; remoteJid?: string; fromMe?: boolean },
  ): Promise<{ base64: string; mimeType: string } | null> {
    if (!messageKey.id) return null;
    try {
      const data = await this.request<{ base64?: string; mimetype?: string }>(
        `/chat/getBase64FromMediaMessage/${encodeURIComponent(instanceToken)}`,
        {
          method: 'POST',
          body: {
            message: { key: messageKey },
            convertToMp4: false,
          },
        },
      );
      if (!data?.base64) return null;
      const raw = String(data.base64).trim();
      const match = /^data:([^;]+);base64,(.+)$/i.exec(raw);
      const base64 = match ? match[2].trim() : raw;
      const rawMime = (match?.[1] || data.mimetype || 'audio/ogg').split(';')[0].trim();
      return { base64, mimeType: rawMime };
    } catch {
      return null;
    }
  }

  async fetchContacts(
    instanceToken: string,
  ): Promise<Array<{ phone: string; name?: string; avatarUrl?: string }>> {
    const seen = new Map<string, { name?: string; avatarUrl?: string }>();

    const contactsRes = await this.request<
      Array<{
        remoteJid?: string;
        id?: string;
        pushName?: string;
        name?: string;
        profilePicUrl?: string;
        profilePictureUrl?: string;
      }>
    >(`/chat/findContacts/${encodeURIComponent(instanceToken)}`, {
      method: 'POST',
      body: { where: {} },
    }).catch(() => []);

    if (Array.isArray(contactsRes)) {
      for (const c of contactsRes) {
        const jid = c.remoteJid || c.id || '';
        if (!jid.endsWith('@s.whatsapp.net')) continue;
        const phone = jid.replace(/@.*$/, '').replace(/\D/g, '');
        if (phone.length >= 10) {
          const prev = seen.get(phone);
          seen.set(phone, {
            name: c.pushName || c.name || prev?.name,
            avatarUrl: c.profilePicUrl || c.profilePictureUrl || prev?.avatarUrl,
          });
        }
      }
    }

    const chatsRes = await this.request<
      Array<{
        remoteJid?: string;
        id?: string;
        name?: string;
        pushName?: string;
        profilePicUrl?: string;
        profilePictureUrl?: string;
      }>
    >(`/chat/findChats/${encodeURIComponent(instanceToken)}`, {
      method: 'POST',
      body: {},
    }).catch(() => []);

    if (Array.isArray(chatsRes)) {
      for (const c of chatsRes) {
        const jid = c.remoteJid || c.id || '';
        if (!jid.endsWith('@s.whatsapp.net')) continue;
        const phone = jid.replace(/@.*$/, '').replace(/\D/g, '');
        if (phone.length >= 10) {
          const prev = seen.get(phone);
          seen.set(phone, {
            name: prev?.name || c.name || c.pushName,
            avatarUrl: prev?.avatarUrl || c.profilePicUrl || c.profilePictureUrl,
          });
        }
      }
    }

    return Array.from(seen.entries()).map(([phone, info]) => ({
      phone,
      name: info.name,
      avatarUrl: info.avatarUrl,
    }));
  }
}
