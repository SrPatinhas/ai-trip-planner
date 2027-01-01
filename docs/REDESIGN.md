# Redesign: audit and plan

Dec 31, 2026 · `main` at commit bd5a206

## Context

The app plans, books (test only) and watches one trip per browser, on a plain two-column page. The redesign brief (`PROMPTS.md`, entry 019) asks for a three-column product with chat and voice modes, several conversations, date alternatives, comparisons, experiences and a finished-trip view. The brief is in 8 phases and must keep what works.

The booking rules, privacy rules and state ownership are sound and stay. Much of the brief needs new agent and data work, not only styling.

**Decisions**
- Experiences come from Viator and link out to book.
- Work stops after each phase until its pull requests are merged.
- Destination photos come from Wikimedia.

## Audit

Stack: TanStack Start, React 19, Vite 8, Cloudflare Agents (one Durable Object per browser) and a booking Workflow. Styling is one file, `src/styles/app.css`.

| Area | Today | Needed |
|---|---|---|
| Components | Plain HTML. **No Tailwind, shadcn, Radix or Base UI** | Install all of it. Nothing to migrate from Radix |
| Conversations | One trip per browser ID | Several, with a sidebar |
| Chat | Works: resend, failed messages, privacy filter | New look, cards, quick actions. **No attachments exist** |
| Voice | Works: call, mute, interrupt by speaking, 5-minute limit | Voice mode, waves, interrupt button, speaker control |
| Dates | One pair | Up to 4 alternatives per trip |
| Flights and hotels | Duffel and LiteAPI search, 5 cheapest | Bags, conditions, logos, photos, sort, filter. Several destinations |
| Booking | Per-item approval, forward-only states, no double orders | Keep the logic. New review screen and labels |
| Experiences, timeline, documents, calendar | None | New |
| Price history | Flight price watch only | Per-offer changes |
| Tests | 311 server tests, no UI tests | Add component tests |

## Where the plan departs from the brief

1. **Every item keeps its own approval.** `CLAUDE.md` requires a tap for that exact item and price. "Review & Book" starts the price checks, then each item shows its own Approve button. There is no single "Confirm booking" button.
2. **A seventh booking state, "Not confirmed", stays.** It means the provider never answered. Folding it into Failed could cause a double booking.
3. **Experiences are never "Confirmed".** They show "Added" and "Book on Viator".
4. **Some palette colours are too light for text.** On the main background, muted `#6B7C85` reaches 3.8:1 and primary `#437B98` 4.0:1, and 4.5:1 is needed. The brief's colours stay for fills, icons and borders. Small text uses darker shades: muted `#55656E`, primary `#386A84`, success `#157347`, warning `#8A5200`, error `#C0322F`, info `#2563B8`. Field borders use `#6B7C85`.
5. **Dark mode goes.** The page follows the system theme today, and Coastal Blue only defines a light one.
6. **No attachment or image button.** There is nothing behind it.
7. **No account, so no real user name.** Settings gets an optional display name, kept in the browser only.
8. **"Documents" is a printable summary**, marked as a test booking and not a ticket.

## Architecture

