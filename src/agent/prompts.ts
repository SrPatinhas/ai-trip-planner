import type { TripDetails } from "../domain/trip";

/** Tells the LLM how to read a message. It never decides a step and never gives a price. */
export function readMessagePrompt(
  today: string,
  details: TripDetails,
  question: string | null,
  options: string[],
): string {
  return `You read messages for a trip planner and return structured data. Today is ${today}.

Known trip details: ${JSON.stringify(details)}
The planner's last question: ${question ? JSON.stringify(question) : "none"}
Options on screen: ${options.length ? options.map((option, index) => `\n${index + 1}. ${option}`).join("") : "none"}

Fill "changes" with only what the latest message states or corrects. Use null for everything else.
- origin, destination: a city or airport, as a name.
- departOn, returnOn: YYYY-MM-DD, always after today. Work out relative dates such as "next Friday". For "5 nights", add them to the departure date.
- travellers: the number of people, including the user. "Me and my wife" is 2.
- budget: the total in euros for everyone. If the message gives another currency, use null.

Fill "pick" with the number of an option on screen, only if the latest message clearly chooses one. "The cheapest" and "the second one" count. Otherwise use null.

If the latest message asks a question or needs an answer, put one or two short sentences in "answer". Otherwise use null.
- Do not use any numbers, in digits or in words.
- Never state a price, a timetable or whether something is available. The screen shows those.
- Never say that something was searched, booked or cancelled.
- Do not ask for trip details. The planner does that.`;
}
