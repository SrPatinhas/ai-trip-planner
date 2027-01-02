# Trip planner engineering audit

Dec 27, 2026 · `main` at commit 2391c07

## What was fixed since

The report below describes commit 2391c07 and is kept as it was written, so its line numbers and its description of the code are about that commit. The pull request that added this file also fixed what the current app (Phase 1) needs:

| Finding | Fixed | Still open |
| --- | --- | --- |
| F-01 | Only a trip's exact address is routed. The totals have their own table | |
| F-02 | Clear advice, the provider's ID, "It was not booked", and nothing else is booked until then | Looking it up at the provider (Phase 2). Until then, only someone with the provider account can really check |
| F-03 | Status only moves forward. An order needs an approved item in an open trip | |
| F-04 | Every run is checked on a timer until it ends | |
| F-05 | Status and code are read together | The meaning of the codes comes from documentation, not from a real answer |
| F-06 | A new flight search after a refused order, a cancellation or a released item | The demo still accepts a used search. Duffel's sandbox has to confirm the rest |
| F-07 | A second tap to cancel, the refund, and "already cancelled" counts as done | A durable cancellation (Phase 2) |
| F-08 | Times, dates, room, refund terms and fees next to Approve | Terms that change during the last price check |
| F-09 | Check-in is the day the flight lands | Arrivals just after midnight count as the new day |
| F-10 | Longer waiting time, "no answer yet", and a message counts once | An ID for every other action |
| F-11 | Tests for the server-side fixes above, including the two rules that could be removed unnoticed | Component tests, a browser test in CI, and a sandbox run |
| F-12 | Runs are noted before they start and deleted by that note | |
| F-13 | Temporary errors are retried and have their own message | |
| F-14 | Typed voice messages are dropped, and length is limited first | |
| F-15 | A new watch ends after 60 days | Limits per IP address |
| F-16 | Plain requests are refused | Deleting idle trips needs a decision on how long to keep them |
| F-17, F-18 | Says when a choice was not applied. Honest counts, and fees in every price | Fees in another currency are named, but not counted towards the budget |
| F-19, F-20, F-21 | Results next to the control, choices that need a confirmation, kept focus, contrast and wrapping | A test with a real screen reader |
| F-22 | Asks for adults, checks age on saving and names the wrong field | Trips with children |
| F-23 | A call that drops can go on for a minute without counting again. Voice connects at the first call | Reconnecting before the server notices the break is still refused |
| F-24, F-25, F-28, F-30, F-32 | Deadline shown, errors logged without personal data, local dates, no approval while offline, label and unused packages | |
| F-29 | A slow first connection is explained, with a retry. A page that breaks says so | A check of the saved version |
| F-31 | Security headers, with a content security policy that only runs our own scripts | Comparing LiteAPI's confirmed price |
| F-26, F-27, P-1 to P-4 | | Phase 2, or a decision first |

## Summary

**Overall: Acceptable with improvements for Phase 1, and not ready for Phase 2.** Booking rules and state ownership are well designed. One High security flaw must be fixed before the app is public. The recurring weakness is recovery: what happens after a provider, a workflow or a connection gives an unclear answer.

- **Critical findings:** none.
- **Blocks a public Phase 1:** F-01. An anonymous visitor can reset the daily limits that cap your spending.
- **Blocks Phase 2:** F-01 to F-12, P-1 to P-4, and the rows marked “Phase 2” under Other findings.
- **Baseline:** type check, 264 tests and build pass. `npm ci` reported no known vulnerabilities.

Phase 1 here means the current app: test bookings only, no accounts, no payments. Phase 2 means real bookings and payments with real traveller data. The repository does not define either phase, so these come from the audit request.

## Verdicts

| Area | Verdict | Deciding evidence |
| --- | --- | --- |
| Frontend | Acceptable with improvements | Strict types and server-owned state. But a slow or interrupted action is shown as failed while it succeeds (F-10), and the approval omits terms (F-08) |
| Backend | Acceptable with improvements | One atomic booking attempt per approval. But a booked item can return to “Not booked” (F-03), and a dead run locks the trip (F-04) |
| Architecture | Acceptable with improvements | One owner per trip, and code rather than the LLM decides each step. No order record or reconciliation (P-1, F-02) |
| Security | Acceptable with improvements, once F-01 is fixed | No way found to book without approval or open another trip without its ID. The library’s extra routes and messages were not accounted for (F-01, F-14) |
| Tests | Junior-level implementation | Two of the app’s own booking rules can be removed and all 21 booking tests still pass. No UI tests and no check against a real provider (F-11) |
| Overall | Acceptable with improvements | Fundamentally sound, with specific and fixable defects |

