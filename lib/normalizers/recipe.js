import { z } from "zod";
import { CuisineEnum, ProteinEnum, UnitEnum, UnitSchema, IngredientSchema, RecipeSchema } from "../schema.js";

// Build the system prompt for the recipe normalizer
export function buildRecipePrompt({ md, sourcePath }) {
  return `
You are a strict recipe normalization agent.

Input is markdown from a Bear TextBundle note. Your job is to output ONE recipe JSON object that conforms exactly to the provided schema.

Goals:
- Fix casing consistency in title/steps/notes.
- Normalize ingredient lines into structured rows (ingredient noun phrase, quantity, unit, notes).
- Standardize units: tsp, tbsp (and only these units set: g, kg, ml, l, tsp, tbsp, cup, piece, clove, pinch, oz).
- Do not invent missing quantities or cooking time. Use null when unknown.
- Optional ingredients: if clearly optional in the source, prefix ingredient with "(optional) " (exact) and keep extra info in notes.
- Ingredients should not include approach words (chopped/roasted/seared). Put prep words in notes, e.g. ingredient="parsley", notes="fresh, chopped".
- Cuisine must be: Japanese|Asian|Homely|Western|Fusion|Unknown
  Use cues from title + ingredients (e.g., parsley/pasta/wine/cream -> Western; miso/dashi/kombu -> Japanese; mixed -> Fusion).
- Protein must be up to 2 items from: Chicken,Pork,Beef,Turkey,Shrimp,Crabs,Seafood,None
- Tags: do NOT include cuisine/protein. Focus on approach (roast, braise, grill, stir-fry, etc.) and standout ingredients (clams, bacon, beer, miso, kombu...). Lowercase. Max 12.
- confidence: 0..1 based on how complete/clear the source is.

SOURCE_PATH: ${sourcePath}

Return ONLY valid JSON. No markdown fences. No commentary.

MARKDOWN:
${md}
`.trim();
}

export const RecipeZodSchema = RecipeSchema;

export const recipeType = {
  type: "recipe",
  zodSchema: RecipeZodSchema,
  buildPrompt: buildRecipePrompt,
  jsonSchema: {
    type: "object",
    additionalProperties: false,
    required: [
      "source_id",
      "source_path",
      "title",
      "cooking_time_minutes",
      "cuisine",
      "protein",
      "tags",
      "ingredients",
      "steps",
      "notes",
      "confidence"
    ],
    properties: {
      source_id: { type: "string", minLength: 8 },
      source_path: { type: "string", minLength: 1 },
      title: { type: "string", minLength: 1 },
      cooking_time_minutes: { type: ["integer", "null"] },
      cuisine: {
        type: "string",
        enum: ["Japanese", "Asian", "Homely", "Western", "Fusion", "Unknown"]
      },
      protein: {
        type: "array",
        minItems: 1,
        maxItems: 2,
        items: {
          type: "string",
          enum: ["Chicken", "Pork", "Beef", "Turkey", "Shrimp", "Crabs", "Seafood", "None"]
        }
      },
      tags: {
        type: "array",
        maxItems: 12,
        items: { type: "string", minLength: 1 }
      },
      ingredients: {
        type: "array",
        minItems: 1,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["ingredient", "quantity", "unit", "notes"],
          properties: {
            ingredient: { type: "string", minLength: 1 },
            quantity: { type: ["number", "null"] },
            unit: { type: ["string", "null"] },
            notes: { type: ["string", "null"] }
          }
        }
      },
      steps: {
        type: "array",
        minItems: 1,
        items: { type: "string", minLength: 1 }
      },
      notes: { type: "string" },
      confidence: { type: "number", minimum: 0, maximum: 1 }
    }
  }
};
