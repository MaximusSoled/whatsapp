import { normalizeLower } from '../../lib/crypto.js';
import { redis } from '../../lib/redis.js';

export type AzaCrmType = 'Kinbox' | 'Rise Ops';

export interface AzaClientConfig {
  groupJid: string;
  name: string;
  groupName: string;
  adAccountId?: string;
  crm?: AzaCrmType;
  crmEnvVar?: string;
  active: boolean;
  addedAt: string;
  updatedAt: string;
}

export interface AzaMonitorSettings {
  alertGroupName: string;
  alertGroupJid: string | null;
  nonUrgentWaitMinutes: number;
  businessIntervalMinutes: number;
  offHoursIntervalMinutes: number;
}

const WHITELIST_REDIS_KEY = 'aza:whitelist:v1';
const SETTINGS_REDIS_KEY = 'aza:settings:v1';

const SEED_TIMESTAMP = '2026-12-01T00:00:00.000Z';

export const DEFAULT_AZA_CLIENTS: AzaClientConfig[] = [
  { name: 'Dr. Felipe Damasceno', adAccountId: 'act_1745632113272961', groupJid: '120363426963128726@g.us', groupName: 'AZA | Dr. Felipe Damasceno', active: true, addedAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP },
  { name: 'Novofio Porto Velho (Dra. Fernanda)', adAccountId: 'act_1812757179257553', groupJid: '120363425629034868@g.us', groupName: 'AZA | Novofio Porto Velho - RO', crm: 'Kinbox', crmEnvVar: 'KINBOX_PORTO_VELHO_API_KEY', active: true, addedAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP },
  { name: 'Dr. Caio Molina (CA02)', adAccountId: 'act_908929291802207', groupJid: '120363403980849742@g.us', groupName: 'AZA | Dr. Caio Molina', active: true, addedAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP },
  { name: 'Sara Renata', adAccountId: 'act_1247226555431361', groupJid: '120363422145867060@g.us', groupName: 'AZA | Sara Renata', crm: 'Rise Ops', crmEnvVar: 'RISE_SARA_RENATA_API_KEY', active: true, addedAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP },
  { name: 'Dr. Pedro Rezende', adAccountId: 'act_2151874942086070', groupJid: '120363432530505814@g.us', groupName: 'AZA | Dr. Pedro Rezende', active: true, addedAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP },
  { name: 'Clínica Capilar HF', adAccountId: 'act_1225980805592086', groupJid: '120363425997577996@g.us', groupName: 'AZA | Clínica Capilar HF', active: true, addedAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP },
  { name: 'Clínica Dalla Costa', adAccountId: 'act_4524082064582741', groupJid: '120363424815475007@g.us', groupName: 'AZA | Clínica Dalla Costa', active: true, addedAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP },
  { name: 'Elton Gonçalo', adAccountId: 'act_1524062912811672', groupJid: '120363429054420426@g.us', groupName: 'AZA | Dr. Elton Gonçalo', active: true, addedAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP },
  { name: 'Novofio Jundiaí', adAccountId: 'act_1392762541748603', groupJid: '120363410609678764@g.us', groupName: 'AZA | novofio Jundiaí', crm: 'Kinbox', crmEnvVar: 'KINBOX_JUNDIAI_API_KEY', active: true, addedAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP },
  { name: 'Novofio Salvador', adAccountId: 'act_1216186619822994', groupJid: '120363411249065639@g.us', groupName: 'AZA | novofio Salvador | Dr. Wesley Silva', crm: 'Kinbox', crmEnvVar: 'KINBOX_SALVADOR_API_KEY', active: true, addedAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP },
  { name: 'Dra. Giovanna Akl', adAccountId: 'act_2123479681876585', groupJid: '120363429195958092@g.us', groupName: 'AZA | Giovanna Akl', crm: 'Rise Ops', crmEnvVar: 'RISE_GIOVANNA_AKL_API_KEY', active: true, addedAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP },
  { name: 'Shirley Lobo', adAccountId: 'act_2326156808125755', groupJid: '120363414711608259@g.us', groupName: 'AZA | Dra. Shirley Lobo', active: true, addedAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP },
  { name: 'Pedro Paio', adAccountId: 'act_1141086538863896', groupJid: '120363409452157443@g.us', groupName: 'AZA | Dr. Pedro Paio', active: true, addedAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP },
  { name: 'Dra. Juliana Mendes', adAccountId: 'act_1305601532955740', groupJid: '120363413635582460@g.us', groupName: 'AZA | Dra Juliana Mendes', crm: 'Rise Ops', crmEnvVar: 'RISE_JULIANA_MENDES_API_KEY', active: true, addedAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP },
  { name: 'Dr. Renato Garcia', adAccountId: 'act_801234469380042', groupJid: '120363413757999205@g.us', groupName: 'AZA | Dr. Renato Garcia', active: true, addedAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP },
  { name: 'Dra. Tayane Batistela', groupJid: '120363415189608180@g.us', groupName: 'AZA | Dra Tayane Batistela', active: true, addedAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP },
  { name: 'Thiago Schreiber', groupJid: '120363427322502567@g.us', groupName: 'AZA | GMN | Thiago Schreiber', active: true, addedAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP },
];

