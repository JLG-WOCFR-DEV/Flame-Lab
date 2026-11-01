import type { GpuCapabilitySnapshot } from '../types';

export interface GpuRuntime {
  adapter: GPUAdapter;
  device: GPUDevice;
  capabilities: GpuCapabilitySnapshot;
}

interface GpuRuntimeCallbacks {
  onUnexpectedDeviceLoss: (message: string) => void;
  onUncapturedError: (message: string) => void;
  powerPreference?: GPUPowerPreference;
}

const REQUIRED_LIMITS = {
  maxStorageTexturesPerShaderStage: 4,
  maxSampledTexturesPerShaderStage: 8,
  maxComputeWorkgroupSizeX: 8,
  maxComputeWorkgroupSizeY: 8,
  maxComputeInvocationsPerWorkgroup: 64,
} as const;

function featureEnabled(features: GPUSupportedFeatures, name: string): boolean {
  return features.has(name as GPUFeatureName);
}

function readAdapterInfo(adapter: GPUAdapter): {
  vendor: string | null;
  architecture: string | null;
  device: string | null;
  description: string | null;
  isFallbackAdapter: boolean | null;
} {
  try {
    const info = adapter.info;
    if (!info) {
      return {
        vendor: null,
        architecture: null,
        device: null,
        description: null,
        isFallbackAdapter: null,
      };
    }
    return {
      vendor: typeof info.vendor === 'string' && info.vendor ? info.vendor : null,
      architecture: typeof info.architecture === 'string' && info.architecture
        ? info.architecture
        : null,
      device: typeof info.device === 'string' && info.device ? info.device : null,
      description: typeof info.description === 'string' && info.description
        ? info.description
        : null,
      isFallbackAdapter: typeof info.isFallbackAdapter === 'boolean'
        ? info.isFallbackAdapter
        : null,
    };
  } catch {
    return {
      vendor: null,
      architecture: null,
      device: null,
      description: null,
      isFallbackAdapter: null,
    };
  }
}

function createCapabilitySnapshot(
  device: GPUDevice,
  adapter: GPUAdapter,
): GpuCapabilitySnapshot {
  const adapterInfo = readAdapterInfo(adapter);
  return {
    maxTextureDimension3D: device.limits.maxTextureDimension3D,
    maxStorageTexturesPerShaderStage: device.limits.maxStorageTexturesPerShaderStage,
    maxSampledTexturesPerShaderStage: device.limits.maxSampledTexturesPerShaderStage,
    maxComputeWorkgroupsPerDimension: device.limits.maxComputeWorkgroupsPerDimension,
    timestampQuery: featureEnabled(device.features, 'timestamp-query'),
    shaderF16: featureEnabled(device.features, 'shader-f16'),
    coreFeaturesAndLimits: featureEnabled(device.features, 'core-features-and-limits'),
    adapterVendor: adapterInfo.vendor,
    adapterArchitecture: adapterInfo.architecture,
    adapterDevice: adapterInfo.device,
    adapterDescription: adapterInfo.description,
    adapterIsFallback: adapterInfo.isFallbackAdapter,
  };
}

export async function createGpuRuntime({
  onUnexpectedDeviceLoss,
  onUncapturedError,
  powerPreference,
}: GpuRuntimeCallbacks): Promise<GpuRuntime> {
  if (!window.isSecureContext) {
    throw new Error('WebGPU exige HTTPS ou localhost.');
  }
  if (!navigator.gpu) {
    throw new Error('WebGPU n’est pas disponible dans ce navigateur.');
  }

  const adapter = await navigator.gpu.requestAdapter({
    powerPreference: powerPreference ?? 'high-performance',
  });
  if (!adapter) {
    throw new Error('Aucun adaptateur WebGPU compatible n’a été trouvé.');
  }

  const availableLimits = adapter.limits as unknown as Record<string, number>;
  for (const [limitName, requiredValue] of Object.entries(REQUIRED_LIMITS)) {
    const availableValue = availableLimits[limitName];
    if (typeof availableValue !== 'number' || availableValue < requiredValue) {
      throw new Error(
        `Limite WebGPU insuffisante : ${limitName}=${String(availableValue)}, ${requiredValue} requis.`,
      );
    }
  }

  const requiredLimits = {
    maxStorageTexturesPerShaderStage:
      REQUIRED_LIMITS.maxStorageTexturesPerShaderStage,
    maxSampledTexturesPerShaderStage:
      REQUIRED_LIMITS.maxSampledTexturesPerShaderStage,
  };

  const timestampQueryAdvertised = featureEnabled(adapter.features, 'timestamp-query');
  let device: GPUDevice;
  if (timestampQueryAdvertised) {
    try {
      device = await adapter.requestDevice({
        requiredFeatures: ['timestamp-query'],
        requiredLimits,
      });
    } catch {
      // Timestamp queries are optional diagnostics. A driver/browser that
      // advertises the feature but rejects the request must not block the
      // simulator itself.
      device = await adapter.requestDevice({
        requiredFeatures: [],
        requiredLimits,
      });
    }
  } else {
    device = await adapter.requestDevice({
      requiredFeatures: [],
      requiredLimits,
    });
  }

  const uncapturedErrorListener = (event: Event) => {
    const gpuEvent = event as GPUUncapturedErrorEvent;
    onUncapturedError(gpuEvent.error.message || 'Erreur GPU non capturée.');
  };
  device.addEventListener('uncapturederror', uncapturedErrorListener);

  void device.lost.then((info: GPUDeviceLostInfo) => {
    device.removeEventListener('uncapturederror', uncapturedErrorListener);
    if (info.reason !== 'destroyed') {
      onUnexpectedDeviceLoss(
        info.message || 'Le GPUDevice a été perdu pour une raison inconnue.',
      );
    }
  });

  return {
    adapter,
    device,
    capabilities: createCapabilitySnapshot(device, adapter),
  };
}
