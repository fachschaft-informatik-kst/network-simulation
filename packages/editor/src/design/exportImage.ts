// The image „Exportieren“ makes, in the browser: Java's icons loaded, a
// canvas as large as the image, painted (canvas/networkImage.ts), a PNG.

import type { TopologyView } from '@mdg-filius/doc';
import { ICON_URLS } from '../canvas/icons.js';
import type { IconName } from '../canvas/layout.js';
import { measureNetworkImage, paintNetworkImage } from '../canvas/networkImage.js';

async function loadIcons(): Promise<Record<IconName, HTMLImageElement>> {
  const loaded = await Promise.all(
    Object.entries(ICON_URLS).map(async ([name, url]) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      return [name, image] as const;
    }),
  );
  return Object.fromEntries(loaded) as Record<IconName, HTMLImageElement>;
}

/** The network and its documentation as a PNG, with the footer's words. */
export async function networkImage(view: TopologyView, footerText: string): Promise<Blob> {
  const icons = await loadIcons();
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('no 2D context');
  const { layout } = measureNetworkImage(context, view, footerText);
  // Setting the size starts the context afresh: the painting measures again.
  canvas.width = Math.ceil(layout.image.width);
  canvas.height = Math.ceil(layout.image.height);
  paintNetworkImage(context, view, icons, footerText);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob === null ? reject(new Error('no image')) : resolve(blob)), 'image/png'));
}
