/**
 * AI layer: "statistics first, language model second".
 *
 *  1. stats.ts computes every number deterministically in the browser.
 *  2. Only those aggregates (never window titles or raw logs) are sent to Claude, which is asked
 *     to *narrate* them: what stands out, what is not supported by enough data, and one small
 *     self-experiment for next week.
 *  3. groundingCheck() then verifies that every number in the reply exists in what we sent,
 *     and the panel flags any number it cannot trace back ("hallucination guard").
 *
 * Without an API key the panel falls back to offlineSummary(), a template over the same insights.
 */
import Anthropic from '@anthropic-ai/sdk';
import { Insight } from './stats';
import { Language } from './types';

export const DEFAULT_MODEL = 'claude-opus-5-5';
const KEY_STORAGE = 'digitalday.anthropicApiKey';

/** Models that accept server-side refusal fallbacks (`fallbacks: "default"`). */
const FALLBACK_MODELS = /^claude-(opus-5|opus-5-5|sonnet-5-5|fable-5(-[12])?)$/;

/** The key lives in this browser only; it is never written into the dashboard JSON. */
export const apiKeyStore = {
  get: (): string => {
    try {
      return window.localStorage.getItem(KEY_STORAGE) ?? '';
    } catch {
      return '';
    }
  },
  set: (key: string) => {
    try {
      if (key) {
        window.localStorage.setItem(KEY_STORAGE, key.trim());
      } else {
        window.localStorage.removeItem(KEY_STORAGE);
      }
    } catch {
      // storage disabled: the key just is not remembered
    }
  },
};

export interface Payload {
  period: { from: string; to: string; days: number };
  insights: Array<Pick<Insight, 'id' | 'title' | 'text' | 'n' | 'p' | 'confidence' | 'numbers'>>;
}

export function buildPayload(insights: Insight[], from: number, to: number): Payload {
  return {
    period: {
      from: new Date(from).toISOString().slice(0, 10),
      to: new Date(to).toISOString().slice(0, 10),
      days: Math.max(1, Math.round((to - from) / 86400000)),
    },
    insights: insights.map(({ id, title, text, n, p, confidence, numbers }) => ({ id, title, text, n, p, confidence, numbers })),
  };
}

export function systemPrompt(lang: Language): string {
  return [
    "You narrate pre-computed statistics about a university student's own digital day",
    '(screen time per app, GitHub activity, AI prompts, class schedule, weather, mood).',
    'Rules:',
    '- Use only numbers that appear in the JSON you are given. Do not compute new numbers, and do not round them differently.',
    '- These are observational, single-person data: describe associations, never causes.',
    '- Respect each insight\'s "confidence": "strong" can be stated plainly; "weak" or "none" must be hedged;',
    '  "insufficient" must be named as not enough data yet.',
    '- Be concrete and kind, not preachy.',
    'Format: 3 to 5 short bullet points ("- "), then one line starting with "Experiment:" proposing a small',
    'self-experiment for next week that could test the most interesting association. At most 170 words.',
    lang === 'tr' ? 'Write in Turkish.' : 'Write in English.',
  ].join('\n');
}

export interface AiResult {
  text: string;
  model: string;
  grounding: Grounding;
  refused?: boolean;
}

