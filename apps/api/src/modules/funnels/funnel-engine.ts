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

export function validateUserReply(reply: string, validationType?: string): boolean {
  const clean = reply.trim();
  if (!validationType || validationType === 'text') return clean.length > 0;
  if (validationType === 'number') return /^-?\d+([.,]\d+)?$/.test(clean);
  if (validationType === 'email') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
  if (validationType === 'cpf') return clean.replace(/\D/g, '').length === 11;
  if (validationType === 'date') return /^\d{2}\/\d{2}(\/\d{2,4})?$/.test(clean) || /^\d{4}-\d{2}-\d{2}$/.test(clean);
  return true;
}

export interface ConditionRule {
  field: string;
  operator:
    | 'has'
    | 'not_has'
    | 'equals'
    | 'not_equals'
    | 'contains'
    | 'starts_with'
    | 'filled'
    | 'in_hours'
    | 'out_hours';
  value?: string;
}

export function evaluateConditionNode(
  node: FunnelNodeRecord,
  contact: {
    name?: string | null;
    email?: string | null;
    tags: string[];
    customFields?: unknown;
  },
  ctx: Record<string, unknown>,
  replyText?: string,
): boolean {
  const rules = Array.isArray(node.data.rules) ? (node.data.rules as ConditionRule[]) : [];
  if (rules.length === 0) {
    const expected = String(node.data.expectedReply || '').trim().toLowerCase();
    const candidate = String(replyText ?? ctx.lastReply ?? '').trim().toLowerCase();
    return Boolean(expected && candidate.includes(expected));
  }

  const custom = (contact.customFields as Record<string, unknown>) || {};
  const evalRule = (r: ConditionRule): boolean => {
    const val = (r.value || '').trim().toLowerCase();
    if (r.field === 'tag') {
      const has = contact.tags.some((t) => t.toLowerCase() === val);
      return r.operator === 'not_has' ? !has : has;
    }
    if (r.field === 'business_hours') {
      const [startStr, endStr] = (r.value || '08:00-18:00').split('-');
      const toMin = (hhmm: string) => {
        const [h, m] = hhmm.split(':').map(Number);
        return (h || 0) * 60 + (m || 0);
      };
      const brtNow = new Date(Date.now() - 3 * 3600 * 1000);
      const curMin = brtNow.getUTCHours() * 60 + brtNow.getUTCMinutes();
      const inside = curMin >= toMin(startStr || '08:00') && curMin < toMin(endStr || '18:00');
      return r.operator === 'out_hours' ? !inside : inside;
    }

    let rawField = '';
    if (r.field === 'last_reply') rawField = String(replyText ?? ctx.lastReply ?? '');
    else if (r.field === 'name') rawField = String(contact.name || '');
    else if (r.field === 'email') rawField = String(contact.email || '');
    else {
      const key = r.field.replace(/^customFields\./, '');
      rawField = String(custom[key] ?? '');
    }

    const low = rawField.trim().toLowerCase();
    if (r.operator === 'filled') return low.length > 0;
    if (r.operator === 'equals') return low === val;
    if (r.operator === 'not_equals') return low !== val;
    if (r.operator === 'starts_with') return low.startsWith(val);
    return low.includes(val);
  };

  const combinator = String(node.data.combinator || 'AND').toUpperCase();
  return combinator === 'OR' ? rules.some(evalRule) : rules.every(evalRule);
}

