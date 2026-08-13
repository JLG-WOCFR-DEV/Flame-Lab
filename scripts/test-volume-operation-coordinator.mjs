/** Deterministic CPU-only checks for the Volume3D operation admission lock. */
import { strict as assert } from 'node:assert';
import { dirname, join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { createVolumeOperationCoordinator, reduceVolumeOperationUi } = await import(
  pathToFileURL(join(root, 'src/operations/volumeOperationCoordinator.ts')).href
);

const coordinator = createVolumeOperationCoordinator();
const first = coordinator.tryBegin('collision-validation');
assert(first, 'the first operation starts synchronously');
assert.equal(
  coordinator.tryBegin('browser-baseline'),
  null,
  'a second start in the same commit window is refused',
);
assert.equal(coordinator.isActive(first), true, 'the current token owns the lock');
assert.equal(coordinator.finish(first), true, 'the current token releases the lock');

const second = coordinator.tryBegin('browser-baseline');
assert(second, 'a new operation starts after release');
assert.notEqual(second.revision, first.revision, 'operation revisions are monotonic');
assert.equal(
  coordinator.finish(first),
  false,
  'an old finally cannot release a newer operation',
);
assert.equal(coordinator.isActive(second), true, 'the newer operation remains active');
assert.equal(
  reduceVolumeOperationUi(second, { type: 'finish', token: first }),
  second,
  'the UI reducer also ignores an obsolete completion',
);
assert.equal(
  reduceVolumeOperationUi(second, { type: 'finish', token: second }),
  null,
  'the UI reducer clears the matching operation',
);
assert.equal(coordinator.finish(second), true, 'the newer owner releases normally');
assert.equal(coordinator.getActive(), null, 'the coordinator returns to idle');

console.log('[volume-operation-coordinator:behavior] admission atomique et tokens obsolètes vérifiés.');
