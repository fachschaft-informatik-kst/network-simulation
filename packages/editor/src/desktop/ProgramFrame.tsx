// A program's window on a computer's desktop, after Java's
// GUIApplicationWindow: it fills the desktop above the taskbar, with Java's
// dark grey title bar — the program's icon small on the left, its name in
// the middle. Java's window has no close button: the taskbar's home button
// leaves it, and the program keeps its window for the next time.

import type { ReactNode } from 'react';

export function ProgramFrame({ icon, title, program, children }: { readonly icon: string; readonly title: string; readonly program: string; readonly children: ReactNode }) {
  return (
    <section className="program-window" aria-label={title} data-program-window={program}>
      <header className="program-titlebar">
        <img src={icon} alt="" />
        <h3>{title}</h3>
        <span />
      </header>
      <div className="program-content">{children}</div>
    </section>
  );
}
