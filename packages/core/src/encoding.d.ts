// TextEncoder exists in every target (browsers, Node, workers) but belongs to
// the DOM and Node type libraries, which this package does not load on
// purpose. Declared here to the extent the core uses it.

declare class TextEncoder {
  encode(input?: string): Uint8Array;
}
