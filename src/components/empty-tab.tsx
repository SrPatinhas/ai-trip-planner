import type { ReactNode } from "react";

/** What a part of the trip shows before it has anything. */
export const Empty = ({ icon, children }: { icon: ReactNode; children: ReactNode }) => (
  <div className="grid justify-items-center gap-3 rounded-xl border border-dashed px-6 py-10 text-center text-muted-foreground">
    <span aria-hidden className="grid size-14 place-items-center rounded-full bg-accent text-primary-strong [&_svg]:size-7">
      {icon}
    </span>
    {children}
  </div>
);

/** Shows only while the tab has nothing else. */
export const EmptyTab = (props: { icon: ReactNode; children: ReactNode }) => (
  <div className="not-only:hidden">
    <Empty {...props} />
  </div>
);
