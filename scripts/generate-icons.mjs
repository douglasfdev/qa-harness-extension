/**
 * Generate QA Harness extension icons (16, 32, 48, 128 px).
 *
 * Design: rounded blue square (#4285f4) containing a white shield with a
 * blue checkmark — a simple, recognizable QA / verified-test motif that
 * stays legible at 16 px in the browser toolbar.
 *
 * Uses Node built-ins only (`fs`, `zlib`) — no external dependencies, no
 * canvas/native modules. Run from the project root:
 *
 *   node scripts/generate-icons.mjs
 */

import { deflateSync } from 'node:zlib';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SIZES = [16, 32, 48, 128];

const BG = [0x42, 0x85, 0xf4]; // #4285f4 brand blue
const SHIELD = [0xff, 0xff, 0xff]; // #ffffff
const CHECK = [0x1a, 0x73, 0xe8]; // #1a73e8 (readable blue on white)

// ============================================================================
// Minimal PNG encoder (RGBA, 8-bit, filter 0)
// ============================================================================

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0; // compression: deflate
  ihdr[11] = 0; // filter method
  ihdr[12] = 0; // interlace: none

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // filter type: none
    Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(raw, y * stride + 1);
  }
  const idat = deflateSync(raw, { level: 9 });

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ============================================================================
// Geometry (normalized 0..1 icon space)
// ============================================================================

// Rounded square background, inset slightly so the icon has breathing room.
const BG_MARGIN = 0.02;
const BG_RADIUS = 0.2;

function insideRoundedRect(px, py, x, y, w, h, r) {
  const qx = Math.abs(px - (x + w / 2)) - (w / 2 - r);
  const qy = Math.abs(py - (y + h / 2)) - (h / 2 - r);
  return Math.max(qx, 0) ** 2 + Math.max(qy, 0) ** 2 <= r * r;
}

// Shield polygon built from a flat top with rounded corners and curved sides
// tapering to a single point at the bottom.
function buildShieldPolygon() {
  const x0 = 0.2;
  const x1 = 0.8;
  const yTop = 0.145;
  const yShoulder = 0.47;
  const yTip = 0.885;
  const r = 0.09;
  const cx = 0.5;
  const points = [];

  const arc = (centerX, centerY, radius, fromDeg, toDeg, steps) => {
    for (let i = 0; i <= steps; i++) {
      const a = ((fromDeg + ((toDeg - fromDeg) * i) / steps) * Math.PI) / 180;
      points.push([centerX + Math.cos(a) * radius, centerY + Math.sin(a) * radius]);
    }
  };
  const quad = (p0, ctrl, p1, steps) => {
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const mt = 1 - t;
      points.push([
        mt * mt * p0[0] + 2 * mt * t * ctrl[0] + t * t * p1[0],
        mt * mt * p0[1] + 2 * mt * t * ctrl[1] + t * t * p1[1],
      ]);
    }
  };

  // Top-left corner (from left edge up to top edge)
  arc(x0 + r, yTop + r, r, 180, 270, 8);
  // Top-right corner
  arc(x1 - r, yTop + r, r, 270, 360, 8);
  // Right side down to the shoulder
  points.push([x1, yShoulder]);
  // Right curve to bottom tip
  quad([x1, yShoulder], [x1, 0.69], [cx, yTip], 14);
  // Left curve back up to the shoulder
  quad([cx, yTip], [x0, 0.69], [x0, yShoulder], 14);
  return points;
}

const SHIELD_POLYGON = buildShieldPolygon();

function insidePolygon(px, py, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][0];
    const yi = polygon[i][1];
    const xj = polygon[j][0];
    const yj = polygon[j][1];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

// Distance from point to a line segment.
function distToSegment(px, py, x1, y1, x2, y2) {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const wx = px - x1;
  const wy = py - y1;
  const lenSq = vx * vx + vy * vy;
  let t = lenSq === 0 ? 0 : (wx * vx + wy * vy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const dx = px - (x1 + t * vx);
  const dy = py - (y1 + t * vy);
  return Math.sqrt(dx * dx + dy * dy);
}

const CHECK_POINTS = [
  [0.35, 0.5],
  [0.455, 0.605],
  [0.66, 0.37],
];

function insideCheckmark(px, py, halfStroke) {
  for (let i = 0; i < CHECK_POINTS.length - 1; i++) {
    const [x1, y1] = CHECK_POINTS[i];
    const [x2, y2] = CHECK_POINTS[i + 1];
    if (distToSegment(px, py, x1, y1, x2, y2) <= halfStroke) return true;
  }
  return false;
}

// ============================================================================
// Rasterizer (box-filtered supersampling)
// ============================================================================

function sampleIcon(px, py, halfStroke) {
  // Returns [r, g, b, a] for a single sample point.
  if (!insideRoundedRect(px, py, BG_MARGIN, BG_MARGIN, 1 - 2 * BG_MARGIN, 1 - 2 * BG_MARGIN, BG_RADIUS)) {
    return null; // transparent
  }
  if (!insidePolygon(px, py, SHIELD_POLYGON)) {
    return BG;
  }
  return insideCheckmark(px, py, halfStroke) ? CHECK : SHIELD;
}

function renderIcon(size) {
  const ss = size <= 48 ? 8 : 6;
  // Minimum stroke thickness keeps the check crisp at 16 px.
  const halfStroke = Math.max(0.045, 0.9 / size);
  const out = new Uint8Array(size * size * 4);
  const samples = ss * ss;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let aSum = 0;

      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const px = (x + (sx + 0.5) / ss) / size;
          const py = (y + (sy + 0.5) / ss) / size;
          const color = sampleIcon(px, py, halfStroke);
          if (!color) continue;
          // Opaque coverage accumulation; alpha is derived from hit count so
          // partially covered edge pixels keep their true (un-darkened) hue.
          rSum += color[0];
          gSum += color[1];
          bSum += color[2];
          aSum += 1;
        }
      }

      const idx = (y * size + x) * 4;
      if (aSum === 0) {
        out[idx] = out[idx + 1] = out[idx + 2] = out[idx + 3] = 0;
      } else {
        out[idx] = Math.round(rSum / aSum);
        out[idx + 1] = Math.round(gSum / aSum);
        out[idx + 2] = Math.round(bSum / aSum);
        out[idx + 3] = Math.round((aSum / samples) * 255);
      }
    }
  }
  return out;
}

// ============================================================================
// Main
// ============================================================================

const outputDir = resolve(ROOT, 'icons');
mkdirSync(outputDir, { recursive: true });

for (const size of SIZES) {
  const rgba = renderIcon(size);
  const png = encodePNG(size, size, rgba);
  const filePath = resolve(outputDir, `icon${size}.png`);
  writeFileSync(filePath, png);

  // Parse IHDR back from the written file to prove it is a real PNG.
  const written = readFileSync(filePath);
  const signatureOk = written
    .subarray(0, 8)
    .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (!signatureOk || written.subarray(12, 16).toString('ascii') !== 'IHDR') {
    throw new Error(`icon${size}.png is not a valid PNG`);
  }
  const ihdrWidth = written.readUInt32BE(16);
  const ihdrHeight = written.readUInt32BE(20);
  if (ihdrWidth !== size || ihdrHeight !== size) {
    throw new Error(`icon${size}.png has wrong dimensions ${ihdrWidth}x${ihdrHeight}`);
  }
  console.log(`icons/icon${size}.png  ${written.length} bytes  ${ihdrWidth}x${ihdrHeight}`);
}
console.log('Done.');
