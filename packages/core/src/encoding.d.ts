// TextEncoder and TextDecoder exist in every target (browsers, Node, workers)
// but belong to the DOM and Node type libraries, which this package does not
// load on purpose. Declared here to the extent the core uses them.

declare class TextEncoder {
  encode(input?: string): Uint8Array;
}

declare class TextDecoder {
  constructor(label?: string, options?: { fatal?: boolean });
  decode(input?: Uint8Array): string;
}
