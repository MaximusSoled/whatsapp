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
  mentionedJids?: string[];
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
  alertInstanceId?: string | null;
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

function matchesAlertGroupName(groupName: string, targetName: string): boolean {
  const stripConnectors = (s: string) =>
    normalizeText(s)
      .replace(/\b(DE|DA|DO|DAS|DOS)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const a = stripConnectors(groupName);
  const b = stripConnectors(targetName);
  return a.includes(b) || normalizeText(groupName).includes(normalizeText(targetName));
}

function classifyWithHeuristic(messages: GroupMessageItem[]): {
  needsReply: boolean;
  urgent: boolean;
  summary: string;
} {
  const lastText = messages[0]?.text || '';
  const norm = normalizeText(lastText).trim();
  const withoutEmojis = norm.replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}\s!.,]/gu, '');

  const nonActionable =
    /^(OK+|BLZ|BELEZA|OBRIGAD[OA]!*\s*|VALEU!*\s*|SHOW!*\s*|TOP!*\s*|PERFEITO!*\s*|COMBINADO!*\s*|FECHADO!*\s*|AMEM|BOA|BOM DIA|BOA TARDE|BOA NOITE|BOA SEMANA)/i;

  if ((!withoutEmojis || nonActionable.test(norm)) && !norm.includes('?')) {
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

async function callGroqJson(prompt: string): Promise<string | null> {
  const groqKey = (process.env.GROQ_API_KEY || '').trim();
  if (!groqKey) return null;
  const candidates = Array.from(
    new Set([
      ...(process.env.GROQ_MODEL ? [process.env.GROQ_MODEL.trim()] : []),
      'openai/gpt-oss-20b',
      'openai/gpt-oss-120b',
      'qwen/qwen3.8-27b',
      'llama-3.3-70b-versatile',
    ]),
  );

  for (const model of candidates) {
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${groqKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.1,
          response_format: { type: 'json_object' },
        }),
      });
      if (res.status === 404) continue;
      if (!res.ok) return null;
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      return data.choices?.[0]?.message?.content?.trim() || null;
    } catch {
      return null;
    }
  }
  return null;
}

