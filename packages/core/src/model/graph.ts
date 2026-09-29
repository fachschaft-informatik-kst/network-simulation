// Ported from filius-ipad (GPLv2/GPLv3):
//   ios/FiliusPad/TopologyEditor/Model/TopologyGraph.swift
// The nodes and the cables between them. Queries follow with the editor.

import type { TopologyLink } from './link.js';
import type { TopologyNode } from './node.js';

export interface TopologyGraph {
  nodes: TopologyNode[];
  links: TopologyLink[];
}
