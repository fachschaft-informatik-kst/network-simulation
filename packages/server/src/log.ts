// The service's log: one JSON object a line, in English (it is for running
// the service, not for its users; plan §8.2): the time, the level, what
// happened, and the project, person and room it happened in.

export type LogFields = Readonly<Record<string, unknown>>;

export interface Log {
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
  error(event: string, fields?: LogFields): void;
}

export function jsonLog(write: (line: string) => void = (line) => process.stdout.write(`${line}\n`), now: () => Date = () => new Date()): Log {
  const entry =
    (level: string) =>
    (event: string, fields: LogFields = {}) => {
      write(JSON.stringify({ time: now().toISOString(), level, event, ...fields }));
    };
  return { info: entry('info'), warn: entry('warn'), error: entry('error') };
}

/** An error as the log writes it. */
export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