- **One conversation = one `TripAgent`.** `src/lib/browser-id.ts` keeps a list of conversation IDs with title, country, dates and last activity in IndexedDB. The current ID becomes the first conversation, so no trip is lost. IDs open trips, so they never go in the URL.
- **Daily limits stay per browser.** A separate owner ID is used in `mayUse`, so a new chat does not reset them. Deleting one chat keeps the count. "Clear all my data" in Settings deletes every chat and the count.
- **Alternatives sit beside the working trip.** `details`, `flights`, `stays` and `transport` stay as the active option, so existing logic and tests hold. `TripState.alternatives` keeps the others, and selecting one swaps it in. Once something is held at a provider, the others are view-only.
- **What is on screen lives in the state.** A new `view` (list, sort, filters) is set through a callable, so "the second option" means the same thing in chat, voice and on the page.
- **The LLM still only reads.** `Reading` in `src/agent/assistant.ts` gains a structured `request`, such as shift dates or find cheaper. Code decides and runs it. `DemoAssistant` learns the same requests.
- **Booking items get a `key`** next to `kind`, because a trip can have several stays. `isHeld`, `moveItem` and workflow step names use it. Saved bookings without one still load. The flight and the first stay keep `flight` and `stay` as their keys, and every other stay has `stay-<id>`.
- **A trip has one first destination and up to three stops.** Flights go to the first destination and back from there. A stop has a number of nights, and the first destination keeps the rest, so that moving the dates or choosing a later flight changes only that stay. Flights home from another city and travel between the places are not part of it.
- **The review and the booking share one list.** `itemsToBook` in `src/agent/booking-items.ts` makes the items that the page shows and that the workflow asks approval for. A chosen item says "Selected". Only the provider's confirmation makes it "Booked".
- **A lock explains itself.** What is booked can still be compared. Trying to change it opens a dialog with the terms and what happens to the rest of the trip, and only a clear yes cancels it.
- **Experiences wait for the bookings.** The search opens once the provider has confirmed the flight and every stay, and it uses their places and days. What the user adds stays in the plan when the trip changes, but it only counts while the trip still goes there on those days.
- **New state fields have defaults** filled in by `onStart`, as today.

## Phases

Each row is one pull request. Each appends its prompts to `PROMPTS.md` and ends with the 8-point report from the brief.

| PR | Content | Main files |
|---|---|---|
| **R0** | This audit and plan as `docs/REDESIGN.md` | `docs/PLAN.md`, `PROMPTS.md` |
| **R1a** | Tailwind 4, shadcn on Base UI, tokens, font, three-column shell, collapsible sidebar, planner panel, drawer and bottom sheet. Existing cards move into the panel unchanged in behaviour | `vite.config.ts`, `tsconfig.json`, `components.json`, `app.css`, `src/components/ui/*`, `layout/*`, `trip-app.tsx` |
| **R1b** | Several conversations, owner ID, Settings, delete one or all | `browser-id.ts`, `trip-app.tsx`, `trip-agent.ts`, `clear-data.tsx` |
| **R2a** | Messages, thinking state, composer, option cards in the chat, quick actions | `chat.tsx`, `option-list.tsx`, `chat/*` |
| **R2b** | Voice mode: orb, waves, fading transcript, controls, option cards | `voice-call.tsx`, `voice/*`, `src/lib/voice-transport.ts` |
| **R3** | Trip header, flag, photo, travellers, date alternatives by chat and by button | `state.ts`, `trip-agent.ts`, `src/domain/alternatives.ts`, `src/providers/places.ts` |
| **R4a** | Bags, conditions, logos, hotel photos, cancellation terms, sort, filter, compare, combined cost | `duffel.ts`, `liteapi.ts`, `flights.ts`, `stays.ts`, `summary.ts` |
| **R4b** | Several destinations with a hotel each, and booking item keys | `trip.ts`, `stays.ts`, `booking.ts`, `workflows/booking.ts` |
| **R5** | Review screen, status per item, lock dialog explaining what a change means, cancel | `booking-panel.tsx`, `travellers-form.tsx` |
| **R6** | Viator search after flights and hotels are booked, filters, add and remove, total | `src/providers/viator.ts`, `src/domain/experiences.ts`, `limits.ts`, `.env.example`, `INTEGRATIONS.md` |
| **R7** | Activity timeline, price changes per offer, remaining context requests | `src/agent/activity.ts`, `src/domain/price-history.ts`, `prompts.ts`, `demo-assistant.ts` |
| **R8** | Booked-trip view, itinerary, printable summary, `.ics` file, empty and error states, final QA report | `src/agent/itinerary.ts`, `src/components/booked-trip.tsx`, `itinerary.tsx`, `src/lib/calendar.ts`, `docs/QA.md` |

### Details that matter

