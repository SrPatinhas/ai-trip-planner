import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import {
  type Browser,
  describeConversation,
  onConversationsChange,
  openBrowser,
  pinConversation,
  rememberOpen,
  renameConversation,
  startConversation,
} from "../lib/browser-id";
import { isCurrency } from "../domain/currency";
import { useSavedText } from "../lib/preferences";
import { ExchangeContext, useExchange } from "../lib/use-money";
import { DeleteAll } from "./delete-all";
import { DeleteConversation } from "./delete-conversation";
import { FullPage } from "./full-page";
import { RenameConversation } from "./rename-conversation";
import { Settings } from "./settings";
import { TripApp } from "./trip-app";

/** Keeps the list of conversations and shows one of them. */
export function App() {
  const [browser, setBrowser] = useState<Browser>();
  /** Whether the user changed the conversation, so that the focus follows. */
  const [moved, setMoved] = useState(false);
  const [settings, setSettings] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);
  const [deletingId, setDeletingId] = useState<string>();
  const [renamingId, setRenamingId] = useState<string>();
  const [name, setName] = useSavedText("name", "");
  const [savedCurrency, setCurrency] = useSavedText("currency", "");
  const currency = isCurrency(savedCurrency) ? savedCurrency : null;
  const { exchange, failed } = useExchange(currency);

  useEffect(() => {
    void openBrowser().then(setBrowser);
    return onConversationsChange(async () => {
      const next = await openBrowser();
      // Another tab may have another conversation open. This one keeps its own.
      if (next.saved) setBrowser((current) => current && { ...next, openId: current.openId });
    });
  }, []);

  if (browser && deletingAll) return <DeleteAll browser={browser} onKeep={() => setDeletingAll(false)} />;
  if (!browser) return <FullPage>Opening your trips…</FullPage>;

  const { owner, conversations, openId } = browser;
  const summary = conversations.find(({ id }) => id === openId);
  /** False also when another tab removed the open conversation. A new trip can start in it, and only this tab knows it. */
  const saved = browser.saved && summary !== undefined;

  const renaming = conversations.find(({ id }) => id === renamingId);
  const deleting = conversations.find(({ id }) => id === deletingId);

  function open(id: string) {
    setMoved(true);
    setBrowser({ ...browser!, openId: id });
    void rememberOpen(id).catch(console.error);
  }

  async function start() {
    try {
      const started = await startConversation();
      const next = await openBrowser();
      // Without one, the list is full. Another tab may have opened yet another conversation.
      if (!started || !next.saved) return;
      setBrowser({ ...next, openId: started });
      setMoved(true);
    } catch (error) {
      console.error("Could not start a conversation", error);
    }
  }

  return (
    <ExchangeContext value={exchange}>
      <TripApp
        // Everything on screen belongs to one conversation.
        key={openId}
        id={openId}
        owner={owner}
        saved={saved}
        moved={moved}
        summary={summary}
        onDescribe={(summary, used) => void describeConversation(openId, summary, used).catch(console.error)}
        sidebar={{
          conversations,
          openId,
          name,
          // Leaving a conversation that isn't saved would lose it.
          onOpen: saved ? open : undefined,
          onStart: saved ? start : undefined,
          onPin: saved ? (id, pinned) => void pinConversation(id, pinned).catch(console.error) : undefined,
          onRename: saved ? setRenamingId : undefined,
          onDelete: saved ? setDeletingId : undefined,
          onSettings: () => setSettings(true),
        }}
      />
      {renaming && (
        <RenameConversation
          conversation={renaming}
          onClose={() => setRenamingId(undefined)}
          onRename={(name) => void renameConversation(renaming.id, name).catch(console.error)}
        />
      )}
      {deleting && (
        <DeleteConversation
          conversation={deleting}
          onClose={() => setDeletingId(undefined)}
          // The open trip is gone, so the page starts again with the latest of the others.
          onDeleted={() => {
            if (deleting.id === openId) return location.reload();
            flushSync(() => setDeletingId(undefined));
            // The row with the menu is gone, so the focus goes to the open trip.
            document.querySelector<HTMLElement>("h1")?.focus();
          }}
        />
      )}
      <Settings
        open={settings}
        onOpenChange={setSettings}
        name={name}
        onName={setName}
        currency={currency}
        onCurrency={(next) => setCurrency(next ?? "")}
        ratesOf={exchange?.date ?? null}
        ratesFailed={failed}
        onDeleteAll={() => {
          setSettings(false);
          setDeletingAll(true);
        }}
      />
    </ExchangeContext>
  );
}
