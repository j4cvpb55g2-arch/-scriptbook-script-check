// A re-editable overlay stores only the shooting state needed for its panel.
export function snapshotShot({ ratio, camera, subject, placement }) {
  const snapshot = { version: 1, ratio, camera, subject };
  if (placement?.right || placement?.up) snapshot.placement = placement;
  return structuredClone(snapshot);
}

const positiveInteger = value => Number.isSafeInteger(value) && value > 0;
const isRecord = value => value && typeof value === 'object' && !Array.isArray(value);

export function readShot(snapshot) {
  if (snapshot?.version !== 1) return;
  const { ratio, camera, subject, placement } = snapshot;
  if (placement !== undefined && (!Number.isFinite(placement?.right) || !Number.isFinite(placement?.up))) return;
  if (!positiveInteger(ratio?.width) || !positiveInteger(ratio?.height)) return;
  const cameraFields = ['azimuth', 'elevation', 'distance', 'fov', 'shiftX', 'shiftY'];
  if (!cameraFields.every(key => Number.isFinite(camera?.[key]))) return;
  if (!subject || typeof subject.name !== 'string' || typeof subject.pose !== 'string'
      || !['adult', 'child'].includes(subject.body)
      || !['x', 'z', 'yaw'].every(key => Number.isFinite(subject[key]))) return;
  if (!isRecord(subject.poseEdits)
      || !Object.values(subject.poseEdits).every(angles =>
        isRecord(angles) && Object.values(angles).every(Number.isFinite))) return;
  return snapshot;
}
