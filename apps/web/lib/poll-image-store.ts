import "server-only";

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

// Poll pictures are kept as files next to the workspace data so poll records stay small.
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const URL_PREFIX = "/api/poll-images/";
const FILE_NAME = /^[a-f0-9]{64}\.(webp|jpg|png|gif)$/;
const EXTENSIONS: Record<string, string> = { "image/gif": "gif", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

function imageDirectory() {
  const dataFile = process.env.TRAPIT_DATA_FILE?.trim();
  const dataDirectory = dataFile
    ? path.dirname(dataFile)
    : process.env.TRAPIT_DATA_DIR?.trim()
      || (process.env.NODE_ENV === "production" ? path.join(path.sep, "var", "lib", "trapit") : path.join(process.cwd(), "data"));
  return path.join(dataDirectory, "poll-images");
}

export async function storePollImage(value: string | null | undefined) {
  if (!value) return null;
  if (value.startsWith(URL_PREFIX) && FILE_NAME.test(value.slice(URL_PREFIX.length))) return value;

  const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([a-z0-9+/]+={0,2})$/i.exec(value);
  const bytes = match ? Buffer.from(match[2], "base64") : null;
  if (!match || !bytes?.length || bytes.length > MAX_IMAGE_BYTES) {
    throw new Error("Choose a valid image up to 2 MB.");
  }

  const name = `${createHash("sha256").update(bytes).digest("hex")}.${EXTENSIONS[match[1].toLowerCase()]}`;
  await mkdir(imageDirectory(), { recursive: true });
  try {
    await writeFile(path.join(imageDirectory(), name), bytes, { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  return `${URL_PREFIX}${name}`;
}

export async function readPollImage(name: string) {
  const extension = FILE_NAME.exec(name)?.[1];
  if (!extension) return null;
  try {
    const bytes = await readFile(path.join(imageDirectory(), name));
    return { bytes, contentType: Object.keys(EXTENSIONS).find((type) => EXTENSIONS[type] === extension)! };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
