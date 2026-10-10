// The simulation's „Eigenschaften“: a sheet beside the surface, as the
// device's settings are in the design (on a phone over the whole editor),
// opened from the button of that name over the surface. What Java puts
// around the surface while it simulates, and one thing Java has not:
//
// - who started the simulation that runs (on F; everyone in the project
//   watches the same one),
// - „Simulation neu starten“: started anew for everyone, every program
//   window, the data exchange and the dropped frames emptied — what the
//   devices wrote stays. Java only stops and starts, and its windows and
//   tables outlive that. Asked once before, since it empties the others' too.
// - Java's "Pakete verwerfen" (DropHold) and below it the frames it dropped in
//   this simulation, each with its time of day and Java's words for it
//   (EthernetFrame.toString); Java's panel takes the bottom of the window.
//
// Who only watches sees who started it and what was dropped, and neither
// starts anew nor drops.

import { useEffect, useState } from "react";
import { useTranslate } from "../i18n/i18n.js";
import { DropHold } from "./DropHold.js";
import { timeOfDay } from "./timeOfDay.js";
import type { Simulation } from "./useSimulation.js";

export function PropertiesSheet({
  simulation,
  onRestart,
  onClose,
  readOnly = false,
}: {
  readonly simulation: Simulation;
  /** „Simulation neu starten“ confirmed. */
  readonly onRestart: () => void;
  readonly onClose: () => void;
  readonly readOnly?: boolean;
}) {
  const t = useTranslate();
  const { watch, drop, dropped, clock, startedBy } = simulation;
  useEffect(() => watch(["dropped"]), [watch]);
  const [asking, setAsking] = useState(false);

  return (
    <aside
      className="device-sheet properties-sheet"
      aria-label={t("properties.title")}
    >
      <header>
        <h2>{t("properties.title")}</h2>
        <button
          type="button"
          className="sheet-close"
          onClick={onClose}
          aria-label={t("sheet.close")}
          title={t("sheet.close")}
        >
          ×
        </button>
      </header>

      <section aria-labelledby="properties-simulation">
        <h3 className="sheet-subtitle" id="properties-simulation">
          {t("properties.simulation")}
        </h3>
        {startedBy === undefined ? null : (
          <p className="sheet-note" data-note="startedBy">
            {t("access.startedBy", { name: startedBy })}
          </p>
        )}
        {readOnly ? null : asking ? (
          <div
            className="properties-confirm"
            role="group"
            aria-label={t("properties.restartAsk")}
          >
            <p>{t("properties.restartAsk")}</p>
            <div className="sheet-buttons">
              <button
                type="button"
                className="properties-restart"
                onClick={() => {
                  setAsking(false);
                  onRestart();
                }}
              >
                {t("properties.restartYes")}
              </button>
              <button type="button" onClick={() => setAsking(false)}>
                {t("properties.restartNo")}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="sheet-buttons">
              <button type="button" onClick={() => setAsking(true)}>
                {t("properties.restart")}
              </button>
            </div>
            <p className="sheet-note">{t("properties.restartHint")}</p>
          </>
        )}
      </section>

      <section aria-labelledby="properties-drop">
        <h3 className="sheet-subtitle" id="properties-drop">
          {t("drop.listLabel")} ({dropped.length})
        </h3>
        {readOnly ? null : (
          <>
            <div className="sheet-buttons">
              <DropHold drop={drop} />
            </div>
            <p className="sheet-note">{t("properties.dropHint")}</p>
          </>
        )}
        {dropped.length === 0 ? (
          <p className="sheet-note">{t("properties.droppedNone")}</p>
        ) : (
          <pre
            className="dropped-list"
            aria-label={t("drop.listLabel")}
            tabIndex={0}
          >
            {dropped
              .map(
                (unit) =>
                  `${timeOfDay(clock, unit.timeMilliseconds, true)} : ${unit.text}\n`,
              )
              .join("")}
          </pre>
        )}
      </section>
    </aside>
  );
}
