#!/usr/bin/env node
/**
 * scripts/run-affected-tests.mjs
 *
 * Fast intelligent test runner that maps git diff / changed files to
 * their affected test suites across frontend, server, shared packages,
 * site, and optionally Playwright E2E.
 *
 * Usage:
 *   npm run test:fast                  # Fast affected test run for current changes
 *   node scripts/run-affected-tests.mjs --dry-run   # List affected tests without running
 *   node scripts/run-affected-tests.mjs --staged    # Only analyze staged changes
 *   node scripts/run-affected-tests.mjs --branch main # Compare against another branch
 *   node scripts/run-affected-tests.mjs --e2e       # Include affected Playwright specs
 *   node scripts/run-affected-tests.mjs path/to/file.ts # Test for explicit files
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const rootDir = resolve(dirname(__filename), '..');
const frontendDir = join(rootDir, 'frontend-next');
const serverDir = join(rootDir, 'server');
const packagesDir = join(rootDir, 'packages');

// Parse CLI flags
const args = process.argv.slice(2);
const isDryRun = args.includes('--dry-run') || args.includes('--list');
const isStagedOnly = args.includes('--staged');
const isVerbose = args.includes('--verbose') || args.includes('-v');
const includeE2E = args.includes('--e2e');
const isAll = args.includes('--all');
const branchIndex = args.indexOf('--branch');
const branchRef = branchIndex !== -1 && args[branchIndex + 1] ? args[branchIndex + 1] : null;

// Filter out flag args to find any explicit file paths passed
const explicitFiles = args.filter(
  (arg, index) =>
    !arg.startsWith('-') &&
    (branchIndex === -1 || (index !== branchIndex && index !== branchIndex + 1)),
);

/**
 * Normalizes file paths to POSIX forward slashes relative to rootDir.
 */
function normalizePath(filePath) {
  const abs = resolve(rootDir, filePath);
  return relative(rootDir, abs).replace(/\\/g, '/');
}

/**
 * Collect changed files using git.
 */
function getChangedFiles() {
  if (explicitFiles.length > 0) {
    return explicitFiles.map(normalizePath).filter((f) => existsSync(join(rootDir, f)));
  }

  if (isAll) {
    return ['ALL'];
  }

  const git = (...args) => execFileSync('git', args, { cwd: rootDir, encoding: 'utf8' });
  const paths = (...args) =>
    git(...args)
      .split('\0')
      .filter(Boolean);
  // Keep both sides of moves and include deletions: a removed source file
  // can still affect tests for its former domain.
  const diff = (...args) => paths('diff', '--name-only', '--no-renames', '-z', ...args, '--');
  if (branchRef) {
    const base = git('rev-parse', '--verify', '--end-of-options', `${branchRef}^{commit}`).trim();
    return diff(`${base}...HEAD`);
  }
  const staged = diff('--cached');
  if (isStagedOnly) return staged;
  return [
    ...new Set([
      ...staged,
      ...diff(),
      ...paths('ls-files', '--others', '--exclude-standard', '-z'),
    ]),
  ];
}

/**
 * Scan directory safely for files matching predicate.
 */
function safeReaddir(dir) {
  try {
    if (!existsSync(dir)) return [];
    return readdirSync(dir);
  } catch {
    return [];
  }
}

function walkFiles(dir, prefix = '') {
  const out = [];
  for (const entry of safeReaddir(dir)) {
    const path = join(dir, entry);
    const rel = prefix ? `${prefix}/${entry}` : entry;
    try {
      if (readdirSync(path).length >= 0) {
        out.push(...walkFiles(path, rel));
        continue;
      }
    } catch {
      // regular file
    }
    out.push(rel);
  }
  return out;
}

// Available test suites cache. Production-web unit tests are co-located
// Vitest files; e2e specs live in frontend-next/e2e.
const availableFrontendTests = walkFiles(join(frontendDir, 'app'), 'app').filter((f) =>
  f.endsWith('.test.ts'),
);
const availableServerTests = safeReaddir(join(serverDir, 'test')).filter(
  (f) => (f.endsWith('.test.js') || f.endsWith('.test.mjs')) && !f.startsWith('.'),
);
const availableE2ESpecs = safeReaddir(join(frontendDir, 'e2e')).filter((f) =>
  f.endsWith('.spec.ts'),
);

