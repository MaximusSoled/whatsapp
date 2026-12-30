import Link from 'next/link';
import type { Metadata } from 'next';
import { ArrowRight, CheckCircle2, MessageSquare, ShieldCheck, Zap } from 'lucide-react';

export const metadata: Metadata = {
  title: 'ZapLaunch — Automação de Grupos e Campanhas no WhatsApp',
  description:
    'Plataforma de campanhas, grupos de lançamento e fluxos de mensagens via WhatsApp Business.',
};

export default function InstitutionalPage() {
  return (
    <main className="flex min-h-screen flex-col justify-between bg-[#09090b] px-4 py-12 text-zinc-100">
      <div className="mx-auto w-full max-w-4xl space-y-10">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800/80 pb-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
              <Zap className="h-5 w-5" />
            </div>
            <div>
              <span className="text-lg font-semibold tracking-tight text-zinc-100">
                ZapLaunch
              </span>
              <p className="text-xs text-zinc-400">
                Automação de Grupos e Campanhas no WhatsApp
              </p>
            </div>
          </div>

          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
          >
            Acessar Painel
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </header>

        {/* Hero */}
        <section className="space-y-4 rounded-2xl border border-zinc-800/80 bg-[#111113] p-6 shadow-2xl sm:p-10">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            Plataforma Oficial de Comunicação e Campanhas
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-100 sm:text-3xl">
            Automação de grupos e campanhas organizadas no WhatsApp
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-zinc-300">
            O <strong>ZapLaunch</strong> centraliza fluxos automatizados de mensagens, gestão de
            grupos de lançamento e campanhas autorizadas em conformidade com a LGPD e com a
            Plataforma WhatsApp Business.
          </p>

          <div className="grid gap-4 pt-4 sm:grid-cols-3">
            <div className="rounded-xl border border-zinc-800 bg-[#09090b] p-4">
              <MessageSquare className="mb-2 h-4 w-4 text-emerald-400" />
              <h2 className="text-sm font-semibold text-zinc-100">Fluxos Interativos</h2>
              <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                Jornadas automatizadas com respostas rápidas, pesquisas e segmentação por etiquetas.
              </p>
            </div>
            <div className="rounded-xl border border-zinc-800 bg-[#09090b] p-4">
              <CheckCircle2 className="mb-2 h-4 w-4 text-emerald-400" />
              <h2 className="text-sm font-semibold text-zinc-100">Campanhas Organizadas</h2>
              <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                Controle de grupos, agendamentos e acompanhamento de métricas em tempo real.
              </p>
            </div>
            <div className="rounded-xl border border-zinc-800 bg-[#09090b] p-4">
              <ShieldCheck className="mb-2 h-4 w-4 text-emerald-400" />
              <h2 className="text-sm font-semibold text-zinc-100">Segurança e LGPD</h2>
              <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                Comunicação criptografada e respeito integral à privacidade dos contatos.
              </p>
            </div>
          </div>
        </section>
      </div>

      {/* Footer com Razão Social + CNPJ */}
      <footer className="mx-auto mt-12 w-full max-w-4xl border-t border-zinc-800/80 pt-6 text-xs text-zinc-400">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="space-y-1">
            <p className="font-medium text-zinc-200">
              49.813.244 IVALDO MARQUES BACELAR JUNIOR - ME
            </p>
            <p className="text-zinc-400">CNPJ: 49.813.244/0001-82</p>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-zinc-400">
            <Link href="/privacidade" className="transition hover:text-emerald-400">
              Política de Privacidade
            </Link>
            <span aria-hidden="true">·</span>
            <Link href="/termos" className="transition hover:text-emerald-400">
              Termos de Serviço
            </Link>
            <span aria-hidden="true">·</span>
            <Link href="/exclusao-de-dados" className="transition hover:text-emerald-400">
              Exclusão de Dados
            </Link>
          </div>
        </div>
      </footer>
    </main>
  );
}
