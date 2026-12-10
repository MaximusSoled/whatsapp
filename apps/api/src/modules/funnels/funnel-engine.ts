import { prisma } from '../../lib/prisma.js';
import { getProvider } from '../../providers/provider.factory.js';
import { funnelQueue } from '../../queues/queues.js';

export interface FunnelNodeRecord {
  id: string;
  type: string;
  data: Record<string, unknown>;
}

export interface FunnelEdgeRecord {
  sourceNodeId: string;
  targetNodeId: string;
  sourceHandle: string | null;
}

/**
 * Computes delay in ms, optionally shifting execution into an allowed [startHour, endHour) window
 * (using BRT UTC-3 by default) so follow-ups never fire in the middle of the night.
 */
export function computeSmartDelayMs(
  seconds: number,
  windowStartHour?: number,
  windowEndHour?: number,
  now: Date = new Date(),
  tzOffsetHours = -3,
): number {
  const baseTargetMs = now.getTime() + Math.max(1, seconds) * 1000;
  if (
    windowStartHour === undefined ||
    windowEndHour === undefined ||
    windowStartHour === windowEndHour
  ) {
    return baseTargetMs - now.getTime();
  }

  const localTarget = new Date(baseTargetMs + tzOffsetHours * 3600 * 1000);
  const hour = localTarget.getUTCHours();

  if (hour >= windowStartHour && hour < windowEndHour) {
    return baseTargetMs - now.getTime();
  }

  const adjustedLocal = new Date(localTarget);
  if (hour >= windowEndHour) {
    adjustedLocal.setUTCDate(adjustedLocal.getUTCDate() + 1);
  }
  adjustedLocal.setUTCHours(windowStartHour, 0, 0, 0);

  const adjustedUtcMs = adjustedLocal.getTime() - tzOffsetHours * 3600 * 1000;
  return Math.max(1000, adjustedUtcMs - now.getTime());
}

export function pickRandomizerHandle(splitPercent = 50, rand = Math.random()): 'path_a' | 'path_b' {
  return rand * 100 < splitPercent ? 'path_a' : 'path_b';
}

export function resolveNextNodeId(
  currentNode: FunnelNodeRecord,
  edges: FunnelEdgeRecord[],
  replyText?: string,
  forcedHandle?: string,
): string | null {
  const outgoing = edges.filter((e) => e.sourceNodeId === currentNode.id);
  if (outgoing.length === 0) return null;

  if (forcedHandle) {
    const match = outgoing.find((e) => e.sourceHandle === forcedHandle);
    if (match) return match.targetNodeId;
  }

  if ((currentNode.type === 'menu' || currentNode.type === 'content') && replyText !== undefined) {
    const choices = Array.isArray(currentNode.data.choices)
      ? currentNode.data.choices.map((c) => String(c).trim()).filter(Boolean)
      : [];
    if (choices.length > 0) {
      const normalized = replyText.trim().toLowerCase();
      const numeric = Number(normalized);
      let matchedIndex = -1;
      if (Number.isInteger(numeric) && numeric >= 1 && numeric <= choices.length) {
        matchedIndex = numeric - 1;
      } else {
        matchedIndex = choices.findIndex(
          (c) => c.toLowerCase() === normalized || normalized.includes(c.toLowerCase()),
        );
      }
      if (matchedIndex >= 0) {
        const choiceEdge = outgoing.find((e) => e.sourceHandle === `choice_${matchedIndex}`);
        if (choiceEdge) return choiceEdge.targetNodeId;
      }
    }
  }

  if (currentNode.type === 'condition' && replyText !== undefined) {
    const expected = String(currentNode.data.expectedReply || '').trim().toLowerCase();
    const matched = expected && replyText.trim().toLowerCase().includes(expected);
    const branchHandle = matched ? 'true' : 'false';
    const branchEdge = outgoing.find((e) => e.sourceHandle === branchHandle);
    if (branchEdge) return branchEdge.targetNodeId;
  }

  if (currentNode.type === 'randomizer') {
    const split = Number(currentNode.data.splitPercent ?? 50);
    const handle = pickRandomizerHandle(split);
    const branchEdge = outgoing.find((e) => e.sourceHandle === handle);
    if (branchEdge) return branchEdge.targetNodeId;
  }

  return outgoing[0].targetNodeId;
}

export function formatMenuFallbackText(text: string, choices: string[]): string {
  const numbered = choices.map((c, idx) => `${idx + 1}️⃣ ${c}`).join('\n');
  return `${text}\n\n${numbered}`;
}