export interface WhitelistStorage {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<unknown>;
}

const defaultStorage: WhitelistStorage = {
  get: (key) => redis.get(key),
  set: (key, value) => redis.set(key, value),
};

export function normalizeAdAccountId(raw?: string | null): string | undefined {
  const clean = (raw || '').trim();
  if (!clean) return undefined;
  return clean.startsWith('act_') ? clean : `act_${clean.replace(/\D/g, '')}`;
}

export async function getAzaWhitelist(
  includeInactive = true,
  storage: WhitelistStorage = defaultStorage,
): Promise<AzaClientConfig[]> {
  let list: AzaClientConfig[] | null = null;
  try {
    const raw = await storage.get(WHITELIST_REDIS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        list = parsed as AzaClientConfig[];
      }
    }
  } catch {
    list = null;
  }

  if (!list) {
    list = DEFAULT_AZA_CLIENTS.map((c) => ({ ...c }));
    await storage.set(WHITELIST_REDIS_KEY, JSON.stringify(list)).catch(() => {});
  }

  return includeInactive ? list : list.filter((c) => c.active);
}

export async function getActiveAzaGroupJids(
  storage: WhitelistStorage = defaultStorage,
): Promise<Set<string>> {
  const active = await getAzaWhitelist(false, storage);
  return new Set(active.map((c) => c.groupJid));
}

export async function getActiveAdAccountIds(
  storage: WhitelistStorage = defaultStorage,
): Promise<Set<string>> {
  const active = await getAzaWhitelist(false, storage);
  return new Set(active.map((c) => c.adAccountId).filter((id): id is string => Boolean(id)));
}

export async function findAzaClient(
  query?: string,
  storage: WhitelistStorage = defaultStorage,
): Promise<AzaClientConfig | undefined> {
  if (!query?.trim()) return undefined;
  const list = await getAzaWhitelist(false, storage);
  const norm = normalizeLower(query);
  return list.find(
    (c) =>
      normalizeLower(c.name).includes(norm) ||
      normalizeLower(c.groupName).includes(norm) ||
      (c.adAccountId && normalizeLower(c.adAccountId) === norm) ||
      c.groupJid === query.trim(),
  );
}

export async function upsertAzaClient(
  input: {
    groupJid: string;
    name: string;
    groupName?: string;
    adAccountId?: string;
    crm?: AzaCrmType;
    crmEnvVar?: string;
    active?: boolean;
  },
  storage: WhitelistStorage = defaultStorage,
): Promise<AzaClientConfig> {
  const list = await getAzaWhitelist(true, storage);
  const now = new Date().toISOString();
  const groupJid = input.groupJid.trim();
  const idx = list.findIndex((c) => c.groupJid === groupJid);

  const normalizedAccount = normalizeAdAccountId(input.adAccountId);

  if (idx >= 0) {
    const updated: AzaClientConfig = {
      ...list[idx],
      name: input.name.trim(),
      groupName: (input.groupName || list[idx].groupName || input.name).trim(),
      adAccountId: input.adAccountId !== undefined ? normalizedAccount : list[idx].adAccountId,
      crm: input.crm !== undefined ? input.crm : list[idx].crm,
      crmEnvVar: input.crmEnvVar !== undefined ? input.crmEnvVar.trim() || undefined : list[idx].crmEnvVar,
      active: input.active ?? list[idx].active,
      updatedAt: now,
    };
    list[idx] = updated;
    await storage.set(WHITELIST_REDIS_KEY, JSON.stringify(list));
    return updated;
  }

  const created: AzaClientConfig = {
    groupJid,
    name: input.name.trim(),
    groupName: (input.groupName || input.name).trim(),
    adAccountId: normalizedAccount,
    crm: input.crm,
    crmEnvVar: input.crmEnvVar?.trim() || undefined,
    active: input.active ?? true,
    addedAt: now,
    updatedAt: now,
  };
  list.push(created);
  await storage.set(WHITELIST_REDIS_KEY, JSON.stringify(list));
  return created;
}

