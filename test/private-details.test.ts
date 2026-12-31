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
    ["my name is Exa\u0301mple Person, to Rome", "my name is [removed], to Rome"],
    ["my name is Exa\u0301mple to Rome 2027-05-12", "my name is [removed] to Rome 2027-05-12"],
    ["call +351 12-05-27 123", "call [removed]"],
    ["call +44 20.12.05.27.89 now", "call [removed] now"],
    ["call 912-12-05-27-45", "call [removed]"],
    ["call 555 12-05-27 1234", "call [removed]"],
    ["call +351 12-05-85 123", "call [removed]"],
    ["+351 912 345 678 12-05-27", "[removed] 12-05-27"],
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
    ["Names: Ana Silva\nRui Costa\nto Rome", "Names: [removed]\nto Rome"],
    ["Our names are Ana Silva,\nRui Costa\n\nleaving 2027-05-12", "Our names are [removed]\n\nleaving 2027-05-12"],
    ["my name is Ana Silva\nBudget €900", "my name is [removed]\nBudget €900"],
    ["Date of birth:\n12 May", "[removed]"],
    ["born on\n3 May 1985\nto Rome", "[removed]\nto Rome"],
    ["I was born in Lisbon\n+351912345678", "I was born in Lisbon\n[removed]"],
    ["born in Lisbon\n912345678", "born in Lisbon\n[removed]"],
    ["born in Lisbon 912345678", "born in Lisbon [removed]"],
    ["born in London +44 7911 123456", "[removed]"],
    ["born in Lisbon +351 12-05-85 123", "born in Lisbon [removed]"],
    ["dob 19850503, to Rome", "[removed], to Rome"],
    ["date of birth 030585", "[removed]"],
    ["born 1985, 2 people", "[removed], 2 people"],
    ["born 1985-05-03 912345678", "[removed] [removed]"],
    ["passport number\nCA123456", "[removed]"],
  ])("cleans %s", (text, expected) => expect(clean(text)).toBe(expected));

  it.each([
    "Lisbon to Rome, 12 to 16 May, 2 people, €900",
    "from 2027-05-12 2027-05-16",
    "12/05/2027 - 16/05/2027 for 1,200 euros",
    "12 May 2027 to 16 May 2027",
    "12/05/27 to 16/05/27",
    "12.05.27-16.05.27",
    "2027-05-12 - 2027-05-16, 900 euros",
    "2027-05-12 2027-05-16 2 900",
    "2027-05-12 900",
    "budget €900 12-05-27 1500",
    "Lisbon to Rome\n12 May 2027 to 16 May 2027\n2 people\n€900",
    "a birthday trip on 12 May 2027",
    "€1 000 000 is too much",
    "What's the name of the airport?",
  ])("keeps %s", (text) => expect(removePrivateDetails(text, "2027-03-01")).toEqual({ text, removed: false }));
});
