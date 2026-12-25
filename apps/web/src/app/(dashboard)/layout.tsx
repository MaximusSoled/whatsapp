'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  Smartphone,
  Users,
  Send,
  GitBranch,
  UserCheck,
  LogOut,
  Menu,
  X,
  Bot,
  Plug,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';

interface SidebarCampaign {
  id: string;
  name: string;
  status: string;
}

const DOT_COLORS = ['bg-rose-500', 'bg-sky-500', 'bg-emerald-500', 'bg-teal-500', 'bg-amber-500'];

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [checking, setChecking] = useState(true);
  const [campaigns, setCampaigns] = useState<SidebarCampaign[]>([]);
  const [liveRuns, setLiveRuns] = useState(0);

  useEffect(() => {
    let active = true;
    apiFetch('/api/auth/me')
      .then(() => {
        if (!active) return;
        setChecking(false);
        apiFetch<{
          campaigns: SidebarCampaign[];
          summary: { running: number; waitingReply: number };
        }>('/api/analytics/dashboard')
          .then((data) => {
            if (!active || !data) return;
            setCampaigns(data.campaigns || []);
            setLiveRuns((data.summary?.running || 0) + (data.summary?.waitingReply || 0));
          })
          .catch(() => {
            // Non-fatal: keep session alive even if sidebar metrics fail transiently
          });
      })
      .catch(() => {
        if (active) router.push('/login');
      });
    return () => {
      active = false;
    };
  }, [router]);

  async function handleLogout() {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    router.push('/login');
  }

  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#09090b] text-xs text-zinc-500">
        Carregando workspace...
      </div>
    );
  }

  const navLinkClass = (active: boolean) =>
    `flex items-center justify-between rounded-lg px-2.5 py-1.5 text-[13px] transition ${
      active
        ? 'bg-zinc-800/80 font-medium text-zinc-100'
        : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
    }`;

  return (
    <div className="flex min-h-screen bg-[#09090b] text-zinc-100">
      {/* Mobile Header */}
      <div className="fixed inset-x-0 top-0 z-30 flex items-center justify-between border-b border-zinc-800/80 bg-[#0c0c0e] px-4 py-3 md:hidden">
        <span className="text-sm font-semibold tracking-tight text-zinc-100">ZapLaunch</span>
        <button
          onClick={() => setSidebarOpen(!sidebarOpen)}
          aria-label={sidebarOpen ? 'Fechar menu lateral' : 'Abrir menu lateral'}
          className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800"
        >
          {sidebarOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile Backdrop */}
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-30 bg-black/60 backdrop-blur-xs md:hidden"
          aria-hidden="true"
        />
      )}

      {/* Linear / Paperclip-inspired Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-60 shrink-0 flex-col border-r border-zinc-800/80 bg-[#0c0c0e] transition-transform md:static md:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-14 items-center justify-between px-4 border-b border-zinc-800/60">
          <div className="flex items-center gap-2.5">
            <div className="flex h-6 w-6 items-center justify-center rounded-md bg-emerald-500 text-xs font-bold text-zinc-950">
              Z
            </div>
            <span className="text-sm font-semibold tracking-tight text-zinc-100">ZapLaunch</span>
          </div>
          <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium text-zinc-400">
            PRO
          </span>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-3 py-4">
          {/* Visão Geral */}
          <div className="space-y-0.5">
            <Link
              href="/dashboard"
              onClick={() => setSidebarOpen(false)}
              className={navLinkClass(pathname === '/dashboard')}
            >
              <span className="flex items-center gap-2.5">
                <LayoutDashboard className="h-4 w-4 text-zinc-400" />
                Dashboard
              </span>
              {liveRuns > 0 && (
                <span className="flex items-center gap-1 text-[11px] font-medium text-sky-400">
                  <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
                  {liveRuns} live
                </span>
              )}
            </Link>
          </div>

          {/* DevGrupos */}
          <div className="space-y-1">
            <div className="flex items-center justify-between px-2.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-400/80">
              <span>DevGrupos · Grupos</span>
              <Link href="/campaigns" className="text-zinc-400 hover:text-zinc-200">
                +
              </Link>
            </div>
            <div className="space-y-0.5">
              <Link
                href="/campaigns"
                onClick={() => setSidebarOpen(false)}
                className={navLinkClass(pathname === '/campaigns')}
              >
                <span className="flex items-center gap-2.5">
                  <Users className="h-4 w-4 text-zinc-400" />
                  Campanhas &amp; Grupos
                </span>
              </Link>
              {campaigns.map((c, idx) => (
                <Link
                  key={c.id}
                  href={`/campaigns/${c.id}`}
                  onClick={() => setSidebarOpen(false)}
                  className={navLinkClass(pathname === `/campaigns/${c.id}`)}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <span className={`h-2 w-2 rounded-full shrink-0 ${DOT_COLORS[idx % DOT_COLORS.length]}`} />
                    <span className="truncate">{c.name}</span>
                  </span>
                </Link>
              ))}
            </div>
          </div>

          {/* DevFunil */}
          <div className="space-y-1">
            <div className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-sky-400/80">
              DevFunil · 1x1 &amp; CRM
            </div>
            <div className="space-y-0.5">
              <Link
                href="/funnels"
                onClick={() => setSidebarOpen(false)}
                className={navLinkClass(pathname.startsWith('/funnels'))}
              >
                <span className="flex items-center gap-2.5">
                  <GitBranch className="h-4 w-4 text-zinc-400" />
                  Funis 1x1
                </span>
              </Link>
              <Link
                href="/integrations"
                onClick={() => setSidebarOpen(false)}
                className={navLinkClass(pathname.startsWith('/integrations'))}
              >
                <span className="flex items-center gap-2.5">
                  <Plug className="h-4 w-4 text-amber-400" />
                  Integrações &amp; Checkout
                </span>
              </Link>
              <Link
                href="/leads"
                onClick={() => setSidebarOpen(false)}
                className={navLinkClass(pathname.startsWith('/leads'))}
              >
                <span className="flex items-center gap-2.5">
                  <UserCheck className="h-4 w-4 text-zinc-400" />
                  Leads &amp; Kanban
                </span>
              </Link>
              <Link
                href="/tasks"
                onClick={() => setSidebarOpen(false)}
                className={navLinkClass(pathname.startsWith('/tasks'))}
              >
                <span className="flex items-center gap-2.5">
                  <Bot className="h-4 w-4 text-emerald-400" />
                  Tarefas IA
                </span>
              </Link>
            </div>
          </div>

          {/* Disparador & Infra */}
          <div className="space-y-1">
            <div className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Disparador &amp; Infra
            </div>
            <div className="space-y-0.5">
              <Link
                href="/broadcasts"
                onClick={() => setSidebarOpen(false)}
                className={navLinkClass(pathname === '/broadcasts')}
              >
                <span className="flex items-center gap-2.5">
                  <Send className="h-4 w-4 text-zinc-400" />
                  Disparador 1x1
                </span>
              </Link>
              <Link
                href="/instances"
                onClick={() => setSidebarOpen(false)}
                className={navLinkClass(pathname === '/instances')}
              >
                <span className="flex items-center gap-2.5">
                  <Smartphone className="h-4 w-4 text-zinc-400" />
                  Chips QR Code
                </span>
              </Link>
            </div>
          </div>
        </div>

        <div className="border-t border-zinc-800/60 p-3">
          <button
            onClick={handleLogout}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] text-zinc-400 transition hover:bg-zinc-900 hover:text-rose-400"
          >
            <LogOut className="h-4 w-4" />
            Sair
          </button>
        </div>
      </aside>

      {/* Main content */}
      <main className="flex-1 min-w-0 w-full max-w-[1320px] px-4 py-6 pt-20 sm:px-6 md:px-8 md:pt-7">{children}</main>
    </div>
  );
}
