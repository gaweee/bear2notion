import dotenv from 'dotenv';
dotenv.config({ override: true });
import path from 'path';
import { Client } from '@notionhq/client';
import { loadMaster } from '../lib/storage.js';
import { RecipeArraySchema } from '../lib/schema.js';

const TYPE = process.env.TYPE || 'recipe';
const OUTPUT_FILE = process.env.OUTPUT_FILE || path.resolve('./outputs', `${TYPE}.master.json`);
const EXPORT_LIMIT = Number(process.env.EXPORT_LIMIT || 0);
const NOTION_API_KEY = (process.env.NOTION_API_KEY || '').trim();
const NOTION_DATABASE_ID = (process.env.NOTION_DATABASE_ID || '').trim();
const UPSERT_MODE = (process.env.UPSERT_MODE || 'skip').trim(); // 'skip' | 'update_properties'
const HERO_IMAGE_URL = (process.env.NOTION_HERO_IMAGE_URL || '').trim();

// Optional property overrides
const PROP_SOURCE_ID = process.env.NOTION_PROP_SOURCE_ID || 'Source ID';
const PROP_SOURCE_PATH = process.env.NOTION_PROP_SOURCE_PATH || 'Source Path';
const PROP_COOKING_TIME = process.env.NOTION_PROP_COOKING_TIME || 'Cooking Time';
const PROP_CUISINE = process.env.NOTION_PROP_CUISINE || 'Cuisine';
const PROP_PROTEIN = process.env.NOTION_PROP_PROTEIN || 'Protein';
const PROP_TAGS = process.env.NOTION_PROP_TAGS || 'Tags';
const PROP_CONFIDENCE = process.env.NOTION_PROP_CONFIDENCE || 'Confidence';

if (!NOTION_API_KEY) {
  console.error('Missing NOTION_API_KEY in environment (.env).');
  process.exit(1);
}

function formatIngredientLine(ing) {
  const parts = [];
  if (ing.quantity != null) {
    parts.push(String(ing.quantity));
  }
  if (ing.unit) {
    parts.push(String(ing.unit));
  }
  let head = parts.join(' ');
  if (head) head += ' ';
  let tail = ing.ingredient || '';
  let note = ing.notes ? ` — ${ing.notes}` : '';
  return head + tail + note;
}

function blocksForRecipe(rec) {
  const blocks = [];
  if (HERO_IMAGE_URL) {
    blocks.push({
      object: 'block',
      type: 'image',
      image: { type: 'external', external: { url: HERO_IMAGE_URL } }
    });
  }
  // Ingredients
  blocks.push({ object: 'block', type: 'heading_2', heading_2: { rich_text: [{ type: 'text', text: { content: 'Ingredients' } }] } });
  for (const ing of rec.ingredients || []) {
    blocks.push({
      object: 'block',
      type: 'bulleted_list_item',
      bulleted_list_item: { rich_text: [{ type: 'text', text: { content: formatIngredientLine(ing) } }] }
    });
  }
  // Steps
  blocks.push({ object: 'block', type: 'heading_2', heading_2: { rich_text: [{ type: 'text', text: { content: 'Steps' } }] } });
  for (const s of rec.steps || []) {
    blocks.push({ object: 'block', type: 'numbered_list_item', numbered_list_item: { rich_text: [{ type: 'text', text: { content: s } }] } });
  }
  // Notes
  if (rec.notes && rec.notes.trim().length > 0) {
    blocks.push({ object: 'block', type: 'heading_2', heading_2: { rich_text: [{ type: 'text', text: { content: 'Notes' } }] } });
    blocks.push({ object: 'block', type: 'paragraph', paragraph: { rich_text: [{ type: 'text', text: { content: rec.notes } }] } });
  }
  return blocks;
}

function detectTitleProp(db) {
  const props = db.properties || {};
  for (const [name, def] of Object.entries(props)) {
    if (def?.type === 'title') return name;
  }
  throw new Error('No title property found in the Notion database.');
}

async function ensureDbAndProps(client) {
  if (!NOTION_DATABASE_ID) {
    throw new Error('Missing NOTION_DATABASE_ID. Select a database via CLI or set NOTION_DATABASE_ID.');
  }

  let db = await client.databases.retrieve({ database_id: NOTION_DATABASE_ID });
  const dbId = db.id;
  const titleProp = detectTitleProp(db);

  // Ensure key properties exist (best-effort)
  const props = db.properties || {};
  const updates = {};
  if (!props[PROP_SOURCE_ID]) updates[PROP_SOURCE_ID] = { rich_text: {} };
  if (!props[PROP_SOURCE_PATH]) updates[PROP_SOURCE_PATH] = { rich_text: {} };
  if (!props[PROP_COOKING_TIME]) updates[PROP_COOKING_TIME] = { number: {} };
  if (!props[PROP_CONFIDENCE]) updates[PROP_CONFIDENCE] = { number: {} };
  if (!props[PROP_CUISINE]) updates[PROP_CUISINE] = { multi_select: { options: [] } };
  if (!props[PROP_PROTEIN]) updates[PROP_PROTEIN] = { multi_select: { options: [] } };
  if (!props[PROP_TAGS]) updates[PROP_TAGS] = { multi_select: { options: [] } };

  if (Object.keys(updates).length) {
    db = await client.databases.update({ database_id: dbId, properties: updates });
  }

  // Refresh props after possible update
  const fresh = await client.databases.retrieve({ database_id: dbId });
  return { db: fresh, dbId, titleProp };
}

