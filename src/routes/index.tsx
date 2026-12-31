import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { App } from "../components/app";
import { FullPage } from "../components/full-page";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  return (
    <ClientOnly fallback={<FullPage>Loading your trip…</FullPage>}>
      <App />
    </ClientOnly>
  );
}
