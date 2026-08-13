#!/usr/bin/env node
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(scriptDir, "..");
const upstreamDir = join(rootDir, "references", "upstream", "threejs-r185");
const lockPath = join(upstreamDir, "source.lock.json");
const sourceDir = join(upstreamDir, "source");
const manifestPath = join(upstreamDir, "FETCHED_MANIFEST.json");
const force = process.argv.includes("--force");
const maxBytes = 2 * 1024 * 1024;

function sha1GitBlob(buffer) {
  const prefix = Buffer.from(`blob ${buffer.byteLength}\0`, "utf8");
  return createHash("sha1").update(prefix).update(buffer).digest("hex");
}

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

async function fetchBuffer(url) {
  const response = await fetch(url, {
    redirect: "follow",
    headers: {
      "user-agent": "flame-lab-upstream-fetch/1.0",
      accept: "text/plain,application/octet-stream,*/*"
    }
  });

  if (!response.ok) {
    throw new Error(`Fetch failed ${response.status} ${response.statusText}: ${url}`);
  }

  const declaredLength = Number(response.headers.get("content-length") ?? 0);
  if (declaredLength > maxBytes) {
    throw new Error(`Refusing ${declaredLength} bytes (> ${maxBytes}) from ${url}`);
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.byteLength > maxBytes) {
    throw new Error(`Refusing ${buffer.byteLength} bytes (> ${maxBytes}) from ${url}`);
  }

  return buffer;
}

async function fileExists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  const lock = JSON.parse(await readFile(lockPath, "utf8"));
  if (!Array.isArray(lock.files) || lock.files.length === 0) {
    throw new Error("source.lock.json has no files");
  }

  await mkdir(upstreamDir, { recursive: true });
  const tempDir = join(upstreamDir, `.source.tmp-${process.pid}`);
  await rm(tempDir, { recursive: true, force: true });
  await mkdir(tempDir, { recursive: true });

  const manifest = {
    schemaVersion: 1,
    project: lock.project,
    repository: lock.repository,
    tag: lock.tag,
    commit: lock.commit,
    fetchedAt: new Date().toISOString(),
    files: []
  };

  try {
    for (const entry of lock.files) {
      const buffer = await fetchBuffer(entry.url);
      const blobSha = sha1GitBlob(buffer);
      if (blobSha !== entry.gitBlobSha1) {
        throw new Error(
          `${entry.path}: Git blob mismatch, expected ${entry.gitBlobSha1}, got ${blobSha}`
        );
      }

      const localName = entry.localName || basename(entry.path);
      const target = join(tempDir, localName);
      await writeFile(target, buffer);

      manifest.files.push({
        sourcePath: entry.path,
        localName,
        url: entry.url,
        byteLength: buffer.byteLength,
        gitBlobSha1: blobSha,
        sha256: sha256(buffer)
      });
    }

    if ((await fileExists(sourceDir)) && !force) {
      throw new Error(
        `${sourceDir} already exists. Re-run with --force after reviewing provenance.`
      );
    }

    if (force) {
      await rm(sourceDir, { recursive: true, force: true });
    }

    await rename(tempDir, sourceDir);
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

    console.log(`[upstream:fetch] ${manifest.files.length} files fetched and verified.`);
    for (const file of manifest.files) {
      console.log(
        `[upstream:fetch] ${file.localName} ${file.byteLength} bytes sha256=${file.sha256}`
      );
    }
  } catch (error) {
    await rm(tempDir, { recursive: true, force: true });
    throw error;
  }
}

main().catch((error) => {
  console.error(`[upstream:fetch] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
