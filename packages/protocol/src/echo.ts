// What the echo server's and the generic client's windows show besides their
// lines, as the room keeps them and every client shows them (plan §7.3),
// after GUIApplicationServerBausteinWindow and
// GUIApplicationClientBausteinWindow (measured with tools/java-oracle's
// EchoWindowRun).

/** The echo server: its button (running or not) and its port, which can be typed into only while it does not run. */
export interface EchoServerView {
  readonly active: boolean;
  readonly port: number;
}

/** The generic client: "Verbinden" or "Trennen", and the server's address and port, which can be typed into only while it is not connected. */
export interface SimpleClientView {
  readonly connected: boolean;
  readonly address: string;
  readonly port: number;
}

/** A port as Java's windows take it (Integer.parseInt), and as a socket can have it: a whole number from 0 to 65535; undefined for any other text. */
export function portOfText(text: string): number | undefined {
  if (!/^\d+$/.test(text)) return undefined;
  const port = Number(text);
  return port <= 65_535 ? port : undefined;
}
