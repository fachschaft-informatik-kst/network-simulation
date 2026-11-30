// What FILIUS' programs share (filius.software.Anwendung): the lines a
// program writes into its window, and the program's own thread that runs
// the commands handed to it one after the other (Anwendung.ausfuehren).

import type { NetworkRuntimeEngine } from '../engine.js';
import { waitUntil, type Steps } from '../threads.js';

/** A line of a program's window: what happened, structured, so that the editor says it in the viewer's language. */
export type LogLine<Entry> = Entry & { readonly timeMilliseconds: number };

export class ProgramLog<Entry> {
  private readonly lines: LogLine<Entry>[] = [];

  constructor(private readonly engine: NetworkRuntimeEngine) {}

  write(entry: Entry): void {
    this.lines.push({ ...entry, timeMilliseconds: this.engine.state.currentTimeMilliseconds });
  }

  get all(): readonly LogLine<Entry>[] {
    return this.lines;
  }
}

/** A thread that runs the commands handed to it, each to its end, in the order they came. */
export class CommandThread {
  private readonly commands: (() => Steps<unknown>)[] = [];

  constructor(engine: NetworkRuntimeEngine) {
    engine.startThread(this.run());
  }

  hand(command: () => Steps<unknown>): void {
    this.commands.push(command);
  }

  private *run(): Steps<never> {
    for (;;) {
      yield* waitUntil(() => this.commands.length > 0);
      yield* this.commands.shift()!();
    }
  }
}
