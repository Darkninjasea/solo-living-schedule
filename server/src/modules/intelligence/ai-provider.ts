/**
 * The optional AI provider for Phase 6 features (assistant, report summaries, cooking ideas,
 * photo estimates). The API key stays in the server's environment and is never sent to the
 * browser. Only `anthropic` exists; it is exercised with a stubbed HTTP client in the tests.
 */
import { extractJsonObject, type AssistantTool } from '@sls/shared';
import type { AppConfig } from '../../config/env.ts';
import type { FetchLike } from '../health/health-ai.ts';

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
const MAX_TOOL_ROUNDS = 6;

type Block =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; tool_use_id: string; content: string; is_error?: boolean }
  | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } };

interface ApiMessage {
  role: 'user' | 'assistant';
  content: string | Block[];
}

export interface AiChatResult {
  text: string;
  /** Labels of the tools that ran, in order, without repeats. */
  used: string[];
}

export interface AiProvider {
  readonly name: 'anthropic';
  readonly images: boolean;
  /** One prompt (optionally with images); returns the JSON object in the reply. */
  json(prompt: {
    system: string;
    user: string;
    images?: Array<{ mediaType: string; data: string }>;
    maxTokens?: number;
  }): Promise<unknown>;
  /** A conversation with tools; tools run here, on the server, against the owner's records. */
  chat(opts: {
    system: string;
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    tools: AssistantTool[];
  }): Promise<AiChatResult>;
}

export class AiProviderError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
  }
}

export function createAiProvider(
  config: AppConfig['ai'],
  fetchImpl: FetchLike = fetch,
): AiProvider | null {
  if (config.provider !== 'anthropic' || !config.apiKey) return null;
  const apiKey = config.apiKey;

  async function call(body: Record<string, unknown>) {
    const res = await fetchImpl(ANTHROPIC_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({ model: config.model, ...body }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) throw new AiProviderError(`AI provider answered ${res.status}`, res.status);
    return (await res.json()) as { content?: Block[]; stop_reason?: string };
  }

  const textOf = (content: Block[] = []) =>
    content
      .filter((c): c is Extract<Block, { type: 'text' }> => c.type === 'text')
      .map((c) => c.text)
      .join('');

  return {
    name: 'anthropic',
    images: true,
    async json(prompt) {
      const content: Block[] = [
        ...(prompt.images ?? []).map((img): Block => ({
          type: 'image',
          source: { type: 'base64', media_type: img.mediaType, data: img.data },
        })),
        { type: 'text', text: prompt.user },
      ];
      const body = await call({
        max_tokens: prompt.maxTokens ?? 2000,
        system: prompt.system,
        messages: [{ role: 'user', content }],
      });
      return extractJsonObject(textOf(body.content));
    },
    async chat({ system, messages, tools }) {
      const byName = new Map(tools.map((t) => [t.name, t]));
      const history: ApiMessage[] = messages.map((m) => ({ role: m.role, content: m.content }));
      const used: string[] = [];
      for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
        const body = await call({
          max_tokens: 1500,
          system,
          messages: history,
          // On the last round, no tools: the model must answer with what it has.
          ...(round < MAX_TOOL_ROUNDS && {
            tools: tools.map((t) => ({
              name: t.name,
              description: t.description,
              input_schema: t.inputSchema,
            })),
          }),
        });
        const content = body.content ?? [];
        const calls = content.filter(
          (c): c is Extract<Block, { type: 'tool_use' }> => c.type === 'tool_use',
        );
        if (body.stop_reason !== 'tool_use' || calls.length === 0) {
          return { text: textOf(content).trim(), used };
        }
        history.push({ role: 'assistant', content });
        const results: Block[] = [];
        for (const c of calls) {
          const tool = byName.get(c.name);
          if (tool && !used.includes(tool.label)) used.push(tool.label);
          try {
            if (!tool) throw new Error(`No tool named ${c.name}`);
            const out = await tool.execute(c.input);
            results.push({ type: 'tool_result', tool_use_id: c.id, content: JSON.stringify(out) });
          } catch (error) {
            results.push({
              type: 'tool_result',
              tool_use_id: c.id,
              content: error instanceof Error ? error.message : 'The tool failed',
              is_error: true,
            });
          }
        }
        history.push({ role: 'user', content: results });
      }
      return { text: '', used };
    },
  };
}
