import { useEffect, useState } from "react";
import {
  type Browser,
  describeConversation,
  onConversationsChange,
  openBrowser,
  rememberOpen,
  startConversation,
} from "../lib/browser-id";
import { useSavedText } from "../lib/preferences";
import { DeleteAll } from "./delete-all";
import { FullPage } from "./full-page";
import { Settings } from "./settings";
import { TripApp } from "./trip-app";

/** Keeps the list of conversations and shows one of them. */
export function App() {
  const [browser, setBrowser] = useState<Browser>();
  /** Whether the user changed the conversation, so that the focus follows. */
  const [moved, setMoved] = useState(false);
  const [settings, setSettings] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);
  const [name, setName] = useSavedText("name", "");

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
    <>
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
          onSettings: () => setSettings(true),
        }}
      />
      <Settings
        open={settings}
        onOpenChange={setSettings}
        name={name}
        onName={setName}
        onDeleteAll={() => {
          setSettings(false);
          setDeletingAll(true);
        }}
      />
    </>
  );
}
