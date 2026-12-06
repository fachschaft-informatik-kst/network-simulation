// SPDX-License-Identifier: GPL-3.0-only
import type { TraceFrame } from '@mdg-filius/protocol';

export function mergeTraceFrames(previous: readonly TraceFrame[], incoming: readonly TraceFrame[], reset: boolean, firstRetained?: number): readonly TraceFrame[] {
  const frames = reset ? incoming : previous.concat(incoming);
  return firstRetained === undefined ? frames : frames.filter(frame => frame.number >= firstRetained);
}
