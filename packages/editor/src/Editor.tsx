// The editor on a document: the palette, the surface, the tools of the design
// mode (F4.4b), the device sheet of the selected device (F4.5), Java's mode
// buttons and the simulation (F4.6): while it runs, the design is locked as
// in Java — no palette, no sheet, nothing moves — the cables that carry a
// frame light up, and a tap on a computer opens its desktop. In the
// documentation mode (F4.8b) the sidebar makes texts and rectangles, which
// lie over the network and are moved, resized, typed into and coloured
// there; for the room it is the design (Java stops a simulation for it). Desktops left
// open stay over a return to the design and show again at the next start,
// as Java's do (GUIContainer.closeDialogs, reopenDialogs); so does the data
// exchange window with its tabs (F4.7).
//
// Every change goes through packages/doc's commands with this editor's own
// origin, so that its undo takes back what this person did and nothing of
// the others in the room.
//
// Who only reads (on F: a read grant, or a frozen project) sees everything
// and changes nothing: no palette, no undo, nothing moves or has a menu, the
// sheet's fields are disabled, the simulation is neither started nor
// stopped by them; desktops and the data exchange window open to watch. The
// room's simulation names who started it.
//
// On F the others are shown (plan §7.4, presence.ts): a frame in their
// colour around a device they have chosen, a dot on a window they have open
// too, a circle each beside the mode buttons, a device or an item they drag
// where it is now; this editor tells them its own choice, windows and drag,
// and nothing more. A drag goes into the document once, when it is let go
// (moving.ts).

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type * as Y from 'yjs';
import {
  addDevice,
  addDocumentation,
  captureCards,
  connect,
  createUndoManager,
  documentationText,
  removeDevice,
  removeDocumentation,
  removeLink,
  removeLinksOf,
  reportCards,
  reportDevices,
  setDocumentationColor,
  setDocumentationFont,
  topologyView,
  type TopologyView,
} from '@mdg-filius/doc';
import { DOCUMENTATION_NEW_SIZE, type DocumentationItemKind } from '@mdg-filius/core';
import { Canvas, type CanvasHandle, type Selection, type Side } from './canvas/Canvas.js';
import type { Point } from './canvas/viewport.js';
import { ContextMenu, type MenuItem } from './design/ContextMenu.js';
import { DocumentationMenu } from './design/DocumentationMenu.js';
import { DocumentationSidebar } from './design/DocumentationSidebar.js';
import { DocumentationText } from './design/DocumentationText.js';
import { networkImage } from './design/exportImage.js';
import { exportNames } from './canvas/networkImage.js';
import { saveFile } from './download.js';
import { Palette, type PaletteKind } from './design/Palette.js';
import { RouterDialog } from './design/RouterDialog.js';
import { DeviceSheet } from './sheet/DeviceSheet.js';
import { DesktopWindow, type DesktopWindowName } from './desktop/DesktopWindow.js';
import { translate, useLanguage, useTranslate } from './i18n/i18n.js';
import { CaptureWindow } from './simulation/CaptureWindow.js';
import { captureWords, reportTraffic } from './simulation/captureCells.js';
import { ModeBar, type EditorMode } from './simulation/ModeBar.js';
import { DropControl } from './simulation/DropControl.js';
import { ViewerWindow, type ViewerKind } from './simulation/ViewerWindow.js';
import { useSimulation, type SimHostFactory } from './simulation/useSimulation.js';
import { PeopleRow } from './remote/PresenceMarks.js';
import { commitMove, movedView, type Moving } from './moving.js';
import { movesOf, peopleOf, selectionsOf, watchersOf, windowKey } from './remote/presence.js';
import type { Presence } from './remote/usePresence.js';

/** The document's drawing, read anew after every change. */
export function useTopologyView(doc: Y.Doc): TopologyView {
  const [view, setView] = useState(() => topologyView(doc));
  useEffect(() => {
    setView(topologyView(doc));
    const update = () => setView(topologyView(doc));
    doc.on('update', update);
    return () => doc.off('update', update);
  }, [doc]);
  return view;
}

/**
 * This person's undo and redo, and whether there is something to take back
 * or bring back. Made in the effect, not in a memo: React's strict mode runs
 * an effect's cleanup once while developing, and a destroyed manager must
 * not be used again.
 */
