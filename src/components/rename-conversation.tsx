import { type FormEvent, useState } from "react";
import { type Conversation, MAX_NAME_LENGTH } from "../lib/browser-id";
import { autoTitle, tripTitle } from "./layout/sidebar";
import { Field, Hint } from "./section";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";

interface RenameConversationProps {
  conversation: Conversation;
  onClose: () => void;
  /** Gets an empty text to go back to the destination as the name. */
  onRename: (name: string) => void;
}

/** Asks for another name for one chat, and starts with the one it has. */
export function RenameConversation({ conversation, onClose, onRename }: RenameConversationProps) {
  const [name, setName] = useState(tripTitle(conversation));
  const auto = autoTitle(conversation);

  function save(event: FormEvent) {
    event.preventDefault();
    const next = name.trim();
    // The name that it has by itself keeps following the destination.
    onRename(conversation.name === undefined && next === auto ? "" : next);
    onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle>Rename this chat</DialogTitle>
        <form className="grid gap-5" onSubmit={save}>
          <div className="grid gap-1">
            <Field label="Name">
              <Input value={name} maxLength={MAX_NAME_LENGTH} autoComplete="off" onFocus={({ target }) => target.select()} onChange={({ target }) => setName(target.value)} />
            </Field>
            <Hint>Leave it empty to use the destination. The name stays in this browser.</Hint>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit">Save</Button>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
