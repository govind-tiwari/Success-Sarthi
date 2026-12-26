import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const rootAppDir = path.join(rootDir, 'app');
const srcAppDir = path.join(rootDir, 'src', 'app');

const NEXT_ROUTE_FILE =
  /^(page|layout|route|loading|error|not-found|template|default|global-error)\.(js|jsx|ts|tsx|mjs|cjs)$/;

function hasNextRouteFiles(dir) {
  if (!fs.existsSync(dir)) return false;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === 'build' || entry.name === 'node_modules') continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (hasNextRouteFiles(fullPath)) return true;
    } else if (NEXT_ROUTE_FILE.test(entry.name)) {
      return true;
    }
  }
  return false;
}

if (!fs.existsSync(srcAppDir)) {
  console.warn('[prepare-web-build] Warning: src/app directory not found.');
  process.exit(0);
}

if (!fs.existsSync(rootAppDir)) {
  process.exit(0);
}

if (hasNextRouteFiles(rootAppDir)) {
  console.log('[prepare-web-build] Root /app contains Next.js route files; leaving it untouched.');
  process.exit(0);
}

const isCi = Boolean(
  process.env.VERCEL ||
    process.env.AWS_APP_ID ||
    process.env.AMPLIFY_BRANCH ||
    process.env.AWS_BRANCH ||
    process.env.CI ||
    process.env.CLEAN_NON_NEXT_APP === '1'
);

if (isCi) {
  fs.rmSync(rootAppDir, { recursive: true, force: true });
  console.log(
    '[prepare-web-build] Removed non-Next.js root /app directory (Android artifacts) so Next.js serves src/app/.'
  );
  process.exit(0);
}

console.error(
  [
    '[prepare-web-build] ERROR: A root /app directory exists without Next.js route files.',
    'Next.js ignores src/app/ whenever a root /app/ directory exists, which causes 404 errors on every page and API route.',
    'Move Android files into android/app/ or re-run with CLEAN_NON_NEXT_APP=1 (or remove root /app/).',
  ].join('\n')
);
process.exit(1);
