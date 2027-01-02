# Project plan

## Goal

A trip planner that a person can talk or type to. It finds the parts of a trip, books them one at a time with approval, and watches prices.

**Not included:** real bookings, real payments, user accounts and an external database.

## User flow

1. **Trip details.** The agent collects origin, destination, dates, number of travellers and budget. It asks only for what is missing.
2. **Airport transport.** It asks whether transport is needed and from where, then suggests options with links.
3. **Flights.** It shows outbound and return options with the total price for all travellers.
4. **Place to stay.** It asks for the type (hotel, apartment or hostel), area and nightly budget, then searches from the day the chosen flight lands.
5. **Trip summary.** One screen shows every item and the total. Any item can be swapped.
6. **Booking.** For each item, the app rechecks the price, asks for approval, then books it.
7. **Price watch.** The user picks a schedule and target price, and gets a notification when the price drops.

**Without a place or dates,** "Discover and surprise me" comes first. It asks what is known already (a place, a month or a day), how long, from where and for how many, and for a mood when the place is open. Choosing one of its three ideas fills in the trip, and step 1 goes on with what is missing.

## Architecture

```mermaid
flowchart LR
  UI["Browser: React and TanStack Start"] <-->|"chat and voice over WebSocket"| Agent["Trip agent (Durable Object)"]
  Agent --> AI["Workers AI: LLM, speech to text, text to speech"]
  Agent --> Search["Duffel, LiteAPI, SerpApi, Web Search"]
  Agent --> WF["Booking workflow"]
  WF -->|"waits for approval"| UI
  WF --> Book["Duffel and LiteAPI sandboxes"]
  Agent -->|"scheduled price checks"| Search
  Agent -->|"price dropped"| Push["Browser notification"]
```

- **One Worker** serves the web app and hosts the agent and workflow.
- **One agent per conversation**, found by a random ID that the browser creates. A browser can have 20. They share one owner ID, so a new conversation does not reset the daily limits.
- **Code controls the steps.** The LLM reads the request and writes replies. It does not decide when to book, and it never supplies a price.
- **Each provider sits behind an interface**, so tests can use fakes.

## Where data is kept

| Data | Place | Reason |
|---|---|---|
| Conversation, current trip, options found | Agent storage | Must survive a refresh or restart |
| Price watches and price history | Agent storage | Checks run while the browser is closed |
| What happened to the trip, and the prices that its searches found | Agent storage | A new search can show what changed |
| List of conversations with their random IDs, owner ID, optional name, preferences | Browser storage | Only this browser needs them. The owner ID also goes to each agent, which never shows it |
| Traveller names, birth dates, contacts | Browser storage | Sent only to book an approved item, and never to the LLM |
| The same details, after an approval | Booking workflow, deleted with the trip or one hour after it ends | A booking must survive a restart |

If someone types such details in the chat, the agent removes contacts, document numbers, birth dates and names introduced as names ("my name is...") before it stores the message or sends it to the LLM. A place in the form that contains them is refused. Other names can't be told apart from places with certainty, so the page also asks people to leave them out.

"Delete this trip", or "Delete" in the menu of a chat, deletes one conversation, and "Delete all my data" in Settings deletes every one, the traveller details and the preferences. Each asks first. The page says that a trip is gone only after the server confirms that nothing of it is left, booking workflows included. The daily counts stay when one trip is deleted, because the others share them, and go when all are. If something cannot be deleted yet, the agent keeps trying. Clearing does not cancel test bookings, so the page first shows the ones that are left, with their codes. If nothing is deleted, the counts go when the app is first used on a later day.

## Booking rules

1. Recheck the price immediately before asking for approval.
2. Approval is a tap on the screen that shows the item and exact price. A spoken "yes" is not enough. The page is the only thing that offers it, and chat and voice cannot reach it. The server checks the item, the price and that the approval is still open, but it cannot prove that a person tapped: whoever has the trip's random ID can send the same request. That is acceptable only because every booking is a test.
3. If the price changes after approval, ask again.
4. A retry must never create a second booking.
5. If the provider does not say whether it booked, show "not confirmed" and never try again. Nothing else is booked until the user has looked at the provider and says that it was not booked.
6. A status only moves forward, so a late or repeated message can't reopen a booked item.
7. A flight search serves one order. After a refused or cancelled one, search again.
8. If one item fails, stop. Show what is booked, and offer alternatives or cancellation.

