export interface ConnectResult {
  status: 'connected' | 'qr_pending' | 'disconnected';
  qrcode?: string;
  paircode?: string;
}

export interface InstanceStatusResult {
  status: 'connected' | 'qr_pending' | 'disconnected';
  phoneNumber?: string;
  profileName?: string;
}

export interface SendTextInput {
  to: string;
  text: string;
  delayMs?: number;
  mentions?: string | string[];
  replyId?: string;
  async?: boolean;
}

export interface SendMediaInput {
  to: string;
  type: 'image' | 'video' | 'audio' | 'ptt' | 'document';
  fileUrl: string;
  caption?: string;
  docName?: string;
  mimeType?: string;
  delayMs?: number;
  mentions?: string | string[];
}

export interface SendMenuInput {
  to: string;
  type: 'button' | 'list' | 'poll' | 'carousel';
  text: string;
  footer?: string;
  choices: string[];
  selectableCount?: number;
  delayMs?: number;
}

export interface CreateGroupInput {
  name: string;
  participants: string[];
}

export interface CreateGroupResult {
  groupJid: string;
  inviteUrl?: string;
}

export interface GroupInfoResult {
  groupJid: string;
  name: string;
  memberCount: number;
  isClosed: boolean;
  inviteUrl?: string;
}

export interface WhatsAppProvider {
  createInstance(name: string): Promise<{ externalId?: string; token: string }>;
  connect(instanceToken: string, phone?: string): Promise<ConnectResult>;
  getStatus(instanceToken: string): Promise<InstanceStatusResult>;
  disconnect(instanceToken: string): Promise<void>;
  sendText(instanceToken: string, input: SendTextInput): Promise<{ messageId?: string }>;
  sendMedia(instanceToken: string, input: SendMediaInput): Promise<{ messageId?: string }>;
  sendMenu(
    instanceToken: string,
    input: SendMenuInput,
  ): Promise<{ messageId?: string; messageSecret?: string; creatorJid?: string }>;
  createGroup(instanceToken: string, input: CreateGroupInput): Promise<CreateGroupResult>;
  getGroupInviteLink(instanceToken: string, groupJid: string): Promise<string>;
  getGroupInfo(instanceToken: string, groupJid: string): Promise<GroupInfoResult>;
  updateGroupName(instanceToken: string, groupJid: string, name: string): Promise<void>;
  updateGroupDescription(instanceToken: string, groupJid: string, description: string): Promise<void>;
  updateGroupPhoto(instanceToken: string, groupJid: string, imageUrl: string): Promise<void>;
  setGroupAnnounce(instanceToken: string, groupJid: string, announceOnlyAdmins: boolean): Promise<void>;
  getGroupParticipants(instanceToken: string, groupJid: string): Promise<string[]>;
  removeGroupParticipant(instanceToken: string, groupJid: string, phone: string): Promise<void>;
  promoteGroupParticipants?(
    instanceToken: string,
    groupJid: string,
    participants: string[],
  ): Promise<void>;
}
