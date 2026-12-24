import { createHash } from 'crypto';
import { prisma } from '../../lib/prisma.js';
import { redis } from '../../lib/redis.js';
import { EvolutionProvider } from '../../providers/evolution.provider.js';
import { getProvider } from '../../providers/provider.factory.js';
import { analyzeAzaGroups, transcribeAudioWithGroq } from './aza-monitor.service.js';
import { fetchCrmConversationsForClient, fetchCrmSummaryForClient, fetchKinboxLeadJourney } from './crm-client.service.js';
import { createFollowupTask, listConnectedGroups } from './followup-tasks.service.js';

export const AUTOMATION_GROUP_JID = '120363432179772537@g.us';

const PENDING_KEY_PREFIX = 'group_cmd:pending:';
const SEEN_KEY_PREFIX = 'group_cmd:seen:';
const BOT_TEXT_KEY_PREFIX = 'group_cmd:bot_text:';
const LAST_CLIENT_KEY_PREFIX = 'group_cmd:last_client:';
const HISTORY_KEY_PREFIX = 'group_cmd:history:';
const LESSONS_KEY = 'group_cmd:lessons';
const BOT_PREFIXES = ['🤖', '📋', '🚨', '✅', '❌', '🎙️'];

const SEED_LESSONS = [
  '[ERRO CORRIGIDO] Nunca pedir ID de campanha/conta quando o cliente da Whitelist já foi citado ou está ativo no grupo; resolver direto e buscar os dados.',
  '[ERRO CORRIGIDO] Quando o gestor pedir análise/vendas E também pedir link do criativo, executar meta_analyze_account (nunca mandar só lista solta de links ignorando a pergunta).',
  '[ERRO CORRIGIDO] Nunca responder de forma engessada ignorando a pergunta exata do usuário; responder primeiro ao que ele perguntou usando os dados reais do Meta Ads + CRM.',
  '[ERRO CORRIGIDO] Nunca usar siglas técnicas (CPL, CTR, CPC, SLA, CAC) nem travessão longo (—); escrever em português simples e direto.',
];

async function getLessons(limit = 12): Promise<string[]> {
  try {
    let list = await redis.lrange(LESSONS_KEY, 0, limit - 1);
    if (list.length === 0) {
      await redis.rpush(LESSONS_KEY, ...SEED_LESSONS);
      list = SEED_LESSONS.slice(0, limit);
    }
    return list;
  } catch {
    return SEED_LESSONS.slice(0, limit);
  }
}

async function recordLesson(kind: 'ERRO' | 'ACERTO', summary: string): Promise<void> {
  const clean = summary.replace(/\s+/g, ' ').trim().slice(0, 220);
  if (!clean) return;
  const entry = `[${kind}] ${clean}`;
  try {
    const existing = await redis.lrange(LESSONS_KEY, 0, 24);
    if (existing.some((x) => x.toLowerCase() === entry.toLowerCase())) return;
    await redis.lpush(LESSONS_KEY, entry);
    await redis.ltrim(LESSONS_KEY, 0, 24);
  } catch {
    // ignore redis errors
  }
}

function botTextHash(text: string): string {
  return createHash('sha256').update(text.trim()).digest('hex').slice(0, 20);
}

interface PlannedAction {
  action:
    | 'check_aza_groups'
    | 'meta_list_accounts'
    | 'meta_list_campaigns'
    | 'meta_analyze_account'
    | 'meta_get_creative_links'
    | 'send_whatsapp_message'
    | 'create_followup'
    | 'meta_pause_campaign'
    | 'meta_activate_campaign'
    | 'meta_update_budget'
    | 'chat_reply';
  requiresApproval: boolean;
  summary: string;
  replyText?: string;
  params?: {
    groupNameMatch?: string;
    to?: string;
    text?: string;
    mentionAll?: boolean;
    contactName?: string;
    topic?: string;
    intervalMinutes?: number;
    accountId?: string;
    campaignId?: string;
    campaignName?: string;
    dailyBudgetCents?: number;
    datePreset?: 'today' | 'yesterday' | 'last_7d' | 'last_14d' | 'last_30d' | 'this_month';
    userContext?: string;
    userQuestion?: string;
  };
}

