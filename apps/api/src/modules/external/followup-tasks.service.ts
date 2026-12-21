import crypto from 'node:crypto';
import { prisma } from '../../lib/prisma.js';
import { redis } from '../../lib/redis.js';
import { EvolutionProvider } from '../../providers/evolution.provider.js';
import { getProvider } from '../../providers/provider.factory.js';
import {
  enrichMessagesWithAudioTranscription,
  type GroupMessageItem,
} from './aza-monitor.service.js';

const REDIS_KEY = 'zaplaunch:followup_tasks';

export interface FollowupTask {
  id: string;
  contactName: string;
  groupNameMatch: string;
  groupJid?: string;
  resolvedGroupName?: string;
  topic: string;
  alertGroupName: string;
  intervalMinutes: number;
  startHour: number;
  endHour: number;
  maxFollowups: number;
  sentCount: number;
  sentMessages: string[];
  status: 'active' | 'answered' | 'completed' | 'paused';
  baselineTimestamp: number;
  nextFollowupAt: number;
  createdAt: string;
  answeredAt?: string;
  replySender?: string;
  replyText?: string;
}

export interface CreateFollowupInput {
  contactName: string;
  groupNameMatch: string;
  groupJid?: string;
  topic: string;
  alertGroupName?: string;
  intervalMinutes?: number;
  firstFollowupMinutes?: number;
  startHour?: number;
  endHour?: number;
  maxFollowups?: number;
}

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

function getBrazilHour(now = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo',
    hour: 'numeric',
    hour12: false,
  }).formatToParts(now);
  return Number(parts.find((p) => p.type === 'hour')?.value || '0');
}

