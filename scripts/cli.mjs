import dotenv from 'dotenv';
dotenv.config({ override: true });

import path from 'path';
import { 
  NavStack, 
  color, 
  showError, 
  pause, 
  selectMenu, 
  simpleSelect, 
  textInput,
  BACK_VALUE 
} from './cli-lib/ui.mjs';
import { listInputTypes, listExportFiles, ROOT, INPUTS_DIR, OUTPUTS_DIR } from './cli-lib/fs-ops.mjs';
import { createNotionClient, listDatabases, listDatabaseTemplates } from './cli-lib/notion-ops.mjs';
import { runNodeScript } from './cli-lib/script-runner.mjs';

const TYPE_FROM_ENV = (process.env.TYPE || '').trim() || 'recipe';
const NOTION_API_KEY = (process.env.NOTION_API_KEY || '').trim();
const navStack = new NavStack('Select Actions');


/**
 * Prepare flow: normalize + format
 */
async function doPrepareFlow() {
  return navStack.wrap('1. Prepare', async () => 
    navStack.wrap('1.1 Select which folder from /inputs', async () => {
      const types = await listInputTypes();

      const selectedType = await selectMenu({
        navStack,
        message: color.cyan('1.1 Select which folder from /inputs'),
        entries: types,
        emptyMessage: `No input folders found under ${INPUTS_DIR}`,
        formatChoice: (type) => ({ name: color.green(type), value: type })
      });

      if (!selectedType) return;

      try {
        await runNodeScript({
          titleText: 'Running Prepare (1/2)',
          label: `Normalize TYPE=${selectedType}`,
          scriptPath: path.resolve(ROOT, 'index.js'),
          env: { TYPE: selectedType },
          cwd: ROOT
        });

        await runNodeScript({
          titleText: 'Running Prepare (2/2)',
          label: `Format TYPE=${selectedType}`,
          scriptPath: path.resolve(ROOT, 'scripts/format.mjs'),
          env: { TYPE: selectedType },
          cwd: ROOT
        });
      } catch (err) {
        await showError(err?.message || String(err), navStack);
      }

      await pause();
    })
  );
}

/**
 * Ask how many entries to export
 */
async function askExportLimit() {
  const raw = await textInput({
    navStack,
    message: color.cyan('2.2.1.2 How many entries to select? (empty = max)'),
    defaultValue: '',
    validator: (value) => {
      if (value.trim() === '') return null;
      const num = Number(value);
      if (!Number.isInteger(num) || num <= 0) {
        return 'Invalid number. Please enter a positive integer, or empty for max.';
      }
      return null;
    }
  });

  return raw.trim();
}

/**
 * Select a Notion template from database using official templates API
 */
async function selectNotionTemplate(client, databaseId) {
  return navStack.wrap('2.2.1.1 Select template (optional)', async () => {
    try {
      // List templates using official Notion data sources API
      const templates = await listDatabaseTemplates(client, databaseId, { maxResults: 20 });
      
      if (templates.length === 0) {
        await showError(
          'No templates found for this database.\n' +
          'Tip: Create templates in Notion via the database\'s "New" button → "New template".',
          navStack
        );
        return null;
      }
      
      // Let user select template (or skip)
      const selected = await selectMenu({
        navStack,
        message: color.cyan('2.2.1.1 Select a template (or skip)'),
        entries: [
          { id: 'SKIP', name: '(Skip - No template)', isDefault: false },
          ...templates
        ],
        emptyMessage: 'No templates found in database.',
        formatChoice: (template) => {
          if (template.id === 'SKIP') {
            return { name: color.yellow(template.name), value: template };
          }
          const defaultBadge = template.isDefault ? color.blue(' [DEFAULT]') : '';
          return {
            name: `${color.green(template.name)}${defaultBadge}`,
            value: template
          };
        },
        pageSize: 15
      });
      
      if (!selected || selected.id === 'SKIP') {
        return null;
      }
      
      return selected;
      
    } catch (error) {
      await showError(
        `Failed to load templates: ${error?.message || String(error)}`,
        navStack
      );
      return null;
    }
  });
}

/**
 * Export to Notion database flow
 */
