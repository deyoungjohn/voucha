import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function parseEnvContent(content) {
  const entries = [];
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const stripped = line.startsWith("export ") ? line.slice(7).trim() : line;
    const eqIdx = stripped.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = stripped.slice(0, eqIdx).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let val = stripped.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      val = val.slice(1, -1);
    } else {
      const hashIdx = val.indexOf(" #");
      if (hashIdx >= 0) val = val.slice(0, hashIdx).trim();
    }
    entries.push([key, val]);
  }
  return entries;
}

/**
 * Loads local .env / .env.local files from repo root, apps/web, and cwd
 * without overwriting environment variables that are already set.
 */
export function loadLocalEnv() {
  const webRoot = path.resolve(__dirname, "..");
  const repoRoot = path.resolve(webRoot, "..", "..");
  const cwd = process.cwd();

  const candidates = Array.from(
    new Set([
      path.join(cwd, ".env.local"),
      path.join(cwd, ".env"),
      path.join(webRoot, ".env.local"),
      path.join(webRoot, ".env"),
      path.join(repoRoot, ".env.local"),
      path.join(repoRoot, ".env"),
    ]),
  );

  const loadedFiles = [];
  for (const filePath of candidates) {
    if (!fs.existsSync(filePath)) continue;
    try {
      const content = fs.readFileSync(filePath, "utf8");
      for (const [key, val] of parseEnvContent(content)) {
        if (process.env[key] === undefined || process.env[key] === "") {
          process.env[key] = val;
        }
      }
      loadedFiles.push(filePath);
    } catch {
      // Ignore unreadable env file
    }
  }
  return loadedFiles;
}