QA Agent 2 rated the tests “Acceptable with improvements”. I lowered that as Team Lead, because the untested rules are the ones that prevent a duplicate booking. The existing race and approval tests are good.

## What to do first

1. Allow only the exact agent address and move the shared totals away from visitor names (F-01).
2. Let booking status move forward only, and check running bookings on a timer (F-03, F-04).
3. Make price-check retries work, and correct the false message (F-13).
4. Start a new flight search after any order attempt or cancellation (F-06).
5. Fix the advice after an unconfirmed booking (F-02) and the hotel check-in date (F-09).
6. Close the voice text route and limit text length first (F-14).
7. Add the missing booking tests with each fix, then run one sandbox booking and cancellation per provider (F-11).

## Main findings

Severity is given for each phase. **Reproduced** means a test or a browser run showed it. **Traced** means it follows from the code. **Risk** means it needs a live check.

### F-01 A visitor can reset the limits for everyone

- **Severity:** High in Phase 1 if public, High in Phase 2. **Status:** Reproduced in full by two reviewers. I re-ran it on a clean copy.
- **Where:** `src/server.ts:11-15`, `src/agent/access.ts:8`, `src/agent/usage-limits.ts:4, 77-80`, `src/agent/trip-agent.ts:639`
- **Now:** The agents library also accepts `/agents/trip-agent/<id>/sub/trip-agent/<any name>`, and a request header that does the same. The app checks only the first ID.
- **Why it is wrong:** The shared total is stored under the name `everyone`, in the same column as visitor IDs.
- **Scenario:** Someone opens the child agent called `everyone` and clears its data. All shared totals disappear, so the cap on AI, voice, web search and price checks is gone. No other trip is exposed.
- **Fix:** Before routing, accept only `/agents/trip-agent/<name>` and refuse the header `x-cf-agents-subagent-url`. Keep totals in a separate table. The edge check blocked both routes in a copy, and the agent tests still passed.
- **Blocks:** Phase 1 when public, and Phase 2. **Needs:** code change and tests.

### F-02 An unconfirmed booking has no way out

- **Severity:** Medium in Phase 1, High in Phase 2. **Status:** Reproduced.
- **Where:** `src/domain/booking.ts:44-47`, `src/agent/trip-agent.ts:450, 517-539, 1029-1036`, `src/providers/liteapi.ts:152`
- **Now:** The item becomes “unknown” for good. Nothing asks the provider later, and LiteAPI’s booking ID is discarded.
- **Why it is wrong:** Not retrying is right. Never finding out is not.
- **Scenario:** The airline times out. The app says “start the booking again”, then “already booked, cancel it”, but cancelling is refused. It also offers to book the hotel for a flight that may not exist. Clearing the trip is the only exit.
- **Fix:** Add a lookup by booking key to the provider interface and check on a schedule. For Phase 1, correct the wording, add “I checked, it was not booked”, and pause the other item.
- **Blocks:** Phase 2. **Needs:** architectural decision, code change and tests.

### F-03 A booked item can return to “Not booked” and be ordered twice

- **Severity:** Medium in Phase 1, High in Phase 2. **Status:** Reproduced by injecting a lost reply. It is rare.
- **Where:** `src/agent/trip-agent.ts:471-488, 517-526, 826-835, 847-853`
- **Now:** Status updates do not check the current status. If sending an approval reports an error after it arrived, the item goes back to “approval”.
- **Why it is wrong:** The duplicate guard works within one booking run only. A new run gets a new key.
- **Scenario:** The flight is booked and the late error reopens it. At the end it reads “Not booked”. The user books again, and the provider receives two orders. In the same window, a trip can be cleared while an order is being placed.
- **Fix:** Allow only forward status changes. Let the atomic claim set “booking”, and refuse a claim on a cleared trip.
- **Blocks:** Phase 2. **Needs:** code change and tests.

### F-04 A booking run that dies locks the trip for good