async function doExportDatabaseFlow(selectedOutputFile) {
  return navStack.wrap('2.2 Database', async () => 
    navStack.wrap('2.2.1 Select which database', async () => {
      let client;
      try {
        client = createNotionClient(NOTION_API_KEY);
      } catch (err) {
        await showError(err?.message || String(err), navStack);
        return BACK_VALUE;
      }

      let databases;
      try {
        databases = await listDatabases(client);
      } catch (err) {
        await showError(`Database list failed: ${err?.message || String(err)}`, navStack);
        return BACK_VALUE;
      }

      const selectedDb = await selectMenu({
        navStack,
        message: color.cyan('2.2.1 Select which database'),
        entries: databases.slice(0, 30),
        emptyMessage: 'No databases found in your Notion workspace access scope.',
        formatChoice: (db) => ({
          name: `${color.green(db.title)} ${color.dim(`[${db.id}]`)}`,
          value: db
        }),
        pageSize: 15
      });

      if (!selectedDb) return BACK_VALUE;

      // NEW: Select template page (optional)
      const selectedTemplate = await selectNotionTemplate(client, selectedDb.id);
      
      let exportLimit = '';
      try {
        exportLimit = await navStack.wrap('2.2.1.2 Entry Count', async () => askExportLimit());
      } catch (err) {
        await showError(err?.message || String(err), navStack);
        return BACK_VALUE;
      }

      try {
        await runNodeScript({
          titleText: 'Running Export',
          label: `Export file=${path.basename(selectedOutputFile)} TYPE=${TYPE_FROM_ENV}`,
          scriptPath: path.resolve(ROOT, 'scripts/export.mjs'),
          env: {
            TYPE: TYPE_FROM_ENV,
            OUTPUT_FILE: selectedOutputFile,
            NOTION_DATABASE_ID: selectedDb.id,
            NOTION_TEMPLATE_ID: selectedTemplate?.id || '',
            EXPORT_LIMIT: exportLimit
          },
          cwd: ROOT
        });
      } catch (err) {
        await showError(err?.message || String(err), navStack);
      }

      await pause();
      return 'done';
    })
  );
}

/**
 * Export to Notion page flow (placeholder)
 */
async function doExportPageFlow() {
  return navStack.wrap('2.2 Page (dummy entry for now)', async () => {
    await showError('2.2 Page export is a dummy entry for now.\nNo action has been implemented yet.', navStack);
  });
}


/**
 * Main export flow
 */
async function doExportFlow() {
  return navStack.wrap('2. Export', async () => {
    while (true) {
      const selectedOutputFile = await navStack.wrap('2.1 Select which file from /outputs', async () => {
        const exportFiles = await listExportFiles();
        return await selectMenu({
          navStack,
          message: color.cyan('2.1 Select which file from /outputs'),
          entries: exportFiles,
          emptyMessage: `No export files found under ${OUTPUTS_DIR}`,
          formatChoice: (fullPath) => ({
            name: `${color.green(path.basename(fullPath))} ${color.dim(`(${path.relative(ROOT, fullPath)})`)}`,
            value: fullPath
          })
        });
      });

      if (!selectedOutputFile) return;

      while (true) {
        const target = await navStack.wrap('2.2 Choose export target', async () => {
          return await simpleSelect({
            navStack,
            message: color.cyan('2.2 Choose export target'),
            choices: [
              { name: color.green('2.2 Database'), value: 'database' },
              { name: color.yellow('2.2 Page (dummy entry for now)'), value: 'page' },
              { name: color.dim(`Back ← ${navStack.getParent()}`), value: BACK_VALUE }
            ]
          });
        });

        if (target === BACK_VALUE) break;

        if (target === 'database') {
          const result = await doExportDatabaseFlow(selectedOutputFile);
          if (result === BACK_VALUE) continue;
        } else if (target === 'page') {
          await doExportPageFlow();
        }
      }
    }
  });
}

/**
 * Main CLI entry point
 */
async function main() {
  while (true) {
    const action = await simpleSelect({
      navStack,
      message: color.cyan('Select Actions'),
      choices: [
        { name: color.green('1. Prepare'), value: 'prepare' },
        { name: color.green('2. Export'), value: 'export' },
        { name: color.dim('Exit'), value: 'exit' }
      ]
    });

    if (action === 'exit') return;
    
    if (action === 'prepare') {
      await doPrepareFlow();
    } else if (action === 'export') {
      await doExportFlow();
    }
  }
}

main().catch((err) => {
  console.error(color.red(err?.message || String(err)));
  process.exit(1);
});
