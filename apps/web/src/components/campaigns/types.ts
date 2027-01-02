export type LeadTemperature = 'hot' | 'warm' | 'cold';

export interface InstanceOption {
  id: string;
  name: string;
  provider?: 'evolution' | 'uazapi' | 'meta_cloud';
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

export interface AutoProvisionConfig {
  enabled: boolean;
  bufferThresholdPct: number;
  maxAutoGroups: number;
  groupNamePrefix?: string;
  announceOnlyAdmins: boolean;
  backupInstanceIds: string[];
  adminPhones: string[];
  postPurchaseInviteCampaignId?: string | null;
  postPurchaseInviteText?: string | null;
  folder?: string;
}

export interface TrackedCheckoutLinkItem {
  code: string;
  shortUrl: string;
  url: string;
  label: string;
  clickCount: number;
  identifiedClicks: number;
  lastClickAt: string | null;
  createdAt: string;
  groupId: string | null;
  groupName: string | null;
  requirePhoneConfirm: boolean;
}

export interface CampaignTrackedLinksResponse {
  links: TrackedCheckoutLinkItem[];
  totalClicks: number;
  identifiedLeads: number;
  byGroup: Array<{ groupId: string; groupName: string; clicks: number; links: number }>;
}

export type ScheduleBlockMessageType =
  | 'text'
  | 'image'
  | 'video'
  | 'audio'
  | 'ptt'
  | 'document'
  | 'poll';

export interface ScheduleBlock {
  type: ScheduleBlockMessageType;
  text?: string;
  fileUrl?: string;
  fileName?: string;
  choices?: string[];
  mentionAll?: boolean;
  delaySec?: number;
}

export interface CampaignHealth {
  connectedChips: number;
  totalChips: number;
  sendsLastMinute: number;
}

export interface ExecutionReport {
  total: number;
  delivered: number;
  failed: number;
  finishedAt: string;
  usedInstanceName?: string;
  partial?: boolean;
  expired?: boolean;
  results: ExecutionResultRow[];
}

export interface GroupIdentityPatch {
  nameTemplate?: string;
  description?: string;
  photoUrl?: string;
  groupAccess?: 'keep' | 'open' | 'close';
  followUpText?: string;
}

export interface IdentityPreset extends GroupIdentityPatch {
  id: string;
  label: string;
  phaseTag?: string;
}

export interface SchedulePayload {
  title?: string;
  phaseTag?: string;
  messageType?: ScheduleBlockMessageType;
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
  targetGroupIds?: string[];
  retryGroupIds?: string[];
  mentionAll?: boolean;
  speed?: 'safe' | 'normal' | 'fast';
  expiresAt?: string | null;
  autoTrackLinks?: boolean;
  requirePhoneConfirm?: boolean;
  scheduleMode?: 'fixed' | 'relative';
  relativeToId?: string | null;
  relativeOffsetMin?: number;
  weekdays?: number[];
  targetFilter?: 'inherit' | 'only_open' | 'only_first' | 'paused';
  disconnected?: boolean;
  standaloneAction?: boolean;
  standaloneTimer?: boolean;
  blocks?: ScheduleBlock[];
  abTestEnabled?: boolean;
  abVariantBText?: string;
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

export interface SurveyOption {
  id: string;
  label: string;
  points: number;
  tag?: string;
}

export interface SurveyQuestion {
  id: string;
  label: string;
  type: 'single_choice' | 'short_text' | 'long_text';
  required: boolean;
  placeholder?: string;
  options?: SurveyOption[];
}

export interface SurveyConfig {
  enabled: boolean;
  title: string;
  subtitle: string;
  buttonText: string;
  thankYouTitle: string;
  thankYouMessage: string;
  redirectUrl?: string;
  webhookSecret?: string;
  hotThreshold: number;
  warmThreshold: number;
  questions: SurveyQuestion[];
}

export interface StructuredSurveyAnswer {
  questionId: string;
  label: string;
  answer: string;
  points: number;
}

export interface SurveyRespondentRow {
  contactId: string;
  phone: string;
  name: string | null;
  email: string | null;
  leadScore: number;
  surveyScore: number | null;
  surveyMaxScore: number | null;
  temperature: LeadTemperature | null;
  surveyCompleted: boolean;
  surveyCompletedAt: string | null;
  surveySummary: string | null;
  surveyResponses: StructuredSurveyAnswer[];
  tags: string[];
  ltvCents: number;
  groupStatus: 'joined' | 'left' | 'survey_only';
  eventsCount: number;
  lastAction: string;
  lastActionAt: string;
}

export interface CampaignSummary {
  id: string;
  name: string;
  status: 'draft' | 'active' | 'finished';
  description?: string | null;
  photoUrl?: string | null;
  maxMembersPerGroup: number;
  maxClicksPerGroup: number;
  antiSpamEnabled: boolean;
  surveySlug?: string | null;
  autoProvisionConfig?: AutoProvisionConfig | null;
  instance: InstanceOption | null;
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
  identityPresets?: IdentityPreset[] | null;
  autoProvisionConfig?: AutoProvisionConfig | null;
  surveySlug?: string | null;
  surveyConfig?: SurveyConfig | null;
  instance: InstanceOption | null;
  redirectLinks: RedirectLinkItem[];
  groups: GroupItem[];
  scheduledActions: ScheduleItem[];
  health?: CampaignHealth;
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
    checkoutClicks?: number;
    checkoutLeads?: number;
    purchases?: number;
    revenueCents?: number;
    clickToJoinRate?: number;
    joinToCheckoutRate?: number;
    checkoutToPurchaseRate?: number;
  };
  bestMessages?: Array<{
    label: string;
    clicks: number;
    links: number;
    variant: 'A' | 'B' | null;
  }>;
  bestHours?: Array<{
    hour: number;
    label: string;
    clicks: number;
    joins: number;
    score: number;
  }>;
  abComparison?: {
    variantA: { groups: number; clicks: number; links: number };
    variantB: { groups: number; clicks: number; links: number };
    winner: 'A' | 'B' | 'tie' | null;
  } | null;
  surveyStats?: {
    totalResponses: number;
    hotCount: number;
    warmCount: number;
    coldCount: number;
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
    leadScore?: number;
    surveyScore?: number | null;
    temperature?: LeadTemperature | null;
    surveyCompleted?: boolean;
    surveySummary?: string | null;
    events: number;
    lastAction: string;
  }>;
}

export interface DuplicateLead {
  phone: string;
  groups: Array<{ groupId: string; groupJid: string; name: string }>;
}

export function getActiveRedirectGroup(
  campaign: Pick<CampaignDetail, 'groups' | 'maxMembersPerGroup' | 'maxClicksPerGroup'>,
) {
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

export function previewGroupName(
  template: string,
  groupName: string,
  campaignName: string,
  sortOrder = 1,
): string {
  const raw = template.trim();
  if (!raw) return groupName;
  const padded = String(sortOrder > 0 ? sortOrder : 1).padStart(2, '0');
  const hasExplicit = /\{\{\s*(numero|nome_atual|grupo)\s*\}\}/i.test(raw);
  const replaced = raw
    .replace(/\{\{\s*numero\s*\}\}/gi, padded)
    .replace(/\{\{\s*nome_atual\s*\}\}/gi, groupName)
    .replace(/\{\{\s*grupo\s*\}\}/gi, groupName)
    .replace(/\{\{\s*campanha\s*\}\}/gi, campaignName);
  return (hasExplicit ? replaced : `${replaced} #${padded}`).slice(0, 100);
}
