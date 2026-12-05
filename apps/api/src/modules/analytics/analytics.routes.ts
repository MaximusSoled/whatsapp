import type { FastifyInstance } from 'fastify';
import { prisma } from '../../lib/prisma.js';
import { authenticate } from '../auth/auth.guard.js';

export async function analyticsRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  app.get('/api/analytics/dashboard', async () => {
    const [
      instances,
      campaigns,
      funnels,
      executions,
      broadcastItemsCount,
      scheduledPendingCount,
      recentEvents,
      recentContacts,
    ] = await Promise.all([
      prisma.instance.findMany({ select: { id: true, name: true, status: true } }),
      prisma.campaign.findMany({
        take: 6,
        orderBy: { createdAt: 'desc' },
        select: { id: true, name: true, status: true },
      }),
      prisma.funnel.findMany({
        select: { id: true, name: true, folder: true, active: true },
      }),
      prisma.funnelExecution.findMany({
        orderBy: { updatedAt: 'desc' },
        take: 200,
        include: {
          funnel: { select: { name: true, folder: true } },
          contact: { select: { phone: true, name: true } },
        },
      }),
      prisma.broadcastItem.count(),
      prisma.scheduledAction.count({ where: { status: 'pending' } }),
      prisma.leadEvent.findMany({
        orderBy: { createdAt: 'desc' },
        take: 400,
        select: { createdAt: true, eventType: true },
      }),
      prisma.contact.findMany({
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
    const failed = executions.filter((e) => e.status === 'failed').length;
    const waitingReply = executions.filter((e) => e.status === 'waiting_reply').length;
    const waitingDelay = executions.filter((e) => e.status === 'waiting_delay').length;
    const running = executions.filter((e) => e.status === 'running').length;

    // Build 14-day series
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
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const dateKey = d.toISOString().slice(0, 10);
      const label = `${d.getDate()}/${d.getMonth() + 1}`;
      const dayExecs = executions.filter((e) => e.createdAt.toISOString().slice(0, 10) === dateKey);
      const dayDone = dayExecs.filter((e) => e.status === 'completed').length;
      const dayFail = dayExecs.filter((e) => e.status === 'failed').length;
      const dayFollow = dayExecs.filter((e) => e.status === 'waiting_delay').length;
      const dayReplies = dayExecs.filter((e) => e.status === 'completed' || e.status === 'running').length;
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

    // 7x24 Hourly Heatmap (0=Sun..6=Sat x 00..23h)
    const hourlyHeatmap: number[][] = Array.from({ length: 7 }, () => Array(24).fill(0));
    const timestamps = [
      ...recentEvents.map((e) => e.createdAt),
      ...executions.map((e) => e.createdAt),
    ];
    for (const dt of timestamps) {
      const d = new Date(dt);
      hourlyHeatmap[d.getDay()][d.getHours()] += 1;
    }

    const manualCount = recentEvents.filter((e) => e.eventType === 'note_added').length + broadcastItemsCount;

    return {
      summary: {
        connectedChips: instances.filter((i) => i.status === 'connected').length,
        totalChips: instances.length,
        activeFunnels: funnels.filter((f) => f.active).length,
        totalExecutions: executions.length,
        completed,
        failed,
        followUpsPending: waitingDelay + scheduledPendingCount,
        waitingReply,
        running,
        broadcastItemsCount,
        replyRate:
          executions.length > 0
            ? Math.round(((completed + running) / executions.length) * 100)
            : 0,
      },
      automationSplit: {
        automated: executions.length,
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
