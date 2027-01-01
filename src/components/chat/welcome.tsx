import { Plane } from "lucide-react";
import { WELCOME } from "../../agent/state";
import { useLanguage } from "../../lib/use-language";

/** What an empty chat shows in place of a first message. */
export function Welcome() {
  const { t } = useLanguage();
  return (
    <div className="grid max-w-md justify-items-center gap-4 text-center">
      <span aria-hidden className="grid size-16 place-items-center rounded-full bg-accent text-primary-strong">
        <Plane className="size-8" />
      </span>
      <p className="text-lg text-balance">{t(WELCOME)}</p>
    </div>
  );
}
