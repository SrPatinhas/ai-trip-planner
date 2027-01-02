# Integrations

What each service does, how to set it up and which variables it needs. Checked on 22 December 2026. Provider menus can change.

## Overview

| Service | Used for | Variables | Needed from | Cost |
|---|---|---|---|---|
| [Cloudflare](#1-cloudflare-account-and-workers-ai) | Hosting, agent, LLM, voice | None locally | PR 2 | Free daily allowance |
| [Cloudflare Web Search](#2-cloudflare-web-search) | Airport transport, and ideas for "Surprise me" | None | PR 4 | Prepaid credits, from $0.25 per 1,000 searches |
| [Duffel](#3-duffel-flights) | Flight search and test bookings | `DUFFEL_ACCESS_TOKEN` | PR 3 | Free in test mode |
| [LiteAPI](#4-liteapi-stays) | Stay search and test bookings | `LITEAPI_KEY` | PR 4 | Free in sandbox |
| [SerpApi](#5-serpapi-live-flight-prices) | Live prices for price watches | `SERPAPI_API_KEY` | PR 7 | Free for 250 searches a month |
| [Web Push](#6-browser-notifications) | Price drop notifications | `PUSH_NOTIFICATIONS`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | PR 7 | Free, no account |
| [Wikipedia](#7-wikipedia-destination-photos) | Destination photos, and texts about places to choose from | None | R3, E4 | Free, no account |
| [OpenStreetMap](#7-wikipedia-destination-photos) | The map of places to choose from, and of the trip | None | E4, E7 | Free for light use, no account |
| [Viator](#8-viator-experiences) | Things to do | `VIATOR_API_KEY`, `EXPERIENCES` | R6 | Free affiliate account |
| [Frankfurter](#9-frankfurter-exchange-rates) | Prices in another currency | None | E10 | Free, no account |
| [Open-Meteo](#10-open-meteo-past-weather) | The usual weather of an idea | None | E13 | Free for non-commercial use, no account |

## Without any account

`npm run dev:demo` and the tests use stand-ins for every service, so they need no account and no variables. The page is marked as a demo. Outside demo mode, the app never replaces a missing service with invented data.

## Where to put the variables

**On your computer**

```bash
cp .env.example .env
```

Fill in `.env`. Git ignores it. Do not also create a `.dev.vars` file, because Cloudflare then ignores `.env`.

To run the key checks below, load the file into a Bash terminal. On Windows, use Git Bash or WSL.

```bash
set -a; source .env; set +a
```

**On Cloudflare, after the first deploy**

In the Cloudflare dashboard, open the Worker, go to **Settings**, then **Variables and Secrets**. Add each variable with the type **Secret**.

Each secret must also be declared in `cloudflare.config.ts`, or the app cannot read it. The pull request that adds the integration does this.

**Deployments.** The Cloudflare project is connected to this repository. A merge to `main` deploys to the public address, and a push to another branch only makes a preview version.

**Never** put a key in code, a prompt, a screenshot or a GitHub issue. If one leaks, revoke it at the provider and create another.

## 1. Cloudflare account and Workers AI

Runs the app, the agent, the LLM and voice. Workers AI is connected through a binding named `AI`, so it needs no API key.

1. Create an account at [dash.cloudflare.com](https://dash.cloudflare.com/sign-up).
2. Install Node.js 22.19 or later.
3. After PR 1 is merged, install the project and sign in:

   ```bash
   npm install
   npx cf login
   ```

**Limits**

- The free plan includes 10,000 Neurons a day and resets at 00:00 UTC. After that, AI calls fail until the reset. The chat then says so and keeps the message, so that it can be sent again. Such a message does not count for the daily message limit.
- The app stops at 200 chat messages a day for everyone, and 60 for each browser. A message over the limit is not stored. All conversations of a browser share its limits. A new browser ID gets new limits, so one person can still use up the total for everyone. Preventing that needs accounts or another way to recognise people. A rate limit (`CONNECTIONS`) also stops each IP address at about 30 connections a minute. Neither needs setup.
- Searches have daily limits too, so visitors cannot use up the Duffel, LiteAPI and AI Gateway accounts. They are listed in `src/domain/limits.ts`.
- The Workers Paid plan continues past the limit at $0.011 per 1,000 Neurons.
- A voice call uses at least 700 Neurons a minute, so the free plan covers about two full five-minute calls a day.
- Logs are kept by Cloudflare. They leave out the address of each request, because it has the browser ID that opens a trip.
- AI calls made while developing locally also use this allowance.
- The planner works in English. In another language, the LLM also translates each message and each answer, so a message costs roughly one and a half times as much. Fixed texts come from `src/domain/phrases.ts` and cost nothing.
- Calls in English use Flux to listen and Aura 1 to speak. Other languages use Nova 3 to listen, which costs about a fifth more. Spanish is spoken by Aura 2, at twice the price. Cloudflare has no voice for Portuguese, French, German and Italian, so the browser reads those answers aloud, if it has a voice for them. Some browsers send the text to their maker for that.
- The app shows about how many Neurons it used today. It counts the tokens of each answer, the seconds it listens and the characters it speaks, and multiplies them by the [prices](https://developers.cloudflare.com/workers-ai/platform/pricing/) in `src/domain/ai-use.ts`. Change them there when the model or its price changes. It can't see what the account uses elsewhere, such as local development and evals. The exact number is in the Cloudflare dashboard under Workers AI.

## 2. Cloudflare Web Search

Finds airport transport options, and pages for "Discover and surprise me". It uses the same `AI` binding, so it needs no variable, but it does need prepaid credits.

1. In the Cloudflare dashboard, open **AI Gateway**.
2. Check that a gateway named `default` exists. Create it if it does not.
3. In **Credits Available**, select **Manage**.
4. Add a payment method if asked, then select **Top-up credits**. Cloudflare adds a 5% fee.
5. Leave automatic top-up off, so spending cannot go past what you loaded.

The search text includes where the user leaves for the airport from. The app asks for an area or station, and refuses text that looks like a street address with a number or a postcode. A search stops after 15 seconds, or when the user clears the trip.

**Ideas for a trip** take two searches each. They contain only the place, or the month and the mood, and nothing about the user. Without credits, without an answer or without results, the ideas come from [Wikivoyage](https://en.wikivoyage.org) instead, which is free. Airport transport has no such replacement and then says that credits are needed. On 2 January 2027 the account had none.

The default search provider, Ceramic, costs $0.25 per 1,000 searches. Local development uses the same credits.

## 3. Duffel (flights)

Searches flights and creates test bookings.

1. Sign up at [duffel.com](https://duffel.com).
2. In the dashboard, turn on **Developer test mode**.
3. Open **More**, then **Developers**, then **Access tokens**.
4. Create a test token with read and write access. Booking needs write access.
5. Copy it to `.env`:

   ```bash
   DUFFEL_ACCESS_TOKEN="duffel_test_..."
   ```

**Check it**

```bash
curl -s --compressed "https://api.duffel.com/air/airlines?limit=1" \
  -H "Authorization: Bearer $DUFFEL_ACCESS_TOKEN" \
  -H "Duffel-Version: v2" -H "Accept: application/json"
```

A working token returns a `data` list. A wrong one returns `errors`.

**Good to know**

- Flights from "Duffel Airways" (code `ZZ`) are invented, including prices and times.
- The app must refuse any token that does not start with `duffel_test_`.
- Bags, refunds and changes are shown as Duffel states them. When it states nothing, or bags are not on every flight of the trip, the page says "not stated". Duffel doesn't document whether a fee is for one traveller or for everyone, so the page doesn't say either.
- Each airport comes with its time zone. The calendar file uses it, so that a flight is at the right moment in any calendar.
- Airline logos load from `assets.duffel.com`, so Duffel sees the visitor's IP address. It doesn't see the page's address.
- **To confirm with a real token:** Duffel documents that a search can be used for one order. The app searches again after a refused or cancelled order. Check this, and the error codes in `src/providers/duffel.ts`, with one test booking and cancellation.
- **To confirm in PR 5:** the quick start pays for orders with the account balance. Check that the test account has a test balance.

## 4. LiteAPI (stays)

Searches hotels and other stays, and makes sandbox bookings. The company now calls the product Nuitee Connect, so both names appear in its documentation.

1. Create an account at [connect.nuitee.com](https://connect.nuitee.com). No card is needed.
2. In the sidebar, open **Developer tools**, then the **API Keys** tab.
3. Copy the sandbox key to `.env`:

   ```bash
   LITEAPI_KEY="sand_..."
   ```

**Check it**

```bash
curl -s "https://api.liteapi.travel/v3.0/data/places?textQuery=Lisbon" \
  -H "X-API-Key: $LITEAPI_KEY" -H "Accept: application/json"
```

A working key returns a list of places.

**Good to know**

- The sandbox allows 5 requests a second. A comparison of months runs up to four agents, so each one starts at most one stay search a second, and waits and tries again after "too many requests".
- A comparison takes up to 16 searches here and 16 at Duffel. It has a daily limit of its own: 2 for each browser and 10 for everyone. Two months from Lisbon to Rome took 15 seconds on 1 January 2027.
- Sandbox payments use the test card `4242 4242 4242 4242`, any future date and any 3 digits.
- The place search needs the country, which comes from Duffel's lookup of the destination. "Rome" alone finds the one in Georgia, USA. Hotels in another country are left out.
- Another place in the same trip is looked up in the country of the first destination, and elsewhere only when no place there has exactly that name. LiteAPI answers "Bratislava, Austria" with an embassy and an outlet, so the first answer is not enough. Duffel can't help here: it has no Siena, and its first Florence is in South Carolina. For the same reason, the flight search asks which place is meant when airports in several countries have the name. It also asks, or finds nothing, when Duffel only has a similar one. `src/domain/cities.ts` decides that.
- Each place needs a search of its own, and each date option repeats them. Both count for the daily limit.
- A stay can be cancelled for free until its first policy with a fee starts. LiteAPI gives that time in GMT.
- Photos are LiteAPI's thumbnails and load from `static.cupid.travel`, which therefore sees the visitor's IP address, but not the page's address. That server dropped about half of the connections in a test on 31 December 2026, so the page tries each photo up to three times.
- Do not add a payment card to the account. That is what unlocks a production key.
- The app must refuse any key that does not start with `sand_` or `sandbox_`.
- **To confirm with a real key:** which errors mean that the booking may still exist (`readBookingError` in `src/providers/liteapi.ts`), and the refund in the answer to a cancellation.
- Searches use two adults to a room and Portuguese guests, because prices can depend on nationality. Both are constants in `src/providers/liteapi.ts`.

## 5. SerpApi (live flight prices)

Reads Google Flights prices for the price watch, including the usual price range for a route. It never makes bookings.

1. Sign up for the free plan at [serpapi.com](https://serpapi.com/users/sign_up), and verify your email and phone number if asked.
2. Open **Your Account**, then **API Key**.
3. Copy the private key to `.env`:

   ```bash
   SERPAPI_API_KEY="..."
   ```

**Check it** (this does not use a search)

```bash
curl -s "https://serpapi.com/account.json?api_key=$SERPAPI_API_KEY"
```

A working key returns your plan and the searches left. The reply also contains your key, so do not share it.

**Good to know**

- The free plan has 250 searches a month. One daily watch uses about 30.
- An identical search within an hour comes from cache and is not counted.
- The app checks at most eight prices a day for all visitors together, and runs at most five watches at once. Only three of the eight can come from "Check now", so the watches keep theirs. All limits are in `src/domain/limits.ts`.
- The price is for one adult, so the target is for one traveller too.
- The key is sent in the URL, so the app must never log these URLs.
- SerpApi gets its data by scraping Google Flights. That is acceptable for this demo, but review it before any commercial use.

## 6. Browser notifications

Tells the user about a price drop when the tab is closed. There is no account to create, only a pair of keys.

1. Generate the keys once:

   ```bash
   npx web-push generate-vapid-keys
   ```

2. Copy them to `.env`, with a contact address for the push services:

   ```bash
   PUSH_NOTIFICATIONS="true"
   VAPID_PUBLIC_KEY="..."
   VAPID_PRIVATE_KEY="..."
   VAPID_SUBJECT="mailto:you@example.com"
   ```

3. Use the same keys on Cloudflare. If they change, everyone has to turn notifications on again.
4. Deploy with `PUSH_NOTIFICATIONS` set to `true`, in `.env` or in the shell. It is a build setting, not a secret.

This step is optional. Without `PUSH_NOTIFICATIONS`, a deployment does not ask for the `VAPID_` secrets, and price drops still appear in the chat. If a notification cannot be sent, the app tries again for about a day, as long as the price is still news. Demo mode can use the keys too, because they need no account.

Notifications need HTTPS or `localhost`. On iPhone and iPad, the site must first be added to the Home Screen.

## 7. Wikipedia (destination photos)

Finds a photo of the destination. It needs no account and no variable.

- The country comes from Duffel's place search, so the flag belongs to the same city as the flights. A photo is only used when its Wikipedia article is about a place in that country.
- The planner sends the name of the destination and nothing else. Answers are cached for a day, and each browser can look up 30 destinations a day.
- The photo loads from Wikimedia, so Wikimedia sees the visitor's IP address, as with any image from another site. It doesn't see the page's address.
- Each photo shows its author and licence with a link to the original. Without those, no photo is shown.
- Wikimedia refuses requests that come too quickly. The trip then goes on without a photo.
- Demo mode knows the flags of a few cities, shows no photos and asks no service.

**When a place is not clear,** such as a country, a region or a town without an airport, the planner shows a map and a card for each airport:

- Duffel lists the airports of a country, or those within 300 km of a place. Wikipedia says where a place without an airport is.
- The texts come from [Wikivoyage](https://en.wikivoyage.org), and the sights and photos from Wikipedia pages within 10 km. Each text links to its page, and each photo shows its author and licence.
- This takes about a dozen questions, which go one after another. In tests on 1 January 2027, Wikimedia refused more after about that many. The planner then waits and tries again for up to a minute. The cards work without texts and photos too. Wikimedia asks programs for a contact in their `User-Agent` and may then allow more. The app sends only a generic name.
- The map's pictures load from [OpenStreetMap](https://operations.osmfoundation.org/policies/tiles/), without an account. It sees the visitor's IP address and the address of the site, but not of the page. Its servers are free for light use only, so a site with many visitors needs another map service. Without the pictures, the pins still work. The Map tab asks for its pictures only when it is open.
- The Map tab uses positions that the other requests already return: the airports from Duffel's offers and place search, and the middle of the city from the Wikipedia article. Finding the start, the destination and each stop takes one question more, which counts as a destination lookup.
- "Cape Verde" and "Sintra" show this in demo mode, with its own texts and without map pictures.

## 8. Viator (experiences)

Finds things to do once the flight and every stay are booked. The app only searches and links. It never books or pays anything there.

1. Create an affiliate account at [partnerresources.viator.com](https://partnerresources.viator.com/travel-commerce/affiliate/).
2. In the account, open **Tools**, then **Affiliate API**, then **Start your development**. Verify your email address to get the key.
3. Copy it to `.env`:

   ```bash
   VIATOR_API_KEY="..."
   ```

4. To deploy with it, add the key as a secret on Cloudflare and set `EXPERIENCES` to `true` for the build, in `.env` or in the shell. It is a build setting, not a secret. The build declares the Viator secret if `EXPERIENCES` is `true` or if `.env` contains a nonempty `VIATOR_API_KEY`. To deploy without declaring the secret, leave `EXPERIENCES` unset or set it to `false` and remove `VIATOR_API_KEY` from `.env`. The Experiences tab then says that search is not set up.

**Check it**

```bash
curl -s "https://api.viator.com/partner/destinations" \
  -H "exp-api-key: $VIATOR_API_KEY" \
  -H "Accept: application/json;version=2.0" -H "Accept-Language: en-US" | head -c 600
```

A working key returns a list of places.

**Good to know**

- **Booking on Viator is real and costs money**, unlike the test bookings in this app. The page says so next to the links.
- The links carry the affiliate account that the key belongs to, so its owner may earn a commission. The page says that too. Viator asks not to change the links, so the app uses them exactly as they came, and drops any that don't lead to `viator.com`.
- Basic access is enough. It can't book, so the key needs no test version.
- Viator gets the place and the days, and nothing about the travellers or their number.
- The price is the lowest one that Viator lists, taken as the price for one adult. The total multiplies it by the number of travellers and says "Estimated". A price for a whole group would make that too high.
- Photos load from the servers that Viator names, so those see the visitor's IP address, but not the page's address.
- Viator asks to cache its lists of places and labels and to refresh them weekly, so they are cached for a week. Search results are kept only in the trip.
- Each browser can search 20 times a day, and everyone together 200 times (`src/domain/limits.ts`).
- **To confirm with a real key:** the fields of `/destinations` and `/products/tags`, the duration of a product, whether some prices are for a group, the request limits, and that a week of caching works for the list of places. The code is in `src/providers/viator.ts`.

## 9. Frankfurter (exchange rates)

**For:** showing prices in the currency that the user chose in Settings. Needs no key and no account.

- The page asks this app for the rates at `/api/rates`, and only when someone chose a currency. The Worker asks `https://api.frankfurter.dev/v2/rates`. Frankfurter therefore never gets the user's address, and nothing about the user or the trip is sent.
- Cloudflare keeps the answer for 6 hours. Frankfurter has no daily limit, but limits how fast requests come.
- These are reference rates of central banks. What a bank or card charges is different, so a converted price has the sign ≈. Approvals, bookings and the budget stay in the provider's currency.
- Without an answer, prices stay as they are and Settings says so.
- In demo mode the rates are invented and nothing is asked.

Documentation: <https://frankfurter.dev/>

## 10. Open-Meteo (past weather)

**For:** how warm and how wet a place usually is in a month, on the cards of "Discover and surprise me". Needs no key and no account.

- The Worker asks `https://archive-api.open-meteo.com/v1/archive` for the last three full years at a position rounded to about 10 km. Nothing about the user is sent, and the page itself never asks.
- The numbers are averages from a weather model. They are no forecast, and can differ from a weather station.
- **Free for non-commercial use only,** up to 10,000 requests a day. A long period counts as several. A commercial version needs a paid plan, and past weather is only in the larger one.
- The licence is CC BY 4.0, so the cards name Open-Meteo with a link.
- Cloudflare keeps an answer for 30 days. Without one, a card has no weather.
- In demo mode the weather is invented and nothing is asked.

Documentation: <https://open-meteo.com/en/docs/historical-weather-api>

## Setup checklist

- [ ] Cloudflare account created
- [ ] AI Gateway credits loaded, with automatic top-up off
- [ ] `DUFFEL_ACCESS_TOKEN` set and checked
- [ ] `LITEAPI_KEY` set and checked
- [ ] `SERPAPI_API_KEY` set and checked
- [ ] Optional: `VIATOR_API_KEY` set and checked, and `EXPERIENCES` set to `true` to deploy with it
- [ ] Optional: `PUSH_NOTIFICATIONS` set to `true`, with the three `VAPID_` variables
- [ ] The same variables added as secrets on Cloudflare
