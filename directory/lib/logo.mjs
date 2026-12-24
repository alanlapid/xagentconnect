/**
 * A logo is accepted as a PNG and never republished as it came: the pixels are unpacked, measured and packed
 * again with only the parts that draw them. Text, profiles, animation and trailing bytes stay behind.
 */
import { crc32, deflateSync, inflateSync } from "node:zlib";

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
export const MAX_BYTES = 256 * 1024;

const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]), out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
};

/** Returns the clean PNG. Throws an Error whose message is safe to show. */
export function cleanLogo(file) {
  const bad = (m) => { throw new Error(m); };
  if (file.length > MAX_BYTES) bad("The logo is larger than 256 KB.");
  if (file.length < 57 || !file.subarray(0, 8).equals(SIGNATURE)) bad("The logo is not a PNG file.");
  const kept = {}, data = [];
  let at = 8, end = false;
  while (!end) {
    if (at + 12 > file.length) bad("The logo file is cut short.");
    const size = file.readUInt32BE(at), type = file.toString("latin1", at + 4, at + 8);
    if (size > file.length - at - 12) bad("The logo file is cut short.");
    const body = file.subarray(at + 8, at + 8 + size);
    if (crc32(file.subarray(at + 4, at + 8 + size)) !== file.readUInt32BE(at + 8 + size)) bad("The logo file is damaged.");
    if (at === 8 ? type !== "IHDR" || size !== 13 : type === "IHDR") bad("The logo file is damaged.");
    if (type === "acTL") bad("The logo is animated. Use a still image.");
    if (type === "IDAT") data.push(body);
    else if (["IHDR", "PLTE", "tRNS"].includes(type)) { if (kept[type]) bad("The logo file is damaged."); kept[type] = body; }
    else if (type === "IEND") end = true;
    else if (!(type.charCodeAt(0) & 32)) bad("The logo file has a part that the PNG standard does not define.");
    at += size + 12;
  }
  if (at !== file.length) bad("The logo file has more data after the image.");
  const head = kept.IHDR, width = head.readUInt32BE(0), height = head.readUInt32BE(4), channels = CHANNELS[head[9]];
  if (width !== height || width < 128 || width > 1024) bad("The logo has to be square, from 128 to 1024 pixels a side.");
  if (head[8] !== 8 || !channels || head[10] || head[11] || head[12]) bad("Save the logo as an 8-bit PNG without interlacing.");
  const colours = (kept.PLTE?.length ?? 0) / 3;
  if (head[9] === 3 ? !colours || colours % 1 || colours > 256 : kept.PLTE && (head[9] === 0 || head[9] === 4 || colours % 1 || colours > 256)) bad("The logo has a wrong palette.");
  if (kept.tRNS && !(head[9] === 3 ? kept.tRNS.length <= colours : kept.tRNS.length === { 0: 2, 2: 6 }[head[9]])) bad("The logo has a wrong transparency table.");
  const row = 1 + width * channels, expected = row * height;
  let pixels;
  try { pixels = inflateSync(Buffer.concat(data), { maxOutputLength: expected }); } catch { bad("The logo's pixels do not match its size."); }
  if (pixels.length !== expected) bad("The logo's pixels do not match its size.");
  for (let y = 0; y < height; y++) {
    if (pixels[y * row] > 4) bad("The logo file is damaged.");
    if (head[9] === 3 && pixels[y * row] === 0) for (let x = 1; x < row; x++) if (pixels[y * row + x] >= colours) bad("The logo has a wrong palette.");
  }
  const out = Buffer.concat([SIGNATURE, chunk("IHDR", head), ...(head[9] === 3 ? [chunk("PLTE", kept.PLTE)] : []),
    ...(kept.tRNS ? [chunk("tRNS", kept.tRNS)] : []), chunk("IDAT", deflateSync(pixels, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
  if (out.length > MAX_BYTES) bad("The logo is larger than 256 KB.");
  return out;
}
