# AI Trip Planner

Plan a trip by chat or voice. An agent collects the details, finds flights, airport transport and a place to stay, then books each item after you approve it. It can also check prices on a schedule and tell you when they drop.

Built on [Cloudflare Agents](https://developers.cloudflare.com/agents/) with TypeScript, React and TanStack Start.

> **Status:** planning. This commit has the plan and project documents. The app will be added through pull requests.
>
> **Bookings are tests.** The app uses sandbox accounts, so no real flight or room is reserved and no money moves.

## Documents

| File | What it covers |
|---|---|
| [docs/PLAN.md](docs/PLAN.md) | Features, architecture, decisions and the list of pull requests |
| [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md) | Each external service, how to set it up and its variables |
| [PROMPTS.md](PROMPTS.md) | Every prompt used to build this project with AI |

## How it meets the assignment

| Requirement | Planned implementation |
|---|---|
| LLM | Llama 3.3 70B on Workers AI |
| Workflow or coordination | A Cloudflare Agent for the conversation and a Cloudflare Workflow for bookings |
| Chat or voice input | Both, in the same conversation |
| Memory or state | The agent's built-in storage, plus browser storage for personal details |

## How changes are made

`main` only changes through pull requests. This first commit is the one exception, because a pull request needs a branch to merge into.