- **Reuse:** `ActionButton` (keeps focus, blocks double taps), the draft-then-choose logic in `OptionList`, `summarise`, `format.ts`, `lockedReason` and `DeletedTrip` keep their behaviour and get new styling.
- **Voice:** the call hook moves above the Chat/Voice switch, so switching never drops a call. The library exposes the microphone level but not the playback level, so a custom `transport` (a supported option) measures incoming audio, silences it, and sends the library's `interrupt` message.
- **Alternatives:** each costs one flight and one hotel search. Totals use the cheapest pair until the user chooses, and say "Estimated". Expired offers say so and offer a new check.
- **Sorting:** the search keeps the cheapest, fastest and best-balanced flights, not only the 5 cheapest. "Recommended" is a fixed rule on price, duration and stops.
- **Prices:** Duffel and LiteAPI return totals for the whole party. Cards show that total first, with the per-person share below it.
<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:67bf69b53841e5d97abcc43edf5ac7652be9ba446d8b1b3303a32a191a08db44 -->

- **Price changes:** offers get new IDs in every search, so they are matched by airline, route and times, or by hotel and room. Two prices are compared only when the dates, the number of travellers, room occupancy for stays, the currency and the conditions are the same too: bags and refund and change terms for a flight, or meals, cancellation terms and fees paid there for a stay. If any of these differs or is missing, or the match is otherwise uncertain, no change is shown. Only prices the app really received are stored, with the trip, and they are deleted with it. Two offers in one search that look the same are not compared either.

<!-- /coderabbit-ai-generated:v1 -->
- **Activity:** every change of a trip goes through one method, which compares the trip before and after and writes down what happened. So it makes no difference whether a tap, a message or a call caused it. The latest 60 events are kept. A trip from before this step starts with an empty list.
- **Requests:** the LLM only names a request, such as "cheaper" or "change the stay". Code runs it. The flight or stay that is chosen now comes back when nothing better is found, and a booked one is never searched for again.
- **Booked trip:** it only appears when the provider confirmed the flight and every stay, and what is chosen is what was booked. The page, the printout and the calendar file are made from the same itinerary. None of them leaves the browser.
- **Flags:** SVG files, because Windows does not draw flag emoji. The country comes from the place lookup.
- **Missing data:** a hotel without a photo or a fare without conditions says so. Nothing is filled in.

## Dependencies

- **App:** `tailwindcss`, `@tailwindcss/vite`, `@base-ui/react`, `lucide-react`, a flag SVG package, one self-hosted font, and what `shadcn init` adds.
- **Tests:** `jsdom` and Testing Library.
- **Needed before Phase 6:** a free Viator affiliate key (`VIATOR_API_KEY`).

## Risks

| Risk | Response |
|---|---|
| Exact shadcn setup in an existing project | Check `shadcn init --help` first, and confirm no Radix package is installed |
| Viator's API docs refused automated reading. The request, prices and link rules come from its partner guide, but the duration, destination and label fields are unconfirmed | Phase 6 was built without a key. Check it with a real one before it is turned on. A missing duration or label is shown as unknown, never filled in |
| LiteAPI's photo field name is unconfirmed | Check one sandbox response in 4a |
| The current model may misread the new requests | Add eval trips, run `npm run eval`, and ask when unclear |
| 4b touches the double-booking protection | Own pull request, with existing booking tests unchanged except for keys |
| Waves and animation distract | Respect the reduced-motion setting |

## Verification

**Every pull request**
- `npm run typecheck`, `npm test` and `npm run build`. The baseline at the commit above: all three pass, with 311 tests.
- `npm run dev:demo` in Chrome at 1440, 820 and 390 px: no console errors, no sideways scroll, keyboard-only use, and a contrast check.
- The existing server tests stay. One changes only when the behaviour changes on purpose, and the report names it.

**New tests**
- **Unit:** alternatives, sorting, price matching, timeline, calendar and Viator parsing.
- **Agent:** swapping alternatives, locks, limits across chats, moving the old browser ID, and the same context in chat and voice.
- **Component:** sidebar, cards, approval, and voice states.

**With real sandbox keys**
- Phase 4: one flight and one hotel search.
- Phase 5: one test booking and cancellation with each provider.
- Phase 2: one voice call. Someone has to speak, and it uses part of the free daily AI allowance.
- Phases 3 and 7: `npm run eval`, which uses the same allowance.

**Phase 8** runs the brief's full QA checklist and lists what is still open.
