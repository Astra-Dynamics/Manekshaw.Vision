import { classifyCategory, type Category, type Severity } from '../../src/lib/keyEvents';
import type { Verdict } from './keyEventJudge';
import type { ResolvedLocation } from './geo';

/** Severity shown in the UI follows the judged significance, not keyword guesses. */
export function severityFromSignificance(sig: number): Severity {
  if (sig >= 5) return 'critical';
  if (sig === 4) return 'high';
  if (sig === 3) return 'medium';
  return 'low';
}

/** Category follows the judged event type; "incident"/"other" keep the keyword category as a fallback. */
export function categoryFromEventType(eventType: string | null | undefined, fallback: Category): Category {
  switch (eventType) {
    case 'strike':
    case 'clash':
    case 'deployment':
      return 'military';
    case 'diplomacy':
      return 'geopolitical';
    case 'sanctions':
      return 'economic';
    case 'cyber':
      return 'cyber';
    case 'disaster':
      return 'natural';
    default:
      return fallback;
  }
}

/** PATCH body for a judged article. Pure, so it can be tested without a database. */
export function buildJudgedPatch(
  v: Verdict,
  row: { title: string; summary: string | null },
  loc: ResolvedLocation,
  nowIso: string,
  settled: boolean
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    is_key_event: v.keep,
    significance: v.significance,
    brief: v.keep ? v.brief : null,
    place: v.keep && v.place ? v.place : null,
    event_type: v.keep ? v.eventType : null,
    judged_at: settled ? nowIso : null,
  };
  if (v.keep) {
    const fallback = classifyCategory(`${row.title}. ${row.summary || ''}`);
    body.severity = severityFromSignificance(v.significance);
    body.category = categoryFromEventType(v.eventType, fallback);
    body.coordinates = loc.coordinates; // null when unknown: never the publisher's home country
    body.country_code = loc.countryCode;
    body.related_hotspot = loc.hotspot;
    body.region = loc.region || 'global';
  }
  return body;
}
