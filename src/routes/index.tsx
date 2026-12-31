import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { FullPage } from "../components/full-page";
import { TripApp } from "../components/trip-app";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  return (
    <ClientOnly fallback={<FullPage>Loading your trip…</FullPage>}>
      <TripApp />
    </ClientOnly>
  );
}
