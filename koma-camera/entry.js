import { commitEditedOverlay, commitNameOverlay, getOverlayTarget, mountNameOverlays as mount } from './name-overlays.js';
import { readShot } from './shot-state.js';

export function mountNameOverlays(context) {
  mount(context, openOverlayEditor);
}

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

  const saveModel = selection?.frame && image && overlayContext ? (blob, snapshot, stillCurrent) =>
    commitNameOverlay(overlayContext, {
      image, blob, snapshot, stillCurrent, pageId: context.pageId, panel: selection.panel, frame: selection.frame,
    }) : undefined;
  const { openKomaCamera } = await import('./index.js');
  if (context.isCurrent()) await openKomaCamera({ ...context, selection, saveModel });
}

async function openOverlayEditor(context, record, { trigger, beforeShow }) {
  const target = await getOverlayTarget(context, record);
  if (!target) return false;

  const snapshot = readShot(record.snapshot);
  let ratio = snapshot?.ratio;
  if (!ratio) {
    const { panelRatio } = await import('./panel-frames.js');
    ratio = panelRatio({ left: 0, top: 0, right: target.width, bottom: target.height }).ratio;
  }
  if (!target.isCurrent()) return false;

  const { openKomaCamera } = await import('./index.js');
  return openKomaCamera({
    pageId: record.pageId,
    pageNumber: context.getPageNumber(),
    trigger,
    isCurrent: target.isCurrent,
    selection: { panel: record.panel, ratio },
    resume: { snapshot, beforeShow },
    saveModel: (blob, settings, stillCurrent) => commitEditedOverlay(context, record, blob, settings, stillCurrent),
  });
}
