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

/**
 * Prepares an uploaded image for the site: upright, at most maxSize px on its
 * longer side, transparent areas on white, saved as WebP. Returns the bytes and
 * the facts the catalogue needs.
 */
export async function prepareImage(bytes, { maxSize = 2000, quality = 82 } = {}) {
  const output = await sharp(bytes, { failOn: "error" })
    .rotate()
    .resize({ width: maxSize, height: maxSize, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .webp({ quality })
    .toBuffer({ resolveWithObject: true });
  const { width, height } = output.info;
  return { buffer: output.data, width, height, color: await dominantColor(output.data) };
}