- **Severity:** Medium in Phase 1, High in Phase 2. **Status:** Reproduced locally by terminating a run.
- **Where:** `src/agent/trip-agent.ts:190, 209-221, 620`
- **Now:** The repair code handles dead runs, but it is only planned when the library has no record of the run. Every started run has one.
- **Why it is wrong:** The library reports a failure once and ignores an error in that report.
- **Scenario:** The run ends without telling the agent. Changes and new bookings are refused. If the item was “booking”, the trip cannot be deleted either.
- **Fix:** Check every running booking on start and on a repeating timer.
- **Blocks:** Phase 2. **Needs:** small code change and a test.

### F-05 Provider refusals and doubtful answers are mixed up

- **Severity:** Medium in Phase 1, High in Phase 2. **Status:** Mapping reproduced with stubbed answers. Code meanings come from provider documentation.
- **Where:** `src/providers/liteapi.ts:158-167`, `src/providers/duffel.ts:149-160, 187-190`
- **Now:** LiteAPI 400 with code 2014 or 5000 becomes “failed”. Duffel 401 and 429, and LiteAPI 409 with code 2001, become “unknown”.
- **Why it is wrong:** LiteAPI describes 2014 and 5000 as unfinished or uncertain. “Failed” lets the user book again. The others are most likely clear refusals, and “unknown” locks the trip.
- **Scenario:** The hotel answers 400/2014, the app says it refused, and the user books a second hotel.
- **Fix:** Decide on status and code together, with a list of definite refusals. Treat the rest as unknown.
- **Blocks:** Phase 2. **Needs:** code change and tests.

### F-06 The app reuses a flight search that Duffel may treat as spent

- **Severity:** Medium in Phase 1, High in Phase 2. **Status:** App behaviour reproduced. Duffel’s live answer is a risk to check.
- **Where:** `src/providers/duffel.ts:154, 196-200`, `src/agent/trip-agent.ts:446-463, 535-538`
- **Now:** After a refused or cancelled flight, the same list stays open and the app says “Choose another option”.
- **Why it is wrong:** Duffel documents two errors for this case that ask for a new search. The app turns both into “unknown”.
- **Scenario:** The airline rejects a phone number. The user corrects it and tries again. The flight becomes “Not confirmed” and the trip locks, though nothing was booked. An existing test expects rebooking to work, because the demo provider allows it.
- **Fix:** Drop the flight list after any order attempt or cancellation. Make the demo refuse a reused search.
- **Blocks:** Phase 1 cancellation if the sandbox confirms it, and Phase 2. **Needs:** code change and a sandbox test.

### F-07 Cancelling is one tap, hides charges and may never settle

- **Severity:** Medium in Phase 1, High in Phase 2. **Status:** Reproduced with a stubbed provider.
- **Where:** `src/agent/trip-agent.ts:445-463`, `src/providers/duffel.ts:139-143`, `src/providers/liteapi.ts:170-176`, `src/components/booking-panel.tsx:134-138`
- **Now:** One tap cancels. Refund amounts and cancellation charges in the answer are ignored. The call runs outside the durable workflow.
- **Why it is wrong:** If the confirmation is lost, each retry fails because the order is already cancelled.
- **Scenario:** A flight is cancelled at the airline, but the app says “treat it as still booked” every time.
- **Fix:** Show the refund, ask for confirmation, then cancel in a workflow that looks the order up. Count “already cancelled” as success.
- **Blocks:** Phase 2. **Needs:** code change, tests and an interface change.

### F-08 The approval does not show what is being approved

- **Severity:** Medium in Phase 1, High in Phase 2. **Status:** Seen in the browser.
- **Where:** `src/components/booking-panel.tsx:104-133`, `src/domain/booking.ts:19-34`, `src/providers/liteapi.ts:58-60, 115-122`
- **Now:** The card shows a title and a price. Dates, room, refund terms, travellers and fees paid at the hotel are missing.
- **Why it is wrong:** The page promises the “exact price”. Terms that change during the final price check are dropped too.
- **Scenario:** “Approve €540.00” does not mention €16.00 due on arrival, or that the room is not refundable.
- **Fix:** Store the offer’s terms in the booking item and show them beside the button. Ask again when they change.
- **Blocks:** Phase 2. **Needs:** code change and tests.

### F-09 Hotel check-in ignores overnight flights

- **Severity:** Medium in Phase 1, High in Phase 2. **Status:** Reproduced.
- **Where:** `src/agent/trip-agent.ts:928`, `src/providers/liteapi.ts:94`, `src/domain/trip.ts:234`
- **Now:** Check-in is always the departure date, although the flight is chosen first and its arrival date is known.
- **Why it is wrong:** The night count, budget filter and total include a night in the air.
- **Scenario:** Lisbon to Tokyo leaves on 12 May and lands on 13 May. The user pays for the night of 12 May.
- **Fix:** Use the flight’s local arrival date. Search again when the flight changes, and refuse when no nights are left.
- **Blocks:** Phase 2. **Needs:** code change, test and a small product decision for arrivals just after midnight.

