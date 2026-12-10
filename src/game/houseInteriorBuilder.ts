import * as THREE from 'three';
import type {HouseLayoutMode} from '../types/driving';

export interface InteriorColliderBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  floor: 1 | 2 | 'both';
}

export interface HouseInteriorWorld {
  layoutMode: HouseLayoutMode;
  houseLabel: string;
  root: THREE.Group;
  spawnPos: {x: number; y: number; z: number; headingRad: number};
  groundHeightAt: (x: number, z: number, currentY: number) => number;
  resolveCollision: (
    x: number,
    z: number,
    y: number,
    radius: number
  ) => {x: number; z: number; hit: boolean};
  isAtExitDoor: (x: number, y: number, z: number) => boolean;
  isAtFoodCounter?: (x: number, y: number, z: number) => boolean;
  getRoomInfo: (x: number, y: number, z: number) => {room: string; floor: 1 | 2};
  clampCameraPos: (
    camPos: THREE.Vector3,
    targetPos: THREE.Vector3,
    playerY: number,
    isAerial: boolean
  ) => void;
  updateEffects: (dt: number, elapsed: number, playerY: number, isAerial: boolean) => void;
  dispose: () => void;
}

function makePatternTexture(
  size: number,
  drawFn: (ctx: CanvasRenderingContext2D, s: number) => void,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  drawFn(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.needsUpdate = true;
  return tex;
}

function createClassicCarpetTex(baseHex: string, dotHex: string, repeatX = 4, repeatY = 4) {
  return makePatternTexture(
    128,
    (ctx, s) => {
      ctx.fillStyle = baseHex;
      ctx.fillRect(0, 0, s, s);
      ctx.fillStyle = dotHex;
      for (let y = 0; y < s; y += 8) {
        for (let x = 0; x < s; x += 8) {
          if (((x + y) / 8) % 2 === 0) {
            ctx.fillRect(x, y, 3, 3);
          }
        }
      }
    },
    repeatX,
    repeatY
  );
}

export function createHouseInterior(
  layoutMode: HouseLayoutMode,
  houseLabel = 'Residence'
): HouseInteriorWorld {
  const root = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  const colliders: InteriorColliderBox[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };

  // Balanced, cozy warm residential bounce (never overexposed)
  const hemi = new THREE.HemisphereLight(0xfde8c8, 0x1e293b, 0.3);
  root.add(hemi);

  const ceilingRoofGroup = new THREE.Group();
  const upperCeilingGroup = new THREE.Group();
  root.add(ceilingRoofGroup, upperCeilingGroup);

  const unitBox = trackGeo(new THREE.BoxGeometry(1, 1, 1));
  const unitCyl = trackGeo(new THREE.CylinderGeometry(0.5, 0.5, 1, 18));

  const addBox = (
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    castShadow = false,
    receiveShadow = true
  ) => {
    const m = new THREE.Mesh(unitBox, mat);
    m.position.set(x, y, z);
    m.scale.set(w, h, d);
    m.castShadow = castShadow;
    m.receiveShadow = receiveShadow;
    parent.add(m);
    return m;
  };

  const addWallSegment = (
    parent: THREE.Object3D,
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    floorY: number,
    height: number,
    mat: THREE.Material,
    floorTag: 1 | 2 | 'both'
  ) => {
    const w = Math.max(0.14, maxX - minX);
    const d = Math.max(0.14, maxZ - minZ);
    addBox(
      parent,
      (minX + maxX) * 0.5,
      floorY + height * 0.5,
      (minZ + maxZ) * 0.5,
      w,
      height,
      d,
      mat,
      true,
      true
    );
    colliders.push({minX, maxX, minZ, maxZ, floor: floorTag});
  };

  const addPropCollider = (
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    floor: 1 | 2 | 'both'
  ) => {
    colliders.push({minX, maxX, minZ, maxZ, floor});
  };

  // Generous architectural dimensions so rooms, hallways, doorways, and ceilings never feel cramped
  const S = 1.48;
  const sx = (v: number) => v * S;
  const sz = (v: number) => v * S;
  const F2_Y = 4.4;
  const ROOF_Y = 8.6;
  const F2_H = ROOF_Y - F2_Y;
  const F2_THRESH = F2_Y * 0.62; // 2.728m

  // Rich, calm PBR materials tuned to avoid indoor white-out glare
  const whiteTrimMat = trackMat(
    new THREE.MeshStandardMaterial({color: 0xd0d7e2, roughness: 0.78})
  );
  const darkWoodMat = trackMat(
    new THREE.MeshStandardMaterial({color: 0x54341e, roughness: 0.7})
  );
  const warmWoodMat = trackMat(
    new THREE.MeshStandardMaterial({color: 0xa66f3b, roughness: 0.68})
  );
  const lightWoodMat = trackMat(
    new THREE.MeshStandardMaterial({color: 0xc4955e, roughness: 0.72})
  );
  const chromeMat = trackMat(
    new THREE.MeshStandardMaterial({color: 0xcbd5e1, roughness: 0.25, metalness: 0.82})
  );
  const glassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      transparent: true,
      opacity: 0.3,
      roughness: 0.14,
      metalness: 0.08,
    })
  );
  const lampGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.72,
      roughness: 0.45,
    })
  );
  const greenLeafMat = trackMat(
    new THREE.MeshStandardMaterial({color: 0x276e4a, roughness: 0.84})
  );
  const blackMat = trackMat(
    new THREE.MeshStandardMaterial({color: 0x1e293b, roughness: 0.58})
  );
  const exitBeaconMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.85,
      roughness: 0.35,
    })
  );

  let ceilingFanGroup: THREE.Group | null = null;
  let exitMarkerRing: THREE.Mesh | null = null;

  if (layoutMode === 'mcdonalds') {
    // =========================================================================
    // FULL 3D McDONALD'S RESTAURANT INTERIOR (COUNTER, KITCHEN, BOOTHS, MENUS)
    // =========================================================================
    const mcdTileTex = trackTex(
      makePatternTexture(
        128,
        (ctx, s) => {
          ctx.fillStyle = '#e2e8f0';
          ctx.fillRect(0, 0, s, s);
          ctx.fillStyle = '#cbd5e1';
          ctx.fillRect(0, 0, s / 2, s / 2);
          ctx.fillRect(s / 2, s / 2, s / 2, s / 2);
          ctx.strokeStyle = 'rgba(100,116,139,0.25)';
          ctx.lineWidth = 2;
          ctx.strokeRect(0, 0, s, s);
        },
        10,
        8
      )
    );
    const floorTileMat = trackMat(
      new THREE.MeshStandardMaterial({map: mcdTileTex, roughness: 0.55, metalness: 0.05})
    );
    const mcdWallMat = trackMat(
      new THREE.MeshStandardMaterial({color: 0xfef3c7, roughness: 0.85, side: THREE.DoubleSide})
    );
    const mcdRedMat = trackMat(
      new THREE.MeshStandardMaterial({color: 0xdc2626, roughness: 0.45})
    );
    const mcdGoldMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        emissive: 0xeab308,
        emissiveIntensity: 1.1,
        roughness: 0.3,
      })
    );
    const counterTopMat = trackMat(
      new THREE.MeshStandardMaterial({color: 0x334155, roughness: 0.35, metalness: 0.25})
    );
    const steelMat = trackMat(
      new THREE.MeshStandardMaterial({color: 0x94a3b8, roughness: 0.25, metalness: 0.85})
    );
    const foodCounterRingMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        emissive: 0xeab308,
        emissiveIntensity: 1.3,
        roughness: 0.3,
      })
    );

    const menuBoardTex = trackTex(
      makePatternTexture(512, (ctx) => {
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, 512, 512);
        ctx.fillStyle = '#b91c1c';
        ctx.fillRect(14, 14, 484, 92);
        ctx.fillStyle = '#facc15';
        ctx.font = '900 44px Arial, sans-serif';
        ctx.fillText("McDonald's MENU", 36, 76);

        const items = [
          ['BIG MAC MEAL', '$8.99'],
          ['10pc McNUGGETS', '$6.49'],
          ['QUARTER POUNDER', '$7.49'],
          ['WORLD FAMOUS FRIES', '$3.29'],
          ['OREO McFLURRY', '$3.99'],
          ['McCHICKEN COMBO', '$6.99'],
        ];
        ctx.font = 'bold 28px Arial, sans-serif';
        items.forEach(([name, price], idx) => {
          const y = 164 + idx * 54;
          ctx.fillStyle = '#f8fafc';
          ctx.fillText(name, 34, y);
          ctx.fillStyle = '#facc15';
          ctx.fillText(price, 385, y);
        });
      })
    );
    const menuBoardMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: menuBoardTex,
        emissive: new THREE.Color(0x1e293b),
        emissiveIntensity: 0.65,
        roughness: 0.4,
      })
    );

    const l1 = new THREE.PointLight(0xfff1d6, 11, 24, 2.0);
    l1.position.set(0, 4.1, 2.5);
    const l2 = new THREE.PointLight(0xffe4b5, 9.5, 22, 2.0);
    l2.position.set(-6, 4.1, 1.0);
    const l3 = new THREE.PointLight(0xffe4b5, 9.5, 22, 2.0);
    l3.position.set(6, 4.1, 1.0);
    const l4 = new THREE.PointLight(0xffffff, 8.5, 18, 2.0);
    l4.position.set(0, 4.1, -4.5);
    root.add(l1, l2, l3, l4);

    // 20m x 16m Restaurant Floor & 4.6m High Ceiling
    const CEIL_Y = 4.6;
    addBox(root, 0, -0.1, 0, 20.4, 0.2, 16.4, floorTileMat);
    addBox(upperCeilingGroup, 0, CEIL_Y + 0.1, 0, 20.6, 0.2, 16.6, whiteTrimMat);

    // Perimeter Walls + Wide Front Entrance Door at Z = +7.8
    addWallSegment(root, -10.2, -9.95, -8.0, 8.0, 0, CEIL_Y, mcdWallMat, 'both');
    addWallSegment(root, 9.95, 10.2, -8.0, 8.0, 0, CEIL_Y, mcdWallMat, 'both');
    addWallSegment(root, -10.0, 10.0, -8.1, -7.85, 0, CEIL_Y, mcdWallMat, 'both');
    addWallSegment(root, -10.0, -1.6, 7.85, 8.1, 0, CEIL_Y, mcdWallMat, 'both');
    addWallSegment(root, 1.6, 10.0, 7.85, 8.1, 0, CEIL_Y, mcdWallMat, 'both');
    addWallSegment(root, -1.6, 1.6, 7.85, 8.1, 3.0, CEIL_Y - 3.0, mcdWallMat, 'both');

    // Decorative Red Dado Trim Strip along side walls
    addBox(root, -9.88, 1.15, 0, 0.08, 0.28, 15.8, mcdRedMat);
    addBox(root, 9.88, 1.15, 0, 0.08, 0.28, 15.8, mcdRedMat);
    addBox(root, 0, 1.15, -7.78, 19.6, 0.28, 0.08, mcdRedMat);

    // Front Order Counter (X: -4.4..4.4, Z: -2.2)
    addBox(root, 0, 0.52, -2.2, 8.8, 1.04, 1.05, mcdRedMat, true, true);
    addBox(root, 0, 1.08, -2.2, 9.0, 0.1, 1.2, counterTopMat, true, true);
    addPropCollider(-4.5, 4.5, -2.8, -1.6, 1);

    // 3 Cash Registers + Food Trays on Counter
    for (const rx of [-2.6, 0, 2.6]) {
      addBox(root, rx, 1.34, -2.2, 0.45, 0.42, 0.35, blackMat);
      addBox(root, rx + 0.65, 1.15, -1.9, 0.55, 0.04, 0.4, mcdRedMat);
      addBox(root, rx + 0.65, 1.24, -1.9, 0.16, 0.14, 0.16, mcdGoldMat);
    }

    // Illuminated Overhead Menu Boards behind counter
    for (const mx of [-2.8, 0, 2.8]) {
      addBox(root, mx, 3.25, -4.4, 2.4, 1.55, 0.15, menuBoardMat);
    }

    // Kitchen Equipment & Golden Arches Wall Emblem (Z = -6.2)
    addBox(root, 0, 0.48, -6.8, 8.5, 0.96, 1.1, steelMat);
    addBox(root, -2.2, 1.3, -6.8, 1.4, 0.7, 0.9, steelMat);
    addBox(root, 2.2, 1.3, -6.8, 1.4, 0.7, 0.9, steelMat);
    addBox(root, 0, 3.3, -7.4, 8.6, 0.85, 1.2, steelMat);
    addPropCollider(-9.9, 9.9, -7.8, -5.8, 1);

    // Glowing Order Counter Marker Ring at (0, 0.05, -0.6)
    const counterRing = new THREE.Mesh(
      trackGeo(new THREE.RingGeometry(0.85, 1.08, 32)),
      foodCounterRingMat
    );
    counterRing.rotation.x = -Math.PI / 2;
    counterRing.position.set(0, 0.04, -0.6);
    root.add(counterRing);

    // Left & Right Dining Areas: Red Vinyl Booths + Yellow Tables
    for (const side of [-1, 1]) {
      for (const bz of [-1.2, 2.4, 5.4]) {
        const tx = side * 7.2;
        // Table
        addBox(root, tx, 0.76, bz, 1.5, 0.08, 1.0, mcdGoldMat, true, true);
        addBox(root, tx, 0.38, bz, 0.18, 0.76, 0.18, chromeMat);
        // Two Red Booth Benches
        addBox(root, tx, 0.45, bz - 0.85, 1.6, 0.9, 0.55, mcdRedMat, true, true);
        addBox(root, tx, 0.45, bz + 0.85, 1.6, 0.9, 0.55, mcdRedMat, true, true);
        addPropCollider(tx - 0.85, tx + 0.85, bz - 1.18, bz + 1.18, 1);
      }
    }

    // McCafé / Soda & Condiment Island on East Side
    addBox(root, 4.4, 0.5, 4.2, 1.8, 1.0, 1.0, counterTopMat, true, true);
    addBox(root, 4.4, 1.3, 4.2, 1.1, 0.6, 0.65, steelMat);
    addPropCollider(3.4, 5.4, 3.6, 4.8, 1);

    // Exit Mat & Glowing Ring at Z = +7.0
    addBox(root, 0, 0.02, 7.0, 2.4, 0.04, 1.1, mcdRedMat);
    exitMarkerRing = new THREE.Mesh(
      trackGeo(new THREE.RingGeometry(0.8, 1.0, 28)),
      exitBeaconMat
    );
    exitMarkerRing.rotation.x = -Math.PI / 2;
    exitMarkerRing.position.set(0, 0.05, 7.0);
    root.add(exitMarkerRing);

    return {
      layoutMode,
      houseLabel,
      root,
      spawnPos: {x: 0, y: 0, z: 5.4, headingRad: 0},
      groundHeightAt: () => 0,
      resolveCollision: (x, z, y, radius) =>
        resolveInteriorColliders(colliders, x, z, y, radius, 99),
      isAtExitDoor: (x, _y, z) => Math.hypot(x - 0, z - 7.0) <= 2.2,
      isAtFoodCounter: (x, _y, z) => Math.hypot(x - 0, z - -0.6) <= 2.6,
      getRoomInfo: (x, _y, z) => {
        if (Math.abs(x) > 5.2) return {room: 'Dining Booths', floor: 1};
        if (z < -1.2) return {room: 'Order Counter & Kitchen', floor: 1};
        if (x > 2.5 && z > 2.5) return {room: 'McCafé & Soda Bar', floor: 1};
        if (z > 4.8) return {room: 'Entrance Lobby', floor: 1};
        return {room: 'Order Queue', floor: 1};
      },
      clampCameraPos: (camPos, _targetPos, _playerY, isAerial) => {
        if (isAerial) return;
        camPos.x = Math.max(-9.4, Math.min(9.4, camPos.x));
        camPos.z = Math.max(-7.3, Math.min(7.3, camPos.z));
        camPos.y = Math.min(camPos.y, CEIL_Y - 0.35);
      },
      updateEffects: (_dt, elapsed, _playerY, isAerial) => {
        ceilingRoofGroup.visible = true;
        upperCeilingGroup.visible = !isAerial;
        if (exitMarkerRing) {
          exitMarkerRing.scale.setScalar(1 + Math.sin(elapsed * 4) * 0.06);
        }
        counterRing.scale.setScalar(1 + Math.sin(elapsed * 5) * 0.08);
      },
      dispose: () => {
        geometries.forEach((g) => g.dispose());
        materials.forEach((m) => m.dispose());
        textures.forEach((t) => t.dispose());
      },
    };
  }

  if (layoutMode === 'placeholder') {
    // =========================================================================
    // SPACIOUS GENERIC PLACEHOLDER 2-STORY LOFT LAYOUT
    // =========================================================================
    const oakTex = trackTex(
      makePatternTexture(
        128,
        (ctx, s) => {
          ctx.fillStyle = '#a8845c';
          ctx.fillRect(0, 0, s, s);
          ctx.strokeStyle = 'rgba(62,38,16,0.24)';
          ctx.lineWidth = 2;
          for (let y = 0; y < s; y += 24) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(s, y);
            ctx.stroke();
          }
        },
        7,
        6
      )
    );
    const neutralFloorMat = trackMat(
      new THREE.MeshStandardMaterial({map: oakTex, roughness: 0.78})
    );
    const slateTileMat = trackMat(
      new THREE.MeshStandardMaterial({color: 0x7b8899, roughness: 0.7})
    );
    const wallMat = trackMat(
      new THREE.MeshStandardMaterial({color: 0xc2cbd6, roughness: 0.88, side: THREE.DoubleSide})
    );
    const sofaMat = trackMat(
      new THREE.MeshStandardMaterial({color: 0x475569, roughness: 0.85})
    );
    const bedSheetMat = trackMat(
      new THREE.MeshStandardMaterial({color: 0x2f9bc9, roughness: 0.82})
    );

    const p1 = new THREE.PointLight(0xffebd2, 9.5, 22, 2.0);
    p1.position.set(-2.5, 3.85, 0);
    const p2 = new THREE.PointLight(0xffebd2, 8.5, 22, 2.0);
    p2.position.set(4.5, 3.85, 1.5);
    const p3 = new THREE.PointLight(0xffebd2, 9.0, 22, 2.0);
    p3.position.set(0, 8.05, 0);
    root.add(p1, p2, p3);

    // 1F Slab (21m x 15m)
    addBox(root, 0, -0.1, 0, 21.4, 0.2, 15.4, neutralFloorMat);
    // 2F Slab (leaving spacious stair cutout X: 2.2..9.5, Z: -1.8..0.3 open)
    addBox(ceilingRoofGroup, -4.15, F2_Y - 0.1, 0, 12.7, 0.2, 15.0, neutralFloorMat);
    addBox(ceilingRoofGroup, 6.35, F2_Y - 0.1, -4.65, 8.3, 0.2, 5.7, neutralFloorMat);
    addBox(ceilingRoofGroup, 6.35, F2_Y - 0.1, 3.9, 8.3, 0.2, 7.2, neutralFloorMat);
    // Roof ceiling
    addBox(upperCeilingGroup, 0, ROOF_Y + 0.1, 0, 21.6, 0.2, 15.6, whiteTrimMat);

    // Perimeter 1F & 2F
    addWallSegment(root, -10.6, -10.35, -7.5, 7.5, 0, ROOF_Y, wallMat, 'both');
    addWallSegment(root, 10.35, 10.6, -7.5, 7.5, 0, ROOF_Y, wallMat, 'both');
    addWallSegment(root, -10.5, 10.5, -7.6, -7.35, 0, ROOF_Y, wallMat, 'both');
    // Front wall with wide 2.8m open doorway at X: -1.4..+1.4 on 1F
    addWallSegment(root, -10.5, -1.4, 7.35, 7.6, 0, ROOF_Y, wallMat, 'both');
    addWallSegment(root, 1.4, 10.5, 7.35, 7.6, 0, ROOF_Y, wallMat, 'both');
    addWallSegment(root, -1.4, 1.4, 7.35, 7.6, 2.85, ROOF_Y - 2.85, wallMat, 2);

    // Wide 2.1m Staircase rising East -> West (X: 2.2..9.5, Z: -1.8..0.3)
    const steps = 20;
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps;
      const posX = 9.5 - t * 7.3;
      const posY = t * F2_Y - 0.11;
      addBox(root, posX, posY, -0.75, 0.42, 0.22, 2.05, lightWoodMat);
    }
    addPropCollider(2.2, 9.6, -1.9, -1.75, 'both');
    addPropCollider(2.2, 9.6, 0.25, 0.4, 1);

    // 2F divider separating bedroom & loft with wide 2.6m arch
    addWallSegment(root, -0.8, -0.55, -7.5, -1.3, F2_Y, F2_H, wallMat, 2);
    addWallSegment(root, -0.8, -0.55, 1.3, 7.5, F2_Y, F2_H, wallMat, 2);

    // Generic 1F Couch & Dining Table (realistically scaled inside spacious room)
    addBox(root, -5.2, 0.34, -2.5, 3.2, 0.65, 1.15, sofaMat);
    addBox(root, -5.2, 0.72, -2.95, 3.2, 0.6, 0.28, sofaMat);
    addPropCollider(-6.9, -3.5, -3.15, -1.85, 1);

    addBox(root, -5.2, 0.45, 2.6, 2.3, 0.12, 1.25, warmWoodMat);
    addBox(root, -5.2, 0.22, 2.6, 1.9, 0.44, 0.9, darkWoodMat);
    addPropCollider(-6.45, -3.95, 1.9, 3.3, 1);

    // Generic 2F Bed & Bath
    addBox(root, -6.8, F2_Y + 0.34, -3.6, 2.6, 0.54, 3.0, bedSheetMat);
    addBox(root, -6.8, F2_Y + 0.68, -5.0, 2.6, 0.68, 0.2, darkWoodMat);
    addPropCollider(-8.2, -5.4, -5.2, -2.0, 2);

    addBox(root, 7.0, F2_Y + 0.3, 5.4, 2.5, 0.56, 1.15, slateTileMat);
    addPropCollider(5.6, 8.4, 4.7, 6.1, 2);

    // Exit Mat & Ring
    addBox(root, 0, 0.02, 6.8, 2.1, 0.04, 1.1, darkWoodMat);
    exitMarkerRing = new THREE.Mesh(
      trackGeo(new THREE.RingGeometry(0.75, 0.92, 28)),
      exitBeaconMat
    );
    exitMarkerRing.rotation.x = -Math.PI / 2;
    exitMarkerRing.position.set(0, 0.05, 6.8);
    root.add(exitMarkerRing);

    const clampCameraPos = (
      camPos: THREE.Vector3,
      _targetPos: THREE.Vector3,
      playerY: number,
      isAerial: boolean
    ) => {
      if (isAerial) return;
      camPos.x = Math.max(-9.9, Math.min(9.9, camPos.x));
      camPos.z = Math.max(-6.9, Math.min(6.9, camPos.z));
      const ceil = playerY < F2_THRESH ? F2_Y - 0.35 : ROOF_Y - 0.35;
      camPos.y = Math.min(camPos.y, ceil);
    };

    const groundHeightAt = (x: number, z: number, currentY: number): number => {
      if (x >= 2.2 && x <= 9.5 && z >= -1.8 && z <= 0.3) {
        const t = THREE.MathUtils.clamp((9.5 - x) / 7.3, 0, 1);
        return t * F2_Y;
      }
      if (currentY >= F2_THRESH && x >= -10.5 && x <= 10.5 && z >= -7.5 && z <= 7.5) {
        return F2_Y;
      }
      return 0;
    };

    return {
      layoutMode,
      houseLabel,
      root,
      spawnPos: {x: 0, y: 0, z: 5.2, headingRad: 0},
      groundHeightAt,
      resolveCollision: (x, z, y, radius) =>
        resolveInteriorColliders(colliders, x, z, y, radius, F2_THRESH),
      isAtExitDoor: (x, y, z) =>
        y < 1.5 && Math.hypot(x - 0, z - 6.8) <= 2.0,
      getRoomInfo: (x, y, _z) => {
        if (y >= F2_THRESH) {
          return {room: x < -0.6 ? 'Upstairs Bedroom' : 'Upper Loft', floor: 2};
        }
        return {room: 'Main Living Area', floor: 1};
      },
      clampCameraPos,
      updateEffects: (_dt, elapsed, playerY, isAerial) => {
        ceilingRoofGroup.visible = isAerial ? playerY >= F2_THRESH : true;
        upperCeilingGroup.visible = !isAerial;
        if (exitMarkerRing) {
          exitMarkerRing.scale.setScalar(1 + Math.sin(elapsed * 4) * 0.06);
        }
      },
      dispose: () => {
        geometries.forEach((g) => g.dispose());
        materials.forEach((m) => m.dispose());
        textures.forEach((t) => t.dispose());
      },
    };
  }

  // ===========================================================================
  // CLASSIC 2-STORY HOUSE FLOORPLAN (SPACIOUS SCALE + CALM LIGHTING)
  // =========================================================================

  const roomBounds = {
    exitX: sx(2.4),
    exitZ: sz(5.55),
    spawnX: sx(2.4),
    spawnZ: sz(4.4),
    stairMinX: sx(1.1),
    stairMaxX: sx(6.6),
    stairMinZ: sz(0.0),
    stairMaxZ: sz(1.5),
  };

  // Procedural Surface Textures matching the exact room palette (muted slightly for indoor realism)
  const concreteTex = trackTex(createClassicCarpetTex('#5e5855', '#554f4c', 5, 5));
  const greenCarpetTex = trackTex(createClassicCarpetTex('#286e3f', '#215d34', 5, 5));
  const tealCarpetTex = trackTex(createClassicCarpetTex('#3a8d94', '#327d84', 8, 6));
  const kitchenTileTex = trackTex(
    makePatternTexture(
      128,
      (ctx, s) => {
        ctx.fillStyle = '#6ba3aa';
        ctx.fillRect(0, 0, s, s);
        ctx.strokeStyle = 'rgba(255,255,255,0.18)';
        ctx.lineWidth = 2;
        ctx.strokeRect(1, 1, s - 2, s - 2);
        ctx.beginPath();
        ctx.moveTo(s / 2, 0);
        ctx.lineTo(s / 2, s);
        ctx.moveTo(0, s / 2);
        ctx.lineTo(s, s / 2);
        ctx.stroke();
      },
      7,
      7
    )
  );
  const hardwoodTex = trackTex(
    makePatternTexture(
      128,
      (ctx, s) => {
        ctx.fillStyle = '#a17a4e';
        ctx.fillRect(0, 0, s, s);
        ctx.strokeStyle = 'rgba(60,36,14,0.28)';
        ctx.lineWidth = 2;
        for (let y = 0; y < s; y += 16) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(s, y);
          ctx.stroke();
        }
      },
      4,
      6
    )
  );
  const plaidRugTex = trackTex(
    makePatternTexture(
      128,
      (ctx, s) => {
        ctx.fillStyle = '#69332c';
        ctx.fillRect(0, 0, s, s);
        ctx.strokeStyle = 'rgba(226,232,240,0.45)';
        ctx.lineWidth = 3;
        for (let i = 16; i < s; i += 32) {
          ctx.beginPath();
          ctx.moveTo(i, 0);
          ctx.lineTo(i, s);
          ctx.moveTo(0, i);
          ctx.lineTo(s, i);
          ctx.stroke();
        }
      },
      2,
      2
    )
  );
  const roundRugTex = trackTex(
    makePatternTexture(
      256,
      (ctx, s) => {
        ctx.fillStyle = '#ada37f';
        ctx.fillRect(0, 0, s, s);
        ctx.fillStyle = '#739dad';
        ctx.beginPath();
        ctx.arc(s / 2, s / 2, s * 0.34, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#b9ae87';
        ctx.beginPath();
        ctx.arc(s / 2, s / 2, s * 0.14, 0, Math.PI * 2);
        ctx.fill();
      },
      1,
      1
    )
  );
  const pinkChevronTex = trackTex(
    makePatternTexture(
      128,
      (ctx, s) => {
        ctx.fillStyle = '#ad8398';
        ctx.fillRect(0, 0, s, s);
        ctx.strokeStyle = '#97687f';
        ctx.lineWidth = 10;
        for (let y = -s; y < s * 2; y += 32) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(s / 2, y + 24);
          ctx.lineTo(s, y);
          ctx.stroke();
        }
      },
      2,
      7
    )
  );
  const starryWallTex = trackTex(
    makePatternTexture(
      128,
      (ctx, s) => {
        ctx.fillStyle = '#4e7ea1';
        ctx.fillRect(0, 0, s, s);
        ctx.fillStyle = '#cbd5e1';
        for (let i = 0; i < 24; i++) {
          const px = (i * 53 + 11) % s;
          const py = (i * 37 + 19) % s;
          ctx.fillRect(px, py, 3, 3);
        }
      },
      5,
      2
    )
  );

  // Room Floor & Wall Materials
  const garageFloorMat = trackMat(new THREE.MeshStandardMaterial({map: concreteTex, roughness: 0.92}));
  const diningFloorMat = trackMat(new THREE.MeshStandardMaterial({map: greenCarpetTex, roughness: 0.92}));
  const tealFloorMat = trackMat(new THREE.MeshStandardMaterial({map: tealCarpetTex, roughness: 0.9}));
  const kitchenFloorMat = trackMat(new THREE.MeshStandardMaterial({map: kitchenTileTex, roughness: 0.62}));
  const sunroomFloorMat = trackMat(new THREE.MeshStandardMaterial({map: hardwoodTex, roughness: 0.68}));
  const plaidRugMat = trackMat(new THREE.MeshStandardMaterial({map: plaidRugTex, roughness: 0.92}));
  const roundRugMat = trackMat(new THREE.MeshStandardMaterial({map: roundRugTex, roughness: 0.92}));
  const hall2FloorMat = trackMat(new THREE.MeshStandardMaterial({map: pinkChevronTex, roughness: 0.92}));
  const softPinkCarpetMat = trackMat(
    new THREE.MeshStandardMaterial({map: trackTex(createClassicCarpetTex('#b88e9b', '#a87d8b', 5, 5)), roughness: 0.92})
  );
  const purpleCarpetMat = trackMat(
    new THREE.MeshStandardMaterial({map: trackTex(createClassicCarpetTex('#6c4587', '#5e3a77', 5, 5)), roughness: 0.92})
  );
  const mauveCarpetMat = trackMat(
    new THREE.MeshStandardMaterial({map: trackTex(createClassicCarpetTex('#784e65', '#694257', 5, 5)), roughness: 0.92})
  );
  const bathTileMat = trackMat(
    new THREE.MeshStandardMaterial({map: trackTex(createClassicCarpetTex('#767880', '#666870', 5, 5)), roughness: 0.6})
  );

  const creamWallMat = trackMat(new THREE.MeshStandardMaterial({color: 0xc5bca0, roughness: 0.88, side: THREE.DoubleSide}));
  const tealWallMat = trackMat(new THREE.MeshStandardMaterial({color: 0x7ba5ac, roughness: 0.88, side: THREE.DoubleSide}));
  const slateWallMat = trackMat(new THREE.MeshStandardMaterial({color: 0x325270, roughness: 0.86, side: THREE.DoubleSide}));
  const lilacWallMat = trackMat(new THREE.MeshStandardMaterial({color: 0xb19dba, roughness: 0.88, side: THREE.DoubleSide}));
  const starryWallMat = trackMat(new THREE.MeshStandardMaterial({map: starryWallTex, roughness: 0.88, side: THREE.DoubleSide}));
  const blueTrimMat = trackMat(new THREE.MeshStandardMaterial({color: 0x2255c4, roughness: 0.75}));
  const yellowCabMat = trackMat(new THREE.MeshStandardMaterial({color: 0xd9c255, roughness: 0.62}));
  const yellowTrimMat = trackMat(new THREE.MeshStandardMaterial({color: 0xca9c14, roughness: 0.6}));
  const lavenderCouchMat = trackMat(new THREE.MeshStandardMaterial({color: 0xb37bb9, roughness: 0.84}));
  const oliveSofaMat = trackMat(new THREE.MeshStandardMaterial({color: 0x454930, roughness: 0.84}));
  const pinkBedMat = trackMat(new THREE.MeshStandardMaterial({color: 0xc93e83, roughness: 0.8}));
  const limeBedMat = trackMat(new THREE.MeshStandardMaterial({color: 0x56b518, roughness: 0.8}));
  const cyanBedMat = trackMat(new THREE.MeshStandardMaterial({color: 0x82b7c2, roughness: 0.8}));
  const goldBedMat = trackMat(new THREE.MeshStandardMaterial({color: 0xd48711, roughness: 0.8}));
  const deepGreenMat = trackMat(new THREE.MeshStandardMaterial({color: 0x365b30, roughness: 0.78}));
  const pianoMat = trackMat(new THREE.MeshStandardMaterial({color: 0x5f646c, roughness: 0.38, metalness: 0.35}));
  const punchBagMat = trackMat(new THREE.MeshStandardMaterial({color: 0x9e1919, roughness: 0.62}));
  const pinkBathMat = trackMat(new THREE.MeshStandardMaterial({color: 0xb886a5, roughness: 0.86}));

  // Physically accurate warm residential ceiling bulbs (no glare or additive washout)
  const lightPositions: Array<[number, number, number, number]> = [
    [sx(-8.0), F2_Y - 0.55, sz(-3.0), 7.5], // Garage
    [sx(-3.2), F2_Y - 0.55, sz(-3.5), 7.5], // Dining Room
    [sx(4.2), F2_Y - 0.55, sz(-3.4), 8.5], // Piano / Sitting
    [sx(-3.0), F2_Y - 0.55, sz(3.0), 8.0], // Kitchen
    [sx(4.5), F2_Y - 0.55, sz(3.5), 9.0], // Living Room
    [sx(10.8), F2_Y - 0.55, sz(2.6), 6.5], // Sunroom
    [sx(-3.2), ROOF_Y - 0.55, sz(-3.0), 7.5], // 2F Teen Room
    [sx(5.2), ROOF_Y - 0.55, sz(-3.5), 8.0], // 2F Teen Girl Room
    [sx(-3.2), ROOF_Y - 0.55, sz(3.0), 8.0], // 2F Nursery
    [sx(5.8), ROOF_Y - 0.55, sz(3.8), 8.5], // 2F Master Bedroom
  ];
  for (const [lx, ly, lz, intensity] of lightPositions) {
    const pt = new THREE.PointLight(0xffebd2, intensity, 16, 2.0);
    pt.position.set(lx, ly, lz);
    root.add(pt);
  }

  // ---------------------------------------------------------------------------
  // FLOOR 1 SLABS & WALLS
  // ---------------------------------------------------------------------------
  addBox(root, sx(-8.0), -0.05, sz(-3.05), 5.0 * S, 0.1, 5.9 * S, garageFloorMat);
  addBox(root, sx(-3.15), -0.05, sz(-3.75), 4.7 * S, 0.1, 4.5 * S, diningFloorMat);
  addBox(root, sx(4.1), -0.05, sz(-3.05), 9.8 * S, 0.1, 5.9 * S, tealFloorMat);
  addBox(root, sx(-3.0), -0.05, sz(-0.8), 5.0 * S, 0.1, 1.4 * S, tealFloorMat);
  addBox(root, sx(-3.0), -0.05, sz(2.95), 5.0 * S, 0.1, 6.1 * S, kitchenFloorMat);
  addBox(root, sx(4.25), -0.05, sz(2.95), 9.5 * S, 0.1, 6.1 * S, tealFloorMat);
  addBox(root, sx(10.75), -0.05, sz(2.6), 3.5 * S, 0.1, 6.0 * S, sunroomFloorMat);

  // Exterior 1F Walls
  addWallSegment(root, sx(-10.5) - 0.12, sx(-10.5) + 0.12, sz(-6.0), sz(-0.1), 0, F2_Y, creamWallMat, 1);
  addWallSegment(root, sx(-10.5), sx(-5.5), sz(-6.0) - 0.12, sz(-6.0) + 0.12, 0, F2_Y, tealWallMat, 1);
  addWallSegment(root, sx(-10.5), sx(-5.5), sz(-0.1) - 0.12, sz(-0.1) + 0.12, 0, F2_Y, creamWallMat, 1);
  addBox(root, sx(-8.0), 1.45, sz(-0.15), 4.2 * S, 2.8, 0.1, darkWoodMat);

  // Main House North Wall (2 stories high: X: -5.5..9.0, Z: -6.0)
  addWallSegment(root, sx(-5.5), sx(9.0), sz(-6.0) - 0.12, sz(-6.0) + 0.12, 0, ROOF_Y, creamWallMat, 'both');
  // Main House West Wall
  addWallSegment(root, sx(-5.5) - 0.12, sx(-5.5) + 0.12, sz(-0.1), sz(6.0), 0, ROOF_Y, creamWallMat, 'both');
  addWallSegment(root, sx(-5.5) - 0.12, sx(-5.5) + 0.12, sz(-6.0), sz(-0.1), F2_Y, F2_H, tealWallMat, 2);

  // Main House Front South Wall (Front Entry Door at X: sx(1.6)..sx(3.2) = ~2.37m wide)
  addWallSegment(root, sx(-5.5), sx(1.6), sz(6.0) - 0.12, sz(6.0) + 0.12, 0, ROOF_Y, slateWallMat, 'both');
  addWallSegment(root, sx(3.2), sx(9.0), sz(6.0) - 0.12, sz(6.0) + 0.12, 0, ROOF_Y, slateWallMat, 'both');
  addWallSegment(root, sx(1.6), sx(3.2), sz(6.0) - 0.12, sz(6.0) + 0.12, 2.85, ROOF_Y - 2.85, slateWallMat, 2);

  // Main House East Wall (Sunroom doorway on 1F at Z: sz(2.0)..sz(3.6))
  addWallSegment(root, sx(9.0) - 0.12, sx(9.0) + 0.12, sz(-6.0), sz(2.0), 0, ROOF_Y, slateWallMat, 'both');
  addWallSegment(root, sx(9.0) - 0.12, sx(9.0) + 0.12, sz(3.6), sz(6.0), 0, ROOF_Y, slateWallMat, 'both');
  addWallSegment(root, sx(9.0) - 0.12, sx(9.0) + 0.12, sz(2.0), sz(3.6), 2.85, ROOF_Y - 2.85, slateWallMat, 2);

  // Sunroom Glass Enclosure (1F only)
  addWallSegment(root, sx(9.0), sx(12.5), sz(-0.4) - 0.1, sz(-0.4) + 0.1, 0, 3.6, glassMat, 1);
  addWallSegment(root, sx(9.0), sx(12.5), sz(5.6) - 0.1, sz(5.6) + 0.1, 0, 3.6, glassMat, 1);
  addWallSegment(root, sx(12.5) - 0.1, sx(12.5) + 0.1, sz(-0.4), sz(5.6), 0, 3.6, glassMat, 1);
  for (let mz = sz(-0.3); mz <= sz(5.5); mz += 1.45 * S) {
    addBox(root, sx(12.5), 1.85, mz, 0.14, 3.7, 0.14, blackMat);
  }
  addBox(root, sx(10.75), 3.7, sz(2.6), 3.6 * S, 0.16, 6.1 * S, whiteTrimMat);

  // 1F Interior Partitions (wide 2.1m–2.6m doorways)
  addWallSegment(root, sx(-5.5) - 0.1, sx(-5.5) + 0.1, sz(-6.0), sz(-1.5), 0, F2_Y, creamWallMat, 1);
  addWallSegment(root, sx(-0.8) - 0.1, sx(-0.8) + 0.1, sz(-6.0), sz(-4.4), 0, F2_Y, creamWallMat, 1);
  addWallSegment(root, sx(-0.8) - 0.1, sx(-0.8) + 0.1, sz(-2.6), sz(-1.5), 0, F2_Y, creamWallMat, 1);
  addWallSegment(root, sx(-5.5), sx(-4.0), sz(-1.5) - 0.1, sz(-1.5) + 0.1, 0, F2_Y, tealWallMat, 1);
  addWallSegment(root, sx(-2.4), sx(-0.5), sz(-1.5) - 0.1, sz(-1.5) + 0.1, 0, F2_Y, tealWallMat, 1);
  addWallSegment(root, sx(1.1), sx(6.7), sz(-0.1) - 0.1, sz(-0.1) + 0.1, 0, F2_Y, tealWallMat, 1);
  addWallSegment(root, sx(-5.5), sx(-3.7), sz(-0.1) - 0.1, sz(-0.1) + 0.1, 0, F2_Y, creamWallMat, 1);
  addWallSegment(root, sx(-2.1), sx(-0.5), sz(-0.1) - 0.1, sz(-0.1) + 0.1, 0, F2_Y, creamWallMat, 1);
  addWallSegment(root, sx(-0.5) - 0.1, sx(-0.5) + 0.1, sz(-0.1), sz(3.6), 0, F2_Y, creamWallMat, 1);
  addWallSegment(root, sx(-0.5) - 0.1, sx(-0.5) + 0.1, sz(5.1), sz(6.0), 0, F2_Y, creamWallMat, 1);

  // Decorative Yellow-Trimmed Interior Windows on Exterior Walls
  const addWindowFrame = (wx: number, wy: number, wz: number, rotY: number) => {
    const g = new THREE.Group();
    g.position.set(wx, wy, wz);
    g.rotation.y = rotY;
    addBox(g, 0, 0, 0, 2.7, 1.85, 0.16, yellowTrimMat);
    addBox(g, 0, 0, 0, 2.35, 1.5, 0.18, glassMat);
    addBox(g, 0, 0, 0, 0.09, 1.6, 0.2, whiteTrimMat);
    addBox(g, 0, 0, 0, 2.45, 0.09, 0.2, whiteTrimMat);
    root.add(g);
  };
  addWindowFrame(sx(-3.2), 2.1, sz(-5.92), 0);
  addWindowFrame(sx(1.4), 2.1, sz(-5.92), 0);
  addWindowFrame(sx(5.5), 2.1, sz(-5.92), 0);
  addWindowFrame(sx(-5.42), 2.1, sz(2.8), Math.PI / 2);
  addWindowFrame(sx(-3.0), F2_Y + 2.1, sz(-5.92), 0);
  addWindowFrame(sx(5.2), F2_Y + 2.1, sz(-5.92), 0);
  addWindowFrame(sx(-5.42), F2_Y + 2.1, sz(2.8), Math.PI / 2);
  addWindowFrame(sx(6.2), F2_Y + 2.1, sz(5.92), 0);

  // ---------------------------------------------------------------------------
  // FLOOR 1 STAIRCASE (wide 2.2m staircase rising smoothly East -> West)
  // ---------------------------------------------------------------------------
  const NUM_STEPS = 20;
  const STAIR_X_START = roomBounds.stairMaxX;
  const STAIR_X_END = roomBounds.stairMinX;
  const STAIR_LEN = STAIR_X_START - STAIR_X_END;
  const STAIR_Z_MID = (roomBounds.stairMinZ + roomBounds.stairMaxZ) * 0.5;
  const STAIR_W = roomBounds.stairMaxZ - roomBounds.stairMinZ - 0.15;
  for (let i = 0; i < NUM_STEPS; i++) {
    const t = (i + 0.5) / NUM_STEPS;
    const tx = STAIR_X_START - t * STAIR_LEN;
    const ty = t * F2_Y - 0.11;
    addBox(root, tx, ty, STAIR_Z_MID, STAIR_LEN / NUM_STEPS + 0.08, 0.22, STAIR_W, lightWoodMat, true, true);
  }
  const railZ = roomBounds.stairMaxZ - 0.02;
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const bx = STAIR_X_START - t * STAIR_LEN;
    const by = t * F2_Y + 0.48;
    addBox(root, bx, by, railZ, 0.08, 0.96, 0.08, warmWoodMat);
  }
  const railMesh = new THREE.Mesh(unitBox, warmWoodMat);
  const railLen = Math.hypot(STAIR_LEN, F2_Y);
  railMesh.position.set((STAIR_X_START + STAIR_X_END) * 0.5, F2_Y * 0.5 + 0.96, railZ);
  railMesh.scale.set(railLen, 0.1, 0.12);
  railMesh.rotation.z = -Math.atan2(F2_Y, STAIR_LEN);
  root.add(railMesh);
  addPropCollider(STAIR_X_END, STAIR_X_START, railZ - 0.08, railZ + 0.08, 1);

  // ---------------------------------------------------------------------------
  // FLOOR 1 ROOM FURNITURE PROPS (Clean realistic scale inside expanded rooms)
  // ---------------------------------------------------------------------------
  // 1. GARAGE
  const bagCyl = new THREE.Mesh(unitCyl, punchBagMat);
  bagCyl.position.set(sx(-9.7), 1.75, sz(-5.1));
  bagCyl.scale.set(0.5, 1.4, 0.5);
  root.add(bagCyl);
  addBox(root, sx(-9.7), 3.3, sz(-5.1), 0.07, 1.9, 0.07, blackMat);
  addPropCollider(sx(-9.7) - 0.35, sx(-9.7) + 0.35, sz(-5.1) - 0.35, sz(-5.1) + 0.35, 1);

  addBox(root, sx(-7.8), 0.88, sz(-5.5), 2.3, 0.12, 0.85, lightWoodMat);
  addBox(root, sx(-7.8) - 0.95, 0.42, sz(-5.5), 0.14, 0.84, 0.75, lightWoodMat);
  addBox(root, sx(-7.8) + 0.95, 0.42, sz(-5.5), 0.14, 0.84, 0.75, lightWoodMat);
  addPropCollider(sx(-7.8) - 1.2, sx(-7.8) + 1.2, sz(-5.5) - 0.48, sz(-5.5) + 0.48, 1);

  addBox(root, sx(-10.1), 1.05, sz(-2.9), 0.6, 2.1, 2.6, darkWoodMat);
  addPropCollider(sx(-10.1) - 0.35, sx(-10.1) + 0.35, sz(-2.9) - 1.35, sz(-2.9) + 1.35, 1);

  // 2. DINING ROOM
  addBox(root, sx(-3.2), 0.78, sz(-3.75), 1.5, 0.1, 2.5, warmWoodMat);
  addBox(root, sx(-3.2), 0.39, sz(-3.75) - 0.95, 0.14, 0.78, 0.14, warmWoodMat);
  addBox(root, sx(-3.2), 0.39, sz(-3.75) + 0.95, 0.14, 0.78, 0.14, warmWoodMat);
  for (const [dx, dz, backDx] of [
    [-1.0, -0.6, -0.22],
    [-1.0, 0.6, -0.22],
    [1.0, -0.6, 0.22],
    [1.0, 0.6, 0.22],
  ] as Array<[number, number, number]>) {
    const cx = sx(-3.2) + dx;
    const cz = sz(-3.75) + dz;
    addBox(root, cx, 0.46, cz, 0.52, 0.08, 0.52, warmWoodMat);
    addBox(root, cx + backDx, 0.78, cz, 0.08, 0.68, 0.52, warmWoodMat);
    addBox(root, cx, 0.23, cz, 0.44, 0.44, 0.44, darkWoodMat);
  }
  addPropCollider(sx(-3.2) - 1.35, sx(-3.2) + 1.35, sz(-3.75) - 1.35, sz(-3.75) + 1.35, 1);
  addBox(root, sx(-1.15), 0.5, sz(-3.75), 0.55, 1.0, 1.9, darkWoodMat);
  addPropCollider(sx(-1.15) - 0.32, sx(-1.15) + 0.32, sz(-3.75) - 1.0, sz(-3.75) + 1.0, 1);

  // 3. PIANO / FORMAL SITTING ROOM
  addBox(root, sx(4.4), 0.02, sz(-3.0), 4.6 * S, 0.03, 3.0 * S, plaidRugMat);
  addBox(root, sx(4.4), 0.36, sz(-5.25), 3.6, 0.54, 1.05, oliveSofaMat);
  addBox(root, sx(4.4), 0.78, sz(-5.25) - 0.45, 3.6, 0.54, 0.26, oliveSofaMat);
  addPropCollider(sx(4.4) - 1.85, sx(4.4) + 1.85, sz(-5.25) - 0.6, sz(-5.25) + 0.55, 1);
  for (const lx of [sx(4.4) - 2.35, sx(4.4) + 2.35]) {
    addBox(root, lx, 0.36, sz(-5.25), 0.6, 0.72, 0.6, darkWoodMat);
    const shade = new THREE.Mesh(unitCyl, lampGlowMat);
    shade.position.set(lx, 0.98, sz(-5.25));
    shade.scale.set(0.38, 0.36, 0.38);
    root.add(shade);
  }
  addBox(root, sx(7.8), 0.38, sz(-4.5), 1.0, 0.54, 1.0, oliveSofaMat);
  addBox(root, sx(7.8), 0.38, sz(-1.8), 1.0, 0.54, 1.0, oliveSofaMat);
  addPropCollider(sx(7.8) - 0.55, sx(7.8) + 0.55, sz(-4.5) - 0.55, sz(-4.5) + 0.55, 1);
  addPropCollider(sx(7.8) - 0.55, sx(7.8) + 0.55, sz(-1.8) - 0.55, sz(-1.8) + 0.55, 1);

  // Grand Piano & Bench
  addBox(root, sx(0.8), 0.88, sz(-3.3), 1.55, 0.26, 2.0, pianoMat);
  const pianoCurve = new THREE.Mesh(unitCyl, pianoMat);
  pianoCurve.position.set(sx(0.8) - 0.48, 0.88, sz(-3.3) - 0.25);
  pianoCurve.scale.set(1.3, 0.26, 1.3);
  root.add(pianoCurve);
  addBox(root, sx(0.8) + 0.74, 0.78, sz(-3.3), 0.34, 0.08, 1.65, whiteTrimMat);
  addBox(root, sx(0.8) + 1.32, 0.46, sz(-3.3), 0.48, 0.46, 0.95, warmWoodMat);
  addPropCollider(sx(0.8) - 1.1, sx(0.8) + 1.6, sz(-3.3) - 1.05, sz(-3.3) + 1.05, 1);

  // 4. KITCHEN (Wide 1.6m+ walkways around central island table)
  addBox(root, sx(-5.5) + 0.52, 0.48, sz(3.0), 0.9, 0.96, 4.9 * S, yellowCabMat);
  addBox(root, sx(-5.5) + 0.52, 0.99, sz(3.0), 0.95, 0.08, 4.95 * S, whiteTrimMat);
  addBox(root, sx(-3.0), 0.48, sz(6.0) - 0.52, 4.8 * S, 0.96, 0.9, yellowCabMat);
  addBox(root, sx(-3.0), 0.99, sz(6.0) - 0.52, 4.85 * S, 0.08, 0.95, whiteTrimMat);
  addBox(root, sx(-0.5) - 0.52, 0.48, sz(2.1), 0.9, 0.96, 2.5 * S, yellowCabMat);
  addBox(root, sx(-0.5) - 0.52, 1.01, sz(2.1), 0.86, 0.08, 1.0, blackMat);
  addBox(root, sx(-5.5) + 0.58, 1.02, sz(0.75), 0.9, 2.04, 0.9, whiteTrimMat);
  addPropCollider(sx(-5.5), sx(-5.5) + 1.02, sz(0.1), sz(5.9), 1);
  addPropCollider(sx(-5.5), sx(-0.5), sz(6.0) - 1.02, sz(6.0), 1);
  addPropCollider(sx(-0.5) - 1.02, sx(-0.5), sz(0.8), sz(3.5), 1);

  addBox(root, sx(-3.0), 0.78, sz(2.9), 1.5, 0.1, 2.05, warmWoodMat);
  for (const [dx, dz] of [
    [-1.0, -0.55],
    [-1.0, 0.55],
    [1.0, -0.55],
    [1.0, 0.55],
  ]) {
    addBox(root, sx(-3.0) + dx, 0.44, sz(2.9) + dz, 0.48, 0.46, 0.48, lightWoodMat);
  }
  addPropCollider(sx(-3.0) - 1.15, sx(-3.0) + 1.15, sz(2.9) - 1.1, sz(2.9) + 1.1, 1);

  // 5. LIVING ROOM
  const roundRug = new THREE.Mesh(unitCyl, roundRugMat);
  roundRug.position.set(sx(5.9), 0.02, sz(3.7));
  roundRug.scale.set(3.4 * S, 0.02, 3.4 * S);
  root.add(roundRug);
  addBox(root, sx(3.4), 0.36, sz(3.7), 1.05, 0.54, 3.1, lavenderCouchMat);
  addBox(root, sx(3.4) - 0.44, 0.76, sz(3.7), 0.26, 0.58, 3.1, lavenderCouchMat);
  addPropCollider(sx(3.4) - 0.62, sx(3.4) + 0.58, sz(3.7) - 1.6, sz(3.7) + 1.6, 1);

  addBox(root, sx(7.6), 0.38, sz(5.0), 1.05, 0.54, 1.05, lavenderCouchMat);
  addBox(root, sx(7.6) + 0.4, 0.74, sz(5.0), 0.25, 0.54, 1.05, lavenderCouchMat);
  addPropCollider(sx(7.6) - 0.58, sx(7.6) + 0.58, sz(5.0) - 0.58, sz(5.0) + 0.58, 1);

  addBox(root, sx(9.0) - 0.48, 0.42, sz(3.5), 0.72, 0.84, 2.0, warmWoodMat);
  addBox(root, sx(9.0) - 0.42, 1.18, sz(3.5), 0.24, 0.76, 1.55, blackMat);
  addPropCollider(sx(9.0) - 0.92, sx(9.0), sz(3.5) - 1.05, sz(3.5) + 1.05, 1);

  // Front Entry Welcome Mat & Exit Ring
  addBox(root, roomBounds.exitX, 0.02, roomBounds.exitZ, 2.1, 0.04, 1.15, warmWoodMat);
  exitMarkerRing = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(0.75, 0.92, 28)),
    exitBeaconMat
  );
  exitMarkerRing.rotation.x = -Math.PI / 2;
  exitMarkerRing.position.set(roomBounds.exitX, 0.05, roomBounds.exitZ);
  root.add(exitMarkerRing);

  // 6. SUNROOM
  addBox(root, sx(10.8), 0.75, sz(2.6), 1.25, 0.1, 2.2, deepGreenMat);
  addPropCollider(sx(10.8) - 0.68, sx(10.8) + 0.68, sz(2.6) - 1.15, sz(2.6) + 1.15, 1);
  addBox(root, sx(10.8), 0.4, sz(0.75), 0.95, 0.58, 0.9, deepGreenMat);
  addBox(root, sx(10.8), 0.4, sz(4.45), 0.95, 0.58, 0.9, deepGreenMat);
  addPropCollider(sx(10.8) - 0.52, sx(10.8) + 0.52, sz(0.75) - 0.5, sz(0.75) + 0.5, 1);
  addPropCollider(sx(10.8) - 0.52, sx(10.8) + 0.52, sz(4.45) - 0.5, sz(4.45) + 0.5, 1);
  for (const lz of [sz(1.2), sz(4.0)]) {
    addBox(root, sx(12.0), 0.95, lz, 0.09, 1.9, 0.09, darkWoodMat);
    const bulb = new THREE.Mesh(unitCyl, lampGlowMat);
    bulb.position.set(sx(12.0), 1.95, lz);
    bulb.scale.set(0.38, 0.32, 0.38);
    root.add(bulb);
  }
  for (const [px, pz] of [
    [sx(12.0), sz(0.15)],
    [sx(12.0), sz(5.05)],
  ]) {
    const pot = new THREE.Mesh(unitCyl, darkWoodMat);
    pot.position.set(px, 0.28, pz);
    pot.scale.set(0.48, 0.56, 0.48);
    const foliage = new THREE.Mesh(unitCyl, greenLeafMat);
    foliage.position.set(px, 0.95, pz);
    foliage.scale.set(0.82, 0.98, 0.82);
    root.add(pot, foliage);
  }

  // ---------------------------------------------------------------------------
  // FLOOR 2 SLAB (WITH STAIRWELL CUTOUT)
  // ---------------------------------------------------------------------------
  addBox(ceilingRoofGroup, sx(-2.2), F2_Y - 0.1, sz(0.0), 6.6 * S, 0.2, 12.0 * S, softPinkCarpetMat);
  addBox(ceilingRoofGroup, sx(5.05), F2_Y - 0.1, sz(-3.0), 7.9 * S, 0.2, 6.0 * S, purpleCarpetMat);
  addBox(ceilingRoofGroup, sx(7.8), F2_Y - 0.1, sz(0.75), 2.4 * S, 0.2, 1.5 * S, bathTileMat);
  addBox(ceilingRoofGroup, sx(5.05), F2_Y - 0.1, sz(3.75), 7.9 * S, 0.2, 4.5 * S, mauveCarpetMat);
  addBox(ceilingRoofGroup, sx(0.15), F2_Y + 0.01, sz(-1.55), 1.9 * S, 0.03, 8.9 * S, hall2FloorMat);
  addBox(upperCeilingGroup, sx(1.75), ROOF_Y + 0.1, 0, 14.8 * S, 0.2, 12.4 * S, whiteTrimMat);

  // 2F Stairwell Safety Railings
  addWallSegment(root, roomBounds.stairMinX, roomBounds.stairMaxX + 0.06, roomBounds.stairMinZ - 0.1, roomBounds.stairMinZ + 0.04, F2_Y, 1.1, warmWoodMat, 2);
  addWallSegment(root, roomBounds.stairMaxX - 0.04, roomBounds.stairMaxX + 0.1, roomBounds.stairMinZ, roomBounds.stairMaxZ + 0.04, F2_Y, 1.1, warmWoodMat, 2);
  addWallSegment(root, roomBounds.stairMinX, roomBounds.stairMaxX + 0.06, roomBounds.stairMaxZ - 0.04, roomBounds.stairMaxZ + 0.1, F2_Y, 1.1, warmWoodMat, 2);

  // ---------------------------------------------------------------------------
  // FLOOR 2 PARTITIONS & ROOM FURNITURE
  // ---------------------------------------------------------------------------
  addWallSegment(root, sx(-0.8) - 0.1, sx(-0.8) + 0.1, sz(-6.0), sz(-3.6), F2_Y, F2_H, tealWallMat, 2);
  addWallSegment(root, sx(-0.8) - 0.1, sx(-0.8) + 0.1, sz(-2.0), sz(0.4), F2_Y, F2_H, tealWallMat, 2);
  addWallSegment(root, sx(-5.5), sx(-0.8), sz(0.0) - 0.1, sz(0.0) + 0.1, F2_Y, F2_H, starryWallMat, 2);
  addWallSegment(root, sx(-0.8) - 0.1, sx(-0.8) + 0.1, sz(2.0), sz(6.0), F2_Y, F2_H, starryWallMat, 2);

  addWallSegment(root, sx(1.1) - 0.1, sx(1.1) + 0.1, sz(-6.0), sz(-4.1), F2_Y, F2_H, lilacWallMat, 2);
  addWallSegment(root, sx(1.1) - 0.1, sx(1.1) + 0.1, sz(-2.6), sz(-1.0), F2_Y, F2_H, lilacWallMat, 2);
  addWallSegment(root, sx(1.1), sx(9.0), sz(-1.0) - 0.1, sz(-1.0) + 0.1, F2_Y, F2_H, lilacWallMat, 2);

  addWallSegment(root, sx(6.0) - 0.1, sx(6.0) + 0.1, sz(-1.0), sz(1.8), F2_Y, F2_H, whiteTrimMat, 2);
  addWallSegment(root, sx(6.0), sx(6.8), sz(1.8) - 0.1, sz(1.8) + 0.1, F2_Y, F2_H, slateWallMat, 2);
  addWallSegment(root, sx(8.2), sx(9.0), sz(1.8) - 0.1, sz(1.8) + 0.1, F2_Y, F2_H, slateWallMat, 2);

  addWallSegment(root, sx(-0.8), sx(-0.2), sz(2.9) - 0.1, sz(2.9) + 0.1, F2_Y, F2_H, creamWallMat, 2);
  addWallSegment(root, sx(1.2), sx(3.0), sz(2.9) - 0.1, sz(2.9) + 0.1, F2_Y, F2_H, creamWallMat, 2);
  addWallSegment(root, sx(3.0) - 0.1, sx(3.0) + 0.1, sz(2.9), sz(6.0), F2_Y, F2_H, slateWallMat, 2);

  // A. Back-Left Teen Bedroom
  addBox(root, sx(-4.1), F2_Y + 0.32, sz(-1.2), 2.35, 0.52, 1.3, limeBedMat);
  addBox(root, sx(-4.1) - 1.0, F2_Y + 0.65, sz(-1.2), 0.38, 0.16, 1.05, whiteTrimMat);
  addPropCollider(sx(-4.1) - 1.25, sx(-4.1) + 1.25, sz(-1.2) - 0.72, sz(-1.2) + 0.72, 2);
  addBox(root, sx(-3.0), F2_Y + 0.75, sz(-5.1), 2.1, 0.1, 0.95, warmWoodMat);
  addBox(root, sx(-3.0), F2_Y + 1.1, sz(-5.1) - 0.2, 0.85, 0.55, 0.08, blackMat);
  addPropCollider(sx(-3.0) - 1.1, sx(-3.0) + 1.1, sz(-5.1) - 0.55, sz(-5.1) + 0.55, 2);
  addBox(root, sx(-5.5) + 0.45, F2_Y + 1.05, sz(-5.4), 0.9, 2.1, 0.65, darkWoodMat);

  // B. Front-Left Nursery / Kids Room
  const tentGeo = trackGeo(new THREE.ConeGeometry(1.25, 2.0, 8));
  const tentMesh = new THREE.Mesh(tentGeo, goldBedMat);
  tentMesh.position.set(sx(-4.2), F2_Y + 1.0, sz(1.5));
  root.add(tentMesh);
  addPropCollider(sx(-4.2) - 1.15, sx(-4.2) + 1.15, sz(1.5) - 1.15, sz(1.5) + 1.15, 2);

  addBox(root, sx(-2.0), F2_Y + 0.3, sz(3.5), 2.2, 0.48, 1.25, whiteTrimMat);
  addBox(root, sx(-2.0) + 0.8, F2_Y + 0.55, sz(3.5), 0.48, 0.15, 1.12, goldBedMat);
  addPropCollider(sx(-2.0) - 1.18, sx(-2.0) + 1.18, sz(3.5) - 0.7, sz(3.5) + 0.7, 2);

  addBox(root, sx(-2.6), F2_Y + 0.54, sz(0.48), 1.8, 1.08, 0.6, whiteTrimMat);
  addBox(root, sx(-4.6), F2_Y + 0.48, sz(5.65), 1.35, 0.96, 0.65, blueTrimMat);
  addBox(root, sx(-1.8), F2_Y + 0.48, sz(5.65), 1.35, 0.96, 0.65, blueTrimMat);
  addPropCollider(sx(-5.3), sx(-1.1), sz(5.65) - 0.4, sz(5.65) + 0.4, 2);

  // C. Back-Right Teen Girl Room
  addBox(root, sx(7.5), F2_Y + 0.32, sz(-4.2), 2.4, 0.52, 1.45, pinkBedMat);
  addPropCollider(sx(7.5) - 1.28, sx(7.5) + 1.28, sz(-4.2) - 0.8, sz(-4.2) + 0.8, 2);
  addBox(root, sx(3.3), F2_Y + 0.48, sz(-5.5), 1.45, 0.96, 0.6, creamWallMat);
  addBox(root, sx(3.3), F2_Y + 1.32, sz(-5.5) - 0.18, 0.95, 0.82, 0.08, glassMat);
  addBox(root, sx(5.2), F2_Y + 0.4, sz(-2.1), 1.0, 0.54, 1.0, pinkBedMat);
  addPropCollider(sx(5.2) - 0.55, sx(5.2) + 0.55, sz(-2.1) - 0.55, sz(-2.1) + 0.55, 2);
  const ringStand = new THREE.Mesh(unitCyl, blackMat);
  ringStand.position.set(sx(5.4), F2_Y + 0.78, sz(-4.3));
  ringStand.scale.set(0.07, 1.56, 0.07);
  root.add(ringStand);

  // D. 2F En-Suite Shower Bath
  addBox(root, sx(9.0) - 0.8, F2_Y + 1.25, sz(-0.2), 1.4, 2.5, 1.4, glassMat);
  addPropCollider(sx(9.0) - 1.55, sx(9.0), sz(-0.2) - 0.75, sz(-0.2) + 0.75, 2);

  // E. Front-Center Main Bathroom
  addBox(root, sx(0.8), F2_Y + 0.02, sz(4.3), 1.8, 0.03, 2.0, pinkBathMat);
  addBox(root, sx(0.8), F2_Y + 0.34, sz(6.0) - 0.62, 2.3, 0.68, 1.02, whiteTrimMat);
  addPropCollider(sx(0.8) - 1.2, sx(0.8) + 1.2, sz(6.0) - 1.2, sz(6.0), 2);
  addBox(root, sx(3.0) - 0.48, F2_Y + 0.48, sz(3.7), 0.76, 0.96, 1.25, whiteTrimMat);
  addBox(root, sx(3.0) - 0.42, F2_Y + 0.32, sz(4.75), 0.58, 0.58, 0.65, whiteTrimMat);
  addPropCollider(sx(3.0) - 0.92, sx(3.0), sz(3.05), sz(5.15), 2);

  // F. Front-Right Master Bedroom
  addBox(root, sx(7.2), F2_Y + 0.34, sz(4.0), 2.55, 0.58, 2.45, cyanBedMat);
  addBox(root, sx(7.2) + 1.15, F2_Y + 0.72, sz(4.0), 0.26, 0.6, 2.55, darkWoodMat);
  addBox(root, sx(7.2) + 0.8, F2_Y + 0.68, sz(4.0) - 0.65, 0.46, 0.16, 0.8, whiteTrimMat);
  addBox(root, sx(7.2) + 0.8, F2_Y + 0.68, sz(4.0) + 0.65, 0.46, 0.16, 0.8, whiteTrimMat);
  addPropCollider(sx(7.2) - 1.35, sx(7.2) + 1.35, sz(4.0) - 1.3, sz(4.0) + 1.3, 2);

  addBox(root, sx(4.5), F2_Y + 1.05, sz(2.2), 2.1, 2.1, 0.7, lightWoodMat);
  addPropCollider(sx(4.5) - 1.12, sx(4.5) + 1.12, sz(2.2) - 0.42, sz(2.2) + 0.42, 2);
  addBox(root, sx(3.9), F2_Y + 0.48, sz(5.5), 1.5, 0.96, 0.9, warmWoodMat);
  addPropCollider(sx(3.9) - 0.82, sx(3.9) + 0.82, sz(5.5) - 0.52, sz(5.5) + 0.52, 2);

  // Rotating Wooden Ceiling Fan above Master Bed
  ceilingFanGroup = new THREE.Group();
  ceilingFanGroup.position.set(sx(7.1), ROOF_Y - 0.42, sz(4.0));
  addBox(ceilingFanGroup, 0, 0.18, 0, 0.14, 0.42, 0.14, chromeMat);
  const hub = new THREE.Mesh(unitCyl, warmWoodMat);
  hub.scale.set(0.36, 0.16, 0.36);
  ceilingFanGroup.add(hub);
  for (let b = 0; b < 5; b++) {
    const bladePivot = new THREE.Group();
    bladePivot.rotation.y = (b / 5) * Math.PI * 2;
    addBox(bladePivot, 0.68, 0, 0, 1.05, 0.05, 0.24, warmWoodMat);
    ceilingFanGroup.add(bladePivot);
  }
  upperCeilingGroup.add(ceilingFanGroup);

  const groundHeightAt = (x: number, z: number, currentY: number): number => {
    if (
      x >= roomBounds.stairMinX - 0.25 &&
      x <= roomBounds.stairMaxX + 0.25 &&
      z >= roomBounds.stairMinZ &&
      z <= roomBounds.stairMaxZ
    ) {
      const t = THREE.MathUtils.clamp(
        (roomBounds.stairMaxX - x) / (roomBounds.stairMaxX - roomBounds.stairMinX),
        0,
        1
      );
      return t * F2_Y;
    }

    if (
      currentY >= F2_THRESH &&
      x >= sx(-5.6) &&
      x <= sx(9.1) &&
      z >= sz(-6.1) &&
      z <= sz(6.1)
    ) {
      return F2_Y;
    }

    return 0;
  };

  const getRoomInfo = (x: number, y: number, z: number): {room: string; floor: 1 | 2} => {
    if (y >= F2_THRESH) {
      if (x < sx(-0.8)) {
        return {room: z < 0 ? 'Teen Bedroom' : 'Nursery & Playroom', floor: 2};
      }
      if (x <= sx(1.2) && z < sz(2.9)) {
        return {room: 'Pink Chevron Hallway', floor: 2};
      }
      if (z < sz(-1.0)) {
        return {room: 'Upstairs Bedroom', floor: 2};
      }
      if (x >= sx(6.0) && z <= sz(1.8)) {
        return {room: 'En-Suite Shower Bath', floor: 2};
      }
      if (x < sx(3.0) && z >= sz(2.8)) {
        return {room: 'Main Bathroom', floor: 2};
      }
      if (x >= roomBounds.stairMinX && x <= roomBounds.stairMaxX + 0.1 && z >= roomBounds.stairMinZ - 0.1 && z <= roomBounds.stairMaxZ + 0.1) {
        return {room: 'Stair Landing', floor: 2};
      }
      return {room: 'Master Bedroom', floor: 2};
    }

    if (x < sx(-5.5)) return {room: 'Garage', floor: 1};
    if (z < sz(-1.5)) {
      return {room: x < sx(-0.8) ? 'Dining Room' : 'Piano & Sitting Room', floor: 1};
    }
    if (z < sz(-0.1) && x < sx(1.1)) return {room: 'Central Hallway', floor: 1};
    if (x > sx(9.0)) return {room: 'Sunroom Conservatory', floor: 1};
    if (x < sx(-0.5)) return {room: 'Kitchen', floor: 1};
    if (x >= roomBounds.stairMinX && x <= roomBounds.stairMaxX + 0.1 && z >= roomBounds.stairMinZ && z <= roomBounds.stairMaxZ) {
      return {room: 'Staircase', floor: 1};
    }
    return {room: 'Living Room', floor: 1};
  };

  const clampCameraPos = (
    camPos: THREE.Vector3,
    _targetPos: THREE.Vector3,
    playerY: number,
    isAerial: boolean
  ) => {
    if (isAerial) {
      return;
    }
    const activeFloorCeil = playerY < F2_THRESH ? F2_Y - 0.35 : ROOF_Y - 0.35;
    camPos.y = Math.min(camPos.y, activeFloorCeil);
    camPos.x = Math.max(sx(-10.1), Math.min(sx(12.1), camPos.x));
    camPos.z = Math.max(sz(-5.7), Math.min(sz(5.7), camPos.z));
  };

  return {
    layoutMode,
    houseLabel,
    root,
    spawnPos: {
      x: roomBounds.spawnX,
      y: 0,
      z: roomBounds.spawnZ,
      headingRad: 0,
    },
    groundHeightAt,
    resolveCollision: (x, z, y, radius) =>
      resolveInteriorColliders(colliders, x, z, y, radius, F2_THRESH),
    isAtExitDoor: (x, y, z) =>
      y < 1.5 && Math.hypot(x - roomBounds.exitX, z - roomBounds.exitZ) <= 2.0,
    getRoomInfo,
    clampCameraPos,
    updateEffects: (dt, elapsed, playerY, isAerial) => {
      ceilingRoofGroup.visible = isAerial ? playerY >= F2_THRESH : true;
      upperCeilingGroup.visible = !isAerial;
      if (ceilingFanGroup) {
        ceilingFanGroup.rotation.y += dt * 3.8;
      }
      if (exitMarkerRing) {
        exitMarkerRing.scale.setScalar(1 + Math.sin(elapsed * 4) * 0.06);
      }
    },
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
    },
  };
}

