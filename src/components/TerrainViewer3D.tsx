import React, {useCallback, useEffect, useRef, useState} from 'react';
import * as THREE from 'three';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import type {GeneratedTerrainData} from '../services/terrainGenerator';

export type TerrainShadingMode = 'satellite' | 'topo' | 'wireframe';
export type TerrainCameraMode = 'orbit' | 'drone' | 'topdown';

interface TerrainViewer3DProps {
  terrainData: GeneratedTerrainData;
  elevationScale: number; // e.g. 1.0 to 4.0
  waterLevelPct: number; // 0..100
  shadingMode: TerrainShadingMode;
  cameraMode: TerrainCameraMode;
  sunElevationDeg: number; // 15..75
  sunAzimuthDeg: number; // 0..360
  wireframe: boolean;
  autoRotate: boolean;
  onSampleHeight?: (lat: number, lng: number, elevM: number) => void;
}

export const TerrainViewer3D: React.FC<TerrainViewer3DProps> = ({
  terrainData,
  elevationScale,
  waterLevelPct,
  shadingMode,
  cameraMode,
  sunElevationDeg,
  sunAzimuthDeg,
  wireframe,
  autoRotate,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [isLoadingTexture, setIsLoadingTexture] = useState(true);
  const [textureError, setTextureError] = useState(false);

  // References for render loop
  const sceneRef = useRef<THREE.Scene | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const terrainMeshRef = useRef<THREE.Mesh | null>(null);
  const waterMeshRef = useRef<THREE.Mesh | null>(null);
  const dirLightRef = useRef<THREE.DirectionalLight | null>(null);
  const satelliteTexRef = useRef<THREE.Texture | null>(null);
  const topoTexRef = useRef<THREE.Texture | null>(null);

  // Orbit navigation state
  const orbitRef = useRef({
    yaw: 0.6,
    pitch: 0.55,
    distance: 420,
    target: new THREE.Vector3(0, 45, 0),
    isDragging: false,
    dragButton: 0, // 0 = left orbit, 2 = right pan
    lastMouseX: 0,
    lastMouseY: 0,
    flyoverAngle: 0,
  });

  // Generate procedural topographic elevation contour texture
  const generateTopoTexture = useCallback(
    (minElev: number, maxElev: number): THREE.CanvasTexture => {
      const canvas = document.createElement('canvas');
      canvas.width = 1024;
      canvas.height = 1024;
      const ctx = canvas.getContext('2d')!;

      // Elevation color ramp: Deep water -> lush valley green -> alpine meadow -> sandstone/rock -> summit snow
      const grad = ctx.createLinearGradient(0, canvas.height, 0, 0);
      grad.addColorStop(0.0, '#1e3a8a'); // Sea/ocean blue
      grad.addColorStop(0.08, '#047857'); // Coastal valley emerald
      grad.addColorStop(0.28, '#15803d'); // Lowland forest green
      grad.addColorStop(0.5, '#ca8a04'); // Mid elevation ochre / scrub
      grad.addColorStop(0.72, '#78716c'); // Mountain granite rock
      grad.addColorStop(0.88, '#cbd5e1'); // Alpine scree
      grad.addColorStop(1.0, '#f8fafc'); // Glacial snow summit

      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Draw subtle topographic contour stripes
      ctx.fillStyle = 'rgba(0, 0, 0, 0.12)';
      for (let y = 0; y < canvas.height; y += 16) {
        ctx.fillRect(0, y, canvas.width, 1.5);
      }

      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      return tex;
    },
    []
  );

  // Initialize Three.js scene
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f172a);
    scene.fog = new THREE.FogExp2(0x0f172a, 0.0016);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(52, width / height, 1, 2400);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // Procedural studio reflection environment
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    // Natural lighting: Warm directional sun + sky/ground hemisphere fill
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.65);
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xffedd5, 1.95);
    dirLight.castShadow = !isSoftwareGl;
    dirLight.shadow.mapSize.width = isSoftwareGl ? 512 : 2048;
    dirLight.shadow.mapSize.height = isSoftwareGl ? 512 : 2048;
    dirLight.shadow.camera.near = 10;
    dirLight.shadow.camera.far = 1200;
    dirLight.shadow.camera.left = -300;
    dirLight.shadow.camera.right = 300;
    dirLight.shadow.camera.top = 300;
    dirLight.shadow.camera.bottom = -300;
    dirLight.shadow.bias = -0.0004;
    scene.add(dirLight);
    dirLightRef.current = dirLight;

    // Atmospheric compass axis / ground ring
    const gridHelper = new THREE.GridHelper(520, 26, 0x38bdf8, 0x334155);
    gridHelper.position.y = -2;
    scene.add(gridHelper);

    // Resize handler
    const handleResize = () => {
      if (!container || !renderer || !camera) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    // Mouse / Touch interaction controls
    const onMouseDown = (e: MouseEvent) => {
      orbitRef.current.isDragging = true;
      orbitRef.current.dragButton = e.button;
      orbitRef.current.lastMouseX = e.clientX;
      orbitRef.current.lastMouseY = e.clientY;
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!orbitRef.current.isDragging) return;
      const dx = e.clientX - orbitRef.current.lastMouseX;
      const dy = e.clientY - orbitRef.current.lastMouseY;
      orbitRef.current.lastMouseX = e.clientX;
      orbitRef.current.lastMouseY = e.clientY;

      if (orbitRef.current.dragButton === 0) {
        // Orbit rotate
        orbitRef.current.yaw -= dx * 0.0065;
        orbitRef.current.pitch = Math.max(
          0.08,
          Math.min(Math.PI * 0.48, orbitRef.current.pitch + dy * 0.0065)
        );
      } else if (orbitRef.current.dragButton === 2) {
        // Pan
        const cosY = Math.cos(orbitRef.current.yaw);
        const sinY = Math.sin(orbitRef.current.yaw);
        orbitRef.current.target.x -= (cosY * dx - sinY * dy) * 0.45;
        orbitRef.current.target.z -= (sinY * dx + cosY * dy) * 0.45;
      }
    };

    const onMouseUp = () => {
      orbitRef.current.isDragging = false;
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      orbitRef.current.distance = Math.max(
        60,
        Math.min(950, orbitRef.current.distance + e.deltaY * 0.45)
      );
    };

    const domEl = renderer.domElement;
    domEl.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    domEl.addEventListener('wheel', onWheel, {passive: false});
    domEl.addEventListener('contextmenu', (e) => e.preventDefault());

    // Continuous rendering animation loop
    let frameId = 0;
    let clock = new THREE.Clock();

    const tick = () => {
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();

      // Sun lighting positioning
      if (dirLightRef.current) {
        const sunElevRad = (sunElevationDeg * Math.PI) / 180;
        const sunAzimRad = (sunAzimuthDeg * Math.PI) / 180;
        dirLightRef.current.position.set(
          Math.sin(sunAzimRad) * Math.cos(sunElevRad) * 450,
          Math.sin(sunElevRad) * 450,
          Math.cos(sunAzimRad) * Math.cos(sunElevRad) * 450
        );
      }

      // Camera kinematics
      const orb = orbitRef.current;
      if (cameraMode === 'drone') {
        orb.flyoverAngle += dt * 0.22;
        const droneDist = 340 + Math.sin(elapsed * 0.4) * 60;
        const droneY = 160 + Math.sin(elapsed * 0.6) * 45;
        camera.position.set(
          orb.target.x + Math.sin(orb.flyoverAngle) * droneDist,
          droneY,
          orb.target.z + Math.cos(orb.flyoverAngle) * droneDist
        );
        camera.lookAt(orb.target.x, orb.target.y, orb.target.z);
      } else if (cameraMode === 'topdown') {
        camera.position.set(orb.target.x, orb.distance * 1.1, orb.target.z + 0.1);
        camera.lookAt(orb.target.x, orb.target.y, orb.target.z);
      } else {
        if (autoRotate && !orb.isDragging) {
          orb.yaw += dt * 0.18;
        }
        const cosP = Math.cos(orb.pitch);
        const sinP = Math.sin(orb.pitch);
        camera.position.set(
          orb.target.x + Math.sin(orb.yaw) * cosP * orb.distance,
          orb.target.y + sinP * orb.distance,
          orb.target.z + Math.cos(orb.yaw) * cosP * orb.distance
        );
        camera.lookAt(orb.target.x, orb.target.y, orb.target.z);
      }

      // Water wave subtle undulating motion
      if (waterMeshRef.current) {
        waterMeshRef.current.position.y +=
          Math.sin(elapsed * 2.2) * 0.04 * dt;
      }

      renderer.render(scene, camera);
      frameId = requestAnimationFrame(tick);
    };

    frameId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frameId);
      window.removeEventListener('resize', handleResize);
      domEl.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      domEl.removeEventListener('wheel', onWheel);
      if (renderer.domElement.parentNode) {
        renderer.domElement.parentNode.removeChild(renderer.domElement);
      }
      renderer.dispose();
    };
  }, []);

  // Update 3D Terrain Mesh whenever terrainData or elevationScale changes
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    setIsLoadingTexture(true);
    setTextureError(false);

    // Remove existing terrain mesh & water
    if (terrainMeshRef.current) {
      scene.remove(terrainMeshRef.current);
      terrainMeshRef.current.geometry.dispose();
      terrainMeshRef.current = null;
    }
    if (waterMeshRef.current) {
      scene.remove(waterMeshRef.current);
      waterMeshRef.current.geometry.dispose();
      waterMeshRef.current = null;
    }

    const res = terrainData.gridResolution; // 128
    const meshSize = 340; // 340 units in 3D world space
    const geometry = new THREE.PlaneGeometry(
      meshSize,
      meshSize,
      res - 1,
      res - 1
    );
    geometry.rotateX(-Math.PI / 2); // Orient horizontal on XZ plane

    const posAttr = geometry.attributes.position;
    const vertexCount = posAttr.count;

    // Displace vertices along Y by elevation in meters
    const minElev = terrainData.minElevationM;
    const maxElev = terrainData.maxElevationM;
    const elevRange = Math.max(10, maxElev - minElev);

    // Vertical height scaling (normalized to ~110 world units max for balanced aspect ratio)
    const baseWorldHeight = (105 * elevationScale) / elevRange;

    for (let i = 0; i < vertexCount; i++) {
      const elevM = terrainData.heightGrid[i];
      const yWorld = (elevM - minElev) * baseWorldHeight;
      posAttr.setY(i, yWorld);
    }
    geometry.computeVertexNormals();

    // Create / update procedural topographic texture
    const topoTexture = generateTopoTexture(minElev, maxElev);
    topoTexRef.current = topoTexture;

    // Load Google Maps Satellite Texture
    const textureLoader = new THREE.TextureLoader();
    textureLoader.setCrossOrigin('anonymous');

    textureLoader.load(
      terrainData.satelliteImageUrl,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.generateMipmaps = true;
        if (rendererRef.current) {
          tex.anisotropy = rendererRef.current.capabilities.getMaxAnisotropy();
        }
        satelliteTexRef.current = tex;
        setIsLoadingTexture(false);

        if (terrainMeshRef.current) {
          const mat = terrainMeshRef.current.material as THREE.MeshStandardMaterial;
          mat.map = shadingMode === 'satellite' ? tex : topoTexture;
          mat.needsUpdate = true;
        }
      },
      undefined,
      (err) => {
        console.warn('Satellite image texture load notice (using fallback gradient):', err);
        setTextureError(true);
        setIsLoadingTexture(false);
      }
    );

    // Material with high PBR fidelity
    const terrainMaterial = new THREE.MeshStandardMaterial({
      map: shadingMode === 'satellite' && satelliteTexRef.current
        ? satelliteTexRef.current
        : topoTexture,
      roughness: 0.82,
      metalness: 0.08,
      wireframe: wireframe || shadingMode === 'wireframe',
      flatShading: shadingMode === 'wireframe',
      side: THREE.DoubleSide,
    });

    const terrainMesh = new THREE.Mesh(geometry, terrainMaterial);
    terrainMesh.castShadow = true;
    terrainMesh.receiveShadow = true;
    scene.add(terrainMesh);
    terrainMeshRef.current = terrainMesh;

    // Create Translucent Reflective Water Plane
    const waterGeo = new THREE.PlaneGeometry(meshSize * 1.08, meshSize * 1.08);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      roughness: 0.12,
      metalness: 0.45,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    });
    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.receiveShadow = true;

    // Position water according to waterLevelPct (0..100)
    const waterY = (waterLevelPct / 100) * elevRange * baseWorldHeight;
    waterMesh.position.y = waterY;
    scene.add(waterMesh);
    waterMeshRef.current = waterMesh;

    // Reset orbit target toward mountain center
    orbitRef.current.target.set(0, elevRange * baseWorldHeight * 0.42, 0);
  }, [terrainData, elevationScale, generateTopoTexture]);

  // Update Shading Mode, Wireframe & Water Level dynamically without geometry rebuild
  useEffect(() => {
    if (terrainMeshRef.current) {
      const mat = terrainMeshRef.current.material as THREE.MeshStandardMaterial;
      mat.wireframe = wireframe || shadingMode === 'wireframe';
      if (shadingMode === 'satellite' && satelliteTexRef.current) {
        mat.map = satelliteTexRef.current;
      } else if (topoTexRef.current) {
        mat.map = topoTexRef.current;
      }
      mat.needsUpdate = true;
    }
  }, [shadingMode, wireframe]);

  // Update Water Level Plane height dynamically
  useEffect(() => {
    if (waterMeshRef.current && terrainData) {
      const elevRange = Math.max(10, terrainData.maxElevationM - terrainData.minElevationM);
      const baseWorldHeight = (105 * elevationScale) / elevRange;
      const waterY = (waterLevelPct / 100) * elevRange * baseWorldHeight;
      waterMeshRef.current.position.y = waterY;
    }
  }, [waterLevelPct, terrainData, elevationScale]);

  return (
    <div className="relative w-full h-full overflow-hidden select-none bg-slate-950">
      {/* Three.js Canvas Container */}
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {/* Loading Overlay */}
      {isLoadingTexture && (
        <div className="pointer-events-none absolute top-4 left-4 flex items-center gap-2 rounded-lg border border-sky-500/40 bg-slate-950/90 px-3 py-1.5">
          <div className="w-3.5 h-3.5 border-2 border-sky-400 border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-semibold text-sky-200">
            Streaming Google Maps Satellite Imagery...
          </span>
        </div>
      )}

      {/* Real elevation badge */}
      <div className="pointer-events-none absolute top-4 right-4 flex items-center gap-2 rounded-lg border border-slate-700/60 bg-slate-950/85 px-3 py-1.5 text-xs text-slate-300">
        <span
          className={`w-2 h-2 rounded-full ${
            terrainData.hasRealElevation ? 'bg-emerald-400' : 'bg-amber-400'
          }`}
        />
        <span>
          {terrainData.hasRealElevation
            ? 'Real Elevation API Data'
            : 'Geological Topological Model'}
        </span>
      </div>

      {/* On-screen navigation hint */}
      <div className="pointer-events-none absolute bottom-4 left-4 hidden md:flex items-center gap-3 text-[11px] text-slate-400 bg-slate-950/80 px-3 py-1 rounded-md border border-slate-800">
        <span>Left Drag: Orbit</span>
        <span>·</span>
        <span>Right Drag: Pan</span>
        <span>·</span>
        <span>Scroll: Zoom</span>
      </div>
    </div>
  );
};
