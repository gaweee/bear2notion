import { z } from "zod";

export const CuisineEnum = z.enum(["Japanese", "Asian", "Homely", "Western", "Fusion", "Unknown"]);
export const ProteinEnum = z.enum(["Chicken", "Pork", "Beef", "Turkey", "Shrimp", "Crabs", "Seafood", "None"]);
export const UnitEnum = z.enum(["g", "kg", "ml", "l", "tsp", "tbsp", "cup", "piece", "clove", "pinch", "oz"]);
export const UnitSchema = z.union([UnitEnum, z.string().min(1)]);

export const IngredientSchema = z.object({
  ingredient: z.string().min(1),
  quantity: z.number().nullable(),
  unit: UnitSchema.nullable(),
  notes: z.string().nullable()
});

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

export const RecipeArraySchema = z.array(RecipeSchema);
