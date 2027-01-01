import { Check, Copy, X } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { Button } from "../ui/button";

const SHOWN_MS = 2_000;
const LABELS = { copied: "Copied", failed: "Couldn't copy" };

/** Copies a message. With a mouse it only shows at the message that the user points at. */
export function CopyButton({ text, className }: { text: string; className?: string }) {
  const [result, setResult] = useState<keyof typeof LABELS | null>(null);
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(null), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [result]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setResult("copied");
    } catch {
      // The browser can forbid it.
      setResult("failed");
    }
  }

  const Icon = result === "copied" ? Check : result === "failed" ? X : Copy;
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={result ? LABELS[result] : "Copy message"}
      title={result ? LABELS[result] : "Copy message"}
      onClick={copy}
      className={cn(
        "mt-1.5 text-muted-foreground pointer-coarse:mt-1 pointer-coarse:size-9 pointer-fine:focus-visible:opacity-100 pointer-fine:group-hover/message:opacity-100",
        !result && "pointer-fine:opacity-0",
        className,
      )}
    >
      <Icon aria-hidden />
      <span role="status" className="sr-only">
        {result && LABELS[result]}
      </span>
    </Button>
  );
}
