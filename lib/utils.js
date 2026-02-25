import crypto from "crypto";
import path from "path";

export function sha256Short(input) {
  return crypto.createHash("sha256").update(input).digest("hex").slice(0, 16);
}

export function normalizeRelPath(p) {
  // Ensure consistent separators across OS
  return p.split(path.sep).join("/");
}
