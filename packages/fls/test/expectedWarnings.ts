// Warnings the corpus is expected to produce, shared by the corpus tests.

/**
 * None since the reader keeps a project's own applications as their beans
 * (beanCapture.ts); until then the two examples that install one warned
 * that it was left out.
 */
export const EXPECTED_WARNINGS: Record<string, string[]> = {};
