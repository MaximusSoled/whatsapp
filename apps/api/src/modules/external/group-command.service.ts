import { redis } from '../../lib/redis.js';
import { EvolutionProvider } from '../../providers/evolution.provider.js';
import { analyzeAzaGroups, transcribeAudioWithGemini } from './aza-monitor.service.js';
import { createFollowupTask, listConnectedGroups } from './followup-tasks.service.js';

export const AUTOMATION_GROUP_JID = '120363432179772537@g.us';

const PENDING_KEY_PREFIX = 'group_cmd:pending:';
const SEEN_KEY_PREFIX = 'group_cmd:seen:';
const BOT_PREFIXES = ['🤖', '📋', '🚨', '✅', '❌'];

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

async function planCommandWithGemini(userText: string): Promise<PlannedAction> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return {
      action: 'chat_reply',
      requiresApproval: false,
      summary: 'GEMINI_API_KEY ausente',
      replyText: '🤖 Configure a `GEMINI_API_KEY` para eu interpretar comandos por áudio/texto.',
    };
  }

  const prompt = [
    'Você é o assistente executivo de automação (WhatsApp + Meta Ads) no grupo TESTE DE AUTOMACAO.',
    'Interprete o pedido do usuário (pode ter vindo de transcrição de áudio) e retorne APENAS JSON válido.',
    '',
    'Ações disponíveis:',
    '1. "check_aza_groups" (requiresApproval: false) -> verificar quais grupos AZA estão sem resposta agora.',
    '2. "meta_list_accounts" (requiresApproval: false) -> listar contas de anúncio do Meta Ads e status (ex: travadas/pagamento).',
    '3. "meta_list_campaigns" (requiresApproval: false) -> listar campanhas de uma conta Meta Ads. params: { accountId?: string }.',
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

  if (!res.ok) {
    throw new Error(`Gemini HTTP ${res.status}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const raw = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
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
      }>('me/adaccounts?fields=id,name,account_status,balance,currency&limit=25');

      const accounts = res.data || [];
      if (accounts.length === 0) return '🤖 Nenhuma conta Meta Ads encontrada.';
      const lines = accounts.map((a) => {
        const bal = a.balance ? ` • Saldo: ${(Number(a.balance) / 100).toFixed(2)} ${a.currency || ''}` : '';
        return `• *${a.name || a.id}* (\`${a.id}\`) — ${formatAccountStatus(a.account_status)}${bal}`;
      });
      return `🤖 *Contas Meta Ads (${accounts.length}):*\n\n${lines.join('\n')}`;
    }

    case 'meta_list_campaigns': {
      let accountId = plan.params?.accountId?.trim();
      if (!accountId) {
        const accRes = await metaGraphGet<{ data?: Array<{ id: string; name?: string }> }>(
          'me/adaccounts?fields=id,name&limit=5',
        );
        accountId = accRes.data?.[0]?.id;
      }
      if (!accountId) return '❌ Informe o ID da conta Meta Ads (`act_...`).';
      const normalizedAcc = accountId.startsWith('act_') ? accountId : `act_${accountId}`;
      const res = await metaGraphGet<{
        data?: Array<{ id: string; name?: string; status?: string; daily_budget?: string }>;
      }>(`${normalizedAcc}/campaigns?fields=id,name,status,daily_budget&limit=20`);

      const list = res.data || [];
      if (list.length === 0) return `🤖 Nenhuma campanha encontrada em \`${normalizedAcc}\`.`;
      const lines = list.map((c) => {
        const budget = c.daily_budget ? ` • R$ ${(Number(c.daily_budget) / 100).toFixed(2)}/dia` : '';
        return `• *${c.name}* (\`${c.id}\`) — ${c.status}${budget}`;
      });
      return `🤖 *Campanhas em ${normalizedAcc}:*\n\n${lines.join('\n')}`;
    }

    case 'send_whatsapp_message': {
      const text = plan.params?.text;
      if (!text) return '❌ Texto da mensagem não informado.';
      let to = plan.params?.to;
      let targetLabel = to || '';
      if (!to && plan.params?.groupNameMatch) {
        const groups = await listConnectedGroups();
        const normMatch = normalize(plan.params.groupNameMatch);
        const found = groups.find((g) => normalize(g.name).includes(normMatch));
        if (!found) {
          return `❌ Não encontrei nenhum grupo com "${plan.params.groupNameMatch}".`;
        }
        to = found.groupJid;
        targetLabel = found.name;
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
    if (media) {
      const transcript = await transcribeAudioWithGemini(media.base64, media.mimeType);
      if (transcript) {
        commandText = transcript;
      }
    }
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
