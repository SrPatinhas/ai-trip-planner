import { createRootRoute, HeadContent, Scripts } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { FullPage } from "../components/full-page";
import { Button } from "../components/ui/button";
import styles from "../styles/app.css?url";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "TravelAgent AI" },
      { name: "description", content: "Plan a trip by chat or voice. Test bookings only." },
    ],
    links: [
      { rel: "stylesheet", href: styles },
      { rel: "icon", href: "/icon.svg", type: "image/svg+xml" },
    ],
  }),
  notFoundComponent: () => (
    <FullPage>
      <h1 className="text-lg font-semibold">This page doesn't exist</h1>
      <p>Your trips are still there.</p>
      <a href="/">Go to your trips</a>
    </FullPage>
  ),
  errorComponent: ({ error }) => {
    console.error(error);
    return (
      <FullPage>
        <h1 className="text-lg font-semibold">Something went wrong on this page</h1>
        <p role="alert">Your trips and bookings are still there. Load the page again to go on.</p>
        <Button onClick={() => location.reload()}>Load the page again</Button>
      </FullPage>
    );
  },
  shellComponent: RootDocument,
});

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}
