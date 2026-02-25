import { recipeType } from "./recipe.js";

// Registry of supported content normalizers
// Each entry provides: { type, zodSchema, buildPrompt }
const registry = new Map();
registry.set("recipe", recipeType);

export function getSupportedTypes() {
  return Array.from(registry.keys());
}

export function getNormalizer(type) {
  const entry = registry.get(type);
  if (!entry) {
    throw new Error(
      `Unknown type: ${type}. Supported types: ${getSupportedTypes().join(", ")}`
    );
  }
  return entry;
}
