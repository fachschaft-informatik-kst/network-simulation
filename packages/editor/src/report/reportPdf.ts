// The report as a PDF file, with pdf-lib: the pages report.ts lays out drawn
// in the PDF's own Helvetica (as iText's report has it, without embedding a
// font), the exported image on the first. Widths are measured character by
// character, without kerning, as iText measures and as pdf-lib draws (its
// widthOfTextAtSize kerns). A character Helvetica cannot write (it writes
// Windows-1252) is written "?".

import { PDFDocument, rgb, StandardFonts, type PDFFont } from 'pdf-lib';
import { reportPages, reportTitle, type ReportInput } from './report.js';
import type { ReportFont, ReportFonts, ReportOp } from './reportWriter.js';

/** ReportGenerator.initDocument's creator. */
export const REPORT_CREATOR = 'Filius (www.lernsoftware-filius.de)';

/** The fonts' measures and what they can write. */
export function pdfFonts(fonts: Readonly<Record<ReportFont, PDFFont>>): ReportFonts {
  const writable = new Set(fonts.Helvetica.getCharacterSet());
  const widths = new Map<string, number>();
  const width = (character: string, font: ReportFont) => {
    const key = `${font}\u0000${character}`;
    let known = widths.get(key);
    if (known === undefined) {
      known = fonts[font].widthOfTextAtSize(character, 1000);
      widths.set(key, known);
    }
    return known;
  };
  return {
    width: (text, font, size) => {
      let sum = 0;
      for (const character of text) sum += width(character, font);
      return (sum * size) / 1000;
    },
    clean: (text) => [...text.replaceAll('\t', ' ')].map((character) => (writable.has(character.codePointAt(0)!) ? character : '?')).join(''),
  };
}

/** The report as a PDF: its pages, the image (a PNG) on the first, Java's title and creator. */
export async function reportPdf(input: ReportInput & { readonly png: Uint8Array }, date: Date = new Date()): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const fonts: Record<ReportFont, PDFFont> = {
    Helvetica: await pdf.embedFont(StandardFonts.Helvetica),
    'Helvetica-Bold': await pdf.embedFont(StandardFonts.HelveticaBold),
  };
  const image = await pdf.embedPng(input.png);
  const pages = reportPages({ ...input, image: { width: image.width, height: image.height } }, pdfFonts(fonts));
  pdf.setTitle(reportTitle(input.t, input.projectName));
  pdf.setCreator(REPORT_CREATOR);
  pdf.setCreationDate(date);
  pdf.setModificationDate(date);
  const color = ([red, green, blue]: readonly number[]) => rgb(red! / 255, green! / 255, blue! / 255);
  for (const ops of pages) {
    const page = pdf.addPage([595, 842]);
    for (const op of ops as readonly ReportOp[]) {
      if (op.kind === 'text') page.drawText(op.text, { x: op.x, y: op.y, size: op.size, font: fonts[op.font], color: color(op.color) });
      else if (op.kind === 'rect') page.drawRectangle({ x: op.x, y: op.y, width: op.width, height: op.height, color: color(op.color) });
      else page.drawImage(image, { x: op.x, y: op.y, width: op.width, height: op.height });
    }
  }
  return pdf.save();
}
