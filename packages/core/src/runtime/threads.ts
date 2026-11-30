// A program's threads (Java: each Anwendung is a Thread, a server one more
// per connection). The core writes a thread as a generator that yields what
// it waits for, where Java's thread blocks: a condition, a time, or both.
// After every event the engine resumes each thread whose wait is over, in
// the order the threads began; a thread never blocks the engine.
//
// Java's threads often look only now and then (TCPSocket.verbinden every
// 100 ms); a thread here wakes at once, as soon as its condition holds.

/** What a thread waits for: until the condition holds, or until the time, whichever comes first. */
export interface Wait {
  readonly until?: () => boolean;
  readonly deadlineMilliseconds?: number;
}

export type Steps<T = void> = Generator<Wait, T, void>;

/** A pause: the thread goes on at the time, after what else happens then. */
export function pause(untilMilliseconds: number): Wait {
  return { deadlineMilliseconds: untilMilliseconds };
}

interface Thread {
  readonly steps: Steps<unknown>;
  wait: Wait | undefined;
  /** Counts the thread's waits; a wake-up belongs to the wait it was set for. */
  waitNumber: number;
  woken: boolean;
}

export interface ThreadHost {
  readonly nowMilliseconds: () => number;
  /** A wake-up at the time, as an event after those already due then. */
  readonly scheduleWake: (deadlineMilliseconds: number, wake: () => void) => void;
  /** Runs a step of a thread as within an event: sends queue, nothing blocks. */
  readonly asEvent: (step: () => void) => void;
}

export class ApplicationThreads {
  private threads: Thread[] = [];
  private resuming = false;

  constructor(private readonly host: ThreadHost) {}

  /** Begins a thread: it runs at once up to its first wait. */
  start(steps: Steps<unknown>): void {
    const thread: Thread = { steps, wait: undefined, waitNumber: 0, woken: false };
    this.threads.push(thread);
    this.step(thread);
    this.resume();
  }

  /** Resumes each thread whose wait is over, until none is. */
  resume(): void {
    if (this.resuming) return;
    this.resuming = true;
    try {
      for (;;) {
        const ready = this.threads.find((thread) => thread.woken || thread.wait?.until?.() === true);
        if (ready === undefined) return;
        this.step(ready);
      }
    } finally {
      this.resuming = false;
    }
  }

  /** Ends every thread (the simulation stops). */
  clear(): void {
    this.threads = [];
  }

  get count(): number {
    return this.threads.length;
  }

  private step(thread: Thread): void {
    this.host.asEvent(() => {
      const next = thread.steps.next();
      if (next.done === true) {
        this.threads = this.threads.filter((each) => each !== thread);
        return;
      }
      const wait = next.value;
      thread.wait = wait;
      thread.woken = false;
      thread.waitNumber += 1;
      const waitNumber = thread.waitNumber;
      if (wait.deadlineMilliseconds !== undefined) {
        this.host.scheduleWake(Math.max(wait.deadlineMilliseconds, this.host.nowMilliseconds()), () => {
          if (thread.waitNumber === waitNumber && this.threads.includes(thread)) thread.woken = true;
        });
      }
    });
  }
}

/** Waits until the condition holds (not at all when it does), or until the time; whether it holds. */
export function* waitUntil(condition: () => boolean, deadlineMilliseconds?: number): Steps<boolean> {
  if (condition()) return true;
  yield deadlineMilliseconds === undefined ? { until: condition } : { until: condition, deadlineMilliseconds };
  return condition();
}
