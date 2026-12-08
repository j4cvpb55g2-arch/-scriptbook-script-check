// Scan the page at a fixed bound. Refine the chosen outline in narrow source-pixel strips.
const analysisSide = 768;
const maxLinesPerDirection = 100;
const maxSuggestedPngSide = 3072;
const dark = 124;
const paper = 209;

function luminance(rgba) {
  const luma = new Uint8Array(rgba.length / 4);
  for (let index = 0; index < luma.length; index += 1) {
    const channel = index * 4;
    luma[index] = (54 * rgba[channel] + 183 * rgba[channel + 1] + 19 * rgba[channel + 2]) / 256;
  }
  return luma;
}

function boundaryLines(luma, width, height, vertical, outside) {
  const along = vertical ? height : width;
  const across = vertical ? width : height;
  const alongStride = vertical ? width : 1;
  const acrossStride = vertical ? 1 : width;
  const outsideStep = outside * acrossStride;
  const minLength = Math.max(14, Math.ceil(along * 0.075));
  const tolerance = Math.max(2, Math.round(along * 0.006));
  const clusters = [];
  let active = [];

  for (let line = 2; line < across - 2; line += 1) {
    active = active.filter(cluster => line - cluster.last <= 2);
    const offset = line * acrossStride;
    let first = -1;
    let last = -1;
    let count = 0;
    for (let cursor = 0; cursor <= along; cursor += 1) {
      const address = offset + cursor * alongStride;
      // A panel rule is dark on the edge and has paper on the outside, even if the art
      // inside is dark. Also sample past a single anti-aliased pixel.
      const edge = cursor < along && luma[address] <= dark
        && (luma[address + outsideStep] >= paper || luma[address + 2 * outsideStep] >= paper);
      if (edge) {
        if (first === -1) first = cursor;
        last = cursor;
        count += 1;
        continue;
      }
      if (first === -1 || (cursor < along && cursor - last <= 1)) continue;
      const length = last - first + 1;
      if (length >= minLength && count >= length * 0.94) {
        let cluster = active.find(item => item.last !== line
          && Math.abs(item.from / item.count - first) <= tolerance
          && Math.abs(item.to / item.count - last) <= tolerance);
        if (!cluster) {
          cluster = { from: 0, to: 0, position: 0, count: 0, last: -1 };
          active.push(cluster);
          clusters.push(cluster);
        }
        cluster.from += first;
        cluster.to += last;
        cluster.position += line;
        cluster.count += 1;
        cluster.last = line;
      }
      first = -1;
      last = -1;
      count = 0;
    }
  }

  return clusters.map(({ from, to, position, count }) => ({
    from: from / count, to: to / count, position: position / count,
  })).sort((a, b) => (b.to - b.from) - (a.to - a.from)).slice(0, maxLinesPerDirection);
}

function area(box) {
  return (box.right - box.left) * (box.bottom - box.top);
}

function overlap(a, b) {
  return Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left))
    * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
}

function splitAtGutters(boxes, start, end) {
  const lanes = [];
  let lane;
  let frontier = -Infinity;
  for (const box of [...boxes].sort((a, b) => a[start] - b[start])) {
    if (box[start] >= frontier - 1) {
      lane = [];
      lanes.push(lane);
    }
    lane.push(box);
    frontier = Math.max(frontier, box[end]);
  }
  return lanes;
}

function readingOrder(boxes) {
  let ambiguousOrder = false;
  function visit(group) {
    if (group.length < 2) return group;
    // Read through-wide bands top to bottom, then complete each right-hand column
    // before a neighboring left-hand panel that spans the same band.
    const rows = splitAtGutters(group, 'top', 'bottom');
    if (rows.length > 1) return rows.flatMap(visit);
    const columns = splitAtGutters(group, 'left', 'right');
    if (columns.length > 1) return columns.reverse().flatMap(visit);
    ambiguousOrder = true;
    return group.sort((a, b) => a.top - b.top || b.right - a.right);
  }
  return { boxes: visit(boxes), ambiguousOrder };
}

function matchSide(lines, start, end, top, bottom, tolerance) {
  let match;
  let error = Infinity;
  for (const line of lines) {
    const distances = [Math.abs(line.position - start), Math.abs(line.position - end),
      Math.abs(line.from - top), Math.abs(line.to - bottom)];
    if (distances.some(distance => distance > tolerance)) continue;
    const total = distances.reduce((sum, distance) => sum + distance);
    if (total < error) {
      error = total;
      match = line;
    }
  }
  return match;
}

