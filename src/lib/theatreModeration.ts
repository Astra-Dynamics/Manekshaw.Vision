import blocklistData from '../../config/moderation-blocklist.json';

export const MAX_BODY_CHARS = 1000;
export const MAX_TITLE_CHARS = 140;
export const RATE_LIMIT_SECONDS = 3;
export const RATE_LIMIT_DAILY_MESSAGES = 100;
export const RATE_LIMIT_DAILY_ROOMS = 2;
export const MIN_ACCOUNT_AGE_HOURS = 24;

export interface ModerationDecision {
  allowed: boolean;
  reason?: string;
  category?: 'length' | 'link_new_account' | 'pii' | 'blocklist' | 'openai' | 'moderation_unavailable';
}

const URL_REGEX =
  /(?:https?:\/\/|www\.|[a-z0-9-]+\.(?:com|net|org|io|co|in|gov|mil|edu|ru|cn|pk|uk|me|info|biz|xyz|tv|ly|gg|app|tech)(?:\/|\b))/i;

const EMAIL_REGEX = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;

// Matches phone-like sequences (>= 8 digits with separators), excluding ISO dates like 2026-12-21
const PHONE_REGEX = /(?:^|[\s(,;:])(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?){2,4}\d{2,4}(?=$|[\s),;.!?])/;
const ISO_DATE_ONLY_REGEX = /^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/;

const LEET_MAP: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  '$': 's',
  '!': 'i',
};

function normalizeLatin(input: string): string {
  return input
    .toLowerCase()
    .replace(/[013457@$!]/g, (ch) => LEET_MAP[ch] || ch)
    .replace(/([a-z])\1{2,}/g, '$1$1');
}

const LATIN_TERMS: string[] = [
  ...(blocklistData.english || []),
  ...(blocklistData.hinglish || []),
].map((t) => t.toLowerCase().trim()).filter(Boolean);

const HINDI_TERMS: string[] = (blocklistData.hindi || [])
  .map((t) => t.trim())
  .filter(Boolean);

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const LATIN_REGEXES = LATIN_TERMS.map(
  (term) => new RegExp(`(?:^|[^a-z0-9])${escapeRegex(term)}(?:$|[^a-z0-9])`, 'i')
);

export function containsBlocklistedTerm(text: string): string | null {
  const normalized = normalizeLatin(text);
  for (let i = 0; i < LATIN_REGEXES.length; i++) {
    if (LATIN_REGEXES[i].test(normalized)) {
      return LATIN_TERMS[i];
    }
  }
  for (const term of HINDI_TERMS) {
    if (text.includes(term)) {
      return term;
    }
  }
  return null;
}

export function containsPhoneOrEmail(text: string): 'email' | 'phone' | null {
  if (EMAIL_REGEX.test(text)) return 'email';
  const match = text.match(PHONE_REGEX);
  if (match) {
    const candidate = match[0].trim();
    const digitsOnly = candidate.replace(/\D/g, '');
    if (!ISO_DATE_ONLY_REGEX.test(candidate) && digitsOnly.length >= 8 && digitsOnly.length <= 15) {
      return 'phone';
    }
  }
  return null;
}

export function containsLink(text: string): boolean {
  return URL_REGEX.test(text);
}

export function isAccountOver24Hours(createdAtIso?: string | null, nowMs = Date.now()): boolean {
  if (!createdAtIso) return false;
  const createdMs = Date.parse(createdAtIso);
  if (!Number.isFinite(createdMs)) return false;
  return nowMs - createdMs >= MIN_ACCOUNT_AGE_HOURS * 60 * 60 * 1000;
}

