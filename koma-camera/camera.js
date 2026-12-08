import { MathUtils } from './vendor/three.module.min.js';

export const defaultRatio = Object.freeze({ width: 4, height: 3 });

export const defaultCamera = Object.freeze({
  azimuth: 24,
  elevation: 14,
  distance: 4.4,
  fov: 43,
  shiftX: 0,
  shiftY: 0,
});

export const cameraLimits = Object.freeze({
  azimuth: { min: -180, max: 180, step: 0.1 },
  elevation: { min: -90, max: 90, step: 0.1 },
  distance: { min: 1.2, max: 16, step: 0.01 },
  fov: { min: 3, max: 90, step: 0.1 },
  // At close zoom, the shot spans a small part of the set. Panning still uses frame percentages.
  shiftX: { min: -4000, max: 4000, step: 0.1 },
  shiftY: { min: -4000, max: 4000, step: 0.1 },
});

export function limitNumber(value, { min, max, step }) {
  const units = Math.round(1 / step);
  return Math.round(MathUtils.clamp(value, min, max) * units) / units || 0;
}

export function pinchFov(startFov, startSpan, span) {
  const startTangent = Math.tan(MathUtils.degToRad(startFov) / 2);
  const spanRatio = Math.max(1, startSpan) / Math.max(1, span);
  const wantedFov = MathUtils.radToDeg(2 * Math.atan(startTangent * spanRatio));
  return limitNumber(wantedFov, cameraLimits.fov);
}

export function pinchCamera(origin, current, rect) {
  const { fov: startFov, shiftX, shiftY } = origin.camera;
  const startTangent = Math.tan(MathUtils.degToRad(startFov) / 2);
  const fov = pinchFov(startFov, origin.span, current.span);
  const scale = startTangent / Math.tan(MathUtils.degToRad(fov) / 2);

  // Keep the point under the original two-finger midpoint under the new midpoint.
  // View offsets move the frame, so the image moves in the opposite direction.
  const startX = (origin.x - rect.left) / rect.width - 0.5;
  const startY = (origin.y - rect.top) / rect.height - 0.5;
  const endX = (current.x - rect.left) / rect.width - 0.5;
  const endY = (current.y - rect.top) / rect.height - 0.5;
  const wantedX = scale * (shiftX + startX * 100) - endX * 100;
  const wantedY = scale * (shiftY + startY * 100) - endY * 100;

  return {
    fov,
    shiftX: limitNumber(wantedX, cameraLimits.shiftX),
    shiftY: limitNumber(wantedY, cameraLimits.shiftY),
  };
}

export function parseRatio(value) {
  const match = /^(\d+)\s*:\s*(\d+)$/.exec(value.normalize('NFKC').trim());
  if (!match) return undefined;
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (Number.isSafeInteger(width) && Number.isSafeInteger(height) && width > 0 && height > 0) {
    return { width, height };
  }
}

export function ratioText({ width, height }) {
  return width + ':' + height;
}

export function pngSize(ratio, limits) {
  let divisor = ratio.width;
  let remainder = ratio.height;
  while (remainder > 0) {
    [divisor, remainder] = [remainder, divisor % remainder];
  }
  const widthUnit = ratio.width / divisor;
  const heightUnit = ratio.height / divisor;
  const scale = Math.ceil(1536 / Math.max(widthUnit, heightUnit));
  const width = widthUnit * scale;
  const height = heightUnit * scale;
  if (width <= limits.width && height <= limits.height && width * height <= limits.pixels) {
    return { width, height };
  }
}

export function applyCamera(camera, settings, ratio, person) {
  const azimuth = MathUtils.degToRad(settings.azimuth);
  const elevation = MathUtils.degToRad(settings.elevation);
  const height = person.body === 'child' ? 0.69 : 0.95;
  const horizontal = Math.abs(settings.elevation) === 90 ? 0 : settings.distance * Math.cos(elevation);
  camera.position.set(
    person.x + horizontal * Math.sin(azimuth),
    height + settings.distance * Math.sin(elevation),
    person.z + horizontal * Math.cos(azimuth),
  );
  // Yaw before pitch keeps the frame aligned with the azimuth at either vertical pole.
  camera.rotation.set(-elevation, azimuth, 0, 'YXZ');
  camera.fov = settings.fov;
  const aspect = ratio.width / ratio.height;
  // The offsets describe where the frame moves, as percentages of its full width and height.
  camera.setViewOffset(aspect, 1, aspect * settings.shiftX / 100, settings.shiftY / 100, aspect, 1);
  camera.updateMatrixWorld();
}
