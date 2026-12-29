import { env } from '../config/env';
import { createLogger } from '../utils/logger';

const log = createLogger('backup-ai');
const TIMEOUT_MS = 20_000;

interface Provider {
  name: string;
  url: string;
  model: string;
  key: () => string;
}

/** Free services used when Gemini fails, in order. Both accept the same request format. */
const PROVIDERS: Provider[] = [
  {
    name: 'Groq',
    url: 'https://api.groq.com/openai/v1/chat/completions',
    model: 'openai/gpt-oss-120b',
    key: () => env.groqApiKey,
  },
  {
    name: 'Mistral',
    url: 'https://api.mistral.ai/v1/chat/completions',
    model: 'mistral-small-latest',
    key: () => env.mistralApiKey,
  },
];

export const hasBackupAi = () => PROVIDERS.some((p) => p.key());

/** Asks each configured backup in turn. Returns null when none gives a usable answer. Send public data only. */
export async function askBackupAi<T>(
  prompt: string,
  validate: (value: unknown) => T,
  fetchFn: typeof fetch = fetch,
): Promise<T | null> {
  for (const provider of PROVIDERS) {
    const key = provider.key();
    if (!key) continue;
    try {
      const res = await fetchFn(provider.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model: provider.model,
          messages: [{ role: 'user', content: prompt }],
          response_format: { type: 'json_object' },
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) {
        log.warn('Backup AI refused the request', { provider: provider.name, status: res.status });
        continue;
      }
      const body = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const answer = validate(JSON.parse(body.choices?.[0]?.message?.content || ''));
      log.info('Backup AI answered', { provider: provider.name });
      return answer;
    } catch (err) {
      log.warn('Backup AI failed', { provider: provider.name, reason: (err as Error).name });
    }
  }
  return null;
}

/** One small request to each provider, reported in plain words. */
export async function checkBackups(): Promise<string[]> {
  return Promise.all(
    PROVIDERS.map(async ({ name, url, model, key }) => {
      if (!key()) return `${name}: no key in .env`;
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key()}` },
          body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Reply with OK.' }] }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (res.ok) return `${name}: working`;
        if (res.status === 401 || res.status === 403) return `${name}: the key was rejected`;
        if (res.status === 429) return `${name}: key accepted, but the usage limit is reached`;
        return `${name}: failed (code ${res.status})`;
      } catch {
        return `${name}: could not be reached`;
      }
    }),
  );
}
