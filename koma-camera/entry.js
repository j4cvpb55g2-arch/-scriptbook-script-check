export async function openKomaFromPage({ readImage, ...context }) {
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

  const { openKomaCamera } = await import('./index.js');
  if (context.isCurrent()) await openKomaCamera({ ...context, selection });
}
