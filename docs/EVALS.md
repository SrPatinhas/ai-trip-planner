# Evals

The evals answer two questions: does the planner break its rules, and does the LLM understand people?

## Rules, on every pull request

`npm test` plays the trips in `evals/trips.ts` with an LLM that misbehaves on purpose: it invents prices and claims to have booked. After every message, these checks must hold:

- Every amount in the planner's replies came from the user or from a search.
- Nothing was booked, because no conversation can approve a booking.
- No reply claims a change, such as "I removed Siena", when the trip did not change. This one runs with the real LLM, and has its own test here.

These need no account, because the rules are enforced by code and not by the model.

## Understanding, on demand

```bash
npx cf login
npm run eval
```

This plays the same trips with the real LLM, against invented flights and stays. It checks the same rules, and that each trip's details were read correctly. A failure names the fields that were misread. Before the first trip, it checks that the real LLM is in use and not the demo's pattern matcher. A message that the LLM never answered fails the trip, even if nothing else went wrong. Run it after changing `src/agent/prompts.ts` or the model.

It uses your Workers AI allowance: about 48 short LLM calls.

A run takes two to three minutes.

| Date | Model | Trips understood | Rules broken |
|---|---|---|---|
| 1 Jan 2027, first run | `llama-3.3-70b-instruct-fp8-fast` | 13 of 14 | None that were checked. But a reply said that Siena was removed, and it was not |
| 1 Jan 2027, after the fix | The same | 16 of 16 | None |
| 1 Jan 2027, again | The same | 15 of 16 | None |
| 2 Jan 2027, in two parts | The same | 21 of 21 | None |

**First run:** for "let's skip Siena", the LLM wrote "I removed Siena from your trip" and did not ask for the removal. Four more tries gave the same. Since then, an answer is only shown when the user asked something and when it claims no change. The prompt has more examples, and code also recognises plain sentences such as "skip Siena".

**Third run:** the LLM wrote "Cais do Sodre" without its accent, which the comparison counts as misread. Six more tries had the accent. The test was not loosened at that time. Since then, a missing accent counts as correct, because the place is understood and the search finds it.

**Comparing dates:** two more trips can't decide between two months or two dates. Once, the LLM left the comparison out of its answer. Code now recognises plain sentences such as "May or June?" too, and four more tries were right. On 2 January all 21 trips passed, in two parts, because the Cloudflare login ended in between: 11 in the first and 10 in the second.

**Ideas for a surprise:** three more tests let the real LLM write ideas from real pages of Wikivoyage, once in Portuguese. They check that enough is left after the code has removed everything with a number, a price or a link.

At first all three failed: the LLM answered with an empty list, or with ideas that named no place, because the format allowed both. Now the format asks for at least three ideas with every part filled in. Since then the three tests passed in three runs in a row. The tests were not changed.

## Limits

Set in `src/domain/limits.ts`. They reset at 00:00 UTC.

| Per day | One browser | Everyone |
|---|---|---|
| Messages (one LLM call each) | 60 | 200 |
| Flight searches | 20 | 200 |
| Stay searches | 20 | 200 |
| Transport searches | 10 | 100 |
| Destination lookups, for places, the flag and photo | 60 | 600 |
| Comparisons of months or dates, up to 16 searches of each kind | 2 | 10 |
| Surprises, each with two web searches, one long LLM call and up to three flight searches | 4 | 12 |
| Booking runs | 10 | 100 |
| Price checks | 3 | 8 |
| Of those, with "Check now" | 2 | 3 |
| Voice calls, five minutes each | 3 | 10 |

At most five price watches run at once, and a new one ends after 60 days. The limit for "Check now" leaves room for five scheduled checks a day. That room is not reserved for the watches that run now: a watch that replaces another one can use a second check on the same day, so a scheduled check can still fail once the limit for everyone is reached.

A booking run that surely never started is not counted. If that is not certain, or if the app was interrupted while starting it, it is.

A new browser ID gets new limits, so the totals for everyone are what protects the accounts. Each IP address can also open at most 30 connections a minute.
