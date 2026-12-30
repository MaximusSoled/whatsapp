import Link from 'next/link';
import type { Metadata } from 'next';
import { ArrowLeft, FileText } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Termos de Serviço — ZapLaunch',
  description:
    'Termos de Serviço e condições de uso da plataforma de automação e campanhas ZapLaunch.',
};

export default function TermosPage() {
  return (
    <main className="min-h-screen bg-[#09090b] px-4 py-12 text-zinc-100">
      <div className="mx-auto max-w-3xl space-y-8 rounded-2xl border border-zinc-800/80 bg-[#111113] p-6 shadow-2xl sm:p-10">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800/80 pb-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
                Termos de Serviço
              </h1>
              <p className="text-xs text-zinc-400">
                ZapLaunch · Última atualização: 30 de dezembro de 2026
              </p>
            </div>
          </div>

          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#09090b] px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Voltar ao painel
          </Link>
        </div>

        <div className="space-y-6 text-sm leading-relaxed text-zinc-300">
          <section className="space-y-2">
            <h2 className="text-base font-semibold text-zinc-100">1. Aceitação dos Termos</h2>
            <p>
              Ao acessar ou utilizar o <strong>ZapLaunch</strong>, você concorda com estes Termos de
              Serviço e com a nossa{' '}
              <Link href="/privacidade" className="text-emerald-400 underline hover:text-emerald-300">
                Política de Privacidade
              </Link>
              . Caso não concorde com qualquer condição, não utilize a plataforma.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-zinc-100">2. Descrição do Serviço</h2>
            <p>
              O ZapLaunch fornece ferramentas web para gerenciamento de campanhas, fluxos de
              automação de atendimento, pesquisas e comunicação via WhatsApp em conformidade com as
              regras dos provedores conectados.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-zinc-100">
              3. Responsabilidades do Usuário
            </h2>
            <ul className="list-disc space-y-1.5 pl-5 text-zinc-300">
              <li>
                Manter a confidencialidade de suas credenciais de acesso e tokens vinculados aos
                seus projetos;
              </li>
              <li>
                Obter o consentimento adequado dos contatos antes de iniciar disparos ou automações,
                respeitando a LGPD e as Políticas Comerciais e de Mensagens do WhatsApp / Meta;
              </li>
              <li>
                Não utilizar a plataforma para spam, fraude, conteúdo ilícito ou qualquer atividade
                que viole leis aplicáveis ou termos de terceiros.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-zinc-100">
              4. Disponibilidade e Limitações
            </h2>
            <p>
              Empregamos boas práticas para manter o serviço disponível e seguro, porém integrações
              externas (como a Plataforma WhatsApp Business da Meta) estão sujeitas a regras,
              limites de envio, aprovações e eventuais indisponibilidades dos respectivos
              provedores.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-zinc-100">
              5. Suspensão, Encerramento e Atualizações
            </h2>
            <p>
              O acesso poderá ser suspenso em caso de uso abusivo ou violação destes Termos. Estes
              Termos podem ser atualizados periodicamente, passando a valer a partir de sua
              publicação nesta página. Para exclusão de dados, consulte{' '}
              <Link
                href="/exclusao-de-dados"
                className="text-emerald-400 underline hover:text-emerald-300"
              >
                Exclusão de Dados do Usuário
              </Link>
              .
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}
