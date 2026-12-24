import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#09090b] p-6 text-zinc-100">
      <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900/70 p-6 text-center">
        <p className="text-xs font-medium uppercase tracking-wider text-emerald-400">404</p>
        <h1 className="mt-2 text-lg font-semibold text-zinc-100">Página não encontrada</h1>
        <p className="mt-1.5 text-xs text-zinc-400">
          O endereço acessado não existe ou foi movido.
        </p>
        <Link
          href="/dashboard"
          className="mt-5 inline-flex rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
        >
          Ir para o Dashboard
        </Link>
      </div>
    </div>
  );
}
