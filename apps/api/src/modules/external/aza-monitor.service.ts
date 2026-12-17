import { prisma } from '../../lib/prisma.js';
import { redis } from '../../lib/redis.js';
import { EvolutionProvider } from '../../providers/evolution.provider.js';
import { getProvider } from '../../providers/provider.factory.js';

export interface GroupMessageItem {
  id: string;
  fromMe: boolean;
  pushName?: string;
  participant?: string;
  text: string;
  hasAudio?: boolean;
  timestamp: number;
}

export interface AzaPendingGroup {
  groupJid: string;
  name: string;
  waitingMinutes: number;
  lastMessageId: string;
  senderName: string;
  lastMessageText: string;
  needsReply: boolean;
  urgent: boolean;
  summary: string;
  classifiedBy: 'gemini' | 'heuristic';
}

export interface AzaMonitorReport {
  checkedAt: string;
  businessHours: boolean;
  instanceId: string;
  instanceName: string;
  alertGroupJid: string | null;
  alertGroupName: string | null;
  totalAzaGroups: number;
  pendingGroups: AzaPendingGroup[];
}

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

export function isBusinessHoursBrazil(now = new Date()): boolean {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo',
    weekday: 'short',
    hour: 'numeric',
    minute: 'numeric',
    hour12: false,
  }).formatToParts(now);

  const weekday = parts.find((p) => p.type === 'weekday')?.value || '';
  const hour = Number(parts.find((p) => p.type === 'hour')?.value || '0');
  const isWeekday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].includes(weekday);
  return isWeekday && hour >= 8 && hour < 18;
}

function classifyWithHeuristic(messages: GroupMessageItem[]): {
  needsReply: boolean;
  urgent: boolean;
  summary: string;
} {
  const lastText = messages[0]?.text || '';
  const norm = normalizeText(lastText).trim();

  const nonActionable =
    /^(OK+|BLZ|BELEZA|OBRIGAD[OA]!*\s*|VALEU!*\s*|SHOW!*\s*|TOP!*\s*|PERFEITO!*\s*|COMBINADO!*\s*|FECHADO!*\s*|AMEM|BOA|BOM DIA|BOA TARDE|BOA NOITE|👍+|👏+|🙏+|✅+|🤝+)$/i;

  if (nonActionable.test(norm) && !norm.includes('?')) {
    return {
      needsReply: false,
      urgent: false,
      summary: 'Agradecimento ou confirmação simples',
    };
  }

  const urgentRegex =
    /(URGENTE|URGENCIA|SOCORRO|EMERGENCIA|CAIU|FORA DO AR|ERRO|BUG|TRAVADO|BLOQUEAD|NAO CONSIGO|NAO FUNCIONA|PAROU|PIX|PAGAMENTO|BOLETO|FATURA|HOJE|AGORA|IMEDIAT)/i;

  const urgent = urgentRegex.test(norm);
  return {
    needsReply: true,
    urgent,
    summary: lastText.slice(0, 120),
  };
}

async function classifyWithGemini(
  groupName: string,
  messages: GroupMessageItem[],
): Promise<{ needsReply: boolean; urgent: boolean; summary: string } | null> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;

  const transcript = messages
    .slice(0, 6)
    .reverse()
    .map((m) => `${m.fromMe ? 'Equipe' : m.pushName || 'Cliente'}: ${m.text}`)
    .join('\n');

  const prompt = [
    `Você analisa um grupo de suporte/atendimento no WhatsApp chamado "${groupName}".`,
    'A última mensagem foi enviada pelo Cliente (não pela Equipe).',
    'Responda APENAS um JSON válido no formato: {"needsReply": boolean, "urgent": boolean, "summary": string}',
    '- needsReply = false APENAS se for despedida, agradecimento final ("obrigado", "valeu", "ok", "👍") sem dúvida ou pendência.',
    '- urgent = true se houver erro/sistema fora, bloqueio, pagamento/Pix travado, reclamação grave ou pedido explícito de urgência.',
    '- summary = resumo curto em português (máx 100 caracteres) do que o cliente precisa.',
    '',
    'Últimas mensagens:',
    transcript,
  ].join('\n');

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

    if (!res.ok) return null;
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) return null;

    const parsed = JSON.parse(rawText) as {
      needsReply?: boolean;
      urgent?: boolean;
      summary?: string;
    };
    if (typeof parsed.needsReply !== 'boolean') return null;

    return {
      needsReply: parsed.needsReply,
      urgent: Boolean(parsed.urgent),
      summary: String(parsed.summary || '').slice(0, 120) || messages[0].text.slice(0, 120),
    };
  } catch {
    return null;
  }
}

