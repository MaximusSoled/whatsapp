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
  Tag,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { ProjectProvider, useProject } from '@/components/projects/ProjectContext';
import { ProjectSwitcher } from '@/components/projects/ProjectSwitcher';

function DashboardShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { activeProjectId, loading: projectLoading } = useProject();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [liveRuns, setLiveRuns] = useState(0);
  const [connectedChips, setConnectedChips] = useState<number | null>(null);

  useEffect(() => {
    if (projectLoading) return;
    let active = true;
    setLiveRuns(0);
    setConnectedChips(null);

    apiFetch<{
      summary: { running: number; waitingReply: number; connectedChips?: number };
    }>('/api/analytics/dashboard')
      .then((data) => {
        if (!active || !data) return;
        setLiveRuns((data.summary?.running || 0) + (data.summary?.waitingReply || 0));
        setConnectedChips(data.summary?.connectedChips ?? 0);
      })
      .catch(() => {
        // Non-fatal: keep session alive even if sidebar metrics fail transiently
      });

    return () => {
      active = false;
    };
  }, [activeProjectId, projectLoading]);

  async function handleLogout() {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    router.push('/login');
  }

  const navLinkClass = (active: boolean) =>
    `group flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[13px] transition ${
      active
        ? 'bg-zinc-800/85 font-medium text-zinc-100 ring-1 ring-inset ring-zinc-700/60'
        : 'text-zinc-400 hover:bg-zinc-900/90 hover:text-zinc-200'
    }`;

  const iconClass = (active: boolean) =>
    `h-4 w-4 shrink-0 transition ${active ? 'text-emerald-400' : 'text-zinc-500 group-hover:text-zinc-300'}`;

  return (
    <div className="flex min-h-screen bg-[#09090b] text-zinc-100">
      {/* Mobile Header */}
      <div className="fixed inset-x-0 top-0 z-30 flex items-center justify-between border-b border-zinc-800/80 bg-[#0c0c0e] px-4 py-3 md:hidden">
        <div className="flex items-center gap-2">
          <div className="flex h-6 w-6 items-center justify-center rounded-md bg-emerald-500 text-xs font-bold text-zinc-950">
            Z
          </div>
          <span className="text-sm font-semibold tracking-tight text-zinc-100">ZapLaunch</span>
        </div>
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

      {/* Clean Fixed Monochrome Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-60 shrink-0 flex-col border-r border-zinc-800/80 bg-[#0c0c0e] transition-transform md:static md:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-14 items-center justify-between border-b border-zinc-800/60 px-4">
          <Link href="/dashboard" className="flex items-center gap-2.5">
            <div className="flex h-6 w-6 items-center justify-center rounded-md bg-emerald-500 text-xs font-bold text-zinc-950">
              Z
            </div>
            <span className="text-sm font-semibold tracking-tight text-zinc-100">ZapLaunch</span>
          </Link>
          <span className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-medium text-zinc-400">
            PRO
          </span>
        </div>

        <div className="border-b border-zinc-800/60 px-3 py-2.5">
          <ProjectSwitcher onSwitch={() => setSidebarOpen(false)} />
        </div>

        <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-5">
          {/* Operação Principal */}
          <div className="space-y-1">
            <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Operação
            </p>
            <Link
              href="/dashboard"
              onClick={() => setSidebarOpen(false)}
              className={navLinkClass(pathname === '/dashboard')}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <LayoutDashboard className={iconClass(pathname === '/dashboard')} />
                <span className="truncate">Início</span>
              </span>
              {liveRuns > 0 && (
                <span className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-medium text-emerald-400">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  {liveRuns}
                </span>
              )}
            </Link>

            <Link
              href="/campaigns"
              onClick={() => setSidebarOpen(false)}
              className={navLinkClass(pathname.startsWith('/campaigns'))}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <Users className={iconClass(pathname.startsWith('/campaigns'))} />
                <span className="truncate">Grupos &amp; Lançamentos</span>
              </span>
            </Link>

            <Link
              href="/funnels"
              onClick={() => setSidebarOpen(false)}
              className={navLinkClass(pathname.startsWith('/funnels'))}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <GitBranch className={iconClass(pathname.startsWith('/funnels'))} />
                <span className="truncate">Funis 1x1</span>
              </span>
            </Link>

            <Link
              href="/broadcasts"
              onClick={() => setSidebarOpen(false)}
              className={navLinkClass(pathname === '/broadcasts')}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <Send className={iconClass(pathname === '/broadcasts')} />
                <span className="truncate">Disparador 1x1</span>
              </span>
            </Link>
          </div>

          {/* CRM & Vendas */}
          <div className="space-y-1">
            <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              CRM &amp; Vendas
            </p>
            <Link
              href="/leads"
              onClick={() => setSidebarOpen(false)}
              className={navLinkClass(pathname.startsWith('/leads'))}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <UserCheck className={iconClass(pathname.startsWith('/leads'))} />
                <span className="truncate">Leads &amp; Pipeline</span>
              </span>
            </Link>

            <Link
              href="/tags"
              onClick={() => setSidebarOpen(false)}
              className={navLinkClass(pathname.startsWith('/tags'))}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <Tag className={iconClass(pathname.startsWith('/tags'))} />
                <span className="truncate">Etiquetas</span>
              </span>
            </Link>

            <Link
              href="/integrations"
              onClick={() => setSidebarOpen(false)}
              className={navLinkClass(pathname.startsWith('/integrations'))}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <Plug className={iconClass(pathname.startsWith('/integrations'))} />
                <span className="truncate">Integrações</span>
              </span>
            </Link>
          </div>

          {/* Assistente (feature flag) */}
          {process.env.NEXT_PUBLIC_ENABLE_MONITOR_IA === 'true' && (
            <div className="space-y-1">
              <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Assistente
              </p>
              <Link
                href="/tasks"
                onClick={() => setSidebarOpen(false)}
                className={navLinkClass(pathname.startsWith('/tasks'))}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Bot className={iconClass(pathname.startsWith('/tasks'))} />
                  <span className="truncate">Monitor IA</span>
                </span>
              </Link>
            </div>
          )}
        </nav>

        {/* Footer: WhatsApp Connections + Logout */}
        <div className="space-y-2 border-t border-zinc-800/70 p-3">
          <Link
            href="/instances"
            onClick={() => setSidebarOpen(false)}
            className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs transition ${
              pathname === '/instances'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-zinc-100'
                : 'border-zinc-800/90 bg-[#111114] text-zinc-300 hover:border-zinc-700 hover:bg-zinc-900'
            }`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <Smartphone className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
              <span className="truncate font-medium">WhatsApp</span>
            </span>
            {connectedChips === null ? (
              <span className="h-2 w-2 rounded-full bg-zinc-600" />
            ) : connectedChips > 0 ? (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-400">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                {connectedChips} online
              </span>
            ) : (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                Conectar
              </span>
            )}
          </Link>

          <button
            onClick={handleLogout}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12.5px] text-zinc-400 transition hover:bg-zinc-900 hover:text-rose-400"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sair
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="min-w-0 flex-1 overflow-x-hidden px-4 pb-10 pt-20 md:px-8 md:pt-8">
        {projectLoading ? (
          <div className="flex min-h-[40vh] items-center justify-center text-xs text-zinc-500">
            Carregando cliente...
          </div>
        ) : (
          <div
            key={activeProjectId ?? 'default'}
            className="mx-auto w-full min-w-0 max-w-[1360px]"
          >
            {children}
          </div>
        )}
      </main>
    </div>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let active = true;
    apiFetch('/api/auth/me')
      .then(() => {
        if (active) setChecking(false);
      })
      .catch(() => {
        if (active) router.push('/login');
      });
    return () => {
      active = false;
    };
  }, [router]);

  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#09090b] text-xs text-zinc-500">
        Carregando seu painel...
      </div>
    );
  }

  return (
    <ProjectProvider>
      <DashboardShell>{children}</DashboardShell>
    </ProjectProvider>
  );
}
