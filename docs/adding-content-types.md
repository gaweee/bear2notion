# Quick Reference: Adding a New Content Type

## 1. Create Schema (`lib/schemas/[type].js`)

```javascript
import { z } from "zod";

export const TYPE = "blog_post";

// Define enums
export const StatusEnum = z.enum(["draft", "published"]);

// Define main schema
export const BlogPostSchema = z.object({
  source_id: z.string().min(8),
  source_path: z.string().min(1),
  title: z.string().min(1),
  status: StatusEnum,
  tags: z.array(z.string()).max(10),
  content: z.string().min(1),
  confidence: z.number().min(0).max(1)
});

export const BlogPostArraySchema = z.array(BlogPostSchema);
```

## 2. Create Normalizer (`lib/normalizers/[type].js`)

```javascript
import { TYPE, BlogPostSchema, StatusEnum } from "../schemas/blog_post.js";

const STATUS_OPTIONS = StatusEnum.options.join("|");

export function buildBlogPostPrompt({ md, sourcePath }) {
  return `
You are a blog post normalization agent.

Output ONE blog post JSON object.

Requirements:
- status must be: ${STATUS_OPTIONS}
- [Add more requirements]

SOURCE_PATH: ${sourcePath}

Return ONLY valid JSON. No markdown fences.

MARKDOWN:
${md}
`.trim();
}

export const blogPostNormalizer = {
  type: TYPE,
  zodSchema: BlogPostSchema,
  buildPrompt: buildBlogPostPrompt
};
```

## 3. Register (`lib/normalizers/index.js`)

```javascript
import { recipeNormalizer } from "./recipe.js";
import { blogPostNormalizer } from "./blog_post.js";  // Add

const registry = new Map();
registry.set("recipe", recipeNormalizer);
registry.set("blog_post", blogPostNormalizer);        // Add
```

## 4. Use It

```bash
# Prepare
TYPE=blog_post npm start

# Format
TYPE=blog_post npm run format

# Export
TYPE=blog_post npm run export
```

## File Naming Convention

- Type identifier: `snake_case` (e.g., `blog_post`, `book_review`)
- Schema file: `lib/schemas/[type].js`
- Normalizer file: `lib/normalizers/[type].js`
- Variable names: `[Type]Schema`, `build[Type]Prompt`, `[type]Normalizer`

## Required Schema Fields

Always include:
```javascript
{
  source_id: z.string().min(8),    // Stable hash
  source_path: z.string().min(1),  // Original path
  // ... your fields ...
  confidence: z.number().min(0).max(1)  // AI confidence
}
```

## Tips

✅ **DO**:
- Extract enums for controlled vocabularies
- Use `.nullable()` for optional fields
- Document complex validations with comments
- Keep prompts focused and specific
- Test with real data early

❌ **DON'T**:
- Duplicate schema logic in prompts
- Use TypeScript `export type` syntax (use JSDoc instead)
- Hardcode enum values (import from schema)
- Create overly complex nested structures
- Ask AI to guess missing data

## Testing

```bash
# Syntax check
node --check lib/schemas/[type].js
node --check lib/normalizers/[type].js

# Smoke test
npm run smoke
```

## See Also

- [lib/schemas/README.md](lib/schemas/README.md) - Full architecture guide
- [lib/schemas/_template.template](lib/schemas/_template.template) - Schema template
- [lib/normalizers/_template.template](lib/normalizers/_template.template) - Normalizer template
