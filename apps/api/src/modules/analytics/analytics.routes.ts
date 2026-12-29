import type { FastifyInstance } from 'fastify';
import { prisma } from '../../lib/prisma.js';
import { authenticate } from '../auth/auth.guard.js';
import { resolveRequestProject } from '../projects/project-context.js';

export async function analyticsRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  app.get('/api/analytics/dashboard', async (request, reply) => {
    const project = await resolveRequestProject(request, reply);
    if (!project) return;

    const [
      instances,
      campaigns,
      funnels,
      executions,
      totalExecutionsCount,
      broadcastItemsCount,
      scheduledPendingCount,
      recentEvents,
      recentContacts,
    ] = await Promise.all([
      prisma.instance.findMany({
        where: { projectId: project.id },
        select: { id: true, name: true, status: true },
      }),
      prisma.campaign.findMany({
        where: { projectId: project.id },
        take: 6,
        orderBy: { createdAt: 'desc' },
        select: { id: true, name: true, status: true },
      }),
      prisma.funnel.findMany({
        where: { projectId: project.id },
        select: { id: true, name: true, folder: true, active: true },
      }),
      prisma.funnelExecution.findMany({
        where: { funnel: { projectId: project.id } },
        orderBy: { updatedAt: 'desc' },
        take: 200,
        include: {
          funnel: { select: { name: true, folder: true } },
          contact: { select: { phone: true, name: true } },
        },
      }),
      prisma.funnelExecution.count({
        where: { funnel: { projectId: project.id } },
      }),
      prisma.broadcastItem.count({
        where: { broadcast: { projectId: project.id } },
      }),
      prisma.scheduledAction.count({
        where: { status: 'pending', campaign: { projectId: project.id } },
      }),
      prisma.leadEvent.findMany({
        where: { contact: { projectId: project.id } },
        orderBy: { createdAt: 'desc' },
        take: 400,
        select: { createdAt: true, eventType: true },
      }),
      prisma.contact.findMany({
        where: { projectId: project.id },
        orderBy: [{ lastEventAt: 'desc' }, { updatedAt: 'desc' }],
        take: 6,
        include: {
          events: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: { title: true, eventType: true, createdAt: true },
          },
        },
      }),
    ]);

    const completed = executions.filter((e) => e.status === 'completed').length;
    const canceled = executions.filter((e) => e.status === 'canceled').length;
    const failed = executions.filter((e) => e.status === 'failed').length;
    const waitingReply = executions.filter((e) => e.status === 'waiting_reply').length;
    const waitingDelay = executions.filter((e) => e.status === 'waiting_delay').length;
    const running = executions.filter((e) => e.status === 'running').length;

    const toBrtDateKey = (dt: Date) =>
      new Date(dt.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);

    const execContactIds = Array.from(new Set(executions.map((e) => e.contactId)));
    const replyEvents =
      execContactIds.length > 0
        ? await prisma.leadEvent.findMany({
            where: {
              eventType: 'message_received',
              contactId: { in: execContactIds },
            },
            select: { contactId: true, createdAt: true },
          })
        : [];
    const repliedContactIds = new Set(replyEvents.map((ev) => ev.contactId));
    const repliedExecutionsCount = executions.filter(
      (e) => e.status !== 'canceled' && repliedContactIds.has(e.contactId),
    ).length;
    const activeOrFinishedCount = executions.filter((e) => e.status !== 'canceled').length;

    // Build 14-day series in BRT (UTC-3)
    const today = new Date();
    const days: Array<{
      label: string;
      dateKey: string;
      executed: number;
      failed: number;
      followUps: number;
      replies: number;
      successRate: number;
    }> = [];

    for (let i = 13; i >= 0; i--) {
      const d = new Date(today.getTime() - i * 86400_000);
      const brtD = new Date(d.getTime() - 3 * 3600 * 1000);
      const dateKey = brtD.toISOString().slice(0, 10);
      const label = `${brtD.getUTCDate()}/${brtD.getUTCMonth() + 1}`;
      const dayExecs = executions.filter((e) => toBrtDateKey(e.createdAt) === dateKey);
      const dayDone = dayExecs.filter((e) => e.status === 'completed').length;
      const dayFail = dayExecs.filter((e) => e.status === 'failed').length;
      const dayFollow = dayExecs.filter((e) => e.status === 'waiting_delay').length;
      const dayReplies = replyEvents.filter((ev) => toBrtDateKey(ev.createdAt) === dateKey).length;
      const totalDay = dayDone + dayFail;
      days.push({
        label,
        dateKey,
        executed: dayExecs.length,
        failed: dayFail,
        followUps: dayFollow,
        replies: dayReplies,
        successRate: totalDay > 0 ? Math.round((dayDone / totalDay) * 100) : 0,
      });
    }

    const latest = executions[0] || null;

    // 7x24 Hourly Heatmap in BRT (UTC-3) (0=Sun..6=Sat x 00..23h)
    const hourlyHeatmap: number[][] = Array.from({ length: 7 }, () => Array(24).fill(0));
    const timestamps = [
      ...recentEvents.map((e) => e.createdAt),
      ...executions.map((e) => e.createdAt),
    ];
    for (const dt of timestamps) {
      const brt = new Date(new Date(dt).getTime() - 3 * 3600 * 1000);
      hourlyHeatmap[brt.getUTCDay()][brt.getUTCHours()] += 1;
    }

    const manualCount = recentEvents.filter((e) => e.eventType === 'note_added').length + broadcastItemsCount;

    return {
      summary: {
        connectedChips: instances.filter((i) => i.status === 'connected').length,
        totalChips: instances.length,
        activeFunnels: funnels.filter((f) => f.active).length,
        totalExecutions: totalExecutionsCount,
        completed,
        canceled,
        failed,
        followUpsPending: waitingDelay + scheduledPendingCount,
        waitingReply,
        running,
        broadcastItemsCount,
        replyRate:
          activeOrFinishedCount > 0
            ? Math.round((repliedExecutionsCount / activeOrFinishedCount) * 100)
            : 0,
      },
      automationSplit: {
        automated: totalExecutionsCount,
        manual: manualCount,
      },
      hourlyHeatmap,
      recentInbox: recentContacts.map((c) => ({
        id: c.id,
        name: c.name || c.phone,
        phone: c.phone,
        tags: c.tags,
        utmSource: c.utmSource,
        lastMessage: c.events[0]?.title || 'Entrou na base de leads',
        lastAt: c.events[0]?.createdAt || c.updatedAt,
      })),
      campaigns,
      latestRun: latest
        ? {
            id: latest.id.slice(0, 8),
            funnelName: latest.funnel.name,
            folder: latest.funnel.folder,
            contactPhone: latest.contact.phone,
            contactName: latest.contact.name,
            status: latest.status,
            updatedAt: latest.updatedAt,
          }
        : null,
      last14Days: days,
      recentExecutions: executions.slice(0, 10).map((e) => ({
        id: e.id.slice(0, 8).toUpperCase(),
        funnelId: e.funnelId,
        funnelName: e.funnel.name,
        folder: e.funnel.folder,
        contact: e.contact.name ? `${e.contact.name} (${e.contact.phone})` : e.contact.phone,
        status: e.status,
        updatedAt: e.updatedAt,
      })),
    };
  });
}
