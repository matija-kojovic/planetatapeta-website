// Image processing for uploads and the catalogue script (scripts/build-catalog.mjs).
// No "server-only" here so the Node script can import it; it is still server code (sharp).
import sharp from "sharp";

/** Identifies the image type from its first bytes; the browser-supplied type and name are ignored. */
export function sniffImage(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png";
  const ascii = (start, end) => String.fromCharCode(...bytes.subarray(start, end));
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  return null;
}

/**
 * Wall stickers drawn in one dark colour on a light background can be printed in
 * any foil colour: no coloured pixels, a light border and some dark ink.
 */
export async function isSingleColour(input) {
  const size = 64;
  const { data } = await sharp(input).flatten({ background: "#ffffff" }).resize(size, size, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let coloured = 0, dark = 0, border = 0, borderSum = 0;
  for (let i = 0; i < size * size; i++) {
    const [r, g, b] = [data[i * 3], data[i * 3 + 1], data[i * 3 + 2]];
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (Math.max(r, g, b) - Math.min(r, g, b) > 40) coloured++;
    if (lum < 110) dark++;
    const x = i % size, y = Math.floor(i / size);
    if (x === 0 || y === 0 || x === size - 1 || y === size - 1) {
      border++;
      borderSum += lum;
    }
  }
  const total = size * size;
  return coloured / total < 0.02 && dark / total > 0.02 && borderSum / border > 200;
}

/** Dominant colour as #rrggbb, shown while the image loads. */
export async function dominantColor(input) {
  const { r, g, b } = (await sharp(input).stats()).dominant;
  return "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
}

/** Longest side of the stored image and of the thumbnail used in lists. */
const MAX_SIZE = 2000;
const THUMB_SIZE = 480;

/** Small opaque version for lists, link previews and the admin. */
const makeThumb = (input) =>
  sharp(input)
    .resize({ width: THUMB_SIZE, height: THUMB_SIZE, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .webp({ quality: 80 })
    .toBuffer();

/**
 * Prepares an uploaded image for the site: upright, at most maxSize px on its
 * longer side (never enlarged), saved as WebP, plus a thumbnail. Transparency is
 * kept, or put on white when opaque. Returns the bytes and the facts the catalogue needs.
 */
export async function prepareImage(bytes, { maxSize = MAX_SIZE, quality = 82, opaque = false } = {}) {
  const upright = sharp(bytes, { failOn: "error" }).rotate().resize({ width: maxSize, height: maxSize, fit: "inside", withoutEnlargement: true });
  const output = await (opaque ? upright.flatten({ background: "#ffffff" }) : upright)
    .webp({ quality })
    .toBuffer({ resolveWithObject: true });
  const { width, height } = output.info;
  const thumb = await makeThumb(output.data);
  return { buffer: output.data, thumb, width, height, color: await dominantColor(thumb) };
}

const median = (values) => values.sort((a, b) => a - b)[values.length >> 1];

/**
 * Prepares a sticker drawn in one colour for "boja po izboru": the ink becomes
 * black, everything else transparent, with the original soft edges. How opaque a
 * pixel is follows how far its colour is from the background towards the ink, so
 * gaps inside the drawing are open and no light fringe is left around it.
 *
 * problem says why the result cannot be offered in other colours, or is null.
 */
export async function prepareFoil(bytes, { maxSize = MAX_SIZE } = {}) {
  const { data, info } = await sharp(bytes, { failOn: "error" })
    .rotate()
    .resize({ width: maxSize, height: maxSize, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .toColourspace("srgb")
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const count = width * height;
  const luminance = (i) => 0.2126 * data[i * 3] + 0.7152 * data[i * 3 + 1] + 0.0722 * data[i * 3 + 2];

  // Background: the usual colour among the lightest pixels.
  let lightest = 0;
  for (let i = 0; i < count; i++) lightest = Math.max(lightest, luminance(i));
  const light = [];
  for (let i = 0; i < count; i++) if (luminance(i) > lightest - 25) light.push(i);
  const paper = [0, 1, 2].map((c) => median(light.map((i) => data[i * 3 + c])));

  // Ink: the usual colour of what is drawn, without the lighter pixels of its soft edges.
  const distances = new Float32Array(count);
  const drawn = [];
  for (let i = 0; i < count; i++) {
    distances[i] = Math.hypot(paper[0] - data[i * 3], paper[1] - data[i * 3 + 1], paper[2] - data[i * 3 + 2]);
    if (distances[i] > 60) drawn.push(distances[i]);
  }
  if (!drawn.length) return { ...(await prepareImage(bytes, { maxSize })), problem: "Crtež se ne razlikuje dovoljno od pozadine." };
  const typical = drawn.sort((a, b) => a - b)[Math.floor(drawn.length * 0.6)];
  const inked = [];
  for (let i = 0; i < count; i++) if (distances[i] > typical * 0.85) inked.push(i);
  const ink = [0, 1, 2].map((c) => median(inked.map((i) => data[i * 3 + c])));
  const axis = [0, 1, 2].map((c) => paper[c] - ink[c]);
  const length2 = axis.reduce((sum, v) => sum + v * v, 0);
  if (length2 < 60 * 60) return { ...(await prepareImage(bytes, { maxSize })), problem: "Crtež se ne razlikuje dovoljno od pozadine." };

  const alpha = Buffer.alloc(count);
  const foreign = new Uint8Array(count); // colours that are neither background, ink, nor a mix of the two
  for (let i = 0; i < count; i++) {
    const d = [0, 1, 2].map((c) => paper[c] - data[i * 3 + c]);
    const t = (d[0] * axis[0] + d[1] * axis[1] + d[2] * axis[2]) / length2;
    const off = Math.hypot(d[0] - t * axis[0], d[1] - t * axis[1], d[2] - t * axis[2]);
    if (off > 60) foreign[i] = 1;
    // The ends are cut a little, so compression noise is neither a haze nor a hole.
    alpha[i] = Math.round(255 * Math.min(1, Math.max(0, (t - 0.12) / 0.74)));
  }
  clearFrame(alpha, width, height);

  // Half-opaque areas (not edges) mean shading, a photo or an uneven background.
  let covered = 0;
  let shaded = 0;
  let strange = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (alpha[i] > 127) covered++;
      // JPEG blurs colours along edges, so only whole areas of another colour count.
      if (foreign[i] && x > 2 && y > 2 && x < width - 3 && y < height - 3 && foreign[i - 3] && foreign[i + 3] && foreign[i - 3 * width] && foreign[i + 3 * width]) strange++;
      if (alpha[i] < 40 || alpha[i] > 215 || x < 2 || y < 2 || x >= width - 2 || y >= height - 2) continue;
      const around = [alpha[i - 2], alpha[i + 2], alpha[i - 2 * width], alpha[i + 2 * width]];
      if (Math.max(...around) - Math.min(...around) < 60) shaded++;
    }
  }
  const pixels = Buffer.alloc(count * 4);
  for (let i = 0; i < count; i++) pixels[i * 4 + 3] = alpha[i];
  const buffer = await sharp(pixels, { raw: { width, height, channels: 4 } }).webp({ quality: 82, alphaQuality: 100 }).toBuffer();

  let problem = null;
  if (covered < count * 0.002) problem = "Na slici skoro da nema crteža.";
  else if (covered > count * 0.97) problem = "Crtež nije odvojen od pozadine.";
  else if (strange > count * 0.005) problem = "Slika ima više boja, pa ne može da se štampa u jednoj boji po izboru.";
  else if (shaded > covered * 0.06) problem = "Slika ima senke, prelaze ili neujednačenu pozadinu, pa izbor boje ne bi bio veran.";
  if (problem) return { ...(await prepareImage(bytes, { maxSize })), problem, checks: { covered: covered / count, shaded: shaded / covered, strange: strange / count } };
  return { buffer, thumb: await makeThumb(buffer), width, height, color: "#ffffff", problem: null, checks: { covered: covered / count, shaded: shaded / covered, strange: strange / count } };
}

/** Erases a thin line running along an edge of the picture (a leftover frame), never the drawing itself. */
function clearFrame(alpha, width, height) {
  const lines = [
    [height, (n, k) => n * width + k], // left
    [height, (n, k) => n * width + width - 1 - k], // right
    [width, (n, k) => k * width + n], // top
    [width, (n, k) => (height - 1 - k) * width + n], // bottom
  ];
  const DEPTH = 6;
  for (const [length, at] of lines) {
    const filled = (k) => {
      let n = 0;
      for (let i = 0; i < length; i++) if (alpha[at(i, k)] > 25) n++;
      return n / length;
    };
    let last = -1;
    for (let k = 0; k < DEPTH; k++) if (filled(k) > 0.6) last = k;
    // Only when the picture is nearly empty right behind the line: otherwise it belongs to the drawing.
    if (last < 0 || filled(last + 2) > 0.25 || filled(last + 3) > 0.25) continue;
    for (let k = 0; k <= last + 1; k++) for (let i = 0; i < length; i++) alpha[at(i, k)] = 0;
  }
}
