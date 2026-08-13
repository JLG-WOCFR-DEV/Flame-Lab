#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const graph = JSON.parse(await readFile(resolve(rootDir, 'copilot-tasks.json'), 'utf8'));

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

assert(graph.schemaVersion === 1, 'copilot-tasks.json schemaVersion must be 1');
assert(Array.isArray(graph.tasks) && graph.tasks.length > 0, 'Task graph must contain tasks');

const byId = new Map();
for (const task of graph.tasks) {
  assert(/^PR-\d{3}$/.test(task.id), `Invalid task id: ${task.id}`);
  assert(!byId.has(task.id), `Duplicate task id: ${task.id}`);
  assert(['P0', 'P1', 'P2', 'P3'].includes(task.priority), `Invalid priority for ${task.id}`);
  assert(['ready', 'blocked', 'done', 'cancelled'].includes(task.status), `Invalid status for ${task.id}`);
  assert(typeof task.branch === 'string' && task.branch.length > 0, `Missing branch for ${task.id}`);
  assert(Array.isArray(task.dependsOn), `dependsOn missing for ${task.id}`);
  assert(Array.isArray(task.documents) && task.documents.length > 0, `documents missing for ${task.id}`);
  assert(Array.isArray(task.acceptance) && task.acceptance.length > 0, `acceptance missing for ${task.id}`);
  assert(Array.isArray(task.forbidden), `forbidden missing for ${task.id}`);
  byId.set(task.id, task);
}

for (const task of graph.tasks) {
  for (const dependency of task.dependsOn) {
    assert(byId.has(dependency), `${task.id} references unknown dependency ${dependency}`);
    assert(dependency !== task.id, `${task.id} depends on itself`);
  }
  for (const document of task.documents) {
    const content = await readFile(resolve(rootDir, document), 'utf8').catch(() => null);
    assert(content !== null, `${task.id} references missing document ${document}`);
  }
}

const visiting = new Set();
const visited = new Set();
function visit(id, path = []) {
  if (visiting.has(id)) throw new Error(`Task dependency cycle: ${[...path, id].join(' -> ')}`);
  if (visited.has(id)) return;
  visiting.add(id);
  const task = byId.get(id);
  for (const dependency of task.dependsOn) visit(dependency, [...path, id]);
  visiting.delete(id);
  visited.add(id);
}
for (const task of graph.tasks) visit(task.id);

const ready = graph.tasks.filter((task) => task.status === 'ready');
assert(ready.length === 1, `Expected exactly one ready task, found ${ready.length}`);
assert(ready[0].id === graph.policy.currentTask, 'policy.currentTask must be the ready task');
for (const dependency of ready[0].dependsOn) {
  assert(byId.get(dependency).status === 'done', `Ready task dependency ${dependency} is not done`);
}
assert(graph.policy.currentTask === 'PR-000', 'Pre-baseline handoff must start at PR-000');

console.log(`[tasks:check] ${graph.tasks.length} tasks verified; current task ${graph.policy.currentTask}; dependency graph acyclic.`);
