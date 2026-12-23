import { z } from "zod";

const name = z.string().trim().min(1).max(60);

/** Personal data. It stays in the browser until an item is approved, and never goes to the LLM or the trip state. */
export const travellerSchema = z.object({
  title: z.enum(["mr", "ms", "mrs", "miss", "dr"]),
  givenName: name,
  familyName: name,
  gender: z.enum(["m", "f"]),
  bornOn: z.iso.date(),
});
export type Traveller = z.infer<typeof travellerSchema>;

export const partySchema = z.object({
  travellers: z.array(travellerSchema).min(1).max(9),
  email: z.email().max(120),
  phone: z.string().regex(/^\+[1-9]\d{6,14}$/),
});
/** Everyone on the trip, with one contact for all of them. */
export type Party = z.infer<typeof partySchema>;

/** Checks what the browser sent. Offers are priced for adults, so everyone must be 18 on departure. */
export function readParty(input: unknown, count: number, departOn: string): Party {
  const parsed = partySchema.safeParse(input);
  // The parser's own message could repeat personal data in the logs.
  if (!parsed.success) throw new Error("Some traveller details are missing or not valid");
  if (parsed.data.travellers.length !== count) throw new Error("Wrong number of travellers");
  const limit = `${Number(departOn.slice(0, 4)) - 18}${departOn.slice(4)}`;
  if (parsed.data.travellers.some(({ bornOn }) => bornOn > limit)) {
    throw new Error("Every traveller must be 18 or older");
  }
  return parsed.data;
}