## Decisions

| Decision | Reason | Trade-off |
|---|---|---|
| Test bookings only | No payment, refund or support risk | Duffel's test flights have invented prices and times |
| SerpApi for price watches | Test prices cannot be tracked | It scrapes Google Flights, and the free plan has 250 searches a month |
| LiteAPI for stays | Its sandbox follows the full booking flow | A second provider to maintain |
| Transport as links | The transfer APIs reviewed mostly need a partner agreement | Not booked inside the app |
| Agent storage instead of browser only | Scheduled checks need data on the server | Some trip data leaves the browser |
| Separate demo mode | Anyone can try the flow, and tests can run, without accounts | Stand-ins to maintain for each service |
| Ideas are written by the LLM from web pages, and checked by code | Only the LLM can turn pages into a reason to go | Its texts can be wrong, so the cards say who wrote them and link the pages. Code finds the place, the weather, the dates and the price, and drops every sentence with a number, price or link |
| Wikivoyage when the web search has no credits | The feature works for free | Fewer pages than the whole web, and no news |
| English voice first | Keeps the first version small | Other languages came with E12 |

The interface must label test flights and live prices clearly, because they come from different sources.

## Limits

- **Workers AI:** 10,000 free Neurons a day. Listening to a call uses 700 a minute and speaking about 1,360 for every 1,000 characters, so a full five-minute call takes at least 3,500. Calls end after five minutes, with at most ten a day for everyone. More than about two a day needs the paid plan.
- **SerpApi:** a daily watch uses about 30 searches a month. The demo allows five watches in total, about 150 a month, and leaves the rest for testing. A new watch ends after 60 days, so that it does not keep its place for good.
- **Public demo:** daily limits on searches, messages and call time, for each visitor and for everyone together. Step 2 adds the one for messages: 60 for each browser and 200 in total, about the free Neurons of a day. Step 4 adds those for searches, listed in `src/domain/limits.ts`.

## Pull requests

Each row is one pull request. Everything up to PR 6 covers the assignment.

| PR | Content | Done when | Accounts needed |
|---|---|---|---|
| 1. Project base | TanStack Start app, empty agent, type check, tests and build in GitHub Actions | The app runs locally and checks pass | None |
| 2. Trip chat | LLM replies, trip details form, memory, daily message limit | A trip survives a refresh | Cloudflare |
| 3. Flights | Duffel search and result cards | Options match route, dates and travellers | Duffel |
| 4. Stays and transport | LiteAPI search, transport suggestions, trip summary | A full trip shows one total | LiteAPI, AI Gateway credits |
| 5. Booking | Workflow, approvals, price changes, failures | Nothing can be booked without approval | Duffel, LiteAPI |
| 6. Evals and limits | About 10 test trips, usage caps | No invented price and no unapproved booking in any test | None new |
| 7. Price watch | Schedules, history, notifications | A price drop sends a notification with the tab closed | SerpApi, notification keys |
| 8. Voice | Call button, live transcript, mute, interruption | A trip can be planned by voice | None new |
| 9. Submission | Demo link, screenshots, final README and prompt history | A new person can run it from the README | None new |

After the first eight, an [audit](AUDIT.md) of the whole code led to one more pull request with its fixes for the current app. What it found for real bookings and payments is not planned yet.

### Redesign

A new interface in the Coastal Blue style, with several conversations, date alternatives and experiences. The audit, the design decisions and the details of each step are in [REDESIGN.md](REDESIGN.md). Each row is one pull request, in this order.

