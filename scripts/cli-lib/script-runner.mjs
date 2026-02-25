/**
 * Script execution with live status updates and output streaming
 */

import path from 'path';
import { spawn } from 'child_process';
import { renderStatusPanel } from './ui.mjs';

const MAX_LOG_LINES = 18;

/**
 * Run a Node.js script with real-time status updates
 */
export async function runNodeScript({
  titleText,
  label,
  scriptPath,
  env = {},
  cwd = process.cwd()
}) {
  const steps = [{ 
    label, 
    detail: path.basename(scriptPath), 
    status: 'running' 
  }];
  
  const logs = [];

  const pushLine = (line) => {
    const trimmed = String(line || '').trimEnd();
    if (!trimmed) return;
    
    for (const part of trimmed.split(/\r?\n/)) {
      if (!part) continue;
      logs.push(part);
      if (logs.length > MAX_LOG_LINES) logs.shift();
    }
    
    renderStatusPanel(titleText, steps, logs);
  };

  renderStatusPanel(titleText, steps, logs);

  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [scriptPath], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ...env }
    });

    child.stdout.on('data', (chunk) => pushLine(chunk.toString()));
    child.stderr.on('data', (chunk) => pushLine(chunk.toString()));

    child.on('close', (code) => {
      steps[0].status = code === 0 ? 'success' : 'failed';
      renderStatusPanel(titleText, steps, logs);
      
      if (code === 0) {
        return resolve();
      }
      
      reject(new Error(`${path.basename(scriptPath)} exited with code ${code}`));
    });

    child.on('error', (err) => {
      steps[0].status = 'failed';
      pushLine(err?.message || String(err));
      reject(err);
    });
  });
}

/**
 * Run multiple scripts sequentially with combined status panel
 */
export async function runScriptSequence({ titleText, scripts, cwd = process.cwd() }) {
  for (const script of scripts) {
    await runNodeScript({
      titleText,
      label: script.label,
      scriptPath: script.path,
      env: script.env || {},
      cwd
    });
  }
}