export async function askClaude(payload: Payload, opts: { apiKey: string; model: string; lang: Language }): Promise<AiResult> {
  const client = new Anthropic({ apiKey: opts.apiKey, dangerouslyAllowBrowser: true, maxRetries: 1 });
  const model = opts.model || DEFAULT_MODEL;
  const useFallbacks = FALLBACK_MODELS.test(model);
  const response = await client.beta.messages.create({
    model,
    max_tokens: 4000,
    output_config: { effort: 'low' },
    ...(useFallbacks ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
    system: systemPrompt(opts.lang),
    messages: [{ role: 'user', content: JSON.stringify(payload) }],
  });
  if (response.stop_reason === 'refusal') {
    return { text: 'The model declined to answer this request.', model: response.model, grounding: emptyGrounding(), refused: true };
  }
  const text = response.content
    .map((b) => (b.type === 'text' ? b.text : ''))
    .join('')
    .trim();
  return { text, model: response.model, grounding: groundingCheck(text, payload) };
}

/** Readable message for the panel from an SDK error. */
export function describeAiError(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) {
    return 'The Anthropic API key was rejected. Check it and try again.';
  }
  if (err instanceof Anthropic.PermissionDeniedError) {
    return 'This API key may not use this model.';
  }
  if (err instanceof Anthropic.NotFoundError) {
    return 'Model not found. Check the model name in the panel options.';
  }
  if (err instanceof Anthropic.RateLimitError) {
    return 'Rate limited by the Anthropic API. Wait a minute and try again.';
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return 'Could not reach the Anthropic API from this browser.';
  }
  if (err instanceof Anthropic.APIError) {
    return `Anthropic API error ${err.status ?? ''}: ${err.message}`;
  }
  return err instanceof Error ? err.message : String(err);
}

// ------------------------------------------------------------ grounding --

export interface Grounding {
  /** numbers found in the AI text */
  checked: number;
  /** numbers that do not match anything we sent */
  ungrounded: string[];
}

const emptyGrounding = (): Grounding => ({ checked: 0, ungrounded: [] });

function collectNumbers(value: unknown, out: number[]) {
  if (typeof value === 'number') {
    out.push(value);
  } else if (typeof value === 'string') {
    for (const m of value.matchAll(/-?\d+(?:[.,]\d+)?/g)) {
      out.push(Number(m[0].replace(',', '.')));
    }
  } else if (Array.isArray(value)) {
    value.forEach((v) => collectNumbers(v, out));
  } else if (value && typeof value === 'object') {
    Object.values(value).forEach((v) => collectNumbers(v, out));
  }
}

/**
 * Every number the model wrote must be traceable to the payload.
 * Small integers (0-10) are exempt: they appear in ordinary prose ("two days", "3 times").
 * Dates and clock times are exempt as well.
 */
export function groundingCheck(text: string, payload: Payload): Grounding {
  const known: number[] = [];
  collectNumbers(payload, known);
  const cleaned = text
    .replace(/\d{4}-\d{2}-\d{2}/g, ' ')
    .replace(/\b\d{1,2}[:.]\d{2}\b(?!\s*(h|saat|%|min|dk))/gi, ' ');
  const ungrounded: string[] = [];
  let checked = 0;
  for (const m of cleaned.matchAll(/(?<![\w.])-?\d+(?:[.,]\d+)?/g)) {
    const raw = m[0];
    const v = Number(raw.replace(',', '.'));
    if (Number.isInteger(v) && Math.abs(v) <= 10) {
      continue;
    }
    checked++;
    const ok = known.some((k) => Math.abs(Math.abs(k) - Math.abs(v)) <= Math.max(0.051, Math.abs(k) * 0.01));
    if (!ok) {
      ungrounded.push(raw);
    }
  }
  return { checked, ungrounded };
}

// ------------------------------------------------------------- offline --

const LABELS: Record<Language, Record<string, string>> = {
  en: {
    strong: 'clear pattern',
    weak: 'possible pattern',
    none: 'no real difference',
    insufficient: 'not enough data yet',
    experiment: 'Experiment: on the next two rainy days, block one hour for a planned task and compare your screen time with this baseline.',
  },
  tr: {
    strong: 'belirgin örüntü',
    weak: 'olası örüntü',
    none: 'anlamlı fark yok',
    insufficient: 'henüz yeterli veri yok',
    experiment: 'Deney: önümüzdeki iki yağmurlu günde bir saati planlı bir işe ayır ve ekran süreni bu referansla karşılaştır.',
  },
};

export function offlineSummary(insights: Insight[], lang: Language): string {
  const L = LABELS[lang];
  const lines = insights.map((i) => `- ${i.text} (${L[i.confidence]}${i.p !== undefined ? `, p=${i.p}` : ''})`);
  return [...lines, L.experiment].join('\n');
}
