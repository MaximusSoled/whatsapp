export interface InstanceOption {
  id: string;
  name: string;
  status: string;
  phoneNumber?: string | null;
}

export interface RedirectLinkItem {
  id: string;
  slug: string;
  fallbackUrl?: string | null;
  totalClicks: number;
  active: boolean;
}

export interface GroupItem {
  id: string;
  name: string;
  groupJid: string;
  inviteUrl: string;
  memberCount: number;
  clickCount: number;
  isFull: boolean;
  isClosed: boolean;
  sortOrder: number;
}

export interface ExecutionResultRow {
  groupId: string;
  groupName: string;
  ok: boolean;
  error?: string;
}

export interface ExecutionReport {
  total: number;
  delivered: number;
  failed: number;
  finishedAt: string;
  results: ExecutionResultRow[];
}

export interface SchedulePayload {
  title?: string;
  messageType?: 'text' | 'image' | 'video' | 'audio' | 'ptt' | 'document' | 'poll';
  text?: string;
  fileUrl?: string;
  fileName?: string;
  choices?: string[];
  metaKind?: 'rename' | 'description' | 'photo';
  namePrefix?: string;
  description?: string;
  photoUrl?: string;
  targetGroupIds?: string[];
  speed?: 'safe' | 'normal' | 'fast';
  executionReport?: ExecutionReport;
}

export interface ScheduleItem {
  id: string;
  campaignId: string;
  actionType: 'send_message' | 'open_group' | 'close_group' | 'update_meta';
  scheduledFor: string;
  recurrenceRule?: string | null;
  status: 'pending' | 'processing' | 'done' | 'failed';
  errorMessage?: string | null;
  executedAt?: string | null;
  payload: SchedulePayload;
}

export interface RemoteGroup {
  groupJid: string;
  name: string;
  memberCount: number;
  isClosed: boolean;
}

export interface CampaignSummary {
  id: string;
  name: string;
  status: 'draft' | 'active' | 'finished';
  maxMembersPerGroup: number;
  maxClicksPerGroup: number;
  antiSpamEnabled: boolean;
  instance: InstanceOption;
  redirectLinks: RedirectLinkItem[];
  groups: Array<{
    id: string;
    name: string;
    memberCount: number;
    clickCount: number;
    isFull: boolean;
    isClosed: boolean;
    sortOrder: number;
  }>;
  scheduledActions: Array<{
    id: string;
    scheduledFor: string;
    actionType: string;
  }>;
  _count: { groups: number; scheduledActions: number };
}

export interface CampaignDetail {
  id: string;
  name: string;
  status: 'draft' | 'active' | 'finished';
  description?: string | null;
  photoUrl?: string | null;
  maxMembersPerGroup: number;
  maxClicksPerGroup: number;
  antiSpamEnabled: boolean;
  welcomeMessage?: string | null;
  goodbyeMessage?: string | null;
  whitelistPhones?: string[];
  blacklistPhones?: string[];
  instance: InstanceOption;
  redirectLinks: RedirectLinkItem[];
  groups: GroupItem[];
  scheduledActions: ScheduleItem[];
}

export interface FunnelOption {
  id: string;
  name: string;
  triggerType: string;
  campaignId?: string | null;
  active: boolean;
}

export interface CampaignAnalytics {
  funnel: {
    clicks: number;
    joins: number;
    leaves: number;
    activeMembers: number;
    retentionRate: number;
  };
  joinPhones: string[];
  leavePhones: string[];
  recentActivities: Array<{
    id: string;
    eventType: string;
    title: string;
    phone: string;
    name: string | null;
    createdAt: string;
  }>;
  topLeads: Array<{
    contactId: string;
    phone: string;
    name: string | null;
    score: number;
    events: number;
    lastAction: string;
  }>;
}

export interface DuplicateLead {
  phone: string;
  groups: Array<{ groupId: string; groupJid: string; name: string }>;
}

export function getActiveRedirectGroup(campaign: Pick<CampaignDetail, 'groups' | 'maxMembersPerGroup' | 'maxClicksPerGroup'>) {
  const sorted = [...campaign.groups].sort((a, b) => a.sortOrder - b.sortOrder);
  return (
    sorted.find(
      (g) =>
        !g.isFull &&
        g.memberCount < campaign.maxMembersPerGroup &&
        g.clickCount < campaign.maxClicksPerGroup &&
        Boolean(g.inviteUrl),
    ) || null
  );
}
