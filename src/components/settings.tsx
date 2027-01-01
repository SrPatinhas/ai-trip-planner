import { Field, Hint } from "./section";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";

interface SettingsProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name: string;
  onName: (name: string) => void;
  onDeleteAll: () => void;
}

export function Settings({ open, onOpenChange, name, onName, onDeleteAll }: SettingsProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>Settings</DialogTitle>
        <div className="grid gap-1">
          <Field label="Your name (optional)">
            <Input value={name} maxLength={40} autoComplete="off" onChange={(event) => onName(event.target.value)} />
          </Field>
          <Hint>Shown in the sidebar. It stays in this browser and is never sent.</Hint>
        </div>
        <div className="grid justify-items-start gap-2 border-t pt-5">
          <h3 className="font-semibold">Your data</h3>
          <Hint>Deletes every trip, your traveller details and your settings. You can check first what goes.</Hint>
          <Button variant="outline" onClick={onDeleteAll}>
            Delete all my data
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
