'use client';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="pt-BR">
      <body className="flex min-h-screen items-center justify-center bg-[#09090b] p-6 text-zinc-100">
        <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900/80 p-6 text-center shadow-2xl">
          <h2 className="text-lg font-semibold text-zinc-100">Algo saiu do esperado</h2>
          <p className="mt-2 text-xs text-zinc-400">
            {error.message || 'Ocorreu um erro inesperado na interface.'}
          </p>
          <button
            onClick={reset}
            className="mt-5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
          >
            Tentar novamente
          </button>
        </div>
      </body>
    </html>
  );
}
