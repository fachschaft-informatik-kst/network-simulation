// What the browser window shows of a page (BrowserPage), as a document for a
// sandboxed frame (plan §7.3): the page's HTML as it came, without what
// could reach beyond the frame — scripts, a refresh, a base, other
// documents —, under a policy that loads nothing but the images that came
// (as data) and sends no form; the error pages as Java's browser writes
// them, in the person's language. Java's start page (its logo) is not a
// document: the panel shows it itself.

import { htmlTitle, type BrowserImage, type BrowserPage } from '@mdg-filius/protocol';
import { httpStatusText } from '@mdg-filius/core';
import type { Translate } from '../i18n/i18n.js';

/** Loads nothing but images given as data, runs no script (the frame's sandbox too), sends no form (the panel takes it). */
export const PAGE_POLICY = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; form-action 'none'";

/** Elements that would load, run or lead somewhere by themselves. */
const REMOVED = 'script, noscript, base, link, iframe, frame, frameset, object, embed, applet, meta[http-equiv]';

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const dataUrl = (image: BrowserImage) => `data:${image.contentType};base64,${image.data}`;

/** The texts of an error page: Java's sw_webbrowser_msg1, its template tmpl/http_fehler. */
function errorTexts(page: Extract<BrowserPage, { kind: 'unreachable' | 'error' }>, t: Translate) {
  if (page.kind === 'unreachable') return { title: t('browser.unreachableTitle'), heading: t('browser.unreachable'), text: undefined };
  const values = { code: page.statusCode, message: httpStatusText(page.statusCode) };
  return { title: t('browser.errorTitle', values), heading: values.message, text: t('browser.errorText', values) };
}

/** The window's title for the page shown, where it has one: an HTML page's (as it reads), an error page's. */
export function pageTitle(page: BrowserPage, t: Translate): string | undefined {
  if (page.kind === 'unreachable' || page.kind === 'error') return errorTexts(page, t).title;
  if (page.kind !== 'html') return undefined;
  const title = htmlTitle(page.html);
  if (title === undefined) return undefined;
  const text = new DOMParser().parseFromString(`<title>${title}</title>`, 'text/html').title;
  return text === '' ? undefined : text;
}

/** The document the frame shows; undefined for the start page. */
export function pageDocument(page: BrowserPage, t: Translate): string | undefined {
  const policy = `<meta http-equiv="Content-Security-Policy" content="${PAGE_POLICY}">`;
  switch (page.kind) {
    case 'start':
      return undefined;
    case 'unreachable':
    case 'error': {
      const { title, heading, text } = errorTexts(page, t);
      return `<html><head>${policy}<title>${escape(title)}</title></head><body><h1>${escape(heading)}</h1>${text === undefined ? '' : `<p> ${escape(text)} </p>`}</body></html>`;
    }
    case 'text':
      return `<html><head>${policy}</head><body><pre style="white-space:pre-wrap">${escape(page.text)}</pre></body></html>`;
    case 'image':
      return `<html><head>${policy}</head><body style="margin:0"><img src="${dataUrl(page.image)}" alt=""></body></html>`;
    case 'html': {
      const document = new DOMParser().parseFromString(page.html, 'text/html');
      for (const element of document.querySelectorAll(REMOVED)) element.remove();
      for (const element of document.querySelectorAll('*')) {
        for (const attribute of [...element.attributes]) if (/^on/i.test(attribute.name)) element.removeAttribute(attribute.name);
      }
      for (const image of document.querySelectorAll('img')) {
        const came = page.images[image.getAttribute('src') ?? ''];
        image.removeAttribute('srcset');
        // An image that did not come shows as missing, as in Java (its alt text).
        if (came === undefined) image.removeAttribute('src');
        else image.setAttribute('src', dataUrl(came));
      }
      document.head.insertAdjacentHTML('afterbegin', policy);
      return document.documentElement.outerHTML;
    }
  }
}
