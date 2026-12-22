import { libraryCoverBytes, libraryCoverDimension } from "./library";

export async function prepareLibraryCover(source: string | File) {
  if (typeof source !== "string" && (source.size > 10_485_760 || !/^image\/(png|webp|jpeg)$/.test(source.type)))
    throw new Error("Choose a JPEG, PNG or WebP under 10 MB.");
  const bitmap = await createImageBitmap(typeof source === "string" ? await (await fetch(source)).blob() : source);
  try {
    const scale = Math.min(1, libraryCoverDimension / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not prepare the cover.");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const encode = (quality: number) => canvas.toDataURL("image/jpeg", quality).split(",", 2)[1];
    const cover = encode(0.78);
    return cover.length <= 4 * Math.ceil(libraryCoverBytes / 3) ? cover : encode(0.6);
  } finally {
    bitmap.close();
  }
}

export async function prepare(file: File, rotate = false, maxDimension = 1500) {
  if (file.size > 10485760 || !/^image\/(png|webp|jpeg)$/.test(file.type))
    throw Error("Choose a PNG, JPG or WebP up to 10 MB.");
  const im = await createImageBitmap(file, { imageOrientation: "from-image" });
  const c = document.createElement("canvas"),
    s = Math.min(1, maxDimension / Math.max(im.width, im.height));
  c.width = (rotate ? im.height : im.width) * s;
  c.height = (rotate ? im.width : im.height) * s;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, c.width, c.height);
  if (rotate) {
    ctx.translate(c.width, 0);
    ctx.rotate(Math.PI / 2);
  }
  ctx.filter = "contrast(115%)";
  ctx.drawImage(im, 0, 0, im.width * s, im.height * s);
  im.close();
  return c.toDataURL("image/jpeg", 0.86);
}
