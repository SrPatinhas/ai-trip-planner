# Evals

The evals answer two questions: does the planner break its rules, and does the LLM understand people?

## Rules, on every pull request

`npm test` plays the thirteen trips in `evals/trips.ts` with an LLM that misbehaves on purpose: it invents prices and claims to have booked. After every message, two checks must hold:

- Every amount in the planner's replies came from the user or from a search.
- Nothing was booked, because no conversation can approve a booking.

These need no account, because the rules are enforced by code and not by the model.

## Understanding, on demand

```bash
npx cf login
npm run eval
```

This plays the same trips with the real LLM, against invented flights and stays. It checks the same rules, and that each trip's details were read correctly. A failure names the fields that were misread. Before the first trip, it checks that the real LLM is in use and not the demo's pattern matcher. A message that the LLM never answered fails the trip, even if nothing else went wrong. Run it after changing `src/agent/prompts.ts` or the model.

It uses your Workers AI allowance: about 36 short LLM calls.

**Status:** not run yet, because it needs a Cloudflare account. Record the first result here.

| Date | Model | Trips understood | Rules broken |
|---|---|---|---|

## Limits

Set in `src/domain/limits.ts`. They reset at 00:00 UTC.

| Per day | One browser | Everyone |
|---|---|---|
| Messages (one LLM call each) | 60 | 200 |
| Flight searches | 20 | 200 |
| Stay searches | 20 | 200 |
| Transport searches | 10 | 100 |
| Destination lookups, for the flag and photo | 30 | 300 |
| Booking runs | 10 | 100 |
| Price checks | 3 | 8 |
| Of those, with "Check now" | 2 | 3 |
| Voice calls, five minutes each | 3 | 10 |

At most five price watches run at once, and a new one ends after 60 days. The limit for "Check now" leaves room for five scheduled checks a day. That room is not reserved for the watches that run now: a watch that replaces another one can use a second check on the same day, so a scheduled check can still fail once the limit for everyone is reached.

A booking run that surely never started is not counted. If that is not certain, or if the app was interrupted while starting it, it is.

A new browser ID gets new limits, so the totals for everyone are what protects the accounts. Each IP address can also open at most 30 connections a minute.
