// SPDX-License-Identifier: GPL-3.0-only
// Original, self-contained vector artwork. No external requests or fonts.
// The original FILIUS dimensions and interaction geometry remain unchanged.
import type { IconName } from '../canvas/layout.js';
import type { DesktopProgram } from '../desktop/programs.js';

const artwork = {
  server: '<rect x="7" y="4" width="34" height="16" rx="3"/><rect x="7" y="27" width="34" height="16" rx="3"/><path d="M13 12h1m-1 23h1m7-23h13m-13 23h13"/>',
  laptop: '<rect x="8" y="8" width="32" height="24" rx="3"/><path d="m8 32-5 8h42l-5-8M20 36h8"/>',
  switch: '<rect x="3" y="12" width="42" height="24" rx="5"/><path d="M9 20h5v7H9zm10 0h5v7h-5zm10 0h5v7h-5zm10 0h1v7h-1M9 31h5m5 0h5m5 0h5"/>',
  router: '<circle cx="24" cy="24" r="19"/><path d="M13 19h22l-5-5m5 5-5 5M35 29H13l5-5m-5 5 5 5"/>',
  gateway: '<rect x="5" y="22" width="38" height="19" rx="5"/><path d="M12 22V12m24 10V12M16 13a12 12 0 0 1 16 0m-12 4a6 6 0 0 1 8 0M12 32h2m7 0h2m7 0h2"/>',
  modem: '<rect x="6" y="10" width="36" height="28" rx="5"/><path d="M12 24h24m-24 7h4m5 0h4m5 0h4M19 10V5m10 5V5"/>',
  cloud: '<path d="M12 36a9 9 0 0 1-2-18 14 14 0 0 1 27-2 10 10 0 0 1-1 20Z"/>',
  cable: '<path d="M11 6v9m-4 0h8v7a4 4 0 0 1-4 4v7a8 8 0 0 0 16 0V15a4 4 0 0 1 4-4h6m0-4v8m0-8h7v8h-7"/>',
  terminal: '<rect x="4" y="8" width="40" height="32" rx="5"/><path d="m11 17 8 7-8 7m13 0h12"/>',
  browser: '<circle cx="24" cy="24" r="19"/><ellipse cx="24" cy="24" rx="8" ry="19"/><path d="M5 24h38M9 15h30M9 33h30"/>',
  folder: '<path d="M4 14V9h15l5 6h20v24H4z"/>',
  mail: '<rect x="4" y="10" width="40" height="28" rx="4"/><path d="m5 12 19 15 19-15"/>',
  shield: '<path d="m24 4 17 7v14c0 8-8 15-17 19C15 40 7 33 7 25V11zM15 24l6 6 12-12"/>',
  file: '<path d="M11 4h18l9 9v31H11zM29 4v10h9M17 22h15m-15 7h15m-15 7h10"/>',
  image: '<rect x="4" y="8" width="40" height="32" rx="4"/><circle cx="15" cy="18" r="4"/><path d="m5 35 13-13 8 8 6-6 11 11"/>',
  peers: '<circle cx="24" cy="8" r="5"/><circle cx="9" cy="35" r="5"/><circle cx="39" cy="35" r="5"/><path d="m21 12-9 18m15-18 9 18M14 35h20"/>',
  package: '<path d="m24 4 18 10v20L24 44 6 34V14zM6 14l18 10 18-10M24 24v20M15 9l18 10"/>',
  dns: '<rect x="6" y="5" width="36" height="12" rx="3"/><path d="M12 11h2m7 0h14M24 17v8M10 33v-8h28v8"/><rect x="4" y="33" width="12" height="10" rx="2"/><rect x="32" y="33" width="12" height="10" rx="2"/>',
} as const;
type Art = keyof typeof artwork;
function url(name: Art, color = '#1d4ed8'): string {
  return 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="2" y="2" width="60" height="60" rx="13" fill="#eff6ff" stroke="#bfdbfe"/><g transform="translate(8 8)" stroke="' + color + '" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" fill="none">' + artwork[name] + '</g></svg>');
}
export const BRAND_HARDWARE: Readonly<Record<IconName, string>> = {
  server: url('server'), laptop: url('laptop'), switch: url('switch', '#0f766e'),
  cloud: url('cloud'), router: url('router', '#0f766e'), gateway: url('gateway', '#0f766e'), modem: url('modem'),
};
export const BRAND_CABLE = url('cable', '#0f766e');
export const BRAND_INSTALLATION = url('package');
export const BRAND_PROGRAM: Readonly<Record<DesktopProgram, string>> = {
  commandPrompt: url('terminal'), imageViewer: url('image'), fileExplorer: url('folder'),
  dnsServer: url('dns'), emailClient: url('mail'), emailServer: url('mail', '#0f766e'),
  echoServer: url('server', '#0f766e'), simpleClient: url('terminal'), firewall: url('shield', '#0f766e'),
  gnutella: url('peers'), textEditor: url('file'), webServer: url('server'), webBrowser: url('browser'),
};
