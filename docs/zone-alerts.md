# Draw-a-Zone alerts: setup and operations

Signed-in users draw a circle or outline on the map. When a new **earthquake**, **ACLED conflict event** or **GPS-interference report** appears inside it, they get one batched message on **Telegram**, **Discord** or **email**. Everything below is free.

```
GitHub Actions (every ~10 min)            Supabase                        Users
 scripts/zone-alerts.ts                    alert_zones      (RLS: own rows)   draw zones on the map
  1. poll USGS / ACLED / GPSJam  ───────►  zone_events      (server only)     connect channels (UI -> /api/alert-channels)
  2. keep only NEW events                  alert_channels   (secret hidden)
  3. match against every zone    ◄───────  zone_notifications (ledger, unique per zone+event+channel)
  4. one digest per channel  ──► Telegram / Discord webhook / Brevo or Resend email
```

## One-time setup

### 1. Database
Run `supabase/migrations/014_alert_zones.sql` in the Supabase SQL editor **before** deploying the code.

### 2. Telegram (free)
1. In Telegram open **@BotFather**, send `/newbot`, pick a name and a username ending in `bot`. Copy the token.
2. Generate a random webhook secret (for example `openssl rand -hex 24`).
3. Vercel environment variables (Production and Preview): `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` (without `@`), `TELEGRAM_WEBHOOK_SECRET`.
4. GitHub Actions secret: `TELEGRAM_BOT_TOKEN`.
5. After deploying, register the webhook once:
   ```
   curl "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
     -d "url=https://manvis.tech/api/telegram-webhook" \
     -d "secret_token=$TELEGRAM_WEBHOOK_SECRET" \
     -d 'allowed_updates=["message","my_chat_member"]'
   ```
   `getWebhookInfo` should then show your URL and no `last_error_message`.

### 3. Email (free)
Pick **one** provider. The code uses whichever key is set (Brevo first).
- **Brevo** (300 emails/day free): create an account, add and verify a sender address, create an API key. Secrets: `BREVO_API_KEY`, `ALERT_FROM_EMAIL` (the verified sender), optional `ALERT_FROM_NAME`.
- **Resend** (100/day, 3,000/month free): verify a domain you own (DNS records), create an API key. Secrets: `RESEND_API_KEY`, `ALERT_FROM_EMAIL` (an address on that domain), optional `ALERT_FROM_NAME`.

Set the same variables in **Vercel** (so the "Send test" button works) and **GitHub Actions** (so alerts are sent). Use a project mailbox, never a personal address: it appears in the "From" header.

Capacity: each channel is capped at 12 emails per 24 hours (60 for Telegram and Discord), and alerts are batched into digests, so 300 emails a day supports roughly 25 users at the cap and far more in practice.

### 4. Discord (nothing to set up)
Users paste a webhook URL from their own server (channel settings, Integrations, Webhooks). It is validated as a real `discord.com` webhook URL, tested, and stored server-side only.

### 5. ACLED (optional, read this first)
1. Register at acleddata.com. API access is granted per account, so request it if the account does not have it.
2. Read ACLED's terms of use. Alerts quote only the event type, place, date and fatalities and link to ACLED; the narrative text and actor names are discarded on purpose. ACLED content is **never** sent to an LLM. Because this is a notification service built on ACLED data, **confirm with ACLED that this use is allowed before enabling it**.
3. Only then add the GitHub secrets `ACLED_EMAIL` and `ACLED_PASSWORD`. Without them the ACLED source is simply off and everything else works.

ACLED publishes new data weekly, so ACLED alerts arrive in weekly bursts. That is a property of the data, not a delay in this system.

### 6. GPS interference
Source: GPSJam.org daily files (aircraft ADS-B). A "report" is a map cell newly flagged as high interference (more than 10% of at least 5 aircraft) compared with the previous day, so a permanently jammed area does not alert every day. The newest file is one day behind. Every alert credits GPSJam.

### 7. Verify
```
npx tsx scripts/zone-alerts.ts --check-sources   # fetches every source, prints counts and samples, touches no database
```
Then run the **Zone Alerts** workflow manually (Actions, Run workflow) and read the log line starting `zone-alerts:`.

## Behaviour worth knowing
- **First run seeds, it does not alert.** The first successful poll of each source only fills the table, so nobody is flooded with old events.
- **No duplicates.** `zone_notifications` has a unique key on (zone, event, channel).
- **New zones only see the future.** Events already stored are never replayed to a zone created afterwards.
- **Bad destinations switch themselves off.** A blocked Telegram bot or a deleted Discord webhook disables that channel (the user sees "Switched off" and can resume it). Five consecutive hard failures also disable a channel.
- **Our own mistakes never punish users.** If the email provider rejects our key, alerts stay queued for up to 24 hours and no channel is touched.
- **Limits.** 10 zones per user, circles 1 to 2,000 km, outlines up to 50 points and about 8 million km², self-crossing outlines refused. Enforced in the browser, again in the database (structure and size) and again in the runner (geometry).
- **Latency.** Typically 10 to 20 minutes for earthquakes. GitHub may delay scheduled runs, and it pauses scheduled workflows in a public repository after 60 days without repository activity (any commit resets it).

## Why not WhatsApp or LINE
- **WhatsApp**: alerts sent outside a 24-hour customer window must use message templates, which Meta charges per message (utility templates included, from 1 October 2026). Not free, and it needs business verification.
- **LINE**: LINE Notify was shut down on 31 March 2025. The Messaging API free plan allows only 200 to 500 messages a month for the whole bot, counted per recipient, so a handful of alerts would exhaust it. The sender interface in `scripts/lib/notify.ts` makes adding either later a small change if that ever stops being true.

## Privacy
Stored per user: the zone shapes they draw, and each channel's destination (email, Telegram chat id, Discord webhook URL). Destinations are unreadable from browsers (column privileges), and are deleted with the account. Events are kept 30 days.
