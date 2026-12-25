import { fetchWithTimeout } from '../lib/http.js';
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

export interface UazapiConfig {
  baseUrl: string;
  adminToken?: string;
}

export class UazapiProvider implements WhatsAppProvider {
  private readonly baseUrl: string;
  private readonly adminToken?: string;

  constructor(config?: Partial<UazapiConfig>) {
    this.baseUrl = (config?.baseUrl || process.env.UAZAPI_BASE_URL || 'https://free.uazapi.com').replace(/\/$/, '');
    this.adminToken = config?.adminToken ?? process.env.UAZAPI_ADMIN_TOKEN;
  }

  private async request<T>(
    path: string,
    options: {
      method?: string;
      headers?: Record<string, string>;
      body?: unknown;
    } = {},
  ): Promise<T> {
    const response = await fetchWithTimeout(
      `${this.baseUrl}${path}`,
      {
        method: options.method || 'GET',
        headers: {
          'Content-Type': 'application/json',
          ...options.headers,
        },
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      },
      20_000,
    );

    const text = await response.text();
    let data: unknown = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { raw: text };
    }

    if (!response.ok) {
      const msg =
        typeof data === 'object' && data !== null && 'error' in data
          ? String((data as Record<string, unknown>).error)
          : `Uazapi HTTP ${response.status}`;
      throw new Error(msg);
    }

