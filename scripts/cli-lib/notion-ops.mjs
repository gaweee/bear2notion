/**
 * Notion API operations for CLI - database listing and client creation
 */

import { Client } from '@notionhq/client';

/**
 * Create Notion client with API key from environment
 */
export function createNotionClient(apiKey) {
  if (!apiKey || !apiKey.trim()) {
    throw new Error('Missing NOTION_API_KEY in environment (.env)');
  }
  return new Client({ auth: apiKey.trim() });
}

/**
 * List all accessible Notion databases
 */
export async function listDatabases(client, maxResults = 100) {
  const all = [];
  let startCursor;

  while (true) {
    const payload = {
      filter: { value: 'database', property: 'object' },
      page_size: 100,
      ...(startCursor ? { start_cursor: startCursor } : {})
    };

    const res = await client.search(payload);

    for (const item of res.results || []) {
      if (item.object !== 'database') continue;
      const titleText = item.title?.[0]?.plain_text?.trim() || '(Untitled database)';
      all.push({ id: item.id, title: titleText });
    }

    if (!res.has_more || !res.next_cursor) break;
    startCursor = res.next_cursor;
    if (all.length >= maxResults) break;
  }

  return all;
}

/**
 * List templates available for a database (data source)
 * Uses the official Notion data sources API
 * @param {Object} client - Notion client
 * @param {string} databaseId - Database ID (data source ID)
 * @param {Object} options - Query options
 * @returns {Array} List of templates with id, name, and is_default
 */
export async function listDatabaseTemplates(client, databaseId, { maxResults = 100 } = {}) {
  const all = [];
  let startCursor;

  while (true) {
    const payload = {
      data_source_id: databaseId,
      page_size: Math.min(maxResults - all.length, 100),
      ...(startCursor ? { start_cursor: startCursor } : {})
    };

    const res = await client.dataSources.listTemplates(payload);

    for (const template of res.templates || []) {
      all.push({
        id: template.id,
        name: template.name || '(Untitled template)',
        isDefault: template.is_default || false
      });
    }

    if (!res.has_more || !res.next_cursor || all.length >= maxResults) break;
    startCursor = res.next_cursor;
  }

  return all;
}

/**
 * Retrieve a template page with its full properties and content blocks
 * Templates are valid Notion pages, so we use the pages API
 * @param {Object} client - Notion client
 * @param {string} templateId - Template ID (page ID)
 * @returns {Object} Template object with id, properties, and blocks
 */
export async function getTemplate(client, templateId) {
  const page = await client.pages.retrieve({ page_id: templateId });
  
  // Fetch blocks for template structure
  const blocks = await client.blocks.children.list({ 
    block_id: templateId,
    page_size: 100 
  });
  
  return {
    id: page.id,
    properties: page.properties,
    blocks: blocks.results
  };
}
