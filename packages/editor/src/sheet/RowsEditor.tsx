// A table of rows a person keeps (a router's manual routes, a DHCP server's
// static assignments, a home router's port forwarding), after Java's tables
// in `JWeiterleitungsTabelle`, `JDHCPKonfiguration` and `JPortForwardingDialog`:
// the rows in a compact table, a row chosen to edit its cells or remove it, one
// new row at a time, taken once all its cells pass. Rows the person does not
// keep (Java's own routes) are shown greyed; a kept cell its rule refuses
// (from a file) is marked, not mended.

import { useState } from 'react';
import { checkField, type CheckedField, type FieldRule } from '@mdg-filius/doc';
import { useTranslate } from '../i18n/i18n.js';
import { SheetField } from './SheetField.js';

export interface RowsColumn<Key extends string> {
  readonly key: Key;
  readonly label: string;
  /** A text cell's rule; a choice instead offers these values. */
  readonly rule?: FieldRule;
  readonly options?: readonly string[];
}

export interface Row<Key extends string> {
  readonly cells: Readonly<Record<Key, string>>;
  /** The row's place among the kept rows; null for a row the person does not keep. */
  readonly index: number | null;
  /** Kept cells to mark beyond their rules (a row Java would not use). */
  readonly marked?: boolean;
}

export type AddOutcome = { readonly taken: true } | { readonly taken: false; readonly message?: string };

export interface RowsEditorProps<Key extends string> {
  /** A name for the browser tests, the start of each field's name. */
  readonly name: string;
  readonly columns: readonly RowsColumn<Key>[];
  readonly rows: readonly Row<Key>[];
  readonly blank: Readonly<Record<Key, string>>;
  readonly onAdd: (cells: Readonly<Record<Key, string>>) => AddOutcome;
  readonly onSetCell: (index: number, key: Key, text: string) => CheckedField;
  readonly onRemove: (index: number) => void;
  readonly newLabel: string;
  readonly removeLabel: string;
  /** The number of kept rows, to choose the row just taken. */
  readonly keptCount: number;
}

export function RowsEditor<Key extends string>({ name, columns, rows, blank, onAdd, onSetCell, onRemove, newLabel, removeLabel, keptCount }: RowsEditorProps<Key>) {
  const t = useTranslate();
  const [chosen, setChosen] = useState<number | 'new' | null>(null);
  const [draft, setDraft] = useState<Record<Key, string>>({ ...blank });
  const [message, setMessage] = useState<string | null>(null);
  const editing = typeof chosen === 'number' ? rows.find((row) => row.index === chosen) : undefined;
  const passes = (column: RowsColumn<Key>, text: string) => (column.options !== undefined ? column.options.includes(text) : 'value' in checkField(column.rule!, text));

  const take = (next: Record<Key, string>) => {
    setDraft(next);
    if (!columns.every((column) => passes(column, next[column.key]))) return;
    const outcome = onAdd(next);
    if (outcome.taken) {
      setDraft({ ...blank });
      setMessage(null);
      setChosen(keptCount);
    } else {
      setMessage(outcome.message ?? null);
    }
  };

  const draftCell =
    (column: RowsColumn<Key>) =>
    (text: string): CheckedField => {
      const checked = checkField(column.rule!, text);
      if ('value' in checked) take({ ...draft, [column.key]: checked.value });
      return checked;
    };

  const field = (column: RowsColumn<Key>, value: string, commit: (text: string) => CheckedField, unfilled: boolean) =>
    column.options !== undefined ? (
      <label key={column.key} className="sheet-field">
        <span>{column.label}</span>
        <select name={`${name}-${column.key}`} value={value} onChange={(event) => commit(event.target.value)}>
          {column.options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </label>
    ) : (
      <SheetField key={column.key} name={`${name}-${column.key}`} label={column.label} value={value} rule={column.rule!} inputMode="decimal" unfilled={unfilled} onCommit={commit} />
    );

  return (
    <>
      <div className="route-table-frame">
        <table className="route-table" data-rows={name}>
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column.key} scope="col">
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, place) => (
              <tr
                key={place}
                data-manual={row.index === null ? undefined : String(row.index)}
                aria-selected={row.index !== null && chosen === row.index}
                onClick={row.index === null ? undefined : () => setChosen(row.index)}
              >
                {columns.map((column) => (
                  <td key={column.key} data-invalid={row.index !== null && (row.marked === true || !passes(column, row.cells[column.key])) ? 'true' : undefined}>
                    {row.cells[column.key]}
                  </td>
                ))}
              </tr>
            ))}
            {chosen === 'new' ? (
              <tr aria-selected data-new>
                {columns.map((column) => (
                  <td key={column.key}>{draft[column.key]}</td>
                ))}
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <div className="sheet-buttons">
        <button type="button" onClick={() => setChosen('new')}>
          {newLabel}
        </button>
        <button
          type="button"
          disabled={chosen === null}
          onClick={() => {
            if (chosen === 'new') setDraft({ ...blank });
            else if (chosen !== null) onRemove(chosen);
            setChosen(null);
            setMessage(null);
          }}
        >
          {removeLabel}
        </button>
      </div>
      {chosen === 'new' ? (
        <fieldset className="sheet-group" key="new">
          <p className="sheet-note">{t('sheet.newEntryHint')}</p>
          {columns.map((column) => field(column, draft[column.key], column.options !== undefined ? (text) => (take({ ...draft, [column.key]: text }), { value: text }) : draftCell(column), true))}
          {message === null ? null : (
            <p className="sheet-hint" role="alert">
              {message}
            </p>
          )}
        </fieldset>
      ) : editing !== undefined ? (
        <fieldset className="sheet-group" key={`row-${String(chosen)}`}>
          {columns.map((column) => field(column, editing.cells[column.key], (text) => onSetCell(chosen as number, column.key, text), false))}
        </fieldset>
      ) : null}
    </>
  );
}
