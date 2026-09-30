// Warnings the corpus is expected to produce, shared by the corpus tests.

/**
 * Two examples install an application of their own, compiled into the
 * archive (projekt/anwendungen). Java loads it from there; this reader
 * cannot run it — and the Java oracle, reading only konfiguration.xml, does
 * not see it either.
 */
export const EXPECTED_WARNINGS: Record<string, string[]> = {
  'java-examples/anwendung_komplett.fls': [
    "node 1: application filius.software.clientserver.Accumulator is not part of FILIUS (a project's own application), left out",
  ],
  'java-examples/multicast_server.fls': [
    "node 1: application filius.software.clientserver.Broadcast is not part of FILIUS (a project's own application), left out",
  ],
};