function resolveInteriorColliders(
  colliders: InteriorColliderBox[],
  x: number,
  z: number,
  y: number,
  radius: number,
  f2Thresh: number
): {x: number; z: number; hit: boolean} {
  let rx = x;
  let rz = z;
  let hit = false;
  const activeFloor: 1 | 2 = y >= f2Thresh ? 2 : 1;

  for (let pass = 0; pass < 2; pass++) {
    for (const box of colliders) {
      if (box.floor !== 'both' && box.floor !== activeFloor) continue;

      const closestX = Math.max(box.minX, Math.min(rx, box.maxX));
      const closestZ = Math.max(box.minZ, Math.min(rz, box.maxZ));
      const distX = rx - closestX;
      const distZ = rz - closestZ;
      const distSq = distX * distX + distZ * distZ;

      if (distSq < radius * radius) {
        hit = true;
        if (distSq > 0.00001) {
          const dist = Math.sqrt(distSq);
          const pen = radius - dist;
          rx += (distX / dist) * pen;
          rz += (distZ / dist) * pen;
        } else {
          const dLeft = Math.abs(rx - box.minX);
          const dRight = Math.abs(box.maxX - rx);
          const dTop = Math.abs(rz - box.minZ);
          const dBottom = Math.abs(box.maxZ - rz);
          const m = Math.min(dLeft, dRight, dTop, dBottom);
          if (m === dLeft) rx = box.minX - radius;
          else if (m === dRight) rx = box.maxX + radius;
          else if (m === dTop) rz = box.minZ - radius;
          else rz = box.maxZ + radius;
        }
      }
    }
  }

  return {x: rx, z: rz, hit};
}