// Domain mapping rules for the production React Router frontend. Keep this
// deliberately coarse: co-located exact tests are preferred, and these rules
// only widen shared surfaces whose behaviour crosses module boundaries.
const frontendDomainMappings = [
  {
    match: /frontend-next\/app\/features\/chat\/(?:transport|messages|sessionQueries|activityRuns)/,
    tests: [
      'app/features/chat/transport.test.ts',
      'app/features/chat/messages.test.ts',
      'app/features/chat/sessionQueries.test.ts',
      'app/features/chat/activityRuns.test.ts',
    ],
    specs: ['workspace.spec.ts'],
  },
  {
    match: /frontend-next\/app\/features\/chat\/viz\//,
    tests: [
      'app/features/chat/viz/latex.test.ts',
      'app/features/chat/viz/figureData.test.ts',
      'app/features/chat/viz/sandboxMath.test.ts',
      'app/features/chat/viz/semantic.test.ts',
    ],
    specs: ['workspace.spec.ts', 'plotly-check.spec.ts'],
  },
  {
    match: /frontend-next\/app\/features\/chat\/surface\/simulation\//,
    tests: ['app/features/chat/surface/simulation/sceneGeometry.test.ts'],
    specs: ['workspace.spec.ts'],
  },
  {
    match: /frontend-next\/app\/features\/library\//,
    tests: ['app/features/library/utils.test.ts'],
    specs: ['library-office-preview.spec.ts', 'workspace.spec.ts'],
  },
  {
    match: /frontend-next\/app\/features\/auth\//,
    tests: ['app/features/auth/nativeHandoff.test.ts'],
    specs: ['android-login-handoff.spec.ts'],
  },
  {
    match: /frontend-next\/app\/(?:ui\/RichText|lib\/mathText|lib\/publicShare)/,
    tests: ['app/ui/RichText.test.ts', 'app/lib/mathText.test.ts', 'app/lib/publicShare.test.ts'],
    specs: [],
  },
];

// Domain mapping rules for Server
const serverDomainMappings = [
  {
    match: /server\/src\/(?:services\/fileParsers\/|routes\/content\/fileExtract\.ts$)/,
    tests: ['fileParsersFormats.test.js', 'fileParserWorker.test.mjs', 'attachmentReader.test.js'],
  },
  {
    match: /server\/src\/services\/(pyodide|codeInterpreter)/,
    tests: ['pyodideWorker.test.mjs', 'codeInterpreter.test.js'],
  },
  {
    match: /server\/src\/services\/embeddings\//,
    tests: ['embedding.test.js', 'embeddingConfig.test.js', 'contentExtractorLifecycle.test.js'],
  },
  {
    match: /server\/src\/services\/embeddings\/(?:rag|chunk)/,
    tests: [
      'rag.test.js',
      'ragChunkWorker.test.mjs',
      'chunkIndex.test.js',
      'hybridRetrieval.test.mjs',
    ],
  },
  {
    match: /server\/src\/services\/rag/,
    tests: ['rag.test.js', 'hybridRetrieval.test.mjs'],
  },
  {
    match: /server\/src\/routes\/chat\//,
    tests: [
      'llmStreamLifecycle.test.js',
      'chatTiming.test.mjs',
      'chatTurns.test.js',
      'chatTurnHeartbeat.test.mjs',
      'chatSseErrorContract.test.mjs',
    ],
  },
  {
    match: /server\/src\/routes\/sessions\//,
    tests: [
      'sessionMessageRoutes.test.js',
      'sessionOwnership.test.js',
      'sessionPromptSnapshot.test.mjs',
    ],
  },
  {
    match: /server\/src\/(?:routes\/auth\/|middleware\/auth)/,
    tests: [
      'authHttpRoutes.test.js',
      'middleware-auth.test.js',
      'authCache.test.js',
      'accountPreferencesRoutes.test.js',
      'accountLearningRoutes.test.js',
      'mobile-auth-contract.test.js',
      'oauthFlow.test.js',
    ],
  },
  {
    match: /server\/src\/routes\/content\//,
    tests: ['fileManagementRoutes.test.js', 'contentLibraryRoutes.test.js', 'publicShares.test.js'],
  },
  {
    match: /server\/src\/routes\/content\/files\.ts$/,
    tests: ['fileParsersFormats.test.js'],
  },
  {
    match: /server\/src\/routes\/workspace\//,
    tests: [
      'workspaceResources.test.js',
      'workspaceOrganizationRoutes.test.js',
      'executionHistoryRoutes.test.js',
      'scheduledTaskRoutes.test.js',
      'researchJobsDb.test.js',
    ],
  },
  {
    match: /server\/src\/routes\/(?:integrations|knowledge)\//,
    tests: ['protocolDiscoveryRoutes.test.js', 'projectConnectorDisconnect.test.js', 'rag.test.js'],
  },
  {
    match: /server\/src\/routes\/learning\//,
    tests: ['accountLearningRoutes.test.js'],
  },
  {
    match: /server\/src\/routes\/media\//,
    tests: ['ttsRoute.test.js', 'intelligentUiMedia.test.js', 'vision.test.js'],
  },
  {
    match: /server\/src\/routes\/operations\//,
    tests: ['internalMetrics.test.js', 'usageAccounting.test.js'],
  },
  {
    match: /server\/src\/routes\/providers\//,
    tests: ['systemModels.test.js', 'sessionPromptProxyRoutes.test.mjs'],
  },
  {
    match: /server\/src\/db\//,
    tests: ['deploySchema.test.mjs', 'scheduledTaskIntegrityMigration.test.mjs'],
  },
  {
    match: /server\/src\/lib\/modelCapabilities/,
    tests: ['modelCapabilities.test.mjs'],
  },
  {
    match: /server\/src\/services\/tools\//,
    tests: ['toolCapabilityCatalog.test.js', 'toolCallSafety.test.js', 'toolTurnPolicy.test.js'],
  },
];

