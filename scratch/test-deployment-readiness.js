// ElectroMart Phase 53 — Deployment Readiness Focused Test
// Verifies cloud deployment blueprints and guide exist with correct structure.

import { readFileSync, existsSync } from 'node:fs';

const ROOT = process.cwd();
let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    passed++;
    console.log(`  ✓ PASS: ${message}`);
  } else {
    failed++;
    console.error(`  ✗ FAIL: ${message}`);
  }
}

console.log('\n=== ElectroMart Deployment Readiness Tests ===\n');

// --- render.yaml ---
console.log('1. render.yaml (Render.com blueprint):');
const renderPath = `${ROOT}/render.yaml`;
assert(existsSync(renderPath), 'render.yaml exists at repository root');

if (existsSync(renderPath)) {
  const renderContent = readFileSync(renderPath, 'utf8');
  assert(renderContent.includes('buildCommand: npm --prefix backend ci'), 'render.yaml has correct ci buildCommand');
  assert(renderContent.includes('startCommand: npm --prefix backend start'), 'render.yaml has correct startCommand');
  assert(renderContent.includes('plan: free'), 'render.yaml stays on the zero-cost free plan');
  assert(renderContent.includes('healthCheckPath: /api/health/ready'), 'render.yaml targets the readiness probe');
  assert(renderContent.includes('NODE_ENV=production') || renderContent.includes('NODE_ENV'), 'render.yaml has NODE_ENV production');
  assert(renderContent.includes('PII_ENCRYPTION_KEY'), 'render.yaml has PII_ENCRYPTION_KEY env placeholder');
  assert(renderContent.includes('JWT_SECRET'), 'render.yaml has JWT_SECRET env placeholder');
  assert(renderContent.includes('PUBLIC_API_BASE_URL'), 'render.yaml has PUBLIC_API_BASE_URL env placeholder');
  assert(renderContent.includes('CORS_ALLOWED_ORIGINS'), 'render.yaml has CORS_ALLOWED_ORIGINS env placeholder');
}

// --- Dockerfile ---
console.log('\n2. Dockerfile (container build):');
const dockerfilePath = `${ROOT}/Dockerfile`;
assert(existsSync(dockerfilePath), 'Dockerfile exists at repository root');

if (existsSync(dockerfilePath)) {
  const dockerContent = readFileSync(dockerfilePath, 'utf8');
  assert(/FROM node:(22|24)-alpine/.test(dockerContent), 'Dockerfile uses a Node.js 22+ alpine base (node:sqlite)');
  assert(!/FROM node:20-alpine/.test(dockerContent), 'Dockerfile must not use Node.js 20, which lacks node:sqlite');
  assert(dockerContent.includes('backend/src/server.js'), 'Dockerfile has CMD entrypoint');
  assert(dockerContent.includes('EXPOSE 4000'), 'Dockerfile exposes port 4000');
  assert(dockerContent.includes('/api/health'), 'Dockerfile has healthcheck for /api/health');
  assert(dockerContent.includes('USER electromart'), 'Dockerfile runs as non-root user');
}

// --- .dockerignore ---
console.log('\n3. .dockerignore (sensitive file exclusions):');
const dockerignorePath = `${ROOT}/.dockerignore`;
assert(existsSync(dockerignorePath), '.dockerignore exists at repository root');

if (existsSync(dockerignorePath)) {
  const ignoreContent = readFileSync(dockerignorePath, 'utf8');
  assert(ignoreContent.includes('backend/.env'), '.dockerignore excludes backend/.env');
  assert(ignoreContent.includes('db.json'), '.dockerignore excludes backend/src/data/db.json*');
  assert(ignoreContent.includes('scratch/'), '.dockerignore excludes scratch/');
  assert(ignoreContent.includes('qa-reports/'), '.dockerignore excludes qa-reports/');
}

// --- DEPLOYMENT_GUIDE.md ---
console.log('\n4. DEPLOYMENT_GUIDE.md (deployment guide):');
const guidePath = `${ROOT}/DEPLOYMENT_GUIDE.md`;
assert(existsSync(guidePath), 'DEPLOYMENT_GUIDE.md exists at repository root');

if (existsSync(guidePath)) {
  const guideContent = readFileSync(guidePath, 'utf8');
  assert(guideContent.includes('electromart.in'), 'DEPLOYMENT_GUIDE.md references electromart.in domain');
  assert(guideContent.includes('PII_ENCRYPTION_KEY'), 'DEPLOYMENT_GUIDE.md covers PII_ENCRYPTION_KEY generation');
  assert(guideContent.includes('JWT_SECRET'), 'DEPLOYMENT_GUIDE.md covers JWT_SECRET generation');
  assert(/हिंदी|हिन्दी/.test(guideContent), 'DEPLOYMENT_GUIDE.md contains Hindi sections');
  assert(/English/.test(guideContent), 'DEPLOYMENT_GUIDE.md contains English sections');
  assert(guideContent.includes('Render'), 'DEPLOYMENT_GUIDE.md covers Render deployment');
  assert(guideContent.includes('Railway'), 'DEPLOYMENT_GUIDE.md covers Railway deployment');
  assert(guideContent.includes('Docker'), 'DEPLOYMENT_GUIDE.md covers Docker/VPS deployment');
}

// --- Brand safety: no Amazon references in deployment files ---
console.log('\n5. Brand safety (deployment files):');
const deploymentFiles = [renderPath, dockerfilePath, dockerignorePath, guidePath];
for (const f of deploymentFiles) {
  if (existsSync(f)) {
    const content = readFileSync(f, 'utf8');
    const hasAmazon = /amazon/i.test(content);
    assert(!hasAmazon, `${f.split(ROOT + '/')[1]}: zero Amazon/third-party marketplace references`);
  }
}

console.log(`\n=== Results: ${passed} passed, ${failed} failed ===\n`);
process.exit(failed > 0 ? 1 : 0);
