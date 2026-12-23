/** Everything the browser sees. It is sent to the page, so it must never hold personal data. */
export interface TripState {
  version: 1;
}

export const initialTripState: TripState = { version: 1 };
