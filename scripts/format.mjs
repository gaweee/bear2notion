import fs from 'fs/promises';
import path from 'path';
import { RecipeArraySchema } from '../lib/schema.js';
import { loadMaster, saveMaster } from '../lib/storage.js';

const TYPE = process.env.TYPE || 'recipe';
const DRY_RUN = process.env.DRY_RUN === '1' || process.env.DRY_RUN === 'true';
const OUTPUT_FILE = process.env.OUTPUT_FILE || path.resolve('./outputs', `${TYPE}.master.json`);

function isLetter(ch) {
  return /[A-Za-z]/.test(ch);
}

function sentenceCasePhrase(str) {
  if (!str) return str;
  const original = str;
  let s = str.trim();
  if (s.length === 0) return s;

  // Preserve exact optional prefix, then case the remainder
  const optPrefix = '(optional) ';
  let prefix = '';
  if (s.toLowerCase().startsWith(optPrefix)) {
    prefix = optPrefix; // keep as exact lowercase per spec
    s = s.slice(optPrefix.length);
  }

  // Lowercase the remaining content, then uppercase first alphabetical character
  let lower = s.toLocaleLowerCase();
  const chars = Array.from(lower);
  for (let i = 0; i < chars.length; i++) {
    if (isLetter(chars[i])) {
      chars[i] = chars[i].toUpperCase();
      break;
    }
  }
  return (prefix + chars.join(''));
}

function sentenceCaseText(str) {
  if (str == null) return str;
  let s = String(str).trim();
  if (s.length === 0) return s;

  // Lowercase all, then capitalize first letter after sentence boundaries.
  const lower = s.toLocaleLowerCase();
  const out = [];
  let capitalizeNext = true;
  for (let i = 0; i < lower.length; i++) {
    const ch = lower[i];
    if (capitalizeNext && isLetter(ch)) {
      out.push(ch.toUpperCase());
      capitalizeNext = false;
      continue;
    }
    out.push(ch);
    if (/[.!?]/.test(ch)) {
      // capitalize first letter after a boundary followed by space(s)
      capitalizeNext = true;
    }
  }
  return out.join('');
}

function applyFormatting(master) {
  let changed = 0;
  for (const r of master) {
    // recipe-level notes
    const newNotes = sentenceCaseText(r.notes);
    if (newNotes !== r.notes) {
      r.notes = newNotes;
      changed++;
    }

    // ingredients
    if (Array.isArray(r.ingredients)) {
      for (const ing of r.ingredients) {
        const newIng = sentenceCasePhrase(ing.ingredient);
        const newNotesIng = ing.notes == null ? null : sentenceCaseText(ing.notes);
        if (newIng !== ing.ingredient) {
          ing.ingredient = newIng;
          changed++;
        }
        if (newNotesIng !== ing.notes) {
          ing.notes = newNotesIng;
          changed++;
        }
      }
    }
  }
  return { changed, master };
}

async function main() {
  console.log(`\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
  console.log(`📝 Formatting Master File`);
  console.log(`   File: ${OUTPUT_FILE}`);
  console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`);

  console.log(`Loading master file...`);
  const master = await loadMaster(OUTPUT_FILE);
  
  console.log(`Loaded ${master.length} entries.`);
  
  // Validate before
  console.log(`Validating schema before formatting...`);
  RecipeArraySchema.parse(master);

  console.log(`Applying sentence case formatting...\n`);
  const { changed } = applyFormatting(master);

  // Validate after
  console.log(`Validating schema after formatting...`);
  RecipeArraySchema.parse(master);

  if (changed === 0) {
    console.log('\n✨ No changes needed. File is already properly formatted.\n');
    return;
  }

  if (DRY_RUN) {
    console.log(`\n🔍 DRY_RUN mode: Would change ${changed} fields. No file written.\n`);
    return;
  }

  // Backup existing file
  try {
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    const backup = `${OUTPUT_FILE}.bak.${ts}`;
    const txt = await fs.readFile(OUTPUT_FILE, 'utf8');
    await fs.writeFile(backup, txt, 'utf8');
    console.log(`Backup created: ${backup}`);
  } catch (e) {
    // If file didn't exist yet, ignore
  }

  console.log(`Saving formatted data...`);
  await saveMaster(OUTPUT_FILE, master);
  
  console.log(`\n✨ Done! Updated ${changed} fields and saved to master.\n`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
