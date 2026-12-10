import * as THREE from 'three';

export interface ProceduralTexturePack {
  asphaltMap: THREE.CanvasTexture;
  asphaltRoughnessMap: THREE.CanvasTexture;
  curbMap: THREE.CanvasTexture;
  buildingMap: THREE.CanvasTexture;
  buildingEmissiveMap: THREE.CanvasTexture;
  houseMap: THREE.CanvasTexture;
  houseRoofMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  smokePuffMap: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(
  maxAnisotropy: number
): ProceduralTexturePack {
  // 1. Multi-lane Asphalt Albedo Texture
  const roadCanvas = document.createElement('canvas');
  roadCanvas.width = 512;
  roadCanvas.height = 512;
  const rCtx = roadCanvas.getContext('2d')!;

  rCtx.fillStyle = '#232830';
  rCtx.fillRect(0, 0, 512, 512);

  // Subtle tire-track wear darkening in each lane
  const laneCenters = [108, 200, 312, 404];
  for (const lx of laneCenters) {
    const g = rCtx.createLinearGradient(lx - 32, 0, lx + 32, 0);
    g.addColorStop(0, 'rgba(12,15,20,0)');
    g.addColorStop(0.5, 'rgba(12,15,20,0.22)');
    g.addColorStop(1, 'rgba(12,15,20,0)');
    rCtx.fillStyle = g;
    rCtx.fillRect(lx - 32, 0, 64, 512);
  }

  // Asphalt aggregate speckle
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const shade = 28 + Math.floor(Math.random() * 34);
    rCtx.fillStyle = `rgb(${shade},${shade + 2},${shade + 6})`;
    rCtx.fillRect(x, y, 2, 2);
  }

  // Crisp edge lines (white)
  rCtx.fillStyle = 'rgba(226, 232, 240, 0.85)';
  rCtx.fillRect(24, 0, 7, 512);
  rCtx.fillRect(481, 0, 7, 512);

  // Double amber centerlines
  rCtx.fillStyle = 'rgba(245, 158, 11, 0.9)';
  rCtx.fillRect(248, 0, 5, 512);
  rCtx.fillRect(259, 0, 5, 512);

  // Dashed lane dividers
  rCtx.fillStyle = 'rgba(226, 232, 240, 0.65)';
  for (let y = 16; y < 512; y += 128) {
    rCtx.fillRect(148, y, 4, 68);
    rCtx.fillRect(360, y, 4, 68);
  }

  const asphaltMap = new THREE.CanvasTexture(roadCanvas);
  asphaltMap.colorSpace = THREE.SRGBColorSpace;
  asphaltMap.wrapS = THREE.ClampToEdgeWrapping;
  asphaltMap.wrapT = THREE.RepeatWrapping;
  asphaltMap.anisotropy = maxAnisotropy;

