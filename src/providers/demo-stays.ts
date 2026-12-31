import type { StayOffer, StayQuery } from "../domain/stays";
import { ANYWHERE, nights } from "../domain/trip";
import { DemoBooking } from "./demo-booking";
import type { StayProvider } from "./stays";

const NAMES = {
  hotel: ["Demo Grand Hotel", "Sold Out Hotel", "Example Inn"],
  apartment: ["Demo Loft", "Sold Out Apartment", "Example Studio"],
  hostel: ["Demo Hostel", "Sold Out Hostel", "Example Bunks"],
};
const NIGHTLY = { hotel: 45, apartment: 40, hostel: 18 };

/** Invented stays for demo mode and tests. The same query always gives the same prices. */
export class DemoStays extends DemoBooking implements StayProvider {
  async search(query: StayQuery): Promise<StayOffer[]> {
    const total = nights(query) * query.travellers;
    const area = query.stayArea === ANYWHERE ? "" : `${query.stayArea}, `;
    return NAMES[query.stayType].map((name, index) => ({
      id: index === 1 ? "demo-stay-sold-out" : `demo-stay-${index + 1}`,
      name,
      address: `${area}${query.destination}`,
      rating: 9 - index,
      room: index === 0 ? "Room with breakfast" : "Room only",
      price: { amount: NIGHTLY[query.stayType] * (1.5 - index * 0.25) * total, currency: "EUR" },
      payAtStay: index === 0 ? { amount: 2 * total, currency: "EUR" } : null,
      refundable: index !== 2,
      feeFrom: index === 0 ? new Date(Date.parse(query.checkIn) - 2 * 86_400_000).toISOString() : null,
      breakfast: index === 0,
      photo: null,
      stars: null,
      country: null,
    }));
  }
}
