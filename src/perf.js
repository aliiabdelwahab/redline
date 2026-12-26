// ============================================================================
// Redline Visual-First Adaptive Hardware Profile
// Keeps full signature visuals (HDR UnrealBloom, glossy player clearcoat,
// sharp MSAA edges, wet asphalt normal reflections, headlight SpotLight &
// rim lighting) on phones like Samsung Galaxy A55 while cutting invisible GPU
// overhead (half-cost 2x MSAA, 0.35x bloom buffer, 512px tight car shadow,
// fast standard shaders on distant traffic, zero extra 9-tap full-screen pass).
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
        usePostProcessing: true, // Keep signature HDR UnrealBloom glow!
        useCinematicPass: false, // Skip extra 9-tap full-res shader pass on mobile (ACESFilmic handles tone!)
        msaaSamples: 2, // Crisp 2x WebGL2 MSAA (half bandwidth of 4x, razor-sharp on high-PPI phone screens)
        bloomScale: 0.35, // Smooth optical bloom at >2x speed vs 0.5x
        useShadows: true, // Keep real-time car shadow!
        useShadowProxy: true, // 1-draw-call 24-tri silhouette shadow hull instead of 250k-tri GLB shadow pass!
        shadowMapSize: 512, // 512px over tight 11m car box = 2.1cm texels, 16x fewer shadow texels than 2048px!
        usePlayerClearcoat: true, // Full showroom clearcoat on YOUR car!
        useTrafficClearcoat: false, // Fast glossy StandardMaterial on passing AI traffic (zero visible loss!)
        useHeadlightSpotLight: true, // Keep real forward headlight illumination!
        useExtraPointLights: false, // 2 moving overhead streetlamps (amber + cyan) instead of 4 PointLights
        useRimDirLight: true, // Keep crisp rear-quarter rim highlights!
        startDpr: 1.50, // Start razor-sharp on 1080p+ AMOLED phones, auto-scales up to 1.65x if locked 60 FPS!
        maxDpr: 1.65,
        minDpr: 1.25, // Never drop blurry!
        maxAnisotropy: 12, // Razor-sharp asphalt lane markings & grain far down the road
        asphaltScale: 1.0, // Full 1024x2048 crisp tarmac albedo & roughness (static 1-time texture!)
        normalMapScale: 0.5, // 256x512 clean wet puddle normal map
        ribbonSegments: 64, // Smooth curved road/tunnel ribbons with 27% less vertex upload
        ribbonSegLen: 5.5,
        cameraFar: 520, // Long horizon draw distance so Giza Pyramids & Sand Mountains never clip!
        flankTowerCount: 38,
        horizonTowerCount: 12,
        rainCount: 440,
        trafficMaxActive: 13,
        trafficMinActive: 8,
      }
    : {
        isMobile: false,
        usePostProcessing: true,
        useCinematicPass: true,
        msaaSamples: 4,
        bloomScale: 0.5,
        useShadows: true,
        useShadowProxy: false,
        shadowMapSize: 2048,
        usePlayerClearcoat: true,
        useTrafficClearcoat: true,
        useHeadlightSpotLight: true,
        useExtraPointLights: true,
        useRimDirLight: true,
        startDpr: 2.0,
        maxDpr: 2.0,
        minDpr: 1.25,
        maxAnisotropy: 16,
        asphaltScale: 1.0,
        normalMapScale: 1.0,
        ribbonSegments: 88,
        ribbonSegLen: 4.0,
        cameraFar: 560,
        flankTowerCount: 52,
        horizonTowerCount: 18,
        rainCount: 820,
        trafficMaxActive: 17,
        trafficMinActive: 10,
      }
);
