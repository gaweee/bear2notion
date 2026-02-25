import OpenAI from "openai";
import { zodToJsonSchema } from "zod-to-json-schema";

const DEFAULT_MODEL = process.env.MODEL || "gpt-4.1-mini";
const clientCache = new Map();
const schemaCache = new WeakMap();

function getClient(apiKey) {
  const key = String(apiKey || "").trim();
  if (!clientCache.has(key)) {
    clientCache.set(key, new OpenAI({ apiKey: key }));
  }
  return clientCache.get(key);
}

function getCachedSchema(zodSchema, jsonSchemaName) {
  let byName = schemaCache.get(zodSchema);
  if (!byName) {
    byName = new Map();
    schemaCache.set(zodSchema, byName);
  }
  if (!byName.has(jsonSchemaName)) {
    byName.set(jsonSchemaName, zodToJsonSchema(zodSchema, jsonSchemaName, { $refStrategy: "none" }));
  }
  return byName.get(jsonSchemaName);
}

function safeJsonParse(text) {
  // Try to extract the first JSON object if the model returns extra text
  const firstBrace = text.indexOf("{");
  const lastBrace = text.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error("No JSON object detected in response");
  }
  const jsonStr = text.slice(firstBrace, lastBrace + 1);
  return JSON.parse(jsonStr);
}

// Generic normalizer which takes a Zod schema and a prompt builder
export async function normalizeOne({ apiKey, md, sourcePath, sourceId }, { zodSchema, buildPrompt, jsonSchemaName = "normalized_object", jsonSchemaOverride }) {
  const client = getClient(apiKey);

  const prompt = buildPrompt({ md, sourcePath });

  // Derive a JSON schema from Zod for strict JSON mode
  const jsonSchema = jsonSchemaOverride || getCachedSchema(zodSchema, jsonSchemaName);

  const resp = await client.responses.create({
    model: DEFAULT_MODEL,
    input: prompt,
    text: {
      format: {
        type: "json_schema",
        name: jsonSchemaName,
        schema: jsonSchema,
        strict: true
      }
    }
  });

  const text = resp.output_text;
  let obj = safeJsonParse(text);

  // Inject required metadata fields if they exist in schema
  if (typeof obj === "object" && obj) {
    if ("source_id" in obj) obj.source_id = sourceId;
    if ("source_path" in obj) obj.source_path = sourcePath;
  }

  // Validate against Zod schema strictly
  obj = zodSchema.parse(obj);

  return obj;
}

export async function normalizeWithRetry(baseArgs, { zodSchema, buildPrompt, jsonSchemaName, jsonSchemaOverride, maxAttempts = 2 } = {}) {
  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await normalizeOne(baseArgs, { zodSchema, buildPrompt, jsonSchemaName, jsonSchemaOverride });
    } catch (e) {
      lastErr = e;
      if (attempt < maxAttempts) {
        // simple jittered backoff to be polite and let rate limits clear
        const delayMs = 300 * attempt + Math.floor(Math.random() * 200);
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }
  throw lastErr;
}

// Verify API key quickly to fail-fast instead of spamming per-item errors
export async function verifyOpenAIKey(apiKey) {
  const client = getClient(apiKey);
  try {
    // Listing models is a low-cost authenticated request
    await client.models.list();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err };
  }
}
