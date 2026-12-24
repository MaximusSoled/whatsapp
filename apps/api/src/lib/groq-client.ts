import { fetchWithTimeout } from './http.js';

export const DEFAULT_GROQ_MODELS = [
  'openai/gpt-oss-20b',
  'openai/gpt-oss-120b',
  'qwen/qwen3.8-27b',
] as const;

export function getGroqApiKey(): string {
  return (process.env.GROQ_API_KEY || '').trim();
}

export function getGroqCandidateModels(preferLarge = false): string[] {
  const ordered = preferLarge
    ? ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b']
    : ['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'qwen/qwen3.8-27b'];

  return Array.from(
    new Set([
      ...(process.env.GROQ_MODEL ? [process.env.GROQ_MODEL.trim()] : []),
      ...ordered,
    ]),
  );
}

export interface GroqCompletionOptions {
  prompt: string;
  temperature?: number;
  jsonMode?: boolean;
  preferLarge?: boolean;
  timeoutMs?: number;
}

/**
 * Calls Groq chat completions with automatic active-model fallback and timeout protection.
 */
export async function callGroqCompletion(options: GroqCompletionOptions): Promise<string | null> {
  const groqKey = getGroqApiKey();
  if (!groqKey) return null;

  const candidates = getGroqCandidateModels(options.preferLarge);
  const timeoutMs = options.timeoutMs ?? 25_000;

  for (const model of candidates) {
    try {
      const res = await fetchWithTimeout(
        'https://api.groq.com/openai/v1/chat/completions',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${groqKey}`,
          },
          body: JSON.stringify({
            model,
            messages: [{ role: 'user', content: options.prompt }],
            temperature: options.temperature ?? 0.2,
            ...(options.jsonMode ? { response_format: { type: 'json_object' } } : {}),
          }),
        },
        timeoutMs,
      );

      if (res.status === 404 || res.status === 429 || res.status === 413) {
        continue;
      }
      if (!res.ok) return null;

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content?.trim();
      if (content) return content;
    } catch {
      continue;
    }
  }

  return null;
}

/**
 * Transcribes WhatsApp audio via Groq Whisper (`whisper-large-v3-turbo`).
 */
export async function transcribeAudioWithGroq(
  base64: string,
  mimeType: string,
  maxChars = 400,
): Promise<string | null> {
  const groqKey = getGroqApiKey();
  if (!groqKey) return null;

  try {
    const ext = mimeType.includes('mp4') ? 'm4a' : mimeType.includes('mpeg') ? 'mp3' : 'ogg';
    const form = new FormData();
    const blob = new Blob([Buffer.from(base64, 'base64')], { type: mimeType || 'audio/ogg' });
    form.append('file', blob, `audio.${ext}`);
    form.append('model', 'whisper-large-v3-turbo');
    form.append('language', 'pt');

    const res = await fetchWithTimeout(
      'https://api.groq.com/openai/v1/audio/transcriptions',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${groqKey}` },
        body: form,
      },
      35_000,
    );

    if (!res.ok) return null;
    const data = (await res.json()) as { text?: string };
    const transcript = data.text?.trim();
    return transcript ? transcript.slice(0, maxChars) : null;
  } catch {
    return null;
  }
}