### F-10 Slow or interrupted actions are shown as failed, then succeed

- **Severity:** Medium in Phase 1, High in Phase 2. **Status:** Reproduced.
- **Where:** `src/components/trip-app.tsx:86-107`, `src/components/chat.tsx:43-49`
- **Now:** The library gives up after 30 seconds, or when the connection drops. The server carries on. The page says “That didn’t work”.
- **Why it is wrong:** A hotel cancellation may take 130 seconds, so the page reports a result that it does not know.
- **Scenario:** The connection drops during a message. The user presses “Try again” and the message is processed twice. This cannot book twice.
- **Fix:** Give each action an ID, confirm receipt quickly, and show the outcome from the trip’s state. Separate “refused” from “no answer yet”.
- **Blocks:** Phase 2. **Needs:** architectural decision, code change and tests.

### F-11 Tests do not protect the riskiest rules

- **Severity:** Medium in Phase 1, High in Phase 2. **Status:** Reproduced by changing the code and running the tests.
- **Where:** `test/booking.test.ts:376`, `test/provider-booking.test.ts`, `src/providers/demo-booking.ts`
- **Now:** All 21 booking tests pass after removing the duplicate guard and allowing five retries. They also pass when “unknown” is recorded as “failed”.
- **Why it is wrong:** The demo provider cannot be slow, fail oddly or answer “unknown”. Provider tests ignore missing fields, wrong hosts and wrong headers.
- **Scenario:** A refactor removes the guard, CI is green, and a restart books twice. Separately, a renamed provider field is first noticed by a user.
- **Fix:** Use a scriptable fake provider, check whole requests, add component tests and one browser test. Add an opt-in sandbox suite, and run the LLM evals once.
- **Blocks:** Phase 2, and any Phase 1 claim that real-data search works. **Needs:** tests.

### F-12 “Nothing is left on the server” is not always true

- **Severity:** Low in Phase 1, Medium in Phase 2. **Status:** Reproduced with a slow start simulated.
- **Where:** `src/agent/trip-agent.ts:389-401, 616-651, 796-809`
- **Now:** Deletion removes only the runs that the library has recorded. A run that is still being created is missed.
- **Why it is wrong:** The page confirms a deletion that is incomplete. The normal case, with recorded runs, works.
- **Scenario:** The user starts a booking and clears at once. The page confirms, and a run is still active. If the agent also stopped at that moment, a later approval can leave traveller details in it for up to an hour after it ends.
- **Fix:** Save the run ID before starting it, and delete by that ID as well.
- **Blocks:** Phase 2. **Needs:** code change and a test.

## Other findings

