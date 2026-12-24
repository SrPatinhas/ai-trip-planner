import type { StayOffer, StayQuery } from "../domain/stays";
import { ANYWHERE, nights } from "../domain/trip";
import type { StayProvider } from "./stays";

const NAMES = {
  hotel: ["Demo Grand Hotel", "Hotel Sample", "Example Inn"],
  apartment: ["Demo Loft", "Sample Apartment", "Example Studio"],
  hostel: ["Demo Hostel", "Sample Backpackers", "Example Bunks"],
};
const NIGHTLY = { hotel: 45, apartment: 40, hostel: 18 };

/** Invented stays for demo mode and tests. The same query always gives the same prices. */
export class DemoStays implements StayProvider {
  async search(query: StayQuery): Promise<StayOffer[]> {
    const total = nights(query) * query.travellers;
    const area = query.stayArea === ANYWHERE ? "" : `${query.stayArea}, `;
    return NAMES[query.stayType].map((name, index) => ({
      id: `demo-stay-${index + 1}`,
      name,
      address: `${area}${query.destination}`,
      rating: 9 - index,
      room: index === 0 ? "Room with breakfast" : "Room only",
      price: { amount: NIGHTLY[query.stayType] * (1.5 - index * 0.25) * total, currency: "EUR" },
      payAtStay: index === 0 ? { amount: 2 * total, currency: "EUR" } : null,
      refundable: index !== 2,
    }));
  }
}
