import dotenv from 'dotenv';
dotenv.config({ override: true });

import fs from 'fs/promises';
import path from 'path';
import { spawn } from 'child_process';
import { select, input, confirm } from '@inquirer/prompts';
import { Client } from '@notionhq/client';

const ROOT = process.cwd();
const INPUTS_DIR = path.resolve(ROOT, 'inputs');
const OUTPUTS_DIR = path.resolve(ROOT, 'outputs');
const TYPE_FROM_ENV = (process.env.TYPE || '').trim() || 'recipe';
const NOTION_API_KEY = (process.env.NOTION_API_KEY || '').trim();
const MAX_LOG_LINES = 18;

const ANSI = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  cyan: '\x1b[36m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  magenta: '\x1b[35m'
};

function color(code, text) {
  return `${code}${text}${ANSI.reset}`;
}

function title(text) {
  console.clear();
  console.log(color(ANSI.cyan, '========================================'));
  console.log(color(ANSI.bold, ` ${text}`));
  console.log(color(ANSI.cyan, '========================================'));
}

function statusBadge(status) {
  if (status === 'running') return color(ANSI.yellow, '[RUNNING]');
  if (status === 'success') return color(ANSI.green, '[SUCCESS]');
  if (status === 'failed') return color(ANSI.red, '[FAILED]');
  return color(ANSI.dim, '[PENDING]');
}

async function pause() {
  await input({ message: color(ANSI.dim, 'Press Enter to continue'), default: '' });
}

async function listInputTypes() {
  try {
    const dirents = await fs.readdir(INPUTS_DIR, { withFileTypes: true });
    return dirents
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

async function listExportFiles() {
  try {
    const dirents = await fs.readdir(OUTPUTS_DIR, { withFileTypes: true });
    return dirents
      .filter((d) => d.isFile())
      .map((d) => d.name)
      .filter((name) => name.endsWith('.json'))
      .sort((a, b) => a.localeCompare(b))
      .map((name) => path.resolve(OUTPUTS_DIR, name));
  } catch {
    return [];
  }
}

function renderRunStatusPanel(titleText, steps, logs = []) {
  title(titleText);
  console.log(color(ANSI.magenta, 'Statuses:'));
  for (const step of steps) {
    const detail = step.detail ? ` (${step.detail})` : '';
    console.log(`- ${statusBadge(step.status)} ${step.label}${detail}`);
  }
  console.log('');
  console.log(color(ANSI.magenta, 'Recent output:'));
  if (logs.length === 0) {
    console.log(color(ANSI.dim, '- (no output yet)'));
  } else {
    for (const line of logs) {
      console.log(`- ${line}`);
    }
  }
}

async function runNodeScriptWithStatus(titleText, label, scriptPath, env = {}) {
  const steps = [{ label, detail: path.basename(scriptPath), status: 'running' }];
  const logs = [];

  const pushLine = (line) => {
    const trimmed = String(line || '').trimEnd();
    if (!trimmed) return;
    for (const part of trimmed.split(/\r?\n/)) {
      if (!part) continue;
      logs.push(part);
      if (logs.length > MAX_LOG_LINES) logs.shift();
    }
    renderRunStatusPanel(titleText, steps, logs);
  };

  renderRunStatusPanel(titleText, steps, logs);

  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [scriptPath], {
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ...env }
    });

    child.stdout.on('data', (chunk) => pushLine(chunk.toString()));
    child.stderr.on('data', (chunk) => pushLine(chunk.toString()));

    child.on('close', (code) => {
      if (code === 0) {
        steps[0].status = 'success';
        renderRunStatusPanel(titleText, steps, logs);
        return resolve();
      }
      steps[0].status = 'failed';
      renderRunStatusPanel(titleText, steps, logs);
      reject(new Error(`${path.basename(scriptPath)} exited with code ${code}`));
    });

    child.on('error', (err) => {
      steps[0].status = 'failed';
      pushLine(err?.message || String(err));
      reject(err);
    });
  });
}

async function doPrepareFlow() {
  const header = 'Select Actions > 1. Prepare > 1.1 Select which folder from /inputs';
  const types = await listInputTypes();

  if (types.length === 0) {
    title(header);
    console.log(color(ANSI.red, `No input folders found under ${INPUTS_DIR}`));
    await pause();
    return;
  }

  const selectedType = await select({
    message: color(ANSI.cyan, '1.1 Select which folder from /inputs'),
    pageSize: 12,
    choices: [
      ...types.map((type) => ({ name: color(ANSI.green, type), value: type })),
      { name: color(ANSI.dim, 'Back'), value: null }
    ]
  });

  if (!selectedType) return;

  try {
    await runNodeScriptWithStatus(
      'Running Prepare',
      `Prepare TYPE=${selectedType}`,
      path.resolve(ROOT, 'scripts/format.mjs'),
      { TYPE: selectedType }
    );
  } catch (err) {
    title('Prepare Failed');
    console.log(color(ANSI.red, err?.message || String(err)));
  }

  await pause();
}

async function listNotionDatabases(client) {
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
    if (all.length >= 100) break;
  }

  return all;
}

