// A computer's software installation, after Java's GUIInstallationsDialog:
// the programs installed on the left, those to be had on the right, each in
// the order of Java's list; the arrows between them (or a double click) move
// the chosen ones over, "apply changes" installs and removes them in one
// step (setSoftware) and goes back to the desktop. Java's list of installed
// programs comes in the order of a hash map; here in the order of its list.
// A tap chooses a program, another tap lets it go, as Java's lists choose
// several.

import { useState } from 'react';
import type * as Y from 'yjs';
import { setSoftware, SOFTWARE_ORDER, type Software } from '@mdg-filius/doc';
import type { InstallableProgram } from '@mdg-filius/core';
import arrowLeft from '../assets/desktop/pfeil_links.png';
import arrowRight from '../assets/desktop/pfeil_rechts.png';
import { useLanguage, useTranslate } from '../i18n/i18n.js';

function ProgramList({
  name,
  label,
  programs,
  chosen,
  onChoose,
  onMove,
}: {
  readonly name: string;
  readonly label: string;
  readonly programs: readonly Software[];
  readonly chosen: ReadonlySet<Software>;
  readonly onChoose: (program: Software) => void;
  readonly onMove: (program: Software) => void;
}) {
  const t = useTranslate();
  return (
    <div className="installation-column">
      <span id={`${name}-label`}>{label}</span>
      <ul className="installation-list list-group" role="listbox" aria-multiselectable="true" aria-labelledby={`${name}-label`} data-list={name}>
        {programs.map((program) => (
          <li key={program} role="option" aria-selected={chosen.has(program)} tabIndex={0} onClick={() => onChoose(program)} onDoubleClick={() => onMove(program)} onKeyDown={(event) => (event.key === ' ' || event.key === 'Enter') && (event.preventDefault(), onChoose(program))}>
            {t(`program.${program}`)}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function InstallationPanel({ doc, node, installed, origin, onDone }: { readonly doc: Y.Doc; readonly node: string; readonly installed: readonly InstallableProgram[]; readonly origin: object; readonly onDone: () => void }) {
  const t = useTranslate();
  const language = useLanguage();
  const order = SOFTWARE_ORDER[language];
  const [kept, setKept] = useState<ReadonlySet<Software>>(() => new Set(order.filter((program) => installed.includes(program))));
  const [chosen, setChosen] = useState<ReadonlySet<Software>>(new Set());
  const left = order.filter((program) => kept.has(program));
  const right = order.filter((program) => !kept.has(program));
  const choose = (program: Software) =>
    setChosen((before) => {
      const next = new Set(before);
      if (!next.delete(program)) next.add(program);
      return next;
    });
  /** Moves the chosen programs of one side to the other. */
  const move = (toInstalled: boolean, programs: readonly Software[]) => {
    setKept((before) => {
      const next = new Set(before);
      for (const program of programs) if (toInstalled) next.add(program);
      else next.delete(program);
      return next;
    });
    setChosen((before) => new Set([...before].filter((program) => !programs.includes(program))));
  };
  const apply = () => {
    const install = order.filter((program) => kept.has(program) && !installed.includes(program));
    const remove = order.filter((program) => !kept.has(program) && installed.includes(program));
    setSoftware(doc, node, { install, remove }, language, origin);
    onDone();
  };
  return (
    <div className="installation">
      <div className="installation-lists">
        <ProgramList name="installed" label={t('installation.installed')} programs={left} chosen={chosen} onChoose={choose} onMove={(program) => move(false, [program])} />
        <div className="installation-arrows">
          <button className="btn btn-outline-secondary" type="button" aria-label={t('installation.add')} title={t('installation.add')} onClick={() => move(true, right.filter((program) => chosen.has(program)))}>
            <img src={arrowLeft} alt="" />
          </button>
          <button className="btn btn-outline-secondary" type="button" aria-label={t('installation.remove')} title={t('installation.remove')} onClick={() => move(false, left.filter((program) => chosen.has(program)))}>
            <img src={arrowRight} alt="" />
          </button>
        </div>
        <ProgramList name="available" label={t('installation.available')} programs={right} chosen={chosen} onChoose={choose} onMove={(program) => move(true, [program])} />
      </div>
      <button type="button" className="installation-apply btn btn-primary" onClick={apply}>
        {t('installation.apply')}
      </button>
    </div>
  );
}
