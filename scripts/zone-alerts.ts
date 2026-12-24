/**
 * Zone alerts runner. Polls USGS, ACLED (if credentials are set) and GPSJam, matches new events against users'
 * zones, and sends one digest per channel (Telegram, Discord webhook, email). Scheduled by .github/workflows/zone-alerts.yml.
 *
 *   npx tsx scripts/zone-alerts.ts                  # normal run
 *   npx tsx scripts/zone-alerts.ts --check-sources  # fetch every source and print what it returns; touches no database
 */
import { fetchAcled, fetchGpsJam, fetchUsgs } from './lib/zoneSources';
import { emailConfigFromEnv, renderDiscord, renderEmail, renderTelegram, sendDiscord, sendEmail, sendTelegram } from './lib/notify';
import { runZoneAlerts, type SourceAdapter } from './lib/zonePipeline';
import { createSupabaseZoneStore } from './lib/zoneStore';

const env = process.env;

function buildSources(): SourceAdapter[] {
  const sources: SourceAdapter[] = [{ name: 'usgs', run: async () => ({ events: await fetchUsgs() }) }];
  const email = (env.ACLED_EMAIL || '').trim();
  const password = (env.ACLED_PASSWORD || '').trim();
  if (email && password) sources.push({ name: 'acled', run: async () => ({ events: await fetchAcled({ email, password }) }) });
  else console.log('zone-alerts: ACLED_EMAIL / ACLED_PASSWORD not set, ACLED source disabled.');
  sources.push({
    name: 'gpsjam',
    run: async (state) => {
      const r = await fetchGpsJam(fetch, await state.get('cursor'));
      return r ? { events: r.events, cursor: r.date } : null;
    },
  });
  return sources;
}

async function checkSources() {
  for (const s of buildSources()) {
    try {
      const r = await s.run({ get: async () => null });
      if (!r) { console.log(`${s.name}: nothing new`); continue; }
      console.log(`${s.name}: ${r.events.length} events${r.cursor ? ` (cursor ${r.cursor})` : ''}`);
      for (const e of r.events.slice(0, 3)) console.log(`   ${e.id} | ${e.lat.toFixed(2)},${e.lon.toFixed(2)} | ${e.title}`);
    } catch (e) {
      console.log(`${s.name}: FAILED ${(e as Error).message}`);
    }
  }
}

async function main() {
  if (process.argv.includes('--check-sources')) return checkSources();

  const supabaseUrl = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').trim();
  const serviceKey = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabaseUrl || !serviceKey) {
    console.log('zone-alerts: no Supabase credentials, nothing to do.');
    return;
  }
  const botToken = (env.TELEGRAM_BOT_TOKEN || '').trim();
  const emailCfg = emailConfigFromEnv(env);
  const missing = (what: string) => ({ ok: false, retryable: false, operatorError: true, error: `${what} is not configured` });

  const stats = await runZoneAlerts({
    store: createSupabaseZoneStore(supabaseUrl, serviceKey, fetch, (m) => console.warn(`[zones] ${m}`)),
    sources: buildSources(),
    log: (m) => console.log(`[zones] ${m}`),
    send: {
      telegram: async (c, d) => (botToken ? sendTelegram(botToken, c.secret, renderTelegram(d)) : missing('TELEGRAM_BOT_TOKEN')),
      discord: async (c, d) => sendDiscord(c.secret, renderDiscord(d)),
      email: async (c, d) => (emailCfg ? sendEmail(emailCfg, c.secret, renderEmail(d)) : missing('email provider (BREVO_API_KEY or RESEND_API_KEY + ALERT_FROM_EMAIL)')),
    },
  });
  console.log('zone-alerts:', JSON.stringify(stats));
  // A source error alone is not fatal (others still ran); fail the job only if every source failed.
  const all = Object.values(stats.sources);
  if (all.length && all.every((s) => s.error)) process.exit(1);
}

main().catch((e) => {
  console.error('zone-alerts failed:', e);
  process.exit(1);
});
