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

  private async request<T>(accessToken: string, body: unknown): Promise<T> {
    const url = `https://graph.facebook.com/${this.apiVersion}/${this.phoneNumberId}/messages`;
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
    throw new Error('Instâncias da API Oficial devem ser cadastradas com o Access Token da Meta.');
  }

  async connect(): Promise<ConnectResult> {
    return { status: 'connected' };
  }

  async getStatus(): Promise<InstanceStatusResult> {
    return { status: 'connected', phoneNumber: this.phoneNumberId };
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
