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
  const [connectedChips, setConnectedChips] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    apiFetch('/api/auth/me')
      .then(() => {
        if (!active) return;
        setChecking(false);
        apiFetch<{
          campaigns: SidebarCampaign[];
          summary: { running: number; waitingReply: number; connectedChips?: number };
        }>('/api/analytics/dashboard')
          .then((data) => {
            if (!active || !data) return;
            setCampaigns(data.campaigns || []);
            setLiveRuns((data.summary?.running || 0) + (data.summary?.waitingReply || 0));
            setConnectedChips(data.summary?.connectedChips ?? 0);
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
        Carregando seu painel...
      </div>
    );
  }

  const navLinkClass = (active: boolean) =>
    `flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[13px] transition ${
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

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-60 shrink-0 flex-col border-r border-zinc-800/80 bg-[#0c0c0e] transition-transform md:static md:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-14 items-center justify-between border-b border-zinc-800/60 px-4">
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

        <div className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
          {/* Início & WhatsApp */}
          <div className="space-y-0.5">
            <Link
              href="/dashboard"
              onClick={() => setSidebarOpen(false)}
              className={navLinkClass(pathname === '/dashboard')}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <LayoutDashboard className="h-4 w-4 shrink-0 text-zinc-400" />
                <span className="truncate">Início</span>
              </span>
              {liveRuns > 0 && (
                <span className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-medium text-sky-400">
                  <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
                  {liveRuns}
                </span>
              )}
            </Link>

            <Link
              href="/instances"
              onClick={() => setSidebarOpen(false)}
              className={navLinkClass(pathname === '/instances')}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <Smartphone className="h-4 w-4 shrink-0 text-zinc-400" />
                <span className="truncate">WhatsApp Conectado</span>
              </span>
              {connectedChips !== null &&
                (connectedChips > 0 ? (
                  <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-400">
                    {connectedChips} online
                  </span>
                ) : (
                  <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                    Conectar
                  </span>
                ))}
            </Link>
          </div>

          {/* Grupos & Lançamentos */}
          <div className="space-y-1">
            <div className="flex items-center justify-between px-2.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-400/80">
              <span>Grupos &amp; Lançamentos</span>
              <Link href="/campaigns" className="text-zinc-400 hover:text-zinc-200" title="Nova campanha">
                +
              </Link>
            </div>
            <div className="space-y-0.5">
              <Link
                href="/campaigns"
                onClick={() => setSidebarOpen(false)}
                className={navLinkClass(pathname === '/campaigns')}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Users className="h-4 w-4 shrink-0 text-zinc-400" />
                  <span className="truncate">Campanhas &amp; Grupos</span>
                </span>
              </Link>
              {campaigns.map((c, idx) => (
                <Link
                  key={c.id}
                  href={`/campaigns/${c.id}`}
                  onClick={() => setSidebarOpen(false)}
                  className={navLinkClass(pathname === `/campaigns/${c.id}`)}
                >
                  <span className="flex min-w-0 items-center gap-2.5 truncate">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${DOT_COLORS[idx % DOT_COLORS.length]}`} />
                    <span className="truncate">{c.name}</span>
                  </span>
                </Link>
              ))}
            </div>
          </div>

          {/* Automações 1x1 */}
          <div className="space-y-1">
            <div className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-sky-400/80">
              Automações 1x1
            </div>
            <div className="space-y-0.5">
              <Link
                href="/funnels"
                onClick={() => setSidebarOpen(false)}
                className={navLinkClass(pathname.startsWith('/funnels'))}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <GitBranch className="h-4 w-4 shrink-0 text-zinc-400" />
                  <span className="truncate">Funis Automáticos</span>
                </span>
              </Link>
              <Link
                href="/broadcasts"
                onClick={() => setSidebarOpen(false)}
                className={navLinkClass(pathname === '/broadcasts')}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Send className="h-4 w-4 shrink-0 text-zinc-400" />
                  <span className="truncate">Disparador em Massa</span>
                </span>
              </Link>
            </div>
          </div>

          {/* CRM & Vendas */}
          <div className="space-y-1">
            <div className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-amber-400/80">
              CRM &amp; Vendas
            </div>
            <div className="space-y-0.5">
              <Link
                href="/leads"
                onClick={() => setSidebarOpen(false)}
                className={navLinkClass(pathname.startsWith('/leads'))}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <UserCheck className="h-4 w-4 shrink-0 text-zinc-400" />
                  <span className="truncate">Leads &amp; Pipeline</span>
                </span>
              </Link>
              <Link
                href="/integrations"
                onClick={() => setSidebarOpen(false)}
                className={navLinkClass(pathname.startsWith('/integrations'))}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Plug className="h-4 w-4 shrink-0 text-amber-400" />
                  <span className="truncate">Pagamentos &amp; Checkouts</span>
                </span>
              </Link>
            </div>
          </div>

          {/* Assistente IA */}
          <div className="space-y-1">
            <div className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Assistente IA
            </div>
            <div className="space-y-0.5">
              <Link
                href="/tasks"
                onClick={() => setSidebarOpen(false)}
                className={navLinkClass(pathname.startsWith('/tasks'))}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Bot className="h-4 w-4 shrink-0 text-emerald-400" />
                  <span className="truncate">Tarefas &amp; Monitor IA</span>
                </span>
              </Link>
            </div>
          </div>
        </div>

        <div className="border-t border-zinc-800/60 p-3">
          <button
            onClick={handleLogout}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-zinc-400 transition hover:bg-zinc-900 hover:text-rose-400"
          >
            <LogOut className="h-4 w-4" />
            Sair
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="min-w-0 flex-1 overflow-x-hidden px-4 pb-10 pt-20 md:px-8 md:pt-8">
        <div className="mx-auto w-full min-w-0 max-w-[1320px]">{children}</div>
      </main>
    </div>
  );
}
