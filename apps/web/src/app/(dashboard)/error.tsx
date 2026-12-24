'use client';

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-[60vh] items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl border border-rose-500/20 bg-zinc-900/80 p-6 text-center">
        <h2 className="text-base font-semibold text-zinc-100">Erro ao carregar esta página</h2>
        <p className="mt-2 text-xs text-zinc-400">
          {error.message || 'Tente recarregar ou volte para o painel principal.'}
        </p>
        <div className="mt-5 flex items-center justify-center gap-2">
          <button
            onClick={reset}
            className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
          >
            Recarregar
          </button>
        </div>
      </div>
    </div>
  );
}
