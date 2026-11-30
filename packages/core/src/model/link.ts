// Ported from filius-ipad (GPLv2/GPLv3):
//   ios/FiliusPad/TopologyEditor/Model/TopologyLink.swift
// A cable: from a port of one node to a port of another.

import type { Id } from '../ids.js';

export interface TopologyLink {
  readonly id: Id;
  readonly sourceNodeId: Id;
  readonly sourcePortId: Id;
  readonly targetNodeId: Id;
  readonly targetPortId: Id;
}
