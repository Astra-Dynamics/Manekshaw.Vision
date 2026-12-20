import { XMLParser } from 'fast-xml-parser';
import { decodeHtmlEntities } from '../../src/lib/feedUtils';

export interface ParsedFeedItem {
  title: string;
  link: string;
  summary: string;
  pubDate?: string;
  guid?: string;
}

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  trimValues: true,
  parseTagValue: false,
});

function extractText(val: unknown): string {
  if (val == null) return '';
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
    return String(val).trim();
  }
  if (Array.isArray(val)) {
    return extractText(val[0]);
  }
  if (typeof val === 'object') {
    const rec = val as Record<string, unknown>;
    if (typeof rec['#text'] === 'string') return rec['#text'].trim();
    if (typeof rec['@_href'] === 'string') return rec['@_href'].trim();
  }
  return '';
}

function extractAtomLink(linkField: unknown): string {
  if (!linkField) return '';
  if (typeof linkField === 'string') return linkField.trim();
  if (Array.isArray(linkField)) {
    const alt = linkField.find(
      (l) =>
        typeof l === 'object' &&
        l !== null &&
        ((l as Record<string, unknown>)['@_rel'] === 'alternate' ||
          !(l as Record<string, unknown>)['@_rel'])
    );
    return extractAtomLink(alt ?? linkField[0]);
  }
  if (typeof linkField === 'object') {
    const rec = linkField as Record<string, unknown>;
    if (typeof rec['@_href'] === 'string') return rec['@_href'].trim();
    if (typeof rec['#text'] === 'string') return rec['#text'].trim();
  }
  return '';
}

function resolveHttpUrl(raw: string, baseUrl: string): string {
  if (!raw) return '';
  try {
    const u = new URL(raw, baseUrl);
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      return u.toString();
    }
  } catch {
    // ignore invalid URL
  }
  return '';
}

function toArray<T>(val: T | T[] | undefined | null): T[] {
  if (!val) return [];
  return Array.isArray(val) ? val : [val];
}

export function parseFeedXml(xmlText: string, baseUrl: string): ParsedFeedItem[] {
  if (!xmlText || !xmlText.trim()) return [];
  let doc: Record<string, unknown>;
  try {
    doc = xmlParser.parse(xmlText) as Record<string, unknown>;
  } catch {
    return [];
  }

  const results: ParsedFeedItem[] = [];

  // RSS 2.0
  const rss = doc.rss as Record<string, unknown> | undefined;
  const channel = rss?.channel as Record<string, unknown> | undefined;
  if (channel?.item) {
    for (const rawItem of toArray(channel.item as Record<string, unknown>[])) {
      const title = decodeHtmlEntities(extractText(rawItem.title));
      const rawLink = extractText(rawItem.link) || extractText(rawItem.guid);
      const link = resolveHttpUrl(rawLink, baseUrl);
      const summary = extractText(
        rawItem.description ?? rawItem['content:encoded'] ?? rawItem.summary
      );
      const pubDate = extractText(
        rawItem.pubDate ?? rawItem['dc:date'] ?? rawItem.published ?? rawItem.updated
      );
      const guid = extractText(rawItem.guid);
      if (title && link) {
        results.push({ title, link, summary, pubDate: pubDate || undefined, guid: guid || undefined });
      }
    }
    return results;
  }

  // RSS 1.0 / RDF
  const rdf = doc['rdf:RDF'] as Record<string, unknown> | undefined;
  if (rdf?.item) {
    for (const rawItem of toArray(rdf.item as Record<string, unknown>[])) {
      const title = decodeHtmlEntities(extractText(rawItem.title));
      const link = resolveHttpUrl(extractText(rawItem.link), baseUrl);
      const summary = extractText(rawItem.description ?? rawItem['content:encoded']);
      const pubDate = extractText(rawItem['dc:date'] ?? rawItem.pubDate);
      const guid = extractText(rawItem['@_rdf:about'] ?? rawItem.guid);
      if (title && link) {
        results.push({ title, link, summary, pubDate: pubDate || undefined, guid: guid || undefined });
      }
    }
    return results;
  }

  // Atom 1.0
  const feed = doc.feed as Record<string, unknown> | undefined;
  if (feed?.entry) {
    for (const rawEntry of toArray(feed.entry as Record<string, unknown>[])) {
      const title = decodeHtmlEntities(extractText(rawEntry.title));
      const link = resolveHttpUrl(extractAtomLink(rawEntry.link), baseUrl);
      const summary = extractText(rawEntry.summary ?? rawEntry.content);
      const pubDate = extractText(
        rawEntry.published ?? rawEntry.updated ?? rawEntry['dc:date']
      );
      const guid = extractText(rawEntry.id);
      if (title && link) {
        results.push({ title, link, summary, pubDate: pubDate || undefined, guid: guid || undefined });
      }
    }
    return results;
  }

  return results;
}

export function extractAlternateFeedLinks(html: string, baseUrl: string): string[] {
  if (!html) return [];
  const links: string[] = [];
  const seen = new Set<string>();
  const linkTags = html.match(/<link\b[^>]*>/gi) || [];

  for (const tag of linkTags) {
    const relMatch = tag.match(/\brel\s*=\s*["']([^"']+)["']/i);
    const typeMatch = tag.match(/\btype\s*=\s*["']([^"']+)["']/i);
    const hrefMatch = tag.match(/\bhref\s*=\s*["']([^"']+)["']/i);

    if (!relMatch || !typeMatch || !hrefMatch) continue;
    const rel = relMatch[1].toLowerCase();
    const type = typeMatch[1].toLowerCase();
    if (!rel.split(/\s+/).includes('alternate')) continue;
    if (
      !type.includes('application/rss+xml') &&
      !type.includes('application/atom+xml')
    ) {
      continue;
    }

    const resolved = resolveHttpUrl(decodeHtmlEntities(hrefMatch[1]), baseUrl);
    if (resolved && !seen.has(resolved)) {
      seen.add(resolved);
      links.push(resolved);
    }
  }

  return links;
}

export function extractPibRssLinks(html: string, baseUrl: string): string[] {
  if (!html) return [];
  const links: string[] = [];
  const seen = new Set<string>();
  const hrefs = html.matchAll(/\bhref\s*=\s*["']([^"']+)["']/gi);
  for (const match of hrefs) {
    const raw = decodeHtmlEntities(match[1]);
    if (!/rss|feed|xml/i.test(raw)) continue;
    const resolved = resolveHttpUrl(raw, baseUrl);
    if (resolved && !seen.has(resolved)) {
      seen.add(resolved);
      links.push(resolved);
    }
  }
  return links;
}

export function parsePibHtmlReleases(
  html: string,
  baseUrl = 'https://pib.gov.in/allRel.aspx'
): ParsedFeedItem[] {
  if (!html) return [];
  const items: ParsedFeedItem[] = [];
  const seen = new Set<string>();
  const anchorRe =
    /<a\b[^>]*href\s*=\s*["']([^"']*PressRelease(?:Page|Detail)\.aspx\?[^"']*PRID=\d+[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;

  for (const match of html.matchAll(anchorRe)) {
    const link = resolveHttpUrl(decodeHtmlEntities(match[1]), baseUrl);
    const title = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    if (!link || !title || title.length < 10 || seen.has(link)) continue;
    seen.add(link);
    items.push({
      title,
      link,
      summary: `${title} — Official Press Information Bureau (Government of India) release.`,
      pubDate: new Date().toISOString(),
    });
  }

  return items;
}
