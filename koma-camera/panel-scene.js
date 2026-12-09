import * as Three from './vendor/three.module.min.js';
import { applyCamera } from './camera.js';
import { buildFloor, buildMannequin, lightScene } from './scene.js';

export const fullPageFrame = Object.freeze({ left: 0, top: 0, width: 1, height: 1 });

function rasterSize(width, height, max) {
  const scale = Math.min(1, max / Math.max(1, width, height));
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
}

function png(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      canvas.width = 0;
      canvas.height = 0;
      if (blob) resolve(blob);
      else reject(new Error('Unable to encode panel layer'));
    }, 'image/png');
  });
}

export function createPanelScene() {
  const renderer = new Three.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true, powerPreference: 'low-power' });
  renderer.setClearColor(0, 0);
  const camera = new Three.PerspectiveCamera(43, 1, 0.07, 60);
  const ground = new Three.Scene();
  lightScene(ground);
  ground.add(...buildFloor());
  const figures = new Three.Scene();
  lightScene(figures);
  const rigs = [];
  const offset = new Three.Vector3();
  const projection = new Three.Matrix4();
  const ray = new Three.Raycaster();
  const clip = new Three.Vector2();

  function prepare(state, frame, expanded) {
    applyCamera(camera, state.camera, state.ratio, state.anchor);
    for (const [index, { subject, placement }] of state.people.entries()) {
      if (!rigs[index]) {
        rigs[index] = buildMannequin();
        figures.add(rigs[index].rig);
      }
      const model = rigs[index];
      model.update(subject);
      if (placement) {
        offset.set(placement.right, placement.up, 0).applyQuaternion(camera.quaternion);
        model.rig.position.add(offset);
      }
      model.rig.updateMatrixWorld(true);
    }
    if (expanded) {
      // Map the panel's original clip rectangle to its location within the page.
      projection.set(frame.width, 0, 0, frame.left * 2 + frame.width - 1,
        0, frame.height, 0, 1 - frame.top * 2 - frame.height,
        0, 0, 1, 0,
        0, 0, 0, 1);
      camera.projectionMatrix.premultiply(projection);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    }
  }

  function renderTo(scene, canvas, [width, height]) {
    if (renderer.domElement.width !== width || renderer.domElement.height !== height) {
      renderer.setSize(width, height, false);
    }
    renderer.render(scene, camera);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(renderer.domElement, 0, 0);
  }

  return {
    get surface() { return renderer.domElement; },
    preview(state, frame, floorCanvas, figureCanvas, pageBox, breakout) {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const width = pageBox.width * dpr;
      const height = pageBox.height * dpr;
      const panelSize = rasterSize(width * frame.width, height * frame.height, 560);
      prepare(state, frame, false);
      renderTo(ground, floorCanvas, panelSize);
      if (breakout) prepare(state, frame, true);
      renderTo(figures, figureCanvas, breakout ? rasterSize(width, height, 800) : panelSize);
    },
    async capture(state, frame, pictureSize) {
      const raster = document.createElement('canvas');
      const floor = document.createElement('canvas');
      const outside = document.createElement('canvas');
      const width = pictureSize.width * 2;
      const height = pictureSize.height * 2;
      const panelSize = rasterSize(width * frame.width, height * frame.height, 1280);
      prepare(state, frame, false);
      renderTo(ground, floor, panelSize);
      renderTo(figures, raster, panelSize);
      prepare(state, frame, true);
      renderTo(figures, outside, rasterSize(width, height, 1400));
      const [model, groundLayer, outsideLayer] = await Promise.all([png(raster), png(floor), png(outside)]);
      return { model, ground: groundLayer, outside: outsideLayer };
    },
    hit(state, frame, rect, clientX, clientY) {
      prepare(state, frame, false);
      clip.set((clientX - rect.left) * 2 / rect.width - 1, 1 - (clientY - rect.top) * 2 / rect.height);
      ray.setFromCamera(clip, camera);
      const owner = new Map();
      for (const [index, model] of rigs.entries()) for (const mesh of model.surfaces) owner.set(mesh, index);
      const [hit] = ray.intersectObjects([...owner.keys()], false);
      if (!hit) return;
      const depth = -hit.point.applyMatrix4(camera.matrixWorldInverse).z;
      if (depth >= camera.near && depth <= camera.far) return { index: owner.get(hit.object), depth };
    },
    dispose() {
      const geometries = new Set();
      const materials = new Set();
      for (const world of [ground, figures]) world.traverse(object => {
        if (object.geometry) geometries.add(object.geometry);
        if (object.material) materials.add(object.material);
        if (object.isInstancedMesh) object.dispose();
      });
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
