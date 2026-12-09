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

export function readSceneShot(snapshot) {
  const single = readShot(snapshot);
  if (single) {
    const { ratio, camera, subject, placement } = single;
    const { x, z, body } = subject;
    return { version: 2, ratio, camera, anchor: { x, z, body }, people: [{ subject, placement }] };
  }
  if (snapshot?.version !== 2) return;
  const { ratio, camera, anchor, people } = snapshot;
  if (!anchor || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.z) || !['adult', 'child'].includes(anchor.body)) return;
  if (!Array.isArray(people) || !people.length || people.length > 2) return;
  if (!people.every(person => readShot({ version: 1, ratio, camera, subject: person?.subject, placement: person?.placement }))) return;
  return snapshot;
}
