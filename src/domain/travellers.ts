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

/** What can be wrong with the travellers, in words for the user. */
export const PARTY_PROBLEMS = {
  invalid: "Some traveller details are missing or not valid",
  count: "Wrong number of travellers",
  age: "Every traveller must be 18 or older",
} as const;

/** Checks what the browser sent. Offers are priced for adults, so everyone must be 18 on departure. */
export function readParty(input: unknown, count: number, departOn: string): Party {
  const parsed = partySchema.safeParse(input);
  // The parser's own message could repeat personal data in the logs.
  if (!parsed.success) throw new Error(PARTY_PROBLEMS.invalid);
  if (parsed.data.travellers.length !== count) throw new Error(PARTY_PROBLEMS.count);
  if (parsed.data.travellers.some(({ bornOn }) => !isAdult(bornOn, departOn))) {
    throw new Error(PARTY_PROBLEMS.age);
  }
  return parsed.data;
}

export const isAdult = (bornOn: string, departOn: string): boolean =>
  bornOn <= `${Number(departOn.slice(0, 4)) - 18}${departOn.slice(4)}`;