function normalize(val: string): string {
  return val
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

async function appendGroupHistory(groupJid: string, role: 'Gestor' | 'Assistente', text: string): Promise<void> {
  const clean = text.trim().slice(0, 800);
  if (!clean || clean === 'Vou verificar isso agora, só um instante...') return;
  const key = `${HISTORY_KEY_PREFIX}${groupJid}`;
  try {
    await redis.lpush(key, `${role}: ${clean}`);
    await redis.ltrim(key, 0, 9);
    await redis.expire(key, 60 * 60 * 6);
  } catch {
    // ignore redis errors
  }
}

async function getGroupHistory(groupJid: string, limit = 10): Promise<string> {
  try {
    const items = await redis.lrange(`${HISTORY_KEY_PREFIX}${groupJid}`, 0, limit - 1);
    if (!items.length) return '';
    return items.reverse().join('\n');
  } catch {
    return '';
  }
}

async function replyInGroup(instanceToken: string, groupJid: string, text: string) {
  const evo = new EvolutionProvider();
  const clean = text.replace(/^🤖\s*/, '').trim();
  await redis.set(`${BOT_TEXT_KEY_PREFIX}${botTextHash(clean)}`, '1', 'EX', 3600).catch(() => {});
  await appendGroupHistory(groupJid, 'Assistente', clean);
  const res = await evo.sendText(instanceToken, { to: groupJid, text: clean, delayMs: 800 });
  if (res?.messageId) {
    await redis.set(`${SEEN_KEY_PREFIX}${res.messageId}`, '1', 'EX', 86400).catch(() => {});
  }
}

export async function markAutomationMessageAsBot(messageId?: string | null, text?: string | null): Promise<void> {
  if (messageId) {
    await redis.set(`${SEEN_KEY_PREFIX}${messageId}`, '1', 'EX', 86400).catch(() => {});
  }
  const clean = (text || '').trim();
  if (clean) {
    await redis.set(`${BOT_TEXT_KEY_PREFIX}${botTextHash(clean)}`, '1', 'EX', 3600).catch(() => {});
  }
}

async function metaGraphGet<T>(path: string): Promise<T> {
  const token = (process.env.META_ACCESS_TOKEN || '').trim();
  if (!token) {
    throw new Error('META_ACCESS_TOKEN não configurado no servidor.');
  }
  const sep = path.includes('?') ? '&' : '?';
  const url = `https://graph.facebook.com/v21.0/${path.replace(/^\//, '')}${sep}access_token=${encodeURIComponent(token)}`;
  const res = await fetch(url);
  const data = (await res.json()) as T & { error?: { message?: string } };
  if (!res.ok) {
    throw new Error(data?.error?.message || `Meta Graph API HTTP ${res.status}`);
  }
  return data;
}

async function metaGraphPost<T>(path: string, body: Record<string, string | number>): Promise<T> {
  const token = (process.env.META_ACCESS_TOKEN || '').trim();
  if (!token) {
    throw new Error('META_ACCESS_TOKEN não configurado no servidor.');
  }
  const form = new URLSearchParams();
  for (const [k, v] of Object.entries(body)) {
    form.set(k, String(v));
  }
  form.set('access_token', token);
  const url = `https://graph.facebook.com/v21.0/${path.replace(/^\//, '')}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });
  const data = (await res.json()) as T & {
    error?: { message?: string; error_user_title?: string; error_user_msg?: string; code?: number; error_subcode?: number };
  };
  if (!res.ok) {
    const details = [data?.error?.error_user_title, data?.error?.error_user_msg].filter(Boolean).join(': ');
    const msg = details ? `${data?.error?.message || 'Erro Meta'} (${details})` : data?.error?.message || `Meta Graph API HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data;
}

function formatAccountStatus(status?: number): string {
  switch (status) {
    case 1:
      return 'Ativa';
    case 2:
      return 'Desativada';
    case 3:
      return 'Não liquidada (pagamento)';
    case 7:
      return 'Em análise';
    case 9:
      return 'Em carência';
    case 101:
      return 'Encerrada';
    default:
      return `Status ${status ?? '?'}`;
  }
}

const OFFICIAL_CLIENTS_WHITELIST: Array<{
  name: string;
  adAccountId?: string;
  groupJid: string;
  groupName: string;
  crm?: 'Kinbox' | 'Rise Ops';
  crmEnvVar?: string;
}> = [
  { name: 'Dr. Felipe Damasceno', adAccountId: 'act_1745632113272961', groupJid: '120363426963128726@g.us', groupName: 'AZA | Dr. Felipe Damasceno' },
  { name: 'Novofio Porto Velho (Dra. Fernanda)', adAccountId: 'act_1812757179257553', groupJid: '120363425629034868@g.us', groupName: 'AZA | Novofio Porto Velho - RO', crm: 'Kinbox', crmEnvVar: 'KINBOX_PORTO_VELHO_API_KEY' },
  { name: 'Dr. Caio Molina (CA02)', adAccountId: 'act_908929291802207', groupJid: '120363403980849742@g.us', groupName: 'AZA | Dr. Caio Molina' },
  { name: 'Sara Renata', adAccountId: 'act_1247226555431361', groupJid: '120363422145867060@g.us', groupName: 'AZA | Sara Renata', crm: 'Rise Ops', crmEnvVar: 'RISE_SARA_RENATA_API_KEY' },
  { name: 'Dr. Pedro Rezende', adAccountId: 'act_2151874942086070', groupJid: '120363432530505814@g.us', groupName: 'AZA | Dr. Pedro Rezende' },
  { name: 'Clínica Capilar HF', adAccountId: 'act_1225980805592086', groupJid: '120363425997577996@g.us', groupName: 'AZA | Clínica Capilar HF' },
  { name: 'Clínica Dalla Costa', adAccountId: 'act_4524082064582741', groupJid: '120363424815475007@g.us', groupName: 'AZA | Clínica Dalla Costa' },
  { name: 'Elton Gonçalo', adAccountId: 'act_1524062912811672', groupJid: '120363429054420426@g.us', groupName: 'AZA | Dr. Elton Gonçalo' },
  { name: 'Novofio Jundiaí', adAccountId: 'act_1392762541748603', groupJid: '120363410609678764@g.us', groupName: 'AZA | novofio Jundiaí', crm: 'Kinbox', crmEnvVar: 'KINBOX_JUNDIAI_API_KEY' },
  { name: 'Novofio Salvador', adAccountId: 'act_1216186619822994', groupJid: '120363411249065639@g.us', groupName: 'AZA | novofio Salvador | Dr. Wesley Silva', crm: 'Kinbox', crmEnvVar: 'KINBOX_SALVADOR_API_KEY' },
  { name: 'Dra. Giovanna Akl', adAccountId: 'act_2123479681876585', groupJid: '120363429195958092@g.us', groupName: 'AZA | Giovanna Akl', crm: 'Rise Ops', crmEnvVar: 'RISE_GIOVANNA_AKL_API_KEY' },
  { name: 'Shirley Lobo', adAccountId: 'act_2326156808125755', groupJid: '120363414711608259@g.us', groupName: 'AZA | Dra. Shirley Lobo' },
  { name: 'Pedro Paio', adAccountId: 'act_1141086538863896', groupJid: '120363409452157443@g.us', groupName: 'AZA | Dr. Pedro Paio' },
  { name: 'Dra. Juliana Mendes', adAccountId: 'act_1305601532955740', groupJid: '120363413635582460@g.us', groupName: 'AZA | Dra Juliana Mendes', crm: 'Rise Ops', crmEnvVar: 'RISE_JULIANA_MENDES_API_KEY' },
  { name: 'Dr. Renato Garcia', adAccountId: 'act_801234469380042', groupJid: '120363413757999205@g.us', groupName: 'AZA | Dr. Renato Garcia' },
  { name: 'Dra. Tayane Batistela', groupJid: '120363415189608180@g.us', groupName: 'AZA | Dra Tayane Batistela' },
  { name: 'Thiago Schreiber', groupJid: '120363427322502567@g.us', groupName: 'AZA | GMN | Thiago Schreiber' },
];

const AZA_OFFICIAL_RULES = [
  'REGRAS OFICIAIS AZA (SEMPRE RESPEITAR):',
  '- Whitelist: analisar e otimizar exclusivamente os 17 clientes oficiais.',
  '- Regra de Ouro: nunca decidir pausa ou escala usando apenas custo bruto por mensagem/lead da Meta; toda decisão passa pelo cruzamento com CRM/vendas reais e leitura de conversas.',
  '- Nunca aumentar o orçamento diário total da conta sem aprovação (escala é por remanejamento).',
  '- Trava de conjunto vazio: nunca pausar um anúncio se o conjunto ativo ficar com 0 anúncios ativos.',
  '- Memória: checar o histórico recente (/activities dos últimos 30 dias) antes de julgar um anúncio em maturação.',
  '- Jornada de Compra: separar Tratamento Capilar (ciclo curto 0 a 15 dias -> avaliar qualificação, não cobrar venda antes de 15 dias) de Transplante Capilar (ciclo longo 60 a 209 dias / mediana 24 dias -> não pausar por falta de venda nos primeiros 15 a 30 dias se houver leads qualificados).',
  '- Ranqueamento de criativos: 1) Vendas, 2) Comparecimentos, 3) Consultas Marcadas, 4) 0% Conversão.',
  '- Regra de atendimento/CRM: nunca mover lead que parou de responder para "Perdido" (Perdido é só clique errado ou sem interesse; sem resposta fica em Follow-up com 5 tentativas em 10 dias).',
  '- Padrão de escrita no WhatsApp: português simples, ZERO jargão técnico, ZERO siglas (NUNCA escrever CPL, CPLQ, SLA, TME, FDS, D+1, ROAS, CAC -> use "custo por mensagem", "custo por contato", "custo por venda", "tempo de resposta") e ZERO travessão longo (—).',
  '- Zero alucinação: citar apenas números, nomes, datas e valores reais dos dados recebidos.',
].join('\n');

const WHITELIST_AD_ACCOUNT_IDS = new Set(
  OFFICIAL_CLIENTS_WHITELIST.map((c) => c.adAccountId).filter((id): id is string => Boolean(id)),
);

function findWhitelistClient(query?: string) {
  if (!query) return undefined;
  const norm = normalize(query);
  return OFFICIAL_CLIENTS_WHITELIST.find(
    (c) =>
      normalize(c.name).includes(norm) ||
      normalize(c.groupName).includes(norm) ||
      (c.adAccountId && normalize(c.adAccountId) === norm) ||
      c.groupJid === query,
  );
}

async function planCommandWithGroq(
  userText: string,
  recentContext?: string,
  lastClientName?: string,
): Promise<PlannedAction> {
  const groqKey = (process.env.GROQ_API_KEY || '').trim();
  if (!groqKey) {
    return {
      action: 'chat_reply',
      requiresApproval: false,
      summary: 'Chave de IA ausente',
      replyText: 'Configure `GROQ_API_KEY` para eu interpretar comandos por áudio/texto.',
    };
  }

  const lessons = await getLessons(12);

  const whitelistSummary = OFFICIAL_CLIENTS_WHITELIST.map(
    (c) => `- ${c.name} | Meta: ${c.adAccountId || 'sem acesso'}${c.crm ? ` | CRM: ${c.crm}` : ''} | Grupo: ${c.groupJid}`,
  ).join('\n');

  const prompt = [
    'Você é o assistente executivo da agência AZA / ZapLaunch no grupo TESTE DE AUTOMACAO.',
    'Contexto do negócio: atendemos clínicas e médicos (17 clientes na Whitelist oficial abaixo) com tráfego pago (Meta Ads), atendimento/CRM (Kinbox / Rise Ops) e grupos de WhatsApp AZA.',
    'O gestor de tráfego / dono (Maximus / Ivaldo) envia pedidos por texto ou áudio transcrito para consultar contas, analisar resultados de campanhas, cobrar clientes ou executar ações.',
    AZA_OFFICIAL_RULES,
    `LIÇÕES APRENDIDAS (ERROS E ACERTOS ANTERIORES - NUNCA REPETIR ERROS):\n${lessons.map((l) => `- ${l}`).join('\n')}`,
    'Interprete o pedido do usuário e retorne APENAS JSON válido.',
    '',
    'Whitelist oficial de clientes (use exatamente esses IDs quando o usuário citar um cliente):',
    whitelistSummary,
    '',
    lastClientName
      ? `Cliente ativo na conversa atual do grupo: "${lastClientName}". Se o usuário fizer uma pergunta de continuação sem citar o nome (ex.: "cade o link dos criativos", "e os anúncios?", "quais campanhas?"), USE "${lastClientName}" automaticamente em groupNameMatch!`
      : '',
    'Ações disponíveis:',
    '1. "check_aza_groups" (requiresApproval: false) -> verificar quais grupos AZA estão sem resposta agora.',
    '2. "meta_list_accounts" (requiresApproval: false) -> listar contas de anúncio do Meta Ads da whitelist e status (ex: travadas/pagamento).',
    '3. "meta_analyze_account" (requiresApproval: false) -> analisar desempenho, gasto, leads/mensagens, vendas no CRM, qual criativo gerou vendas e campanhas de um cliente da whitelist em um período (USE SEMPRE que pedir análise, resultados, desempenho, vendas ou qual criativo vendeu, mesmo que também peça o link do criativo!). params: { accountId?: string, groupNameMatch?: string, datePreset?: "today" | "yesterday" | "last_7d" | "last_14d" | "last_30d" | "this_month", userContext?: string }.',
    '4. "meta_get_creative_links" (requiresApproval: false) -> buscar APENAS a lista de links dos criativos/anúncios quando o usuário NÃO pedir análise nem vendas (ex.: "cade o link dos criativos"). params: { accountId?: string, groupNameMatch?: string }.',
    '5. "meta_list_campaigns" (requiresApproval: false) -> listar apenas nomes/status/orçamento das campanhas de uma conta Meta Ads. params: { accountId?: string, groupNameMatch?: string }.',
    '6. "send_whatsapp_message" (requiresApproval: true) -> enviar mensagem em grupo/contato. params: { groupNameMatch?: string, to?: string, text: string, mentionAll?: boolean }.',
    '7. "create_followup" (requiresApproval: true) -> criar tarefa de cobrança/follow-up até responder. params: { contactName: string, groupNameMatch: string, topic: string, intervalMinutes?: number }.',
    '8. "meta_pause_campaign" (requiresApproval: true) -> pausar campanha Meta Ads. params: { campaignId: string, campaignName?: string }.',
    '9. "meta_activate_campaign" (requiresApproval: true) -> ativar campanha Meta Ads. params: { campaignId: string, campaignName?: string }.',
    '10. "meta_update_budget" (requiresApproval: true) -> alterar orçamento diário em centavos (ex: R$50 = 5000). params: { campaignId: string, campaignName?: string, dailyBudgetCents: number }.',
    '11. "chat_reply" (requiresApproval: false) -> responder dúvidas gerais. NÃO peça o nome do cliente se já houver um cliente ativo na conversa ou no contexto recente. params: {} e replyText.',
    '',
    'Formato JSON:',
    '{ "action": "...", "requiresApproval": boolean, "summary": "resumo curto em português da ação proposta", "replyText": "opcional para chat_reply", "params": { ... } }',
    '',
    recentContext ? `Contexto recente da conversa no grupo:\n${recentContext}\n` : '',
    `Pedido do usuário: "${userText}"`,
  ]
    .filter((l) => l !== '')
    .join('\n');

  let raw = '';
  const candidates = Array.from(
    new Set([
      ...(process.env.GROQ_MODEL ? [process.env.GROQ_MODEL.trim()] : []),
      'openai/gpt-oss-120b',
      'openai/gpt-oss-20b',
      'qwen/qwen3.8-27b',
    ]),
  );
  let lastErr = '';
  for (const groqModel of candidates) {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${groqKey}`,
      },
      body: JSON.stringify({
        model: groqModel,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.1,
        response_format: { type: 'json_object' },
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      raw = data.choices?.[0]?.message?.content || '';
      if (raw) break;
    } else {
      const errBody = await res.text().catch(() => '');
      lastErr = `Groq HTTP ${res.status} (${groqModel}): ${errBody.slice(0, 140)}`;
      if (res.status !== 404) {
        throw new Error(lastErr);
      }
    }
  }
  if (!raw && lastErr) {
    throw new Error(lastErr);
  }

  if (!raw) {
    throw new Error('Sem resposta da IA (Groq).');
  }
  return JSON.parse(raw) as PlannedAction;
}

async function executePlannedAction(plan: PlannedAction, instanceToken: string): Promise<string> {
  const evo = new EvolutionProvider();

  switch (plan.action) {
    case 'check_aza_groups': {
      const report = await analyzeAzaGroups();
      if (!report) return '❌ Nenhuma instância Evolution conectada.';
      if (report.pendingGroups.length === 0) {
        return `✅ Todos os ${report.totalAzaGroups} grupos AZA oficiais estão respondidos no momento.`;
      }
      const lines = report.pendingGroups.map(
        (g, idx) => `${idx + 1}. *${g.name}* (há ${g.waitingMinutes} min)\n   👤 ${g.senderName}: "${g.summary}"`,
      );
      return `📋 *Grupos AZA pendentes (${report.pendingGroups.length}/${report.totalAzaGroups}):*\n\n${lines.join('\n\n')}`;
    }

    case 'meta_list_accounts': {
      const res = await metaGraphGet<{
        data?: Array<{
          id: string;
          name?: string;
          account_status?: number;
          balance?: string;
          currency?: string;
        }>;
      }>('me/adaccounts?fields=id,name,account_status,balance,currency&limit=50');

      const accounts = (res.data || []).filter((a) => WHITELIST_AD_ACCOUNT_IDS.has(a.id));
      if (accounts.length === 0) return 'Nenhuma conta da Whitelist oficial encontrada no Meta Ads.';
      const lines = accounts.map((a) => {
        const client = OFFICIAL_CLIENTS_WHITELIST.find((c) => c.adAccountId === a.id);
        const bal = a.balance ? ` • Saldo: ${(Number(a.balance) / 100).toFixed(2)} ${a.currency || ''}` : '';
        return `• *${client?.name || a.name || a.id}* (\`${a.id}\`) — ${formatAccountStatus(a.account_status)}${bal}`;
      });
      return `*Contas Meta Ads (Whitelist · ${accounts.length}):*\n\n${lines.join('\n')}`;
    }

    case 'meta_analyze_account': {
      const matchedClient =
        findWhitelistClient(plan.params?.accountId) ||
        findWhitelistClient(plan.params?.groupNameMatch);
      let accountId = plan.params?.accountId?.trim() || matchedClient?.adAccountId;
      if (accountId && !accountId.startsWith('act_')) {
        accountId = matchedClient?.adAccountId || `act_${accountId}`;
      }
      if (!accountId) return '❌ Informe o cliente da Whitelist ou o ID da conta Meta Ads (`act_...`).';
      if (!WHITELIST_AD_ACCOUNT_IDS.has(accountId)) {
        return `❌ A conta \`${accountId}\` não está na sua Whitelist oficial.`;
      }
      const datePreset = plan.params?.datePreset || 'last_7d';
      const clientLabel = matchedClient?.name || accountId;
      await redis.set(`${LAST_CLIENT_KEY_PREFIX}${AUTOMATION_GROUP_JID}`, clientLabel, 'EX', 7200).catch(() => {});

      type InsightAction = { action_type?: string; value?: string };
      type InsightRow = {
        spend?: string;
        impressions?: string;
        clicks?: string;
        ctr?: string;
        cpc?: string;
        cpm?: string;
        reach?: string;
        actions?: InsightAction[];
      };

      const [accInfo, accInsights, campRes, adsRes, activitiesRes, crmSummary] = await Promise.all([
        metaGraphGet<{ id: string; name?: string; account_status?: number; balance?: string; currency?: string }>(
          `${accountId}?fields=id,name,account_status,balance,currency`,
        ).catch(() => null),
        metaGraphGet<{ data?: InsightRow[] }>(
          `${accountId}/insights?date_preset=${encodeURIComponent(datePreset)}&fields=spend,impressions,clicks,ctr,cpc,cpm,reach,actions`,
        ).catch(() => ({ data: [] })),
        metaGraphGet<{
          data?: Array<{
            id: string;
            name?: string;
            status?: string;
            daily_budget?: string;
            insights?: { data?: InsightRow[] };
          }>;
        }>(
          `${accountId}/campaigns?fields=id,name,status,daily_budget,insights.date_preset(${datePreset}){spend,impressions,clicks,ctr,cpc,actions}&limit=15`,
        ).catch(() => ({ data: [] })),
        metaGraphGet<{
          data?: Array<{
            id: string;
            name?: string;
            status?: string;
            adset_id?: string;
            creative?: {
              instagram_permalink_url?: string;
              effective_object_story_id?: string;
            };
            insights?: { data?: InsightRow[] };
          }>;
        }>(
          `${accountId}/ads?fields=id,name,status,adset_id,creative{instagram_permalink_url,effective_object_story_id},insights.date_preset(${datePreset}){spend,impressions,clicks,ctr,cpc,actions}&limit=25`,
        ).catch(() => ({ data: [] })),
        metaGraphGet<{
          data?: Array<{ event_type?: string; event_time?: string; object_name?: string }>;
        }>(`${accountId}/activities?fields=event_type,event_time,object_name&limit=15`).catch(() => ({ data: [] })),
        fetchCrmSummaryForClient(matchedClient?.crm, matchedClient?.crmEnvVar, datePreset).catch(() => null),
      ]);

      const extractLeads = (actions?: InsightAction[]) => {
        if (!actions?.length) return 0;
        const msg = actions.find((a) => a.action_type === 'onsite_conversion.messaging_conversation_started_7d');
        const lead = actions.find((a) => a.action_type === 'lead' || a.action_type === 'onsite_conversion.lead_grouped');
        return Number(msg?.value || lead?.value || 0);
      };

      const sum = accInsights.data?.[0];
      const totalSpend = Number(sum?.spend || 0);
      const totalLeads = extractLeads(sum?.actions);
      const costPerLead = totalLeads > 0 ? totalSpend / totalLeads : 0;

      const campaignsSummary = (campRes.data || [])
        .map((c) => {
          const ci = c.insights?.data?.[0];
          const sp = Number(ci?.spend || 0);
          const ld = extractLeads(ci?.actions);
          return {
            name: c.name || c.id,
            status: c.status || 'UNKNOWN',
            spend: sp,
            leads: ld,
            custoPorContato: ld > 0 ? +(sp / ld).toFixed(2) : null,
            taxaCliques: ci?.ctr ? `${Number(ci.ctr).toFixed(2)}%` : '-',
            clicks: Number(ci?.clicks || 0),
          };
        })
        .sort((a, b) => b.spend - a.spend)
        .slice(0, 8);

      const adUrlById = new Map<string, { name?: string; url?: string }>();
      for (const attr of crmSummary?.adAttributions || []) {
        if (attr.adId && attr.sourceUrl) {
          adUrlById.set(attr.adId, { url: attr.sourceUrl });
        }
      }

      const adsSummary = (adsRes.data || [])
        .map((ad) => {
          const ai = ad.insights?.data?.[0];
          const sp = Number(ai?.spend || 0);
          const ld = extractLeads(ai?.actions);
          const storyId = ad.creative?.effective_object_story_id;
          const fbUrl =
            storyId && storyId.includes('_') ? `https://www.facebook.com/${storyId.replace('_', '/posts/')}` : undefined;
          const creativeUrl = ad.creative?.instagram_permalink_url || adUrlById.get(ad.id)?.url || fbUrl;
          adUrlById.set(ad.id, { name: ad.name, url: creativeUrl });
          return {
            id: ad.id,
            name: ad.name || ad.id,
            status: ad.status || 'UNKNOWN',
            spend: sp,
            leads: ld,
            custoPorContato: ld > 0 ? +(sp / ld).toFixed(2) : null,
            creativeUrl,
          };
        })
        .filter((a) => a.spend > 0 || a.creativeUrl)
        .sort((a, b) => b.spend - a.spend)
        .slice(0, 10);

      if (crmSummary?.recentWonDeals?.length) {
        crmSummary.recentWonDeals = crmSummary.recentWonDeals.map((d) => {
          const match = d.adId ? adUrlById.get(d.adId) : undefined;
          return {
            ...d,
            ...(match?.name ? { adName: match.name } : {}),
            ...(match?.url ? { creativeUrl: match.url } : {}),
          };
        });
      }

      const hasCrmKey = Boolean(matchedClient?.crmEnvVar && (process.env[matchedClient.crmEnvVar] || '').trim());
      const lessons = await getLessons(12);

      const rawMetrics = {
        cliente: clientLabel,
        accountId,
        statusConta: formatAccountStatus(accInfo?.account_status),
        crmIntegrado: matchedClient?.crm || 'Sem CRM configurado',
        chaveCrmNoServidor: hasCrmKey,
        dadosReaisCrm: crmSummary,
        periodo: datePreset,
        perguntaExataDoUsuario: plan.params?.userQuestion || plan.params?.userContext || null,
        contextoInformadoPeloGestor: plan.params?.userContext || null,
        investimentoBRL: +totalSpend.toFixed(2),
        impressoes: Number(sum?.impressions || 0),
        cliques: Number(sum?.clicks || 0),
        taxaDeCliques: sum?.ctr ? `${Number(sum.ctr).toFixed(2)}%` : '-',
        custoPorCliqueBRL: sum?.cpc ? +Number(sum.cpc).toFixed(2) : 0,
        contatosOuMensagens: totalLeads,
        custoPorContatoBRL: totalLeads > 0 ? +costPerLead.toFixed(2) : null,
        principaisCampanhas: campaignsSummary,
        principaisAnuncios: adsSummary,
        alteracoesRecentes30Dias: (activitiesRes.data || []).slice(0, 8),
      };

      const groqKey = (process.env.GROQ_API_KEY || '').trim();
      if (groqKey) {
        const analysisPrompt = [
          'Você é um gestor de tráfego sênior da agência AZA analisando uma conta de clínica/médico.',
          AZA_OFFICIAL_RULES,
          `LIÇÕES APRENDIDAS (NUNCA REPETIR ERROS):\n${lessons.map((l) => `- ${l}`).join('\n')}`,
          'COMO RESPONDER (PENSE DE FORMA INTELIGENTE, NÃO ENGESSADA):',
          '- Responda PRIMEIRO e DIRETAMENTE à `perguntaExataDoUsuario` com os dados reais coletados (ex.: se perguntou qual criativo gerou vendas e o link, mostre logo as vendas reais do CRM em `dadosReaisCrm.recentWonDeals`, o nome/ID do anúncio e o `creativeUrl` / `sourceUrl`, e compare com o que o gestor disse).',
          '- Depois complemente de forma objetiva e curta (padrão WhatsApp: *negrito* único e _itálico_, zero siglas técnicas e zero travessão longo): resumo de investimento e contatos, destaque de campanhas/anúncios (Tratamento vs Transplante) e próximas ações práticas respeitando a Regra de Ouro.',
          `Dados reais coletados:\n${JSON.stringify(rawMetrics, null, 2)}`,
        ].join('\n\n');

        for (const groqModel of ['openai/gpt-oss-120b', 'openai/gpt-oss-20b']) {
          try {
            const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${groqKey}`,
              },
              body: JSON.stringify({
                model: groqModel,
                messages: [{ role: 'user', content: analysisPrompt }],
                temperature: 0.2,
              }),
            });
            if (r.ok) {
              const d = (await r.json()) as { choices?: Array<{ message?: { content?: string } }> };
              const text = d.choices?.[0]?.message?.content?.trim().replace(/—/g, '-');
              if (text) return `${text}`;
            }
          } catch {
            // fallback below
          }
        }
      }

      const campLines = campaignsSummary.map(
        (c) => `• *${c.name}* (${c.status}): R$ ${c.spend.toFixed(2)} | ${c.leads} contatos${c.custoPorContato ? ` (R$ ${c.custoPorContato}/contato)` : ''}`,
      );
      return [
        `*Análise Meta Ads - ${clientLabel}* (${datePreset})`,
        `Status: ${rawMetrics.statusConta}`,
        `💰 Investimento: *R$ ${rawMetrics.investimentoBRL.toFixed(2)}*`,
        `📩 Contatos/Mensagens: *${rawMetrics.contatosOuMensagens}*${rawMetrics.custoPorContatoBRL ? ` • Custo por contato: *R$ ${rawMetrics.custoPorContatoBRL.toFixed(2)}*` : ''}`,
        `🖱️ Cliques: ${rawMetrics.cliques} • Taxa de cliques: ${rawMetrics.taxaDeCliques} • Custo por clique: R$ ${rawMetrics.custoPorCliqueBRL.toFixed(2)}`,
        campLines.length ? `\n*Campanhas:*\n${campLines.join('\n')}` : '',
      ]
        .filter(Boolean)
        .join('\n');
    }

    case 'meta_get_creative_links': {
      const savedClient = await redis.get(`${LAST_CLIENT_KEY_PREFIX}${AUTOMATION_GROUP_JID}`).catch(() => null);
      const matchedClient =
        findWhitelistClient(plan.params?.accountId) ||
        findWhitelistClient(plan.params?.groupNameMatch) ||
        findWhitelistClient(savedClient || undefined);
      let accountId = plan.params?.accountId?.trim() || matchedClient?.adAccountId;
      if (accountId && !accountId.startsWith('act_')) {
        accountId = matchedClient?.adAccountId || `act_${accountId}`;
      }
      if (!accountId) return '❌ Informe o cliente da Whitelist ou o ID da conta Meta Ads (`act_...`).';
      if (!WHITELIST_AD_ACCOUNT_IDS.has(accountId)) {
        return `❌ A conta \`${accountId}\` não está na sua Whitelist oficial.`;
      }
      const clientLabel = matchedClient?.name || accountId;
      await redis.set(`${LAST_CLIENT_KEY_PREFIX}${AUTOMATION_GROUP_JID}`, clientLabel, 'EX', 7200).catch(() => {});

      const [adsRes, crmSummary] = await Promise.all([
        metaGraphGet<{
          data?: Array<{
            id: string;
            name?: string;
            status?: string;
            creative?: {
              id?: string;
              instagram_permalink_url?: string;
              effective_object_story_id?: string;
            };
          }>;
        }>(
          `${accountId}/ads?fields=id,name,status,creative{id,instagram_permalink_url,effective_object_story_id}&limit=20`,
        ).catch(() => ({ data: [] })),
        fetchCrmSummaryForClient(matchedClient?.crm, matchedClient?.crmEnvVar, 'last_7d').catch(() => null),
      ]);

      const crmUrlByAdId = new Map<string, { sourceUrl?: string; headline?: string; deals: number }>();
      for (const attr of crmSummary?.adAttributions || []) {
        crmUrlByAdId.set(attr.adId, {
          sourceUrl: attr.sourceUrl,
          headline: attr.headline,
          deals: attr.deals,
        });
      }

      const lines: string[] = [];
      for (const ad of adsRes.data || []) {
        const crmInfo = crmUrlByAdId.get(ad.id);
        const igUrl = ad.creative?.instagram_permalink_url;
        const storyId = ad.creative?.effective_object_story_id;
        const fbUrl = storyId && storyId.includes('_') ? `https://www.facebook.com/${storyId.replace('_', '/posts/')}` : undefined;
        const link = igUrl || crmInfo?.sourceUrl || fbUrl;
        if (!link && ad.status !== 'ACTIVE') continue;
        const dealsTag = crmInfo?.deals ? ` (${crmInfo.deals} contatos no CRM)` : '';
        lines.push(`• *${ad.name || ad.id}* [${ad.status || '?'}]${dealsTag}\n  ${link || 'Sem link público no Meta/CRM'}`);
      }

      if (lines.length === 0 && crmSummary?.adAttributions?.length) {
        for (const attr of crmSummary.adAttributions.slice(0, 8)) {
          if (attr.sourceUrl) {
            lines.push(`• Anúncio \`${attr.adId}\` (${attr.deals} contatos): ${attr.sourceUrl}`);
          }
        }
      }

      if (lines.length === 0) {
        return `Não encontrei links públicos de criativos para *${clientLabel}* no momento.`;
      }
      return `*Links dos criativos - ${clientLabel}:*\n\n${lines.slice(0, 12).join('\n\n')}`;
    }

    case 'meta_list_campaigns': {
      const matchedClient =
        findWhitelistClient(plan.params?.accountId) ||
        findWhitelistClient(plan.params?.groupNameMatch);
      let accountId = plan.params?.accountId?.trim() || matchedClient?.adAccountId;
      if (accountId && !accountId.startsWith('act_')) {
        accountId = matchedClient?.adAccountId || `act_${accountId}`;
      }
      if (!accountId) return '❌ Informe o cliente da Whitelist ou o ID da conta Meta Ads (`act_...`).';
      if (!WHITELIST_AD_ACCOUNT_IDS.has(accountId)) {
        return `❌ A conta \`${accountId}\` não está na sua Whitelist oficial.`;
      }
      const res = await metaGraphGet<{
        data?: Array<{ id: string; name?: string; status?: string; daily_budget?: string }>;
      }>(`${accountId}/campaigns?fields=id,name,status,daily_budget&limit=20`);

      const list = res.data || [];
      const clientLabel = matchedClient?.name || accountId;
      if (list.length === 0) return `Nenhuma campanha encontrada em *${clientLabel}* (\`${accountId}\`).`;
      const lines = list.map((c) => {
        const budget = c.daily_budget ? ` • R$ ${(Number(c.daily_budget) / 100).toFixed(2)}/dia` : '';
        return `• *${c.name}* (\`${c.id}\`) — ${c.status}${budget}`;
      });
      return `*Campanhas de ${clientLabel}:*\n\n${lines.join('\n')}`;
    }

    case 'send_whatsapp_message': {
      const text = plan.params?.text;
      if (!text) return '❌ Texto da mensagem não informado.';
      let to = plan.params?.to;
      let targetLabel = to || '';
      if (!to && plan.params?.groupNameMatch) {
        const wlClient = findWhitelistClient(plan.params.groupNameMatch);
        if (wlClient) {
          to = wlClient.groupJid;
          targetLabel = wlClient.groupName;
        } else {
          const groups = await listConnectedGroups();
          const normMatch = normalize(plan.params.groupNameMatch);
          const found = groups.find((g) => normalize(g.name).includes(normMatch));
          if (!found) {
            return `❌ Não encontrei nenhum grupo com "${plan.params.groupNameMatch}".`;
          }
          to = found.groupJid;
          targetLabel = found.name;
        }
      }
      if (!to) return '❌ Grupo ou número de destino não identificado.';

      await evo.sendText(instanceToken, { to, text });
      return `✅ Mensagem enviada para *${targetLabel || to}*:\n"${text}"`;
    }

    case 'create_followup': {
      const contactName = plan.params?.contactName || 'Cliente';
      const groupNameMatch = plan.params?.groupNameMatch || contactName;
      const topic = plan.params?.topic || 'pendência em aberto';
      const task = await createFollowupTask({
        contactName,
        groupNameMatch,
        topic,
        intervalMinutes: plan.params?.intervalMinutes || 150,
        firstFollowupMinutes: 60,
      });
      return `✅ Tarefa de follow-up criada para *${task.contactName}* no grupo *${task.resolvedGroupName || task.groupNameMatch}*.\nVou cobrar naturalmente e te avisar aqui na hora que responder!`;
    }

    case 'meta_pause_campaign': {
      const id = String(plan.params?.campaignId || '').trim();
      if (!/^\d+$/.test(id)) return '❌ ID inválido no Meta Ads. Busque os dados da conta antes para pegar o ID numérico.';
      await metaGraphPost(id, { status: 'PAUSED' });
      return `✅ Pausado no Meta Ads: *${plan.params?.campaignName || id}* (\`${id}\`).`;
    }

    case 'meta_activate_campaign': {
      const id = String(plan.params?.campaignId || '').trim();
      if (!/^\d+$/.test(id)) return '❌ ID inválido no Meta Ads. Busque os dados da conta antes para pegar o ID numérico.';
      await metaGraphPost(id, { status: 'ACTIVE' });
      return `✅ Ativado no Meta Ads: *${plan.params?.campaignName || id}* (\`${id}\`).`;
    }

    case 'meta_update_budget': {
      const id = String(plan.params?.campaignId || '').trim();
      const cents = Math.round(Number(plan.params?.dailyBudgetCents || 0));
      if (!/^\d+$/.test(id) || cents <= 0) {
        return '❌ ID numérico ou valor do orçamento diário inválido.';
      }

      // Try direct update first (works for CBO campaigns and direct AdSets)
      try {
        await metaGraphPost(id, { daily_budget: cents });
        return `✅ Orçamento diário de *${plan.params?.campaignName || id}* atualizado para *R$ ${(cents / 100).toFixed(2)}*.`;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        // If campaign uses ABO (budget at AdSet level), Meta returns Invalid parameter on campaign POST
        if (!msg.toLowerCase().includes('invalid parameter')) {
          throw err;
        }
      }

      const adsetsRes = await metaGraphGet<{
        data?: Array<{ id: string; name?: string; status?: string; daily_budget?: string }>;
      }>(`${id}/adsets?fields=id,name,status,daily_budget&limit=25`).catch(() => ({ data: [] }));

      const allAdsets = adsetsRes.data || [];
      const activeAdsets = allAdsets.filter((a) => a.status === 'ACTIVE');
      const targets = activeAdsets.length > 0 ? activeAdsets : allAdsets;

      if (targets.length === 0) {
        throw new Error('Orçamento não pôde ser alterado na campanha (sem conjuntos de anúncios encontrados).');
      }

      const totalCurrent = targets.reduce((acc, a) => acc + Number(a.daily_budget || 0), 0);
      const updatedNames: string[] = [];

      for (let i = 0; i < targets.length; i++) {
        const adset = targets[i];
        const share =
          totalCurrent > 0
            ? Math.round((Number(adset.daily_budget || 0) / totalCurrent) * cents)
            : Math.round(cents / targets.length);
        const adsetCents = Math.max(100, share);
        await metaGraphPost(adset.id, { daily_budget: adsetCents });
        updatedNames.push(`• *${adset.name || adset.id}*: R$ ${(adsetCents / 100).toFixed(2)}/dia`);
      }

      return [
        `✅ Orçamento atualizado nos conjuntos de *${plan.params?.campaignName || id}* (campanha com orçamento por conjunto):`,
        ...updatedNames,
      ].join('\n');
    }

    default:
      return plan.replyText || 'Não entendi exatamente a ação. Pode repetir com mais detalhes?';
  }
}

async function runAgentTurn(input: {
  userText: string;
  recentContext?: string;
  lastClientName?: string;
  replyToken: string;
  groupJid: string;
  hasAudio: boolean;
}): Promise<{ kind: 'final'; text: string } | { kind: 'proposal'; plan: PlannedAction }> {
  const groqKey = (process.env.GROQ_API_KEY || '').trim();
  if (!groqKey) {
    const plan = await planCommandWithGroq(input.userText, input.recentContext, input.lastClientName);
    plan.params = { ...plan.params, userQuestion: input.userText };
    if (plan.requiresApproval) return { kind: 'proposal', plan };
    const text = await executePlannedAction(plan, input.replyToken);
    return { kind: 'final', text };
  }

  const lessons = await getLessons(6);
  const whitelistSummary = OFFICIAL_CLIENTS_WHITELIST.map(
    (c) => `- ${c.name} | ${c.adAccountId || 'sem Meta'}${c.crm ? ` | ${c.crm}` : ''}`,
  ).join('\n');

  const systemPrompt = [
    'Você é o assistente executivo sênior da agência AZA / ZapLaunch no grupo TESTE DE AUTOMACAO.',
    'Você TEM AUTONOMIA PARA PENSAR E COMBINAR FERRAMENTAS livremente para responder qualquer pedido do gestor (Maximus / Ivaldo), sem respostas engessadas.',
    'Contexto do negócio: atendemos clínicas e médicos (17 clientes na Whitelist oficial abaixo) com tráfego pago (Meta Ads), CRM (Kinbox / Rise Ops) e grupos de WhatsApp AZA.',
    AZA_OFFICIAL_RULES,
    `LIÇÕES APRENDIDAS (NUNCA REPETIR ERROS):\n${lessons.map((l) => `- ${l}`).join('\n')}`,
    `Whitelist oficial de clientes:\n${whitelistSummary}`,
    input.lastClientName
      ? `Cliente ativo na conversa atual: "${input.lastClientName}". Se o usuário fizer pergunta sem citar cliente, considere esse cliente.`
      : '',
    'Regras de uso das ferramentas:',
    '- Para perguntas/investigações (Meta Ads, CRM, conversas, grupos WhatsApp), chame as ferramentas necessárias antes de responder. Nunca chute ou invente dados.',
    '- Para ações que enviam mensagens ou alteram campanhas/orçamento, use sempre as ferramentas `propose_*` para pedir aprovação (`SIM`/`NÃO`).',
    '- Escreva a resposta final em português simples para WhatsApp (*negrito* único e _itálico_), ZERO siglas técnicas (nunca CPL, CTR, CPC, SLA, TME, CAC, ROAS), ZERO travessão longo (—) e ZERO emoji de robô.',
  ]
    .filter(Boolean)
    .join('\n\n');

  const tools = [
    {
      type: 'function',
      function: {
        name: 'get_aza_groups_status',
        description: 'Verifica quais dos 17 grupos AZA oficiais no WhatsApp estão aguardando resposta agora.',
        parameters: { type: 'object', properties: {} },
      },
    },
    {
      type: 'function',
      function: {
        name: 'read_whatsapp_group_messages',
        description: 'Lê as mensagens recentes de qualquer grupo WhatsApp conectado (ex.: grupo AZA de um cliente).',
        parameters: {
          type: 'object',
          properties: {
            groupNameMatch: { type: 'string', description: 'Nome do cliente ou grupo (ex: Sara Renata, NovoFio Jundiaí)' },
            limit: { type: 'number', description: 'Quantidade de mensagens (padrão 15, máx 30)' },
          },
          required: ['groupNameMatch'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'meta_list_accounts',
        description: 'Lista todas as contas Meta Ads da Whitelist com status (ativa/travada/pagamento) e saldo.',
        parameters: { type: 'object', properties: {} },
      },
    },
    {
      type: 'function',
      function: {
        name: 'meta_get_account_data',
        description: 'Busca dados completos de uma conta Meta Ads da Whitelist: status, investimento, contatos/mensagens, campanhas, anúncios com links públicos (creativeUrl) e alterações dos últimos 30 dias (/activities).',
        parameters: {
          type: 'object',
          properties: {
            clientOrAccountId: { type: 'string', description: 'Nome do cliente da Whitelist ou act_...' },
            datePreset: {
              type: 'string',
              enum: ['today', 'yesterday', 'last_7d', 'last_14d', 'last_30d', 'this_month'],
            },
          },
          required: ['clientOrAccountId'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'crm_get_summary',
        description: 'Busca dados reais do CRM (Kinbox ou Rise Ops) de um cliente da Whitelist: negócios no período, etapas do funil, vendas fechadas em R$ e atribuição por adId/sourceUrl.',
        parameters: {
          type: 'object',
          properties: {
            clientName: { type: 'string', description: 'Nome do cliente da Whitelist' },
            datePreset: {
              type: 'string',
              enum: ['today', 'yesterday', 'last_7d', 'last_14d', 'last_30d', 'this_month'],
            },
          },
          required: ['clientName'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'crm_read_conversations',
        description: 'Lê conversas reais recentes no CRM (Kinbox) de um cliente para auditar atendimento, qualificação dos leads e objeções.',
        parameters: {
          type: 'object',
          properties: {
            clientName: { type: 'string', description: 'Nome do cliente da Whitelist' },
            limit: { type: 'number', description: 'Quantidade de conversas (padrão 6, máx 8)' },
          },
          required: ['clientName'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'crm_find_lead_journey',
        description: 'Busca a jornada completa de um lead específico pelo nome no CRM (Kinbox): negócio, etapa, valor, anúncio de origem e todas as mensagens trocadas.',
        parameters: {
          type: 'object',
          properties: {
            clientName: { type: 'string', description: 'Nome do cliente da Whitelist (ex: NovoFio Jundiaí)' },
            leadName: { type: 'string', description: 'Nome completo ou parcial do lead (ex: Luis Fabiano Mendonça)' },
          },
          required: ['clientName', 'leadName'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'propose_send_whatsapp_message',
        description: 'Propõe enviar uma mensagem no WhatsApp (sempre pede aprovação SIM/NÃO antes de enviar).',
        parameters: {
          type: 'object',
          properties: {
            groupNameMatch: { type: 'string' },
            to: { type: 'string' },
            text: { type: 'string' },
            mentionAll: { type: 'boolean' },
            summary: { type: 'string' },
          },
          required: ['text', 'summary'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'propose_create_followup',
        description: 'Propõe criar uma tarefa de cobrança/follow-up até responder (pede aprovação SIM/NÃO).',
        parameters: {
          type: 'object',
          properties: {
            contactName: { type: 'string' },
            groupNameMatch: { type: 'string' },
            topic: { type: 'string' },
            intervalMinutes: { type: 'number' },
            summary: { type: 'string' },
          },
          required: ['contactName', 'groupNameMatch', 'topic', 'summary'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'propose_meta_pause_campaign',
        description: 'Propõe pausar uma campanha, conjunto (adset) ou anúncio (ad) no Meta Ads pelo ID numérico (sempre busque o ID numérico em meta_get_account_data antes; pede aprovação SIM/NÃO).',
        parameters: {
          type: 'object',
          properties: {
            campaignId: { type: 'string', description: 'ID numérico da campanha, conjunto ou anúncio no Meta Ads' },
            campaignName: { type: 'string' },
            summary: { type: 'string' },
          },
          required: ['campaignId', 'summary'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'propose_meta_activate_campaign',
        description: 'Propõe ativar uma campanha, conjunto (adset) ou anúncio (ad) no Meta Ads pelo ID numérico (pede aprovação SIM/NÃO).',
        parameters: {
          type: 'object',
          properties: {
            campaignId: { type: 'string', description: 'ID numérico da campanha, conjunto ou anúncio no Meta Ads' },
            campaignName: { type: 'string' },
            summary: { type: 'string' },
          },
          required: ['campaignId', 'summary'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'propose_meta_update_budget',
        description: 'Propõe alterar o orçamento diário de uma campanha ou conjunto (adset) no Meta Ads em centavos pelo ID numérico (pede aprovação SIM/NÃO).',
        parameters: {
          type: 'object',
          properties: {
            campaignId: { type: 'string', description: 'ID numérico da campanha ou conjunto (adset)' },
            campaignName: { type: 'string' },
            dailyBudgetCents: { type: 'number' },
            summary: { type: 'string' },
          },
          required: ['campaignId', 'dailyBudgetCents', 'summary'],
        },
      },
    },
  ];

  type ChatMessage = {
    role: 'system' | 'user' | 'assistant' | 'tool';
    content?: string | null;
    tool_call_id?: string;
    name?: string;
    tool_calls?: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }>;
  };

  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt },
    ...(input.recentContext
      ? [{ role: 'user' as const, content: `Contexto recente da conversa no grupo:\n${input.recentContext}` }]
      : []),
    { role: 'user', content: input.userText },
  ];

  let sentAck = false;
  const models = Array.from(
    new Set([
      ...(process.env.GROQ_MODEL ? [process.env.GROQ_MODEL.trim()] : []),
      'openai/gpt-oss-120b',
      'openai/gpt-oss-20b',
      'qwen/qwen3.8-27b',
    ]),
  );

  const compactMessages = (maxTotalChars: number) => {
    const total = messages.reduce((sum, m) => sum + (m.content ? m.content.length : 0), 0);
    if (total <= maxTotalChars) return;
    const toolIndices = messages
      .map((m, idx) => (m.role === 'tool' && m.content ? idx : -1))
      .filter((idx) => idx >= 0);
    if (toolIndices.length === 0) return;
    const perToolMax = Math.max(700, Math.floor((maxTotalChars * 0.55) / toolIndices.length));
    for (const idx of toolIndices) {
      const c = messages[idx].content || '';
      if (c.length > perToolMax) {
        messages[idx].content = `${c.slice(0, perToolMax)}...[resumido]`;
      }
    }
  };

  for (let step = 0; step < 7; step++) {
    let assistantMsg: ChatMessage | null = null;
    let lastErr = '';
    compactMessages(13000);

    for (let attempt = 0; attempt < 2 && !assistantMsg; attempt++) {
      if (attempt > 0) {
        await new Promise((r) => setTimeout(r, 4500));
      }
      for (const model of models) {
        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${groqKey}`,
          },
          body: JSON.stringify({
            model,
            messages,
            tools,
            tool_choice: 'auto',
            temperature: 0.2,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            choices?: Array<{ message?: ChatMessage }>;
          };
          assistantMsg = data.choices?.[0]?.message || null;
          if (assistantMsg) break;
        } else {
          const errBody = await res.text().catch(() => '');
          lastErr = `Groq HTTP ${res.status} (${model}): ${errBody.slice(0, 140)}`;
          if (res.status === 413) {
            compactMessages(7000);
            continue;
          }
          const isToolValidation =
            res.status === 400 &&
            (errBody.includes('Tool call validation') || errBody.includes('tool_use_failed'));
          if (res.status !== 404 && res.status !== 429 && !isToolValidation) {
            throw new Error(lastErr);
          }
        }
      }
    }

    if (!assistantMsg) {
      throw new Error(lastErr || 'Sem resposta da IA.');
    }

    messages.push(assistantMsg);

    const toolCalls = assistantMsg.tool_calls;
    if (!toolCalls || toolCalls.length === 0) {
      const clean = (assistantMsg.content || 'Não consegui formular uma resposta.')
        .trim()
        .replace(/—/g, '-')
        .replace(/\*\*([^*]+)\*\*/g, '*$1*')
        .replace(/^🤖\s*/, '');
      return { kind: 'final', text: clean };
    }

    for (const tc of toolCalls) {
      const fnName = tc.function.name;
      let args: Record<string, unknown> = {};
      try {
        args = tc.function.arguments ? (JSON.parse(tc.function.arguments) as Record<string, unknown>) : {};
      } catch {
        args = {};
      }

      if (fnName.startsWith('propose_')) {
        const actionMap: Record<string, PlannedAction['action']> = {
          propose_send_whatsapp_message: 'send_whatsapp_message',
          propose_create_followup: 'create_followup',
          propose_meta_pause_campaign: 'meta_pause_campaign',
          propose_meta_activate_campaign: 'meta_activate_campaign',
          propose_meta_update_budget: 'meta_update_budget',
        };
        const mappedAction = actionMap[fnName];
        if (mappedAction) {
          const isMetaAction = mappedAction.startsWith('meta_');
          const cid = String(args.campaignId || '').trim();
          if (isMetaAction && !/^\d+$/.test(cid)) {
            messages.push({
              role: 'tool',
              tool_call_id: tc.id,
              name: fnName,
              content: JSON.stringify({
                error: `campaignId "${cid}" não é um ID numérico válido do Meta Ads. Chame meta_get_account_data antes para obter o ID numérico exato da campanha, conjunto ou anúncio.`,
              }),
            });
            continue;
          }
          return {
            kind: 'proposal',
            plan: {
              action: mappedAction,
              requiresApproval: true,
              summary: String(args.summary || 'Executar ação solicitada'),
              params: args as PlannedAction['params'],
            },
          };
        }
      }

      if (!sentAck) {
        sentAck = true;
        await replyInGroup(input.replyToken, input.groupJid, 'Vou verificar isso agora, só um instante...');
      }

      let toolOutput: unknown = null;
      try {
        if (fnName === 'get_aza_groups_status') {
          toolOutput = await analyzeAzaGroups();
        } else if (fnName === 'read_whatsapp_group_messages') {
          const query = String(args.groupNameMatch || '');
          const wl = findWhitelistClient(query);
          let jid = wl?.groupJid;
          let gName = wl?.groupName || query;
          if (!jid) {
            const groups = await listConnectedGroups();
            const found = groups.find((g) => normalize(g.name).includes(normalize(query)));
            jid = found?.groupJid;
            gName = found?.name || query;
          }
          if (!jid) {
            toolOutput = { error: `Grupo "${query}" não encontrado.` };
          } else {
            const evo = new EvolutionProvider();
            const msgs = await evo.fetchGroupMessages(input.replyToken, jid, Math.min(Number(args.limit || 15), 30));
            toolOutput = {
              groupName: gName,
              groupJid: jid,
              messages: msgs.map((m) => ({
                sender: m.pushName || m.participant || (m.fromMe ? 'Equipe' : 'Cliente'),
                fromMe: m.fromMe,
                text: m.text,
                timestamp: m.timestamp,
              })),
            };
          }
        } else if (fnName === 'meta_list_accounts') {
          const res = await metaGraphGet<{
            data?: Array<{ id: string; name?: string; account_status?: number; balance?: string; currency?: string }>;
          }>('me/adaccounts?fields=id,name,account_status,balance,currency&limit=50');
          toolOutput = (res.data || [])
            .filter((a) => WHITELIST_AD_ACCOUNT_IDS.has(a.id))
            .map((a) => {
              const wl = OFFICIAL_CLIENTS_WHITELIST.find((c) => c.adAccountId === a.id);
              return {
                cliente: wl?.name || a.name,
                accountId: a.id,
                status: formatAccountStatus(a.account_status),
                saldo: a.balance ? `${(Number(a.balance) / 100).toFixed(2)} ${a.currency || ''}` : null,
              };
            });
        } else if (fnName === 'meta_get_account_data') {
          const query = String(args.clientOrAccountId || '');
          const wl = findWhitelistClient(query);
          let accountId = wl?.adAccountId || (query.startsWith('act_') ? query : `act_${query}`);
          if (!WHITELIST_AD_ACCOUNT_IDS.has(accountId)) {
            toolOutput = { error: `Cliente/conta "${query}" não encontrada na Whitelist oficial.` };
          } else {
            const clientLabel = wl?.name || accountId;
            await redis.set(`${LAST_CLIENT_KEY_PREFIX}${input.groupJid}`, clientLabel, 'EX', 7200).catch(() => {});
            const datePreset = String(args.datePreset || 'last_7d');
            type InsightAction = { action_type?: string; value?: string };
            type InsightRow = { spend?: string; impressions?: string; clicks?: string; ctr?: string; cpc?: string; actions?: InsightAction[] };
            const extractLeads = (actions?: InsightAction[]) => {
              if (!actions?.length) return 0;
              const msg = actions.find((a) => a.action_type === 'onsite_conversion.messaging_conversation_started_7d');
              const lead = actions.find((a) => a.action_type === 'lead' || a.action_type === 'onsite_conversion.lead_grouped');
              return Number(msg?.value || lead?.value || 0);
            };
            const [accInfo, accInsights, campRes, adsetsRes, adsRes, actRes] = await Promise.all([
              metaGraphGet<{ id: string; name?: string; account_status?: number; balance?: string }>(
                `${accountId}?fields=id,name,account_status,balance`,
              ).catch(() => null),
              metaGraphGet<{ data?: InsightRow[] }>(
                `${accountId}/insights?date_preset=${encodeURIComponent(datePreset)}&fields=spend,impressions,clicks,ctr,cpc,actions`,
              ).catch(() => ({ data: [] })),
              metaGraphGet<{ data?: Array<{ id: string; name?: string; status?: string; daily_budget?: string; insights?: { data?: InsightRow[] } }> }>(
                `${accountId}/campaigns?fields=id,name,status,daily_budget,insights.date_preset(${datePreset}){spend,impressions,clicks,ctr,cpc,actions}&limit=25`,
              ).catch(() => ({ data: [] })),
              metaGraphGet<{ data?: Array<{ id: string; name?: string; status?: string; daily_budget?: string; campaign_id?: string }> }>(
                `${accountId}/adsets?fields=id,name,status,daily_budget,campaign_id&limit=30`,
              ).catch(() => ({ data: [] })),
              metaGraphGet<{ data?: Array<{ id: string; name?: string; status?: string; creative?: { instagram_permalink_url?: string; effective_object_story_id?: string }; insights?: { data?: InsightRow[] } }> }>(
                `${accountId}/ads?fields=id,name,status,creative{instagram_permalink_url,effective_object_story_id},insights.date_preset(${datePreset}){spend,impressions,clicks,ctr,cpc,actions}&limit=25`,
              ).catch(() => ({ data: [] })),
              metaGraphGet<{ data?: Array<{ event_type?: string; event_time?: string; object_name?: string }> }>(
                `${accountId}/activities?fields=event_type,event_time,object_name&limit=15`,
              ).catch(() => ({ data: [] })),
            ]);
            const sum = accInsights.data?.[0];
            const totalSpend = Number(sum?.spend || 0);
            const totalLeads = extractLeads(sum?.actions);
            toolOutput = {
              cliente: clientLabel,
              accountId,
              statusConta: formatAccountStatus(accInfo?.account_status),
              periodo: datePreset,
              investimentoBRL: +totalSpend.toFixed(2),
              contatosOuMensagens: totalLeads,
              custoPorContatoBRL: totalLeads > 0 ? +(totalSpend / totalLeads).toFixed(2) : null,
              cliques: Number(sum?.clicks || 0),
              taxaDeCliques: sum?.ctr ? `${Number(sum.ctr).toFixed(2)}%` : '-',
              campanhas: (campRes.data || [])
                .map((c) => {
                  const ci = c.insights?.data?.[0];
                  const sp = Number(ci?.spend || 0);
                  const ld = extractLeads(ci?.actions);
                  return {
                    id: c.id,
                    name: c.name,
                    status: c.status,
                    orcamentoDiarioBRL: c.daily_budget ? +(Number(c.daily_budget) / 100).toFixed(2) : null,
                    spend: sp,
                    leads: ld,
                    custoPorContato: ld > 0 ? +(sp / ld).toFixed(2) : null,
                  };
                })
                .sort((a, b) => b.spend - a.spend)
                .slice(0, 20),
              conjuntos: (adsetsRes.data || []).slice(0, 25).map((a) => ({
                id: a.id,
                campaignId: a.campaign_id,
                name: a.name,
                status: a.status,
                orcamentoDiarioBRL: a.daily_budget ? +(Number(a.daily_budget) / 100).toFixed(2) : null,
              })),
              anuncios: (adsRes.data || [])
                .map((ad) => {
                  const ai = ad.insights?.data?.[0];
                  const sp = Number(ai?.spend || 0);
                  const ld = extractLeads(ai?.actions);
                  const storyId = ad.creative?.effective_object_story_id;
                  const fbUrl =
                    storyId && storyId.includes('_') ? `https://www.facebook.com/${storyId.replace('_', '/posts/')}` : undefined;
                  return {
                    id: ad.id,
                    name: ad.name,
                    status: ad.status,
                    spend: sp,
                    leads: ld,
                    custoPorContato: ld > 0 ? +(sp / ld).toFixed(2) : null,
                    creativeUrl: ad.creative?.instagram_permalink_url || fbUrl || null,
                  };
                })
                .filter((a) => a.spend > 0 || a.creativeUrl)
                .sort((a, b) => b.spend - a.spend)
                .slice(0, 8),
              alteracoes30Dias: (actRes.data || []).slice(0, 5),
            };
          }
        } else if (fnName === 'crm_get_summary') {
          const wl = findWhitelistClient(String(args.clientName || ''));
          if (!wl) {
            toolOutput = { error: `Cliente "${args.clientName}" não encontrado na Whitelist.` };
          } else {
            await redis.set(`${LAST_CLIENT_KEY_PREFIX}${input.groupJid}`, wl.name, 'EX', 7200).catch(() => {});
            const crm = await fetchCrmSummaryForClient(wl.crm, wl.crmEnvVar, String(args.datePreset || 'last_7d'));
            toolOutput = crm || { connected: false, crm: wl.crm || 'Sem CRM', info: 'Chave do CRM não configurada no servidor.' };
          }
        } else if (fnName === 'crm_read_conversations') {
          const wl = findWhitelistClient(String(args.clientName || ''));
          if (!wl) {
            toolOutput = { error: `Cliente "${args.clientName}" não encontrado na Whitelist.` };
          } else {
            await redis.set(`${LAST_CLIENT_KEY_PREFIX}${input.groupJid}`, wl.name, 'EX', 7200).catch(() => {});
            toolOutput = await fetchCrmConversationsForClient(wl.crm, wl.crmEnvVar, Number(args.limit || 6));
          }
        } else if (fnName === 'crm_find_lead_journey') {
          const wl = findWhitelistClient(String(args.clientName || ''));
          if (!wl) {
            toolOutput = { error: `Cliente "${args.clientName}" não encontrado na Whitelist.` };
          } else {
            await redis.set(`${LAST_CLIENT_KEY_PREFIX}${input.groupJid}`, wl.name, 'EX', 7200).catch(() => {});
            toolOutput = await fetchKinboxLeadJourney(wl.crm, wl.crmEnvVar, String(args.leadName || ''));
          }
        } else {
          toolOutput = { error: `Ferramenta desconhecida: ${fnName}` };
        }
      } catch (err) {
        toolOutput = { error: err instanceof Error ? err.message : String(err) };
      }

      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        name: fnName,
        content: JSON.stringify(toolOutput).slice(0, 2800),
      });
    }
  }

  for (const model of models) {
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${groqKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            ...messages,
            {
              role: 'user',
              content: 'Com base nos dados já coletados acima, responda de forma direta e objetiva agora.',
            },
          ],
          temperature: 0.2,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { choices?: Array<{ message?: ChatMessage }> };
        const txt = data.choices?.[0]?.message?.content?.trim();
        if (txt) {
          return {
            kind: 'final',
            text: txt.replace(/—/g, '-').replace(/\*\*([^*]+)\*\*/g, '*$1*').replace(/^🤖\s*/, ''),
          };
        }
      }
    } catch {
      // try next model
    }
  }

  return { kind: 'final', text: 'Não consegui concluir o raciocínio a tempo. Pode reformular ou dividir o pedido?' };
}

export async function handleAutomationGroupCommand(input: {
  instanceToken: string;
  replyInstanceToken?: string;
  groupJid: string;
  messageId: string;
  fromMe: boolean;
  text: string;
  hasAudio: boolean;
  recentContext?: string;
}): Promise<boolean> {
  const { instanceToken, replyInstanceToken, groupJid, messageId, fromMe, text, hasAudio, recentContext } = input;
  if (groupJid !== AUTOMATION_GROUP_JID) return false;

  let replyToken = replyInstanceToken;
  if (!replyToken) {
    const maximusInst = await prisma.instance
      .findFirst({
        where: {
          status: 'connected',
          provider: 'evolution',
          name: { contains: 'maximus', mode: 'insensitive' },
        },
        select: { apiToken: true },
      })
      .catch(() => null);
    replyToken = maximusInst?.apiToken || instanceToken;
  }

  const trimmed = text.trim();
  if (trimmed && BOT_PREFIXES.some((p) => trimmed.startsWith(p))) {
    return false;
  }

  if (messageId) {
    const seenKey = `${SEEN_KEY_PREFIX}${messageId}`;
    const acquired = await redis.set(seenKey, '1', 'EX', 86400, 'NX');
    if (!acquired) return false;
  }

  let commandText = trimmed;
  let effectiveHasAudio = hasAudio;
  if (hasAudio && messageId) {
    const evo = new EvolutionProvider();
    const media = await evo.getMediaBase64(instanceToken, {
      id: messageId,
      remoteJid: groupJid,
      fromMe,
    });
    if (!media) {
      await replyInGroup(replyToken, groupJid, '❌ Não consegui baixar o áudio da Evolution API.');
      return true;
    }
    const transcript = await transcribeAudioWithGroq(media.base64, media.mimeType);
    if (!transcript) {
      await replyInGroup(
        replyToken,
        groupJid,
        '❌ Não consegui transcrever o áudio no Groq.',
      );
      return true;
    }
    commandText = transcript;
  }

  if (!commandText) return false;

  const pendingKey = `${PENDING_KEY_PREFIX}${groupJid}`;
  let normCmd = normalize(commandText);

  if (
    !effectiveHasAudio &&
    /^(me responde|responde|responda)( aqui| isso| esse audio| o audio| meu audio| o ultimo audio| meu ultimo audio)?$/i.test(
      normCmd,
    )
  ) {
    const evo = new EvolutionProvider();
    const recentMsgs = await evo.fetchGroupMessages(instanceToken, groupJid, 15).catch(() => []);
    const lastAudio = recentMsgs.find((m) => m.hasAudio && m.id);
    if (!lastAudio) {
      await replyInGroup(replyToken, groupJid, '❌ Não encontrei nenhum áudio recente neste grupo para responder.');
      return true;
    }
    const media = await evo.getMediaBase64(instanceToken, {
      id: lastAudio.id,
      remoteJid: groupJid,
      fromMe: lastAudio.fromMe,
    });
    if (!media) {
      await replyInGroup(replyToken, groupJid, '❌ Não consegui baixar o último áudio do grupo.');
      return true;
    }
    const transcript = await transcribeAudioWithGroq(media.base64, media.mimeType);
    if (!transcript) {
      await replyInGroup(replyToken, groupJid, '❌ Não consegui transcrever o último áudio no Groq.');
      return true;
    }
    commandText = transcript;
    normCmd = normalize(commandText);
    effectiveHasAudio = true;
  }

  const pendingRaw = await redis.get(pendingKey);
  if (pendingRaw) {
    const cleanReply = normCmd.replace(/[.,!?;:]+/g, ' ').replace(/\s+/g, ' ').trim();
    const isApprove = /^(sim|aprovo|aprovado|pode executar|sim pode executar|pode fazer|pode mandar|autorizo|confirmo|confirma|confirmado|executa|ok|vai|manda)$/i.test(
      cleanReply,
    );
    const isCancel = /^(nao|não|cancela|cancelar|abortar|para)$/i.test(cleanReply);

    if (isApprove) {
      await redis.del(pendingKey);
      const pendingPlan = JSON.parse(pendingRaw) as PlannedAction;
      try {
        const resultMsg = await executePlannedAction(pendingPlan, replyToken);
        await replyInGroup(replyToken, groupJid, resultMsg);
      } catch (err) {
        await replyInGroup(
          replyToken,
          groupJid,
          `❌ Erro ao executar: ${err instanceof Error ? err.message : 'erro desconhecido'}`,
        );
      }
      return true;
    }

    if (isCancel) {
      await redis.del(pendingKey);
      await replyInGroup(replyToken, groupJid, '❌ Ação cancelada.');
      return true;
    }
  }

  if (/\b(errou|errado|faltou|nao foi isso|não foi isso|esqueceu)\b/i.test(normCmd)) {
    await recordLesson('ERRO', `Feedback do gestor: "${commandText}"`);
  } else if (/\b(acertou|perfeito|isso mesmo|mandou bem|show de bola)\b/i.test(normCmd)) {
    await recordLesson('ACERTO', `Feedback positivo do gestor: "${commandText}"`);
  }

  try {
    const [lastClientName, historyWindow] = await Promise.all([
      redis.get(`${LAST_CLIENT_KEY_PREFIX}${groupJid}`).catch(() => null),
      getGroupHistory(groupJid, 10),
    ]);
    await appendGroupHistory(groupJid, 'Gestor', commandText);
    const outcome = await runAgentTurn({
      userText: commandText,
      recentContext: historyWindow || recentContext,
      lastClientName: lastClientName || undefined,
      replyToken,
      groupJid,
      hasAudio: effectiveHasAudio,
    });

    if (outcome.kind === 'final') {
      const prefix = effectiveHasAudio ? `🎙️ _"${commandText}"_\n\n` : '';
      await replyInGroup(replyToken, groupJid, `${prefix}${outcome.text}`);
      return true;
    }

    await redis.set(pendingKey, JSON.stringify(outcome.plan), 'EX', 60 * 10);
    const proposal = [
      effectiveHasAudio ? `🎙️ _"${commandText}"_` : null,
      `*Entendi seu pedido:* ${outcome.plan.summary}`,
      '',
      'Responda *SIM* para aprovar e executar, ou *NÃO* para cancelar.',
    ]
      .filter(Boolean)
      .join('\n');

    await replyInGroup(replyToken, groupJid, proposal);
    return true;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'erro inesperado';
    await recordLesson('ERRO', `Falha ao processar "${commandText.slice(0, 80)}": ${errMsg}`);
    await replyInGroup(
      replyToken,
      groupJid,
      `❌ Não consegui processar o comando: ${errMsg}`,
    );
    return true;
  }
}

export async function debugAutomationGroup() {
  const instances = await prisma.instance.findMany({
    where: { status: 'connected', provider: 'evolution' },
    orderBy: { lastSeenAt: 'desc' },
  });

  const perInstance: Array<{
    instanceName: string;
    messageCount: number;
    latestMessages: Array<{ id: string; fromMe: boolean; hasAudio?: boolean; text: string; timestamp: number }>;
  }> = [];

  for (const inst of instances) {
    const provider = getProvider(inst.provider);
    if (!(provider instanceof EvolutionProvider)) continue;
    const msgs = await provider.fetchGroupMessages(inst.apiToken, AUTOMATION_GROUP_JID, 5).catch(() => []);
    perInstance.push({
      instanceName: inst.name,
      messageCount: msgs.length,
      latestMessages: msgs.map((m) => ({
        id: m.id,
        fromMe: m.fromMe,
        hasAudio: m.hasAudio,
        text: m.text.slice(0, 80),
        timestamp: m.timestamp,
      })),
    });
  }

  const groqKey = (process.env.GROQ_API_KEY || '').trim();

  let audioProbe: unknown = null;
  const firstInst = instances[0];
  const latestAudio = perInstance[0]?.latestMessages.find((m) => m.hasAudio);
  if (firstInst && latestAudio) {
    const provider = getProvider(firstInst.provider);
    if (provider instanceof EvolutionProvider) {
      const media = await provider.getMediaBase64(firstInst.apiToken, {
        id: latestAudio.id,
        remoteJid: AUTOMATION_GROUP_JID,
        fromMe: latestAudio.fromMe,
      });
      if (media && groqKey) {
        const transcript = await transcribeAudioWithGroq(media.base64, media.mimeType);
        audioProbe = {
          mimeType: media.mimeType,
          base64Length: media.base64.length,
          ok: Boolean(transcript),
          transcriptSnippet: transcript ? transcript.slice(0, 200) : null,
        };
      } else {
        audioProbe = { mediaFound: Boolean(media) };
      }
    }
  }

  let groqProbe: unknown = null;
  if (groqKey) {
    try {
      const r = await fetch('https://api.groq.com/openai/v1/models', {
        headers: { Authorization: `Bearer ${groqKey}` },
      });
      const text = await r.text();
      if (r.ok) {
        const parsed = JSON.parse(text) as { data?: Array<{ id?: string }> };
        groqProbe = {
          status: r.status,
          ok: true,
          models: (parsed.data || []).map((m) => m.id).filter(Boolean).slice(0, 20),
        };
      } else {
        groqProbe = { status: r.status, ok: false, snippet: text.slice(0, 220) };
      }
    } catch (err) {
      groqProbe = { error: err instanceof Error ? err.message : String(err) };
    }
  }

  const kinboxJundiaiKey = (process.env.KINBOX_JUNDIAI_API_KEY || '').trim();
  const kinboxJundiaiProbe = kinboxJundiaiKey
    ? await fetchCrmSummaryForClient('Kinbox', 'KINBOX_JUNDIAI_API_KEY', 'last_7d').catch((err) => ({
        error: err instanceof Error ? err.message : String(err),
      }))
    : null;

  return {
    hasGroqKey: Boolean(groqKey),
    groqKeyPrefix: groqKey ? `${groqKey.slice(0, 6)}...` : null,
    hasMetaToken: Boolean((process.env.META_ACCESS_TOKEN || '').trim()),
    hasKinboxJundiaiKey: Boolean(kinboxJundiaiKey),
    nowSec: Math.floor(Date.now() / 1000),
    groqProbe,
    kinboxJundiaiProbe,
    audioProbe,
    perInstance,
  };
}

export async function pollAutomationGroupCommands(forceLatest = false): Promise<{
  checked: number;
  processed: number;
}> {
  const instances = await prisma.instance.findMany({
    where: { status: 'connected', provider: 'evolution' },
    orderBy: { lastSeenAt: 'desc' },
  });
  if (instances.length === 0) return { checked: 0, processed: 0 };

  const sortedInstances = [...instances].sort((a, b) => {
    const aIsIvaldo = a.phoneNumber?.includes('67996307507') || normalize(a.name).includes('ivaldo') ? 0 : 1;
    const bIsIvaldo = b.phoneNumber?.includes('67996307507') || normalize(b.name).includes('ivaldo') ? 0 : 1;
    return aIsIvaldo - bIsIvaldo;
  });

  const nowSec = Math.floor(Date.now() / 1000);
  let checked = 0;
  let processed = 0;

  for (const inst of sortedInstances) {
    const provider = getProvider(inst.provider);
    if (!(provider instanceof EvolutionProvider)) continue;

    const messages = await provider
      .fetchGroupMessages(inst.apiToken, AUTOMATION_GROUP_JID, 12)
      .catch(() => []);

    if (messages.length === 0) continue;
    checked = messages.length;

    // Process oldest-to-newest among recent messages (last 30 min if forceLatest, else 10 min)
    const maxAge = forceLatest ? 1800 : 600;
    const recent = messages
      .filter((m) => m.id && m.timestamp > 0 && nowSec - m.timestamp <= maxAge)
      .reverse();

    const targets = forceLatest && recent.length > 0 ? [recent[recent.length - 1]] : recent;

    for (const msg of targets) {
      if (BOT_PREFIXES.some((p) => msg.text.startsWith(p))) continue;
      if (msg.text) {
        const isBotText = await redis.get(`${BOT_TEXT_KEY_PREFIX}${botTextHash(msg.text)}`).catch(() => null);
        if (isBotText) continue;
      }
      if (forceLatest) {
        await redis.del(`${SEEN_KEY_PREFIX}${msg.id}`);
      } else {
        const already = await redis.get(`${SEEN_KEY_PREFIX}${msg.id}`);
        if (already) continue;
      }

      const maximusInst = sortedInstances.find((i) => normalize(i.name).includes('maximus'));
      const otherInst = sortedInstances.find((i) => i.id !== inst.id);
      const replyInstanceToken = maximusInst?.apiToken || (msg.fromMe && otherInst ? otherInst.apiToken : inst.apiToken);
      const recentContext = messages
        .filter((m) => m.id !== msg.id && m.text)
        .slice(0, 4)
        .reverse()
        .map((m) => `- ${m.text.slice(0, 260)}`)
        .join('\n');

      const handled = await handleAutomationGroupCommand({
        instanceToken: inst.apiToken,
        replyInstanceToken,
        groupJid: AUTOMATION_GROUP_JID,
        messageId: msg.id,
        fromMe: msg.fromMe,
        text: msg.hasAudio ? '' : msg.text,
        hasAudio: Boolean(msg.hasAudio),
        recentContext,
      });
      if (handled) processed++;
    }
    break;
  }

  return { checked, processed };
}

