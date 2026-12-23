import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { TripApp } from "../components/trip-app";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  return (
    <>
      <header className="site-header">
        <h1>AI Trip Planner</h1>
        <p className="notice">Test bookings only. Nothing is reserved and no money moves.</p>
      </header>
      <ClientOnly fallback={<p className="loading">Loading your trip…</p>}>
        <TripApp />
      </ClientOnly>
    </>
  );
}
