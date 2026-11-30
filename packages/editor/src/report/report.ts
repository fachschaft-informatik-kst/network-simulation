// FILIUS' report (ReportGenerator, measured with tools/java-oracle's
// ReportRun), laid out as Java lays it out: the title (Java's word and the
// project's name), the project's name small below it; „1. Übersicht“ with the
// exported image; on a new page „2. Komponenten“ with each device that has
// cards — its base configuration, its cards, a computer's programs, a DNS
// server's records, its forwarding table, a home router's port forwarding —;
// on a new page „3. Datenaustausch“ with each card that saw frames, its rows
// as the data exchange window has them with addresses (Lauscher.getDaten
// with inheritAddress). Fonts, sizes and colours are Java's.
//
// Not adopted from Java: "true" and "false" for DHCP — Java's own „Ja“ and
// „Nein“ (main_dlg_YES, main_dlg_NO) instead. The programs are in the order
// they were installed and the cards in the order of the devices (Java's are
// in the order of a hash table). Below the title the project's name, not a
// path, which no browser knows.

import type { ReportDevice } from '@mdg-filius/doc';
import { ReportWriter, type ReportFonts, type ReportOp, type Rgb, type TableCell, type TextStyle } from './reportWriter.js';

const BLACK: Rgb = [0, 0, 0];
/** BaseColor.DARK_GRAY. */
const DARK_GRAY: Rgb = [64, 64, 64];
const TITLE_COLOR: Rgb = [30, 50, 120];
const TRAFFIC_HEADER: Rgb = [230, 240, 255];
const TRAFFIC_STRIPE: Rgb = [240, 240, 240];

export const SMALL_FONT: TextStyle = { font: 'Helvetica', size: 8, color: BLACK };
export const SMALL_BOLD_FONT: TextStyle = { font: 'Helvetica-Bold', size: 8, color: BLACK };
export const BOLD_FONT: TextStyle = { font: 'Helvetica-Bold', size: 10, color: BLACK };
export const DEFAULT_FONT: TextStyle = { font: 'Helvetica', size: 10, color: BLACK };
export const TITLE_FONT: TextStyle = { font: 'Helvetica-Bold', size: 18, color: TITLE_COLOR };
/** A section's heading: 16 less twice its depth. */
export const sectionFont = (level: 1 | 2 | 3): TextStyle => ({ font: 'Helvetica-Bold', size: 16 - 2 * level, color: DARK_GRAY });

/** The columns of the data exchange (Lauscher's), fixed. */
export const TRAFFIC_WIDTHS = [20, 60, 80, 80, 40, 50, 180] as const;

export interface ReportInput {
  /** The project's name, its file's. */
  readonly projectName?: string;
  /** The exported image's size in pixels. */
  readonly image: { readonly width: number; readonly height: number };
  readonly devices: readonly ReportDevice[];
  /** The cards that saw frames: the heading („name - address“) and the rows' cells. */
  readonly traffic: readonly { readonly title: string; readonly header: readonly string[]; readonly rows: readonly (readonly string[])[] }[];
  /** The editor's words. */
  readonly t: (key: string) => string;
}

/** The report's title: Java's word and, with a name, the name without its extension. */
export function reportTitle(t: (key: string) => string, projectName: string | undefined): string {
  const name = projectName?.trim() ?? '';
  if (name === '') return t('report.title');
  const dot = name.lastIndexOf('.');
  return `${t('report.title')}: ${dot >= 0 ? name.slice(0, dot) : name}`;
}

