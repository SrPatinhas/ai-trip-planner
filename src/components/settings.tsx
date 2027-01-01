import { CURRENCIES, type Currency, isCurrency } from "../domain/currency";
import { formatDate } from "../domain/format";
import { isLanguage, type Language, LANGUAGES } from "../domain/language";
import { Field, Hint } from "./section";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";

const names = new Intl.DisplayNames(["en"], { type: "currency" });
const currencyName = (code: Currency): string => `${names.of(code)} (${code})`;

interface SettingsProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name: string;
  onName: (name: string) => void;
  language: Language;
  onLanguage: (language: Language) => void;
  /** Null for the currency of each provider. */
  currency: Currency | null;
  onCurrency: (currency: Currency | null) => void;
  /** The day of the rates that are in use. */
  ratesOf: string | null;
  ratesFailed: boolean;
  onDeleteAll: () => void;
}

export function Settings({ open, onOpenChange, name, onName, language, onLanguage, currency, onCurrency, ratesOf, ratesFailed, onDeleteAll }: SettingsProps) {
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
        <div className="grid gap-1">
          <Field label="Language of the chat and calls">
            <NativeSelect value={language} onChange={({ target }) => isLanguage(target.value) && onLanguage(target.value)}>
              {Object.entries(LANGUAGES).map(([code, name]) => (
                <NativeSelectOption key={code} value={code} lang={code}>
                  {name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Hint>
            Write or talk in it, and the planner answers in it. The trip planner and the lists stay in English. Each translation uses some of the
            free AI of the day.
          </Hint>
        </div>
        <div className="grid gap-1">
          <Field label="Show prices in">
            <NativeSelect value={currency ?? ""} onChange={({ target }) => onCurrency(isCurrency(target.value) ? target.value : null)}>
              <NativeSelectOption value="">The currency of the provider</NativeSelectOption>
              {CURRENCIES.map((code) => (
                <NativeSelectOption key={code} value={code}>
                  {currencyName(code)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          {ratesFailed ? (
            <Hint role="alert" className="text-destructive">
              The exchange rates can't be loaded now, so prices stay as they are. Load the page again to try once more.
            </Hint>
          ) : (
            <Hint>
              {ratesOf && `With the rates of ${formatDate(ratesOf)}. `}
              A converted price has the sign ≈. You approve and pay the price of the provider, which is always shown with it. Your budget
              stays in euros.
            </Hint>
          )}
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
