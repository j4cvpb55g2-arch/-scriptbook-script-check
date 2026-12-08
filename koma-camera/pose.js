import { Euler, MathUtils, Quaternion, Vector3 } from './vendor/three.module.min.js';
import { limitNumber } from './camera.js';

const axis = (key, label, min, max) => ({ key, label, min, max, step: 0.1 });
const tilt = (front, side) => [axis('x', '前後', ...front), axis('z', '左右', ...side)];
const twisting = (front, side, maxTwist) => [...tilt(front, side), axis('twist', 'ひねり', -maxTwist, maxTwist)];
const hinge = (label, parent, sign, max) => ({
  label, parent, sign, axes: [axis('bend', '曲げ', 0, max)],
});

export const poseParts = {
  back: { label: '背中', point: '背', reference: 'chest', axes: tilt([-25, 42], [-27, 27]) },
  head: { label: '頭', point: '頭', axes: tilt([-42, 45], [-32, 32]) },
  face: { label: '顔の向き', point: '顔', reference: 'head', axes: [axis('y', '左右', -70, 70)] },
  leftArm: { label: '左上腕', axes: twisting([-155, 60], [-32, 108], 60) },
  rightArm: { label: '右上腕', axes: twisting([-155, 60], [-108, 32], 60) },
  leftElbow: hinge('左前腕', 'leftArm', -1, 145),
  rightElbow: hinge('右前腕', 'rightArm', -1, 145),
  leftThigh: { label: '左大腿', axes: twisting([-115, 38], [-24, 48], 35) },
  rightThigh: { label: '右大腿', axes: twisting([-115, 38], [-48, 24], 35) },
  leftKnee: hinge('左下腿', 'leftThigh', 1, 140),
  rightKnee: hinge('右下腿', 'rightThigh', 1, 140),
};

export function presetJointAngles(preset, joint) {
  const armRest = joint === 'leftArm' ? 8 : joint === 'rightArm' ? -8 : 0;
  const [x = 0, y = 0, z = armRest] = preset[joint] ?? [];
  return [x, y, z];
}

const down = new Vector3(0, -1, 0);

export function presetHinge(preset, part) {
  const euler = new Euler(...presetJointAngles(preset, part).map(MathUtils.degToRad));
  const neutral = new Quaternion().setFromEuler(euler);
  const direction = down.clone().applyQuaternion(neutral);
  const normal = new Vector3().crossVectors(down, direction);
  const bend = MathUtils.radToDeg(Math.atan2(normal.length(), down.dot(direction)));
  // Carry a preset's bend plane and fixed axial turn through the edit. At zero,
  // the segment points along the parent again, even in the crossed-arms preset.
  if (normal.lengthSq() < 1e-12) normal.set(poseParts[part].sign, 0, 0);
  else normal.normalize();
  return { neutral, normal, bend };
}

export function poseAxes(part, preset) {
  const definition = poseParts[part];
  if (definition.parent) {
    const [range] = definition.axes;
    return [{ ...range, rest: limitNumber(presetHinge(preset, part).bend, range) }];
  }

  const [x, y, z] = presetJointAngles(preset, definition.reference ?? part);
  const neutral = { x, y, z, twist: 0 };
  // Keep a preset beyond a regular joint limit usable as the edit's starting point.
  return definition.axes.map(range => ({
    ...range,
    min: Math.min(0, range.min - neutral[range.key]),
    max: Math.max(0, range.max - neutral[range.key]),
    rest: 0,
  }));
}

function setAngles(edits, part, values, axes) {
  const previous = edits[part] ?? {};
  const next = {};
  let changed = false;
  for (const range of axes) {
    const oldAngle = previous[range.key] ?? range.rest;
    const angle = limitNumber(values ? values[range.key] ?? oldAngle : range.rest, range);
    if (angle !== range.rest) next[range.key] = angle;
    if (angle !== oldAngle) changed = true;
  }
  if (!changed) return edits;

  const updated = { ...edits };
  if (Object.keys(next).length) updated[part] = next;
  else delete updated[part];
  return updated;
}

export function changePoseAngles(edits, part, values, preset) {
  return setAngles(edits, part, values, poseAxes(part, preset));
}

