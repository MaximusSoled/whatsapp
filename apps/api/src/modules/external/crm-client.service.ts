export interface CrmSummaryResult {
  provider: 'Kinbox' | 'Rise Ops';
  connected: boolean;
  error?: string;
  periodDays: number;
  totalDealsFetched: number;
  dealsInPeriod: number;
  wonDealsInPeriod: number;
  wonValueBRL: number;
  stageCounts: Record<string, number>;
  adAttributions: Array<{
    adId: string;
    sourceUrl?: string;
    headline?: string;
    deals: number;
    won: number;
    valueBRL: number;
  }>;
  recentWonDeals: Array<{ name: string; valueBRL: number; stage: string; date: string; adId?: string }>;
  pipelinesCount?: number;
}

function periodToDays(datePreset: string): number {
  switch (datePreset) {
    case 'today':
      return 1;
    case 'yesterday':
      return 2;
    case 'last_7d':
      return 7;
    case 'last_14d':
      return 14;
    case 'last_30d':
    case 'this_month':
      return 30;
    default:
      return 7;
  }
}

function normalizeStage(val: string): string {
  return val
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function isWonStageOrStatus(stageName: string, status?: string): boolean {
  const s = normalizeStage(status || '');
  const st = normalizeStage(stageName || '');
  if (s === 'won' || s === 'ganho' || s === 'closed_won') return true;
  return (
    st.includes('pos-venda') ||
    st.includes('pos venda') ||
    st.includes('fechamento') ||
    st.includes('fechado') ||
    st.includes('vendido') ||
    st.includes('ganho')
  );
}

function parseArrayPayload(data: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(data)) return data as Array<Record<string, unknown>>;
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    if (Array.isArray(obj.data)) return obj.data as Array<Record<string, unknown>>;
    if (Array.isArray(obj.items)) return obj.items as Array<Record<string, unknown>>;
    if (Array.isArray(obj.deals)) return obj.deals as Array<Record<string, unknown>>;
    if (Array.isArray(obj.results)) return obj.results as Array<Record<string, unknown>>;
  }
  return [];
}

async function fetchJsonWithBearer(url: string, token: string): Promise<{ ok: boolean; status: number; data: unknown }> {
  const { fetchWithTimeout } = await import('../../lib/http.js');
  const res = await fetchWithTimeout(
    url,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    },
    20_000,
  );
  const text = await res.text().catch(() => '');
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { ok: res.ok, status: res.status, data: parsed };
}

