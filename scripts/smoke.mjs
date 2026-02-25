import { zodToJsonSchema } from 'zod-to-json-schema';
import { RecipeSchema } from '../lib/schema.js';
import { getNormalizer } from '../lib/normalizers/index.js';

const schema = zodToJsonSchema(RecipeSchema, 'recipe');
console.log('json_schema_keys', Object.keys(schema));

const n = getNormalizer('recipe');
console.log('normalizer_type', n.type);
console.log('has_buildPrompt', typeof n.buildPrompt === 'function');
