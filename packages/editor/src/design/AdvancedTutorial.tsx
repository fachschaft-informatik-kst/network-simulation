// SPDX-License-Identifier: GPL-3.0-only
import { useEffect, useMemo, useState } from 'react';
import { deviceSheet, fileText, captureCards, type TopologyView, type Software } from '@mdg-filius/doc';
import { type TerminalLine, type Topic, type BrowserView, type FirewallView, type GnutellaView } from '@mdg-filius/protocol';
import type * as Y from 'yjs';
import type { Simulation } from '../simulation/useSimulation.js';
import { LESSONS, type LessonId } from './lessonCatalog.js';
import { commandOutput, hasDhcpExchange } from './tutorialEvidence.js';

type Action = { label: string; run: () => void };
type Task = { title: string; text: string; why: string; done?: boolean; actions?: Action[] };
type Quiz = { question: string; answers: readonly string[]; correct: number; explanation: string };
type AdvancedLesson = Exclude<LessonId, 'lan' | 'troubleshoot'>;
const QUIZZES: Record<AdvancedLesson, Quiz> = {
  routing: { question:'Warum benötigt ein Host ein Gateway für ein fremdes Subnetz?', answers:['Der Switch kennt keine MAC-Adressen.','Ein Router leitet IP-Pakete zwischen Netzen weiter.','Jedes Subnetz benötigt einen DNS-Namen.'], correct:1, explanation:'Der Host sendet das Paket zum nächsten Router, wenn das Ziel ausserhalb seines eigenen Subnetzes liegt.' },
  dhcp: { question:'Was bestätigt der DHCP-ACK?', answers:['Die DNS-Auflösung ist fertig.','Das Ethernet-Kabel wurde angeschlossen.','Der Server bestätigt die Adresszuweisung.'], correct:2, explanation:'DHCP vermittelt IP-Konfigurationen; die Adresse wird für eine bestimmte Lease vergeben.' },
  dns: { question:'Wozu dient ein DNS-A-Eintrag?', answers:['Er ordnet einem Namen eine IPv4-Adresse zu.','Er verschlüsselt die Verbindung.','Er vergibt automatisch IP-Adressen.'], correct:0, explanation:'DNS löst Namen auf. Der eigentliche Datenverkehr verwendet anschliessend IP-Adressen.' },
  http: { question:'Welche Protokolle tragen einen normalen HTTP/1.1-Aufruf?', answers:['Nur HTTP.','HTTP, TCP, IP und das jeweilige Netzzugangsprotokoll.','Ausschliesslich DHCP und DNS.'], correct:1, explanation:'HTTP ist ein Anwendungsprotokoll, das hier über TCP/IP transportiert wird.' },
  p2p: { question:'Was unterscheidet dieses Peer-to-Peer-Netz von einem zentralen Dateiserver?', answers:['Jeder Peer kann Dateien anbieten und beziehen.','Nur ein zentraler Server besitzt alle Dateien.','Dateien werden ohne Netzwerk übertragen.'], correct:0, explanation:'Peers können zugleich Client und Server sein; das bedeutet nicht automatisch sichere Freigaben.' },
  share: { question:'Wo muss die Berechtigungsprüfung erfolgen?', answers:['Nur im Browser.','Auf dem Server bei jedem Zugriff.','Ausschliesslich am Switch.'], correct:1, explanation:'Ein Client kann sich nicht selbst Schreibrechte erteilen. Der Dateidienst prüft Identität und Rolle bei jedem Zugriff.' },
  privacy: { question:'Was schützt vor dem unbemerkten Mitlesen oder Verändern einer HTTP-Verbindung?', answers:['Eine grössere Subnetzmaske.','Ein anderer DNS-Name allein.','Authentifiziertes HTTPS mit geprüften Zertifikaten.'], correct:2, explanation:'TLS schützt Vertraulichkeit und Integrität und authentifiziert den Server. Im isolierten Labor wurde der Pfad mit falschen ARP-Zuordnungen verändert.' },
  firewall: { question:'Was beweist ein blockierter Ping bei weiterhin erreichbarer Webseite?', answers:['Der Server ist ausgeschaltet.','Die Firewall kann Protokolle und Dienste unterschiedlich behandeln.','HTTP verwendet ICMP.'], correct:1, explanation:'ICMP und TCP-Port 80 können unabhängig gefiltert werden. Ein nicht beantworteter Ping allein beweist keinen Ausfall.' },
};
export function AdvancedTutorial({ lesson, doc, view, simulation, onSelect, onOpen, onCapture, onClose }: {
  lesson: AdvancedLesson; doc: Y.Doc; view: TopologyView; simulation: Simulation;
  onSelect: (id: string) => void; onOpen: (id: string, program: Software) => void;
  onCapture: (id: string, port: string) => void; onClose: () => void;
}) {
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState<number | null>(null);
  const running = simulation.mode === 'simulation';
  const named = (name: string) => view.nodes.find(node => node.name === name);
  const client = named(lesson === 'routing' ? 'Notebook 1.10' : lesson === 'dns' ? 'Web-Server' : lesson === 'http' || lesson === 'privacy' || lesson === 'share' ? 'Browser' : 'Rechner 1');
  const server = named(lesson === 'dns' ? 'DNS-Server' : lesson === 'http' || lesson === 'privacy' || lesson === 'share' ? 'Server' : lesson === 'p2p' ? 'Rechner 2' : 'Web-Server');
  const observer = named('Beobachter');
  const observerPorts = observer ? captureCards(doc,observer.id).map(card=>card.portId) : [];
  const [relayBaseline,setRelayBaseline] = useState<ReadonlyMap<string, number> | null>(null);
  const intercepted = relayBaseline !== null && observerPorts.some(port=>simulation.traces.get(port)?.some(frame=>frame.number > (relayBaseline.get(port) ?? 0) && frame.layeredRows.some(row=>row.protocol.toUpperCase().includes('HTTP'))));
  const [restored,setRestored] = useState(false);
  useEffect(() => {
    if (!running) {
      setRelayBaseline(null);
      setRestored(false);
    }
  }, [running]);
  const dhcpClients = view.nodes.filter(node => { const sheet = deviceSheet(doc,node.id); return sheet && (sheet.kind === 'pc' || sheet.kind === 'notebook') && sheet.dhcpClient; });
  const topicKey = JSON.stringify([
    ...view.nodes.flatMap(node => captureCards(doc,node.id).map(card => 'trace:' + card.portId)),
    ...dhcpClients.map(node => 'node:' + node.id),
    ...(client ? ['app:' + client.id + '/terminal','app:' + client.id + '/webBrowser','app:' + client.id + '/gnutella'] : []),
    ...(server ? ['app:' + server.id + '/firewall'] : []),
  ]);
  const topics = useMemo(() => JSON.parse(topicKey) as Topic[], [topicKey]);
  const { watch } = simulation;
  useEffect(() => running ? watch(topics) : undefined, [running, watch, topics]);
  const getTopic = (id: string | undefined, app: string) => 'app:' + (id ?? '') + '/' + app;
  const lines = (simulation.apps.get(getTopic(client?.id,'terminal'))?.lines ?? []) as readonly TerminalLine[];
  const output = (command: string) => commandOutput(lines, command);
  const goodPing = (address: string) => /4 Paket\(e\) gesendet, 4 Paket\(e\) empfangen/.test(output('ping ' + address));
  const browser = simulation.views.get(getTopic(client?.id,'webBrowser')) as BrowserView | undefined;
  const pageLoaded = !!browser?.arrived && browser.page.kind === 'html';
  const shareResult = pageLoaded && browser?.page.kind==='html' ? browser.page.html : '';
  const gnutella = simulation.views.get(getTopic(client?.id,'gnutella')) as GnutellaView | undefined;
  const firewall = simulation.views.get(getTopic(server?.id,'firewall')) as FirewallView | undefined;
  const dhcpComplete = dhcpClients.some(node => {
    const settings = simulation.nodes.get(node.id);
    return !!settings && settings.ipAddress !== '0.0.0.0' && captureCards(doc, node.id).some(card => hasDhcpExchange(simulation.traces.get(card.portId) ?? [], settings.ipAddress, settings.macAddress));
  });
  const captured = (protocol: string) => view.nodes.flatMap(node => captureCards(doc,node.id).map(card => ({ node:node.id, port:card.portId }))).find(card => simulation.traces.get(card.port)?.some(frame => frame.layeredRows.some(row => row.protocol.toUpperCase().includes(protocol))));
  const open = (node: typeof client, program: Software, label: string): Action[] => node ? [{ label, run: () => onOpen(node.id,program) }] : [];
  const select = (node: typeof client, label: string): Action[] => node ? [{ label, run: () => onSelect(node.id) }] : [];
  const capture = (protocol: string): Action[] => { const card = captured(protocol); return card ? [{label:'Paketmitschnitt öffnen',run:()=>onCapture(card.node,card.port)}] : []; };
  const start: Task = { title:'Simulation starten', text:'Klicke oben auf Simulation. Die vorbereitete Topologie bleibt unverändert.', why:'Im Entwurf konfigurierst du Geräte; in der Simulation werden ihre Protokolle ausgeführt.', done:running };
  let tasks: Task[];
  switch (lesson) {
    case 'routing': tasks = [
      {title:'Netzgrenzen erkennen', text:'Untersuche Notebook 1.10 und die Router. Vergleiche die IP-Adressen, Netzmasken und das Standardgateway. Wo endet das lokale Netz?', why:'Die Netzmaske entscheidet, ob ein Ziel direkt oder über einen Router erreicht wird.',actions:[...select(client,'Notebook auswählen'),...select(view.nodes.find(node=>node.kind==='router'),'Router-Einstellungen öffnen')]},
      start,
      {title:'Ping über mehrere Netze',text:'Öffne die Befehlszeile des Notebooks und führe ping 141.99.5.10 aus.',why:'Ein erfolgreicher Ping zeigt die Erreichbarkeit über die Router, nicht bloss eine Kabelverbindung.',done:goodPing('141.99.5.10'),actions:open(client,'commandPrompt','Befehlszeile öffnen')},
      {title:'Paketweg untersuchen',text:'Beobachte ICMP im Live-Monitor. Öffne den Datenaustausch eines Routers und vergleiche MAC- und IP-Adressen auf verschiedenen Teilstrecken.',why:'Router ändern den Ethernet-Header für den nächsten Hop; die Ziel-IP bleibt beim normalen Routing erhalten.',actions:capture('ICMP')},
    ]; break;
    case 'dhcp': tasks = [
      {title:'Automatische Konfiguration erkennen',text:'Im vorbereiteten Netz gibt es DHCP-Clients. Wähle einen Rechner und prüfe, ob die automatische IP-Konfiguration aktiviert ist.',why:'Der DHCP-Server vergibt IP-Adresse und weitere Netzwerkeinstellungen.',actions:select(dhcpClients[0],'DHCP-Client auswählen')},
      {title:'DHCP-Server untersuchen',text:'Wähle den DHCP-Server oder den Heimrouter. Öffne den DHCP-Server in den Einstellungen und prüfe Adressbereich, Netzmaske, Gateway und DNS. Vergleiche sie mit dem DHCP-Client.',why:'Der Server bestimmt, welche Adressen und Zusatzinformationen verteilt werden.',actions:select(view.nodes.find(node=>{const config=deviceSheet(doc,node.id);return !!config && (config.kind==='pc'||config.kind==='notebook'||config.kind==='gateway') && config.dhcpServer.isActive;}),'DHCP-Server auswählen')},
      start,
      {title:'Adressvergabe beobachten',text:'Warte, bis ein DHCP-Client eine IP-Adresse erhalten hat. Öffne den Paketmitschnitt und suche Discover, Offer, Request und ACK (DORA).',why:'Die initiale Anfrage nutzt Broadcast, weil der Client noch keine gültige IP-Konfiguration besitzt.',done:dhcpComplete,actions:capture('DHCP')},
      {title:'Ergebnis vergleichen',text:'Öffne bei einem Client den Desktop und dort Netzwerk. Vergleiche die zugeteilte IP-Adresse mit der eines zweiten Clients. Welche Angaben sind gleich, welche unterschiedlich?',why:'Die IP-Adresse muss im selben Netz eindeutig sein; Netzmaske und DNS-Server können gleich sein.'},
    ]; break;
    case 'dns': tasks = [
      {title:'DNS-Konfiguration prüfen',text:'Wähle den Web-Server. Prüfe die eingetragene DNS-Server-Adresse und vergleiche sie mit der IP-Adresse des DNS-Servers. Öffne dazu beide Geräteeinstellungen.',why:'Ein Client muss wissen, welchen DNS-Server er befragt.',actions:[...select(client,'Client-Einstellungen öffnen'),...select(server,'DNS-Server auswählen')]},
      start,
      {title:'A-Eintrag hinzufügen',text:'Öffne den DNS-Server. Unter Adressen (A) trägst du lab.schule.test und 10.0.0.2 ein. Klicke Hinzufügen; falls der Server nicht läuft, starte ihn.',why:'Ein A-Eintrag verknüpft einen Domainnamen mit einer IPv4-Adresse.',actions:open(server,'dnsServer','DNS-Server öffnen')},
      {title:'Namensauflösung prüfen',text:'Öffne die Befehlszeile auf dem Web-Server. Führe host lab.schule.test aus. Erwartet wird 10.0.0.2.',why:'DNS-Auflösung ist unabhängig davon, ob unter der zurückgegebenen Adresse ein Webserver erreichbar ist.',done:output('host lab.schule.test').includes('10.0.0.2'),actions:open(client,'commandPrompt','Befehlszeile öffnen')},
      {title:'DNS-Pakete erkennen',text:'Suche im Paketmitschnitt nach DNS. Vergleiche Anfrage und Antwort sowie die Transport- und Internetschicht.',why:'Kleine DNS-Anfragen nutzen meist UDP-Port 53; DNS kann auch TCP verwenden.',actions:capture('DNS')},
    ]; break;
    case 'http': tasks = [
      {title:'HTML-Startseite gestalten',text:'Wähle Server und öffne unter Netzwerkdienste den HTML-Editor. Ergänze den Text Hallo Network Lab in index.html. Klicke HTML übernehmen.',why:'Ein Webserver stellt Dateien bereit, die der Browser anfragt und darstellt.',done:!!server && (fileText(doc,server.id,'/webserver/index.html')?.toString()??'').includes('Hallo Network Lab'),actions:select(server,'Server auswählen')},
      start,
      {title:'Eigene Webseite abrufen',text:'Öffne den Webbrowser auf Browser und gib 192.168.0.20 ein. Deine geänderte Seite muss angezeigt werden.',why:'Die Seite wird vom virtuellen Server über das simulierte TCP/IP-Netz übertragen.',done:pageLoaded && browser?.page.kind==='html' && browser.page.html.includes('Hallo Network Lab'),actions:open(client,'webBrowser','Webbrowser öffnen')},
      {title:'HTTP untersuchen',text:'Suche im Mitschnitt die HTTP-Anfrage und Antwort. Welche Rolle haben TCP und IP?',why:'Die HTTP-Methode GET fordert eine Ressource an. Der Server antwortet mit einem Status und Inhalt.',actions:capture('HTTP')},
    ]; break;
    case 'p2p': tasks = [
      start,
      {title:'Peer beitreten',text:'Auf Rechner 2 ist die virtuelle Datei lab-notiz.txt vorbereitet. Öffne Gnutella auf Rechner 1 und tritt dem Peer 141.99.50.182 bei.',why:'Ein Peer kennt andere Teilnehmer und kann mit ihnen Dateien austauschen.',done:gnutella?.peers.includes('141.99.50.182')??false,actions:open(client,'gnutella','Gnutella öffnen')},
      {title:'Datei suchen',text:'Wechsle in den Tab Suche, gib lab-notiz ein und klicke Suchen.',why:'Die Suchanfrage wird über das Peer-to-Peer-Netz verbreitet.',done:gnutella?.results.some(row=>row[1]==='lab-notiz.txt')??false,actions:open(client,'gnutella','Gnutella öffnen')},
      {title:'Datei herunterladen',text:'Wähle lab-notiz.txt in der Ergebnisliste, klicke Herunterladen und überprüfe den Tab Dateien.',why:'Die Datei wird tatsächlich über das virtuelle Netzwerk übertragen.',done:gnutella?.files.some(row=>row[0]==='lab-notiz.txt')??false,actions:open(client,'gnutella','Gnutella öffnen')},
    ]; break;
    case 'share': tasks = [
      {title:'Benutzerrechte prüfen',text:'Wähle Server und öffne unter Webserver den zentralen Dateidienst. Die vorbereiteten Konten gast / lesen (reader) und team / schreiben (editor) haben unterschiedliche Rechte.',why:'Die gemeinsame Datei liegt zentral auf dem Server, ausserhalb des öffentlichen Webverzeichnisses.',actions:select(server,'Server auswählen')},
      start,
      {title:'Als Gast lesen',text:'Öffne den Browser und besuche 192.168.77.20/networklab-share.html. Melde dich mit gast / lesen an und klicke Lesen.',why:'Leserechte erlauben den Zugriff auf den vorhandenen Inhalt.',done:shareResult.includes('<h2>Datei gelesen</h2>'),actions:open(client,'webBrowser','Webbrowser öffnen')},
      {title:'Schreibzugriff verweigern',text:'Versuche mit gast / lesen die Datei zu überschreiben. Der Server muss den Schreibzugriff verweigern.',why:'Die Zugriffsprüfung erfolgt auf dem Server, nicht bloss durch deaktivierte Schaltflächen.',done:shareResult.includes('<h2>Zugriff verweigert</h2>')},
      {title:'Mit Schreibrechten ändern',text:'Verwende team / schreiben, gib eine neue Notiz ein und klicke Schreiben.',why:'Ein Editor kann die zentrale Datei verändern. Andere Clients können den neuen Inhalt lesen.',done:shareResult.includes('<h2>Datei gespeichert</h2>')},
    ]; break;
    case 'privacy': tasks = [
      {title:'Isoliertes Sicherheitslabor',text:'Drei virtuelle Rechner sind über einen Switch verbunden. Der Beobachter ist zunächst nicht am HTTP-Verkehr beteiligt. Dieses Experiment bleibt vollständig in diesem Browser-Netz.',why:'ARP ordnet IPv4-Adressen den MAC-Adressen im lokalen Netz zu.'},
      start,
      {title:'Normalen HTTP-Aufruf beobachten',text:'Öffne den virtuellen Browser und rufe 192.168.77.20 auf. Vergleiche den Verkehr vor der Manipulation.',why:'HTTP ohne TLS verschlüsselt die Inhalte nicht.',done:pageLoaded,actions:open(client,'webBrowser','Webbrowser öffnen')},
      {title:'ARP-Manipulation im Labor einschalten',text:'Aktiviere das vorbereitete Szenario und lade die Seite erneut. Öffne anschliessend den Mitschnitt des Beobachters.',why:'Falsche ARP-Zuordnungen verändern den virtuellen Ethernet-Pfad; der Beobachter leitet die Frames weiter.',done:intercepted,actions:[...(client?[{label:'Labor-Manipulation aktivieren',run:()=>{setRelayBaseline(new Map(observerPorts.map(port=>[port, simulation.traces.get(port)?.at(-1)?.number ?? 0])));simulation.act(client.id,'webBrowser','classroomInterception',{enabled:true});}}]:[]),...open(client,'webBrowser','Webbrowser öffnen'),...(observer && observerPorts[0]?[{label:'Mitschnitt des Beobachters',run:()=>onCapture(observer.id,observerPorts[0]!)}]:[])]},
      {title:'Normalen Pfad wiederherstellen',text:'Beende die Manipulation, damit die Endgeräte ihre ARP-Zuordnungen neu lernen. Lade die Seite erneut und diskutiere Schutzmassnahmen. Überprüfe den normalen Pfad selbst.',why:'Authentifiziertes TLS schützt den Inhalt vor einem MITM. Das Labor simuliert keine TLS-Verbindung.',...(restored ? {} : {done:false}),actions:client?[{label:'Manipulation beenden',run:()=>{simulation.act(client.id,'webBrowser','classroomInterception',{enabled:false});setRestored(true);}}]:[]},
    ]; break;
    case 'firewall': tasks = [
      start,
      {title:'HTTP erlauben, ICMP blockieren',text:'Öffne die Firewall des Web-Servers. Aktiviere sie, füge TCP-Port 80 als zulässige Regel hinzu und deaktiviere ICMP (Ping etc.).',why:'Dienste werden gezielt nach Protokoll und Port freigegeben.',done:!!firewall?.active && !firewall.icmpAllowed && firewall.rules.some(rule=>rule.protocol==='tcp'&&rule.port===80),actions:open(server,'firewall','Firewall öffnen')},
      {title:'Webseite weiterhin erreichen',text:'Öffne den Webbrowser von Rechner 1 und besuche 141.99.50.231.',why:'Die Firewall soll HTTP nicht blockieren.',done:pageLoaded && !!browser?.address.includes('141.99.50.231'),actions:open(client,'webBrowser','Webbrowser öffnen')},
      {title:'Blockierten Ping prüfen',text:'Öffne die Befehlszeile auf Rechner 1 und führe ping 141.99.50.231 aus. Vergleiche anschliessend mit dem Firewall-Log.',why:'Die Firewall unterscheidet ICMP von HTTP. Ein fehlgeschlagener Ping ist kein Beweis, dass der Rechner ausgeschaltet ist.',done:/0 Paket\(e\) empfangen/.test(output('ping 141.99.50.231')),actions:[...open(client,'commandPrompt','Befehlszeile öffnen'),...open(server,'firewall','Firewall-Log öffnen')]},
    ]; break;
  }
  const task = tasks[index];
  const quiz = QUIZZES[lesson];
  const info = LESSONS.find(item=>item.id===lesson)!;
  const finished = index===tasks.length && answer===quiz.correct;
  return <section className="kst-tutorial kst-advanced-tutorial card" aria-label="Geführtes Tutorial" data-lesson={lesson} data-lesson-step={index+1}>
    <div className="d-flex align-items-center gap-2 flex-wrap"><span className="badge text-bg-primary">{index+1} / {tasks.length+1}</span><strong>{info.title}</strong><button type="button" className="btn-close ms-auto" aria-label="Tutorial beenden" onClick={onClose}/></div>
    <div className="progress" role="progressbar" aria-label="Tutorial-Fortschritt" aria-valuenow={index+1} aria-valuemin={0} aria-valuemax={tasks.length+1}><div className="progress-bar" style={{width:((index+1)/(tasks.length+1)*100)+'%'}}/></div>
    {task ? <>
      <div className="kst-tutorial-copy"><strong>{task.title}</strong><span>{task.text}</span><small>{task.why}</small></div>
      <div className="d-flex flex-wrap align-items-center gap-2">
        {task.actions?.map(action=><button key={action.label} type="button" className="btn btn-sm btn-outline-primary" onClick={action.run}>{action.label}</button>)}
        <button type="button" className="btn btn-sm btn-secondary" disabled={!index} onClick={()=>setIndex(value=>value-1)}>Zurück</button>
        <button type="button" className="btn btn-sm btn-primary" disabled={task.done===false} onClick={()=>setIndex(value=>value+1)}>{task.done===undefined?'Beobachtung abgeschlossen':'Weiter'}</button>
        <small role="status" className="text-body-secondary">{task.done===false?'Warte auf das tatsächliche Simulationsergebnis.':task.done===true?'Ergebnis überprüft.':'Beobachtung selbst überprüfen.'}</small>
      </div>
    </> : <>
      <strong>{quiz.question}</strong>
      <div className="d-flex flex-wrap gap-2">{quiz.answers.map((choice,i)=><button key={choice} type="button" className={'btn btn-sm '+(answer===i?(i===quiz.correct?'btn-success':'btn-outline-danger'):'btn-outline-secondary')} onClick={()=>setAnswer(i)}>{choice}</button>)}</div>
      {answer!==null && <small role="status">{finished?quiz.explanation:'Noch nicht richtig. Versuche es erneut.'}</small>}
      <div className="d-flex gap-2"><button type="button" className="btn btn-sm btn-secondary" onClick={()=>{setIndex(tasks.length-1);setAnswer(null);}}>Zurück</button><button type="button" className="btn btn-sm btn-success" disabled={!finished} onClick={onClose}>Tutorial abschliessen</button></div>
    </>}
  </section>;
}
