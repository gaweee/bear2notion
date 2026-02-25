import path from 'path';
import { Client } from '@notionhq/client';
import { loadMaster } from '../lib/storage.js';
import { RecipeArraySchema } from '../lib/schema.js';

const TYPE = process.env.TYPE || 'recipe';
const OUTPUT_FILE = process.env.OUTPUT_FILE || path.resolve('./outputs', `${TYPE}.master.json`);
const NOTION_API_KEY = (process.env.NOTION_API_KEY || '').trim();
const NOTION_DATABASE_ID = (process.env.NOTION_DATABASE_ID || '').trim();
const NOTION_DATABASE_NAME = (process.env.NOTION_DATABASE_NAME || 'Recipes').trim();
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

async function searchDatabaseByName(client, name) {
  const res = await client.search({
    query: name,
    filter: { value: 'database', property: 'object' }
  });
  // Exact match preferred
  const exact = res.results.find((r) => r.object === 'database' && r.title?.[0]?.plain_text === name);
  if (exact) return exact;
  return res.results.find((r) => r.object === 'database');
}

async function ensureDbAndProps(client) {
  let db;
  if (NOTION_DATABASE_ID) {
    db = await client.databases.retrieve({ database_id: NOTION_DATABASE_ID });
  } else {
    const found = await searchDatabaseByName(client, NOTION_DATABASE_NAME);
    if (!found) throw new Error(`Could not find Notion database named '${NOTION_DATABASE_NAME}'. Set NOTION_DATABASE_ID or NOTION_DATABASE_NAME.`);
    db = await client.databases.retrieve({ database_id: found.id });
  }
  const dbId = db.id;
  const titleProp = detectTitleProp(db);

  // Ensure key properties exist (best-effort)
  const props = db.properties || {};
  const updates = {};
  if (!props[PROP_SOURCE_ID]) updates[PROP_SOURCE_ID] = { rich_text: {} };
  if (!props[PROP_SOURCE_PATH]) updates[PROP_SOURCE_PATH] = { rich_text: {} };
  if (!props[PROP_COOKING_TIME]) updates[PROP_COOKING_TIME] = { number: {} };
  if (!props[PROP_CONFIDENCE]) updates[PROP_CONFIDENCE] = { number: {} };
  if (!props[PROP_CUISINE]) updates[PROP_CUISINE] = { select: { options: [] } };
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
  const props = {};
  props[titleProp] = { title: [{ type: 'text', text: { content: recipe.title } }] };
  props[PROP_SOURCE_ID] = { rich_text: [{ type: 'text', text: { content: recipe.source_id } }] };
  props[PROP_SOURCE_PATH] = { rich_text: [{ type: 'text', text: { content: recipe.source_path } }] };
  props[PROP_COOKING_TIME] = { number: recipe.cooking_time_minutes ?? null };
  props[PROP_CONFIDENCE] = { number: recipe.confidence ?? null };
  props[PROP_CUISINE] = { select: recipe.cuisine ? { name: recipe.cuisine } : null };
  props[PROP_PROTEIN] = { multi_select: (recipe.protein || []).map((p) => ({ name: p })) };
  props[PROP_TAGS] = { multi_select: (recipe.tags || []).map((t) => ({ name: t })) };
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

  const { db, dbId, titleProp } = await ensureDbAndProps(notion);
  console.log(`Exporting to Notion DB: ${db.title?.[0]?.plain_text || dbId}`);

  let created = 0;
  let updated = 0;
  let skipped = 0;
  let failed = 0;

  for (const rec of master) {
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
