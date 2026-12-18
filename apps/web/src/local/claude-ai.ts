/**
 * Claude as the Health Checker's AI, through the artifact's `sample` capability. Claude asks the
 * person for permission on the first call, which is always made from a click.
 */
import { waitForClaude, type ClaudeRuntime } from './backend';
import type { LocalHealthAi } from './health';
import type { LocalAi } from './intelligence';

export type { LocalAi };

interface SampleNamespace {
  json(input: unknown, options?: Record<string, unknown>): Promise<unknown>;
}

let pending: Promise<LocalHealthAi | null> | null = null;

async function resolveSample(): Promise<LocalHealthAi | null> {
  const runtime: ClaudeRuntime | null =
    __SLS_STORAGE__ === 'browser'
      ? ((window as unknown as { claude?: ClaudeRuntime }).claude ?? null)
      : await waitForClaude();
  if (!runtime) return null;
  let sample: SampleNamespace | null;
  try {
    sample = (await runtime.use('sample')) as SampleNamespace | null;
  } catch {
    return null;
  }
  if (!sample || typeof sample.json !== 'function') return null;
  const s = sample;
  return {
    async complete(prompt) {
      try {
        // `sample` takes no separate system prompt and keeps no memory: send everything at once.
        return await s.json(`${prompt.system}\n\n---\n\n${prompt.user}`, {
          modelTier: 'default',
          cache: false,
        });
      } catch (error) {
        const code = (error as { code?: string } | null)?.code;
        // Turned off or refused for this person: stop offering it in this view.
        if (code === 'not_granted' || code === 'sampling_disabled') pending = Promise.resolve(null);
        throw error;
      }
    },
  };
}

/** The AI if Claude can answer in this view, else null. Asked once per page load. */
export function getClaudeHealthAi(): Promise<LocalHealthAi | null> {
  pending ??= resolveSample();
  return pending;
}

// ── Phase 6: the assistant, summaries, cooking ideas and photo estimates ───

interface SampleFn {
  (
    input: unknown,
    options?: Record<string, unknown>,
  ): Promise<{ text: string; truncated?: boolean }>;
  json(input: unknown, options?: Record<string, unknown>): Promise<unknown>;
  limits?: () => Promise<{ images?: boolean }>;
}

let pendingAi: Promise<LocalAi | null> | null = null;

/** Errors that mean Claude is not available in this view: stop offering it until reload. */
function forgetOnRefusal(error: unknown) {
  const code = (error as { code?: string } | null)?.code;
  if (code === 'not_granted' || code === 'sampling_disabled') pendingAi = Promise.resolve(null);
}

async function resolveAi(): Promise<LocalAi | null> {
  const runtime: ClaudeRuntime | null =
    __SLS_STORAGE__ === 'browser'
      ? ((window as unknown as { claude?: ClaudeRuntime }).claude ?? null)
      : await waitForClaude();
  if (!runtime) return null;
  let sample: SampleFn | null;
  try {
    sample = (await runtime.use('sample')) as SampleFn | null;
  } catch {
    return null;
  }
  if (!sample || typeof sample !== 'function' || typeof sample.json !== 'function') return null;
  const s = sample;
  let images: boolean;
  try {
    images = Boolean(s.limits && (await s.limits()).images);
  } catch {
    images = false;
  }
  return {
    images,
    async json(prompt) {
      try {
        return await s.json(`${prompt.system}\n\n---\n\n${prompt.user}`, {
          modelTier: 'default',
          cache: false,
          ...(prompt.images?.length ? { images: prompt.images } : {}),
        });
      } catch (error) {
        forgetOnRefusal(error);
        throw error;
      }
    },
    async chat({ system, messages, tools }) {
      const used: string[] = [];
      // `sample` is memoryless and has no system prompt: the rules lead the first message.
      const input = messages.map((m, i) =>
        i === 0 ? { ...m, content: `${system}\n\n---\n\n${m.content}` } : m,
      );
      try {
        const out = await s(input, {
          modelTier: 'default',
          cache: false,
          tools: tools.map((t) => ({
            name: t.name,
            description: t.description,
            inputSchema: t.inputSchema,
            async execute(args: unknown) {
              if (!used.includes(t.label)) used.push(t.label);
              return t.execute(args);
            },
          })),
        });
        return { text: (out.text ?? '').trim(), used };
      } catch (error) {
        forgetOnRefusal(error);
        throw error;
      }
    },
  };
}

/** Claude for Phase 6 features if it can answer in this view, else null. Asked once per load. */
export function getClaudeAi(): Promise<LocalAi | null> {
  pendingAi ??= resolveAi();
  return pendingAi;
}
