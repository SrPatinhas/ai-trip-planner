import { isLanguage } from "../domain/language";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  type Browser,
  type Conversation,
  describeConversation,
  onConversationsChange,
  openBrowser,
  pinConversation,
  rememberOpen,
  renameConversation,
  startConversation,
  startReplacement,
  undoReplacement,
} from "../lib/browser-id";
import { isCurrency } from "../domain/currency";
import { useSavedText } from "../lib/preferences";
import { LanguageContext } from "../lib/use-language";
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
  const [deleting, setDeleting] = useState<Conversation>();
  const replacementId = useRef<string>(undefined);
  const [renamingId, setRenamingId] = useState<string>();
  const [name, setName] = useSavedText("name", "");
  const [savedLanguage, setLanguage] = useSavedText("language", "");
  const language = isLanguage(savedLanguage) ? savedLanguage : "en";
  const [savedCurrency, setCurrency] = useSavedText("currency", "");
  const currency = isCurrency(savedCurrency) ? savedCurrency : null;
  const { exchange, failed } = useExchange(currency);

  useEffect(() => {
    void openBrowser({ adoptOpen: true }).then(setBrowser);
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

  function open(id: string) {
    setMoved(true);
    setBrowser({ ...browser!, openId: id });
    void rememberOpen(id).catch(console.error);
  }

  /** Shows a new conversation in place of one that is about to be deleted. */
  async function replace(id: string) {
    const { id: started, created } = await startReplacement(id);
    if (created) replacementId.current = started;
    const next = await openBrowser();
    if (!started || !next.saved) throw new Error("Could not start a conversation");
    // At once, or the page would still show the old trip while it is being deleted.
    flushSync(() => setBrowser({ ...next, openId: started.id }));
  }

  /** Closes the popup of a trip that stays, also after a deletion that failed. */
  async function keep(id: string) {
    setDeleting(undefined);
    const replacement = replacementId.current;
    replacementId.current = undefined;
    if (!replacement) return;
    try {
      const reopened = await undoReplacement(id, replacement);
      if (reopened) setBrowser({ ...(await openBrowser()), openId: reopened });
    } catch (error) {
      console.error("Could not go back to the trip", error);
    }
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
    <LanguageContext value={language}>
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
            onDelete: saved
              ? (id) => {
                  replacementId.current = undefined;
                  setDeleting(conversations.find((conversation) => conversation.id === id));
                }
              : undefined,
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
            onClose={() => void keep(deleting.id)}
            onDelete={async () => {
              if (deleting.id === openId) await replace(openId);
            }}
            onDeleted={() => setDeleting(undefined)}
          />
        )}
        <Settings
          open={settings}
          onOpenChange={setSettings}
          name={name}
          onName={setName}
          language={language}
          onLanguage={setLanguage}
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
    </LanguageContext>
  );
}