function useUndo(doc: Y.Doc, origin: object) {
  const [manager, setManager] = useState<Y.UndoManager | null>(null);
  const [stacks, setStacks] = useState({ undo: 0, redo: 0 });
  useEffect(() => {
    const made = createUndoManager(doc, origin);
    const changed = () => setStacks({ undo: made.undoStack.length, redo: made.redoStack.length });
    made.on('stack-item-added', changed);
    made.on('stack-item-popped', changed);
    made.on('stack-cleared', changed);
    setManager(made);
    setStacks({ undo: 0, redo: 0 });
    return () => made.destroy();
  }, [doc, origin]);
  return { manager, canUndo: stacks.undo > 0, canRedo: stacks.redo > 0 };
}

const toolButton: CSSProperties = {
  minWidth: 44,
  minHeight: 44,
  padding: '0 12px',
  border: '1px solid var(--border-default)',
  borderRadius: 8,
  background: 'var(--surface-raised)',
  color: 'var(--text-primary)',
  font: 'inherit',
  cursor: 'pointer',
};

/** Whether a key press belongs to a field being typed in. */
const typing = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/** The data exchange window's place among the desktops (it is one window, with a tab per card). */
const CAPTURE_WINDOW = 'capture';

/**
 * A desktop open on the surface — or a switch's or home router's viewer
 * (`viewer`), or the data exchange window (`capture`) —: whose, where its
 * window lies, and how far up (the last one touched on top).
 */
interface OpenDesktop {
  readonly id: string;
  readonly viewer?: ViewerKind | 'capture';
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly program: DesktopWindowName | null;
}

/** A card's tab in the data exchange window: whose card, the frame chosen in it, whether it scrolls along (AggregatedMessageTable's own). */
interface OpenCaptureTab {
  readonly node: string;
  readonly port: string;
  readonly chosen: number | undefined;
  readonly autoscroll: boolean;
}

/** Brings a desktop to the top by its stacking, not its place in the page: moved in the page, it would lose the press on it. */
const toFront = (open: readonly OpenDesktop[], id: string): readonly OpenDesktop[] => {
  const top = Math.max(0, ...open.map((each) => each.z));
  return open.some((each) => each.id === id && each.z === top) ? open : open.map((each) => (each.id === id ? { ...each, z: top + 1 } : each));
};

export interface EditorProps {
  readonly doc: Y.Doc;
  readonly createSimHost?: SimHostFactory;
  /** The project's name (its file's), for what is exported. */
  readonly projectName?: string;
  /** This person only reads (on F). */
  readonly readOnly?: boolean;
  /** …because the project is frozen (its deadline passed). */
  readonly frozen?: boolean;
  /** The others in the project and how to tell them this editor's state (on F). */
  readonly presence?: Presence;
}

