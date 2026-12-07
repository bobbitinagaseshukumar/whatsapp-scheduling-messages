import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const SOURCE_DIR = path.join(ROOT_DIR, 'backend', 'src', 'shared', 'messaging');
const TARGET_DIR = path.join(ROOT_DIR, 'supabase', 'functions', '_shared', 'messaging');

const BANNER = '// AUTO-SYNCED FROM backend/src/shared/messaging/ — DO NOT EDIT DIRECTLY.\n\n';

export function transformForDeno(sourceContent) {
  const rewritten = sourceContent.replace(
    /(from\s+['"])(\.\/[a-zA-Z0-9_-]+)(['"])/g,
    (_m, p1, mod, p3) => (mod.endsWith('.ts') ? `${p1}${mod}${p3}` : `${p1}${mod}.ts${p3}`),
  );
  return `${BANNER}${rewritten}`;
}

function main() {
  if (!fs.existsSync(SOURCE_DIR)) {
    console.error(`Source directory not found: ${SOURCE_DIR}`);
    process.exit(1);
  }

  fs.mkdirSync(TARGET_DIR, { recursive: true });
  const files = fs
    .readdirSync(SOURCE_DIR)
    .filter((f) => f.endsWith('.ts'))
    .sort();

  const existingTargetFiles = fs.existsSync(TARGET_DIR)
    ? fs.readdirSync(TARGET_DIR).filter((f) => f.endsWith('.ts'))
    : [];
  for (const existing of existingTargetFiles) {
    if (!files.includes(existing)) {
      fs.unlinkSync(path.join(TARGET_DIR, existing));
    }
  }

  for (const file of files) {
    const srcPath = path.join(SOURCE_DIR, file);
    const dstPath = path.join(TARGET_DIR, file);
    const content = fs.readFileSync(srcPath, 'utf8');
    fs.writeFileSync(dstPath, transformForDeno(content), 'utf8');
  }

  console.log(
    `Synced ${files.length} shared messaging files -> ${path.relative(ROOT_DIR, TARGET_DIR)}`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  main();
}
