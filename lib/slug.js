const SERBIAN = { č: "c", ć: "c", ž: "z", š: "s", đ: "dj", Č: "c", Ć: "c", Ž: "z", Š: "s", Đ: "dj" };

/** "Dečiji stiker 07" → "deciji-stiker-07" */
export function slugify(text) {
  return String(text)
    .replace(/[čćžšđČĆŽŠĐ]/g, (ch) => SERBIAN[ch])
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 60)
    .replace(/^-+|-+$/g, "");
}