export function findPanelFrames(rgba, width, height) {
  const luma = luminance(rgba);
  const topEdges = boundaryLines(luma, width, height, false, -1);
  const bottomEdges = boundaryLines(luma, width, height, false, 1);
  const leftEdges = boundaryLines(luma, width, height, true, -1);
  const rightEdges = boundaryLines(luma, width, height, true, 1);
  const tolerance = Math.max(3, Math.min(width, height) * 0.007);
  const boxes = [];

  for (const top of topEdges) {
    for (const bottom of bottomEdges) {
      if (bottom.position - top.position < height * 0.075) continue;
      if (Math.abs(top.from - bottom.from) > tolerance || Math.abs(top.to - bottom.to) > tolerance) continue;
      const left = matchSide(leftEdges, top.from, bottom.from, top.position, bottom.position, tolerance);
      const right = matchSide(rightEdges, top.to, bottom.to, top.position, bottom.position, tolerance);
      if (!left || !right) continue;
      const box = { left: left.position, top: top.position, right: right.position + 1, bottom: bottom.position + 1 };
      if (box.right - box.left < width * 0.075 || area(box) < width * height * 0.009) continue;
      boxes.push(box);
    }
  }

  // A closed box inside a larger frame often belongs to the artwork. Keep the outside outline.
  const outer = [];
  for (const box of boxes.sort((a, b) => area(b) - area(a))) {
    const enclosed = outer.some(existing => overlap(existing, box) / area(box) > 0.9);
    if (!enclosed) outer.push(box);
  }
  if (outer.length > 48) return { boxes: [], ambiguousOrder: false };
  return readingOrder(outer.filter(box => !outer.some(other => other !== box
    && overlap(box, other) / Math.min(area(box), area(other)) > 0.25
  )));
}

function analysisDimensions(image) {
  const { naturalWidth, naturalHeight } = image;
  const scale = Math.min(1, analysisSide / Math.max(naturalWidth, naturalHeight));
  return { width: Math.max(1, Math.round(naturalWidth * scale)), height: Math.max(1, Math.round(naturalHeight * scale)) };
}

export function detectPanelFrames(image) {
  const { width, height } = analysisDimensions(image);
  const analysis = document.createElement('canvas');
  analysis.width = width;
  analysis.height = height;
  try {
    const context = analysis.getContext('2d', { willReadFrequently: true });
    if (!context) return { boxes: [], ambiguousOrder: false };
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height).data;
    const { boxes, ambiguousOrder } = findPanelFrames(pixels, width, height);
    const sourceX = sample => Math.round(sample * image.naturalWidth / width);
    const sourceY = sample => Math.round(sample * image.naturalHeight / height);
    return {
      boxes: boxes.map(box => ({
        left: sourceX(box.left), top: sourceY(box.top), right: sourceX(box.right), bottom: sourceY(box.bottom),
      })),
      ambiguousOrder,
    };
  } finally {
    analysis.width = 0;
    analysis.height = 0;
  }
}

function refineEdge(context, image, box, side, scale) {
  const vertical = side === 'left' || side === 'right';
  const reverse = side === 'right' || side === 'bottom';
  const across = vertical ? image.naturalWidth : image.naturalHeight;
  const start = vertical ? box.top : box.left;
  const end = vertical ? box.bottom : box.right;
  const alongInset = Math.round((end - start) * 0.12);
  const alongStart = start + alongInset;
  const alongLength = end - start - alongInset * 2;
  const guess = box[side];
  const radius = Math.max(4, Math.ceil(3 * scale));
  if (radius > 24 || alongLength < 8) return guess;

  const from = Math.max(0, guess - radius);
  const count = Math.min(across, guess + radius + 1) - from;
  const sampleCount = Math.min(256, alongLength);
  const { canvas } = context;
  canvas.width = vertical ? count : sampleCount;
  canvas.height = vertical ? sampleCount : count;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  const crop = vertical ? [from, alongStart, count, alongLength] : [alongStart, from, alongLength, count];
  context.drawImage(image, ...crop, 0, 0, canvas.width, canvas.height);

  const luma = luminance(context.getImageData(0, 0, canvas.width, canvas.height).data);
  const lineStride = vertical ? 1 : canvas.width;
  const pixelStride = vertical ? canvas.width : 1;
  const inward = reverse ? -1 : 1;
  for (let line = reverse ? count - 2 : 1; line >= 0 && line < count; line += inward) {
    let support = 0;
    for (let pos = 0; pos < sampleCount; pos += 1) {
      const index = line * lineStride + pos * pixelStride;
      if (luma[index] <= dark && luma[index - inward * lineStride] >= paper) support += 1;
    }
    if (support >= sampleCount * 0.85) return from + line + (reverse ? 1 : 0);
  }
  return guess;
}

export function refinePanelFrame(image, box) {
  const canvas = document.createElement('canvas');
  const { width, height } = analysisDimensions(image);
  try {
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return box;
    const xScale = image.naturalWidth / width;
    const yScale = image.naturalHeight / height;
    const refined = {
      left: refineEdge(context, image, box, 'left', xScale),
      top: refineEdge(context, image, box, 'top', yScale),
      right: refineEdge(context, image, box, 'right', xScale),
      bottom: refineEdge(context, image, box, 'bottom', yScale),
    };
    if (refined.right > refined.left && refined.bottom > refined.top) return refined;
  } catch {
    return box;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
  return box;
}

export function panelRatio(box) {
  const width = box.right - box.left;
  const height = box.bottom - box.top;
  let divisor = width;
  let remainder = height;
  while (remainder > 0) [divisor, remainder] = [remainder, divisor % remainder];
  const exact = { width: width / divisor, height: height / divisor };
  const edge = Math.max(exact.width, exact.height);
  if (edge * Math.ceil(1536 / edge) <= maxSuggestedPngSide) return { ratio: exact, approximate: false };

  // Round only when an exact integer multiple would risk an unnecessarily large PNG.
  const scale = 1536 / Math.max(width, height);
  return {
    ratio: { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) },
    approximate: true,
  };
}
