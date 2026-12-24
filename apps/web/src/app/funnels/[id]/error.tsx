'use client';

import Link from 'next/link';

export default function FunnelEditorError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#09090b] p-6 text-zinc-100">
      <div className="w-full max-w-md rounded-2xl border border-rose-500/20 bg-zinc-900/80 p-6 text-center shadow-2xl">
        <h2 className="text-base font-semibold text-zinc-100">Erro no Editor de Fluxos</h2>
        <p className="mt-2 text-xs text-zinc-400">
          {error.message || 'Ocorreu um erro inesperado ao renderizar o fluxo.'}
        </p>
        <div className="mt-5 flex items-center justify-center gap-2">
          <button
            onClick={reset}
            className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
          >
            Tentar novamente
          </button>
          <Link
            href="/funnels"
            className="rounded-lg border border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800"
          >
            Voltar aos Funis
          </Link>
        </div>
      </div>
    </div>
  );
}
