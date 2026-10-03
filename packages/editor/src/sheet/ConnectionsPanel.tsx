// A router's connections as a page of the device sheet, after Java's dialog
// (JConnectionsDialog): each card with its RJ45 button left of its name and,
// below, what its cable joins; a card's button marks it, another card's
// button then swaps the two cards' cables (or moves the one), as Java's
// buttons do; "+" adds a card after the last, "−" removes the last with its
// cable — down to one card, not to none as in Java. Java's colours on the
// buttons: green plugged, red free, yellow marked. Java draws its cables
// between two columns; a narrow sheet has room for one.

import { useState } from 'react';
import { addRouterInterface, connectionsClick, removeRouterInterface, ROUTER_INTERFACES, swapRouterCables, type RouterSheet } from '@mdg-filius/doc';
import { RJ45_URL } from '../canvas/icons.js';
import { useTranslate } from '../i18n/i18n.js';
import type { Change } from './NameField.js';
import { SheetNote } from './SheetField.js';

export function ConnectionsPanel({ sheet, change }: { readonly sheet: RouterSheet; readonly change: Change }) {
  const t = useTranslate();
  const [chosen, setChosen] = useState<number | null>(null);
  const cards = sheet.interfaces;
  // A card another person removed is no longer marked.
  const marked = chosen !== null && chosen < cards.length ? chosen : null;
  const click = (index: number) => {
    const next = connectionsClick(marked, index);
    if (next.swap !== undefined) {
      const [first, second] = next.swap;
      change.run(() => swapRouterCables(change.doc, change.id, cards[first]!.portId, cards[second]!.portId, change.origin));
    }
    setChosen(next.marked);
  };
  return (
    <>
      <h3 className="sheet-subtitle">{t('connections.local')}</h3>
      <ol className="connections">
        {cards.map((card, index) => {
          const name = t('connections.nic', { number: index + 1, address: card.ipAddress });
          const joined = card.connected;
          return (
            <li key={card.portId} data-state={index === marked ? 'marked' : joined === null ? 'free' : 'plugged'}>
              <button
                type="button"
                className="connection-port"
                aria-pressed={index === marked}
                aria-label={joined === null ? `${name}, ${t('sheet.notConnected')}` : name}
                onClick={() => click(index)}
              >
                <img src={RJ45_URL} alt="" />
              </button>
              <span className="connection-local">{name}</span>
              {joined === null ? null : <span className="connection-remote">{joined.address === null ? joined.device : `${joined.device} (${joined.address})`}</span>}
            </li>
          );
        })}
      </ol>
      <div className="sheet-buttons">
        <button
          type="button"
          name="addInterface"
          aria-label={t('connections.add')}
          title={t('connections.add')}
          disabled={cards.length >= ROUTER_INTERFACES.maximum}
          onClick={() => {
            change.run(() => addRouterInterface(change.doc, change.id, crypto.randomUUID(), change.origin));
            setChosen(null);
          }}
        >
          +
        </button>
        <button
          type="button"
          name="removeInterface"
          aria-label={t('connections.remove')}
          title={t('connections.remove')}
          disabled={cards.length <= ROUTER_INTERFACES.fewest}
          onClick={() => {
            change.run(() => removeRouterInterface(change.doc, change.id, change.origin));
            setChosen(null);
          }}
        >
          −
        </button>
      </div>
      {cards.length >= ROUTER_INTERFACES.maximum ? (
        <p className="sheet-note">{t('connections.most')}</p>
      ) : cards.length <= ROUTER_INTERFACES.fewest ? (
        <p className="sheet-note">{t('connections.fewest')}</p>
      ) : null}
      {/* Below the cards, as in Java's dialog. */}
      <SheetNote text={t('connections.hint')} />
    </>
  );
}