/** The report's pages, as Java's ReportGenerator adds to its document. */
export function reportPages(input: ReportInput, fonts: ReportFonts): ReportOp[][] {
  const { t } = input;
  const writer = new ReportWriter(fonts);
  const numbers = { first: 0, second: 0 };
  // Section.constructTitle: the first level numbered "1. ", the second "1.2. ", the third not.
  const section = (title: string, level: 1 | 2 | 3) => {
    let number = '';
    if (level === 1) {
      numbers.first += 1;
      numbers.second = 0;
      number = `${numbers.first}. `;
    } else if (level === 2) {
      numbers.second += 1;
      number = `${numbers.first}.${numbers.second}. `;
    }
    const style = sectionFont(level);
    writer.paragraph(
      number === ''
        ? [{ text: title, style }]
        : [
            { text: number, style },
            { text: title, style },
          ],
    );
  };
  const header = (text: string): TableCell => ({ text, style: BOLD_FONT });
  const cell = (text: string): TableCell => ({ text, style: DEFAULT_FONT });

  writer.paragraph([{ text: reportTitle(t, input.projectName), style: TITLE_FONT }], 'center');
  const name = input.projectName?.trim() ?? '';
  if (name !== '') writer.chunk(name, SMALL_FONT);
  writer.newline();

  section(t('report.overview'), 1);
  writer.image(input.image);
  writer.nextPage();

  section(t('report.components'), 1);
  for (const device of input.devices) {
    section(device.label, 2);
    section(t('report.baseConfig'), 3);
    const base = [
      [header(t('sheet.defaultGateway')), cell(device.gateway)],
      [header(t('sheet.dnsServer')), cell(device.dnsServer)],
    ];
    if (device.dhcpClient !== undefined) base.push([header(t('sheet.dhcpClient')), cell(t(device.dhcpClient ? 'report.yes' : 'report.no'))]);
    writer.table({ widths: [180, 360], align: 'left', rows: base });
    writer.newline();

    section(t('report.nics'), 3);
    writer.table({
      widths: [180, 180, 180],
      align: 'left',
      rows: [
        [header(t('sheet.macAddress')), header(t('sheet.ipAddress')), header(t('sheet.subnetMask'))],
        ...device.cards.map((card) => [cell(card.macAddress), cell(card.ipAddress), cell(card.subnetMask)]),
      ],
    });
    writer.newline();

    if (device.programs !== undefined) {
      section(t('report.apps'), 3);
      writer.chunk(`${t('installation.installed')} `, BOLD_FONT);
      writer.chunk(device.programs.length === 0 ? '-' : device.programs.map((program) => t(`program.${program}`)).join(', '), DEFAULT_FONT);
      writer.newline();
      writer.newline();
    }

    if (device.dnsRecords !== undefined) {
      section(t('report.dnsRecords'), 3);
      writer.table({
        widths: [180, 60, 260],
        align: 'left',
        rows: [
          [header(t('report.domain')), header(t('report.type')), header(t('report.data'))],
          ...device.dnsRecords.map((record) => [cell(record.domainName), cell(record.type), cell(record.rdata)]),
        ],
      });
      writer.newline();
    }

    section(t('report.routingTable'), 3);
    writer.table({
      widths: [180, 180, 180, 180],
      align: 'left',
      rows: [
        [header(t('route.destinationNetwork')), header(t('route.subnetMask')), header(t('route.gateway')), header(t('route.interfaceIPAddress'))],
        ...device.routes.map((route) => [cell(route.destinationNetwork), cell(route.subnetMask), cell(route.nextHop), cell(route.interfaceIPAddress)]),
      ],
    });
    writer.newline();

    if (device.portForwarding !== undefined && device.portForwarding.length > 0) {
      section(t('sheet.portForwarding'), 3);
      writer.table({
        widths: [180, 180, 180, 180],
        align: 'left',
        rows: [
          [header(t('forwarding.protocolValue')), header(t('forwarding.publicPortValue')), header(t('forwarding.lanIPAddress')), header(t('forwarding.lanPortValue'))],
          ...device.portForwarding.map((row) => row.map(cell)),
        ],
      });
      writer.newline();
    }
  }
  writer.nextPage();

  if (input.traffic.length > 0) section(t('report.traffic'), 1);
  for (const card of input.traffic) {
    section(card.title, 2);
    writer.table({
      widths: TRAFFIC_WIDTHS,
      fixed: true,
      align: 'center',
      rows: [
        card.header.map((text) => ({ text, style: SMALL_BOLD_FONT, background: TRAFFIC_HEADER })),
        ...card.rows.map((row, index) => row.map((text): TableCell => (index % 2 === 1 ? { text, style: SMALL_FONT, background: TRAFFIC_STRIPE } : { text, style: SMALL_FONT }))),
      ],
    });
    writer.newline();
  }
  return writer.finish();
}
