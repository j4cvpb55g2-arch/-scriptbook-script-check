import * as THREE from './vendor/three.module.min.js';
import { applyCamera, pngSize } from './camera.js';
import { poseParts, presetHinge, presetJointAngles, solvePoseDrag } from './pose.js';

export const presets = Object.freeze({
  '立つ': {},
  '歩く': {
    chest: [2, -7, 0], leftArm: [25, 0, -7], rightArm: [-23, 0, 8],
    leftElbow: [-18], rightElbow: [-25], leftThigh: [-27, 0, -2], rightThigh: [19, 0, 3],
    leftKnee: [12], rightKnee: [32], rightFoot: [-12],
  },
  '走る': {
    body: [10], chest: [8, 12, 0], head: [-10], leftArm: [40, 0, -7], rightArm: [-45, 0, 9],
    leftElbow: [-75], rightElbow: [-87], leftThigh: [-66, 0, -3], rightThigh: [36, 0, 5],
    leftKnee: [51], rightKnee: [101], leftFoot: [-17], rightFoot: [-35],
  },
  '座る': {
    chest: [8], head: [-4], leftArm: [-18, 0, -10], rightArm: [-18, 0, 10],
    leftElbow: [-45], rightElbow: [-45], leftThigh: [-92, 0, -7], rightThigh: [-92, 0, 7],
    leftKnee: [94], rightKnee: [94],
  },
  'しゃがむ': {
    body: [7], chest: [27], head: [-21], leftArm: [-48, 0, -17], rightArm: [-52, 0, 16],
    leftElbow: [-28], rightElbow: [-30], leftThigh: [-108, 0, -13], rightThigh: [-105, 0, 14],
    leftKnee: [125], rightKnee: [124], leftFoot: [-28], rightFoot: [-28],
  },
  '倒れる': {
    body: [0, 0, 83], chest: [-8, 9, 0], head: [-6, 13, 10], leftArm: [-35, 0, -34],
    rightArm: [21, 0, 54], leftElbow: [-34], rightElbow: [-54], leftThigh: [-19, 0, -7],
    rightThigh: [14, 0, 4], leftKnee: [32], rightKnee: [14],
  },
  '指さす': {
    chest: [3, -12], head: [0, 12], leftArm: [10, 0, -9], leftElbow: [-15],
    rightArm: [-91, 3, 6], rightElbow: [-8], leftThigh: [-7], rightThigh: [13], rightKnee: [14],
  },
  '手を前に突き出す': {
    body: [8], chest: [4, -9], head: [-7], leftArm: [-77, 0, -9], rightArm: [-91, 0, 8],
    leftElbow: [-20], rightElbow: [-7], leftThigh: [-21], rightThigh: [14], leftKnee: [28], rightKnee: [9],
  },
  '腕を組む': {
    leftArm: [-18, 0, -4], rightArm: [-18, 0, 4],
    leftElbow: [-81, 0, 58], rightElbow: [-93, 0, -61],
    leftThigh: [0, 0, -5], rightThigh: [0, 0, 5],
  },
  '振りかぶる': {
    body: [-9], chest: [-6, 26], head: [10, -20], leftArm: [-31, 0, -22],
    rightArm: [-141, 0, 32], leftElbow: [-77], rightElbow: [-64],
    leftThigh: [-17, 0, -5], rightThigh: [19, 0, 6], leftKnee: [22], rightKnee: [9],
  },
});

function material(color) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
}

function joint(parent, x, y, z) {
  const part = new THREE.Group();
  part.position.set(x, y, z);
  parent.add(part);
  return part;
}

