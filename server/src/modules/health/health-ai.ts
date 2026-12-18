/**
 * The optional AI provider for the Health Checker. The API key lives only in the server's
 * environment; it is never sent to the browser.
 *
 * Only `anthropic` exists. It has been exercised with a stubbed HTTP client in the tests, not
 * against the live API from this repository's test suite.
 */
import { extractJsonObject } from '@sls/shared';
import type { AppConfig } from '../../config/env.ts';

export interface HealthAiProvider {
  readonly name: 'anthropic';
  /** Sends one prompt and returns the parsed JSON object from the reply. Throws on any failure. */
  complete(prompt: { system: string; user: string }): Promise<unknown>;
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';

export function createHealthAiProvider(
  config: AppConfig['ai'],
  fetchImpl: FetchLike = fetch,
): HealthAiProvider | null {
  if (config.provider !== 'anthropic' || !config.apiKey) return null;
  const apiKey = config.apiKey;
  return {
    name: 'anthropic',
    async complete(prompt) {
      const res = await fetchImpl(ANTHROPIC_URL, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: config.model,
          max_tokens: 1500,
          system: prompt.system,
          messages: [{ role: 'user', content: prompt.user }],
        }),
        signal: AbortSignal.timeout(45_000),
      });
      if (!res.ok) throw new Error(`AI provider answered ${res.status}`);
      const body = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
      const text = (body.content ?? [])
        .filter((c) => c.type === 'text' && typeof c.text === 'string')
        .map((c) => c.text)
        .join('');
      return extractJsonObject(text);
    },
  };
}
