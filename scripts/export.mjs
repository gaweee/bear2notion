import dotenv from 'dotenv';
dotenv.config({ override: true });
import path from 'path';
import OpenAI from 'openai';
import { Client } from '@notionhq/client';
import { loadMaster } from '../lib/storage.js';
import { RecipeArraySchema } from '../lib/schema.js';

const TYPE = process.env.TYPE || 'recipe';
const OUTPUT_FILE = process.env.OUTPUT_FILE || path.resolve('./outputs', `${TYPE}.master.json`);
const EXPORT_LIMIT = Number(process.env.EXPORT_LIMIT || 0);
const NOTION_API_KEY = (process.env.NOTION_API_KEY || '').trim();
const NOTION_DATABASE_ID = (process.env.NOTION_DATABASE_ID || '').trim();
const NOTION_TEMPLATE_ID = (process.env.NOTION_TEMPLATE_ID || '').trim();
const OPENAI_API_KEY = (process.env.OPENAI_API_KEY || '').trim();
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

/**
 * Fetch template page if specified
 * @param {Object} client - Notion client
 * @param {string} templateId - Page ID to use as template
 * @returns {Object|null} Template page with properties and blocks
 */
async function fetchTemplate(client, templateId) {
  if (!templateId || templateId.trim() === '') {
    return null;
  }

  try {
    const page = await client.pages.retrieve({ page_id: templateId });
    
    // Fetch blocks from template for potential structure reference
    const blocks = await client.blocks.children.list({ 
      block_id: templateId,
      page_size: 100 
    });
    
    console.log(`Using template: ${extractPageTitle(page.properties)}`);
    
    return {
      id: page.id,
      properties: page.properties,
      blocks: blocks.results
    };
  } catch (error) {
    console.warn(`Warning: Could not fetch template (${templateId}): ${error?.message}`);
    return null;
  }
}

/**
 * Extract page title from properties
 */
function extractPageTitle(properties) {
  const titleProp = Object.values(properties || {}).find(p => p.type === 'title');
  return titleProp?.title?.[0]?.plain_text || '(Untitled)';
}

/**
 * Ask OpenAI to format recipe content to match template structure
 * @param {Object} openai - OpenAI client
 * @param {Object} recipe - Recipe data
 * @param {Object} template - Template with blocks structure
 * @returns {Array} Formatted blocks array
 */
async function formatContentWithAI(openai, recipe, template) {
  if (!openai || !template?.blocks) {
    // No AI formatting needed - return standard recipe blocks
    return null;
  }

  try {
    // Build a prompt that describes the template structure and asks AI to format the recipe
    const templateDescription = template.blocks
      .map((block, idx) => {
        const type = block.type;
        let content = '';
        if (block[type]?.rich_text) {
          content = block[type].rich_text.map(rt => rt.plain_text || rt.text?.content || '').join('');
        }
        return `${idx + 1}. ${type}${content ? ': ' + content.substring(0, 100) : ''}`;
      })
      .join('\n');

    const recipeData = JSON.stringify({
      title: recipe.title,
      ingredients: recipe.ingredients,
      steps: recipe.steps,
      notes: recipe.notes,
      cooking_time_minutes: recipe.cooking_time_minutes,
      cuisine: recipe.cuisine,
      protein: recipe.protein,
      tags: recipe.tags
    }, null, 2);

    const prompt = `You are formatting recipe content to match a Notion template structure.

TEMPLATE STRUCTURE:
${templateDescription}

RECIPE DATA:
${recipeData}

INSTRUCTIONS:
1. Analyze the template structure and identify where recipe content should go
2. Format the recipe ingredients, steps, and notes to match the template's style
3. Maintain the template's heading hierarchy and block types
4. Return a JSON array of Notion blocks that matches this structure

Return ONLY a JSON array of blocks, no other text. Each block should have this structure:
{
  "object": "block",
  "type": "paragraph|heading_2|bulleted_list_item|numbered_list_item|etc",
  "[type]": { "rich_text": [{"type": "text", "text": {"content": "..."}}] }
}`;

    const response = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.3,
      max_tokens: 4000
    });

    const content = response.choices[0]?.message?.content?.trim();
    if (!content) {
      throw new Error('Empty response from OpenAI');
    }

    // Parse JSON response
    const firstBrace = content.indexOf('[');
    const lastBrace = content.lastIndexOf(']');
    if (firstBrace === -1 || lastBrace === -1) {
      throw new Error('No JSON array in response');
    }

    const jsonStr = content.slice(firstBrace, lastBrace + 1);
    const blocks = JSON.parse(jsonStr);

    if (!Array.isArray(blocks)) {
      throw new Error('Response is not an array');
    }

    return blocks;

  } catch (error) {
    console.warn(`  ⚠️  AI formatting failed: ${error.message}`);
    return null; // Fall back to standard formatting
  }
}