export async function cancelFunnelExecutionJobs(executionId: string) {
  try {
    const jobs = await funnelQueue.getJobs(['delayed', 'waiting']);
    for (const job of jobs) {
      if ((job.data as { executionId?: string })?.executionId === executionId) {
        await job.remove().catch(() => {});
      }
    }
  } catch {
    // ignore queue cleanup errors
  }
}

export async function startFunnelExecution(funnelId: string, contactId: string, instanceId?: string) {
  const funnel = await prisma.funnel.findUnique({
    where: { id: funnelId },
    include: { nodes: true, edges: true },
  });
  if (!funnel || !funnel.active || funnel.nodes.length === 0) return null;

  const startNode = funnel.nodes.find((n) => n.type === 'start') || funnel.nodes[0];
  const resolvedInstanceId = instanceId || funnel.instanceId || undefined;

  const execution = await prisma.funnelExecution.create({
    data: {
      funnelId,
      contactId,
      currentNodeId: startNode.id,
      status: 'running',
      context: resolvedInstanceId ? { instanceId: resolvedInstanceId } : {},
    },
  });

  await funnelQueue.add('step-funnel', { executionId: execution.id });
  return execution;
}

export async function stepFunnelExecution(
  executionId: string,
  incomingReply?: string,
  timeoutCheckNodeId?: string,
) {
  const execution = await prisma.funnelExecution.findUnique({
    where: { id: executionId },
    include: {
      contact: true,
      funnel: { include: { nodes: true, edges: true } },
    },
  });

  if (
    !execution ||
    execution.status === 'completed' ||
    execution.status === 'failed' ||
    execution.status === 'paused'
  ) {
    return;
  }

  const nodes = execution.funnel.nodes as unknown as FunnelNodeRecord[];
  const edges = execution.funnel.edges as unknown as FunnelEdgeRecord[];
  const currentNode = nodes.find((n) => n.id === execution.currentNodeId);

  if (!currentNode) {
    await prisma.funnelExecution.update({
      where: { id: execution.id },
      data: { status: 'completed' },
    });
    return;
  }

  // Timeout callback for wait_reply
  if (timeoutCheckNodeId) {
    if (execution.status !== 'waiting_reply' || execution.currentNodeId !== timeoutCheckNodeId) {
      return; // Lead already replied before timeout
    }
    const timeoutNext = resolveNextNodeId(currentNode, edges, undefined, 'timeout');
    if (!timeoutNext) {
      await prisma.funnelExecution.update({ where: { id: execution.id }, data: { status: 'completed' } });
      return;
    }
    await prisma.funnelExecution.update({
      where: { id: execution.id },
      data: { status: 'running', currentNodeId: timeoutNext },
    });
    await funnelQueue.add('step-funnel', { executionId: execution.id }, { delay: 500 });
    return;
  }

  // Reply callback for wait_reply, message, menu, or content
  if (incomingReply !== undefined && execution.status === 'waiting_reply') {
    const hasChoices =
      Array.isArray(currentNode.data.choices) && currentNode.data.choices.length > 0;
    const forced =
      currentNode.type === 'wait_reply' || currentNode.type === 'message' || !hasChoices
        ? 'replied'
        : undefined;
    const nextId = resolveNextNodeId(currentNode, edges, incomingReply, forced);
    if (!nextId) {
      await prisma.funnelExecution.update({ where: { id: execution.id }, data: { status: 'completed' } });
      return;
    }
    await prisma.funnelExecution.update({
      where: { id: execution.id },
      data: { status: 'running', currentNodeId: nextId },
    });
    await funnelQueue.add('step-funnel', { executionId: execution.id }, { delay: 500 });
    return;
  }

  const ctx = (execution.context as Record<string, unknown>) || {};
  const meta = (execution.contact.metadata as Record<string, unknown>) || {};
  const templateVars: Record<string, string | undefined> = {
    nome: execution.contact.name || 'amigo(a)',
    produto: meta.produto ? String(meta.produto) : undefined,
    pix_copia_cola: meta.pix_copia_cola ? String(meta.pix_copia_cola) : undefined,
    link_boleto: meta.link_boleto ? String(meta.link_boleto) : undefined,
    checkout_url: meta.checkout_url ? String(meta.checkout_url) : undefined,
  };

  const resolvedInstId = ctx.instanceId
    ? String(ctx.instanceId)
    : execution.funnel.instanceId || undefined;
  const instance = resolvedInstId
    ? await prisma.instance.findUnique({ where: { id: resolvedInstId } })
    : await prisma.instance.findFirst({ where: { status: 'connected' } });

  if (currentNode.type === 'content' && instance) {
    const provider = getProvider(instance.provider);
    const { renderMessageTemplate } = await import('../../lib/text-utils.js');
    const items = Array.isArray(currentNode.data.items)
      ? (currentNode.data.items as Array<Record<string, unknown>>)
      : [];
    for (const item of items) {
      const kind = String(item.kind || 'text');
      if (kind === 'text') {
        const text = renderMessageTemplate(String(item.text || ''), templateVars);
        await provider.sendText(instance.apiToken, { to: execution.contact.phone, text });
      } else if (
        kind === 'audio' ||
        kind === 'ptt' ||
        kind === 'image' ||
        kind === 'video' ||
        kind === 'document' ||
        kind === 'file'
      ) {
        await provider.sendMedia(instance.apiToken, {
          to: execution.contact.phone,
          type:
            kind === 'audio'
              ? 'ptt'
              : kind === 'file'
                ? 'document'
                : (kind as 'ptt' | 'image' | 'video' | 'document'),
          fileUrl: String(item.fileUrl || ''),
          caption: item.text ? renderMessageTemplate(String(item.text), templateVars) : undefined,
        });
      } else if (kind === 'delay') {
        const ms = Math.min(15000, Number(item.seconds || 3) * 1000);
        await new Promise((r) => setTimeout(r, ms));
      }
    }
    const choices = Array.isArray(currentNode.data.choices)
      ? currentNode.data.choices.map(String).filter(Boolean)
      : [];
    if (choices.length > 0) {
      const mode = String(currentNode.data.buttonMode || 'poll');
      const promptText = String(currentNode.data.choicePrompt || 'Escolha uma opção:');
      if (mode === 'text_menu') {
        await provider.sendText(instance.apiToken, {
          to: execution.contact.phone,
          text: formatMenuFallbackText(promptText, choices),
        });
      } else {
        await provider.sendMenu(instance.apiToken, {
          to: execution.contact.phone,
          type: mode === 'native_buttons' ? 'button' : 'poll',
          text: promptText,
          choices,
        });
      }
    }
    if (currentNode.data.waitForReply || choices.length > 0) {
      const timeoutSeconds = Number(currentNode.data.timeoutSeconds || 7200);
      await prisma.funnelExecution.update({
        where: { id: execution.id },
        data: { status: 'waiting_reply', currentNodeId: currentNode.id },
      });
      await funnelQueue.add(
        'step-funnel',
        { executionId: execution.id, timeoutCheckNodeId: currentNode.id },
        { delay: timeoutSeconds * 1000 },
      );
      return;
    }
  } else if (currentNode.type === 'message' && instance) {
    const provider = getProvider(instance.provider);
    const { renderMessageTemplate } = await import('../../lib/text-utils.js');
    const text = renderMessageTemplate(String(currentNode.data.text || ''), templateVars);
    await provider.sendText(instance.apiToken, { to: execution.contact.phone, text });
    if (currentNode.data.waitForReply) {
      const timeoutSeconds = Number(currentNode.data.timeoutSeconds || 7200);
      await prisma.funnelExecution.update({
        where: { id: execution.id },
        data: { status: 'waiting_reply', currentNodeId: currentNode.id },
      });
      await funnelQueue.add(
        'step-funnel',
        { executionId: execution.id, timeoutCheckNodeId: currentNode.id },
        { delay: timeoutSeconds * 1000 },
      );
      return;
    }
  } else if (currentNode.type === 'audio' && instance) {
    const provider = getProvider(instance.provider);
    await provider.sendMedia(instance.apiToken, {
      to: execution.contact.phone,
      type: 'ptt',
      fileUrl: String(currentNode.data.fileUrl || ''),
    });
  } else if (currentNode.type === 'menu' && instance) {
    const provider = getProvider(instance.provider);
    const text = String(currentNode.data.text || '');
    const choices = Array.isArray(currentNode.data.choices)
      ? currentNode.data.choices.map(String)
      : [];
    const mode = String(currentNode.data.buttonMode || 'poll');

    if (mode === 'text_menu') {
      await provider.sendText(instance.apiToken, {
        to: execution.contact.phone,
        text: formatMenuFallbackText(text, choices),
      });
    } else {
      await provider.sendMenu(instance.apiToken, {
        to: execution.contact.phone,
        type: mode === 'native_buttons' ? 'button' : 'poll',
        text,
        choices,
      });
    }

    if (currentNode.data.waitForReply || choices.length > 0) {
      const timeoutSeconds = Number(currentNode.data.timeoutSeconds || 7200);
      await prisma.funnelExecution.update({
        where: { id: execution.id },
        data: { status: 'waiting_reply', currentNodeId: currentNode.id },
      });
      await funnelQueue.add(
        'step-funnel',
        { executionId: execution.id, timeoutCheckNodeId: currentNode.id },
        { delay: timeoutSeconds * 1000 },
      );
      return;
    }
  } else if (currentNode.type === 'wait_reply') {
    const timeoutSeconds = Number(currentNode.data.timeoutSeconds || 7200);
    await prisma.funnelExecution.update({
      where: { id: execution.id },
      data: { status: 'waiting_reply', currentNodeId: currentNode.id },
    });
    await funnelQueue.add(
      'step-funnel',
      { executionId: execution.id, timeoutCheckNodeId: currentNode.id },
      { delay: timeoutSeconds * 1000 },
    );
    return;
  } else if (currentNode.type === 'delay') {
    const delaySeconds = Number(currentNode.data.seconds || 60);
    const winStart =
      currentNode.data.windowStartHour !== undefined
        ? Number(currentNode.data.windowStartHour)
        : undefined;
    const winEnd =
      currentNode.data.windowEndHour !== undefined
        ? Number(currentNode.data.windowEndHour)
        : undefined;

    const nextNodeId = resolveNextNodeId(currentNode, edges);
    if (!nextNodeId) {
      await prisma.funnelExecution.update({
        where: { id: execution.id },
        data: { status: 'completed' },
      });
      return;
    }

    const delayMs = computeSmartDelayMs(delaySeconds, winStart, winEnd);
    await prisma.funnelExecution.update({
      where: { id: execution.id },
      data: { status: 'waiting_delay', currentNodeId: nextNodeId },
    });
    await funnelQueue.add('step-funnel', { executionId: execution.id }, { delay: delayMs });
    return;
  } else if (currentNode.type === 'tag') {
    const tag = String(currentNode.data.tag || '').trim();
    if (tag && !execution.contact.tags.includes(tag)) {
      await prisma.contact.update({
        where: { id: execution.contact.id },
        data: { tags: [...execution.contact.tags, tag] },
      });
    }
  } else if (currentNode.type === 'webhook') {
    const url = String(currentNode.data.webhookUrl || '').trim();
    if (url) {
      await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          funnelId: execution.funnelId,
          executionId: execution.id,
          contact: execution.contact,
        }),
        signal: AbortSignal.timeout(10000),
      }).catch(() => {});
    }
  } else if (currentNode.type === 'subfunnel') {
    const targetFunnelId = String(currentNode.data.targetFunnelId || '').trim();
    await prisma.funnelExecution.update({
      where: { id: execution.id },
      data: { status: 'completed' },
    });
    if (targetFunnelId) {
      await startFunnelExecution(
        targetFunnelId,
        execution.contactId,
        ctx.instanceId ? String(ctx.instanceId) : undefined,
      );
    }
    return;
  } else if (currentNode.type === 'group_action') {
    const campaignId = String(currentNode.data.campaignId || '').trim();
    const campaign = campaignId
      ? await prisma.campaign.findUnique({
          where: { id: campaignId },
          include: { instance: true, groups: { orderBy: { sortOrder: 'asc' } } },
        })
      : await prisma.campaign.findFirst({
          where: { status: 'active' },
          include: { instance: true, groups: { orderBy: { sortOrder: 'asc' } } },
          orderBy: { createdAt: 'desc' },
        });

    if (campaign && campaign.groups.length > 0) {
      const provider = getProvider(campaign.instance.provider);
      const groupAction = String(currentNode.data.groupAction || 'send_message');
      const mentionAll = Boolean(currentNode.data.mentionAll);
      const { renderMessageTemplate } = await import('../../lib/text-utils.js');
      const text = renderMessageTemplate(String(currentNode.data.text || ''), templateVars);

      for (const group of campaign.groups) {
        if (groupAction === 'open_group' || groupAction === 'close_group') {
          const close = groupAction === 'close_group';
          await provider.setGroupAnnounce(campaign.instance.apiToken, group.groupJid, close).catch(() => {});
          await prisma.whatsappGroup.update({ where: { id: group.id }, data: { isClosed: close } });
        } else if (text) {
          await provider
            .sendText(campaign.instance.apiToken, {
              to: group.groupJid,
              text,
              mentions: mentionAll ? 'all' : undefined,
            })
            .catch(() => {});
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
  }

  const nextNodeId = resolveNextNodeId(currentNode, edges, incomingReply);
  if (!nextNodeId) {
    await prisma.funnelExecution.update({
      where: { id: execution.id },
      data: { status: 'completed' },
    });
    return;
  }

  await prisma.funnelExecution.update({
    where: { id: execution.id },
    data: { status: 'running', currentNodeId: nextNodeId },
  });

  await funnelQueue.add('step-funnel', { executionId: execution.id }, { delay: 1000 });
}