export function Editor({ doc, createSimHost, projectName, readOnly = false, frozen = false, presence }: EditorProps) {
  const t = useTranslate();
  const language = useLanguage();
  const view = useTopologyView(doc);
  const simulation = useSimulation(doc, createSimHost);
  const simulating = simulation.mode === 'simulation';
  const [documenting, setDocumenting] = useState(false);
  // The simulation comes first: started, it ends the documentation mode (changeMode).
  const editorMode: EditorMode = simulating ? 'simulation' : documenting ? 'documentation' : 'design';
  const [desktops, setDesktops] = useState<readonly OpenDesktop[]>([]);
  const origin = useMemo(() => ({ editor: crypto.randomUUID() }), []);
  const { manager, canUndo, canRedo } = useUndo(doc, origin);
  const canvas = useRef<CanvasHandle>(null);
  const [cableTool, setCableTool] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [cableFrom, setCableFrom] = useState<{ readonly id: string; readonly side: Side } | null>(null);
  const [menu, setMenu] = useState<{ readonly target: Selection; readonly at: Point } | null>(null);
  const [routerAt, setRouterAt] = useState<Point | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // The cable of the card whose tab is open in the sheet (Java's Kabel.setAktiv).
  const [highlightedLink, setHighlightedLink] = useState<string | null>(null);
  // This editor's drag: shown and told while it lasts, written when it ends (the ref for the end, which may come before a render).
  const [moving, setMovingState] = useState<Moving | null>(null);
  const movingRef = useRef<Moving | null>(null);
  const setMoving = useCallback((next: Moving | null) => {
    movingRef.current = next;
    setMovingState(next);
  }, []);
  const endMove = useCallback(() => {
    const move = movingRef.current;
    if (move !== null) commitMove(doc, move, origin);
    setMoving(null);
    manager?.stopCapturing();
  }, [doc, origin, manager, setMoving]);

  // The room said no: told as a message, once each time.
  useEffect(() => {
    if (simulation.refusal !== null) setMessage(translate(language, `access.${simulation.refusal.code}Refused`));
  }, [simulation.refusal, language]);

  // A message goes after a while.
  useEffect(() => {
    if (message === null) return undefined;
    const timer = setTimeout(() => setMessage(null), 4_000);
    return () => clearTimeout(timer);
  }, [message]);

  // The simulation locks the design, the documentation mode takes the surface: what was chosen or begun is let go.
  useEffect(() => {
    setSelection(null);
    setCableTool(false);
    setCableFrom(null);
    setMenu(null);
    setRouterAt(null);
  }, [editorMode]);

  useEffect(() => {
    if (simulation.failed) setMessage(t('sim.failed'));
    // The message is shown once per failure.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [simulation.failed]);

  // A desktop whose computer is gone, or is no computer any more, closes (Java: reopenDialogs); so does a viewer whose switch or home router is.
  useEffect(() => {
    const kinds = new Map(view.nodes.map((node) => [node.id, node.kind]));
    const fits = (each: OpenDesktop) => {
      const kind = kinds.get(each.id);
      if (each.viewer === 'capture') return true;
      return each.viewer === 'sat' ? kind === 'networkSwitch' : each.viewer === 'nat' ? kind === 'gateway' : kind === 'pc' || kind === 'notebook';
    };
    setDesktops((open) => (open.every(fits) ? open : open.filter(fits)));
  }, [view]);

  // The data exchange window's tabs (Java keeps them when the window is closed); a card that is gone loses its tab
  // (Java: clearUnavailableComponents). Without a tab the window shows nothing; it keeps its place, as Java's dialog does.
  const [captureTabs, setCaptureTabs] = useState<{ readonly tabs: readonly OpenCaptureTab[]; readonly selected: string | null }>({ tabs: [], selected: null });
  const changeCaptureTab = useCallback(
    (port: string, change: Partial<OpenCaptureTab>) => setCaptureTabs((before) => ({ ...before, tabs: before.tabs.map((tab) => (tab.port === port ? { ...tab, ...change } : tab)) })),
    [],
  );
  useEffect(() => {
    const cards = new Set(view.nodes.flatMap((node) => captureCards(doc, node.id).map((card) => `${node.id}/${card.portId}`)));
    setCaptureTabs((before) => {
      const tabs = before.tabs.filter((tab) => cards.has(`${tab.node}/${tab.port}`));
      if (tabs.length === before.tabs.length) return before;
      return { tabs, selected: tabs.some((tab) => tab.port === before.selected) ? before.selected : (tabs.at(-1)?.port ?? null) };
    });
  }, [view, doc]);

  /** Opens a computer's desktop, or a switch's or home router's viewer, or the data exchange window, or brings it to the front. */
  const openDesktop = useCallback((id: string, viewer?: ViewerKind | 'capture') => {
    setDesktops((open) => {
      if (open.some((each) => each.id === id)) return toFront(open, id);
      // Java stacks a desktop that does not fit beside the others a little further on.
      return [...open, { id, ...(viewer === undefined ? {} : { viewer }), x: 24 + 24 * open.length, y: 76 + 24 * open.length, z: Math.max(0, ...open.map((each) => each.z)) + 1, program: null }];
    });
  }, []);

  // What is selected may be gone (removed here or by someone else).
  useEffect(() => {
    if (selection?.kind === 'device' && !view.nodes.some((node) => node.id === selection.id)) setSelection(null);
    if (selection?.kind === 'link' && !view.links.some((link) => link.id === selection.id)) setSelection(null);
    if (selection?.kind === 'doc' && !view.docs.some((item) => item.id === selection.id)) setSelection(null);
    if (cableFrom !== null && !view.nodes.some((node) => node.id === cableFrom.id)) setCableFrom(null);
  }, [view, selection, cableFrom]);

  const place = useCallback(
    (kind: PaletteKind, at: Point, interfaces?: number) => {
      const id = crypto.randomUUID();
      addDevice(doc, { kind, id, name: t(`device.${kind}`), x: at.x, y: at.y, newId: () => crypto.randomUUID(), ...(interfaces === undefined ? {} : { interfaces }) }, origin);
      manager?.stopCapturing();
      // Java selects the new device.
      setSelection({ kind: 'device', id });
    },
    [doc, origin, manager, t],
  );

  const onDevice = (kind: PaletteKind, at: { readonly clientX: number; readonly clientY: number } | null) => {
    const name = t(`device.${kind}`);
    const corner = at === null ? canvas.current?.placeInView(kind, name) : canvas.current?.placeAt(kind, name, at.clientX, at.clientY);
    if (corner === null || corner === undefined) return;
    if (kind === 'router') setRouterAt(corner);
    else place(kind, corner);
  };

  const onCable = (from: { readonly id: string; readonly side: Side }, to: { readonly id: string; readonly side: Side }) => {
    // A home router's LAN port where the right half of its button was met (Java), else its WAN port.
    const end = (each: { readonly id: string; readonly side: Side }) => {
      const node = view.nodes.find((candidate) => candidate.id === each.id);
      return node?.kind === 'gateway' && each.side === 'right' ? { node: each.id, port: node.ports[1]!.id } : { node: each.id };
    };
    const result = connect(doc, end(from), end(to), crypto.randomUUID(), origin);
    manager?.stopCapturing();
    setCableFrom(null);
    if ('error' in result) setMessage(t(`cable.${result.error}`));
  };

  const remove = useCallback(
    (target: Selection) => {
      if (target.kind === 'device') removeDevice(doc, target.id, origin);
      else if (target.kind === 'doc') removeDocumentation(doc, target.id, origin);
      else removeLink(doc, target.id, origin);
      manager?.stopCapturing();
      setSelection(null);
    },
    [doc, origin, manager],
  );

  /** Shows a card's frames in the data exchange window: its tab chosen, added where it has none (AggregatedExchangePanel.addTable). */
  const openCapture = useCallback(
    (node: string, port: string) => {
      setCaptureTabs((before) => ({ tabs: before.tabs.some((tab) => tab.port === port) ? before.tabs : [...before.tabs, { node, port, chosen: undefined, autoscroll: true }], selected: port }));
      openDesktop(CAPTURE_WINDOW, 'capture');
    },
    [openDesktop],
  );

  /** A text or rectangle from the sidebar: its middle where it was dropped (Java), or in the middle of the view; it has the focus. */
  const onDocumentationItem = (kind: DocumentationItemKind, at: { readonly clientX: number; readonly clientY: number } | null) => {
    const point = at === null ? (canvas.current?.surfaceCentre() ?? null) : (canvas.current?.surfacePointAt(at.clientX, at.clientY) ?? null);
    if (point === null) return;
    const id = crypto.randomUUID();
    addDocumentation(doc, { id, kind, x: point.x - DOCUMENTATION_NEW_SIZE.width / 2, y: point.y - DOCUMENTATION_NEW_SIZE.height / 2 }, origin);
    manager?.stopCapturing();
    setSelection({ kind: 'doc', id });
  };

  /** „Exportieren“: the surface as Java's image, saved under the project's name. */
  const exportImage = async () => {
    const names = exportNames(projectName);
    saveFile(await networkImage(view, names.footer), names.file);
  };

  /** „Report“: Java's report with the image, the devices and each card's frames so far, as a PDF under the project's name (pdf-lib loaded only now). */
  const makeReport = async () => {
    const names = exportNames(projectName);
    const cards = reportCards(doc);
    const [image, frames, { reportPdf }] = await Promise.all([networkImage(view, names.footer), simulation.captures(cards.map((card) => card.portId)), import('./report/reportPdf.js')]);
    const traffic = reportTraffic(cards, frames, simulation.clock, captureWords(t, language));
    const bytes = await reportPdf({ ...(projectName === undefined ? {} : { projectName }), png: new Uint8Array(await image.arrayBuffer()), image: { width: 0, height: 0 }, devices: reportDevices(doc), traffic, t });
    saveFile(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }), names.report);
  };

  const changeMode = (mode: EditorMode) => {
    setDocumenting(mode === 'documentation');
    if (mode === 'simulation') simulation.start(language);
    else if (simulating) simulation.stop();
  };

  const menuItems = (target: Selection): MenuItem[] => {
    if (target.kind === 'doc') return [];
    if (simulating) {
      // Java's menu in the simulation: a computer's desktop, then each card's data exchange with its address.
      if (target.kind !== 'device') return [];
      const node = view.nodes.find((each) => each.id === target.id);
      const items: MenuItem[] = node?.kind === 'pc' || node?.kind === 'notebook' ? [{ key: 'showDesktop', label: t('menu.showDesktop'), onChoose: () => openDesktop(target.id) }] : [];
      for (const card of captureCards(doc, target.id)) {
        items.push({ key: `showCapture-${card.portId}`, label: `${t('menu.showCapture')} (${card.ipAddress})`, onChoose: () => openCapture(target.id, card.portId) });
      }
      return items;
    }
    if (target.kind === 'link') return [{ key: 'removeCable', label: t('menu.removeCable'), onChoose: () => remove(target) }];
    const node = view.nodes.find((each) => each.id === target.id);
    const cables = view.links.some((link) => link.sourceNode === target.id || link.targetNode === target.id);
    // Java names the item by how many cables the kind takes; shown only where there is one to remove.
    const items: MenuItem[] = [];
    if (cables) {
      items.push({
        key: 'removeCables',
        label: t(node?.kind === 'pc' || node?.kind === 'notebook' ? 'menu.removeCable' : 'menu.removeAllCables'),
        onChoose: () => {
          removeLinksOf(doc, target.id, origin);
          manager?.stopCapturing();
        },
      });
    }
    items.push({ key: 'delete', label: t('menu.delete'), danger: true, onChoose: () => remove(target) });
    return items;
  };

  const selected = selection?.kind === 'device' ? view.nodes.find((node) => node.id === selection.id) : undefined;

  // The others: told this editor's chosen device and open windows (a window is open only while the simulation runs).
  const windows = simulating ? desktops.map((desktop) => (desktop.viewer === 'capture' ? windowKey('capture') : windowKey(desktop.viewer ?? 'desktop', desktop.id))) : [];
  // A device chosen in the simulation only carries its three-dot button: the others see it chosen only in the design.
  const told = JSON.stringify([simulating ? null : (selected?.id ?? null), windows, moving]);
  const publish = presence?.publish;
  useEffect(() => {
    const [device, open, drag] = JSON.parse(told) as [string | null, string[], Moving | null];
    publish?.(device, open, drag);
  }, [told, publish]);
  const peers = presence?.peers;
  // What the surface shows: the document, with the others' drags and this editor's own (the last of a thing wins: one's own).
  const shown = useMemo(() => {
    const theirs = movesOf(peers ?? []);
    return movedView(view, moving === null ? theirs : [...theirs, moving]);
  }, [view, peers, moving]);
  const chosenBy = useMemo(() => selectionsOf(peers ?? []), [peers]);
  const watchers = useMemo(() => watchersOf(peers ?? []), [peers]);
  const people = useMemo(() => peopleOf(peers ?? [], presence?.you.id), [peers, presence?.you.id]);

  // The keyboard: undo and redo, delete what is selected, Escape lets go.
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (typing(event.target) || simulating || readOnly) return;
      const command = event.ctrlKey || event.metaKey;
      if (command && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) manager?.redo();
        else manager?.undo();
      } else if (command && event.key.toLowerCase() === 'y') {
        event.preventDefault();
        manager?.redo();
      } else if ((event.key === 'Delete' || event.key === 'Backspace') && selection !== null && menu === null && routerAt === null) {
        event.preventDefault();
        remove(selection);
      } else if (event.key === 'Escape') {
        setCableFrom(null);
        setSelection(null);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [manager, selection, menu, routerAt, remove, simulating, readOnly]);

  return (
    <div style={{ display: 'flex', height: '100%' }}>
      {simulating ? null : documenting ? (
        <DocumentationSidebar onItem={onDocumentationItem} onExport={exportImage} onReport={makeReport} readOnly={readOnly} />
      ) : readOnly ? null : (
        <Palette
          cableTool={cableTool}
          onCableTool={(on) => {
            setCableTool(on);
            setCableFrom(null);
          }}
          onDevice={onDevice}
        />
      )}
      <div className="editor-work">
        <div className="editor-area">
          <Canvas
            ref={canvas}
            view={shown}
            tool={cableTool ? 'cable' : 'select'}
            selection={selection}
            cableFrom={cableFrom}
            onSelect={setSelection}
            onMoveDevice={(id, x, y) => setMoving({ kind: 'device', id, x, y })}
            onMoveEnd={endMove}
            onCableStart={setCableFrom}
            onCable={onCable}
            highlightedLink={highlightedLink}
            mode={editorMode}
            locked={readOnly}
            chosenBy={chosenBy}
            onDocFrame={(id, frame) => setMoving({ kind: 'doc', id, ...frame })}
            renderDocText={(item, frame) => {
              const text = documentationText(doc, item.id);
              return text === undefined ? null : (
                <DocumentationText
                  key={item.id}
                  item={item}
                  frame={frame}
                  text={text}
                  origin={origin}
                  onDone={() => setSelection(null)}
                  onRemove={() => remove({ kind: 'doc', id: item.id })}
                />
              );
            }}
            activeLinks={simulation.activeLinks}
            onActivate={(id) => {
              const kind = view.nodes.find((node) => node.id === id)?.kind;
              if (kind === 'pc' || kind === 'notebook') openDesktop(id);
              // Java's click on a switch shows its table, on a home router its NAT table.
              else if (kind === 'networkSwitch') openDesktop(id, 'sat');
              else if (kind === 'gateway') openDesktop(id, 'nat');
            }}
            hasMenu={(target) => menuItems(target).length > 0}
            onMenu={(target, at) => {
              if (readOnly && !simulating) return;
              if (editorMode === 'documentation') {
                if (target.kind !== 'doc') return;
                setSelection(target);
                setMenu({ target, at });
                return;
              }
              if (simulating) {
                if (menuItems(target).length > 0) setMenu({ target, at });
                return;
              }
              setSelection(target);
              setMenu({ target, at });
            }}
          />
          <div role="toolbar" className="editor-toolbar">
            <ModeBar mode={editorMode} speed={simulation.speed} onMode={changeMode} onSpeed={simulation.setSpeed} canRun={!readOnly} />
            {simulating && simulation.startedBy !== undefined ? (
              <span className="editor-note" data-note="startedBy">
                {t('access.startedBy', { name: simulation.startedBy })}
              </span>
            ) : null}
            <PeopleRow people={people} />
            {readOnly ? (
              <span className="editor-note" data-note="readOnly">
                {t(frozen ? 'access.frozen' : 'access.readOnly')}
              </span>
            ) : null}
            {simulating ? (readOnly ? null : <DropControl simulation={simulation} />) : readOnly ? null : (
              <>
                <button type="button" style={toolButton} disabled={!canUndo} onClick={() => manager?.undo()} aria-label={t('design.undo')} title={t('design.undo')}>
                  ↶
                </button>
                <button type="button" style={toolButton} disabled={!canRedo} onClick={() => manager?.redo()} aria-label={t('design.redo')} title={t('design.redo')}>
                  ↷
                </button>
              </>
            )}
          </div>
          {simulating
            ? desktops.map((desktop) =>
                desktop.viewer === 'capture' ? (
                  captureTabs.selected === null ? null : (
                    <CaptureWindow
                      key={desktop.id}
                      tabs={captureTabs.tabs.map((tab) => ({ ...tab, title: captureCards(doc, tab.node).find((card) => card.portId === tab.port)?.title ?? '' }))}
                      selected={captureTabs.selected}
                      simulation={simulation}
                      x={desktop.x}
                      y={desktop.y}
                      z={desktop.z}
                      onSelect={(port) => setCaptureTabs((before) => ({ ...before, selected: port }))}
                      onCloseTab={(port) =>
                        setCaptureTabs((before) => {
                          const tabs = before.tabs.filter((tab) => tab.port !== port);
                          return { tabs, selected: before.selected === port ? (tabs.at(-1)?.port ?? null) : before.selected };
                        })
                      }
                      onChoose={(port, number) => changeCaptureTab(port, { chosen: number })}
                      onAutoscroll={(port, autoscroll) => changeCaptureTab(port, { autoscroll })}
                      onClear={() => {
                        // Java's tables begin anew, with nothing chosen.
                        setCaptureTabs((before) => ({ ...before, tabs: before.tabs.map((tab) => ({ ...tab, chosen: undefined })) }));
                        simulation.clearCapture();
                      }}
                      onMove={(x, y) => setDesktops((open) => open.map((each) => (each.id === desktop.id ? { ...each, x, y } : each)))}
                      onFront={() => setDesktops((open) => toFront(open, desktop.id))}
                      onClose={() => setDesktops((open) => open.filter((each) => each.id !== desktop.id))}
                      watchers={watchers.get(windowKey('capture'))}
                    />
                  )
                ) : desktop.viewer !== undefined ? (
                  <ViewerWindow
                    key={desktop.id}
                    kind={desktop.viewer}
                    id={desktop.id}
                    label={view.nodes.find((node) => node.id === desktop.id)?.label ?? ''}
                    simulation={simulation}
                    x={desktop.x}
                    y={desktop.y}
                    z={desktop.z}
                    onMove={(x, y) => setDesktops((open) => open.map((each) => (each.id === desktop.id ? { ...each, x, y } : each)))}
                    onFront={() => setDesktops((open) => toFront(open, desktop.id))}
                    onClose={() => setDesktops((open) => open.filter((each) => each.id !== desktop.id))}
                    watchers={watchers.get(windowKey(desktop.viewer, desktop.id))}
                  />
                ) : (
                <DesktopWindow
                  key={desktop.id}
                  simulation={simulation}
                  doc={doc}
                  id={desktop.id}
                  active={view.links.some((link) => (link.sourceNode === desktop.id || link.targetNode === desktop.id) && simulation.activeLinks.has(link.id))}
                  x={desktop.x}
                  y={desktop.y}
                  z={desktop.z}
                  program={desktop.program}
                  origin={origin}
                  onProgram={(program) => setDesktops((open) => open.map((each) => (each.id === desktop.id ? { ...each, program } : each)))}
                  onMove={(x, y) => setDesktops((open) => open.map((each) => (each.id === desktop.id ? { ...each, x, y } : each)))}
                  onFront={() => setDesktops((open) => toFront(open, desktop.id))}
                  onClose={() => setDesktops((open) => open.filter((each) => each.id !== desktop.id))}
                  watchers={watchers.get(windowKey('desktop', desktop.id))}
                />
                ),
              )
            : null}
          {menu === null ? null : menu.target.kind === 'doc' ? (
            (() => {
              const item = view.docs.find((each) => each.id === menu.target.id);
              const id = menu.target.id;
              return item === undefined ? null : (
                <DocumentationMenu
                  item={item}
                  at={menu.at}
                  onSize={(size) => setDocumentationFont(doc, id, { size }, origin)}
                  onStyle={(style) => setDocumentationFont(doc, id, { style }, origin)}
                  onColor={(color) => setDocumentationColor(doc, id, color, origin)}
                  onDelete={() => remove({ kind: 'doc', id })}
                  onClose={() => setMenu(null)}
                />
              );
            })()
          ) : (
            <ContextMenu at={menu.at} items={menuItems(menu.target)} onClose={() => setMenu(null)} />
          )}
          {routerAt === null ? null : (
            <RouterDialog
              onChoose={(interfaces) => {
                place('router', routerAt, interfaces);
                setRouterAt(null);
              }}
            />
          )}
          {message === null ? null : (
            <div
              role="alert"
              style={{
                position: 'absolute',
                zIndex: 60,
                left: '50%',
                bottom: 72,
                transform: 'translateX(-50%)',
                padding: '10px 16px',
                borderRadius: 8,
                background: 'var(--danger-soft)',
                color: 'var(--danger-on-soft)',
                border: '1px solid var(--danger)',
                maxWidth: '80%',
              }}
            >
              {message}
            </div>
          )}
        </div>
        {/* Java shows the settings of the device that is chosen (not in the simulation: the design is locked); closing them lets go of it, as a click beside it does. */}
        {selected === undefined || simulating ? null : (
          <DeviceSheet
            key={selected.id}
            doc={doc}
            id={selected.id}
            label={selected.label}
            origin={origin}
            onChanged={() => manager?.stopCapturing()}
            onMessage={setMessage}
            onHighlight={setHighlightedLink}
            onClose={() => setSelection(null)}
            readOnly={readOnly}
          />
        )}
      </div>
    </div>
  );
}
