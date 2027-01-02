# AI Trip Planner

Plan a trip by chat or voice. An agent collects the details, finds flights, airport transport and a place to stay, then books each item after you approve it. It can also check prices on a schedule and tell you when they drop.

Built on [Cloudflare Agents](https://developers.cloudflare.com/agents/) with TypeScript, React and TanStack Start.

> **Status:** every planned step is built. Whether it is ready for production is in [docs/PRODUCTION.md](docs/PRODUCTION.md).
>
> **Bookings are tests.** The app uses sandbox accounts, so no real flight or room is reserved and no money moves.

## Run it

You need Node.js 22.19 or later.

```bash
npm install
npm run dev
```

Open the address that Vite prints. `npm run dev` uses Workers AI, so it needs a Cloudflare account and `npx cf login` first.

**No accounts yet?** `npm run dev:demo` runs the app without any. A pattern matcher replaces the LLM, so the chat only understands simple sentences, and the page says that it is a demo. Two of its options show what happens when things go wrong: "Price Rise Jet" costs more after you approve it, and the "Sold Out" stays fail. Voice calls are off, because speech needs Workers AI.

| Command | What it does |
|---|---|
| `npm run dev` | Runs the app and the agent locally |
| `npm run dev:demo` | The same, on invented data and without accounts |
| `npm run typecheck` | Generates the Worker types, then checks all TypeScript |
| `npm test` | Runs the server tests inside the Workers runtime and the page tests in jsdom |
| `npm run test:browser` | Builds the demo, then plans and books a trip in Chrome, which has to be installed |
| `npm run eval` | Tests the real LLM with test trips. Needs a Cloudflare account |
| `npm run build` | Builds for production |

## Documents

| File | What it covers |
|---|---|
| [docs/PLAN.md](docs/PLAN.md) | Features, architecture, decisions and the list of pull requests |
| [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md) | Each external service, how to set it up and its variables |
| [docs/AUDIT.md](docs/AUDIT.md) | An audit of the code, what was fixed and what is still open |
| [docs/REDESIGN.md](docs/REDESIGN.md) | The audit and plan for the new interface |
| [docs/PRODUCTION.md](docs/PRODUCTION.md) | Whether it is ready for production, what this phase added and what comes next |
| [docs/QA.md](docs/QA.md) | The final check, what is still to test and the known limits |
| [docs/EVALS.md](docs/EVALS.md) | How the planner is tested, and the daily limits |
| [PROMPTS.md](PROMPTS.md) | Every prompt used to build this project with AI |

## How it meets the assignment

| Requirement | Planned implementation |
|---|---|
| LLM | Llama 3.3 70B on Workers AI |
| Workflow or coordination | A Cloudflare Agent for the conversation and a Cloudflare Workflow for bookings |
| Chat or voice input | Both, in the same conversation |
| Memory or state | The agent's built-in storage, plus browser storage for personal details |

## How changes are made

`main` only changes through pull requests. The first commit was the one exception, because a pull request needs a branch to merge into.
