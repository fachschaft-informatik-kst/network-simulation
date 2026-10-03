// The programs of a computer's desktop, after Java's list of them
// (config/Desktop_<language>.txt: name, class, window, icon), which also sets
// their order there — each language's own (the English list is alphabetical,
// the German one is not). The DHCP server has no window on the desktop; it is
// set up in the device sheet, as in Java.

import type { InstallableProgram } from '@mdg-filius/core';
import type { Language } from '../i18n/i18n.js';
import browser from '../assets/desktop/icon_browser.png';
import simpleClient from '../assets/desktop/icon_clientbaustein.png';
import dns from '../assets/desktop/icon_dns.png';
import emailClient from '../assets/desktop/icon_emailprogramm.png';
import emailServer from '../assets/desktop/icon_emailserver.png';
import fileExplorer from '../assets/desktop/icon_filebrowser.png';
import firewall from '../assets/desktop/icon_firewall.png';
import imageViewer from '../assets/desktop/icon_imageviewer.png';
import gnutella from '../assets/desktop/icon_peertopeer.png';
import echoServer from '../assets/desktop/icon_serverbaustein.png';
import installation from '../assets/desktop/icon_softwareinstallation.png';
import terminal from '../assets/desktop/icon_terminal.png';
import textEditor from '../assets/desktop/icon_texteditor.png';
import webServer from '../assets/desktop/icon_webserver.png';

export type DesktopProgram = Exclude<InstallableProgram, 'dhcpServer'>;

/** Each program's class in Java and its icon (gfx/desktop). */
export const JAVA_PROGRAMS: Readonly<Record<DesktopProgram, { readonly javaClass: string; readonly icon: string; readonly iconFile: string }>> = {
  commandPrompt: { javaClass: 'filius.software.lokal.Terminal', icon: terminal, iconFile: 'icon_terminal.png' },
  imageViewer: { javaClass: 'filius.software.lokal.ImageViewer', icon: imageViewer, iconFile: 'icon_imageviewer.png' },
  fileExplorer: { javaClass: 'filius.software.lokal.FileExplorer', icon: fileExplorer, iconFile: 'icon_filebrowser.png' },
  dnsServer: { javaClass: 'filius.software.dns.DNSServer', icon: dns, iconFile: 'icon_dns.png' },
  emailClient: { javaClass: 'filius.software.email.EmailAnwendung', icon: emailClient, iconFile: 'icon_emailprogramm.png' },
  emailServer: { javaClass: 'filius.software.email.EmailServer', icon: emailServer, iconFile: 'icon_emailserver.png' },
  echoServer: { javaClass: 'filius.software.clientserver.ServerBaustein', icon: echoServer, iconFile: 'icon_serverbaustein.png' },
  simpleClient: { javaClass: 'filius.software.clientserver.ClientBaustein', icon: simpleClient, iconFile: 'icon_clientbaustein.png' },
  firewall: { javaClass: 'filius.software.firewall.Firewall', icon: firewall, iconFile: 'icon_firewall.png' },
  gnutella: { javaClass: 'filius.software.dateiaustausch.PeerToPeerAnwendung', icon: gnutella, iconFile: 'icon_peertopeer.png' },
  textEditor: { javaClass: 'filius.software.lokal.TextEditor', icon: textEditor, iconFile: 'icon_texteditor.png' },
  webServer: { javaClass: 'filius.software.www.WebServer', icon: webServer, iconFile: 'icon_webserver.png' },
  webBrowser: { javaClass: 'filius.software.www.WebBrowser', icon: browser, iconFile: 'icon_browser.png' },
};

/** The software installation's icon, always first on the desktop (GUIDesktopPanel.initInstaller). */
export const INSTALLATION_ICON = installation;

/** The order of Java's list in each language. */
export const DESKTOP_ORDER: Readonly<Record<Language, readonly DesktopProgram[]>> = {
  de: ['commandPrompt', 'imageViewer', 'fileExplorer', 'dnsServer', 'emailClient', 'emailServer', 'echoServer', 'simpleClient', 'firewall', 'gnutella', 'textEditor', 'webServer', 'webBrowser'],
  en: ['commandPrompt', 'dnsServer', 'echoServer', 'emailServer', 'emailClient', 'fileExplorer', 'firewall', 'simpleClient', 'gnutella', 'imageViewer', 'textEditor', 'webBrowser', 'webServer'],
};

/** A computer's programs as its desktop shows them, in the language's order. */
export function desktopPrograms(installed: readonly InstallableProgram[], language: Language): DesktopProgram[] {
  const have = new Set(installed);
  return DESKTOP_ORDER[language].filter((program) => have.has(program));
}
