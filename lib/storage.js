import fs from "fs/promises";
import path from "path";

export async function loadMaster(outputFile) {
  try {
    const txt = await fs.readFile(outputFile, "utf8");
    const parsed = JSON.parse(txt);
    if (!Array.isArray(parsed)) throw new Error("Master JSON is not an array");
    return parsed;
  } catch (e) {
    // If not found or invalid, start fresh
    return [];
  }
}

export async function saveMaster(outputFile, recipesArray) {
  await fs.mkdir(path.dirname(outputFile), { recursive: true });
  const tmp = `${outputFile}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(recipesArray, null, 2), "utf8");
  await fs.rename(tmp, outputFile);
}

export function upsertBySourceId(master, recipeObj) {
  const idx = master.findIndex((r) => r.source_id === recipeObj.source_id);
  if (idx >= 0) {
    master[idx] = recipeObj;
  } else {
    master.push(recipeObj);
  }
  return master;
}
