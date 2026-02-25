/**
 * @deprecated This file is deprecated. Import from lib/schemas/recipe.js instead.
 * 
 * Kept for backwards compatibility. Will be removed in a future version.
 * 
 * Migration:
 *   Old: import { RecipeSchema } from "./lib/schema.js"
 *   New: import { RecipeSchema } from "./lib/schemas/recipe.js"
 */

import { 
  CuisineEnum, 
  ProteinEnum, 
  UnitEnum, 
  UnitSchema, 
  IngredientSchema, 
  RecipeSchema, 
  RecipeArraySchema 
} from "./schemas/recipe.js";

// Re-export for backwards compatibility
export { 
  CuisineEnum, 
  ProteinEnum, 
  UnitEnum, 
  UnitSchema, 
  IngredientSchema, 
  RecipeSchema, 
  RecipeArraySchema 
};
