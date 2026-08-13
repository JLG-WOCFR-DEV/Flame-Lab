#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(scriptDir, '..');
const docsDir = join(rootDir, 'docs');

function command(command, args = []) {
  const result = spawnSync(command, args, {
    cwd: rootDir,
    encoding: 'utf8',
    windowsHide: true,
  });

  if (result.error) {
    return { available: false, error: result.error.message };
  }

  return {
    available: result.status === 0,
    exitCode: result.status,
    stdout: result.stdout.trim(),
    stderr: result.stderr.trim(),
  };
}

async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

async function countFiles(dir, suffix) {
  if (!(await exists(dir))) return 0;
  const files = await readdir(dir, { withFileTypes: true });
  return files.filter((file) => file.isFile() && file.name.endsWith(suffix)).length;
}

async function main() {
  const packageText = await readFile(join(rootDir, 'package.json'), 'utf8');
  const packageJson = JSON.parse(packageText);
  const handoffText = await readFile(join(rootDir, 'handoff.json'), 'utf8');
  const handoff = JSON.parse(handoffText);

  const npm = command(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['--version']);
  const gitCommit = command('git', ['rev-parse', 'HEAD']);
  const gitStatus = command('git', ['status', '--short']);
  const slangExecutable = process.env.SLANGC || 'slangc';
  const slang = command(slangExecutable, ['-version']);

  let libc = null;
  try {
    libc = process.report?.getReport?.().header?.glibcVersionRuntime ?? null;
  } catch {
    libc = null;
  }

  const report = {
    schemaVersion: 1,
    capturedAt: new Date().toISOString(),
    handoffVersion: handoff.handoffVersion,
    applicationVersion: packageJson.version,
    repository: {
      root: rootDir,
      gitCommit: gitCommit.available ? gitCommit.stdout : null,
      gitStatus: gitStatus.available ? gitStatus.stdout.split('\n').filter(Boolean) : null,
      packageJsonSha256: sha256(packageText),
      handoffJsonSha256: sha256(handoffText),
      packageLockPresent: await exists(join(rootDir, 'package-lock.json')),
      nodeModulesPresent: await exists(join(rootDir, 'node_modules')),
      distPresent: await exists(join(rootDir, 'dist')),
    },
    runtime: {
      node: process.version,
      npm: npm.available ? npm.stdout : null,
      v8: process.versions.v8,
      platform: process.platform,
      arch: process.arch,
      osType: os.type(),
      osRelease: os.release(),
      osVersion: typeof os.version === 'function' ? os.version() : null,
      cpuModel: os.cpus()[0]?.model ?? null,
      logicalCpuCount: os.cpus().length,
      totalMemoryBytes: os.totalmem(),
      libc,
    },
    shaders: {
      slangCount: await countFiles(join(rootDir, 'shaders'), '.slang'),
      wgslCount: await countFiles(join(rootDir, 'src', 'shaders', 'generated'), '.wgsl'),
      slangExecutable,
      slangAvailable: slang.available,
      slangVersionOutput: slang.available ? slang.stdout || slang.stderr : null,
      slangError: slang.available ? null : slang.error || slang.stderr || 'not available',
    },
    declaredDependencies: packageJson.dependencies,
    declaredDevDependencies: packageJson.devDependencies,
    manualFieldsRequired: [
      'GPU and driver',
      'browser and version',
      'WebGPU adapter/features/limits',
      'display resolution and DPR',
      'power mode',
    ],
    validationNotice:
      'This capture describes the Node host only. It is not evidence of a successful npm install, build, Slang compilation, browser run, or GPU benchmark.',
  };

  const jsonPath = join(docsDir, 'BASELINE_ENVIRONMENT.json');
  const mdPath = join(docsDir, 'BASELINE_ENVIRONMENT.md');
  await writeFile(jsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

  const md = `# Capture d’environnement de baseline\n\n` +
    `> Généré par \`npm run baseline:collect\`. Cette capture ne prouve ni le build, ni Slang, ni WebGPU.\n\n` +
    `- Capturé : \`${report.capturedAt}\`\n` +
    `- Handoff : \`${report.handoffVersion}\`\n` +
    `- Application : \`${report.applicationVersion}\`\n` +
    `- Node : \`${report.runtime.node}\`\n` +
    `- npm : \`${report.runtime.npm ?? 'indisponible'}\`\n` +
    `- OS : \`${report.runtime.osType} ${report.runtime.osRelease}\`\n` +
    `- Architecture : \`${report.runtime.arch}\`\n` +
    `- CPU : \`${report.runtime.cpuModel}\` (${report.runtime.logicalCpuCount} threads logiques)\n` +
    `- RAM hôte : \`${(report.runtime.totalMemoryBytes / 1024 ** 3).toFixed(1)} GiB\`\n` +
    `- Lockfile : \`${report.repository.packageLockPresent ? 'présent' : 'absent'}\`\n` +
    `- node_modules : \`${report.repository.nodeModulesPresent ? 'présent' : 'absent'}\`\n` +
    `- Slang : \`${report.shaders.slangAvailable ? report.shaders.slangVersionOutput : 'indisponible'}\`\n` +
    `- Shaders : \`${report.shaders.slangCount} Slang / ${report.shaders.wgslCount} WGSL\`\n\n` +
    `## À compléter manuellement\n\n` +
    report.manualFieldsRequired.map((field) => `- ${field} :`).join('\n') +
    `\n\n## Avertissement\n\n${report.validationNotice}\n`;

  await writeFile(mdPath, md, 'utf8');
  console.log(`[baseline:collect] wrote ${jsonPath}`);
  console.log(`[baseline:collect] wrote ${mdPath}`);
}

main().catch((error) => {
  console.error(`[baseline:collect] ${error instanceof Error ? error.stack || error.message : String(error)}`);
  process.exitCode = 1;
});
