import { Plane, Sparkles } from "lucide-react";
import { WELCOME } from "../../agent/state";
import { useLanguage } from "../../lib/use-language";
import { Button } from "../ui/button";

/** What an empty chat shows in place of a first message. */
export function Welcome({ onDiscover }: { onDiscover?: () => void }) {
  const { t } = useLanguage();
  return (
    <div className="grid max-w-md justify-items-center gap-4 text-center">
      <span aria-hidden className="grid size-16 place-items-center rounded-full bg-accent text-primary-strong">
        <Plane className="size-8" />
      </span>
      <p className="text-lg text-balance">{t(WELCOME)}</p>
      {onDiscover && (
        <div className="grid justify-items-center gap-2 pt-2">
          <p className="text-sm text-muted-foreground">{t("No place or dates yet?")}</p>
          <Button variant="outline" size="lg" onClick={onDiscover}>
            <Sparkles aria-hidden />
            {t("Discover and surprise me")}
          </Button>
        </div>
      )}
    </div>
  );
}
