# Schema Architecture

This directory contains Zod schema definitions for different content types that can be normalized by the bear2notion pipeline.

## Directory Structure

```
lib/
├── schemas/           # Data structure definitions (Zod)
│   ├── recipe.js          # Recipe domain schemas
│   └── _template.template # Template for new content types
├── normalizers/       # AI prompt engineering
│   ├── recipe.js          # Recipe normalization prompts
│   ├── index.js           # Normalizer registry
│   └── _template.template # Template for new content types
└── schema.js          # Legacy (deprecated, kept for backwards compat)
```

## Design Philosophy

### Separation of Concerns

1. **Schemas** (`lib/schemas/`) - **WHAT** to normalize
   - Pure Zod schema definitions
   - Data structure and validation rules
   - Type definitions (TypeScript inference)
   - Enums and sub-schemas

2. **Normalizers** (`lib/normalizers/`) - **HOW** to normalize
   - AI prompt engineering
   - Context building for LLM
   - References schemas for enum values
   - No duplication of schema logic

### Modularity Benefits

- **Single Source of Truth**: Zod schemas are the only schema definition
- **Type Safety**: TypeScript types inferred from Zod schemas
- **Extensibility**: Adding new types is just 3 steps
- **Maintainability**: Each content type is isolated
- **DRY**: No manual JSON schema duplication (auto-generated via zodToJsonSchema)

## Adding a New Content Type

### Step 1: Create Schema Module

Copy `_template.template` to `lib/schemas/[type].js`:

```javascript
import { z } from "zod";

export const TYPE = "blog_post";

export const BlogPostSchema = z.object({
  source_id: z.string().min(8),
  source_path: z.string().min(1),
  title: z.string().min(1),
  author: z.string().nullable(),
  tags: z.array(z.string()).max(10),
  content: z.string().min(1),
  confidence: z.number().min(0).max(1)
});

export const BlogPostArraySchema = z.array(BlogPostSchema);
```

### Step 2: Create Normalizer Module

Copy `_template.template` to `lib/normalizers/[type].js`:

```javascript
import { TYPE, BlogPostSchema } from "../schemas/blog_post.js";

export function buildBlogPostPrompt({ md, sourcePath }) {
  return `
You are a blog post normalization agent.
[Your prompt instructions here]
`.trim();
}

export const blogPostNormalizer = {
  type: TYPE,
  zodSchema: BlogPostSchema,
  buildPrompt: buildBlogPostPrompt
};
```

### Step 3: Register in Normalizer Index

Edit `lib/normalizers/index.js`:

```javascript
import { recipeNormalizer } from "./recipe.js";
import { blogPostNormalizer } from "./blog_post.js";  // Add import

const registry = new Map();
registry.set("recipe", recipeNormalizer);
registry.set("blog_post", blogPostNormalizer);        // Add registration
```

### Step 4: Use the New Type

```bash
TYPE=blog_post npm start
TYPE=blog_post npm run format
TYPE=blog_post npm run export
```

## Schema Best Practices

### Required Fields

Always include these base fields:
- `source_id`: Stable hash for deduplication
- `source_path`: Original file path for traceability

### Validation

- Use specific validators: `.min()`, `.max()`, `.email()`, `.url()`
- Use `.nullable()` for optional data
- Prefer enums for controlled vocabularies
- Add `.trim()` for string inputs

### Enums

Extract enums for:
- Reuse in prompts (via `.options`)
- Type safety
- Validation

```javascript
export const StatusEnum = z.enum(["draft", "published", "archived"]);
const STATUS_OPTIONS = StatusEnum.options.join("|");  // Use in prompt
```

### Nested Objects

Define sub-schemas for complex nested structures:

```javascript
export const AddressSchema = z.object({
  street: z.string(),
  city: z.string(),
  country: z.string()
});

export const PersonSchema = z.object({
  name: z.string(),
  address: AddressSchema  // Reusable
});
```

## Normalizer Best Practices

### Prompt Engineering

- **Be specific**: Describe exact output format expectations
- **Show examples**: For complex structures, show JSON examples
- **Handle edge cases**: Explain what to do with missing/ambiguous data
- **Reference enums**: Use enum values directly from schema imports
- **No hallucination**: Tell AI to use `null` instead of guessing

### Dynamic Prompts

Use template literals to inject context:

```javascript
export function buildPrompt({ md, sourcePath, metadata = {} }) {
  const hints = metadata.category ? `Expected category: ${metadata.category}` : '';
  return `
${hints}
SOURCE_PATH: ${sourcePath}
MARKDOWN:
${md}
`.trim();
}
```

### Testing Prompts

Use the smoke test to verify:

```bash
npm run smoke
```

Check that `buildPrompt` is callable and returns a string.

## Migration from Legacy `lib/schema.js`

The old `lib/schema.js` is kept for backwards compatibility but is deprecated.

**Old pattern** (deprecated):
```javascript
import { RecipeSchema } from "./lib/schema.js";
```

**New pattern**:
```javascript
import { RecipeSchema } from "./lib/schemas/recipe.js";
```

The old `lib/schema.js` now re-exports from the new structure to avoid breaking existing imports.

## Architecture Diagram

```
Input (Bear .textbundle)
    ↓
[index.js] ← getNormalizer(type) ← [normalizers/index.js]
    ↓                                       ↓
[ai.js]                                [recipe.js, ...]
    ↓                                       ↓
OpenAI API                            [schemas/recipe.js, ...]
    ↓                                       ↓
Validate with Zod ← zodSchema ← Zod Schema Definition
    ↓
Output (normalized JSON)
    ↓
[format.mjs] ← schema for dedup
    ↓
[export.mjs] → Notion Database
```

## FAQ

**Q: Why not use zodToJsonSchema everywhere?**
A: We do! The AI client caches the converted JSON schema automatically. No manual JSON schema needed.

**Q: Can I use the same schema for multiple purposes?**
A: Yes! Export multiple schemas from the same module for different use cases.

**Q: How do I add custom validation logic?**
A: Use Zod's `.refine()` or `.superRefine()` methods for complex validation.

**Q: Can normalizers share prompt logic?**
A: Yes! Extract common prompt builders to a shared utility module.

**Q: What about TypeScript?**
A: All schemas export inferred types via `z.infer<typeof Schema>`. Use them in your TS files!
