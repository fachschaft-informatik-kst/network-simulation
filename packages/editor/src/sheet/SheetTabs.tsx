// Java's tabs (JTabbedPane) in the device sheet: chips that wrap in a narrow sheet.

export interface Tab {
  readonly key: string;
  readonly label: string;
  readonly disabled?: boolean;
}

export function SheetTabs({ tabs, selected, onSelect }: { readonly tabs: readonly Tab[]; readonly selected: string; readonly onSelect: (key: string) => void }) {
  return (
    <div role="tablist" className="sheet-tabs">
      {tabs.map((tab) => (
        <button key={tab.key} type="button" role="tab" data-tab={tab.key} aria-selected={tab.key === selected} disabled={tab.disabled === true} onClick={() => onSelect(tab.key)}>
          {tab.label}
        </button>
      ))}
    </div>
  );
}
