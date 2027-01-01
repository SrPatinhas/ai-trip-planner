# Final check of the redesign

Checked on 1 January 2027, on the branch of step R8. It follows the checklist in the brief (`PROMPTS.md`, entry 019).

## Result

Ready for tests with real accounts. **Not ready for real bookings or payments:** the app refuses live keys on purpose, and [AUDIT.md](AUDIT.md) lists what real bookings would need first.

Every merge to `main` deploys the app to its public address. So these steps are live as soon as their pull request is merged.

## Checklist

"Chrome" means the demo in headless Chrome. Each check ran at one or more of 1440, 820 and 390 px, and looked for console errors, sideways scroll, text contrast below 4.5:1 and buttons smaller than 24 px.

| Area | Checked with | Result |
|---|---|---|
| Sidebar, conversation history, several tabs, blocked storage | Chrome, tests | Works |
| Chat, cards, quick actions | Chrome, tests | Works |
| Voice states, mute, interrupt, sound off, same trip as the chat | Chrome with a fake call, tests | Works. A real call is still to do |
| Date options: add, compare, swap, go back | Chrome, tests | Works |
| Flights and stays: sort, filter, compare, combined price | Chrome, tests, real sandbox searches | Works |
| Several destinations | Chrome, tests | Works |
| Review, approval of each item, price change before booking, lock | Chrome, tests | Works. A sandbox booking is still to do |
| Experiences: find, filter, add, remove, total | Chrome, tests | Works. Viator itself is still to do |
| Activity and price changes | Chrome, tests, two real searches | Works. 623 of 677 flights and 47 of 47 stays were recognised again |
| Booked trip, itinerary, print, calendar file | Chrome, tests | Works. Opening the file in a calendar app is still to do |
| Loading, empty and error states, unknown page, crash | Chrome, tests | Works |
| Coastal Blue, Base UI only, no Radix | Code search, Chrome | Done |
| Types, build, dependencies, secrets | `tsc`, `vite build`, `npm audit`, search in the Git history | No errors, no known vulnerabilities, no keys found |

Step R7 was merged before its automatic review ran, so its code was read again in full for this check. Nothing in it had to change.

## Still to test, in this order

These need an account, a microphone or an approval by a person. Write down what goes wrong, with the message that the app shows.

1. **`npm run eval`:** 14 conversations, 38 messages, from the free daily AI allowance. Record the result in [EVALS.md](EVALS.md).
2. **One trip with the real LLM** in `npm run dev`. Also say "what about the second option?", "find a cheaper flight", "change the hotel but keep the flight" and "move the trip one week later".
3. **One sandbox booking and its cancellation** for a flight and for a stay. Check the codes in the Duffel and LiteAPI dashboards. With two stays, also check that LiteAPI accepts both.
4. **The calendar file** in the calendar that you use, and the printout.
5. **One real voice call**, with a pause, an interruption and a switch to the chat.
6. **The public address** on a real phone, after the merge. Check that the page does not say "Demo mode".
7. **Viator**, once there is a key. The open points are in [INTEGRATIONS.md](INTEGRATIONS.md#8-viator-experiences).
8. **A screen reader**, for one booking from start to end.

## Known limits

- Bookings are tests. The airline and the hotel send no documents, so the app prints its own summary and says that it is no ticket.
- A flight without a known time zone is in the calendar at the airport's own time.
- Travel between several destinations is not included.
- There are no accounts. Whoever has a trip's random ID can open it, and it stays in the browser.
- Idle trips are never deleted from the server. How long to keep them is still to be decided.
- "Roma" typed in the details form can be a town in Australia. The chat asks when a name is unclear.
- `main` has no branch protection on GitHub, so a pull request can be merged while its checks run or fail.
