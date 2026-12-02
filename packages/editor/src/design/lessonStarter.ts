// SPDX-License-Identifier: GPL-3.0-only
import { addDevice, connect, setHostAddress, writeRunState, changeFiles, installedSoftware, setSoftware, topologyView, type Software } from '@mdg-filius/doc';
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
  if (lesson === 'troubleshoot') {
    const newId = () => crypto.randomUUID();
    const first = newId(), second = newId(), hub = newId();
    addDevice(doc, { kind: 'pc', id: first, name: 'Rechner 1', x: 100, y: 120, newId }, origin);
    addDevice(doc, { kind: 'pc', id: second, name: 'Rechner 2', x: 440, y: 120, newId }, origin);
    addDevice(doc, { kind: 'networkSwitch', id: hub, name: 'Switch', x: 270, y: 300, newId }, origin);
    for (const [id, address, mask] of [[first, '192.168.10.10', '255.255.255.0'], [second, '192.168.10.130', '255.255.255.128']] as const) {
      setHostAddress(doc, id, 'ipAddress', address, origin);
      setHostAddress(doc, id, 'subnetMask', mask, origin);
      const link = connect(doc, { node: id }, { node: hub }, newId(), origin);
      if ('error' in link) throw new Error(link.error);
    }
    install('Rechner 1', ['commandPrompt']);
  }
  if (lesson === 'privacy' || lesson === 'share') {
    const newId = () => crypto.randomUUID();
    const add = (kind: 'pc'|'networkSwitch', name: string, x: number,y: number) => {
      const id = newId(); addDevice(doc,{kind,id,name,x,y,newId},origin); return id;
    };
    const client = add('pc','Browser',100,130);
    const server = add('pc','Server',450,130);
    const hub = add('networkSwitch','Switch',275,300);
    const hosts = [[client,'192.168.77.10'],[server,'192.168.77.20']];
    if (lesson === 'privacy') hosts.push([add('pc','Beobachter',275,465),'192.168.77.30']);
    else hosts.push([add('pc','Client 2',275,465),'192.168.77.30']);
    for (const [id,ip] of hosts) {
      setHostAddress(doc,id!,'ipAddress',ip!,origin);
      setHostAddress(doc,id!,'subnetMask','255.255.255.0',origin);
      const link=connect(doc,{node:id!},{node:hub},newId(),origin);
      if ('error' in link) throw new Error(link.error);
    }
    install('Browser',['webBrowser']);
    install('Server',['webServer']);
    writeRunState(doc,new Map([[server,{active:{webServer:true}}]]),origin);
    changeFiles(doc,server,origin,files=>{
      files.writeTextFile('/webserver/index.html','<html><head><title>Network Lab</title></head><body><h1>Virtuelle Beispieldaten</h1><p>Nur für den Unterricht.</p></body></html>');
      if (lesson==='share') {
        files.createDirectory('/networklab-share');
        files.writeTextFile('/networklab-share/accounts.json',JSON.stringify([{user:'gast',password:'lesen',role:'reader'},{user:'team',password:'schreiben',role:'editor'}],null,2));
        files.writeTextFile('/networklab-share/notes.txt','Virtuelle gemeinsame Notiz');
      }
    });
    if (lesson==='share') install('Client 2',['webBrowser']);
  }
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
