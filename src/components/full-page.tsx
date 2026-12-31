import type { ReactNode } from "react";
import { Logo } from "./layout/sidebar";

/** For a page without a trip on it, such as while it loads. */
export const FullPage = ({ children }: { children: ReactNode }) => (
  <main className="mx-auto grid min-h-dvh max-w-md content-center justify-items-start gap-4 p-6">
    <Logo />
    {children}
  </main>
);
