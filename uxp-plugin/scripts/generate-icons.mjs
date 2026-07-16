import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { deflateSync } from "node:zlib";

const pluginRoot = path.resolve(import.meta.dirname, "..");
const assetRoot = path.join(pluginRoot, "assets");
const sampleGrid = 4;

function clampByte(value) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function rgba(red, green, blue, alpha) {
  return [clampByte(red), clampByte(green), clampByte(blue), clampByte(alpha)];
}

function setPixel(pixels, width, x, y, color) {
  const offset = (y * width + x) * 4;
  pixels[offset] = color[0];
  pixels[offset + 1] = color[1];
  pixels[offset + 2] = color[2];
  pixels[offset + 3] = color[3];
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data = Buffer.alloc(0)) {
  const typeBytes = Buffer.from(type, "ascii");
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  typeBytes.copy(chunk, 4);
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 8 + data.length);
  return chunk;
}

function encodePng(width, height, pixels) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const stride = width * 4;
  const scanlines = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const targetOffset = y * (stride + 1);
    scanlines[targetOffset] = 0;
    Buffer.from(pixels.buffer, pixels.byteOffset + y * stride, stride).copy(scanlines, targetOffset + 1);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(scanlines, { level: 9 })),
    pngChunk("IEND"),
  ]);
}

function roundedRectangleContains(x, y, left, top, right, bottom, radius) {
  const closestX = Math.max(left + radius, Math.min(right - radius, x));
  const closestY = Math.max(top + radius, Math.min(bottom - radius, y));
  const dx = x - closestX;
  const dy = y - closestY;
  return dx * dx + dy * dy <= radius * radius;
}

function segmentDistance(x, y, start, end) {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const lengthSquared = dx * dx + dy * dy;
  const ratio = lengthSquared === 0
    ? 0
    : Math.max(0, Math.min(1, ((x - start[0]) * dx + (y - start[1]) * dy) / lengthSquared));
  const projectedX = start[0] + ratio * dx;
  const projectedY = start[1] + ratio * dy;
  return Math.hypot(x - projectedX, y - projectedY);
}

function layersGlyphContains(x, y, size, strokeWidth) {
  const points = {
    top: [size * 0.5, size * 0.255],
    rightTop: [size * 0.745, size * 0.38],
    centerTop: [size * 0.5, size * 0.505],
    leftTop: [size * 0.255, size * 0.38],
    leftMiddle: [size * 0.255, size * 0.505],
    centerMiddle: [size * 0.5, size * 0.63],
    rightMiddle: [size * 0.745, size * 0.505],
    leftBottom: [size * 0.255, size * 0.63],
    centerBottom: [size * 0.5, size * 0.755],
    rightBottom: [size * 0.745, size * 0.63],
  };
  const segments = [
    [points.top, points.rightTop],
    [points.rightTop, points.centerTop],
    [points.centerTop, points.leftTop],
    [points.leftTop, points.top],
    [points.leftMiddle, points.centerMiddle],
    [points.centerMiddle, points.rightMiddle],
    [points.leftBottom, points.centerBottom],
    [points.centerBottom, points.rightBottom],
  ];
  return segments.some(([start, end]) => segmentDistance(x, y, start, end) <= strokeWidth / 2);
}

function coverageFor(pixelX, pixelY, predicate) {
  let covered = 0;
  for (let sampleY = 0; sampleY < sampleGrid; sampleY += 1) {
    for (let sampleX = 0; sampleX < sampleGrid; sampleX += 1) {
      const x = pixelX + (sampleX + 0.5) / sampleGrid;
      const y = pixelY + (sampleY + 0.5) / sampleGrid;
      if (predicate(x, y)) covered += 1;
    }
  }
  return covered / (sampleGrid * sampleGrid);
}

async function renderPluginIcon(size, target) {
  const pixels = new Uint8Array(size * size * 4);
  const margin = size / 24;
  const radius = size * 0.27;
  const strokeWidth = size * 0.058;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const backgroundCoverage = coverageFor(x, y, (sampleX, sampleY) => roundedRectangleContains(
        sampleX,
        sampleY,
        margin,
        margin,
        size - margin,
        size - margin,
        radius,
      ));
      if (backgroundCoverage === 0) continue;
      const gradient = Math.max(0, Math.min(1, (x + y) / (2 * (size - 1))));
      let red = 164 + (109 - 164) * gradient;
      let green = 150 + (90 - 150) * gradient;
      let blue = 255 + (241 - 255) * gradient;
      const glyphCoverage = coverageFor(x, y, (sampleX, sampleY) => layersGlyphContains(
        sampleX,
        sampleY,
        size,
        strokeWidth,
      ));
      red += (255 - red) * glyphCoverage;
      green += (255 - green) * glyphCoverage;
      blue += (255 - blue) * glyphCoverage;
      setPixel(pixels, size, x, y, rgba(red, green, blue, backgroundCoverage * 255));
    }
  }
  await writeFile(target, encodePng(size, size, pixels));
}

async function renderPanelIcon(size, color, target) {
  const pixels = new Uint8Array(size * size * 4);
  const strokeWidth = size * 0.073;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const coverage = coverageFor(x, y, (sampleX, sampleY) => layersGlyphContains(
        sampleX,
        sampleY,
        size,
        strokeWidth,
      ));
      if (coverage > 0) setPixel(
        pixels,
        size,
        x,
        y,
        rgba(color[0], color[1], color[2], coverage * 255),
      );
    }
  }
  await writeFile(target, encodePng(size, size, pixels));
}

await mkdir(assetRoot, { recursive: true });
await Promise.all([
  renderPluginIcon(24, path.join(assetRoot, "plugin-icon.png")),
  renderPluginIcon(48, path.join(assetRoot, "plugin-icon@2x.png")),
  renderPanelIcon(23, [238, 240, 247], path.join(assetRoot, "panel-icon-dark.png")),
  renderPanelIcon(46, [238, 240, 247], path.join(assetRoot, "panel-icon-dark@2x.png")),
  renderPanelIcon(23, [42, 45, 54], path.join(assetRoot, "panel-icon-light.png")),
  renderPanelIcon(46, [42, 45, 54], path.join(assetRoot, "panel-icon-light@2x.png")),
]);

console.log("Overlayer UXP icons generated: plugin 24/48 px, panel 23/46 px for dark and light themes.");
