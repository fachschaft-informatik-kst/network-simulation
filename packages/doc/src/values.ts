// Plain values in the document and back. A setting's object becomes a Y.Map
// of its fields, so that two people changing two fields of one device both
// keep their change (the last one wins only on the same field); a list
// becomes a Y.Array, so that two rows added at once are both kept. Text,
// numbers, booleans, null and bytes stay as they are.

import * as Y from 'yjs';

/** What a setting is made of: JSON's values and bytes. */
export type PlainValue = null | string | number | boolean | Uint8Array | readonly PlainValue[] | { readonly [key: string]: PlainValue | undefined };

/** The value as the document holds it; a field that is undefined is left out (exactOptionalPropertyTypes). */
export function toY(value: PlainValue): unknown {
  if (value === null || typeof value !== 'object' || value instanceof Uint8Array) return value;
  if (Array.isArray(value)) {
    const list = new Y.Array<unknown>();
    list.push((value as readonly PlainValue[]).map(toY));
    return list;
  }
  const map = new Y.Map<unknown>();
  for (const [key, field] of Object.entries(value)) if (field !== undefined) map.set(key, toY(field));
  return map;
}

/** The plain value of what the document holds. */
export function fromY(value: unknown): PlainValue {
  if (value instanceof Y.Map) return Object.fromEntries([...value.entries()].map(([key, field]) => [key, fromY(field)]));
  if (value instanceof Y.Array) return value.toArray().map(fromY);
  return value as PlainValue;
}
