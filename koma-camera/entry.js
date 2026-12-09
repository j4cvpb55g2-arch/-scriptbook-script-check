export { mountNameOverlays } from './name-overlays.js';
import { openInlineShot } from './name-overlays.js';

export async function openKomaFromPage({ readImage, overlayContext, ...context }) {
  let image;
  let readFailed = false;
  try {
    image = await readImage();
  } catch {
    readFailed = true;
  }
  if (!context.isCurrent()) return;

  let selection;
  if (image || readFailed) {
    const { selectPanel } = await import('./panel-picker.js');
    if (!context.isCurrent()) return;
    selection = await selectPanel({ image, readFailed, ...context });
    if (selection === null || !context.isCurrent()) return;
  }

  if (selection?.frame && image && overlayContext) {
    return openInlineShot(overlayContext, { ...context, ...selection });
  }
  const { openKomaCamera } = await import('./index.js');
  if (context.isCurrent()) await openKomaCamera({ ...context, selection });
}
