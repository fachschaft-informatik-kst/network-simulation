// SPDX-License-Identifier: GPL-3.0-only
import { changeFiles, installedSoftware, setSoftware, topologyView, type Software } from '@mdg-filius/doc';
import type * as Y from 'yjs';
import type { LessonId } from './lessonCatalog.js';

/** Only prerequisites; the actual learning activity is performed by the student. */
export function prepareLesson(doc: Y.Doc, lesson: LessonId): void {
  const origin = 'network-lab-tutorial-starter';
  const install = (name: string, programs: Software[]) => {
    const host = topologyView(doc).nodes.find(node => node.name === name);
    if (!host) throw new Error('Tutorial-Gerät fehlt: ' + name);
    const existing = installedSoftware(doc, host.id) ?? [];
    const missing = programs.filter(program => !existing.includes(program));
    if (missing.length) setSoftware(doc, host.id, { install: missing, remove: [] }, 'de', origin);
    return host.id;
  };
  if (lesson === 'routing') install('Notebook 1.10', ['commandPrompt']);
  if (lesson === 'dns') install('Web-Server', ['commandPrompt']);
  if (lesson === 'p2p') {
    const source = install('Rechner 2', ['gnutella']);
    install('Rechner 1', ['gnutella']);
    changeFiles(doc, source, origin, files => files.writeTextFile('/peer2peer/lab-notiz.txt', 'Network Lab: eine virtuelle Beispieldatei.'));
  }
  if (lesson === 'firewall') {
    install('Web-Server', ['firewall']);
    install('Rechner 1', ['commandPrompt']);
  }
}
