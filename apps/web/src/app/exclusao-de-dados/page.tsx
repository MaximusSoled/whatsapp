import Link from 'next/link';
import type { Metadata } from 'next';
import { ArrowLeft, Trash2 } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Exclusão de Dados do Usuário — ZapLaunch',
  description:
    'Instruções claras para desconectar o WhatsApp Business e solicitar a exclusão de dados no ZapLaunch.',
};

export default function ExclusaoDeDadosPage() {
  return (
    <main className="min-h-screen bg-[#09090b] px-4 py-12 text-zinc-100">
      <div className="mx-auto max-w-3xl space-y-8 rounded-2xl border border-zinc-800/80 bg-[#111113] p-6 shadow-2xl sm:p-10">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800/80 pb-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
              <Trash2 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
                Exclusão de Dados do Usuário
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
            <h2 className="text-base font-semibold text-zinc-100">
              1. Como desconectar sua conta e revogar o acesso
            </h2>
            <p>
              Você pode encerrar a integração do seu número com o <strong>ZapLaunch</strong> a
              qualquer momento seguindo os passos abaixo:
            </p>
            <ol className="list-decimal space-y-1.5 pl-5 text-zinc-300">
              <li>
                Acesse o painel em{' '}
                <Link href="/instances" className="text-emerald-400 underline hover:text-emerald-300">
                  Conexões WhatsApp
                </Link>{' '}
                e exclua a conexão do número desejado.
              </li>
              <li>
                Caso tenha conectado via Login do Facebook / Meta, acesse as configurações da sua
                conta Facebook/Meta em{' '}
                <strong>Configurações e privacidade → Integrações comerciais</strong>, localize o
                aplicativo <strong>ZapLaunch</strong> e clique em <strong>Remover</strong>.
              </li>
            </ol>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-zinc-100">
              2. Como solicitar a exclusão definitiva dos dados
            </h2>
            <p>
              Para solicitar a remoção completa de dados de conta, contatos, etiquetas, histórico de
              mensagens e registros vinculados ao seu número ou e-mail:
            </p>
            <ul className="list-disc space-y-1.5 pl-5 text-zinc-300">
              <li>
                Envie uma solicitação ao administrador da plataforma informando o{' '}
                <strong>e-mail da conta</strong> e/ou o <strong>número de WhatsApp</strong>{' '}
                conectado.
              </li>
              <li>
                Após a confirmação da titularidade, todos os registros pessoais serão removidos ou
                anonimizados definitivamente em até <strong>15 dias úteis</strong>, ressalvadas
                apenas obrigações legais de guarda.
              </li>
            </ul>
          </section>

          <section className="rounded-xl border border-zinc-800 bg-[#09090b] p-5 text-xs text-zinc-400">
            Consulte também nossa{' '}
            <Link href="/privacidade" className="text-emerald-400 underline hover:text-emerald-300">
              Política de Privacidade
            </Link>{' '}
            e os{' '}
            <Link href="/termos" className="text-emerald-400 underline hover:text-emerald-300">
              Termos de Serviço
            </Link>
            .
          </section>
        </div>
      </div>
    </main>
  );
}