export function resolveNextNodeId(
  currentNode: FunnelNodeRecord,
  edges: FunnelEdgeRecord[],
  replyText?: string,
  forcedHandle?: string,
  conditionMatch?: boolean,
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

  if (currentNode.type === 'condition') {
    const matched =
      conditionMatch !== undefined
        ? conditionMatch
        : Boolean(
            String(currentNode.data.expectedReply || '').trim() &&
              (replyText || '').trim().toLowerCase().includes(String(currentNode.data.expectedReply || '').trim().toLowerCase()),
          );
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

export async function startFunnelExecution(
  funnelId: string,
  contactId: string,
  instanceId?: string,
  subfunnelDepth = 0,
) {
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
      context: {
        ...(resolvedInstanceId ? { instanceId: resolvedInstanceId } : {}),
        stepCount: 0,
        subfunnelDepth,
      },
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

  const rawCtx = ((execution.context || {}) as Record<string, unknown>);
  const stepCount = Number(rawCtx.stepCount || 0);
  if (stepCount >= 100) {
    await prisma.funnelExecution.update({
      where: { id: execution.id },
      data: {
        status: 'failed',
        context: { ...rawCtx, error: 'Limite máximo de 100 passos atingido (possível loop no funil).' },
      },
    });
    return;
  }

  await prisma.funnelExecution.update({
    where: { id: execution.id },
    data: {
      context: { ...rawCtx, stepCount: stepCount + 1 },
    },
  });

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

  const ctx = (execution.context as Record<string, unknown>) || {};
  const resolvedInstId = ctx.instanceId
    ? String(ctx.instanceId)
    : execution.funnel.instanceId || undefined;
  const instance = resolvedInstId
    ? await prisma.instance.findUnique({ where: { id: resolvedInstId } })
    : await prisma.instance.findFirst({ where: { status: 'connected' } });

  // Reply callback for wait_reply, message, menu, or content
  if (incomingReply !== undefined && execution.status === 'waiting_reply') {
    const validationType = currentNode.data.validationType
      ? String(currentNode.data.validationType)
      : undefined;
    const isValid = validateUserReply(incomingReply, validationType);
    if (!isValid) {
      const retries = Number(ctx.replyRetries || 0) + 1;
      const maxRetries = Number(currentNode.data.maxRetries || 3);
      if (retries < maxRetries) {
        if (instance) {
          const provider = getProvider(instance.provider);
          const errMsg = String(
            currentNode.data.errorMessage || 'Resposta inválida. Por favor, tente novamente:',
          );
          await provider
            .sendText(instance.apiToken, { to: execution.contact.phone, text: errMsg })
            .catch(() => {});
        }
        await prisma.funnelExecution.update({
          where: { id: execution.id },
          data: { context: { ...ctx, replyRetries: retries } as object },
        });
        return;
      }
      const fallbackNext = resolveNextNodeId(currentNode, edges, incomingReply, 'timeout');
      if (!fallbackNext) {
        await prisma.funnelExecution.update({ where: { id: execution.id }, data: { status: 'completed' } });
        return;
      }
      await prisma.funnelExecution.update({
        where: { id: execution.id },
        data: {
          status: 'running',
          currentNodeId: fallbackNext,
          context: { ...ctx, replyRetries: 0 } as object,
        },
      });
      await funnelQueue.add('step-funnel', { executionId: execution.id }, { delay: 500 });
      return;
    }

    const saveToField = String(currentNode.data.saveToField || '').trim();
    if (saveToField) {
      const cleanVal = incomingReply.trim();
      if (saveToField === 'name') {
        await prisma.contact.update({
          where: { id: execution.contact.id },
          data: { name: cleanVal },
        });
      } else if (saveToField === 'email') {
        await prisma.contact.update({
          where: { id: execution.contact.id },
          data: { email: cleanVal },
        });
      } else {
        const key = saveToField.replace(/^customFields\./, '');
        const curCustom = (execution.contact.customFields as Record<string, unknown>) || {};
        await prisma.contact.update({
          where: { id: execution.contact.id },
          data: { customFields: { ...curCustom, [key]: cleanVal } as object },
        });
      }
    }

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
      data: {
        status: 'running',
        currentNodeId: nextId,
        context: { ...ctx, lastReply: incomingReply, replyRetries: 0 } as object,
      },
    });
    await funnelQueue.add('step-funnel', { executionId: execution.id }, { delay: 500 });
    return;
  }

  const meta = (execution.contact.metadata as Record<string, unknown>) || {};
  const custom = (execution.contact.customFields as Record<string, unknown>) || {};
  const customVars: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(custom)) {
    if (v !== undefined && v !== null) customVars[k] = String(v);
  }
  const templateVars: Record<string, string | undefined> = {
    ...customVars,
    nome: execution.contact.name || 'amigo(a)',
    email: execution.contact.email || undefined,
    ultima_resposta: ctx.lastReply ? String(ctx.lastReply) : undefined,
    produto: meta.produto ? String(meta.produto) : undefined,
    pix_copia_cola: meta.pix_copia_cola ? String(meta.pix_copia_cola) : undefined,
    link_boleto: meta.link_boleto ? String(meta.link_boleto) : undefined,
    checkout_url: meta.checkout_url ? String(meta.checkout_url) : undefined,
  };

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
        const { resolveMediaForProvider } = await import('../../lib/media-resolver.js');
        const resolved = await resolveMediaForProvider(String(item.fileUrl || ''));
        await provider.sendMedia(instance.apiToken, {
          to: execution.contact.phone,
          type:
            kind === 'audio'
              ? 'ptt'
              : kind === 'file'
                ? 'document'
                : (kind as 'ptt' | 'image' | 'video' | 'document'),
          fileUrl: resolved.source,
          mimeType: resolved.mimeType,
          docName: resolved.fileName,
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
    const { resolveMediaForProvider } = await import('../../lib/media-resolver.js');
    const resolved = await resolveMediaForProvider(String(currentNode.data.fileUrl || ''));
    await provider.sendMedia(instance.apiToken, {
      to: execution.contact.phone,
      type: 'ptt',
      fileUrl: resolved.source,
      mimeType: resolved.mimeType,
      docName: resolved.fileName,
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
    const actionsList = Array.isArray(currentNode.data.actions)
      ? (currentNode.data.actions as Array<{ type: string; key?: string; value?: string }>)
      : [];
    const legacyTag = String(currentNode.data.tag || '').trim();
    const ops =
      actionsList.length > 0
        ? actionsList
        : legacyTag
          ? [{ type: 'add_tag', value: legacyTag }]
          : [];

    let tags = [...execution.contact.tags];
    let customFields = { ...((execution.contact.customFields as Record<string, unknown>) || {}) };
    let contactChanged = false;
    let shouldPauseBot = false;

    for (const op of ops) {
      const val = String(op.value || '').trim();
      if (op.type === 'add_tag' && val && !tags.includes(val)) {
        tags.push(val);
        contactChanged = true;
      } else if (op.type === 'remove_tag' && val) {
        tags = tags.filter((t) => t !== val);
        contactChanged = true;
      } else if (op.type === 'set_field' && op.key) {
        const key = String(op.key).replace(/^customFields\./, '').trim();
        if (key) {
          const { renderMessageTemplate } = await import('../../lib/text-utils.js');
          customFields[key] = renderMessageTemplate(val, templateVars);
          contactChanged = true;
        }
      } else if (op.type === 'pause_bot') {
        shouldPauseBot = true;
      } else if (op.type === 'notify_team' && val && instance) {
        const provider = getProvider(instance.provider);
        const alertText = `🔔 *Alerta ZapLaunch*\nLead: ${execution.contact.name || execution.contact.phone} (${execution.contact.phone})\nFunil: ${execution.funnel.name}\nNota: ${op.key || 'Solicitou atenção humana'}`;
        await provider
          .sendText(instance.apiToken, { to: val.replace(/\D/g, ''), text: alertText })
          .catch(() => {});
      }
    }

    if (contactChanged) {
      await prisma.contact.update({
        where: { id: execution.contact.id },
        data: { tags, customFields: customFields as object },
      });
    }
    if (shouldPauseBot) {
      await prisma.funnelExecution.update({
        where: { id: execution.id },
        data: { status: 'paused' },
      });
      await cancelFunnelExecutionJobs(execution.id);
      return;
    }
  } else if (currentNode.type === 'webhook') {
    const url = String(currentNode.data.webhookUrl || '').trim();
    if (url) {
      try {
        const { assertSafeExternalUrl } = await import('../../lib/url-safety.js');
        await assertSafeExternalUrl(url, { allowHttp: false });
        await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            funnelId: execution.funnelId,
            executionId: execution.id,
            contact: {
              id: execution.contact.id,
              phone: execution.contact.phone,
              name: execution.contact.name,
              email: execution.contact.email,
              tags: execution.contact.tags,
              customFields: execution.contact.customFields,
            },
          }),
          redirect: 'error',
          signal: AbortSignal.timeout(10000),
        });
      } catch {
        // Blocked unsafe URL or network timeout — fail silently without crashing funnel
      }
    }
  } else if (currentNode.type === 'subfunnel') {
    const targetFunnelId = String(currentNode.data.targetFunnelId || '').trim();
    const depth = Number(ctx.subfunnelDepth || 0);
    await prisma.funnelExecution.update({
      where: { id: execution.id },
      data: { status: 'completed' },
    });
    if (targetFunnelId && depth < 5) {
      await startFunnelExecution(
        targetFunnelId,
        execution.contactId,
        ctx.instanceId ? String(ctx.instanceId) : undefined,
        depth + 1,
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

  const condMatch =
    currentNode.type === 'condition'
      ? evaluateConditionNode(currentNode, execution.contact, ctx, incomingReply)
      : undefined;
  const nextNodeId = resolveNextNodeId(currentNode, edges, incomingReply, undefined, condMatch);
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
