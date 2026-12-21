import { prisma } from '../../lib/prisma.js';
import { redis } from '../../lib/redis.js';
import { EvolutionProvider } from '../../providers/evolution.provider.js';
import { getProvider } from '../../providers/provider.factory.js';
import { analyzeAzaGroups, transcribeAudioWithGemini } from './aza-monitor.service.js';
import { createFollowupTask, listConnectedGroups } from './followup-tasks.service.js';

export const AUTOMATION_GROUP_JID = '120363432179772537@g.us';

const PENDING_KEY_PREFIX = 'group_cmd:pending:';
const SEEN_KEY_PREFIX = 'group_cmd:seen:';
const BOT_PREFIXES = ['🤖', '📋', '🚨', '✅', '❌', '🎙️'];

interface PlannedAction {
  action:
    | 'check_aza_groups'
    | 'meta_list_accounts'
    | 'meta_list_campaigns'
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
  };
}

function normalize(val: string): string {
  return val
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

async function replyInGroup(instanceToken: string, groupJid: string, text: string) {
  const evo = new EvolutionProvider();
  await evo.sendText(instanceToken, { to: groupJid, text, delayMs: 800 });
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
  const data = (await res.json()) as T & { error?: { message?: string } };
  if (!res.ok) {
    throw new Error(data?.error?.message || `Meta Graph API HTTP ${res.status}`);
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
}> = [
  { name: 'Dr. Felipe Damasceno', adAccountId: 'act_1745632113272961', groupJid: '120363426963128726@g.us', groupName: 'AZA | Dr. Felipe Damasceno' },
  { name: 'Novofio Porto Velho (Dra. Fernanda)', adAccountId: 'act_1812757179257553', groupJid: '120363425629034868@g.us', groupName: 'AZA | Novofio Porto Velho - RO' },
  { name: 'Dr. Caio Molina (CA02)', adAccountId: 'act_908929291802207', groupJid: '120363403980849742@g.us', groupName: 'AZA | Dr. Caio Molina' },
  { name: 'Sara Renata', adAccountId: 'act_1247226555431361', groupJid: '120363422145867060@g.us', groupName: 'AZA | Sara Renata' },
  { name: 'Dr. Pedro Rezende', adAccountId: 'act_2151874942086070', groupJid: '120363432530505814@g.us', groupName: 'AZA | Dr. Pedro Rezende' },
  { name: 'Clínica Capilar HF', adAccountId: 'act_1225980805592086', groupJid: '120363425997577996@g.us', groupName: 'AZA | Clínica Capilar HF' },
  { name: 'Clínica Dalla Costa', adAccountId: 'act_4524082064582741', groupJid: '120363424815475007@g.us', groupName: 'AZA | Clínica Dalla Costa' },
  { name: 'Elton Gonçalo', adAccountId: 'act_1524062912811672', groupJid: '120363429054420426@g.us', groupName: 'AZA | Dr. Elton Gonçalo' },
  { name: 'Novofio Jundiaí', adAccountId: 'act_1392762541748603', groupJid: '120363410609678764@g.us', groupName: 'AZA | novofio Jundiaí' },
  { name: 'Novofio Salvador', adAccountId: 'act_1216186619822994', groupJid: '120363411249065639@g.us', groupName: 'AZA | novofio Salvador | Dr. Wesley Silva' },
  { name: 'Dra. Giovanna Akl', adAccountId: 'act_2123479681876585', groupJid: '120363429195958092@g.us', groupName: 'AZA | Giovanna Akl' },
  { name: 'Shirley Lobo', adAccountId: 'act_2326156808125755', groupJid: '120363414711608259@g.us', groupName: 'AZA | Dra. Shirley Lobo' },
  { name: 'Pedro Paio', adAccountId: 'act_1141086538863896', groupJid: '120363409452157443@g.us', groupName: 'AZA | Dr. Pedro Paio' },
  { name: 'Dra. Juliana Mendes', adAccountId: 'act_1305601532955740', groupJid: '120363413635582460@g.us', groupName: 'AZA | Dra Juliana Mendes' },
  { name: 'Dr. Renato Garcia', adAccountId: 'act_801234469380042', groupJid: '120363413757999205@g.us', groupName: 'AZA | Dr. Renato Garcia' },
  { name: 'Dra. Tayane Batistela', groupJid: '120363415189608180@g.us', groupName: 'AZA | Dra Tayane Batistela' },
  { name: 'Thiago Schreiber', groupJid: '120363427322502567@g.us', groupName: 'AZA | GMN | Thiago Schreiber' },
];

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

async function planCommandWithGemini(userText: string): Promise<PlannedAction> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const groqKey = (process.env.GROQ_API_KEY || '').trim();
  if (!apiKey && !groqKey) {
    return {
      action: 'chat_reply',
      requiresApproval: false,
      summary: 'Chave de IA ausente',
      replyText: '🤖 Configure `GEMINI_API_KEY` ou `GROQ_API_KEY` para eu interpretar comandos por áudio/texto.',
    };
  }

  const whitelistSummary = OFFICIAL_CLIENTS_WHITELIST.map(
    (c) => `- ${c.name} | Meta: ${c.adAccountId || 'sem acesso'} | Grupo: ${c.groupJid}`,
  ).join('\n');

  const prompt = [
    'Você é o assistente executivo de automação (WhatsApp + Meta Ads) no grupo TESTE DE AUTOMACAO.',
    'Interprete o pedido do usuário (pode ter vindo de transcrição de áudio) e retorne APENAS JSON válido.',
    '',
    'Whitelist oficial de clientes (use exatamente esses IDs quando o usuário citar um cliente):',
    whitelistSummary,
    '',
    'Ações disponíveis:',
    '1. "check_aza_groups" (requiresApproval: false) -> verificar quais grupos AZA estão sem resposta agora.',
    '2. "meta_list_accounts" (requiresApproval: false) -> listar contas de anúncio do Meta Ads da whitelist e status (ex: travadas/pagamento).',
    '3. "meta_list_campaigns" (requiresApproval: false) -> listar campanhas de uma conta Meta Ads. params: { accountId?: string, groupNameMatch?: string }.',
    '4. "send_whatsapp_message" (requiresApproval: true) -> enviar mensagem em grupo/contato. params: { groupNameMatch?: string, to?: string, text: string, mentionAll?: boolean }.',
    '5. "create_followup" (requiresApproval: true) -> criar tarefa de cobrança/follow-up até responder. params: { contactName: string, groupNameMatch: string, topic: string, intervalMinutes?: number }.',
    '6. "meta_pause_campaign" (requiresApproval: true) -> pausar campanha Meta Ads. params: { campaignId: string, campaignName?: string }.',
    '7. "meta_activate_campaign" (requiresApproval: true) -> ativar campanha Meta Ads. params: { campaignId: string, campaignName?: string }.',
    '8. "meta_update_budget" (requiresApproval: true) -> alterar orçamento diário em centavos (ex: R$50 = 5000). params: { campaignId: string, campaignName?: string, dailyBudgetCents: number }.',
    '9. "chat_reply" (requiresApproval: false) -> responder dúvidas ou pedir esclarecimento se faltar ID/informação. params: {} e replyText.',
    '',
    'Formato JSON:',
    '{ "action": "...", "requiresApproval": boolean, "summary": "resumo curto em português da ação proposta", "replyText": "opcional para chat_reply", "params": { ... } }',
    '',
    `Pedido do usuário: "${userText}"`,
  ].join('\n');

  let raw = '';
  if (apiKey) {
    try {
      const model = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.1,
              responseMimeType: 'application/json',
            },
          }),
        },
      );
      if (res.ok) {
        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        raw = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
      }
    } catch {
      raw = '';
    }
  }

  if (!raw && groqKey) {
    const candidates = Array.from(
      new Set([
        ...(process.env.GROQ_MODEL ? [process.env.GROQ_MODEL.trim()] : []),
        'llama-3.3-70b-versatile',
        'llama-3.1-8b-instant',
        'openai/gpt-oss-20b',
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
  }

  if (!raw) {
    throw new Error('Sem resposta da IA (Gemini/Groq).');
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
      if (accounts.length === 0) return '🤖 Nenhuma conta da Whitelist oficial encontrada no Meta Ads.';
      const lines = accounts.map((a) => {
        const client = OFFICIAL_CLIENTS_WHITELIST.find((c) => c.adAccountId === a.id);
        const bal = a.balance ? ` • Saldo: ${(Number(a.balance) / 100).toFixed(2)} ${a.currency || ''}` : '';
        return `• *${client?.name || a.name || a.id}* (\`${a.id}\`) — ${formatAccountStatus(a.account_status)}${bal}`;
      });
      return `🤖 *Contas Meta Ads (Whitelist · ${accounts.length}):*\n\n${lines.join('\n')}`;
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
      if (list.length === 0) return `🤖 Nenhuma campanha encontrada em *${clientLabel}* (\`${accountId}\`).`;
      const lines = list.map((c) => {
        const budget = c.daily_budget ? ` • R$ ${(Number(c.daily_budget) / 100).toFixed(2)}/dia` : '';
        return `• *${c.name}* (\`${c.id}\`) — ${c.status}${budget}`;
      });
      return `🤖 *Campanhas de ${clientLabel}:*\n\n${lines.join('\n')}`;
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

      let mentions: string | string[] | undefined;
      if (plan.params?.mentionAll && to.endsWith('@g.us')) {
        const participants = await evo.getGroupParticipants(instanceToken, to).catch(() => []);
        mentions = participants.length > 0 ? participants : 'all';
      }

      await evo.sendText(instanceToken, { to, text, mentions });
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
      const id = plan.params?.campaignId;
      if (!id) return '❌ ID da campanha não informado.';
      await metaGraphPost(id, { status: 'PAUSED' });
      return `✅ Campanha *${plan.params?.campaignName || id}* pausada no Meta Ads.`;
    }

    case 'meta_activate_campaign': {
      const id = plan.params?.campaignId;
      if (!id) return '❌ ID da campanha não informado.';
      await metaGraphPost(id, { status: 'ACTIVE' });
      return `✅ Campanha *${plan.params?.campaignName || id}* ativada no Meta Ads.`;
    }

    case 'meta_update_budget': {
      const id = plan.params?.campaignId;
      const cents = plan.params?.dailyBudgetCents;
      if (!id || !cents) return '❌ ID da campanha ou valor do orçamento ausente.';
      await metaGraphPost(id, { daily_budget: Math.round(cents) });
      return `✅ Orçamento diário de *${plan.params?.campaignName || id}* atualizado para *R$ ${(cents / 100).toFixed(2)}*.`;
    }

    default:
      return plan.replyText || '🤖 Não entendi exatamente a ação. Pode repetir com mais detalhes?';
  }
}

export async function handleAutomationGroupCommand(input: {
  instanceToken: string;
  groupJid: string;
  messageId: string;
  fromMe: boolean;
  text: string;
  hasAudio: boolean;
}): Promise<boolean> {
  const { instanceToken, groupJid, messageId, fromMe, text, hasAudio } = input;
  if (groupJid !== AUTOMATION_GROUP_JID) return false;

  const trimmed = text.trim();
  if (trimmed && BOT_PREFIXES.some((p) => trimmed.startsWith(p))) {
    return false;
  }

  if (messageId) {
    const seenKey = `${SEEN_KEY_PREFIX}${messageId}`;
    const alreadySeen = await redis.get(seenKey);
    if (alreadySeen) return false;
    await redis.set(seenKey, '1', 'EX', 60 * 10);
  }

  let commandText = trimmed;
  if (hasAudio && messageId) {
    const evo = new EvolutionProvider();
    const media = await evo.getMediaBase64(instanceToken, {
      id: messageId,
      remoteJid: groupJid,
      fromMe,
    });
    if (!media) {
      await replyInGroup(instanceToken, groupJid, '❌ Não consegui baixar o áudio da Evolution API.');
      return true;
    }
    const transcript = await transcribeAudioWithGemini(media.base64, media.mimeType);
    if (!transcript) {
      await replyInGroup(
        instanceToken,
        groupJid,
        '❌ Não consegui transcrever o áudio no Gemini (verifique GEMINI_API_KEY).',
      );
      return true;
    }
    commandText = transcript;
  }

  if (!commandText) return false;

  const pendingKey = `${PENDING_KEY_PREFIX}${groupJid}`;
  const normCmd = normalize(commandText);

  const pendingRaw = await redis.get(pendingKey);
  if (pendingRaw) {
    const isApprove = /^(sim|aprovo|aprovado|pode executar|pode mandar|confirmo|confirmado|ok|vai|manda)$/i.test(
      normCmd,
    );
    const isCancel = /^(nao|não|cancela|cancelar|abortar|para)$/i.test(normCmd);

    if (isApprove) {
      await redis.del(pendingKey);
      const pendingPlan = JSON.parse(pendingRaw) as PlannedAction;
      try {
        const resultMsg = await executePlannedAction(pendingPlan, instanceToken);
        await replyInGroup(instanceToken, groupJid, resultMsg);
      } catch (err) {
        await replyInGroup(
          instanceToken,
          groupJid,
          `❌ Erro ao executar: ${err instanceof Error ? err.message : 'erro desconhecido'}`,
        );
      }
      return true;
    }

    if (isCancel) {
      await redis.del(pendingKey);
      await replyInGroup(instanceToken, groupJid, '❌ Ação cancelada.');
      return true;
    }
  }

  try {
    const plan = await planCommandWithGemini(commandText);

    if (!plan.requiresApproval) {
      const resultMsg = await executePlannedAction(plan, instanceToken);
      const prefix = hasAudio ? `🎙️ _"${commandText}"_\n\n` : '';
      await replyInGroup(instanceToken, groupJid, `${prefix}${resultMsg}`);
      return true;
    }

    await redis.set(pendingKey, JSON.stringify(plan), 'EX', 60 * 10);
    const proposal = [
      hasAudio ? `🎙️ _"${commandText}"_` : null,
      `🤖 *Entendi seu pedido:* ${plan.summary}`,
      '',
      'Responda *SIM* para aprovar e executar, ou *NÃO* para cancelar.',
    ]
      .filter(Boolean)
      .join('\n');

    await replyInGroup(instanceToken, groupJid, proposal);
    return true;
  } catch (err) {
    await replyInGroup(
      instanceToken,
      groupJid,
      `❌ Não consegui processar o comando: ${err instanceof Error ? err.message : 'erro inesperado'}`,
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

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const model = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
  let geminiProbe: unknown = null;
  if (apiKey) {
    try {
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents: [{ parts: [{ text: 'ok' }] }] }),
        },
      );
      const bodyText = await r.text();
      geminiProbe = { status: r.status, ok: r.ok, snippet: bodyText.slice(0, 220) };
    } catch (err) {
      geminiProbe = { error: err instanceof Error ? err.message : String(err) };
    }
  }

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
      if (media && apiKey) {
        const r = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    { inlineData: { mimeType: media.mimeType, data: media.base64 } },
                    { text: 'Transcreva este áudio em português.' },
                  ],
                },
              ],
            }),
          },
        );
        const bodyText = await r.text();
        audioProbe = {
          mimeType: media.mimeType,
          base64Length: media.base64.length,
          status: r.status,
          ok: r.ok,
          snippet: bodyText.slice(0, 300),
        };
      } else {
        audioProbe = { mediaFound: Boolean(media) };
      }
    }
  }

  const groqKey = (process.env.GROQ_API_KEY || '').trim();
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

  return {
    hasGeminiKey: Boolean(apiKey),
    geminiKeyPrefix: apiKey ? `${apiKey.slice(0, 6)}...` : null,
    geminiModel: model,
    hasGroqKey: Boolean(groqKey),
    groqKeyPrefix: groqKey ? `${groqKey.slice(0, 6)}...` : null,
    hasMetaToken: Boolean((process.env.META_ACCESS_TOKEN || '').trim()),
    nowSec: Math.floor(Date.now() / 1000),
    geminiProbe,
    groqProbe,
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

  const nowSec = Math.floor(Date.now() / 1000);
  let checked = 0;
  let processed = 0;

  for (const inst of instances) {
    const provider = getProvider(inst.provider);
    if (!(provider instanceof EvolutionProvider)) continue;

    const messages = await provider
      .fetchGroupMessages(inst.apiToken, AUTOMATION_GROUP_JID, 5)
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
      if (forceLatest) {
        await redis.del(`${SEEN_KEY_PREFIX}${msg.id}`);
      } else {
        const already = await redis.get(`${SEEN_KEY_PREFIX}${msg.id}`);
        if (already) continue;
      }

      const handled = await handleAutomationGroupCommand({
        instanceToken: inst.apiToken,
        groupJid: AUTOMATION_GROUP_JID,
        messageId: msg.id,
        fromMe: msg.fromMe,
        text: msg.hasAudio ? '' : msg.text,
        hasAudio: Boolean(msg.hasAudio),
      });
      if (handled) processed++;
    }
    break;
  }

  return { checked, processed };
}