export function solvePoseDrag(edits, startEdits, part, preset, dx, dy, project) {
  if (part === 'face') dy = 0;
  const length = Math.hypot(dx, dy);
  if (length < 0.12) return edits;
  const parent = poseParts[part].parent;
  const parts = parent ? [part, parent] : [part];
  const groups = parts.map(name => {
    const axes = poseAxes(name, preset);
    const dragAxes = axes.filter(range => range.key !== 'twist' || name === parent);
    return { name, axes, dragAxes };
  });
  const bend = parent ? edits[part]?.bend ?? groups[0].axes[0].rest : 0;
  // The previous bend plane stays put near extension, where the tip cannot reliably guide it.
  const twistFreedom = MathUtils.smoothstep(bend, 5, 32);
  const variables = groups.flatMap(({ name, dragAxes }) => dragAxes.map(range => {
    const assisting = name === parent;
    const isTwist = range.key === 'twist';
    const current = edits[name]?.[range.key] ?? range.rest;
    const start = startEdits[name]?.[range.key] ?? range.rest;
    const reach = isTwist ? Math.min(10, length * 0.70) * twistFreedom
      : assisting ? Math.min(8, length * 0.30) : Math.min(20, length * 1.25);
    const assistance = isTwist ? (part.endsWith('Elbow') ? 36 : 24) : assisting ? 16 : Infinity;
    const min = Math.max(range.min, start - assistance, current - reach);
    const max = Math.min(range.max, start + assistance, current + reach);
    const weight = isTwist ? 0.025 : assisting ? 0.10 : part === 'face' ? 0.002 : 0.015;
    return { ...range, current, reach, min, max, weight };
  }));
  const original = project(edits);
  if (!original) return edits;
  function withValues(values) {
    let next = edits;
    let index = 0;
    for (const { name, axes, dragAxes } of groups) {
      const angles = Object.fromEntries(dragAxes.map(range => [range.key, values[index++]]));
      next = setAngles(next, name, angles, axes);
    }
    return next;
  }
  const scaleX = dx / length;
  const scaleY = dy / length;
  let best = variables.map(({ current }) => current);
  let score = length * length;

  // Search in projected pixels. A candidate moving against the finger can never
  // improve this score, including when the starting hinge is edge-on to the camera.
  for (const scale of [1, 0.5, 0.25, 0.125, 0.0625]) {
    for (const [index, range] of variables.entries()) {
      const initial = best[index];
      for (const sign of [-1, 1]) {
        const angle = limitNumber(initial + sign * range.reach * scale, range);
        if (angle === initial) continue;
        const trial = [...best];
        trial[index] = angle;
        const point = project(withValues(trial));
        if (!point) continue;
        const movedX = point.x - original.x;
        const movedY = point.y - original.y;
        if (movedX * scaleX + movedY * scaleY <= 0) continue;
        const penalty = variables.reduce((sum, variable, axis) =>
          sum + variable.weight * (trial[axis] - variable.current) ** 2, 0);
        const cost = (movedX - dx) ** 2 + (movedY - dy) ** 2 + penalty;
        if (cost < score - 1e-6) {
          score = cost;
          best = trial;
        }
      }
    }
  }
  return withValues(best);
}

export function poseTicket(edits, preset) {
  return Object.entries(poseParts).filter(([part]) => edits[part]).map(([part, definition]) => {
    const angles = poseAxes(part, preset)
      .filter(({ key }) => key !== 'twist' || edits[part].twist)
      .map(({ key, label, rest }) => label + (edits[part][key] ?? rest).toFixed(1) + '°');
    return definition.label + ' ' + angles.join('・');
  }).join('／');
}

const pointSpacing = 46;

// Keep the 44 px buttons reachable even when their projected anchors coincide.
export function layOutPosePoints(anchors, width, height) {
  const placed = {};
  const insetX = Math.min(22, width / 2);
  const insetY = Math.min(22, height / 2);
  const fitX = x => Math.max(insetX, Math.min(width - insetX, x));
  const fitY = y => Math.max(insetY, Math.min(height - insetY, y));
  for (const name of ['head', 'face', 'back']) {
    const anchor = anchors[name];
    if (!anchor) continue;
    const used = Object.values(placed);
    const xs = [anchor.x, ...used.flatMap(({ x }) => [x + pointSpacing, x - pointSpacing])];
    const ys = [anchor.y, ...used.flatMap(({ y }) => [y + pointSpacing, y - pointSpacing])];
    let closest = { x: fitX(anchor.x), y: fitY(anchor.y) };
    let best = Infinity;
    for (const trialX of xs) {
      for (const trialY of ys) {
        const x = fitX(trialX);
        const y = fitY(trialY);
        if (used.some(other => Math.abs(x - other.x) < 45 && Math.abs(y - other.y) < 45)) continue;
        // Keep the nose handle beside the face when it needs to move away from the head handle.
        const vertical = (y - anchor.y) * (name === 'face' ? 2.5 : 1);
        const distance = Math.hypot(x - anchor.x, vertical);
        if (distance < best) {
          closest = { x, y };
          best = distance;
        }
      }
    }
    placed[name] = closest;
  }
  return placed;
}