export function buildMannequin() {
  const rig = new THREE.Group();
  const joints = {};
  const surfaces = [];
  const poseSurfaces = {};
  const limbBySurface = new Map();
  const clay = material(0xb09b86);
  const jointClay = material(0xa7927e);
  const lightClay = material(0xbca68f);
  const ball = new THREE.SphereGeometry(0.5, 28, 20);

  function mesh(parent, geometry, surface, position, size) {
    const part = new THREE.Mesh(geometry, surface);
    part.position.set(...position);
    part.scale.set(...size);
    parent.add(part);
    surfaces.push(part);
    return part;
  }

  function registerLimb(name, ...meshes) {
    poseSurfaces[name] = meshes;
    for (const mesh of meshes) limbBySurface.set(mesh, name);
  }

  function oval(parent, surface, position, size) {
    return mesh(parent, ball, surface, position, size);
  }

  function contour(profile) {
    const geometry = ball.clone();
    const positions = geometry.getAttribute('position');
    // At successive heights from bottom to top, adjust width, depth and the center in Z.
    for (let index = 0; index < positions.count; index += 1) {
      const y = positions.getY(index);
      const slice = (y + 0.5) * (profile.length - 1);
      const lower = Math.min(Math.floor(slice), profile.length - 2);
      const weight = slice - lower;
      const [widthA, depthA, centerA] = profile[lower];
      const [widthB, depthB, centerB] = profile[lower + 1];
      const width = THREE.MathUtils.lerp(widthA, widthB, weight);
      const depth = THREE.MathUtils.lerp(depthA, depthB, weight);
      const center = THREE.MathUtils.lerp(centerA, centerB, weight);
      positions.setXYZ(index, positions.getX(index) * width, y, positions.getZ(index) * depth + center);
    }
    geometry.computeVertexNormals();
    return geometry;
  }

  const cranium = contour([
    [0.64, 0.73, 0.10], [0.81, 0.87, 0.07], [0.99, 1, 0.01],
    [1.03, 1.02, -0.05], [0.93, 0.89, -0.08],
  ]);
  const torso = contour([
    [0.80, 0.77, 0.01], [0.74, 0.82, 0.01], [0.80, 0.92, 0.02],
    [1.03, 1.05, 0.03], [1.22, 1.02, -0.02], [0.86, 0.74, -0.03],
  ]);
  const neck = contour([
    [1.19, 0.98, -0.04], [1.17, 1.01, -0.04], [0.92, 0.94, -0.02],
    [0.85, 0.93, 0.02], [0.77, 0.84, 0.03],
  ]);
  const pelvis = contour([
    [0.76, 0.80, -0.01], [0.96, 1.04, -0.06], [1.08, 1.10, -0.07],
    [1.03, 0.96, -0.03], [0.83, 0.88, 0.00],
  ]);
  const upperArm = contour([
    [0.78, 0.76, 0.00], [0.80, 0.85, 0.02], [0.98, 1.02, 0.08],
    [1.09, 1.02, 0.03], [0.92, 0.91, -0.03],
  ]);
  const forearm = contour([
    [0.70, 0.71, 0.00], [0.67, 0.72, 0.00], [0.86, 0.87, 0.04],
    [1.14, 1.06, 0.02], [1.02, 0.96, -0.02],
  ]);
  const palm = contour([
    [0.77, 0.65, 0.00], [0.96, 0.82, 0.03], [1.03, 0.97, 0.02],
    [0.87, 0.97, 0.00], [0.70, 0.70, 0.00],
  ]);
  const upperLeg = contour([
    [0.73, 0.80, 0.02], [0.76, 0.90, 0.05], [0.93, 1.03, 0.04],
    [1.10, 1.05, -0.01], [0.96, 0.94, -0.05],
  ]);
  const lowerLeg = contour([
    [0.62, 0.65, 0.00], [0.68, 0.76, -0.01], [0.86, 0.95, -0.06],
    [1.14, 1.11, -0.09], [1.00, 0.94, -0.03],
  ]);
  const sole = ball.clone();
  const solePositions = sole.getAttribute('position');
  for (let index = 0; index < solePositions.count; index += 1) {
    const z = solePositions.getZ(index);
    const front = z + 0.5;
    const x = solePositions.getX(index) * (0.75 + 0.28 * THREE.MathUtils.smoothstep(front, 0.15, 0.7));
    const y = solePositions.getY(index);
    solePositions.setXYZ(index, x, Math.max(-0.40, y > 0 ? y * (1.20 - 0.59 * front) : y), z);
  }
  sole.computeVertexNormals();

  const body = joints.body = joint(rig, 0, 0.91, 0);
  mesh(body, pelvis, clay, [0, 0.023, -0.007], [0.340, 0.248, 0.256]);
  const chest = joints.chest = joint(body, 0, 0.10, 0);
  const chestSurface = mesh(chest, torso, clay, [0, 0.158, -0.008], [0.404, 0.543, 0.257]);
  const neckBase = 0.355;
  const neckPivot = joint(chest, 0, neckBase, 0);
  const neckSurface = mesh(neckPivot, neck, clay, [0, 0.408 - neckBase, -0.021], [0.154, 0.218, 0.130]);
  const head = joints.head = joint(neckPivot, 0, 0.445 - neckBase, 0);
  const face = joint(head, 0, 0, 0);
  const headSurface = mesh(face, cranium, lightClay, [0, 0.120, 0.014], [0.184, 0.245, 0.199]);
  poseSurfaces.back = [chestSurface];
  poseSurfaces.head = [headSurface, neckSurface];
  poseSurfaces.face = [headSurface];

  const poseAnchors = {
    back: { node: chest, position: new THREE.Vector3(0, 0.263, -0.128) },
    head: { node: head, position: new THREE.Vector3(0, 0.211, -0.024) },
    face: { node: face, position: new THREE.Vector3(0, 0.103, 0.110) },
  };
  const poseEffectors = { ...poseAnchors };
  const poseJoints = { back: chest, head: neckPivot, face };
  const referenceAngles = {};
  const hinges = {};

  for (const [side, sign] of [['left', 1], ['right', -1]]) {
    const upper = joints[side + 'Arm'] = joint(chest, sign * 0.187, 0.335, -0.002);
    registerLimb(side + 'Arm',
      oval(upper, clay, [-sign * 0.009, -0.036, 0], [0.131, 0.174, 0.137]),
      mesh(upper, upperArm, clay, [0, -0.115, 0.006], [0.117, 0.338, 0.113]));
    const elbow = joints[side + 'Elbow'] = joint(upper, 0, -0.27, 0);
    registerLimb(side + 'Elbow',
      oval(elbow, jointClay, [0, -0.006, 0.004], [0.087, 0.112, 0.090]),
      mesh(elbow, forearm, clay, [0, -0.114, 0.006], [0.092, 0.267, 0.087]));
    limbBySurface.set(oval(elbow, jointClay, [0, -0.226, 0.009], [0.055, 0.083, 0.053]), side + 'Elbow');
    limbBySurface.set(mesh(elbow, palm, lightClay, [0, -0.270, 0.013], [0.070, 0.142, 0.053]), side + 'Elbow');

    const thigh = joints[side + 'Thigh'] = joint(body, sign * 0.105, -0.059, 0);
    registerLimb(side + 'Thigh',
      oval(thigh, clay, [-sign * 0.011, -0.013, -0.008], [0.150, 0.181, 0.164]),
      mesh(thigh, upperLeg, clay, [0, -0.178, 0.003], [0.158, 0.452, 0.159]));
    const knee = joints[side + 'Knee'] = joint(thigh, 0, -0.389, 0);
    registerLimb(side + 'Knee',
      oval(knee, jointClay, [0, -0.007, 0.009], [0.104, 0.126, 0.118]),
      mesh(knee, lowerLeg, clay, [0, -0.147, -0.007], [0.124, 0.379, 0.131]));
    const foot = joints[side + 'Foot'] = joint(knee, 0, -0.326, 0);
    limbBySurface.set(oval(foot, jointClay, [0, -0.019, 0.007], [0.081, 0.106, 0.104]), side + 'Knee');
    limbBySurface.set(mesh(foot, sole, lightClay, [0, -0.051, 0.061], [0.117, 0.109, 0.230]), side + 'Knee');

    poseJoints[side + 'Arm'] = upper;
    poseJoints[side + 'Elbow'] = elbow;
    poseJoints[side + 'Thigh'] = thigh;
    poseJoints[side + 'Knee'] = knee;
    poseEffectors[side + 'Arm'] = { node: elbow, position: new THREE.Vector3() };
    poseEffectors[side + 'Elbow'] = { node: elbow, position: new THREE.Vector3(0, -0.326, 0.013) };
    poseEffectors[side + 'Thigh'] = { node: knee, position: new THREE.Vector3() };
    poseEffectors[side + 'Knee'] = { node: foot, position: new THREE.Vector3(0, -0.045, 0.165) };
  }

  const bounds = new THREE.Box3();
  let previousPose;
  let previousBody;
  let previousEdits;
  let groundHeight = 0;

  const editableParts = Object.keys(poseJoints);
  const twistLimits = Object.fromEntries(editableParts.map(part => [part, poseParts[part].axes.find(axis => axis.key === 'twist')]));
  const swing = new THREE.Quaternion();
  const radians = THREE.MathUtils.degToRad;

  function applyEdits(edits, parts = editableParts) {
    for (const part of parts) {
      const joint = poseJoints[part];
      const adjustment = edits?.[part];
      const hinge = hinges[part];
      if (hinge) {
        joint.quaternion.copy(hinge.neutral);
        if (Number.isFinite(adjustment?.bend)) {
          const bend = THREE.MathUtils.clamp(adjustment.bend, 0, poseParts[part].axes[0].max);
          swing.setFromAxisAngle(hinge.normal, radians(bend - hinge.bend));
          joint.quaternion.premultiply(swing);
        }
        continue;
      }

      const [x, y, z] = referenceAngles[part];
      joint.rotation.set(radians(x + (adjustment?.x ?? 0)),
        radians(y + (adjustment?.y ?? 0)), radians(z + (adjustment?.z ?? 0)));
      const twist = twistLimits[part];
      if (twist && Number.isFinite(adjustment?.twist)) {
        // Twist about the already swung limb's shaft, carrying the child's hinge plane with it.
        joint.rotateY(radians(THREE.MathUtils.clamp(adjustment.twist, twist.min, twist.max)));
      }
    }
  }

  return {
    rig,
    surfaces,
    limbBySurface,
    poseSurfaces,
    poseAnchors,
    poseEffectors,
    applyEdits,
    update(person) {
      const edits = person.poseEdits;
      const presetChanged = person.body !== previousBody || person.pose !== previousPose;
      if (presetChanged) {
        previousBody = person.body;
        previousPose = person.pose;
        const child = person.body === 'child';
        rig.scale.set(child ? 0.81 : 1, child ? 0.73 : 1, child ? 0.82 : 1);
        head.scale.setScalar(child ? 1.19 : 1);
        const preset = presets[person.pose];
        for (const [name, node] of Object.entries(joints)) {
          node.rotation.set(...presetJointAngles(preset, name).map(radians));
        }
        for (const part of editableParts) {
          referenceAngles[part] = part === 'head' || part === 'face' ? [0, 0, 0]
            : presetJointAngles(preset, poseParts[part].reference ?? part);
          if (poseParts[part].parent) hinges[part] = presetHinge(preset, part);
        }
        applyEdits();
        // Keep the pelvis and supporting side where the preset placed them during a drag.
        rig.position.y = 0;
        groundHeight = -bounds.setFromObject(rig, true).min.y + 0.009;
      }
      if (presetChanged || edits !== previousEdits) {
        applyEdits(edits);
        previousEdits = edits;
      }
      rig.position.set(person.x, groundHeight, person.z);
      rig.rotation.y = radians(person.yaw);
    },
  };
}


