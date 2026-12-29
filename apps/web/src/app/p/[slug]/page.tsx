'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { ArrowRight, CheckCircle2, Loader2, ShieldCheck, AlertCircle } from 'lucide-react';

interface PublicSurveyQuestion {
  id: string;
  label: string;
  type: 'single_choice' | 'short_text' | 'long_text';
  required: boolean;
  placeholder?: string;
  options?: Array<{ id: string; label: string }>;
}

interface PublicSurveyData {
  slug: string;
  campaignName: string;
  title: string;
  subtitle: string;
  buttonText: string;
  thankYouTitle: string;
  thankYouMessage: string;
  redirectUrl: string | null;
  questions: PublicSurveyQuestion[];
}

function formatBrPhoneInput(value: string): string {
  let digits = value.replace(/\D/g, '');
  if (digits.length >= 12 && digits.startsWith('55')) {
    digits = digits.slice(2);
  }
  const d = digits.slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

export default function PublicSurveyPage() {
  const { slug } = useParams<{ slug: string }>();
  const [survey, setSurvey] = useState<PublicSurveyData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [done, setDone] = useState<{
    thankYouTitle: string;
    thankYouMessage: string;
    redirectUrl: string | null;
  } | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const qs = new URLSearchParams(window.location.search);
      const qPhone = qs.get('phone') || qs.get('whatsapp') || '';
      const qName = qs.get('name') || qs.get('nome') || '';
      if (qPhone) setPhone(formatBrPhoneInput(qPhone));
      if (qName) setName(qName.slice(0, 120));
    }
    let active = true;
    fetch(`/api/public/surveys/${encodeURIComponent(slug)}`)
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || 'Pesquisa indisponível.');
        if (active) setSurvey(json.survey);
      })
      .catch((err) => {
        if (active) setLoadError(err instanceof Error ? err.message : 'Pesquisa não encontrada.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  const totalSteps = (survey?.questions.length || 0) + 2; // name + phone + questions
  const answeredCount =
    (name.trim() ? 1 : 0) +
    (phone.replace(/\D/g, '').length >= 10 ? 1 : 0) +
    (survey?.questions.filter((q) => Boolean(answers[q.id]?.trim())).length || 0);
  const progressPct = totalSteps > 0 ? Math.min(100, Math.round((answeredCount / totalSteps) * 100)) : 0;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!survey) return;
    setSubmitError('');

    const cleanPhone = phone.replace(/\D/g, '');
    if (cleanPhone.length < 10) {
      setSubmitError('Informe seu WhatsApp completo com DDD.');
      return;
    }

    for (const q of survey.questions) {
      if (q.required && !answers[q.id]?.trim()) {
        setSubmitError(`Responda a pergunta: "${q.label}"`);
        return;
      }
    }

    const params = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
    setSubmitting(true);
    try {
      const res = await fetch(`/api/public/surveys/${encodeURIComponent(slug)}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          phone: cleanPhone,
          email: email.trim() || undefined,
          answers,
          utm: {
            utmSource: params.get('utm_source') || undefined,
            utmMedium: params.get('utm_medium') || undefined,
            utmCampaign: params.get('utm_campaign') || undefined,
            utmContent: params.get('utm_content') || undefined,
          },
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Erro ao enviar respostas.');
      setDone({
        thankYouTitle: json.thankYouTitle || survey.thankYouTitle,
        thankYouMessage: json.thankYouMessage || survey.thankYouMessage,
        redirectUrl: json.redirectUrl || survey.redirectUrl,
      });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Erro ao enviar pesquisa.');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#09090b] p-4 text-zinc-400">
        <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
      </main>
    );
  }

  if (loadError || !survey) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#09090b] p-4">
        <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-[#111114] p-8 text-center">
          <AlertCircle className="mx-auto h-8 w-8 text-amber-400" />
          <h1 className="mt-3 text-base font-semibold text-zinc-100">Pesquisa indisponível</h1>
          <p className="mt-1.5 text-xs text-zinc-400">{loadError || 'O link informado não está ativo.'}</p>
        </div>
      </main>
    );
  }

  if (done) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#09090b] p-4">
        <div className="w-full max-w-md space-y-5 rounded-2xl border border-emerald-500/25 bg-[#111114] p-8 text-center shadow-2xl">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400">
            <CheckCircle2 className="h-7 w-7" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-semibold tracking-tight text-zinc-100">{done.thankYouTitle}</h1>
            <p className="text-sm leading-relaxed text-zinc-400">{done.thankYouMessage}</p>
          </div>
          {done.redirectUrl && /^https?:\/\//i.test(done.redirectUrl.trim()) && (
            <a
              href={done.redirectUrl.trim()}
              rel="noopener noreferrer"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400"
            >
              Continuar <ArrowRight className="h-4 w-4" />
            </a>
          )}
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#09090b] text-zinc-100">
      {/* Top sticky progress bar */}
      <div className="sticky top-0 z-10 border-b border-zinc-800/80 bg-[#0c0c0e]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-xl items-center justify-between px-4 py-3 text-[11px] text-zinc-400">
          <span className="truncate font-medium text-zinc-200">{survey.campaignName}</span>
          <span className="shrink-0 font-mono tabular-nums text-emerald-400">{progressPct}%</span>
        </div>
        <div className="h-1 w-full bg-zinc-900">
          <div
            className="h-full bg-emerald-500 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      <div className="mx-auto max-w-xl px-4 py-8 pb-16">
        <div className="mb-6 space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-100">{survey.title}</h1>
          {survey.subtitle && (
            <p className="text-sm leading-relaxed text-zinc-400">{survey.subtitle}</p>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Contact identification block */}
          <div className="space-y-4 rounded-2xl border border-zinc-800/90 bg-[#111114] p-5">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                Seu nome <span className="text-rose-400">*</span>
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Como você prefere ser chamado(a)?"
                className="w-full rounded-xl border border-zinc-800 bg-[#09090b] px-3.5 py-2.5 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                Seu WhatsApp (mesmo número que está no grupo) <span className="text-rose-400">*</span>
              </label>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(formatBrPhoneInput(e.target.value))}
                placeholder="(11) 99999-9999"
                className="w-full rounded-xl border border-zinc-800 bg-[#09090b] px-3.5 py-2.5 font-mono text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                E-mail (opcional)
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="voce@exemplo.com"
                className="w-full rounded-xl border border-zinc-800 bg-[#09090b] px-3.5 py-2.5 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-emerald-500"
              />
            </div>
          </div>

          {/* Dynamic Questions */}
          {survey.questions.map((q, idx) => (
            <div key={q.id} className="space-y-3 rounded-2xl border border-zinc-800/90 bg-[#111114] p-5">
              <p className="text-sm font-medium leading-snug text-zinc-100">
                <span className="mr-2 font-mono text-xs text-emerald-400">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                {q.label}
                {q.required && <span className="ml-1 text-rose-400">*</span>}
              </p>

              {q.type === 'single_choice' && q.options && (
                <div className="space-y-2">
                  {q.options.map((opt) => {
                    const selected = answers[q.id] === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: opt.id }))}
                        className={`flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm transition ${
                          selected
                            ? 'border-emerald-500/70 bg-emerald-500/10 text-zinc-50'
                            : 'border-zinc-800 bg-[#09090b] text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        <span
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                            selected ? 'border-emerald-400 bg-emerald-500' : 'border-zinc-600'
                          }`}
                        >
                          {selected && <span className="h-1.5 w-1.5 rounded-full bg-zinc-950" />}
                        </span>
                        <span className="min-w-0 flex-1">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {q.type === 'short_text' && (
                <input
                  type="text"
                  required={q.required}
                  value={answers[q.id] || ''}
                  onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                  placeholder={q.placeholder || 'Digite sua resposta...'}
                  className="w-full rounded-xl border border-zinc-800 bg-[#09090b] px-3.5 py-2.5 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-emerald-500"
                />
              )}

              {q.type === 'long_text' && (
                <textarea
                  rows={3}
                  required={q.required}
                  value={answers[q.id] || ''}
                  onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                  placeholder={q.placeholder || 'Escreva aqui...'}
                  className="w-full rounded-xl border border-zinc-800 bg-[#09090b] px-3.5 py-2.5 text-sm leading-relaxed text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-emerald-500"
                />
              )}
            </div>
          ))}

          {submitError && (
            <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
              {submitError}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-3.5 text-sm font-semibold text-zinc-950 shadow-lg shadow-emerald-500/10 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Enviando...
              </>
            ) : (
              <>
                {survey.buttonText} <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>

          <p className="flex items-center justify-center gap-1.5 text-[11px] text-zinc-500">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500/70" />
            Seus dados são usados apenas para personalizar este evento.
          </p>
        </form>
      </div>
    </main>
  );
}