export function checkPreModeration(
  text: string,
  options: { accountCreatedAt?: string | null; maxLength?: number; nowMs?: number } = {}
): ModerationDecision {
  const maxLen = options.maxLength ?? MAX_BODY_CHARS;
  const trimmed = text.trim();
  if (!trimmed) {
    return { allowed: false, reason: 'Message cannot be empty.', category: 'length' };
  }
  if (trimmed.length > maxLen) {
    return {
      allowed: false,
      reason: `Text exceeds the ${maxLen}-character limit.`,
      category: 'length',
    };
  }

  if (!isAccountOver24Hours(options.accountCreatedAt, options.nowMs) && containsLink(trimmed)) {
    return {
      allowed: false,
      reason: 'Accounts under 24 hours old cannot post links.',
      category: 'link_new_account',
    };
  }

  const pii = containsPhoneOrEmail(trimmed);
  if (pii === 'email') {
    return {
      allowed: false,
      reason: 'Email addresses are not permitted in Theatre.',
      category: 'pii',
    };
  }
  if (pii === 'phone') {
    return {
      allowed: false,
      reason: 'Phone numbers are not permitted in Theatre.',
      category: 'pii',
    };
  }

  const hit = containsBlocklistedTerm(trimmed);
  if (hit) {
    return {
      allowed: false,
      reason: 'Message rejected by community language filter.',
      category: 'blocklist',
    };
  }

  return { allowed: true };
}

export interface OpenAIModerationResult {
  categories?: Record<string, boolean>;
  flagged?: boolean;
}

/**
 * Evaluates OpenAI omni-moderation-latest output.
 * War news is normal on Manekshaw.Vision, so plain `violence` alone is NOT rejected.
 * Rejects sexual, sexual/minors, or flagged harassment / hate / violence/graphic / self-harm.
 */
export function evaluateOpenAIModerationResult(result: OpenAIModerationResult): ModerationDecision {
  const cats = result?.categories || {};
  if (cats['sexual'] || cats['sexual/minors']) {
    return {
      allowed: false,
      reason: 'Content rejected: sexual content is not permitted.',
      category: 'openai',
    };
  }

  if (result?.flagged) {
    const blockedCategories = [
      'harassment',
      'harassment/threatening',
      'hate',
      'hate/threatening',
      'violence/graphic',
      'self-harm',
      'self-harm/intent',
      'self-harm/instructions',
    ];
    for (const key of blockedCategories) {
      if (cats[key]) {
        return {
          allowed: false,
          reason: 'Content rejected by safety moderation.',
          category: 'openai',
        };
      }
    }
  }

  return { allowed: true };
}

export async function runOpenAIModeration(
  text: string,
  apiKey: string,
  fetchImpl: typeof fetch = fetch
): Promise<ModerationDecision> {
  if (!apiKey) {
    return {
      allowed: false,
      reason: 'Moderation service unavailable. Please try again.',
      category: 'moderation_unavailable',
    };
  }

  try {
    const res = await fetchImpl('https://api.openai.com/v1/moderations', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'omni-moderation-latest',
        input: text,
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      return {
        allowed: false,
        reason: 'Moderation check timed out or failed. Please try again.',
        category: 'moderation_unavailable',
      };
    }

    const data = await res.json();
    const first = data?.results?.[0];
    if (!first) {
      return {
        allowed: false,
        reason: 'Moderation check returned an empty result. Please try again.',
        category: 'moderation_unavailable',
      };
    }

    return evaluateOpenAIModerationResult(first);
  } catch {
    return {
      allowed: false,
      reason: 'Moderation check failed or timed out. Please try again.',
      category: 'moderation_unavailable',
    };
  }
}

export async function moderateTheatreText(
  text: string,
  options: {
    accountCreatedAt?: string | null;
    maxLength?: number;
    openAiApiKey: string;
    fetchImpl?: typeof fetch;
  }
): Promise<ModerationDecision> {
  const pre = checkPreModeration(text, {
    accountCreatedAt: options.accountCreatedAt,
    maxLength: options.maxLength,
  });
  if (!pre.allowed) return pre;

  return runOpenAIModeration(text, options.openAiApiKey, options.fetchImpl);
}