export function buildFloor() {
  const width = 14;
  const half = width / 2;
  const tiles = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), material(0xffffff), width * width);
  const tile = new THREE.Object3D();
  tile.rotation.x = -Math.PI / 2;
  const colors = [new THREE.Color(0xc0cdd1), new THREE.Color(0xd5dfe0)];
  let index = 0;
  for (let row = 0; row < width; row += 1) {
    for (let column = 0; column < width; column += 1) {
      tile.position.set(column + 0.5 - half, 0, row + 0.5 - half);
      tile.updateMatrix();
      tiles.setMatrixAt(index, tile.matrix);
      tiles.setColorAt(index, colors[(row + column) % 2]);
      index += 1;
    }
  }
  tiles.instanceMatrix.needsUpdate = true;
  tiles.instanceColor.needsUpdate = true;
  const lines = new THREE.GridHelper(width, width, 0x8396a1, 0x93a5ae);
  lines.position.y = 0.005;
  return [tiles, lines];
}

function buildWall(color) {
  const wall = new THREE.Group();
  const face = new THREE.Mesh(new THREE.PlaneGeometry(14, 3.1), material(color));
  face.position.y = 1.55;
  wall.add(face);

  const border = new THREE.Mesh(new THREE.PlaneGeometry(14, 0.12), material(0x8397a2));
  border.position.set(0, 0.06, 0.007);
  wall.add(border);
  return wall;
}

