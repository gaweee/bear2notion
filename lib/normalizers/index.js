/**
 * Normalizer registry - Central registry for all content type normalizers
 * 
 * This module maintains a map of available content normalizers.
 * Each normalizer provides: { type, zodSchema, buildPrompt }
 * 
 * To add a new content type:
 * 1. Create lib/schemas/[type].js with Zod schemas
 * 2. Create lib/normalizers/[type].js with buildPrompt function
 * 3. Import and register here
 */

import { recipeNormalizer } from "./recipe.js";

// Registry of supported content normalizers
const registry = new Map();

// Register all normalizers
registry.set("recipe", recipeNormalizer);

/**
 * Get list of all supported content types
 */
export function getSupportedTypes() {
  return Array.from(registry.keys());
}

/**
 * Get normalizer configuration for a content type
 * @param {string} type - Content type identifier
 * @returns {Object} Normalizer object with { type, zodSchema, buildPrompt }
 * @throws {Error} If type is not registered
 */
export function getNormalizer(type) {
  const entry = registry.get(type);
  if (!entry) {
    throw new Error(
      `Unknown type: ${type}. Supported types: ${getSupportedTypes().join(", ")}`
    );
  }
  return entry;
}

/**
 * Register a custom normalizer (for testing or extensions)
 * @param {string} type - Content type identifier
 * @param {Object} normalizer - Normalizer configuration
 */
export function registerNormalizer(type, normalizer) {
  if (!normalizer.zodSchema || !normalizer.buildPrompt) {
    throw new Error("Normalizer must have zodSchema and buildPrompt properties");
  }
  registry.set(type, { ...normalizer, type });
}
