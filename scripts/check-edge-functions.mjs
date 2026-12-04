// Parse every Edge Function TypeScript file with esbuild. This catches syntax
// errors in CI and locally without requiring Deno. Full type-checking runs in
// the `edge` CI job with `deno check`.

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { transform } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const functionsDir = path.join(root, "supabase", "functions");

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walk(full)));
    } else if (entry.isFile() && entry.name.endsWith(".ts")) {
      files.push(full);
    }
  }
  return files;
}

const files = await walk(functionsDir);
let failures = 0;

for (const file of files) {
  const source = await readFile(file, "utf8");
  try {
    await transform(source, {
      loader: "ts",
      sourcefile: path.relative(root, file),
      format: "esm",
    });
  } catch (error) {
    failures += 1;
    console.error(`\n${path.relative(root, file)}`);
    console.error(error instanceof Error ? error.message : error);
  }
}

if (failures > 0) {
  console.error(`\n${failures} Edge Function file(s) failed to parse.`);
  process.exit(1);
}

console.log(`Parsed ${files.length} Edge Function files.`);
