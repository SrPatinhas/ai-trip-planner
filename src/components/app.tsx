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

  if (deletingAll) return <DeleteAll onKeep={() => setDeletingAll(false)} />;
  if (!browser) return <FullPage>Opening your trips…</FullPage>;

  const { owner, conversations, openId, saved } = browser;

  function open(id: string) {
    setMoved(true);
    setBrowser({ ...browser!, openId: id });
    void rememberOpen(id).catch(console.error);
  }

  async function start() {
    try {
      await startConversation();
      setBrowser(await openBrowser());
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
        summary={conversations.find(({ id }) => id === openId)}
        onDescribe={(summary, used) => void describeConversation(openId, summary, used).catch(console.error)}
        sidebar={{
          conversations,
          openId,
          name,
          onOpen: open,
          // Leaving a conversation that this browser can't save would lose it.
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
