// ============================================================================
// Redline Adaptive Hardware & Mobile Performance Profile
// Detects phones/tablets (e.g. Samsung Galaxy A55, iOS, Android) so WebGL
// rendering, lighting, shaders, textures & ribbon tessellation stay locked at
// smooth 60 FPS on mobile GPUs while keeping full ultra quality on PC/Desktop.
// ============================================================================

function detectMobileGPU() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }
  const ua = navigator.userAgent || '';
  const isElectronDesktop = Boolean(window.desktopAPI && window.desktopAPI.isDesktop);
  if (isElectronDesktop) return false;

  const mobileUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(ua);
  const coarsePointer =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const smallViewport = Math.min(window.innerWidth || 1280, window.innerHeight || 720) <= 640;

  return Boolean(mobileUa || (coarsePointer && smallViewport));
}

export const IS_MOBILE = detectMobileGPU();

export const PERF = Object.freeze(
  IS_MOBILE
    ? {
        isMobile: true,
        usePostProcessing: false, // Single-pass native WebGL (skips 16-pass HalfFloat MSAA + Bloom + CAS!)
        useShadows: false, // Uses crisp feathered ground contact AO shadows instead of 2048px PCF pass
        usePhysicalClearcoat: false, // Fast glossy MeshStandardMaterial instead of dual-IBL clearcoat
        useHeadlightSpotLight: false, // Uses feathered additive road beam cones instead of per-pixel SpotLight
        useExtraPointLights: false, // 1 moving overhead PointLight instead of 4 per-pixel PointLights
        useRimDirLight: false,
        maxDpr: 1.25,
        minDpr: 0.78,
        maxAnisotropy: 4,
        asphaltScale: 0.5, // 512x1024 instead of 1024x2048 (4x less texture bandwidth)
        ribbonSegments: 52, // 52 segments @ 6.5m (~338m span) -> 41% less per-frame vertex upload
        ribbonSegLen: 6.5,
        cameraFar: 370,
        flankTowerCount: 30,
        horizonTowerCount: 10,
        rainCount: 320,
        trafficMaxActive: 11,
        trafficMinActive: 6,
        envMapResolution: 64,
      }
    : {
        isMobile: false,
        usePostProcessing: true,
        useShadows: true,
        usePhysicalClearcoat: true,
        useHeadlightSpotLight: true,
        useExtraPointLights: true,
        useRimDirLight: true,
        maxDpr: 2.0,
        minDpr: 1.0,
        maxAnisotropy: 16,
        asphaltScale: 1.0,
        ribbonSegments: 88,
        ribbonSegLen: 4.0,
        cameraFar: 480,
        flankTowerCount: 52,
        horizonTowerCount: 18,
        rainCount: 820,
        trafficMaxActive: 17,
        trafficMinActive: 10,
        envMapResolution: 128,
      }
);