async function transcribeAudioWithGemini(base64: string, mimeType: string): Promise<string | null> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;

  try {
    const model = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  inlineData: {
                    mimeType: mimeType || 'audio/ogg',
                    data: base64,
                  },
                },
                {
                  text: 'Transcreva fielmente este áudio do WhatsApp em português. Responda apenas com a transcrição, sem comentários.',
                },
              ],
            },
          ],
          generationConfig: { temperature: 0.1 },
        }),
      },
    );

    if (!res.ok) return null;
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const transcript = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    return transcript ? transcript.slice(0, 400) : null;
  } catch {
    return null;
  }
}

export async function enrichMessagesWithAudioTranscription(
  provider: EvolutionProvider,
  instanceToken: string,
  groupJid: string,
  messages: GroupMessageItem[],
): Promise<GroupMessageItem[]> {
  if (!(process.env.GEMINI_API_KEY || '').trim()) return messages;

  let audioHandled = 0;
  for (const msg of messages) {
    if (!msg.hasAudio || !msg.id) continue;
    if (audioHandled >= 3) break;
    audioHandled++;

    const cacheKey = `aza_monitor:audio_tx:${msg.id}`;
    const cached = await redis.get(cacheKey).catch(() => null);
    if (cached) {
      msg.text = `[Áudio]: "${cached}"`;
      continue;
    }

    const media = await provider.getMediaBase64(instanceToken, {
      id: msg.id,
      remoteJid: groupJid,
      fromMe: msg.fromMe,
    });
    if (!media) continue;

    const transcript = await transcribeAudioWithGemini(media.base64, media.mimeType);
    if (transcript) {
      await redis.set(cacheKey, transcript, 'EX', 60 * 60 * 24).catch(() => {});
      msg.text = `[Áudio]: "${transcript}"`;
    }
  }

  return messages;
}

export async function analyzeAzaGroups(): Promise<AzaMonitorReport | null> {
  const instance =
    (await prisma.instance.findFirst({
      where: { status: 'connected' },
      orderBy: { lastSeenAt: 'desc' },
    })) || (await prisma.instance.findFirst({ orderBy: { createdAt: 'desc' } }));

  if (!instance) return null;

  const provider = getProvider(instance.provider);
  if (!(provider instanceof EvolutionProvider)) return null;

  const allGroups = await provider.fetchAllGroups(instance.apiToken);
  const targetAlertName = normalizeText(process.env.AZA_ALERT_GROUP_NAME || 'TESTE AUTOMACAO');
  const alertGroup = allGroups.find((g) => normalizeText(g.name).includes(targetAlertName)) || null;

  const azaGroups = allGroups.filter((g) => {
    const norm = normalizeText(g.name);
    if (!norm.includes('AZA')) return false;
    if (norm.includes('DESATIVADO') || norm.includes('DESTIVADO')) return false;
    if (alertGroup && g.groupJid === alertGroup.groupJid) return false;
    return true;
  });

  const nowSec = Math.floor(Date.now() / 1000);
  const pendingGroups: AzaPendingGroup[] = [];

  for (const group of azaGroups) {
    try {
      const rawMessages = await provider.fetchGroupMessages(instance.apiToken, group.groupJid, 8);
      if (rawMessages.length === 0) continue;

      const lastMsg = rawMessages[0];
      if (lastMsg.fromMe) continue;

      const messages = await enrichMessagesWithAudioTranscription(
        provider,
        instance.apiToken,
        group.groupJid,
        rawMessages,
      );

      const waitingMinutes = lastMsg.timestamp > 0 ? Math.max(1, Math.floor((nowSec - lastMsg.timestamp) / 60)) : 0;

      const aiResult = await classifyWithGemini(group.name, messages);
      const classification = aiResult || classifyWithHeuristic(messages);
      if (!classification.needsReply) continue;

      if (!classification.urgent && waitingMinutes < 5) continue;

      pendingGroups.push({
        groupJid: group.groupJid,
        name: group.name,
        waitingMinutes,
        lastMessageId: lastMsg.id || String(lastMsg.timestamp),
        senderName: lastMsg.pushName || 'Cliente',
        lastMessageText: lastMsg.text.slice(0, 180),
        needsReply: classification.needsReply,
        urgent: classification.urgent,
        summary: classification.summary,
        classifiedBy: aiResult ? 'gemini' : 'heuristic',
      });
    } catch {
      // Skip individual group failure without breaking the whole scan
    }
  }

  return {
    checkedAt: new Date().toISOString(),
    businessHours: isBusinessHoursBrazil(),
    instanceId: instance.id,
    instanceName: instance.name,
    alertGroupJid: process.env.AZA_ALERT_TO || alertGroup?.groupJid || null,
    alertGroupName: alertGroup?.name || null,
    totalAzaGroups: azaGroups.length,
    pendingGroups: pendingGroups.sort((a, b) => Number(b.urgent) - Number(a.urgent) || b.waitingMinutes - a.waitingMinutes),
  };
}