export async function updateAzaClient(
  groupJid: string,
  patch: Partial<Pick<AzaClientConfig, 'name' | 'groupName' | 'adAccountId' | 'crm' | 'crmEnvVar' | 'active'>>,
  storage: WhitelistStorage = defaultStorage,
): Promise<AzaClientConfig | null> {
  const list = await getAzaWhitelist(true, storage);
  const idx = list.findIndex((c) => c.groupJid === groupJid);
  if (idx < 0) return null;

  const updated: AzaClientConfig = {
    ...list[idx],
    ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
    ...(patch.groupName !== undefined ? { groupName: patch.groupName.trim() } : {}),
    ...(patch.adAccountId !== undefined ? { adAccountId: normalizeAdAccountId(patch.adAccountId) } : {}),
    ...(patch.crm !== undefined ? { crm: patch.crm || undefined } : {}),
    ...(patch.crmEnvVar !== undefined ? { crmEnvVar: patch.crmEnvVar?.trim() || undefined } : {}),
    ...(patch.active !== undefined ? { active: patch.active } : {}),
    updatedAt: new Date().toISOString(),
  };

  list[idx] = updated;
  await storage.set(WHITELIST_REDIS_KEY, JSON.stringify(list));
  return updated;
}

export async function removeAzaClient(
  groupJid: string,
  storage: WhitelistStorage = defaultStorage,
): Promise<boolean> {
  const list = await getAzaWhitelist(true, storage);
  const next = list.filter((c) => c.groupJid !== groupJid);
  if (next.length === list.length) return false;
  await storage.set(WHITELIST_REDIS_KEY, JSON.stringify(next));
  return true;
}

export async function getAzaMonitorSettings(
  storage: WhitelistStorage = defaultStorage,
): Promise<AzaMonitorSettings> {
  const defaults: AzaMonitorSettings = {
    alertGroupName: process.env.AZA_ALERT_GROUP_NAME || 'TESTE AUTOMACAO',
    alertGroupJid: process.env.AZA_ALERT_TO || null,
    nonUrgentWaitMinutes: 15,
    businessIntervalMinutes: 40,
    offHoursIntervalMinutes: 180,
  };

  try {
    const raw = await storage.get(SETTINGS_REDIS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<AzaMonitorSettings>;
    return {
      alertGroupName: parsed.alertGroupName || defaults.alertGroupName,
      alertGroupJid: parsed.alertGroupJid !== undefined ? parsed.alertGroupJid : defaults.alertGroupJid,
      nonUrgentWaitMinutes:
        typeof parsed.nonUrgentWaitMinutes === 'number' && parsed.nonUrgentWaitMinutes >= 1
          ? parsed.nonUrgentWaitMinutes
          : defaults.nonUrgentWaitMinutes,
      businessIntervalMinutes:
        typeof parsed.businessIntervalMinutes === 'number' && parsed.businessIntervalMinutes >= 5
          ? parsed.businessIntervalMinutes
          : defaults.businessIntervalMinutes,
      offHoursIntervalMinutes:
        typeof parsed.offHoursIntervalMinutes === 'number' && parsed.offHoursIntervalMinutes >= 15
          ? parsed.offHoursIntervalMinutes
          : defaults.offHoursIntervalMinutes,
    };
  } catch {
    return defaults;
  }
}

export async function updateAzaMonitorSettings(
  patch: Partial<AzaMonitorSettings>,
  storage: WhitelistStorage = defaultStorage,
): Promise<AzaMonitorSettings> {
  const current = await getAzaMonitorSettings(storage);
  const next: AzaMonitorSettings = {
    alertGroupName: patch.alertGroupName !== undefined ? patch.alertGroupName.trim() || current.alertGroupName : current.alertGroupName,
    alertGroupJid: patch.alertGroupJid !== undefined ? (patch.alertGroupJid?.trim() || null) : current.alertGroupJid,
    nonUrgentWaitMinutes: patch.nonUrgentWaitMinutes ?? current.nonUrgentWaitMinutes,
    businessIntervalMinutes: patch.businessIntervalMinutes ?? current.businessIntervalMinutes,
    offHoursIntervalMinutes: patch.offHoursIntervalMinutes ?? current.offHoursIntervalMinutes,
  };
  await storage.set(SETTINGS_REDIS_KEY, JSON.stringify(next));
  return next;
}