function mapProperties(recipe, db, titleProp) {
  const dbProps = db.properties || {};

  function mapByType(propName, value) {
    const def = dbProps[propName];
    const type = def?.type;
    if (!def || !type) return undefined;

    if (type === 'select') {
      return { select: value ? { name: String(value) } : null };
    }
    if (type === 'multi_select') {
      const arr = Array.isArray(value) ? value : (value ? [value] : []);
      return { multi_select: arr.map((v) => ({ name: String(v) })) };
    }
    if (type === 'rich_text') {
      if (value == null || value === '') return { rich_text: [] };
      return { rich_text: [{ type: 'text', text: { content: String(value) } }] };
    }
    if (type === 'number') {
      return { number: value == null ? null : Number(value) };
    }
    return undefined;
  }

  const props = {};
  props[titleProp] = { title: [{ type: 'text', text: { content: recipe.title } }] };

  const sourceIdProp = mapByType(PROP_SOURCE_ID, recipe.source_id);
  if (sourceIdProp) props[PROP_SOURCE_ID] = sourceIdProp;

  const sourcePathProp = mapByType(PROP_SOURCE_PATH, recipe.source_path);
  if (sourcePathProp) props[PROP_SOURCE_PATH] = sourcePathProp;

  const cookingTimeProp = mapByType(PROP_COOKING_TIME, recipe.cooking_time_minutes ?? null);
  if (cookingTimeProp) props[PROP_COOKING_TIME] = cookingTimeProp;

  const confidenceProp = mapByType(PROP_CONFIDENCE, recipe.confidence ?? null);
  if (confidenceProp) props[PROP_CONFIDENCE] = confidenceProp;

  const cuisineProp = mapByType(PROP_CUISINE, recipe.cuisine || null);
  if (cuisineProp) props[PROP_CUISINE] = cuisineProp;

  const proteinProp = mapByType(PROP_PROTEIN, recipe.protein || []);
  if (proteinProp) props[PROP_PROTEIN] = proteinProp;

  const tagsProp = mapByType(PROP_TAGS, recipe.tags || []);
  if (tagsProp) props[PROP_TAGS] = tagsProp;

  return props;
}

async function findPageBySourceId(client, dbId, sourceId) {
  const res = await client.databases.query({
    database_id: dbId,
    filter: {
      property: PROP_SOURCE_ID,
      rich_text: { equals: sourceId }
    },
    page_size: 1
  });
  return res.results?.[0];
}

async function createPage(client, dbId, props, children) {
  return await client.pages.create({ parent: { database_id: dbId }, properties: props, children });
}

async function updatePageProperties(client, pageId, props) {
  return await client.pages.update({ page_id: pageId, properties: props });
}

async function main() {
  if (!NOTION_API_KEY) {
    console.error('Missing NOTION_API_KEY');
    process.exit(1);
  }

  const notion = new Client({ auth: NOTION_API_KEY });
  console.log(`Export: reading ${OUTPUT_FILE}`);
  const master = await loadMaster(OUTPUT_FILE);
  RecipeArraySchema.parse(master);
  const rows = EXPORT_LIMIT > 0 ? master.slice(0, EXPORT_LIMIT) : master;

  const { db, dbId, titleProp } = await ensureDbAndProps(notion);
  console.log(`Exporting to Notion DB: ${db.title?.[0]?.plain_text || dbId}`);
  if (EXPORT_LIMIT > 0) {
    console.log(`Export limit active: first ${rows.length} entries`);
  } else {
    console.log(`Exporting all entries: ${rows.length}`);
  }

  let created = 0;
  let updated = 0;
  let skipped = 0;
  let failed = 0;

  for (const rec of rows) {
    try {
      const existing = await findPageBySourceId(notion, dbId, rec.source_id);
      const props = mapProperties(rec, db, titleProp);

      if (existing) {
        if (UPSERT_MODE === 'update_properties') {
          await updatePageProperties(notion, existing.id, props);
          updated += 1;
        } else {
          skipped += 1;
        }
        continue;
      }

      const children = blocksForRecipe(rec);
      await createPage(notion, dbId, props, children);
      created += 1;
    } catch (e) {
      failed += 1;
      const msg = e?.message || String(e);
      console.error(`Failed for ${rec.source_id}: ${msg}`);
    }
  }

  console.log(`Export summary -> Created: ${created}, Updated: ${updated}, Skipped: ${skipped}, Failed: ${failed}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
