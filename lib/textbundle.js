import fg from "fast-glob";
import path from "path";
import fs from "fs/promises";

export async function findTextbundles(inputDir) {
  // Find folders ending with .textbundle
  const matches = await fg(["**/*.textbundle"], {
    cwd: inputDir,
    onlyDirectories: true,
    dot: false,
    unique: true
  });

  // Normalize to absolute folder paths
  return matches.map((rel) => ({
    rel,
    abs: path.join(inputDir, rel)
  }));
}

export async function readTextMd(textbundleAbsPath) {
  const textMdPath = path.join(textbundleAbsPath, "text.md");
  const md = await fs.readFile(textMdPath, "utf8");
  return { textMdPath, md };
}
