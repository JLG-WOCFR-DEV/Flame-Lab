/** Map inputs concurrently while preserving result order and a hard work cap. */
export async function mapWithConcurrency<T, R>(
  inputs: readonly T[],
  concurrency: number,
  mapper: (input: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (inputs.length === 0) return [];
  const workerCount = Math.min(inputs.length, Math.max(1, Math.floor(concurrency)));
  const results = new Array<R>(inputs.length);
  let nextIndex = 0;

  const work = async (): Promise<void> => {
    const index = nextIndex;
    nextIndex += 1;
    if (index >= inputs.length) return;
    const input = inputs[index];
    if (input === undefined) return;
    results[index] = await mapper(input, index);
    return work();
  };

  await Promise.all(Array.from({ length: workerCount }, () => work()));
  return results;
}
