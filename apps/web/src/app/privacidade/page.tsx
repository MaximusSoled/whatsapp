import Link from 'next/link';
import type { Metadata } from 'next';
import { ArrowLeft, ShieldCheck } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Política de Privacidade — ZapLaunch',
  description:
    'Política de Privacidade, tratamento de dados (LGPD) e instruções de exclusão de dados do ZapLaunch.',
};

export default function PrivacidadePage() {
  return (
    <main className="min-h-screen bg-[#09090b] px-4 py-12 text-zinc-100">
      <div className="mx-auto max-w-3xl space-y-8 rounded-2xl border border-zinc-800/80 bg-[#111113] p-6 shadow-2xl sm:p-10">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800/80 pb-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
                Política de Privacidade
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
            <h2 className="text-base font-semibold text-zinc-100">1. Visão Geral</h2>
            <p>
              O <strong>ZapLaunch</strong> respeita a privacidade de seus usuários e dos contatos
              atendidos por meio da plataforma. Esta Política de Privacidade descreve como
              coletamos, utilizamos, armazenamos e protegemos informações pessoais em conformidade
              com a Lei Geral de Proteção de Dados (LGPD — Lei nº 13.709/2018) e com as políticas
              da Plataforma WhatsApp Business da Meta.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-zinc-100">2. Dados Coletados</h2>
            <ul className="list-disc space-y-1.5 pl-5 text-zinc-300">
              <li>
                <strong>Dados de conta do operador:</strong> nome, e-mail de acesso e credenciais
                autenticadas para gerenciamento dos projetos e campanhas.
              </li>
              <li>
                <strong>Dados de conexão WhatsApp:</strong> identificadores da conta comercial,
                números de telefone conectados e tokens de acesso autorizados pelo titular para
                envio e recebimento de mensagens.
              </li>
              <li>
                <strong>Dados de contatos e interações:</strong> número de WhatsApp, nome,
                etiquetas, respostas a pesquisas e histórico de mensagens processadas nos fluxos de
                automação configurados pelo usuário.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-zinc-100">3. Finalidade do Uso</h2>
            <p>Os dados são utilizados exclusivamente para:</p>
            <ul className="list-disc space-y-1.5 pl-5 text-zinc-300">
              <li>Autenticar o acesso ao painel administrativo do ZapLaunch;</li>
              <li>
                Executar disparos, automações de atendimento e gerenciamento de campanhas
                autorizadas no WhatsApp;
              </li>
              <li>
                Registrar métricas de entrega, interação e conversão solicitadas pelo controlador
                da conta;
              </li>
              <li>Garantir segurança, prevenção a abusos e cumprimento de obrigações legais.</li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-zinc-100">
              4. Compartilhamento e Segurança
            </h2>
            <p>
              Não vendemos nem alugamos dados pessoais a terceiros. As informações são transmitidas
              apenas aos provedores técnicos estritamente necessários para a entrega das mensagens
              (como a API oficial da Meta Platforms, Inc.) sob comunicação criptografada (HTTPS/TLS)
              e controle de acesso restrito por projeto.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-zinc-100">
              5. Retenção e Direitos do Titular
            </h2>
            <p>
              Os dados são mantidos apenas pelo período necessário para a prestação do serviço ou
              cumprimento de obrigação legal. O titular pode solicitar a qualquer momento a
              confirmação de tratamento, acesso, correção, portabilidade ou eliminação de seus
              dados pessoais.
            </p>
          </section>

          <section
            id="exclusao-de-dados"
            className="space-y-2 rounded-xl border border-zinc-800 bg-[#09090b] p-5"
          >
            <h2 className="text-base font-semibold text-emerald-400">
              6. Instruções para Exclusão de Dados (Meta / LGPD)
            </h2>
            <p>
              Caso deseje desconectar sua conta do WhatsApp Business ou solicitar a exclusão
              definitiva de seus dados armazenados no ZapLaunch:
            </p>
            <ol className="list-decimal space-y-1.5 pl-5 text-zinc-300">
              <li>
                Acesse o painel em{' '}
                <Link href="/instances" className="text-emerald-400 underline hover:text-emerald-300">
                  Conexões WhatsApp
                </Link>{' '}
                e remova a instância desejada, ou revogue a permissão do aplicativo diretamente nas
                configurações de Integrações Comerciais da sua conta Meta/Facebook.
              </li>
              <li>
                Para exclusão completa de registros de contatos, histórico ou conta de acesso,
                envie uma solicitação ao administrador da plataforma informando o número de
                telefone ou e-mail cadastrado. A remoção é processada em até 15 dias úteis.
              </li>
            </ol>
          </section>
        </div>
      </div>
    </main>
  );
}