    return data as T;
  }

  async createInstance(name: string): Promise<{ externalId?: string; token: string }> {
    if (!this.adminToken) {
      throw new Error('UAZAPI_ADMIN_TOKEN não configurado no servidor');
    }

    const res = await this.request<{
      token?: string;
      instance?: { id?: string; token?: string };
    }>('/instance/init', {
      method: 'POST',
      headers: { admintoken: this.adminToken },
      body: { name },
    });

    const token = res.token || res.instance?.token;
    if (!token) {
      throw new Error('Uazapi não retornou o token da instância');
    }

    return {
      externalId: res.instance?.id,
      token,
    };
  }

  async connect(instanceToken: string, phone?: string): Promise<ConnectResult> {
    const res = await this.request<{
      connected?: boolean;
      instance?: { qrcode?: string; paircode?: string; status?: string };
      qrcode?: string;
      paircode?: string;
    }>('/instance/connect', {
      method: 'POST',
      headers: { token: instanceToken },
      body: phone ? { phone } : {},
    });

    if (res.connected || res.instance?.status === 'connected') {
      return { status: 'connected' };
    }

    return {
      status: 'qr_pending',
      qrcode: res.qrcode || res.instance?.qrcode,
      paircode: res.paircode || res.instance?.paircode,
    };
  }

  async getStatus(instanceToken: string): Promise<InstanceStatusResult> {
    const res = await this.request<{
      status?: { connected?: boolean; loggedIn?: boolean };
      instance?: { status?: string; owner?: string; profileName?: string };
    }>('/instance/status', {
      method: 'GET',
      headers: { token: instanceToken },
    });

    const isConnected =
      Boolean(res.status?.connected) ||
      Boolean(res.status?.loggedIn) ||
      res.instance?.status === 'connected';

    return {
      status: isConnected ? 'connected' : 'disconnected',
      phoneNumber: res.instance?.owner,
      profileName: res.instance?.profileName,
    };
  }

  async disconnect(instanceToken: string): Promise<void> {
    await this.request('/instance/disconnect', {
      method: 'POST',
      headers: { token: instanceToken },
    });
  }

  async sendText(instanceToken: string, input: SendTextInput): Promise<{ messageId?: string }> {
    const res = await this.request<{ messageid?: string; id?: string }>('/send/text', {
      method: 'POST',
      headers: { token: instanceToken },
      body: {
        number: input.to,
        text: input.text,
        delay: input.delayMs,
        mentions: input.mentions,
        replyid: input.replyId,
        async: input.async,
      },
    });
    return { messageId: res.messageid || res.id };
  }

  async sendMedia(instanceToken: string, input: SendMediaInput): Promise<{ messageId?: string }> {
    const res = await this.request<{ messageid?: string; id?: string }>('/send/media', {
      method: 'POST',
      headers: { token: instanceToken },
      body: {
        number: input.to,
        type: input.type,
        file: input.fileUrl,
        text: input.caption,
        docName: input.docName,
        delay: input.delayMs,
        mentions: input.mentions,
      },
    });
    return { messageId: res.messageid || res.id };
  }

  async sendMenu(instanceToken: string, input: SendMenuInput): Promise<{ messageId?: string }> {
    const res = await this.request<{ messageid?: string; id?: string }>('/send/menu', {
      method: 'POST',
      headers: { token: instanceToken },
      body: {
        number: input.to,
        type: input.type,
        text: input.text,
        footerText: input.footer,
        choices: input.choices,
        selectableCount: input.selectableCount,
        delay: input.delayMs,
      },
    });
    return { messageId: res.messageid || res.id };
  }

  async createGroup(instanceToken: string, input: CreateGroupInput): Promise<CreateGroupResult> {
    const res = await this.request<{ group?: { JID?: string; jid?: string; InviteLink?: string } }>('/group/create', {
      method: 'POST',
      headers: { token: instanceToken },
      body: {
        name: input.name,
        participants: input.participants,
      },
    });

    const groupJid = res.group?.JID || res.group?.jid;
    if (!groupJid) {
      throw new Error('Uazapi não retornou o JID do grupo criado');
    }

    return {
      groupJid,
      inviteUrl: res.group?.InviteLink,
    };
  }

  async getGroupInviteLink(instanceToken: string, groupJid: string): Promise<string> {
    const res = await this.request<{ inviteLink?: string; link?: string }>(
      `/group/invitelink/${encodeURIComponent(groupJid)}`,
      {
        method: 'GET',
        headers: { token: instanceToken },
      },
    );
    return res.inviteLink || res.link || '';
  }

  async getGroupInfo(instanceToken: string, groupJid: string): Promise<GroupInfoResult> {
    const res = await this.request<{
      JID?: string;
      Name?: string;
      Participants?: unknown[];
      IsAnnounce?: boolean;
      InviteLink?: string;
    }>('/group/info', {
      method: 'POST',
      headers: { token: instanceToken },
      body: { groupjid: groupJid, getInviteLink: true },
    });

    return {
      groupJid: res.JID || groupJid,
      name: res.Name || '',
      memberCount: Array.isArray(res.Participants) ? res.Participants.length : 0,
      isClosed: Boolean(res.IsAnnounce),
      inviteUrl: res.InviteLink,
    };
  }

  async updateGroupName(instanceToken: string, groupJid: string, name: string): Promise<void> {
    await this.request('/group/updateName', {
      method: 'POST',
      headers: { token: instanceToken },
      body: { groupjid: groupJid, name },
    });
  }

  async updateGroupDescription(instanceToken: string, groupJid: string, description: string): Promise<void> {
    await this.request('/group/updateDescription', {
      method: 'POST',
      headers: { token: instanceToken },
      body: { groupjid: groupJid, description },
    });
  }

  async updateGroupPhoto(instanceToken: string, groupJid: string, imageUrl: string): Promise<void> {
    await this.request('/group/updateImage', {
      method: 'POST',
      headers: { token: instanceToken },
      body: { groupjid: groupJid, image: imageUrl },
    });
  }

  async setGroupAnnounce(instanceToken: string, groupJid: string, announceOnlyAdmins: boolean): Promise<void> {
    await this.request('/group/updateAnnounce', {
      method: 'POST',
      headers: { token: instanceToken },
      body: { groupjid: groupJid, announce: announceOnlyAdmins },
    });
  }

  async getGroupParticipants(instanceToken: string, groupJid: string): Promise<string[]> {
    const res = await this.request<{
      Participants?: Array<{ JID?: string; PhoneNumber?: string; id?: string }>;
    }>('/group/info', {
      method: 'POST',
      headers: { token: instanceToken },
      body: { groupjid: groupJid, getInviteLink: false },
    });

    if (!Array.isArray(res.Participants)) return [];
    return res.Participants.map((p) =>
      String(p.PhoneNumber || p.JID || p.id || '')
        .replace(/@.*$/, '')
        .replace(/\D/g, ''),
    ).filter(Boolean);
  }

  async removeGroupParticipant(instanceToken: string, groupJid: string, phone: string): Promise<void> {
    await this.request('/group/updateParticipants', {
      method: 'POST',
      headers: { token: instanceToken },
      body: {
        groupjid: groupJid,
        action: 'remove',
        participants: [phone.replace(/@.*$/, '').replace(/\D/g, '')],
      },
    });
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
    await this.request('/group/updateParticipants', {
      method: 'POST',
      headers: { token: instanceToken },
      body: {
        groupjid: groupJid,
        action: 'promote',
        participants: clean,
      },
    });
  }
}
