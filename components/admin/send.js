// Requests and image handling shared by the admin screens for designs.

/** Sends JSON or a form; answers { ok, data } or { ok: false, error }. Success only when the server confirmed it. */
export async function send(method, url, body) {
  try {
    const isForm = body instanceof FormData;
    const response = await fetch(url, {
      method,
      headers: body && !isForm ? { "Content-Type": "application/json" } : undefined,
      body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
    });
    if (response.status === 401) return { ok: false, error: "Prijava je istekla. Prijavite se ponovo, pa ponovite izmenu." };
    const data = await response.json().catch(() => null);
    if (response.ok && data) return { ok: true, data };
    return { ok: false, error: data?.error || "Čuvanje nije uspelo." };
  } catch {
    return { ok: false, error: "Nema odgovora servera, pa ne znamo da li je izmena sačuvana. Osvežite stranicu i proverite." };
  }
}

const MAX_SIDE = 2000;
const UPLOAD_LIMIT = 4 * 1024 * 1024;

/** Shrinks a large picture in the browser so it fits the upload limit. Transparency is kept. Throws a readable error. */
export async function shrink(file) {
  let result = file;
  if (file.size > 1.5 * 1024 * 1024) {
    const bitmap = await createImageBitmap(file).catch(() => {
      throw new Error("slika ne može da se pročita");
    });
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    // Browsers that cannot write WebP answer with PNG, which keeps transparency as well.
    const type = file.type === "image/jpeg" ? "image/jpeg" : "image/webp";
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, 0.92));
    if (!blob) throw new Error("slika ne može da se pročita");
    result = new File([blob], `slika.${blob.type.split("/")[1]}`, { type: blob.type });
  }
  if (result.size > UPLOAD_LIMIT) throw new Error("slika je prevelika (najviše 4 MB)");
  return result;
}