  // 2. Asphalt Roughness Data Map (linear)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 256;
  roughCanvas.height = 256;
  const rgCtx = roughCanvas.getContext('2d')!;
  rgCtx.fillStyle = '#c8c8c8';
  rgCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4000; i++) {
    const v = 140 + Math.floor(Math.random() * 90);
    rgCtx.fillStyle = `rgb(${v},${v},${v})`;
    rgCtx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  const asphaltRoughnessMap = new THREE.CanvasTexture(roughCanvas);
  asphaltRoughnessMap.wrapS = THREE.RepeatWrapping;
  asphaltRoughnessMap.wrapT = THREE.RepeatWrapping;
  asphaltRoughnessMap.anisotropy = maxAnisotropy;

  // 3. Curb / Shoulder Texture
  const curbCanvas = document.createElement('canvas');
  curbCanvas.width = 128;
  curbCanvas.height = 256;
  const cCtx = curbCanvas.getContext('2d')!;
  cCtx.fillStyle = '#475569';
  cCtx.fillRect(0, 0, 128, 256);
  for (let y = 0; y < 256; y += 64) {
    cCtx.fillStyle = (y / 64) % 2 === 0 ? '#cbd5e1' : '#334155';
    cCtx.fillRect(0, y, 22, 64);
  }
  const curbMap = new THREE.CanvasTexture(curbCanvas);
  curbMap.colorSpace = THREE.SRGBColorSpace;
  curbMap.wrapS = THREE.ClampToEdgeWrapping;
  curbMap.wrapT = THREE.RepeatWrapping;
  curbMap.anisotropy = maxAnisotropy;

  // 4. Urban Building Facade + Lit Window Emissive Map
  const bCanvas = document.createElement('canvas');
  bCanvas.width = 256;
  bCanvas.height = 512;
  const bCtx = bCanvas.getContext('2d')!;
  bCtx.fillStyle = '#1e293b';
  bCtx.fillRect(0, 0, 256, 512);

  const eCanvas = document.createElement('canvas');
  eCanvas.width = 256;
  eCanvas.height = 512;
  const eCtx = eCanvas.getContext('2d')!;
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, 256, 512);

  for (let row = 8; row < 500; row += 22) {
    for (let col = 10; col < 246; col += 24) {
      const lit = Math.random();
      bCtx.fillStyle = lit > 0.35 ? '#334155' : '#0f172a';
      bCtx.fillRect(col, row, 16, 14);
      if (lit > 0.58) {
        eCtx.fillStyle = lit > 0.85 ? '#bae6fd' : '#fde68a';
        eCtx.fillRect(col + 1, row + 1, 14, 12);
      }
    }
  }

  const buildingMap = new THREE.CanvasTexture(bCanvas);
  buildingMap.colorSpace = THREE.SRGBColorSpace;
  buildingMap.wrapS = THREE.RepeatWrapping;
  buildingMap.wrapT = THREE.RepeatWrapping;
  buildingMap.anisotropy = maxAnisotropy;

  const buildingEmissiveMap = new THREE.CanvasTexture(eCanvas);
  buildingEmissiveMap.colorSpace = THREE.SRGBColorSpace;
  buildingEmissiveMap.wrapS = THREE.RepeatWrapping;
  buildingEmissiveMap.wrapT = THREE.RepeatWrapping;

  // 4b. Residential House Siding + Windows + Door Texture (fallback before Street View streams in)
  const hCanvas = document.createElement('canvas');
  hCanvas.width = 256;
  hCanvas.height = 256;
  const hCtx = hCanvas.getContext('2d')!;
  hCtx.fillStyle = '#d6cfc4';
  hCtx.fillRect(0, 0, 256, 256);
  // Horizontal clapboard siding lines
  hCtx.fillStyle = 'rgba(71, 85, 105, 0.22)';
  for (let y = 8; y < 256; y += 12) {
    hCtx.fillRect(0, y, 256, 2);
  }
  // Brick foundation skirt
  hCtx.fillStyle = '#7c3f2c';
  hCtx.fillRect(0, 222, 256, 34);
  // Front door + porch trim
  hCtx.fillStyle = '#334155';
  hCtx.fillRect(108, 154, 40, 68);
  hCtx.fillStyle = '#92400e';
  hCtx.fillRect(114, 160, 28, 62);
  // Upper & lower framed windows
  const houseWindows: Array<[number, number]> = [
    [28, 42],
    [104, 42],
    [180, 42],
    [28, 146],
    [180, 146],
  ];
  for (const [wx, wy] of houseWindows) {
    hCtx.fillStyle = '#f1f5f9';
    hCtx.fillRect(wx - 4, wy - 4, 48, 56);
    hCtx.fillStyle = '#1e293b';
    hCtx.fillRect(wx, wy, 40, 48);
    hCtx.fillStyle = '#fde68a';
    hCtx.fillRect(wx + 3, wy + 3, 16, 20);
    hCtx.fillRect(wx + 21, wy + 3, 16, 20);
    hCtx.fillRect(wx + 3, wy + 26, 16, 19);
    hCtx.fillRect(wx + 21, wy + 26, 16, 19);
  }
  const houseMap = new THREE.CanvasTexture(hCanvas);
  houseMap.colorSpace = THREE.SRGBColorSpace;
  houseMap.wrapS = THREE.RepeatWrapping;
  houseMap.wrapT = THREE.ClampToEdgeWrapping;
  houseMap.anisotropy = maxAnisotropy;

  // 4c. Residential Shingle Roof Texture
  const rfCanvas = document.createElement('canvas');
  rfCanvas.width = 256;
  rfCanvas.height = 256;
  const rfCtx = rfCanvas.getContext('2d')!;
  rfCtx.fillStyle = '#3f3530';
  rfCtx.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 256; row += 16) {
    rfCtx.fillStyle = row % 32 === 0 ? '#4b403a' : '#352c28';
    rfCtx.fillRect(0, row, 256, 14);
    rfCtx.fillStyle = 'rgba(0,0,0,0.28)';
    for (let col = (row % 32 === 0 ? 0 : 12); col < 256; col += 24) {
      rfCtx.fillRect(col, row, 2, 14);
    }
  }
  const houseRoofMap = new THREE.CanvasTexture(rfCanvas);
  houseRoofMap.colorSpace = THREE.SRGBColorSpace;
  houseRoofMap.wrapS = THREE.RepeatWrapping;
  houseRoofMap.wrapT = THREE.RepeatWrapping;
  houseRoofMap.anisotropy = maxAnisotropy;

  // 5. Soft Radial Contact Shadow Texture
  const sCanvas = document.createElement('canvas');
  sCanvas.width = 256;
  sCanvas.height = 256;
  const sCtx = sCanvas.getContext('2d')!;
  const rad = sCtx.createRadialGradient(128, 128, 16, 128, 128, 124);
  rad.addColorStop(0, 'rgba(0, 0, 0, 0.85)');
  rad.addColorStop(0.55, 'rgba(0, 0, 0, 0.45)');
  rad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  sCtx.fillStyle = rad;
  sCtx.fillRect(0, 0, 256, 256);
  const contactShadowMap = new THREE.CanvasTexture(sCanvas);
  contactShadowMap.colorSpace = THREE.SRGBColorSpace;

  // 6. Soft Smoke Puff Texture
  const pCanvas = document.createElement('canvas');
  pCanvas.width = 128;
  pCanvas.height = 128;
  const pCtx = pCanvas.getContext('2d')!;
  const pRad = pCtx.createRadialGradient(64, 64, 4, 64, 64, 60);
  pRad.addColorStop(0, 'rgba(241, 245, 249, 0.8)');
  pRad.addColorStop(0.5, 'rgba(203, 213, 225, 0.35)');
  pRad.addColorStop(1, 'rgba(203, 213, 225, 0)');
  pCtx.fillStyle = pRad;
  pCtx.fillRect(0, 0, 128, 128);
  const smokePuffMap = new THREE.CanvasTexture(pCanvas);
  smokePuffMap.colorSpace = THREE.SRGBColorSpace;

  return {
    asphaltMap,
    asphaltRoughnessMap,
    curbMap,
    buildingMap,
    buildingEmissiveMap,
    houseMap,
    houseRoofMap,
    contactShadowMap,
    smokePuffMap,
    dispose: () => {
      asphaltMap.dispose();
      asphaltRoughnessMap.dispose();
      curbMap.dispose();
      buildingMap.dispose();
      buildingEmissiveMap.dispose();
      houseMap.dispose();
      houseRoofMap.dispose();
      contactShadowMap.dispose();
      smokePuffMap.dispose();
    },
  };
}