async function askExportLimit() {
  const raw = (await input({
    message: color(ANSI.cyan, '2.2.1.1 How many entries to select? (empty = max)'),
    default: ''
  })).trim();

  if (raw === '') return '';
  const num = Number(raw);

  if (!Number.isInteger(num) || num <= 0) {
    throw new Error('Invalid number. Please enter a positive integer, or empty for max.');
  }

  return String(num);
}

async function doExportDatabaseFlow(selectedOutputFile) {
  const header = 'Select Actions > 2. Export > 2.2 Database > 2.2.1 Select database';
  title(header);

  if (!NOTION_API_KEY) {
    console.log(color(ANSI.red, 'Missing NOTION_API_KEY in environment (.env).'));
    await pause();
    return;
  }

  const client = new Client({ auth: NOTION_API_KEY });

  let databases;
  try {
    databases = await listNotionDatabases(client);
  } catch (err) {
    title(header);
    console.log(color(ANSI.red, `Database list failed: ${err?.message || String(err)}`));
    await pause();
    return;
  }

  if (databases.length === 0) {
    title(header);
    console.log(color(ANSI.red, 'No databases found in your Notion workspace access scope.'));
    await pause();
    return;
  }

  const selectedDb = await select({
    message: color(ANSI.cyan, '2.2.1 Select which database'),
    pageSize: 15,
    choices: [
      ...databases.slice(0, 30).map((db) => ({
        name: `${color(ANSI.green, db.title)} ${color(ANSI.dim, `[${db.id}]`)}`,
        value: db
      })),
      { name: color(ANSI.dim, 'Back'), value: null }
    ]
  });

  if (!selectedDb) return;

  const shouldRun = await confirm({
    message: color(ANSI.cyan, `Run export using ${path.basename(selectedOutputFile)} to DB ${selectedDb.title}?`),
    default: true
  });

  if (!shouldRun) return;

  let exportLimit = '';
  try {
    exportLimit = await askExportLimit();
  } catch (err) {
    title(header);
    console.log(color(ANSI.red, err?.message || String(err)));
    await pause();
    return;
  }

  try {
    await runNodeScriptWithStatus(
      'Running Export',
      `Export file=${path.basename(selectedOutputFile)} TYPE=${TYPE_FROM_ENV}`,
      path.resolve(ROOT, 'scripts/export.mjs'),
      {
        TYPE: TYPE_FROM_ENV,
        OUTPUT_FILE: selectedOutputFile,
        NOTION_DATABASE_ID: selectedDb.id,
        EXPORT_LIMIT: exportLimit
      }
    );
  } catch (err) {
    title('Export Failed');
    console.log(color(ANSI.red, err?.message || String(err)));
  }

  await pause();
}

async function doExportPageFlow() {
  title('Select Actions > 2. Export > 2.2 Page');
  console.log(color(ANSI.yellow, '2.2 Page export is a dummy entry for now.'));
  console.log(color(ANSI.dim, 'No action has been implemented yet.'));
  await pause();
}

async function doExportFlow() {
  const exportFiles = await listExportFiles();
  const fileHeader = 'Select Actions > 2. Export > 2.1 Select which file from /outputs';

  if (exportFiles.length === 0) {
    title(fileHeader);
    console.log(color(ANSI.red, `No export files found under ${OUTPUTS_DIR}`));
    await pause();
    return;
  }

  const selectedOutputFile = await select({
    message: color(ANSI.cyan, '2.1 Select which file from /outputs'),
    pageSize: 12,
    choices: [
      ...exportFiles.map((fullPath) => ({
        name: `${color(ANSI.green, path.basename(fullPath))} ${color(ANSI.dim, `(${path.relative(ROOT, fullPath)})`)}`,
        value: fullPath
      })),
      { name: color(ANSI.dim, 'Back'), value: null }
    ]
  });

  if (!selectedOutputFile) return;

  const target = await select({
    message: color(ANSI.cyan, '2.2 Choose export target'),
    choices: [
      { name: color(ANSI.green, '2.2 Database'), value: 'database' },
      { name: color(ANSI.yellow, '2.2 Page (dummy entry for now)'), value: 'page' },
      { name: color(ANSI.dim, 'Back'), value: 'back' }
    ]
  });

  if (target === 'database') {
    await doExportDatabaseFlow(selectedOutputFile);
    return;
  }

  if (target === 'page') {
    await doExportPageFlow();
  }
}

async function main() {
  while (true) {
    const action = await select({
      message: color(ANSI.cyan, 'Select Actions'),
      choices: [
        { name: color(ANSI.green, '1. Prepare'), value: 'prepare' },
        { name: color(ANSI.green, '2. Export'), value: 'export' },
        { name: color(ANSI.dim, 'Exit'), value: 'exit' }
      ]
    });

    if (action === 'exit') return;
    if (action === 'prepare') {
      await doPrepareFlow();
      continue;
    }
    if (action === 'export') {
      await doExportFlow();
    }
  }
}

main().catch((err) => {
  console.error(color(ANSI.red, err?.message || String(err)));
  process.exit(1);
});
