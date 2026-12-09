'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { crc32, deflateSync, inflateSync } = require('node:zlib');

const media = path.join(__dirname, '..', 'media');
const sheet = path.join(media, 'trail.png');
const frames = [
  ['idle', 0], ['idle', 3], ['flee', 0], ['flee', 1], ['hiss', 0], ['hiss', 1],
  ['dead', 0], ['eat', 0], ['eat', 1]
];

// The artwork only needs solid, integer-aligned rectangles on a transparent canvas.
function createCanvas() {
  return {
    getContext() {
      const { width, height } = this;
      const pixels = this.pixels = Buffer.alloc(width * height * 4);
      return {
        fillRect(x, y, w, h) {
          assert.ok(x >= 0 && y >= 0 && x + w <= width && y + h <= height);
          const color = Buffer.from(this.fillStyle.slice(1) + 'ff', 'hex');
          for (let row = y; row < y + h; row++) {
            const offset = (row * width + x) * 4;
            pixels.fill(color, offset, offset + 4 * w);
          }
        }
      };
    }
  };
}

function renderSheet() {
  const window = {};
  vm.runInNewContext(fs.readFileSync(path.join(media, 'possum.js'), 'utf8'), {
    window, document: { createElement: createCanvas }
  });
  const { width, height, draw } = window.PossumArt;
  const sheetWidth = width * frames.length;
  const stride = 1 + sheetWidth * 4; // Each PNG scanline starts with a zero filter byte.
  const rows = Buffer.alloc(height * stride);
  const seen = new Set();

  for (const [column, [pose, tick]] of frames.entries()) {
    draw({
      save() {}, restore() {},
      drawImage({ pixels }) {
        const signature = pixels.toString('base64');
        assert.ok(!seen.has(signature), `${pose} frame ${tick} must be visually distinct`);
        seen.add(signature);
        let bottom = height - 1;
        while (bottom >= 0 && !pixels.subarray(bottom * width * 4, (bottom + 1) * width * 4).some(Boolean)) bottom--;
        assert.ok(bottom >= 0, pose + ' must have visible ink');
        const dy = 44 - bottom; // The native panel puts the ground at y=45.
        for (let y = 0; y <= bottom; y++) {
          const at = (y + dy) * stride + 1 + column * width * 4;
          pixels.copy(rows, at, y * width * 4, (y + 1) * width * 4);
        }
      }
    }, pose, tick);
  }
  return { width: sheetWidth, height, rows };
}

function pngChunk(type, data) {
  const chunk = Buffer.alloc(data.length + 12);
  chunk.writeUInt32BE(data.length);
  chunk.write(type, 4, 'ascii');
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  return chunk;
}

// Run `node test/sprites.test.js --write` after editing media/possum.js.
if (process.argv.includes('--write')) {
  const { width, height, rows } = renderSheet();
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6; // Truecolor with alpha.
  fs.writeFileSync(sheet, Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'), pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(rows, { level: 9 })), pngChunk('IEND', Buffer.alloc(0))
  ]));
} else {
  test('the packaged native sheet matches every habitat pose at the ground line', () => {
    const png = fs.readFileSync(sheet);
    const { width, height, rows } = renderSheet();
    assert.equal(png.readUInt32BE(16), width);
    assert.equal(png.readUInt32BE(20), height);
    const compressed = [];
    for (let at = 8; at < png.length;) {
      const length = png.readUInt32BE(at);
      if (png.toString('ascii', at + 4, at + 8) === 'IDAT') {
        compressed.push(png.subarray(at + 8, at + 8 + length));
      }
      at += length + 12;
    }
    assert.deepEqual(inflateSync(Buffer.concat(compressed)), rows);
  });
}