| PR | Content | Done when | Accounts needed |
|---|---|---|---|
| R0. Audit and plan | The audit and these steps | The plan is agreed | None |
| R1a. Design system and layout | Tailwind, shadcn/ui on Base UI, colours, three columns | Everything that works today works in the new layout, on a phone too | None |
| R1b. Conversations | Several trips in a sidebar, settings | A new chat keeps the old one and does not reset the daily limits | None |
| R2a. Chat | Messages, cards, quick actions | An option can be chosen from a card in the chat | None |
| R2b. Voice mode | Orb, waves, transcript, controls | Switching between chat and voice keeps the call and the conversation | None new |
| R3. Date alternatives | Trip header, up to four date options | Options can be compared and swapped without losing one | None new |
| R4a. Comparison | Bags, conditions, photos, sorting, filters | Every shown term comes from the provider | None new |
| R4b. Several destinations | A stay for each destination | Each stay is approved and booked once | None new |
| R5. Booking screens | Review, status of each item, lock | Nothing is booked without its own approval | None new |
| R6. Experiences | Viator search once everything is booked, with links to book there | Adding or removing one updates the total | Viator |
| R7. Timeline and prices | Activity, price changes, context | "The second option" means the same in chat, voice and on the page | None new |
| R8. Booked trip | Itinerary, summary, calendar, final check | The checklist in the brief is done | None new |

### After the first evals

| PR | Content | Done when | Accounts needed |
|---|---|---|---|
| E1. True answers | No reply claims a change that did not happen, more ways to remove a place | The evals check it with the real LLM | None new |
| E2. Working status | A line in the middle of the chat that says what the planner is doing | It is no message, and goes when the answer comes | None new |
| E3. Compare dates | An agent for each month or date, with the lowest, average and highest prices | Any of the searched dates can be chosen and booked from there | None new |
| E4. Choose a place | A map and cards when a country, a region or a town without an airport is named | Nothing else is asked or searched before one is chosen | None new |
| E5. Failed messages | A message without an answer looks like an error, says why and can be sent again. Every message can be copied | The used-up AI allowance of the day has its own text | None new |
| E6. Usage | Below the message box: about how many free Neurons are used, and what is left of each daily limit | The numbers change after an answer, and say that they are an estimate | None new |
| E7. Trip map | A tab with the line of the flight from the start to the destination, with its stops, and a map of the places to stay | It shows a preview before a flight is chosen, and the real airports after | None new |
| E8. Sidebar and settings | Every chat in the collapsed sidebar with a tooltip, a menu to pin, rename or delete one in a popup, a new chat that only joins the list with its first message, marks for what a trip has, settings in a popup | A chat that is not open can be deleted, and its bookings are shown first | None new |
| E9. Calmer start | A welcome in the middle of an empty chat, the planner closed until there is a trip, details to read in the planner and to fill in from the chat, usage in the header | The whole trip can still be filled in without the LLM | None new |
| E10. Currency | A currency in Settings to show prices in | Approvals always show the provider's own price, and a converted one is marked | Exchange rates |
| E11. Language | A language in Settings to write in: Portuguese, Spanish, French, German or Italian | Every number in an answer survives the translation, or the answer stays in English | None new |
| E12. Calls in that language | The same language in voice calls | A call is understood and answered in the chosen language | None new |
| E13. Discover and surprise me | A new way to start: from a place, a month or a day, three ideas on cards with the best season or another place, what to do there, the weather, sources and a flight price | Nothing of the trip changes before one is chosen, and no price comes from the LLM or a web page | Weather history, and optional credits for the web search |

### Ready for visitors

| PR | Content | Done when | Accounts needed |
|---|---|---|---|
| S1. Safety net | A content security policy, a browser test on GitHub, weekly dependency updates | A script from outside can't run, and a booking and a call still work in Chrome | None new |

## Risks

| Risk | Response |
|---|---|
| Cloudflare voice is in beta | Pin the version and add voice after chat works |
| The current Cloudflare Vite plugin needs `cloudflare.config.ts`, while many guides use `wrangler.jsonc` | Use the new format from PR 1 |
| A provider is down or returns nothing | Say so in the chat and keep the rest of the trip |
| Web pages contain instructions aimed at the LLM | Treat page text as data, and keep booking outside the LLM's control |
