import type { ReactNode } from "react";

export interface CompareRow<Option> {
  label: string;
  value: (option: Option) => ReactNode;
}

/** The options next to each other, one property in each row. The numbers are the ones of the list. */
export function CompareTable<Option extends { id: string }>({ title, options, rows, name }: { title: string; options: Option[]; rows: CompareRow<Option>[]; name: (option: Option) => string }) {
  return (
    // It can be wider than the panel, so it scrolls, also with the keyboard.
    <div role="region" aria-label={`${title}, compared`} tabIndex={0} className="w-full overflow-x-auto rounded-lg border [scrollbar-width:thin] focus-visible:outline-2 focus-visible:outline-ring">
      <table className="w-full text-left text-[0.8125rem] [&_td]:min-w-32 [&_td]:p-2.5 [&_td]:align-top [&_th]:p-2.5 [&_th]:align-top">
        <thead>
          <tr className="border-b">
            <td className="sticky left-0 min-w-20! bg-card" />
            {options.map((option, index) => (
              <th key={option.id} scope="col" className="min-w-32 font-semibold">
                {index + 1}. {name(option)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ label, value }) => (
            <tr key={label} className="border-b last:border-0">
              <th scope="row" className="sticky left-0 bg-card font-normal text-muted-foreground">
                {label}
              </th>
              {options.map((option) => (
                <td key={option.id} className="tabular-nums">
                  {value(option)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
