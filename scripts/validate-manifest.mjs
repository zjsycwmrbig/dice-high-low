#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const ALLOWED_MODES = new Set(["singleplayer", "lan"]);
const REPO_ID_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const LOCALE_RE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const TAG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const target = process.argv[2] || "./game.manifest.json";
const absPath = path.resolve(process.cwd(), target);
if (!fs.existsSync(absPath)) {
  console.error(`[ERROR] Manifest not found: ${absPath}`);
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(absPath, "utf-8"));
const baseDir = path.dirname(absPath);
const errors = [];

if (manifest.manifestVersion !== "1.0") errors.push('manifestVersion must be "1.0".');
if (typeof manifest.id !== "string" || !REPO_ID_RE.test(manifest.id)) errors.push('id must match "<owner>/<repo>".');
if (typeof manifest.defaultLocale !== "string" || !LOCALE_RE.test(manifest.defaultLocale)) errors.push("Invalid defaultLocale.");
if (!manifest.locales || !manifest.locales[manifest.defaultLocale]) errors.push("defaultLocale missing in locales.");
for (const [loc, item] of Object.entries(manifest.locales || {})) {
  if (!LOCALE_RE.test(loc)) errors.push(`Invalid locale key "${loc}".`);
  if (!item?.name?.trim()) errors.push(`locales["${loc}"].name is required.`);
  if (!item?.summary?.trim()) errors.push(`locales["${loc}"].summary is required.`);
}
if (typeof manifest.logo !== "string" || !manifest.logo.trim()) {
  errors.push("logo is required.");
} else if (!/^https?:\/\//i.test(manifest.logo) && !fs.existsSync(path.resolve(baseDir, manifest.logo))) {
  errors.push(`logo file not found: ${manifest.logo}`);
}
if (!Array.isArray(manifest.modes) || manifest.modes.length === 0 || manifest.modes.some((m) => !ALLOWED_MODES.has(m))) {
  errors.push('modes must be a non-empty array of "singleplayer" and/or "lan".');
}
if (!Array.isArray(manifest.tags) || manifest.tags.length === 0 || manifest.tags.length > 8 || manifest.tags.some((t) => !TAG_RE.test(t))) {
  errors.push("tags must be 1-8 lowercase kebab-case strings.");
}

if (errors.length > 0) {
  for (const e of errors) console.error(`[ERROR] ${e}`);
  process.exit(1);
}
console.log(`[OK] Manifest valid: ${manifest.id} (modes: ${manifest.modes.join(", ")})`);
