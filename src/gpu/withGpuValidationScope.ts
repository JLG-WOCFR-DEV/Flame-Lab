function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

export async function withGpuValidationScope<T>(
  device: GPUDevice,
  label: string,
  operation: () => T | Promise<T>,
): Promise<T> {
  device.pushErrorScope('validation');

  let result: T | undefined;
  let operationError: unknown;
  try {
    result = await operation();
  } catch (error) {
    operationError = error;
  }

  let scopedError: GPUError | null = null;
  let popError: unknown;
  try {
    scopedError = await device.popErrorScope();
  } catch (error) {
    popError = error;
  }

  if (operationError || scopedError || popError) {
    const details = [
      operationError ? `opération : ${errorMessage(operationError)}` : undefined,
      scopedError ? `validation WebGPU : ${scopedError.message}` : undefined,
      popError ? `fermeture du scope : ${errorMessage(popError)}` : undefined,
    ].filter((detail): detail is string => Boolean(detail));

    throw new Error(
      `Échec WebGPU pendant « ${label} »${details.length ? `\n${details.join('\n')}` : ''}`,
      operationError ? { cause: operationError } : undefined,
    );
  }

  return result as T;
}