async function loadTasks(): Promise<FollowupTask[]> {
  const raw = await redis.get(REDIS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function saveTasks(tasks: FollowupTask[]): Promise<void> {
  await redis.set(REDIS_KEY, JSON.stringify(tasks));
}

async function getConnectedEvolution() {
  const instance =
    (await prisma.instance.findFirst({
      where: { status: 'connected' },
      orderBy: { lastSeenAt: 'desc' },
    })) || (await prisma.instance.findFirst({ orderBy: { createdAt: 'desc' } }));

  if (!instance) return null;
  const provider = getProvider(instance.provider);
  if (!(provider instanceof EvolutionProvider)) return null;
  return { instance, provider };
}

async function generateHumanFollowup(
  task: FollowupTask,
  recentMessages: GroupMessageItem[],
): Promise<string> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const attempt = task.sentCount + 1;

  if (apiKey) {
    const transcript = recentMessages
      .slice(0, 6)
      .reverse()
      .map((m) => `${m.fromMe ? 'Eu' : m.pushName || 'Cliente'}: ${m.text}`)
      .join('\n');

    const prompt = [
      'Você é um gestor/atendente brasileiro mandando um follow-up curto e natural no WhatsApp de grupo.',
      `Pessoa a cobrar: ${task.contactName}`,
      `Assunto: ${task.topic}`,
      `Tentativa de follow-up nº ${attempt}.`,
      task.sentMessages.length > 0
        ? `Mensagens já enviadas antes (NÃO repita a mesma frase): ${JSON.stringify(task.sentMessages)}`
        : '',
      '',
      'Regras:',
      '- Seja leve, educado, direto e humano (nada robótico, nada formal demais, sem "prezado", sem textão).',
      '- Máximo 1 a 2 frases curtas.',
      '- Pode variar o tom naturalmente entre as tentativas (ex: check-in rápido, lembrando sem pressa, perguntando se travou em algo).',
      '- Responda APENAS o texto exato da mensagem, sem aspas.',
      '',
      'Últimas mensagens do grupo:',
      transcript || '(sem histórico recente)',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const model = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.85 },
          }),
        },
      );
      if (res.ok) {
        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (text && text.length >= 8) {
          return text.replace(/^["']|["']$/g, '').trim();
        }
      }
    } catch {
      // Fallback below
    }
  }

  const groqKey = (process.env.GROQ_API_KEY || '').trim();
  if (groqKey) {
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${groqKey}`,
        },
        body: JSON.stringify({
          model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
          messages: [
            {
              role: 'user',
              content: `Pessoa a cobrar: ${task.contactName}. Assunto: ${task.topic}. Tentativa ${attempt}. Mensagens anteriores: ${JSON.stringify(task.sentMessages)}. Escreva 1 a 2 frases curtas, naturais e educadas em português para cobrar no WhatsApp sem repetir frases anteriores. Responda apenas o texto.`,
            },
          ],
          temperature: 0.85,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const text = data.choices?.[0]?.message?.content?.trim();
        if (text && text.length >= 8) {
          return text.replace(/^["']|["']$/g, '').trim();
        }
      }
    } catch {
      // Fallback below
    }
  }

  const firstName = task.contactName.split(' ')[0] || task.contactName;
  const fallbacks = [
    `Oi ${firstName}, conseguiu dar uma olhada naquele pagamento da conta de anúncio?`,
    `${firstName}, passando só pra ver se destravou o pagamento por aí ou se precisa de alguma ajuda minha 🙂`,
    `E aí ${firstName}, alguma novidade sobre a conta de anúncio? Assim que resolver me dá um oi pra gente seguir`,
    `Oi ${firstName}! Só lembrando daquela pendência da conta de anúncio pra não atrasar as campanhas por aí`,
  ];
  return fallbacks[(attempt - 1) % fallbacks.length];
}

export async function listFollowupTasks(): Promise<FollowupTask[]> {
  return loadTasks();
}

export async function createFollowupTask(input: CreateFollowupInput): Promise<FollowupTask> {
  const tasks = await loadTasks();
  const nowSec = Math.floor(Date.now() / 1000);
  let baselineTimestamp = nowSec;
  let resolvedJid = input.groupJid;
  let resolvedGroupName: string | undefined;

  const evo = await getConnectedEvolution();
  if (evo) {
    const groups = await evo.provider.fetchAllGroups(evo.instance.apiToken);
    const target = resolvedJid
      ? groups.find((g) => g.groupJid === resolvedJid)
      : groups.find((g) => normalizeText(g.name).includes(normalizeText(input.groupNameMatch)));

    if (target) {
      resolvedJid = target.groupJid;
      resolvedGroupName = target.name;
      const msgs = await evo.provider.fetchGroupMessages(evo.instance.apiToken, target.groupJid, 5).catch(() => []);
      if (msgs.length > 0) {
        baselineTimestamp = Math.max(nowSec, msgs[0].timestamp);
      }
    }
  }

  const intervalMinutes = Math.max(15, input.intervalMinutes ?? 150);
  const firstDelayMin = input.firstFollowupMinutes ?? intervalMinutes;

  const task: FollowupTask = {
    id: crypto.randomUUID(),
    contactName: input.contactName.trim(),
    groupNameMatch: input.groupNameMatch.trim(),
    groupJid: resolvedJid,
    resolvedGroupName,
    topic: input.topic.trim(),
    alertGroupName: (input.alertGroupName || process.env.AZA_ALERT_GROUP_NAME || 'TESTE AUTOMACAO').trim(),
    intervalMinutes,
    startHour: input.startHour ?? 8,
    endHour: input.endHour ?? 21,
    maxFollowups: input.maxFollowups ?? 6,
    sentCount: 0,
    sentMessages: [],
    status: 'active',
    baselineTimestamp,
    nextFollowupAt: Date.now() + firstDelayMin * 60 * 1000,
    createdAt: new Date().toISOString(),
  };

  tasks.unshift(task);
  await saveTasks(tasks);
  return task;
}

export async function cancelFollowupTask(id: string): Promise<boolean> {
  const tasks = await loadTasks();
  const next = tasks.filter((t) => t.id !== id);
  if (next.length === tasks.length) return false;
  await saveTasks(next);
  return true;
}

export async function toggleFollowupTaskStatus(id: string): Promise<FollowupTask | null> {
  const tasks = await loadTasks();
  const target = tasks.find((t) => t.id === id);
  if (!target) return null;
  if (target.status === 'active') {
    target.status = 'paused';
  } else if (target.status === 'paused') {
    target.status = 'active';
  }
  await saveTasks(tasks);
  return target;
}

function matchesGroupAlert(groupName: string, targetName: string): boolean {
  const stripConnectors = (s: string) =>
    normalizeText(s)
      .replace(/\b(DE|DA|DO|DAS|DOS)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const a = stripConnectors(groupName);
  const b = stripConnectors(targetName);
  return a.includes(b) || normalizeText(groupName).includes(normalizeText(targetName));
}

async function getAllConnectedGroupEntries() {
  const instances = await prisma.instance.findMany({
    where: { status: 'connected', provider: 'evolution' },
    orderBy: { lastSeenAt: 'desc' },
  });
  const entries: Array<{
    instanceToken: string;
    provider: EvolutionProvider;
    groupJid: string;
    name: string;
    memberCount: number;
  }> = [];

  for (const inst of instances) {
    const provider = getProvider(inst.provider);
    if (!(provider instanceof EvolutionProvider)) continue;
    const groups = await provider.fetchAllGroups(inst.apiToken).catch(() => []);
    for (const g of groups) {
      entries.push({
        instanceToken: inst.apiToken,
        provider,
        groupJid: g.groupJid,
        name: g.name,
        memberCount: g.memberCount,
      });
    }
  }
  return entries;
}

export async function listConnectedGroups() {
  const entries = await getAllConnectedGroupEntries();
  const seen = new Set<string>();
  return entries
    .filter((e) => {
      if (seen.has(e.groupJid)) return false;
      seen.add(e.groupJid);
      return true;
    })
    .map(({ groupJid, name, memberCount }) => ({ groupJid, name, memberCount }));
}

export async function processFollowupTasks(): Promise<{
  checked: number;
  answered: number;
  sent: number;
}> {
  const tasks = await loadTasks();
  const activeTasks = tasks.filter((t) => t.status === 'active');
  if (activeTasks.length === 0) return { checked: 0, answered: 0, sent: 0 };

  const allGroups = await getAllConnectedGroupEntries();
  if (allGroups.length === 0) return { checked: 0, answered: 0, sent: 0 };

  const currentHour = getBrazilHour();
  let answeredCount = 0;
  let sentCount = 0;
  let dirty = false;

  for (const task of activeTasks) {
    const group = task.groupJid
      ? allGroups.find((g) => g.groupJid === task.groupJid)
      : allGroups.find((g) => normalizeText(g.name).includes(normalizeText(task.groupNameMatch)));

    if (!group) continue;

    if (!task.groupJid || task.resolvedGroupName !== group.name) {
      task.groupJid = group.groupJid;
      task.resolvedGroupName = group.name;
      dirty = true;
    }

    const rawMessages = await group.provider
      .fetchGroupMessages(group.instanceToken, group.groupJid, 10)
      .catch(() => []);

    const messages = await enrichMessagesWithAudioTranscription(
      group.provider,
      group.instanceToken,
      group.groupJid,
      rawMessages,
    );

    // Check if any non-fromMe message arrived after baselineTimestamp
    const newReply = messages.find((m) => !m.fromMe && m.timestamp > task.baselineTimestamp);
    if (newReply) {
      task.status = 'answered';
      task.answeredAt = new Date().toISOString();
      task.replySender = newReply.pushName || task.contactName;
      task.replyText = newReply.text.slice(0, 300);
      dirty = true;
      answeredCount++;

      const alertGroup = allGroups.find((g) => matchesGroupAlert(g.name, task.alertGroupName));
      const alertTo = process.env.AZA_ALERT_TO || alertGroup?.groupJid;
      if (alertTo) {
        const senderProvider = alertGroup?.provider || group.provider;
        const senderToken = alertGroup?.instanceToken || group.instanceToken;
        const alertMsg = [
          `✅ *${task.contactName} respondeu no grupo ${group.name}!*`,
          '',
          `👤 *${task.replySender}:* "${task.replyText}"`,
          '',
          '_(Cobrança encerrada automaticamente.)_',
        ].join('\n');
        await senderProvider.sendText(senderToken, { to: alertTo, text: alertMsg }).catch(() => {});
      }
      continue;
    }

    // Check if it's time to send the next gentle follow-up
    const withinWindow = currentHour >= task.startHour && currentHour < task.endHour;
    if (!withinWindow) continue;

    if (task.sentCount >= task.maxFollowups) {
      task.status = 'completed';
      dirty = true;
      continue;
    }

    if (Date.now() >= task.nextFollowupAt) {
      const msgText = await generateHumanFollowup(task, messages);
      await group.provider.sendText(group.instanceToken, { to: group.groupJid, text: msgText });

      task.sentCount += 1;
      task.sentMessages.push(msgText);
      task.baselineTimestamp = Math.max(task.baselineTimestamp, Math.floor(Date.now() / 1000));

      // Add +/- 15 min jitter so timing feels natural
      const jitterMs = (Math.floor(Math.random() * 31) - 15) * 60 * 1000;
      task.nextFollowupAt = Date.now() + Math.max(20 * 60 * 1000, task.intervalMinutes * 60 * 1000 + jitterMs);
      dirty = true;
      sentCount++;
    }
  }

  if (dirty) {
    await saveTasks(tasks);
  }

  return { checked: activeTasks.length, answered: answeredCount, sent: sentCount };
}