function formatAlertMessage(items: AzaPendingGroup[], isUrgentAlert: boolean): string {
  const header = isUrgentAlert
    ? '🚨 *ALERTA URGENTE — Grupo(s) AZA sem resposta*'
    : '📋 *Grupos AZA aguardando resposta*';

  const lines = items.map((g, idx) => {
    const badge = g.urgent ? '🔴 URGENTE' : '🟡 Pendente';
    return [
      `${idx + 1}. *${g.name}* (${badge} • há ${g.waitingMinutes} min)`,
      `   👤 ${g.senderName}: "${g.summary}"`,
    ].join('\n');
  });

  return `${header}\n\n${lines.join('\n\n')}`;
}

export async function runScheduledAzaMonitor(forceSend = false, overrideTo?: string) {
  const report = await analyzeAzaGroups();
  if (!report) return { skipped: 'no_connected_evolution_instance' };

  const targetTo = overrideTo || report.alertGroupJid;
  if (!targetTo) {
    return { skipped: 'alert_group_not_found', report };
  }

  if (report.pendingGroups.length === 0) {
    return { sent: false, reason: 'all_groups_answered', report };
  }

  const instance = await prisma.instance.findUnique({ where: { id: report.instanceId } });
  if (!instance) return { skipped: 'instance_missing' };
  const provider = getProvider(instance.provider);

  if (forceSend) {
    const hasUrgent = report.pendingGroups.some((g) => g.urgent);
    const text = formatAlertMessage(report.pendingGroups, hasUrgent);
    await provider.sendText(instance.apiToken, { to: targetTo, text });
    return { sent: true, mode: 'forced', count: report.pendingGroups.length, report };
  }

  // 1. Urgent items: notify immediately (dedup by messageId for 2h)
  const urgentToNotify: AzaPendingGroup[] = [];
  for (const g of report.pendingGroups.filter((x) => x.urgent)) {
    const dedupKey = `aza_monitor:urgent:${g.groupJid}:${g.lastMessageId}`;
    const alreadySent = await redis.get(dedupKey);
    if (!alreadySent) {
      urgentToNotify.push(g);
      await redis.set(dedupKey, '1', 'EX', 60 * 60 * 2);
    }
  }

  if (urgentToNotify.length > 0) {
    const text = formatAlertMessage(urgentToNotify, true);
    await provider.sendText(instance.apiToken, { to: targetTo, text });
  }

  // 2. Normal items: every 40 min in business hours, every 3h outside business hours
  const normalItems = report.pendingGroups.filter((x) => !x.urgent);
  let sentNormal = false;

  if (normalItems.length > 0) {
    const lastAlertKey = 'aza_monitor:last_normal_alert';
    const lastTs = Number((await redis.get(lastAlertKey)) || '0');
    const intervalMs = report.businessHours ? 40 * 60 * 1000 : 180 * 60 * 1000;

    if (Date.now() - lastTs >= intervalMs) {
      const text = formatAlertMessage(normalItems, false);
      await provider.sendText(instance.apiToken, { to: targetTo, text });
      await redis.set(lastAlertKey, String(Date.now()), 'EX', 60 * 60 * 24);
      sentNormal = true;
    }
  }

  return {
    sent: urgentToNotify.length > 0 || sentNormal,
    urgentCount: urgentToNotify.length,
    normalSent: sentNormal,
    report,
  };
}