function createPropertyMapper(db, titleProp) {
  const dbProps = db.properties || {};

  const mapByType = (propName, value) => {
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
  };

  return function mapProperties(recipe) {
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
  };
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
  let openai = null;
  
  // Initialize OpenAI client if template is specified and API key is available
  if (NOTION_TEMPLATE_ID && OPENAI_API_KEY) {
    openai = new OpenAI({ apiKey: OPENAI_API_KEY });
  }
  
  console.log(`Export: reading ${OUTPUT_FILE}`);
  const master = await loadMaster(OUTPUT_FILE);
  RecipeArraySchema.parse(master);
  const rows = EXPORT_LIMIT > 0 ? master.slice(0, EXPORT_LIMIT) : master;

  const { db, dbId, titleProp } = await ensureDbAndProps(notion);
  
  // Fetch template if specified
  const template = await fetchTemplate(notion, NOTION_TEMPLATE_ID);
  
  const mapProperties = createPropertyMapper(db, titleProp);
  
  console.log(`\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
  console.log(`📊 Export Configuration:`);
  console.log(`   Database: ${db.title?.[0]?.plain_text || dbId}`);
  console.log(`   Entries: ${rows.length}${EXPORT_LIMIT > 0 ? ' (limited)' : ' (all)'}`);
  console.log(`   Template: ${template ? '✅ Using template with AI formatting' : '❌ No template'}`);
  console.log(`   Mode: Sequential processing`);
  console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`);

  let created = 0;
  let updated = 0;
  let skipped = 0;
  let failed = 0;

  const total = rows.length;

  // Process entries sequentially with progress tracking
  for (let i = 0; i < rows.length; i++) {
    const rec = rows[i];
    const num = i + 1;
    const title = rec.title || rec.source_id || '(Untitled)';
    
    try {
      const existing = await findPageBySourceId(notion, dbId, rec.source_id);
      const props = mapProperties(rec);

      if (existing) {
        if (UPSERT_MODE === 'update_properties') {
          await updatePageProperties(notion, existing.id, props);
          updated += 1;
          console.log(`[${num}/${total}] 🔄 ${title}`);
        } else {
          skipped += 1;
          console.log(`[${num}/${total}] ⏭️  ${title}`);
        }
        continue;
      }

      // Build content blocks
      let children = [];
      
      if (template && openai) {
        // Ask OpenAI to format content to match template
        const aiBlocks = await formatContentWithAI(openai, rec, template);
        if (aiBlocks && aiBlocks.length > 0) {
          children = aiBlocks;
          console.log(`[${num}/${total}] ✅ ${title} (AI-formatted)`);
        } else {
          // Fall back to standard blocks if AI formatting fails
          children = blocksForRecipe(rec);
          console.log(`[${num}/${total}] ✅ ${title} (standard format)`);
        }
      } else {
        // No template or no AI - use standard recipe blocks
        children = blocksForRecipe(rec);
        console.log(`[${num}/${total}] ✅ ${title}`);
      }
      
      await createPage(notion, dbId, props, children);
      created += 1;
      
    } catch (e) {
      failed += 1;
      const msg = e?.message || String(e);
      console.log(`[${num}/${total}] ❌ ${title}`);
      console.error(`  Error: ${msg}`);
    }
  }

  console.log(`\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
  console.log(`📊 Export Summary:`);
  console.log(`   ✅ Created: ${created}`);
  console.log(`   🔄 Updated: ${updated}`);
  console.log(`   ⏭️  Skipped: ${skipped}`);
  console.log(`   ❌ Failed: ${failed}`);
  console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`);
  
  if (failed === 0) {
    console.log('✅ Export completed successfully!\n');
  } else {
    console.log('⚠️  Export completed with errors. Check logs above.\n');
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