/**
 * Match a source file to tests across all suites.
 */
function resolveAffected(changedFiles) {
  const frontendTests = new Set();
  const serverTests = new Set();
  const sharedTests = new Set();
  const siteTests = new Set();
  const e2eSpecs = new Set();
  const matchedReasons = [];

  function logReason(src, testFile, reason) {
    if (isVerbose) {
      matchedReasons.push(`  • ${src} ➔ ${testFile} (${reason})`);
    }
  }

  for (const file of changedFiles) {
    // 1. Direct test file edits
    if (
      /^(?:server\/test|frontend-next\/(?:app|e2e)|packages|test)\/.+\.(?:test|spec)\.[cm]?[jt]s$/.test(
        file,
      ) &&
      !existsSync(join(rootDir, file))
    )
      continue;
    if (file.startsWith('frontend-next/app/') && file.endsWith('.test.ts')) {
      const name = file.replace('frontend-next/', '');
      frontendTests.add(name);
      logReason(file, name, 'direct test edit');
      continue;
    }
    if (
      file.startsWith('server/test/') &&
      (file.endsWith('.test.js') || file.endsWith('.test.mjs'))
    ) {
      const name = file.replace('server/test/', '');
      serverTests.add(name);
      logReason(file, name, 'direct test edit');
      continue;
    }
    if (file.startsWith('packages/') && file.endsWith('.test.ts')) {
      sharedTests.add(file);
      logReason(file, file, 'direct shared test edit');
      continue;
    }
    if (file.startsWith('test/') && file.endsWith('.test.mjs')) {
      siteTests.add(file);
      logReason(file, file, 'direct root/site test edit');
      continue;
    }
    if (file.startsWith('frontend-next/e2e/') && file.endsWith('.spec.ts')) {
      const name = file.replace('frontend-next/e2e/', '');
      e2eSpecs.add(name);
      logReason(file, name, 'direct e2e edit');
      continue;
    }

    // 2. Production frontend source files
    if (file.startsWith('frontend-next/app/')) {
      const base = file.replace(/^frontend-next\//, '').replace(/\.(ts|tsx|js|jsx)$/, '');
      const baseName = base.split('/').pop();

      const candidateExact = `${base}.test.ts`;
      if (availableFrontendTests.includes(candidateExact)) {
        frontendTests.add(candidateExact);
        logReason(file, candidateExact, 'exact co-located test match');
      }

      for (const rule of frontendDomainMappings) {
        if (rule.match.test(file)) {
          rule.tests.forEach((t) => {
            if (availableFrontendTests.includes(t)) {
              frontendTests.add(t);
              logReason(file, t, 'domain mapping rule');
            }
          });
          if (includeE2E && rule.specs) {
            rule.specs.forEach((spec) => {
              if (availableE2ESpecs.includes(spec)) {
                e2eSpecs.add(spec);
                logReason(file, spec, 'e2e domain mapping');
              }
            });
          }
        }
      }

      if (frontendTests.size === 0 && baseName.length >= 4) {
        for (const testFile of availableFrontendTests) {
          if (testFile.toLowerCase().includes(baseName.toLowerCase())) {
            frontendTests.add(testFile);
            logReason(file, testFile, 'fuzzy name match');
          }
        }
      }
    }

    // 3. Server source files
    if (file.startsWith('server/src/')) {
      const base = file.replace(/^server\/src\//, '').replace(/\.(ts|js)$/, '');
      const baseName = base.split('/').pop();

      // Check exact name match in server/test
      for (const ext of ['.test.js', '.test.mjs']) {
        const candidateExact = `${baseName}${ext}`;
        if (availableServerTests.includes(candidateExact)) {
          serverTests.add(candidateExact);
          logReason(file, candidateExact, 'exact server test match');
        }
      }

      // Check domain mappings
      for (const rule of serverDomainMappings) {
        if (rule.match.test(file)) {
          rule.tests.forEach((t) => {
            if (availableServerTests.includes(t)) {
              serverTests.add(t);
              logReason(file, t, 'server domain mapping');
            }
          });
        }
      }

      // Fallback substring match
      if (serverTests.size === 0 && baseName.length >= 4) {
        for (const testFile of availableServerTests) {
          if (testFile.toLowerCase().includes(baseName.toLowerCase())) {
            serverTests.add(testFile);
            logReason(file, testFile, 'fuzzy server test match');
          }
        }
      }
    }

    if (file === 'scripts/run-affected-tests.mjs') {
      siteTests.add('test/affected-tests.test.mjs');
      logReason(file, 'test/affected-tests.test.mjs', 'affected runner contract');
    }
    if (file === 'scripts/gen-csp-hashes.mjs') {
      siteTests.add('test/lint-recovery.test.mjs');
      logReason(file, 'test/lint-recovery.test.mjs', 'guard CLI contract');
    }

    // 4. Shared packages
    if (file.startsWith('packages/')) {
      const parts = file.split('/');
      const pkgName = parts[1]; // contracts, core, theme, ui

      if (pkgName === 'ui') {
        const base = parts[parts.length - 1].replace(/\.(ts|tsx)$/, '');
        const directTest = `packages/ui/src/${base}.test.ts`;
        if (existsSync(join(rootDir, directTest))) {
          sharedTests.add(directTest);
          logReason(file, directTest, 'exact shared ui test');
        } else {
          // Add all packages/ui tests
          const uiFiles = safeReaddir(join(packagesDir, 'ui/src')).filter((f) =>
            f.endsWith('.test.ts'),
          );
          uiFiles.forEach((f) => {
            sharedTests.add(`packages/ui/src/${f}`);
            logReason(file, `packages/ui/src/${f}`, 'packages/ui test suite');
          });
        }
      } else if (pkgName === 'core') {
        const coreFiles = safeReaddir(join(packagesDir, 'core/src')).filter((f) =>
          f.endsWith('.test.ts'),
        );
        coreFiles.forEach((f) => {
          sharedTests.add(`packages/core/src/${f}`);
          logReason(file, `packages/core/src/${f}`, 'packages/core test suite');
        });
      } else if (pkgName === 'contracts') {
        if (availableServerTests.includes('messageContract.test.js')) {
          serverTests.add('messageContract.test.js');
          logReason(file, 'messageContract.test.js', 'contracts boundary check');
        }
      }
    }

    // 5. Site files
    if (file.startsWith('site/')) {
      const siteTestFiles = safeReaddir(join(rootDir, 'test')).filter(
        (f) => f.startsWith('site-') && f.endsWith('.test.mjs'),
      );
      siteTestFiles.forEach((f) => {
        siteTests.add(`test/${f}`);
        logReason(file, `test/${f}`, 'site test suite');
      });
    }
  }

  return {
    frontend: Array.from(frontendTests),
    server: Array.from(serverTests),
    shared: Array.from(sharedTests),
    site: Array.from(siteTests),
    e2e: Array.from(e2eSpecs),
    reasons: matchedReasons,
  };
}

// Main execution flow
function main() {
  const startTime = Date.now();
  console.log('🔍 Analyzing repository changes for affected tests...\n');

  const changedFiles = getChangedFiles();

  if (changedFiles.length === 0) {
    console.log('✨ Working tree clean. No changed files detected.');
    process.exit(0);
  }

  console.log(`📁 Detected ${changedFiles.length} changed file(s):`);
  changedFiles.slice(0, 15).forEach((f) => console.log(`   - ${f}`));
  if (changedFiles.length > 15) {
    console.log(`   ... and ${changedFiles.length - 15} more.`);
  }
  console.log('');

  const affected = resolveAffected(changedFiles);
  const totalCount =
    affected.frontend.length +
    affected.server.length +
    affected.shared.length +
    affected.site.length +
    (includeE2E ? affected.e2e.length : 0);

  if (isVerbose && affected.reasons.length > 0) {
    console.log('🔗 Mapping Reasons:');
    affected.reasons.forEach((r) => console.log(r));
    console.log('');
  }

  if (totalCount === 0) {
    console.log('ℹ️  Changed files do not affect test suites (e.g. docs, configs, or metadata).');
    console.log('✨ Skipping test execution.');
    process.exit(0);
  }

  console.log('🎯 Targeted Affected Test Suites:');
  if (affected.frontend.length > 0) {
    console.log(`   • Frontend (${affected.frontend.length}): ${affected.frontend.join(', ')}`);
  }
  if (affected.server.length > 0) {
    console.log(`   • Server   (${affected.server.length}): ${affected.server.join(', ')}`);
  }
  if (affected.shared.length > 0) {
    console.log(`   • Shared   (${affected.shared.length}): ${affected.shared.join(', ')}`);
  }
  if (affected.site.length > 0) {
    console.log(`   • Site     (${affected.site.length}): ${affected.site.join(', ')}`);
  }
  if (includeE2E && affected.e2e.length > 0) {
    console.log(`   • E2E Specs(${affected.e2e.length}): ${affected.e2e.join(', ')}`);
  }
  console.log('');

  if (isDryRun) {
    console.log('⚡ Dry-run complete (no tests executed).');
    process.exit(0);
  }

  let failed = false;

  // 1. Run Shared Package Tests
  if (affected.shared.length > 0) {
    console.log(`🚀 [1/4] Running Shared Package Tests (${affected.shared.length})...`);
    const registerHref = pathToFileURL(resolve(rootDir, 'scripts/test-register.mjs')).href;
    for (const testPath of affected.shared) {
      console.log(`   ▶ ${testPath}`);
      const res = spawnSync(
        process.execPath,
        ['--experimental-strip-types', '--import', registerHref, resolve(rootDir, testPath)],
        { stdio: 'inherit', cwd: rootDir },
      );
      if (res.status !== 0) {
        failed = true;
        break;
      }
    }
  }

  // 2. Run Frontend Unit Tests
  if (!failed && affected.frontend.length > 0) {
    console.log(`\n🚀 [2/4] Running Frontend Unit Tests (${affected.frontend.length})...`);
    const res = spawnSync('npx', ['vitest', 'run', ...affected.frontend], {
      stdio: 'inherit',
      cwd: frontendDir,
      shell: true,
    });
    if (res.status !== 0) {
      failed = true;
    }
  }

  // 3. Run Server Unit Tests
  if (!failed && affected.server.length > 0) {
    console.log(`\n🚀 [3/4] Running Server Unit Tests (${affected.server.length})...`);
    const testArgs = affected.server.map((t) => `test/${t}`);
    const res = spawnSync(
      process.execPath,
      ['--import', 'tsx', '--import', './scripts/test-env.mjs', '--test', ...testArgs],
      { stdio: 'inherit', cwd: serverDir },
    );
    if (res.status !== 0) {
      failed = true;
    }
  }

  // 4. Run Site Tests
  if (!failed && affected.site.length > 0) {
    console.log(`\n🚀 [4/4] Running Site Tests (${affected.site.length})...`);
    const res = spawnSync(process.execPath, ['--test', ...affected.site], {
      stdio: 'inherit',
      cwd: rootDir,
    });
    if (res.status !== 0) {
      failed = true;
    }
  }

  // 5. Run E2E Specs (if requested)
  if (!failed && includeE2E && affected.e2e.length > 0) {
    console.log(`\n🎭 Running Affected E2E Specs (${affected.e2e.length})...`);
    const specArgs = affected.e2e.map((s) => `e2e/${s}`);
    const res = spawnSync(
      'npx',
      ['playwright', 'test', '--config=playwright.config.ts', ...specArgs],
      { stdio: 'inherit', cwd: frontendDir, shell: true },
    );
    if (res.status !== 0) {
      failed = true;
    }
  }

  const durationSec = ((Date.now() - startTime) / 1000).toFixed(2);
  console.log('\n----------------------------------------');
  if (failed) {
    console.log(`❌ Affected tests failed in ${durationSec}s.`);
    process.exit(1);
  } else {
    console.log(`✅ All affected tests passed in ${durationSec}s!`);
    process.exit(0);
  }
}

main();
