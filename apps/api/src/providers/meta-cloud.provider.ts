import { fetchWithTimeout } from '../lib/http.js';
import type {
  ConnectResult,
  CreateGroupResult,
  GroupInfoResult,
  InstanceStatusResult,
  SendMediaInput,
  SendMenuInput,
  SendTextInput,
  WhatsAppProvider,
} from './whatsapp-provider.interface.js';

export interface MetaCloudCredentials {
  accessToken: string;
  phoneNumberId: string;
  wabaId?: string;
}

export function encodeMetaCredentials(creds: MetaCloudCredentials): string {
  return JSON.stringify({
    v: 1,
    accessToken: creds.accessToken,
    phoneNumberId: creds.phoneNumberId,
    ...(creds.wabaId ? { wabaId: creds.wabaId } : {}),
  });
}

export function decodeMetaCredentials(
  rawToken: string,
  fallbackPhoneNumberId = '',
): MetaCloudCredentials {
  const trimmed = (rawToken || '').trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Partial<MetaCloudCredentials>;
      if (typeof parsed.accessToken === 'string' && parsed.accessToken.trim()) {
        return {
          accessToken: parsed.accessToken.trim(),
          phoneNumberId:
            (typeof parsed.phoneNumberId === 'string' && parsed.phoneNumberId.trim()) ||
            fallbackPhoneNumberId,
          wabaId: typeof parsed.wabaId === 'string' ? parsed.wabaId.trim() : undefined,
        };
      }
    } catch {
      // Fallback to raw token string below
    }
  }

  return {
    accessToken: trimmed,
    phoneNumberId: fallbackPhoneNumberId,
  };
}

/**
 * Meta Cloud API (Official WhatsApp Business Platform) adapter for 1x1 messaging.
 * Note: Meta Cloud API does not support traditional WhatsApp group management.
 */
export class MetaCloudProvider implements WhatsAppProvider {
  private readonly apiVersion: string;
  private readonly phoneNumberId: string;

  constructor(phoneNumberId?: string) {
    this.apiVersion = process.env.META_API_VERSION || 'v21.0';
    this.phoneNumberId = phoneNumberId || process.env.META_PHONE_NUMBER_ID || '';
  }

  private resolveCreds(rawToken: string): MetaCloudCredentials {
    const creds = decodeMetaCredentials(rawToken, this.phoneNumberId);
    if (!creds.phoneNumberId) {
      throw new Error('Phone Number ID da Meta não configurado para esta instância.');
    }
    if (!creds.accessToken) {
      throw new Error('Access Token da Meta não configurado para esta instância.');
    }
    return creds;
  }

  private async request<T>(rawToken: string, body: unknown): Promise<T> {
    const { accessToken, phoneNumberId } = this.resolveCreds(rawToken);
    const url = `https://graph.facebook.com/${this.apiVersion}/${phoneNumberId}/messages`;
    const response = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      },
      20_000,
    );

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(`Meta Cloud API HTTP ${response.status}: ${JSON.stringify(data).slice(0, 300)}`);
    }
    return data as T;
  }

  async createInstance(): Promise<{ externalId?: string; token: string }> {
    throw new Error('Use o botão "Conectar WhatsApp Oficial" ou informe o Token da Meta.');
  }

  async connect(): Promise<ConnectResult> {
    return { status: 'connected' };
  }

  async getStatus(rawToken: string): Promise<InstanceStatusResult> {
    const { accessToken, phoneNumberId } = this.resolveCreds(rawToken);
    const url = `https://graph.facebook.com/${this.apiVersion}/${phoneNumberId}?fields=display_phone_number,verified_name,code_verification_status`;
    const response = await fetchWithTimeout(
      url,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
      15_000,
    );

    if (!response.ok) {
      return { status: 'disconnected', phoneNumber: phoneNumberId };
    }

    const data = (await response.json().catch(() => ({}))) as {
      display_phone_number?: string;
    };
    const cleanPhone = data.display_phone_number
      ? data.display_phone_number.replace(/\D/g, '')
      : phoneNumberId;
    return { status: 'connected', phoneNumber: cleanPhone };
  }

  async disconnect(): Promise<void> {
    // No-op for Meta Cloud API
  }

  async sendText(accessToken: string, input: SendTextInput): Promise<{ messageId?: string }> {
    const res = await this.request<{ messages?: Array<{ id: string }> }>(accessToken, {
      messaging_product: 'whatsapp',
      to: input.to,
      type: 'text',
      text: { body: input.text },
    });
    return { messageId: res.messages?.[0]?.id };
  }

  async sendMedia(accessToken: string, input: SendMediaInput): Promise<{ messageId?: string }> {
    const mediaType = input.type === 'ptt' ? 'audio' : input.type;
    const res = await this.request<{ messages?: Array<{ id: string }> }>(accessToken, {
      messaging_product: 'whatsapp',
      to: input.to,
      type: mediaType,
      [mediaType]: {
        link: input.fileUrl,
        ...(input.caption && (mediaType === 'image' || mediaType === 'video' || mediaType === 'document')
          ? { caption: input.caption }
          : {}),
      },
    });
    return { messageId: res.messages?.[0]?.id };
  }

  async sendMenu(accessToken: string, input: SendMenuInput): Promise<{ messageId?: string }> {
    const buttons = input.choices.slice(0, 3).map((choice, idx) => ({
      type: 'reply',
      reply: { id: `btn_${idx + 1}`, title: choice.slice(0, 20) },
    }));

    const res = await this.request<{ messages?: Array<{ id: string }> }>(accessToken, {
      messaging_product: 'whatsapp',
      to: input.to,
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: input.text },
        ...(input.footer ? { footer: { text: input.footer } } : {}),
        action: { buttons },
      },
    });
    return { messageId: res.messages?.[0]?.id };
  }

  async createGroup(): Promise<CreateGroupResult> {
    throw new Error('A API Oficial da Meta não suporta criação de grupos tradicionais.');
  }

  async getGroupInviteLink(): Promise<string> {
    throw new Error('A API Oficial da Meta não suporta links de grupos.');
  }

  async getGroupInfo(): Promise<GroupInfoResult> {
    throw new Error('A API Oficial da Meta não suporta grupos.');
  }

  async updateGroupName(): Promise<void> {
    throw new Error('A API Oficial da Meta não suporta grupos.');
  }

  async updateGroupDescription(): Promise<void> {
    throw new Error('A API Oficial da Meta não suporta grupos.');
  }

  async updateGroupPhoto(): Promise<void> {
    throw new Error('A API Oficial da Meta não suporta grupos.');
  }

  async setGroupAnnounce(): Promise<void> {
    throw new Error('A API Oficial da Meta não suporta grupos.');
  }

  async getGroupParticipants(): Promise<string[]> {
    throw new Error('A API Oficial da Meta não suporta grupos.');
  }

  async removeGroupParticipant(): Promise<void> {
    throw new Error('A API Oficial da Meta não suporta grupos.');
  }
}