| ID | Severity P1 / P2 | Where | Problem and scenario | Fix | Blocks | Needs | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| F-13 | Medium / Medium | `workflows/booking.ts:14, 49-56` | The price check catches every error, so its two retries never run. One brief outage ends the booking with “It is no longer available”, which is false | Rethrow temporary errors. Give them their own message | Neither | Code, test | Reproduced |
| F-14 | Medium if public / Medium | `trip-agent.ts:295`, `trip.ts:122`, `private-details.ts:11` | The voice library accepts typed messages without a call. 480 KB texts were stored after the quota was used up. The privacy check took 0.9 s on 40,000 characters | Drop those messages and cap length first. A plain `onMessage` method does not work here, because the library replaces it | Neither | Code, test | Reproduced |
| F-15 | Medium if public / Medium | `limits.ts:5-24`, `usage-limits.ts:22` | Limits depend on an ID that the browser invents. Five IDs can hold all five price watches for months. Your documents accept this for messages, not for watches | Limit how long a watch keeps its place. Add limits per IP address | Phase 2 | Decision, code | Traced |
| F-16 | Medium if public / Medium | `server.ts:14`, `trip-agent.ts:174-188` | Any plain request with a new ID creates stored data, with no rate limit. Abandoned trips never expire, and nobody can delete them | Refuse plain requests. Delete idle trips on a timer | Phase 2 | Decision, code | Reproduced |
| F-17 | Medium / Medium | `trip-agent.ts:263-267, 1018` | With both items chosen, “I’ll take the second hotel” changes nothing, and the reply sounds like acceptance. A message with a change and a price watch loses its errors | Say when a choice was not applied. Always run the next step | Neither | Code, test | Reproduced |
| F-18 | Medium / High | `replies.ts:16`, `stays.ts:27`, `trip-agent.ts:933, 972` | “I found 5” is counted after cutting the list to five. “The cheapest” covers 50 hotels not requested by price. Fees are missing from chat and voice, and fees in another currency bypass the budget | Say what was compared. Use one price with fees everywhere | Phase 2 | Code, test | Reproduced |
| F-19 | Medium / Medium | `trip-agent.ts:861-880`, `details-form.tsx:38-51` | Failures inside an action return as success. The form discards the edits, and the reason appears only in the chat, often off screen | Return a typed result and show it beside the control | Neither | Code, test | Reproduced |
| F-20 | Medium / High | `option-list.tsx:42-51`, `booking-panel.tsx:120-138` | Keyboard focus is lost after most actions (WCAG 2.4.3). An arrow key commits a flight at once (3.2.2) | Choose locally, confirm with a button that stays on the page, then move focus | A WCAG AA claim | Code, test | Reproduced |
| F-21 | Medium / Medium | `app.css:3-7, 52-59, 154-169` | Field borders have 1.3 to 1.6:1 contrast, and 3:1 is needed. On 360 px phones and narrower, hotel fees overlap the room text | Add a darker field border and let the row wrap | A WCAG AA claim | Code | Reproduced |
| F-22 | Low / Medium | `travellers-form.tsx:29`, `travellers.ts:36`, `prompts.ts:19` | Children are priced as adults and refused only at Approve. Any invalid field gives one message about the phone number | Ask for adults, check age on saving, and name the wrong field | Phase 2 | Code, product decision | Reproduced |
| F-23 | Medium / Medium | `voice-call.tsx:14`, `trip-agent.ts:274-312` | Each reconnect counts as a new call, so one unstable call can use all three a day. It can also be refused as “another tab” | Let the same call resume. Connect only when voice is used | Neither | Code, test | Reproduced in part |
| F-24 | Low / Medium | `workflows/booking.ts:16`, `booking-panel.tsx:120` | An approval expires after 30 minutes and the page never says so (WCAG 2.2.1) | Store and show the deadline, and warn before it | Phase 2 | Code | Traced |
| F-25 | Low / Medium | `workflows/booking.ts:53-55`, `cloudflare.config.ts` | Booking errors are discarded without a log, so “Not confirmed” cannot be investigated | Log ID, status and code, never personal data. Turn on observability | Phase 2 | Code | Traced |
| F-26 | Low / Medium | `cloudflare.config.ts:21-58`, `trip-agent.ts:175` | All modes deploy to the same Worker. A demo deploy would replace the real app, with real trips on invented data | Use separate names per environment, and deploy from CI | Phase 2 | Decision, code | Traced |
| F-27 | Low / Medium | `trip-agent.ts:139-1090` | One class of about 950 lines handles chat, voice, search, booking, watches and deletion | Keep one agent and move the rules into plain modules | Neither | Code | Traced |
| F-28 | Low / Medium | `trip-agent.ts:1076` | “Today” is UTC. In Los Angeles in the evening, tomorrow’s date is refused | Use the saved time zone for trip dates | Neither | Code, test | Reproduced |
| F-29 | Low / Medium | `trip-app.tsx:131`, `__root.tsx`, `state.ts:31` | A refused first connection shows “Connecting” for ever. There is no error page of its own, and the saved state’s version is never checked | Explain and offer a retry. Check the version | Phase 2 | Code, test | Reproduced in part |
| F-30 | Low / Medium | `booking-panel.tsx:33, 120`, `trip-app.tsx:147` | Approve stays active offline and runs after reconnecting. An older tab books with outdated names | Disable it while offline. Read names again at approval | Phase 2 | Code, test | Reproduced |
| F-31 | Low / Medium | `server.ts:16`, `liteapi.ts:124` | No security headers are set. LiteAPI bookings never compare the confirmed price | Add a content security policy. Check the amount | Phase 2 | Code, test | Headers reproduced, price traced |
| F-32 | Low / Low | `price-watch.tsx:113`, `package.json:10-11` | The price target does not say that it is per traveller. Two packages are unused: `@ai-sdk/react` and `@cloudflare/ai-chat` | Change the label and remove the packages | Neither | Code | Traced |