async function transcribeAudioWithGroq(base64: string, mimeType: string): Promise<string | null> {
  const groqKey = (process.env.GROQ_API_KEY || '').trim();
  if (!groqKey) return null;
  try {
    const ext = mimeType.includes('mp4') ? 'm4a' : mimeType.includes('mpeg') ? 'mp3' : 'ogg';
    const form = new FormData();
    const blob = new Blob([Buffer.from(base64, 'base64')], { type: mimeType || 'audio/ogg' });
    form.append('file', blob, `audio.${ext}`);
    form.append('model', 'whisper-large-v3-turbo');
    form.append('language', 'pt');

    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${groqKey}` },
      body: form,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { text?: string };
    const transcript = data.text?.trim();
    return transcript ? transcript.slice(0, 400) : null;
  } catch {
    return null;
  }
}

async function classifyWithGemini(
  groupName: string,
  messages: GroupMessageItem[],
): Promise<{ needsReply: boolean; urgent: boolean; summary: string } | null> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const groqKey = (process.env.GROQ_API_KEY || '').trim();
  if (!apiKey && !groqKey) return null;

  const lastMsgId = messages[0]?.id;
  const cacheKey = lastMsgId ? `aza_monitor:cls_v2:${lastMsgId}` : null;
  if (cacheKey) {
    const cached = await redis.get(cacheKey).catch(() => null);
    if (cached) {
      try {
        return JSON.parse(cached) as { needsReply: boolean; urgent: boolean; summary: string };
      } catch {
        // Ignore corrupt cache
      }
    }
  }

  const transcript = messages
    .slice(0, 6)
    .reverse()
    .map((m) => `${m.fromMe ? 'Equipe AZA' : m.pushName || 'Cliente'}: ${m.text}`)
    .join('\n');

  const prompt = [
    `Você analisa um grupo de suporte/atendimento no WhatsApp chamado "${groupName}" entre a agência AZA, o médico/dono e às vezes a secretária/recepção da clínica.`,
    'A última mensagem não foi enviada pela Equipe AZA.',
    'Responda APENAS um JSON válido no formato: {"needsReply": boolean, "urgent": boolean, "summary": string}',
    '- needsReply = false se for despedida, agradecimento, comemoração ("fechamos um transplante!", "vamos aprender rs", "obrigado", "valeu", "ok", "👍") ou comentário casual sem dúvida/pendência para a agência.',
    '- Se o médico/dono estiver falando com a SECRETÁRIA ou equipe interna da clínica (ex.: pedindo relatório ou números à secretária), deixe isso explícito no summary (ex.: "Solicitou à secretária o relatório dos últimos 7 dias").',
    '- urgent = true apenas se houver erro/sistema fora, bloqueio, pagamento/Pix travado, reclamação grave ou pedido explícito de urgência.',
    '- summary = resumo preciso em português (máx 110 caracteres) indicando quem pediu e para quem, ou qual a dúvida real.',
    '',
    'Últimas mensagens:',
    transcript,
  ].join('\n');

  let rawText: string | null = null;
  if (groqKey) {
    rawText = await callGroqJson(prompt);
  }

  if (!rawText && apiKey) {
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
        rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || null;
      }
    } catch {
      rawText = null;
    }
  }

  if (!rawText) return null;

  try {
    const parsed = JSON.parse(rawText) as {
      needsReply?: boolean;
      urgent?: boolean;
      summary?: string;
    };
    if (typeof parsed.needsReply !== 'boolean') return null;

    const result = {
      needsReply: parsed.needsReply,
      urgent: Boolean(parsed.urgent),
      summary: String(parsed.summary || '').slice(0, 120) || messages[0].text.slice(0, 120),
    };
    if (cacheKey) {
      await redis.set(cacheKey, JSON.stringify(result), 'EX', 60 * 60 * 24).catch(() => {});
    }
    return result;
  } catch {
    return null;
  }
}

export async function transcribeAudioWithGemini(base64: string, mimeType: string): Promise<string | null> {
  const groqTranscript = await transcribeAudioWithGroq(base64, mimeType);
  if (groqTranscript) return groqTranscript;

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (apiKey) {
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

      if (res.ok) {
        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const transcript = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (transcript) return transcript.slice(0, 400);
      }
    } catch {
      return null;
    }
  }

  return null;
}

export async function enrichMessagesWithAudioTranscription(
  provider: EvolutionProvider,
  instanceToken: string,
  groupJid: string,
  messages: GroupMessageItem[],
): Promise<GroupMessageItem[]> {
  if (!(process.env.GROQ_API_KEY || '').trim() && !(process.env.GEMINI_API_KEY || '').trim()) {
    return messages;
  }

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

export const OFFICIAL_AZA_GROUP_JIDS = new Set([
  '120363426963128726@g.us', // AZA | Dr. Felipe Damasceno
  '120363425629034868@g.us', // AZA | Novofio Porto Velho - RO (Dra. Fernanda)
  '120363403980849742@g.us', // AZA | Dr. Caio Molina
  '120363422145867060@g.us', // AZA | Sara Renata
  '120363432530505814@g.us', // AZA | Dr. Pedro Rezende
  '120363425997577996@g.us', // AZA | Clínica Capilar HF
  '120363424815475007@g.us', // AZA | Clínica Dalla Costa
  '120363429054420426@g.us', // AZA | Dr. Elton Gonçalo
  '120363410609678764@g.us', // AZA | novofio Jundiaí
  '120363411249065639@g.us', // AZA | novofio Salvador | Dr. Wesley Silva
  '120363429195958092@g.us', // AZA | Giovanna Akl
  '120363414711608259@g.us', // AZA | Dra. Shirley Lobo
  '120363409452157443@g.us', // AZA | Dr. Pedro Paio
  '120363413635582460@g.us', // AZA | Dra Juliana Mendes
  '120363413757999205@g.us', // AZA | Dr. Renato Garcia
  '120363415189608180@g.us', // AZA | Dra Tayane Batistela
  '120363427322502567@g.us', // AZA | GMN | Thiago Schreiber
]);

const TEAM_PHONES_CACHE_KEY = 'aza_monitor:team_phones_v1';

async function detectTeamMembersAcrossGroups(
  groupTasks: Array<{ instanceToken: string; groupJid: string; name: string }>,
  forceRefresh = false,
): Promise<Array<{ phone: string; groupCount: number }>> {
  if (!forceRefresh) {
    const cached = await redis.get(TEAM_PHONES_CACHE_KEY).catch(() => null);
    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        // Ignore corrupt cache
      }
    }
  }

  const counts = new Map<string, Set<string>>();
  const provider = new EvolutionProvider();
  const BATCH_SIZE = 5;

  for (let i = 0; i < groupTasks.length; i += BATCH_SIZE) {
    const batch = groupTasks.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async (item) => {
        try {
          const participants = await provider.getGroupParticipants(item.instanceToken, item.groupJid);
          for (const phone of participants) {
            if (!phone) continue;
            if (!counts.has(phone)) counts.set(phone, new Set());
            counts.get(phone)!.add(item.groupJid);
          }
        } catch {
          // Ignore individual group failure
        }
      }),
    );
  }

  const team = Array.from(counts.entries())
    .filter(([, groupSet]) => groupSet.size >= 3)
    .map(([phone, groupSet]) => ({ phone, groupCount: groupSet.size }))
    .sort((a, b) => b.groupCount - a.groupCount);

  if (team.length > 0) {
    await redis.set(TEAM_PHONES_CACHE_KEY, JSON.stringify(team), 'EX', 60 * 60 * 6).catch(() => {});
  }

  return team;
}

export async function getAzaTeamReport() {
  const connectedInstances = await prisma.instance.findMany({
    where: { status: 'connected', provider: 'evolution' },
    orderBy: { lastSeenAt: 'desc' },
  });
  if (connectedInstances.length === 0) return null;

  const groupTasks: Array<{ instanceToken: string; groupJid: string; name: string }> = [];
  for (const inst of connectedInstances) {
    const provider = getProvider(inst.provider);
    if (!(provider instanceof EvolutionProvider)) continue;
    const groups = await provider.fetchAllGroups(inst.apiToken).catch(() => []);
    for (const g of groups) {
      if (OFFICIAL_AZA_GROUP_JIDS.has(g.groupJid)) {
        groupTasks.push({ instanceToken: inst.apiToken, groupJid: g.groupJid, name: g.name });
      }
    }
  }

  const team = await detectTeamMembersAcrossGroups(groupTasks, true);
  return {
    totalOfficialGroupsChecked: groupTasks.length,
    minGroupsThreshold: 3,
    detectedTeamCount: team.length,
    team,
  };
}

function isTeamMember(msg: GroupMessageItem, detectedTeamPhones: Set<string>): boolean {
  const nameNorm = normalizeText(msg.pushName || '');
  const participantDigits = (msg.participant || '').replace(/@.*$/, '').replace(/\D/g, '');

  if (participantDigits && detectedTeamPhones.has(participantDigits)) {
    return true;
  }

  const envTeamPhones = (process.env.AZA_TEAM_PHONES || '')
    .split(',')
    .map((p) => p.replace(/\D/g, ''))
    .filter(Boolean);
  if (participantDigits && envTeamPhones.includes(participantDigits)) {
    return true;
  }

  if (nameNorm.includes('AZA')) return true;

  const defaultTeam = [
    'ERNANE AQUINO',
    'HIAGO',
    'DIEGO',
    'GABRIEL',
    'JOHNATAN PAULINO',
    'FELIPE FARIAS',
  ];
  const envTeamNames = (process.env.AZA_TEAM_NAMES || '')
    .split(',')
    .map((n) => normalizeText(n).trim())
    .filter(Boolean);

  return [...defaultTeam, ...envTeamNames].some((teamName) => nameNorm.includes(teamName));
}

function isMentioningUser(msg: GroupMessageItem, instancePhone?: string | null): boolean {
  const rawPhone = (process.env.AZA_MY_PHONE || instancePhone || '5567996307507').replace(/\D/g, '');
  const phoneTail8 = rawPhone.length >= 8 ? rawPhone.slice(-8) : rawPhone;

  if (rawPhone && Array.isArray(msg.mentionedJids)) {
    const matchedJid = msg.mentionedJids.some((jid) => {
      const digits = jid.replace(/\D/g, '');
      return digits.includes(rawPhone) || (phoneTail8.length === 8 && digits.endsWith(phoneTail8));
    });
    if (matchedJid) return true;
  }

  const textNorm = normalizeText(msg.text || '');
  const envMentions = (process.env.AZA_MY_MENTIONS || 'IVALDO,MAXIMUS,67996307507')
    .split(',')
    .map((m) => normalizeText(m).trim())
    .filter(Boolean);

  return envMentions.some((tag) => textNorm.includes(`@${tag}`) || textNorm.includes(tag));
}

export async function analyzeAzaGroups(): Promise<AzaMonitorReport | null> {
  const connectedInstances = await prisma.instance.findMany({
    where: { status: 'connected', provider: 'evolution' },
    orderBy: { lastSeenAt: 'desc' },
  });

  if (connectedInstances.length === 0) return null;

  const targetAlertName = process.env.AZA_ALERT_GROUP_NAME || 'TESTE AUTOMACAO';
  const maxAgeMinutes = Number(process.env.AZA_MAX_AGE_MINUTES || 60 * 24 * 7); // default 7 days
  const nowSec = Math.floor(Date.now() / 1000);

  let primaryInstance = connectedInstances[0];
  let alertInstanceId: string | null = null;
  let alertGroupJid: string | null = process.env.AZA_ALERT_TO || null;
  let alertGroupName: string | null = null;
  let totalAzaGroups = 0;

  const groupTasks: Array<{
    instanceToken: string;
    instancePhone: string | null;
    groupJid: string;
    name: string;
  }> = [];

  for (const inst of connectedInstances) {
    const provider = getProvider(inst.provider);
    if (!(provider instanceof EvolutionProvider)) continue;

    const groups = await provider.fetchAllGroups(inst.apiToken).catch(() => []);
    if (!alertGroupName) {
      const foundAlert = groups.find((g) => matchesAlertGroupName(g.name, targetAlertName));
      if (foundAlert) {
        alertInstanceId = inst.id;
        if (!alertGroupJid) alertGroupJid = foundAlert.groupJid;
        alertGroupName = foundAlert.name;
      }
    }

    const azaInInst = groups.filter((g) => {
      if (!OFFICIAL_AZA_GROUP_JIDS.has(g.groupJid)) return false;
      const norm = normalizeText(g.name);
      if (norm.includes('DESATIVADO') || norm.includes('DESTIVADO')) return false;
      if (alertGroupJid && g.groupJid === alertGroupJid) return false;
      return true;
    });

    if (azaInInst.length > 0 && totalAzaGroups === 0) {
      primaryInstance = inst;
    }
    totalAzaGroups += azaInInst.length;

    for (const g of azaInInst) {
      groupTasks.push({
        instanceToken: inst.apiToken,
        instancePhone: inst.phoneNumber,
        groupJid: g.groupJid,
        name: g.name,
      });
    }
  }

  const detectedTeam = await detectTeamMembersAcrossGroups(groupTasks);
  const detectedTeamPhones = new Set(detectedTeam.map((t) => t.phone));

  const pendingGroups: AzaPendingGroup[] = [];
  const BATCH_SIZE = 5;

  for (let i = 0; i < groupTasks.length; i += BATCH_SIZE) {
    const batch = groupTasks.slice(i, i + BATCH_SIZE);
    const batchResults = await Promise.all(
      batch.map(async (item): Promise<AzaPendingGroup | null> => {
        try {
          const provider = new EvolutionProvider();
          const rawMessages = await provider.fetchGroupMessages(item.instanceToken, item.groupJid, 8);
          if (rawMessages.length === 0) return null;

          const lastMsg = rawMessages[0];
          if (lastMsg.fromMe) return null;

          const waitingMinutes =
            lastMsg.timestamp > 0 ? Math.max(1, Math.floor((nowSec - lastMsg.timestamp) / 60)) : 0;

          if (waitingMinutes > maxAgeMinutes) return null;

          const mentionedMe = isMentioningUser(lastMsg, item.instancePhone);
          const fromTeam = isTeamMember(lastMsg, detectedTeamPhones);
          if (fromTeam && !mentionedMe) return null;

          const messages = await enrichMessagesWithAudioTranscription(
            provider,
            item.instanceToken,
            item.groupJid,
            rawMessages,
          );

          const aiResult = await classifyWithGemini(item.name, messages);
          const classification = aiResult || classifyWithHeuristic(messages);
          if (!mentionedMe && !classification.needsReply) return null;
          if (!mentionedMe && !classification.urgent && waitingMinutes < 15) return null;

          return {
            groupJid: item.groupJid,
            name: item.name,
            waitingMinutes,
            lastMessageId: lastMsg.id || String(lastMsg.timestamp),
            senderName: lastMsg.pushName || 'Cliente',
            lastMessageText: lastMsg.text.slice(0, 180),
            needsReply: mentionedMe ? true : classification.needsReply,
            urgent: classification.urgent,
            summary: mentionedMe ? `[Te mencionou] ${classification.summary}` : classification.summary,
            classifiedBy: aiResult ? 'gemini' : 'heuristic',
          };
        } catch {
          return null;
        }
      }),
    );

    for (const r of batchResults) {
      if (r) pendingGroups.push(r);
    }
  }

  return {
    checkedAt: new Date().toISOString(),
    businessHours: isBusinessHoursBrazil(),
    instanceId: primaryInstance.id,
    instanceName: primaryInstance.name,
    alertInstanceId: alertInstanceId || primaryInstance.id,
    alertGroupJid,
    alertGroupName,
    totalAzaGroups,
    pendingGroups: pendingGroups.sort(
      (a, b) => Number(b.urgent) - Number(a.urgent) || b.waitingMinutes - a.waitingMinutes,
    ),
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

  const sendInstance = await prisma.instance.findUnique({
    where: { id: report.alertInstanceId || report.instanceId },
  });
  if (!sendInstance) return { skipped: 'instance_missing' };
  const provider = getProvider(sendInstance.provider);

  if (forceSend) {
    const hasUrgent = report.pendingGroups.some((g) => g.urgent);
    const text = formatAlertMessage(report.pendingGroups, hasUrgent);
    await provider.sendText(sendInstance.apiToken, { to: targetTo, text });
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
    await provider.sendText(sendInstance.apiToken, { to: targetTo, text });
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
      await provider.sendText(sendInstance.apiToken, { to: targetTo, text });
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
