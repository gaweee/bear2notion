/**
 * UI utilities for CLI - colors, titles, navigation, and reusable menu components
 */

import { select, input } from '@inquirer/prompts';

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

const BACK_VALUE = '__BACK__';

/**
 * Color helper with chainable API
 */
export const color = {
  cyan: (text) => `${ANSI.cyan}${text}${ANSI.reset}`,
  green: (text) => `${ANSI.green}${text}${ANSI.reset}`,
  yellow: (text) => `${ANSI.yellow}${text}${ANSI.reset}`,
  red: (text) => `${ANSI.red}${text}${ANSI.reset}`,
  magenta: (text) => `${ANSI.magenta}${text}${ANSI.reset}`,
  dim: (text) => `${ANSI.dim}${text}${ANSI.reset}`,
  bold: (text) => `${ANSI.bold}${text}${ANSI.reset}`
};

/**
 * Navigation stack for breadcrumb trail
 */
export class NavStack {
  constructor(rootLabel = 'Select Actions') {
    this.stack = [rootLabel];
  }

  push(segment) {
    this.stack.push(segment);
  }

  pop() {
    if (this.stack.length > 1) {
      this.stack.pop();
    }
  }

  getTitle() {
    return this.stack.join(' > ');
  }

  getParent() {
    return this.stack.length >= 2 ? this.stack[this.stack.length - 2] : 'Previous';
  }

  async wrap(segment, fn) {
    this.push(segment);
    try {
      return await fn();
    } finally {
      this.pop();
    }
  }
}

/**
 * Display title bar with optional text (uses navStack.getTitle() by default)
 */
export function showTitle(text, navStack = null) {
  console.clear();
  const displayText = text || (navStack ? navStack.getTitle() : 'bear2notion');
  console.log(color.cyan('========================================'));
  console.log(color.bold(` ${displayText}`));
  console.log(color.cyan('========================================'));
}

/**
 * Generate back choice with parent context
 */
export function getBackChoice(navStack) {
  const parent = navStack ? navStack.getParent() : 'Previous';
  return {
    name: color.dim(`Back ← ${parent}`),
    value: BACK_VALUE
  };
}

/**
 * Wait for user to press Enter
 */
export async function pause(message = 'Press Enter to continue') {
  await input({ message: color.dim(message), default: '' });
}

/**
 * Generic select menu with automatic empty state handling
 */
export async function selectMenu({
  navStack,
  message,
  entries,
  emptyMessage,
  formatChoice,
  pageSize = 12,
  includeBack = true
}) {
  if (!Array.isArray(entries) || entries.length === 0) {
    showTitle(null, navStack);
    console.log(color.red(emptyMessage));
    await pause();
    return null;
  }

  showTitle(null, navStack);
  const choices = entries.map(formatChoice);
  
  if (includeBack) {
    choices.push(getBackChoice(navStack));
  }

  const selected = await select({ message, pageSize, choices });
  return selected === BACK_VALUE ? null : selected;
}

/**
 * Simple select menu (for non-dynamic choices)
 */
export async function simpleSelect({ navStack, message, choices }) {
  showTitle(null, navStack);
  return await select({ message, choices });
}

/**
 * Text input with optional validation
 */
export async function textInput({ navStack, message, defaultValue = '', validator = null }) {
  showTitle(null, navStack);
  const value = await input({ message, default: defaultValue });
  
  if (validator) {
    const error = validator(value);
    if (error) throw new Error(error);
  }
  
  return value;
}

/**
 * Status badge for script execution
 */
export function statusBadge(status) {
  if (status === 'running') return color.yellow('[RUNNING]');
  if (status === 'success') return color.green('[SUCCESS]');
  if (status === 'failed') return color.red('[FAILED]');
  return color.dim('[PENDING]');
}

/**
 * Render script execution status panel
 */
export function renderStatusPanel(titleText, steps, logs = []) {
  showTitle(titleText);
  console.log(color.magenta('Statuses:'));
  
  for (const step of steps) {
    const detail = step.detail ? ` (${step.detail})` : '';
    console.log(`- ${statusBadge(step.status)} ${step.label}${detail}`);
  }
  
  console.log('');
  console.log(color.magenta('Recent output:'));
  
  if (logs.length === 0) {
    console.log(color.dim('- (no output yet)'));
  } else {
    logs.forEach(line => console.log(`- ${line}`));
  }
}

/**
 * Show error message and pause
 */
export async function showError(message, navStack = null) {
  showTitle(null, navStack);
  console.log(color.red(message));
  await pause();
}

export { BACK_VALUE };