Smaller items are in the role reports.

## Phase 2 readiness: not ready

The current design can grow into Phase 2, but these parts do not exist yet. All four are High, block Phase 2 and need an architectural decision.

| ID | Missing | Evidence | Consequence | Recommendation |
| --- | --- | --- | --- | --- |
| P-1 | A lasting order record | `trip-agent.ts:384-389, 498-515`, `state.ts:46` | A confirmed order can lose its provider ID. Clearing a trip removes the only link to a real order | An order store outside the trip, written before each provider call, with a unique key |
| P-2 | Accounts and permissions | `access.ts:8-16`, `browser-id.ts:20-34` | Whoever has the browser’s ID has full control, and losing it loses the orders | Accounts, sessions and a fresh sign-in check for approve and cancel |
| P-3 | Complete offer and money data | `flights.ts:4-24`, `stays.ts:4-16`, `travellers.ts:6-19`, `money.ts:1-7` | Fare rules, baggage, refund deadlines, passports and children cannot be stored | A versioned quote with price, fees, terms and expiry. Exact amounts instead of floating point |
| P-4 | A payment design | `duffel.ts:113`, `liteapi.ts:143` | There is no place for a bank check, refunds, provider webhooks or one item failing after payment | One checkout that owns quotes, approvals and payment, with one order per provider |

Also needed: checking both items before the first approval, encrypted traveller data with set retention, fraud limits, staff access with an audit log, and legal advice on selling a flight and hotel together. SerpApi reads Google Flights by scraping, so review it before commercial use.

Keep the code that refuses live provider keys until all of this is in place.

## What is sound

- Clients cannot write trip state (`trip-agent.ts:165`), and workflow-only methods cannot be called from the browser.
- The server checks the approval ID, price and travellers (`trip-agent.ts:430-437`). A double tap books once.
- The LLM has no tools and cannot book. Its answers cannot quote prices (`assistant.ts:101-106`).
- Test keys are enforced for Duffel and LiteAPI (`duffel.ts:55`, `liteapi.ts:79`).
- Choices from an older list are refused (`trip-agent.ts:1043-1047`).
- Price watches handle time zones, clock changes and overlapping checks, and are well tested.
- Provider keys stay out of errors, and a pattern search of the Git history found none.

## How it was reviewed

Eight reviewers inspected the code separately. A second round then tried to disprove their findings. As Team Lead, I read almost all the application source, and the booking tests in full. I re-ran the F-01 attack and wrote my own checks for F-02 to F-05, F-09 and F-13. I also repeated both test-removal checks in F-11.

| Area | Primary | Independent |
| --- | --- | --- |
| Frontend architecture | Senior Developer 1 | Architect |
| Backend architecture | Senior Developer 2 | Architect |
| Booking lifecycle | QA 1 | Senior Developer 2, Security |
| Provider integrations | QA 2 | Senior Developer 2 |
| Search data accuracy | QA 1 | QA 2, Senior Developer 2 |
| Security | Security | Architect, Senior Developer 2 |
| UI behaviour | UX/UI | QA 1 |
| Accessibility | Accessibility | UX/UI, QA 1 |
| Persistence and deletion | Senior Developer 2 | Security, QA 2 |
| Phase 2 readiness | Architect | Security, both Senior Developers |

No High or Medium finding was disproved. These disagreements were settled with evidence:

- **Agent routing:** the Architect first called it sound, then withdrew that after opening the `everyone` agent (F-01).
- **Double booking:** QA 1 said it could not happen. That holds within one run, but two orders were reproduced across runs (F-03).
- **LiteAPI errors:** the Architect called the mapping sound. QA 2 was right that it is not (F-05).
- **Deletion:** three reviewers called it sound, then found cases that it misses (F-12).
- **Accessibility:** three findings were rated High. Two reviewers lowered them for Phase 1, because every main task still works by keyboard.
- **Invented test flights:** this is a documented choice in `docs/PLAN.md`, not a defect. Flight search therefore shows no real fares. Please confirm that you accept this for Phase 1.

## Not verified

- Real Duffel, LiteAPI, SerpApi, Workers AI, voice and push. There were no keys, so providers were stubbed.
- A Cloudflare deployment, including its logs and how it handles terminated runs.
- Provider documentation was read through a summarising tool. Check exact wording before relying on it.
- Real screen readers, Safari, Firefox and phones.
