# Is it ready for production?

Checked on 2 January 2027, on the code of steps R0 to E13.

## Answer

| Use | Ready? | Why |
|---|---|---|
| A public demo with test bookings | **Almost** | It works and is safe to show. But the free AI allowance can run out, and then the chat answers nobody until 00:00 UTC |
| Real bookings with real money | **No** | The app refuses live keys on purpose. Payments, accounts, legal texts and support don't exist yet |

## Before you show the demo to people

1. **Turn on the Workers Paid plan, or accept that the chat can stop.** Development, `npm run eval` and the public site share the same 10,000 free Neurons a day. They were used up on 2 January, so the public chat could not answer either. Filling in the form still works.
2. **Load a few AI Gateway credits.** Without them, airport transport can't be searched, and ideas for "Surprise me" only come from Wikivoyage.
3. **Protect `main` on GitHub.** Every merge goes live, and today a pull request can be merged while its checks fail.
4. **Try the four things that need a person:** a sandbox booking with its cancellation, a real voice call in English and in Portuguese, the calendar file, and the public site on a phone.

## What was checked

| Check | Result |
|---|---|
| Types, build and tests | No errors, 1,300 tests pass |
| Dependencies | `npm audit` found four new problems in `ws`, which only the development tools use. Fixed here by using 8.23.4. Nothing that goes live was affected |
| Secrets | No keys in the Git history, by a search for the known formats. GitHub also blocks pushes with known keys |
| Public site | Answers in 0.3 seconds, with its security headers. An invalid trip address is refused, an unknown page gives 404 |
| Real flights and stays | One trip from Lisbon to Rome in the sandboxes: flights in 3 seconds, stays in 5, the right total. Nothing was booked |
| Booking in the demo | Three items approved and booked on a computer and a phone screen: no console errors, no sideways scroll, readable contrast |
| Two tabs, blocked browser storage | Work, apart from the first known limit below |
| Surprise me in the demo | Works on both screen sizes. Open-Meteo and Wikivoyage were also asked for real |
| The real LLM | All 21 trips were understood and no rule was broken. "Surprise me" first gave no ideas at all. That is fixed, and its three tests passed three times in a row |
| Surprise me with the real LLM and the flight sandbox | Three cards in 20 seconds, and choosing one filled in the trip. The web search was refused, so the pages came from Wikivoyage |
| Viator, notifications, a screen reader | **Not checked** this time |

## What this phase added

- **New design:** sidebar with several trips, chat and voice as equals, a planner panel, phone layout.
- **Finding a trip:** surprise me, choosing a place on a map, comparing months or dates, up to four date options, several destinations.
- **Choosing:** sort, filter and compare flights and stays, with photos, bags, conditions and the total.
- **Booking:** an approval for each item and price, a check of the price before booking, cancellation, and no second order when an answer is unclear.
- **Afterwards:** itinerary, printout, calendar file, things to do, activity and price changes.
- **For everyone:** six languages in chat and calls, prices in another currency, daily limits on screen, clear errors with "send again", and deleting everything.

## Integrations

| Service | For | State |
|---|---|---|
| Cloudflare Workers, Agents, Workflows | Hosting, trips, bookings | Live |
| Workers AI | Chat, translation, voice | Live, but the free allowance is small |
| Cloudflare Web Search | Airport transport, ideas | **Refused: no credits** |
| Duffel | Flights | Test mode, searches work |
| LiteAPI | Stays | Sandbox, searches work |
| SerpApi | Live prices for a price watch | Free plan, 250 searches a month. Not called in this check |
| Viator | Things to do | **No key yet** |
| Wikipedia, Wikivoyage | Photos and texts | Work, free |
| OpenStreetMap | Maps | Works, for light use only |
| Open-Meteo | Usual weather | Works, for non-commercial use only |
| Frankfurter | Exchange rates | Works, free |
| Web Push | Notifications | Optional. Not called in this check |

## What blocks real bookings

1. **Payments:** taking money, refunds, and what happens when the payment works and the booking doesn't.
2. **Live contracts** with Duffel and LiteAPI, and their rules for sellers.
3. **Law:** selling a flight with a hotel can make you a package organiser in the EU, with duties such as protection against insolvency. Ask a lawyer before anything else here. Terms, a privacy notice and the company's details are also missing.
4. **Accounts.** Today, whoever has a trip's random ID can open it, and a lost browser means a lost trip. A new browser also gets new daily limits.
5. **Unclear bookings:** the app stops and asks a person to check with the provider. It should ask the provider itself. [AUDIT.md](AUDIT.md) has the details (F-02, F-07).
6. **Running it:** alerts when something fails, a person who answers, backups, and a rule for deleting old trips. Logs exist, but nobody is told.
7. **Services for commercial use:** paid plans or replacements for Open-Meteo and the OpenStreetMap tiles, and a legal check of SerpApi, which reads Google's results.

## Known limits

- The texts on the "Surprise me" cards can be general, or not fit the weather next to them: a beach town was suggested for March, with rain on 15 days. They are only as good as the pages behind them, so credits for the web search may help.
- "Delete all my data" counts the trips when it asks. A trip that another tab starts in an empty chat before you confirm is deleted too.
- The first load is about 1 MB of server code and one 86 KB file for the page, compressed. Fast enough today.
- `src/agent/trip-agent.ts` has 3,130 lines. It is well tested but slow to change. Split it before the next large feature.
- Three tests load the whole page. With an empty build cache, they can take longer than their limit of 60 seconds on a slow computer, and pass when run again. It happened twice during this check, and not on GitHub.
- The page may show pictures from any secure address, because photos of hotels and activities come from many. Scripts only run when they are ours.
- Automatic reviews by CodeRabbit are at the end of their trial, so the last pull requests may get none.

## Proposal for the next phase

In this order, one pull request each:

1. **Steady demo:** the paid AI plan with a spending limit, credits, a separate allowance for the evals, and a message when errors rise.
2. **Safety net:** weekly dependency updates, browser tests on GitHub and a full content security policy are done (S1). Branch protection is still to be turned on.
3. **Tidy up:** split `trip-agent.ts`, and delete trips that nobody opened for some months.
4. **Accounts:** sign in by email, the same trips on every device, limits for each person.
5. **Share a trip** with the people who travel along, to read or to vote.
6. **Decide on real bookings.** Linking out to the airline and the hotel, as with Viator, would avoid payments and most of the legal duties. That is my recommendation before building payments.
