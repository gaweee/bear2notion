bear2notion (extensible)

Overview
- Processes Bear .textbundle notes into normalized JSON records using an LLM.
- Architected to support multiple content types via a pluggable normalizer registry (currently: recipe).

Quick start
1) Install deps

```sh
npm install
```

2) Prepare environment
- Copy .env.example to .env and set your keys.

Required env vars
- OPENAI_API_KEY: your OpenAI API key

Optional env vars
- TYPE: normalization type (default: recipe)
- OUTPUT_FILE: output JSON file (default: ./outputs/<TYPE>.master.json)
- CONCURRENCY: parallel calls to the model (default: 3)
- MAX_ATTEMPTS: retries per item (default: 2)
- SKIP_EXISTING: if true/1, skip items already present in master (default: false)
- MODEL: override OpenAI model (default: gpt-4.1-mini)
- LIMIT: process only the first N inputs (default: 0 = all)

Run
Input discovery
- The tool looks for .textbundle folders under: `./inputs/<TYPE>`
  - For example: `./inputs/recipe/**.textbundle`

Run
```sh
npm run run
```

Quick low-cost test (limit to 1 input)
```sh
LIMIT=1 CONCURRENCY=1 MAX_ATTEMPTS=1 npm run run
```

Interactive CLI (menu)
```sh
npm run cli
```
Controls:
- Arrow keys (or j/k) to move
- Enter to select
- Shows live status for commands: PENDING/RUNNING/SUCCESS/FAILED with recent output lines

Menu flow:
- Select Actions:
  - 1. Prepare
    - 1.1 Select which folder from /inputs
  - 2. Export
    - 2.1 Select which file from /outputs
    - 2.2 Database
      - 2.2.1 Select which database via notionhq/client
      - 2.2.1.1 How many entries to select (empty = max)
    - 2.2 Page (dummy entry for now)

2-step process (Prepare → Export)

1) Prepare (post-process master JSON without AI)
```sh
npm run prepare
# or preview only
npm run format:dry
```

2) Export to Notion
Environment:
- NOTION_API_KEY: required
- UPSERT_MODE: 'skip' (default) or 'update_properties'
- NOTION_HERO_IMAGE_URL: optional image URL for the top of each page
- Optional property names (override defaults):
  - NOTION_PROP_SOURCE_ID (default: "Source ID")
  - NOTION_PROP_SOURCE_PATH (default: "Source Path")
  - NOTION_PROP_COOKING_TIME (default: "Cooking Time")
  - NOTION_PROP_CUISINE (default: "Cuisine")
  - NOTION_PROP_PROTEIN (default: "Protein")
  - NOTION_PROP_TAGS (default: "Tags")
  - NOTION_PROP_CONFIDENCE (default: "Confidence")

Run export:
```sh
npm run export
```
Notes:
- The exporter upserts by Source ID. By default it skips existing pages; set UPSERT_MODE=update_properties to update page properties.
- It creates simple body blocks: Ingredients (bulleted), Steps (numbered), Notes (paragraph), and an optional hero image at the top.

Troubleshooting API key (401 incorrect key)
- Ensure `.env` contains a correct `OPENAI_API_KEY` without extra spaces.
- Both classic `sk-...` and project `sk-proj-...` keys are supported. If using a project key, verify the project allows the Responses API and your selected model.
- The app now fails fast on invalid keys before processing inputs.

Notes
- JSON output is enforced via the OpenAI Responses API json_schema mode using a schema generated from Zod.
- The master file is validated with Zod before being saved.
- A stable source_id is computed from path+content for idempotency.

Extending to new types
- Implement a normalizer in lib/normalizers/<type>.js that exports:
  - zodSchema: a Zod object schema for the output
  - buildPrompt({ md, sourcePath }): returns the instruction prompt for the model
  - type: the string id (e.g., "workout")
- Register it in lib/normalizers/index.js via registry.set("<type>", yourTypeObject)
- Place input .textbundle folders under `./inputs/<type>/`
- OUTPUT_FILE defaults to `./outputs/<type>.master.json` (override with env if desired)