export async function fetchKinboxSummary(apiKey: string, datePreset: string): Promise<CrmSummaryResult> {
  const periodDays = periodToDays(datePreset);
  const cutoffMs = Date.now() - periodDays * 24 * 60 * 60 * 1000;
  const baseUrl = 'https://platform.kinbox.com.br/v1';

  try {
    const [pipelinesRes, dealsRes1, dealsRes2, dealsRes3, dealsWonRes] = await Promise.all([
      fetchJsonWithBearer(`${baseUrl}/pipelines?limit=50`, apiKey),
      fetchJsonWithBearer(`${baseUrl}/deals?limit=100&page=1`, apiKey),
      fetchJsonWithBearer(`${baseUrl}/deals?limit=100&page=2`, apiKey),
      fetchJsonWithBearer(`${baseUrl}/deals?limit=100&page=3`, apiKey),
      fetchJsonWithBearer(`${baseUrl}/deals?limit=100&status=won`, apiKey),
    ]);

    if (!dealsRes1.ok) {
      return {
        provider: 'Kinbox',
        connected: false,
        error: `Kinbox HTTP ${dealsRes1.status}`,
        periodDays,
        totalDealsFetched: 0,
        dealsInPeriod: 0,
        wonDealsInPeriod: 0,
        wonValueBRL: 0,
        stageCounts: {},
        adAttributions: [],
        recentWonDeals: [],
      };
    }

    const stageMap = new Map<string, string>();
    const pipelines = parseArrayPayload(pipelinesRes.data);
    for (const p of pipelines) {
      const stages = Array.isArray(p.stages) ? (p.stages as Array<Record<string, unknown>>) : [];
      for (const st of stages) {
        if (st.id && st.name) stageMap.set(String(st.id), String(st.name));
      }
    }

    const seenDealIds = new Set<string>();
    const deals: Array<Record<string, unknown>> = [];
    for (const res of [dealsRes1, dealsRes2, dealsRes3, dealsWonRes]) {
      if (!res.ok) continue;
      for (const d of parseArrayPayload(res.data)) {
        const id = d.id ? String(d.id) : '';
        if (id && seenDealIds.has(id)) continue;
        if (id) seenDealIds.add(id);
        deals.push(d);
      }
    }

    const stageCounts: Record<string, number> = {};
    const adMap = new Map<
      string,
      { sourceUrl?: string; headline?: string; deals: number; won: number; valueBRL: number }
    >();
    const recentWonDeals: Array<{ name: string; valueBRL: number; stage: string; date: string; adId?: string }> = [];
    const fallbackQueue: Array<{ conversationId: string; won: boolean; valBRL: number }> = [];

    let dealsInPeriod = 0;
    let wonDealsInPeriod = 0;
    let wonValueBRL = 0;

    for (const deal of deals) {
      const createdRaw = String(deal.createdAt || deal.created_at || '');
      const updatedRaw = String(deal.updatedAt || deal.updated_at || createdRaw);
      const createdMs = createdRaw ? Date.parse(createdRaw) : 0;
      const updatedMs = updatedRaw ? Date.parse(updatedRaw) : createdMs;

      const stageObj = deal.stage as Record<string, unknown> | undefined;
      const stageId = deal.stageId ? String(deal.stageId) : stageObj?.id ? String(stageObj.id) : '';
      const stageName =
        (stageObj?.name ? String(stageObj.name) : undefined) ||
        (stageId ? stageMap.get(stageId) : undefined) ||
        String(deal.stageName || deal.status || 'Sem etapa');

      const status = String(deal.status || '');
      const won = isWonStageOrStatus(stageName, status);
      const inCreatedPeriod = createdMs >= cutoffMs;
      const inUpdatedPeriod = updatedMs >= cutoffMs;

      if (!inCreatedPeriod && !(won && inUpdatedPeriod)) continue;

      if (inCreatedPeriod) {
        dealsInPeriod++;
        stageCounts[stageName] = (stageCounts[stageName] || 0) + 1;
      }

      const rawVal = Number(deal.value ?? deal.amount ?? deal.price ?? 0);
      const valBRL = Number.isFinite(rawVal) ? rawVal : 0;

      const attr = deal.attribution as Record<string, unknown> | undefined;
      const adId = attr?.adId ? String(attr.adId) : attr?.ad_id ? String(attr.ad_id) : undefined;
      const sourceUrl = attr?.sourceUrl ? String(attr.sourceUrl) : undefined;
      const headline = attr?.headline ? String(attr.headline) : undefined;
      const attrKey = adId || sourceUrl;

      if (attrKey) {
        const entry = adMap.get(attrKey) || { sourceUrl, headline, deals: 0, won: 0, valueBRL: 0 };
        if (!entry.sourceUrl && sourceUrl) entry.sourceUrl = sourceUrl;
        if (!entry.headline && headline) entry.headline = headline;
        entry.deals++;
        if (won) {
          entry.won++;
          entry.valueBRL += valBRL;
        }
        adMap.set(attrKey, entry);
      } else if (fallbackQueue.length < 10) {
        const convObj = deal.conversation as Record<string, unknown> | undefined;
        const convId = deal.conversationId
          ? String(deal.conversationId)
          : convObj?.id
            ? String(convObj.id)
            : '';
        if (convId) {
          fallbackQueue.push({ conversationId: convId, won, valBRL });
        }
      }

      if (won) {
        wonDealsInPeriod++;
        wonValueBRL += valBRL;
        const contact = deal.contact as Record<string, unknown> | undefined;
        const title = String(deal.title || deal.name || contact?.name || 'Lead');
        recentWonDeals.push({
          name: title,
          valueBRL: +valBRL.toFixed(2),
          stage: stageName,
          date: (updatedRaw || createdRaw).slice(0, 10),
          adId: attrKey,
        });
      }
    }

    if (fallbackQueue.length > 0) {
      const adUrlRegex = /https?:\/\/(?:www\.)?(?:instagram\.com\/(?:p|reel)\/[^\s"\\]+|fb\.me\/[^\s"\\]+|facebook\.com\/story\.php[^\s"\\]+)/i;
      await Promise.all(
        fallbackQueue.map(async (item) => {
          const msgRes = await fetchJsonWithBearer(
            `${baseUrl}/conversations/${encodeURIComponent(item.conversationId)}/messages?limit=100`,
            apiKey,
          ).catch(() => null);
          if (!msgRes?.ok) return;
          const rawJson = JSON.stringify(msgRes.data || {});
          const urlMatch = rawJson.match(adUrlRegex);
          if (urlMatch?.[0]) {
            const key = urlMatch[0];
            const entry = adMap.get(key) || { sourceUrl: key, deals: 0, won: 0, valueBRL: 0 };
            entry.deals++;
            if (item.won) {
              entry.won++;
              entry.valueBRL += item.valBRL;
            }
            adMap.set(key, entry);
          }
        }),
      );
    }

    const adAttributions = Array.from(adMap.entries())
      .map(([adId, info]) => ({ adId, ...info, valueBRL: +info.valueBRL.toFixed(2) }))
      .sort((a, b) => b.won - a.won || b.deals - a.deals)
      .slice(0, 10);

    return {
      provider: 'Kinbox',
      connected: true,
      periodDays,
      totalDealsFetched: deals.length,
      dealsInPeriod,
      wonDealsInPeriod,
      wonValueBRL: +wonValueBRL.toFixed(2),
      stageCounts,
      adAttributions,
      recentWonDeals: recentWonDeals.slice(0, 10),
      pipelinesCount: pipelines.length,
    };
  } catch (err) {
    return {
      provider: 'Kinbox',
      connected: false,
      error: err instanceof Error ? err.message : String(err),
      periodDays,
      totalDealsFetched: 0,
      dealsInPeriod: 0,
      wonDealsInPeriod: 0,
      wonValueBRL: 0,
      stageCounts: {},
      adAttributions: [],
      recentWonDeals: [],
    };
  }
}

export async function fetchRiseOpsSummary(apiKey: string, datePreset: string): Promise<CrmSummaryResult> {
  const periodDays = periodToDays(datePreset);
  const cutoffMs = Date.now() - periodDays * 24 * 60 * 60 * 1000;

  try {
    let res = await fetchJsonWithBearer('https://ops.riseagency.com.br/api/v1/deals?limit=100', apiKey);
    if (!res.ok && res.status === 404) {
      res = await fetchJsonWithBearer('https://ops.riseagency.com.br/api/v1/leads?limit=100', apiKey);
    }
    if (!res.ok) {
      return {
        provider: 'Rise Ops',
        connected: false,
        error: `Rise Ops HTTP ${res.status}`,
        periodDays,
        totalDealsFetched: 0,
        dealsInPeriod: 0,
        wonDealsInPeriod: 0,
        wonValueBRL: 0,
        stageCounts: {},
        adAttributions: [],
        recentWonDeals: [],
      };
    }

    const items = parseArrayPayload(res.data);
    const stageCounts: Record<string, number> = {};
    const recentWonDeals: Array<{ name: string; valueBRL: number; stage: string; date: string; adId?: string }> = [];
    let dealsInPeriod = 0;
    let wonDealsInPeriod = 0;
    let wonValueBRL = 0;

    for (const item of items) {
      const createdRaw = String(item.createdAt || item.created_at || '');
      const updatedRaw = String(item.updatedAt || item.updated_at || createdRaw);
      const createdMs = createdRaw ? Date.parse(createdRaw) : Date.now();
      const updatedMs = updatedRaw ? Date.parse(updatedRaw) : createdMs;

      const stageName = String(item.stageName || item.stage || item.status || 'Sem etapa');
      const won = isWonStageOrStatus(stageName, String(item.status || ''));
      if (createdMs < cutoffMs && !(won && updatedMs >= cutoffMs)) continue;

      if (createdMs >= cutoffMs) {
        dealsInPeriod++;
        stageCounts[stageName] = (stageCounts[stageName] || 0) + 1;
      }

      const rawVal = Number(item.value ?? item.amount ?? 0);
      const valBRL = Number.isFinite(rawVal) ? rawVal : 0;
      if (won) {
        wonDealsInPeriod++;
        wonValueBRL += valBRL;
        recentWonDeals.push({
          name: String(item.name || item.title || 'Lead'),
          valueBRL: +valBRL.toFixed(2),
          stage: stageName,
          date: (updatedRaw || createdRaw).slice(0, 10),
        });
      }
    }

    return {
      provider: 'Rise Ops',
      connected: true,
      periodDays,
      totalDealsFetched: items.length,
      dealsInPeriod,
      wonDealsInPeriod,
      wonValueBRL: +wonValueBRL.toFixed(2),
      stageCounts,
      adAttributions: [],
      recentWonDeals: recentWonDeals.slice(0, 10),
    };
  } catch (err) {
    return {
      provider: 'Rise Ops',
      connected: false,
      error: err instanceof Error ? err.message : String(err),
      periodDays,
      totalDealsFetched: 0,
      dealsInPeriod: 0,
      wonDealsInPeriod: 0,
      wonValueBRL: 0,
      stageCounts: {},
      adAttributions: [],
      recentWonDeals: [],
    };
  }
}

export async function fetchCrmSummaryForClient(
  crm: 'Kinbox' | 'Rise Ops' | undefined,
  crmEnvVar: string | undefined,
  datePreset: string,
): Promise<CrmSummaryResult | null> {
  if (!crm || !crmEnvVar) return null;
  const apiKey = (process.env[crmEnvVar] || '').trim();
  if (!apiKey) return null;
  if (crm === 'Kinbox') return fetchKinboxSummary(apiKey, datePreset);
  return fetchRiseOpsSummary(apiKey, datePreset);
}

export async function fetchCrmConversationsForClient(
  crm: 'Kinbox' | 'Rise Ops' | undefined,
  crmEnvVar: string | undefined,
  limit = 6,
): Promise<{
  connected: boolean;
  provider?: string;
  error?: string;
  conversations: Array<{
    id: string;
    contactName: string;
    status: string;
    updatedAt: string;
    messages: Array<{ fromMe: boolean; text: string; createdAt: string }>;
  }>;
}> {
  if (!crm || !crmEnvVar) {
    return { connected: false, error: 'Cliente sem CRM configurado.', conversations: [] };
  }
  const apiKey = (process.env[crmEnvVar] || '').trim();
  if (!apiKey) {
    return { connected: false, provider: crm, error: `Variável ${crmEnvVar} não configurada no servidor.`, conversations: [] };
  }
  if (crm !== 'Kinbox') {
    return { connected: false, provider: crm, error: 'Leitura detalhada de conversas disponível apenas no Kinbox por enquanto.', conversations: [] };
  }

  const baseUrl = 'https://platform.kinbox.com.br/v1';
  const safeLimit = Math.min(Math.max(limit, 1), 8);
  const convRes = await fetchJsonWithBearer(`${baseUrl}/conversations?limit=${safeLimit}`, apiKey);
  if (!convRes.ok) {
    return { connected: false, provider: 'Kinbox', error: `Kinbox HTTP ${convRes.status}`, conversations: [] };
  }

  const convList = parseArrayPayload(convRes.data).slice(0, safeLimit);
  const detailed = await Promise.all(
    convList.map(async (c) => {
      const id = String(c.id || '');
      const contact = c.contact as Record<string, unknown> | undefined;
      const contactName = String(contact?.name || c.contactName || c.title || 'Contato');
      const status = String(c.status || 'open');
      const updatedAt = String(c.updatedAt || c.updated_at || '');
      if (!id) return { id, contactName, status, updatedAt, messages: [] };

      const msgRes = await fetchJsonWithBearer(
        `${baseUrl}/conversations/${encodeURIComponent(id)}/messages?limit=25`,
        apiKey,
      ).catch(() => null);
      const rawMsgs = msgRes?.ok ? parseArrayPayload(msgRes.data) : [];
      const messages = rawMsgs
        .slice(0, 15)
        .map((m) => ({
          fromMe: Boolean(m.fromMe ?? m.from_me ?? (m.senderType === 'user' || m.direction === 'out')),
          text: String(m.body || m.text || m.content || m.caption || '').slice(0, 240),
          createdAt: String(m.createdAt || m.created_at || ''),
        }))
        .filter((m) => m.text);
      return { id, contactName, status, updatedAt, messages };
    }),
  );

  return { connected: true, provider: 'Kinbox', conversations: detailed };
}

export async function fetchKinboxLeadJourney(
  crm: 'Kinbox' | 'Rise Ops' | undefined,
  crmEnvVar: string | undefined,
  leadName: string,
): Promise<{
  found: boolean;
  error?: string;
  deal?: {
    id: string;
    title: string;
    stage: string;
    status: string;
    valueBRL: number;
    createdAt: string;
    updatedAt: string;
    attribution?: unknown;
  };
  messages: Array<{ fromMe: boolean; text: string; createdAt: string }>;
}> {
  if (!crm || !crmEnvVar) {
    return { found: false, error: 'Cliente sem CRM configurado.', messages: [] };
  }
  const apiKey = (process.env[crmEnvVar] || '').trim();
  if (!apiKey) {
    return { found: false, error: `Variável ${crmEnvVar} não configurada no servidor.`, messages: [] };
  }
  if (crm !== 'Kinbox') {
    return { found: false, error: 'Busca de jornada por lead disponível apenas no Kinbox por enquanto.', messages: [] };
  }

  const baseUrl = 'https://platform.kinbox.com.br/v1';
  const normTarget = normalizeStage(leadName);

  const [pipelinesRes, d1, d2, d3, dwon] = await Promise.all([
    fetchJsonWithBearer(`${baseUrl}/pipelines?limit=50`, apiKey),
    fetchJsonWithBearer(`${baseUrl}/deals?limit=100&page=1`, apiKey),
    fetchJsonWithBearer(`${baseUrl}/deals?limit=100&page=2`, apiKey),
    fetchJsonWithBearer(`${baseUrl}/deals?limit=100&page=3`, apiKey),
    fetchJsonWithBearer(`${baseUrl}/deals?limit=100&status=won`, apiKey),
  ]);

  const stageMap = new Map<string, string>();
  for (const p of parseArrayPayload(pipelinesRes.data)) {
    const stages = Array.isArray(p.stages) ? (p.stages as Array<Record<string, unknown>>) : [];
    for (const st of stages) {
      if (st.id && st.name) stageMap.set(String(st.id), String(st.name));
    }
  }

  let matchedDeal: Record<string, unknown> | null = null;
  for (const res of [dwon, d1, d2, d3]) {
    if (!res.ok) continue;
    for (const deal of parseArrayPayload(res.data)) {
      const contact = deal.contact as Record<string, unknown> | undefined;
      const haystack = normalizeStage(`${deal.title || ''} ${deal.name || ''} ${contact?.name || ''}`);
      if (haystack.includes(normTarget)) {
        matchedDeal = deal;
        break;
      }
    }
    if (matchedDeal) break;
  }

  if (!matchedDeal) {
    return { found: false, error: `Lead "${leadName}" não encontrado nos últimos negócios do Kinbox.`, messages: [] };
  }

  const stageObj = matchedDeal.stage as Record<string, unknown> | undefined;
  const stageId = matchedDeal.stageId ? String(matchedDeal.stageId) : stageObj?.id ? String(stageObj.id) : '';
  const stageName =
    (stageObj?.name ? String(stageObj.name) : undefined) ||
    (stageId ? stageMap.get(stageId) : undefined) ||
    String(matchedDeal.stageName || matchedDeal.status || 'Sem etapa');

  const convObj = matchedDeal.conversation as Record<string, unknown> | undefined;
  const convId = matchedDeal.conversationId
    ? String(matchedDeal.conversationId)
    : convObj?.id
      ? String(convObj.id)
      : '';

  let messages: Array<{ fromMe: boolean; text: string; createdAt: string }> = [];
  if (convId) {
    const msgRes = await fetchJsonWithBearer(
      `${baseUrl}/conversations/${encodeURIComponent(convId)}/messages?limit=100`,
      apiKey,
    ).catch(() => null);
    const rawMsgs = msgRes?.ok ? parseArrayPayload(msgRes.data) : [];
    messages = rawMsgs
      .map((m) => ({
        fromMe: Boolean(m.fromMe ?? m.from_me ?? (m.senderType === 'user' || m.direction === 'out')),
        text: String(m.body || m.text || m.content || m.caption || '').slice(0, 220),
        createdAt: String(m.createdAt || m.created_at || ''),
      }))
      .filter((m) => m.text)
      .slice(-25);
  }

  const contact = matchedDeal.contact as Record<string, unknown> | undefined;
  return {
    found: true,
    deal: {
      id: String(matchedDeal.id || ''),
      title: String(matchedDeal.title || matchedDeal.name || contact?.name || leadName),
      stage: stageName,
      status: String(matchedDeal.status || ''),
      valueBRL: Number(matchedDeal.value ?? matchedDeal.amount ?? 0),
      createdAt: String(matchedDeal.createdAt || matchedDeal.created_at || ''),
      updatedAt: String(matchedDeal.updatedAt || matchedDeal.updated_at || ''),
      attribution: matchedDeal.attribution,
    },
    messages,
  };
}
