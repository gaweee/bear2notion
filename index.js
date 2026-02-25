import dotenv from "dotenv";
dotenv.config({ override: true });
import path from "path";
import pLimit from "p-limit";

import { findTextbundles, readTextMd } from "./lib/textbundle.js";
import { loadMaster, saveMaster, upsertBySourceId } from "./lib/storage.js";
import { sha256Short, normalizeRelPath } from "./lib/utils.js";
import { RecipeArraySchema } from "./lib/schema.js";
import { normalizeWithRetry, verifyOpenAIKey } from "./lib/ai.js";
import { getNormalizer } from "./lib/normalizers/index.js";

const TYPE = process.env.TYPE || "recipe"; // future: support more types via registry
// Inputs are discovered under ./inputs/<type> (no INPUT_DIR override)
const INPUT_DIR = path.resolve("./inputs", TYPE);
// Default output file to ./outputs/<type>.master.json; allow env override if provided
const OUTPUT_FILE = process.env.OUTPUT_FILE || path.resolve("./outputs", `${TYPE}.master.json`);
const OPENAI_API_KEY = (process.env.OPENAI_API_KEY || "").trim();
const CONCURRENCY = Number(process.env.CONCURRENCY || 3);
const MAX_ATTEMPTS = Number(process.env.MAX_ATTEMPTS || 2);
const SKIP_EXISTING = process.env.SKIP_EXISTING === "1" || process.env.SKIP_EXISTING === "true";
const LIMIT = Number(process.env.LIMIT || 0);

if (!OPENAI_API_KEY) {
  console.error("Missing OPENAI_API_KEY in environment (.env).");
  process.exit(1);
}

async function main() {
  console.log(`Type: ${TYPE}`);
  console.log(`Input dir: ${INPUT_DIR}`);
  console.log(`Output file: ${OUTPUT_FILE}`);
  console.log(`Concurrency: ${CONCURRENCY}, MaxAttempts: ${MAX_ATTEMPTS}, SkipExisting: ${SKIP_EXISTING}${LIMIT ? ", Limit: "+LIMIT : ""}`);

  // Resolve normalizer for type
  const normalizer = getNormalizer(TYPE);

  // Fail fast on bad API key to avoid 401 spam
  const { ok: preflightOk, error } = await verifyOpenAIKey(OPENAI_API_KEY);
  if (!preflightOk) {
    console.error("OpenAI API key verification failed.");
    const msg = error?.message || String(error);
    console.error(msg);
    console.error(
      "Tips: 1) Ensure the value has no leading/trailing spaces, 2) Use a valid API key from https://platform.openai.com/api-keys (User or Project), 3) If using a Project key (sk-proj-), ensure the Project permits the Responses API and your chosen model."
    );
    process.exit(1);
  }

  let bundles = await findTextbundles(INPUT_DIR);
  if (bundles.length === 0) {
    console.error("No .textbundle folders found.");
    process.exit(1);
  }

  if (LIMIT > 0) {
    bundles = bundles.slice(0, LIMIT);
    console.log(`Found ${bundles.length} textbundles (limited).`);
  } else {
    console.log(`Found ${bundles.length} textbundles.`);
  }

  const master = await loadMaster(OUTPUT_FILE);

  // Limit concurrency to avoid rate limits
  const limit = pLimit(CONCURRENCY);

  const results = await Promise.allSettled(
    bundles.map((b) =>
      limit(async () => {
        const { md } = await readTextMd(b.abs);

        const sourcePath = normalizeRelPath(b.rel);
        const sourceId = sha256Short(sourcePath + "::" + md);

        if (SKIP_EXISTING && master.some((r) => r.source_id === sourceId)) {
          return master.find((r) => r.source_id === sourceId);
        }

        const obj = await normalizeWithRetry(
          { apiKey: OPENAI_API_KEY, md, sourcePath, sourceId },
          {
            zodSchema: normalizer.zodSchema,
            buildPrompt: normalizer.buildPrompt,
            jsonSchemaName: `${TYPE}`,
            jsonSchemaOverride: normalizer.jsonSchema,
            maxAttempts: MAX_ATTEMPTS
          }
        );

        return obj;
      })
    )
  );

  let ok = 0;
  let failed = 0;

  for (const r of results) {
    if (r.status === "fulfilled") {
      upsertBySourceId(master, r.value);
      ok += 1;
    } else {
      failed += 1;
      console.error("FAILED:", r.reason?.message || r.reason);
    }
  }

  // Final validation of entire master file
  RecipeArraySchema.parse(master);

  await saveMaster(OUTPUT_FILE, master);

  console.log(`Done. Success: ${ok}, Failed: ${failed}`);
  console.log(`Master contains: ${master.length} recipes`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
