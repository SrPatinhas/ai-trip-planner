import { describe, expect, it } from "vitest";
import { removePrivateDetails } from "../src/domain/private-details";

const clean = (text: string) => removePrivateDetails(text, "2027-03-01").text;

describe("removePrivateDetails", () => {
  it.each([
    ["mail me at ana.silva+trip@example.co.uk please", "mail me at [removed] please"],
    ["call +351 912 345 678", "call [removed]"],
    ["my number is 912345678", "my number is [removed]"],
    ["I was born on 3 May 1985", "I was [removed]"],
    ["dob 03/05/85, to Rome", "[removed], to Rome"],
    ["Rui, 1985-05-03, to Rome", "Rui, [removed], to Rome"],
    ["D.O.B. 03/05/85, to Rome", "[removed], to Rome"],
    ["D.O.B.: 3 May", "[removed]"],
    ["d.o.b 3.5.85", "[removed]"],
    ["Rui, 03/05/85, to Rome", "Rui, [removed], to Rome"],
    ["my birthday is 03/05/85", "my [removed]"],
    ["date-of-birth 1985", "[removed]"],
    ["my name is Ana 2027-05-12", "my name is [removed] 2027-05-12"],
    ["passport number CA123456", "[removed]"],
    ["my name is ana silva, to Rome", "my name is [removed], to Rome"],
    ["Our names are Ana Silva and Rui Costa. To Rome", "Our names are [removed]. To Rome"],
    [
      "Our names are Test Person, leaving 2027-05-12. Return 2027-05-16.",
      "Our names are [removed], leaving 2027-05-12. Return 2027-05-16.",
    ],
    [
      "Our names are First Person, Second Person and Third Person, going to Rome.",
      "Our names are [removed], going to Rome.",
    ],
    [
      "Our names are Test To and Example Person leaving 2027-05-12.",
      "Our names are [removed] leaving 2027-05-12.",
    ],
  ])("cleans %s", (text, expected) => expect(clean(text)).toBe(expected));

  it.each([
    "Lisbon to Rome, 12 to 16 May, 2 people, €900",
    "from 2027-05-12 2027-05-16",
    "12/05/2027 - 16/05/2027 for 1,200 euros",
    "12 May 2027 to 16 May 2027",
    "12/05/27 to 16/05/27",
    "a birthday trip on 12 May 2027",
    "€1 000 000 is too much",
    "What's the name of the airport?",
  ])("keeps %s", (text) => expect(removePrivateDetails(text, "2027-03-01")).toEqual({ text, removed: false }));
});