function buildContactShadow() {
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1, 40),
    new THREE.MeshBasicMaterial({ color: 0x31414c, transparent: true, opacity: 0.16, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(0.31, 0.25, 1);
  return shadow;
}

export function lightScene(world) {
  const lighting = new THREE.HemisphereLight(0xfffcf3, 0xb7ccd8, 2.0);
  const keyLight = new THREE.DirectionalLight(0xffeed5, 1.85);
  keyLight.position.set(4, 7, 5);
  world.add(lighting, keyLight);
}

export function createScene(canvas, { modelOnly = false } = {}) {
  const renderer = new THREE.WebGLRenderer({
    canvas, antialias: true, alpha: modelOnly, preserveDrawingBuffer: true, powerPreference: 'low-power',
  });
  renderer.setPixelRatio(1);
  const context = renderer.getContext();
  const maxViewport = context.getParameter(context.MAX_VIEWPORT_DIMS);
  const maxCanvasSide = Math.min(context.getParameter(context.MAX_RENDERBUFFER_SIZE), 8192);
  const limits = {
    width: Math.min(maxViewport[0], maxCanvasSide),
    height: Math.min(maxViewport[1], maxCanvasSide),
    pixels: 4096 * 4096,
  };

  const world = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(43, 1, 0.07, 60);
  lightScene(world);
  const roomObjects = [];
  let backWall;
  let sideWall;
  let contact;
  if (modelOnly) {
    renderer.setClearColor(0x000000, 0);
  } else {
    world.background = new THREE.Color(0xdce6e8);
    world.fog = new THREE.Fog(0xdce6e8, 12, 27);
    backWall = buildWall(0xbccbd0);
    sideWall = buildWall(0xaebfc7);
    sideWall.rotation.y = Math.PI / 2;
    contact = buildContactShadow();
    roomObjects.push(...buildFloor(), backWall, sideWall, contact);
    world.add(...roomObjects);
  }
  const person = buildMannequin();
  world.add(person.rig);

  const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const cast = new THREE.Raycaster();
  const selectedSurface = material(0xf2a952);
  const point = new THREE.Vector2();
  const offset = new THREE.Vector3();
  const pickRadii = [5, 10, 15];
  let previewWidth = 1;
  let previewHeight = 1;

  function aimCast(clientX, clientY, rect) {
    point.set(2 * (clientX - rect.left) / rect.width - 1, 1 - 2 * (clientY - rect.top) / rect.height);
    cast.setFromCamera(point, camera);
  }

  function limbHit(clientX, clientY, rect) {
    if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return;
    aimCast(clientX, clientY, rect);
    // Look at the first visible surface, including the uneditable parts of the figure.
    const [hit] = cast.intersectObjects(person.surfaces, false);
    const limb = person.limbBySurface.get(hit?.object);
    if (!limb) return;
    if (modelOnly) return { limb, distance: hit.distance };
    const walls = sideWall.visible ? [backWall, sideWall] : [backWall];
    if (cast.intersectObjects(walls, true).some(wall => wall.distance < hit.distance)) return;
    if (cast.ray.direction.y < 0) {
      const floorHit = cast.ray.intersectPlane(floor, new THREE.Vector3());
      if (floorHit && Math.abs(floorHit.x) < 7 && Math.abs(floorHit.z) < 7
        && floorHit.distanceTo(cast.ray.origin) < hit.distance) return;
    }
    return { limb, distance: hit.distance };
  }

  function positionModel({ subject, ratio, placement }, settings) {
    person.update(subject);
    applyCamera(camera, settings, ratio, subject);
    if (placement) {
      // Move the figure parallel to the image plane at its current depth.
      offset.set(placement.right, placement.up, 0).applyQuaternion(camera.quaternion);
      person.rig.position.add(offset);
    }
  }

  function render(state, selectedPart, settings = state.camera) {
    positionModel(state, settings);
    if (!modelOnly) {
      const { subject, room } = state;
      backWall.position.z = room.back;
      sideWall.position.x = room.side;
      sideWall.visible = room.wallCount === 2;
      contact.position.set(person.rig.position.x, 0.01, person.rig.position.z);
      contact.visible = subject.pose !== '倒れる';
    }
    const highlighted = person.poseSurfaces[selectedPart] ?? [];
    const materials = highlighted.map(mesh => mesh.material);
    try {
      for (const mesh of highlighted) mesh.material = selectedSurface;
      renderer.render(world, camera);
    } finally {
      highlighted.forEach((mesh, index) => { mesh.material = materials[index]; });
    }
  }

  function renderModel(state) {
    if (modelOnly) {
      render(state);
      return;
    }
    const visibility = roomObjects.map(object => object.visible);
    const { background, fog } = world;
    const clear = renderer.getClearColor(new THREE.Color());
    const alpha = renderer.getClearAlpha();
    try {
      world.background = null;
      world.fog = null;
      for (const object of roomObjects) object.visible = false;
      renderer.setClearColor(0x000000, 0);
      positionModel(state, state.camera);
      renderer.render(world, camera);
    } finally {
      world.background = background;
      world.fog = fog;
      roomObjects.forEach((object, index) => { object.visible = visibility[index]; });
      renderer.setClearColor(clear, alpha);
    }
  }

  function capturePng(size, renderTarget, restorePreview, transparent = false) {
    const { width, height } = size;
    const target = new THREE.WebGLRenderTarget(width, height, {
      colorSpace: THREE.SRGBColorSpace,
      samples: Math.min(renderer.capabilities.maxSamples, 4),
    });
    const pixels = new Uint8Array(width * height * 4);
    try {
      renderer.setRenderTarget(target);
      renderTarget();
      renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
    } finally {
      renderer.setRenderTarget(null);
      target.dispose();
      restorePreview();
    }

    if (transparent) {
      let hasModel = false;
      for (let alphaIndex = 3; alphaIndex < pixels.length; alphaIndex += 4) {
        const alpha = pixels[alphaIndex];
        if (!alpha) continue;
        hasModel = true;
        if (alpha === 255) continue;
        // The multisample buffer averaged the model against transparent black.
        for (let channel = alphaIndex - 3; channel < alphaIndex; channel += 1) {
          pixels[channel] = Math.min(255, Math.round(pixels[channel] * 255 / alpha));
        }
      }
      if (!hasModel && !modelOnly) return Promise.resolve(null);
    }

    const output = document.createElement('canvas');
    output.width = width;
    output.height = height;
    const paint = output.getContext('2d');
    if (!paint) return Promise.reject(new Error('PNG canvas is unavailable'));
    const image = paint.createImageData(width, height);
    const rowLength = width * 4;
    for (let row = 0; row < height; row += 1) {
      const start = (height - 1 - row) * rowLength;
      image.data.set(pixels.subarray(start, start + rowLength), row * rowLength);
    }
    paint.putImageData(image, 0, 0);
    return new Promise((resolve, reject) => {
      output.toBlob(blob => {
        output.width = 0;
        output.height = 0;
        if (blob) resolve(blob);
        else reject(new Error('PNG encoding failed'));
      }, 'image/png');
    });
  }

  return {
    limits,
    resize(width, height) {
      const dpr = modelOnly
        ? Math.min(window.devicePixelRatio || 1, 1.5, 640 / Math.max(1, width, height))
        : Math.min(window.devicePixelRatio || 1, 2);
      const visibleWidth = Math.max(1, Math.round(width * dpr));
      const visibleHeight = Math.max(1, Math.round(height * dpr));
      if (visibleWidth === previewWidth && visibleHeight === previewHeight) return;
      previewWidth = visibleWidth;
      previewHeight = visibleHeight;
      renderer.setSize(previewWidth, previewHeight, false);
    },
    render,
    modelDepthAt(state, clientX, clientY, rect) {
      positionModel(state, state.camera);
      person.rig.updateMatrixWorld(true);
      aimCast(clientX, clientY, rect);
      for (const hit of cast.intersectObjects(person.surfaces, false)) {
        const depth = -hit.point.applyMatrix4(camera.matrixWorldInverse).z;
        if (depth >= camera.near && depth <= camera.far) return depth;
      }
    },
    placementDelta(draft, depth, dx, dy) {
      const halfHeight = depth * Math.tan(THREE.MathUtils.degToRad(draft.camera.fov) / 2);
      return {
        right: (draft.placement?.right ?? 0) + 2 * halfHeight * draft.ratio.width / draft.ratio.height * dx,
        up: (draft.placement?.up ?? 0) - 2 * halfHeight * dy,
      };
    },
    pointOnFloor(clientX, clientY) {
      aimCast(clientX, clientY, canvas.getBoundingClientRect());
      return cast.ray.intersectPlane(floor, new THREE.Vector3());
    },
    limbAt(clientX, clientY, includeMargin) {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const direct = limbHit(clientX, clientY, rect);
      if (direct || !includeMargin) return direct?.limb;

      // Search the touch margin nearest first. Within a ring, use the closer surface.
      for (const radius of pickRadii) {
        let closest;
        for (let sample = 0; sample < 12; sample += 1) {
          const angle = sample * Math.PI / 6;
          const hit = limbHit(clientX + Math.cos(angle) * radius, clientY + Math.sin(angle) * radius, rect);
          if (hit && (!closest || hit.distance < closest.distance)) closest = hit;
        }
        if (closest) return closest.limb;
      }
    },
    dragPose(state, drag, dx, dy, settings) {
      const { subject } = state;
      const edits = subject.poseEdits;
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return edits;
      const { part } = drag;
      const parent = poseParts[part].parent;
      const moving = parent ? [part, parent] : [part];
      const target = person.poseEffectors[part];
      const projected = new THREE.Vector3();
      positionModel(state, settings);
      try {
        return solvePoseDrag(edits, drag.startEdits, part, presets[subject.pose], dx, dy, candidate => {
          person.applyEdits(candidate, moving);
          target.node.localToWorld(projected.copy(target.position)).project(camera);
          if (!Number.isFinite(projected.x) || !Number.isFinite(projected.y) || Math.abs(projected.z) > 1) return;
          return { x: projected.x * rect.width / 2, y: -projected.y * rect.height / 2 };
        });
      } finally {
        person.applyEdits(edits, moving);
        person.rig.updateMatrixWorld(true);
      }
    },
    posePoints() {
      const points = {};
      for (const [name, anchor] of Object.entries(person.poseAnchors)) {
        const clip = anchor.node.localToWorld(anchor.position.clone()).project(camera);
        if (Math.abs(clip.x) <= 1 && Math.abs(clip.y) <= 1 && Math.abs(clip.z) <= 1) {
          points[name] = { x: (clip.x + 1) / 2, y: (1 - clip.y) / 2 };
        }
      }
      return points;
    },
    capture(state, selectedPart, previewCamera) {
      const size = pngSize(state.ratio, limits);
      if (!size) return Promise.reject(new Error('Unsupported PNG dimensions'));
      return capturePng(size, () => render(state), () => render(state, selectedPart, previewCamera));
    },
    captureModel(state, selectedPart, previewCamera) {
      const size = pngSize(state.ratio, limits);
      if (!size) return Promise.reject(new Error('Unsupported model dimensions'));
      const scale = Math.min(1, 1536 / Math.max(size.width, size.height));
      const layerSize = {
        width: Math.max(1, Math.round(size.width * scale)),
        height: Math.max(1, Math.round(size.height * scale)),
      };
      return capturePng(layerSize, () => renderModel(state), () => render(state, selectedPart, previewCamera), true);
    },
    dispose() {
      const geometries = new Set();
      const materials = new Set();
      world.traverse(node => {
        if (node.geometry) geometries.add(node.geometry);
        if (node.material) materials.add(node.material);
        if (node.isInstancedMesh) node.dispose();
      });
      for (const geometry of geometries) geometry.dispose();
      for (const surface of materials) surface.dispose();
      selectedSurface.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
