// What the editor shows of the others in the project (plan §7.4): a dot in
// their colour on a window they have open too, and the people in the
// project beside the mode buttons — a circle each, with their initials.

import { useTranslate } from '../i18n/i18n.js';
import { colorOf, type PresenceUser } from './presence.js';

/** The initials of a name: of its first and last word. */
export function initialsOf(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((word) => word !== '');
  if (words.length === 0) return '?';
  const first = [...words[0]!][0]!;
  return words.length === 1 ? first.toUpperCase() : `${first}${[...words.at(-1)!][0]!}`.toUpperCase();
}

/** Who else has this window open: a dot each. */
export function WindowWatchers({ watchers }: { readonly watchers: readonly PresenceUser[] | undefined }) {
  const t = useTranslate();
  if (watchers === undefined || watchers.length === 0) return null;
  const names = watchers.map((user) => user.name).join(', ');
  return (
    <span className="window-watchers" role="img" aria-label={t('presence.watching', { names })} title={t('presence.watching', { names })}>
      {watchers.map((user) => (
        <span key={user.id} className="watcher-dot" data-watcher={user.id} style={{ background: colorOf(user) }} />
      ))}
    </span>
  );
}

/** The others in the project. */
export function PeopleRow({ people }: { readonly people: readonly PresenceUser[] }) {
  const t = useTranslate();
  if (people.length === 0) return null;
  const names = people.map((user) => user.name).join(', ');
  return (
    <span className="people-row" role="group" aria-label={t('presence.alsoHere', { names })} title={t('presence.alsoHere', { names })}>
      {people.map((user) => (
        <span key={user.id} className="person-circle" data-person={user.id} style={{ background: colorOf(user) }}>
          {initialsOf(user.name)}
        </span>
      ))}
    </span>
  );
}
