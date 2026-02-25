/**
 * Recipe domain schemas - Zod definitions for recipe normalization
 * 
 * This module defines the complete data structure for recipe content type.
 * When adding new content types, create a similar schema module.
 */

import { z } from "zod";

// Type identifier
export const TYPE = "recipe";

// Enum schemas
export const CuisineEnum = z.enum([
  "Japanese", 
  "Asian", 
  "Homely", 
  "Western", 
  "Fusion", 
  "Unknown"
]);

export const ProteinEnum = z.enum([
  "Chicken", 
  "Pork", 
  "Beef", 
  "Turkey", 
  "Shrimp", 
  "Crabs", 
  "Seafood", 
  "None"
]);

export const UnitEnum = z.enum([
  "g", 
  "kg", 
  "ml", 
  "l", 
  "tsp", 
  "tbsp", 
  "cup", 
  "piece", 
  "clove", 
  "pinch", 
  "oz"
]);

// Composite schemas
export const UnitSchema = z.union([UnitEnum, z.string().min(1)]);

export const IngredientSchema = z.object({
  ingredient: z.string().min(1),
  quantity: z.number().nullable(),
  unit: UnitSchema.nullable(),
  notes: z.string().nullable()
});

// Main domain schema
export const RecipeSchema = z.object({
  source_id: z.string().min(8),               // stable hash
  source_path: z.string().min(1),             // relative path to .textbundle
  title: z.string().min(1),
  cooking_time_minutes: z.number().int().positive().nullable(),
  cuisine: CuisineEnum,
  protein: z.array(ProteinEnum).min(1).max(2), // max 2 proteins
  tags: z.array(z.string().min(1)).max(12),     // open tagging, but capped
  ingredients: z.array(IngredientSchema).min(1),
  steps: z.array(z.string().min(1)).min(1),
  notes: z.string(),                           // can be empty string
  confidence: z.number().min(0).max(1)
});

// Array schema for batch processing
export const RecipeArraySchema = z.array(RecipeSchema);

/**
 * TypeScript type inference (for reference/documentation):
 * 
 * @typedef {z.infer<typeof RecipeSchema>} Recipe
 * @typedef {z.infer<typeof IngredientSchema>} Ingredient
 * @typedef {z.infer<typeof CuisineEnum>} Cuisine
 * @typedef {z.infer<typeof ProteinEnum>} Protein
 * @typedef {z.infer<typeof UnitEnum>} Unit
 */
