import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import type {VehiclePreset} from '../types/driving';

export interface HeroCarRig {
  root: THREE.Group;
  chassisGroup: THREE.Group;
  frontLeftSteer: THREE.Group;
  frontRightSteer: THREE.Group;
  wheelSpins: THREE.Group[];
  bodyPaintMat: THREE.MeshPhysicalMaterial;
  caliperMat: THREE.MeshStandardMaterial;
  tailLightMat: THREE.MeshStandardMaterial;
  headlightLeft: THREE.SpotLight;
  headlightRight: THREE.SpotLight;
  interactRing: THREE.Mesh;
  nitroJetsGroup: THREE.Group;
  dispose: () => void;
}

export interface PlayerCharacterRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  ragdollPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  rightElbowPivot: THREE.Group;
  rightHandMount: THREE.Group;
  leftArmPivot: THREE.Group;
  leftElbowPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  dispose: () => void;
}

const TARGET_PLAYER_HEIGHT_M = 2.05; // Standard 3D player hitbox (~1.44m x 2.05m x 1.23m)

/**
 * Dedicated 3D Player Character Rig loaded from `/models/player.glb`,
 * normalized to regular 2.05m player hitbox with bottom-center pivot y = 0.
 * Forward faces -Z. Arms are split into shoulder -> upper arm -> elbow -> forearm + hand.
 */
export function createPlayerCharacterRig(
  contactShadowMap: THREE.Texture
): PlayerCharacterRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // Center-of-mass pivot at torso height (1.0m) so ragdoll tumbles rotate cleanly without sinking
  const ragdollPivot = new THREE.Group();
  ragdollPivot.position.set(0, 1.0, 0);
  bodyGroup.add(ragdollPivot);

  const bodyInner = new THREE.Group();
  bodyInner.position.set(0, -1.0, 0);
  ragdollPivot.add(bodyInner);

  // Articulated right & left arm shoulder -> elbow -> forearm + hand pivots
  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.62, 0.92, -0.26);
  const rightElbowPivot = new THREE.Group();
  rightElbowPivot.position.set(0, -0.24, 0);
  rightArmPivot.add(rightElbowPivot);
  const rightHandMount = new THREE.Group();
  rightHandMount.position.set(0, -0.26, -0.05);
  rightElbowPivot.add(rightHandMount);
  bodyInner.add(rightArmPivot);

  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.62, 0.92, -0.26);
  const leftElbowPivot = new THREE.Group();
  leftElbowPivot.position.set(0, -0.24, 0);
  leftArmPivot.add(leftElbowPivot);
  bodyInner.add(leftArmPivot);

  // Articulated hip pivots for legs + feet
  const leftLegPivot = new THREE.Group();
  leftLegPivot.position.set(-0.2, 0.48, 0.04);
  const rightLegPivot = new THREE.Group();
  rightLegPivot.position.set(0.2, 0.48, 0.04);
  bodyInner.add(leftLegPivot, rightLegPivot);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const loadedGeos: THREE.BufferGeometry[] = [];
  const loadedMats: THREE.Material[] = [];
  let isDisposed = false;

  // Ground contact shadow matching player footprint
  const shadowGeo = new THREE.PlaneGeometry(1.75, 1.75);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowMap,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });
  geometries.push(shadowGeo);
  materials.push(shadowMat);
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.set(0, 0.025, 0);
  root.add(contactShadow);

  // Brief stand-in capsule while /models/player.glb loads
  const tempMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    emissive: 0xea580c,
    emissiveIntensity: 0.35,
    roughness: 0.45,
  });
  const tempGeo = new THREE.CapsuleGeometry(0.42, 1.0, 4, 10);
  materials.push(tempMat);
  geometries.push(tempGeo);
  const tempMesh = new THREE.Mesh(tempGeo, tempMat);
  tempMesh.position.y = 1.02;
  tempMesh.castShadow = true;
  bodyInner.add(tempMesh);

  const gltfLoader = new GLTFLoader();
  gltfLoader.load(
    '/models/player.glb',
    (gltf) => {
      const model = gltf.scene;
      if (isDisposed) {
        model.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry?.dispose();
            const mats = Array.isArray(obj.material)
              ? obj.material
              : [obj.material];
            mats.forEach((m) => m?.dispose());
          }
        });
        return;
      }

      model.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(model);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      const scale =
        size.y > 0.001 ? TARGET_PLAYER_HEIGHT_M / size.y : 1.0;

      const normalizedPivot = new THREE.Group();
      model.position.set(-center.x, -box.min.y, -center.z);
      normalizedPivot.add(model);
      normalizedPivot.scale.setScalar(scale);

      model.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
          if (obj.geometry) loadedGeos.push(obj.geometry);
          const mats = Array.isArray(obj.material)
            ? obj.material
            : [obj.material];
          for (const mat of mats) {
            if (!mat) continue;
            loadedMats.push(mat);
            if (mat instanceof THREE.MeshStandardMaterial) {
              mat.side = THREE.DoubleSide;
              if (mat.map) {
                mat.map.magFilter = THREE.NearestFilter;
                mat.map.needsUpdate = true;
              }
              mat.roughness = Math.min(0.85, mat.roughness ?? 0.65);
            }
          }
        }
      });

      bodyInner.remove(tempMesh);
      bodyInner.add(normalizedPivot);
      bodyInner.updateMatrixWorld(true);

      const worldPtToBodyInner = (localVec: THREE.Vector3, node: THREE.Object3D) => {
        const wp = node.localToWorld(localVec.clone());
        return bodyInner.worldToLocal(wp);
      };

      const rigArmWithElbow = (
        armNodeName: string,
        armFallbackMesh: string,
        handNodeName: string,
        handFallbackMesh: string,
        shoulderPivot: THREE.Group,
        elbowPivot: THREE.Group,
        handMount?: THREE.Group
      ) => {
        const armNode =
          model.getObjectByName(armNodeName) ?? model.getObjectByName(armFallbackMesh);
        const handNode =
          model.getObjectByName(handNodeName) ?? model.getObjectByName(handFallbackMesh);
        if (!armNode || !handNode) return;

        // Exact anatomical shoulder joint sits at local (0, 0, 0) of cube_17 / cube_20
        const shoulderLocal = worldPtToBodyInner(new THREE.Vector3(0, 0, 0), armNode);
        const handBox = new THREE.Box3().setFromObject(handNode);
        const handWorldCenter = handBox.getCenter(new THREE.Vector3());

        const savedArmRot = shoulderPivot.rotation.clone();
        const savedElbowRot = elbowPivot.rotation.clone();
        shoulderPivot.rotation.set(0, 0, 0);
        shoulderPivot.position.copy(shoulderLocal);
        shoulderPivot.updateMatrixWorld(true);

        // Attach armNode to shoulderPivot preserving exact rest pose
        shoulderPivot.attach(armNode);

        // Split the single arm mesh into upper arm (54%) + forearm (50%) hinged at elbow (y = -0.19)
        const armMesh = armNode.children.find(
          (c): c is THREE.Mesh => c instanceof THREE.Mesh
        );
        if (armMesh) {
          const forearmMesh = armMesh.clone();
          armMesh.scale.y = 0.54;
          forearmMesh.scale.y = 0.52;
          forearmMesh.castShadow = true;
          forearmMesh.receiveShadow = true;

          // Position elbowPivot in armNode's unscaled local frame at (0, -0.19, 0)
          armNode.add(elbowPivot);
          elbowPivot.rotation.set(0, 0, 0);
          elbowPivot.position.set(0, -0.19, 0);
          elbowPivot.scale.set(1, 1, 1);

          forearmMesh.position.set(0, 0, 0);
          elbowPivot.add(forearmMesh);

          elbowPivot.updateMatrixWorld(true);
          elbowPivot.attach(handNode);
        } else {
          shoulderPivot.attach(handNode);
        }

        if (handMount) {
          elbowPivot.updateMatrixWorld(true);
          const handInElbow = elbowPivot.worldToLocal(handWorldCenter.clone());
          handMount.position.copy(handInElbow);
          handMount.rotation.set(0, 0, 0);
        }

        shoulderPivot.rotation.copy(savedArmRot);
        elbowPivot.rotation.copy(savedElbowRot);
      };

      // Rig BOTH Right Arm (with weapon hand mount) & Left Arm
      rigArmWithElbow(
        'cube_20',
        'Object_44',
        'cube_19',
        'Object_42',
        rightArmPivot,
        rightElbowPivot,
        rightHandMount
      );
      rigArmWithElbow(
        'cube_17',
        'Object_38',
        'cube_18',
        'Object_40',
        leftArmPivot,
        leftElbowPivot
      );

      // Rig BOTH Legs + Feet at exact hip sockets
      const rigLeg = (
        legName: string,
        legFallback: string,
        footName: string,
        footFallback: string,
        hipLocalX: number,
        hipPivot: THREE.Group
      ) => {
        const legNode =
          model.getObjectByName(legName) ?? model.getObjectByName(legFallback);
        const footNode =
          model.getObjectByName(footName) ?? model.getObjectByName(footFallback);
        if (!legNode) return;
        const hipInBody = worldPtToBodyInner(
          new THREE.Vector3(hipLocalX, 0.156, 0),
          legNode
        );
        hipPivot.rotation.set(0, 0, 0);
        hipPivot.position.copy(hipInBody);
        hipPivot.updateMatrixWorld(true);
        hipPivot.attach(legNode);
        if (footNode) {
          hipPivot.attach(footNode);
        }
      };

      rigLeg('cube_16', 'Object_36', 'cube_21', 'Object_46', -0.156, leftLegPivot);
      rigLeg('cube_15', 'Object_34', 'cube_22', 'Object_48', 0.156, rightLegPivot);
    },
    undefined,
    (err) => {
      console.warn('Could not load /models/player.glb:', err);
    }
  );

  return {
    root,
    bodyGroup,
    ragdollPivot,
    rightArmPivot,
    rightElbowPivot,
    rightHandMount,
    leftArmPivot,
    leftElbowPivot,
    leftLegPivot,
    rightLegPivot,
    dispose: () => {
      isDisposed = true;
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      loadedGeos.forEach((g) => g.dispose());
      loadedMats.forEach((m) => {
        if ('map' in m && m.map instanceof THREE.Texture) {
          m.map.dispose();
        }
        m.dispose();
      });
    },
  };
}

/**
 * Builds a composite 11-part procedural 3D Sports Coupe (`THREE.Group`).
 * Bottom-center pivot at y = 0 (tire contact patch). Forward is -Z.
 */
export function createHeroCarRig(
  preset: VehiclePreset,
  contactShadowMap: THREE.Texture,
  isSoftwareGl: boolean
): HeroCarRig {
  const root = new THREE.Group();
  const chassisGroup = new THREE.Group();
  root.add(chassisGroup);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const bodyPaintMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(preset.paintHex),
    metalness: 0.68,
    roughness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b1320,
    metalness: 0.15,
    roughness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.72,
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x161920,
    metalness: 0.18,
    roughness: 0.62,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.94,
    roughness: 0.14,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x141619,
    metalness: 0.05,
    roughness: 0.86,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    metalness: 0.88,
    roughness: 0.22,
  });
  const caliperMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(preset.caliperHex),
    metalness: 0.4,
    roughness: 0.35,
  });
  const headLightMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xe0f2fe,
    emissiveIntensity: 2.2,
    roughness: 0.15,
  });
  const tailLightMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0xef4444,
    emissiveIntensity: 1.2,
    roughness: 0.2,
  });

  materials.push(
    bodyPaintMat,
    glassMat,
    carbonMat,
    chromeMat,
    tireMat,
    rimMat,
    caliperMat,
    headLightMat,
    tailLightMat
  );

  // 1. Primary Silhouette: Sculpted Extruded Body Shell
  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(-2.15, 0.34);
  bodyShape.lineTo(-2.18, 0.56);
  bodyShape.quadraticCurveTo(-1.85, 0.74, -1.05, 0.8);
  bodyShape.lineTo(-0.42, 1.18);
  bodyShape.quadraticCurveTo(0.2, 1.24, 0.82, 1.15);
  bodyShape.lineTo(1.78, 0.9);
  bodyShape.lineTo(2.14, 0.86);
  bodyShape.lineTo(2.16, 0.38);
  bodyShape.lineTo(1.62, 0.34);
  bodyShape.lineTo(-1.62, 0.34);
  bodyShape.closePath();

  const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
    depth: 1.72,
    bevelEnabled: true,
    bevelThickness: 0.09,
    bevelSize: 0.06,
    bevelSegments: 3,
    curveSegments: 12,
  });
  bodyGeo.translate(0, 0, -0.86);
  bodyGeo.rotateY(-Math.PI / 2);
  geometries.push(bodyGeo);

  const bodyMesh = new THREE.Mesh(bodyGeo, bodyPaintMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  chassisGroup.add(bodyMesh);

  // 2. Flared Front & Rear Fender Haunches
  const haunchGeo = new THREE.BoxGeometry(0.16, 0.32, 3.76);
  geometries.push(haunchGeo);
  for (const sx of [-0.9, 0.9]) {
    const haunch = new THREE.Mesh(haunchGeo, bodyPaintMat);
    haunch.position.set(sx, 0.54, 0);
    haunch.castShadow = true;
    chassisGroup.add(haunch);
  }

  // 3. Panoramic Tinted Cockpit Canopy
  const cabinShape = new THREE.Shape();
  cabinShape.moveTo(-0.98, 0.79);
  cabinShape.lineTo(-0.38, 1.21);
  cabinShape.quadraticCurveTo(0.22, 1.28, 0.84, 1.16);
  cabinShape.lineTo(1.48, 0.89);
  cabinShape.lineTo(-0.98, 0.79);

  const cabinGeo = new THREE.ExtrudeGeometry(cabinShape, {
    depth: 1.38,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  cabinGeo.translate(0, 0, -0.69);
  cabinGeo.rotateY(-Math.PI / 2);
  geometries.push(cabinGeo);

  const cabinMesh = new THREE.Mesh(cabinGeo, glassMat);
  chassisGroup.add(cabinMesh);

  // 4. Carbon Front Splitter & Side Skirts
  const splitterGeo = new THREE.BoxGeometry(1.94, 0.07, 0.42);
  geometries.push(splitterGeo);
  const splitter = new THREE.Mesh(splitterGeo, carbonMat);
  splitter.position.set(0, 0.27, -2.06);
  splitter.castShadow = true;
  chassisGroup.add(splitter);

  const skirtGeo = new THREE.BoxGeometry(1.96, 0.09, 2.25);
  geometries.push(skirtGeo);
  const skirts = new THREE.Mesh(skirtGeo, carbonMat);
  skirts.position.set(0, 0.28, 0);
  chassisGroup.add(skirts);

  // 5. Rear Diffuser & Twin Exhaust Tips
  const diffuserGeo = new THREE.BoxGeometry(1.86, 0.18, 0.34);
  geometries.push(diffuserGeo);
  const diffuser = new THREE.Mesh(diffuserGeo, carbonMat);
  diffuser.position.set(0, 0.32, 2.04);
  chassisGroup.add(diffuser);

  const exhaustPts = [
    new THREE.Vector2(0.045, 0),
    new THREE.Vector2(0.055, 0.12),
    new THREE.Vector2(0.065, 0.16),
    new THREE.Vector2(0.048, 0.16),
  ];
  const exhaustGeo = new THREE.LatheGeometry(exhaustPts, 16);
  exhaustGeo.rotateX(Math.PI / 2);
  geometries.push(exhaustGeo);
  for (const ex of [-0.55, -0.4, 0.4, 0.55]) {
    const tip = new THREE.Mesh(exhaustGeo, chromeMat);
    tip.position.set(ex, 0.31, 2.12);
    chassisGroup.add(tip);
  }

  // Nitro Thruster Jet Flames (Fires on Shift Free Nitro Boost)
  const nitroJetsGroup = new THREE.Group();
  nitroJetsGroup.visible = false;
  const flameOuterGeo = new THREE.ConeGeometry(0.085, 0.75, 12);
  flameOuterGeo.rotateX(-Math.PI / 2);
  const flameInnerGeo = new THREE.ConeGeometry(0.048, 0.48, 12);
  flameInnerGeo.rotateX(-Math.PI / 2);
  geometries.push(flameOuterGeo, flameInnerGeo);

  const flameOuterMat = new THREE.MeshBasicMaterial({
    color: 0x06b6d4, // Cyan blue nitro flame
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
  });
  const flameInnerMat = new THREE.MeshBasicMaterial({
    color: 0xffffff, // Hot white core
    transparent: true,
    opacity: 0.98,
    depthWrite: false,
  });
  materials.push(flameOuterMat, flameInnerMat);

  for (const ex of [-0.55, -0.4, 0.4, 0.55]) {
    const fOut = new THREE.Mesh(flameOuterGeo, flameOuterMat);
    fOut.position.set(ex, 0.31, 2.5);
    const fIn = new THREE.Mesh(flameInnerGeo, flameInnerMat);
    fIn.position.set(ex, 0.31, 2.36);
    nitroJetsGroup.add(fOut, fIn);
  }
  chassisGroup.add(nitroJetsGroup);

  // 6. GT Rear Wing Spoiler + Uprights
  const wingBladeGeo = new THREE.BoxGeometry(1.88, 0.05, 0.28);
  const wingPylonGeo = new THREE.BoxGeometry(0.05, 0.24, 0.18);
  const wingEndGeo = new THREE.BoxGeometry(0.04, 0.16, 0.34);
  geometries.push(wingBladeGeo, wingPylonGeo, wingEndGeo);

  const wingBlade = new THREE.Mesh(wingBladeGeo, carbonMat);
  wingBlade.position.set(0, 1.13, 1.98);
  wingBlade.rotation.x = 0.12;
  wingBlade.castShadow = true;
  chassisGroup.add(wingBlade);

  for (const px of [-0.48, 0.48]) {
    const pylon = new THREE.Mesh(wingPylonGeo, carbonMat);
    pylon.position.set(px, 0.99, 1.95);
    chassisGroup.add(pylon);
  }
  for (const ex of [-0.95, 0.95]) {
    const endplate = new THREE.Mesh(wingEndGeo, bodyPaintMat);
    endplate.position.set(ex, 1.13, 1.98);
    chassisGroup.add(endplate);
  }

  // 7. Side Mirrors
  const mirrorGeo = new THREE.BoxGeometry(0.18, 0.09, 0.14);
  geometries.push(mirrorGeo);
  for (const mx of [-0.96, 0.96]) {
    const mirror = new THREE.Mesh(mirrorGeo, bodyPaintMat);
    mirror.position.set(mx, 0.9, -0.45);
    chassisGroup.add(mirror);
  }

  // 8. LED Headlight Blades & Dynamic SpotLights
  const headBladeGeo = new THREE.BoxGeometry(0.36, 0.07, 0.12);
  geometries.push(headBladeGeo);
  for (const hx of [-0.66, 0.66]) {
    const blade = new THREE.Mesh(headBladeGeo, headLightMat);
    blade.position.set(hx, 0.58, -2.14);
    chassisGroup.add(blade);
  }

  const headlightLeft = new THREE.SpotLight(0xe0f2fe, 0, 65, Math.PI / 5, 0.45, 1.5);
  const headlightRight = new THREE.SpotLight(0xe0f2fe, 0, 65, Math.PI / 5, 0.45, 1.5);
  headlightLeft.position.set(-0.66, 0.62, -2.1);
  headlightRight.position.set(0.66, 0.62, -2.1);
  headlightLeft.target.position.set(-0.8, 0.1, -24);
  headlightRight.target.position.set(0.8, 0.1, -24);
  if (!isSoftwareGl) {
    chassisGroup.add(headlightLeft, headlightLeft.target);
    chassisGroup.add(headlightRight, headlightRight.target);
  }

  // 9. Rear Full-Width LED Taillight Bar
  const tailGeo = new THREE.BoxGeometry(1.68, 0.07, 0.08);
  geometries.push(tailGeo);
  const tailBar = new THREE.Mesh(tailGeo, tailLightMat);
  tailBar.position.set(0, 0.72, 2.15);
  chassisGroup.add(tailBar);

  // 10. 4 Multi-Part Wheel Assemblies
  const tireGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.27, 24);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.28, 18);
  rimGeo.rotateZ(Math.PI / 2);
  const spokeGeo = new THREE.BoxGeometry(0.29, 0.42, 0.045);
  const hubGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.3, 12);
  hubGeo.rotateZ(Math.PI / 2);
  const caliperGeo = new THREE.BoxGeometry(0.16, 0.14, 0.12);
  geometries.push(tireGeo, rimGeo, spokeGeo, hubGeo, caliperGeo);

  const buildWheel = (isRight: boolean) => {
    const steerGroup = new THREE.Group();
    const spinGroup = new THREE.Group();
    steerGroup.add(spinGroup);

    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    spinGroup.add(tire);

    const rim = new THREE.Mesh(rimGeo, rimMat);
    spinGroup.add(rim);

    for (let s = 0; s < 5; s++) {
      const spoke = new THREE.Mesh(spokeGeo, chromeMat);
      spoke.rotation.x = (s * Math.PI) / 5;
      spinGroup.add(spoke);
    }

    const hub = new THREE.Mesh(hubGeo, caliperMat);
    spinGroup.add(hub);

    const caliper = new THREE.Mesh(caliperGeo, caliperMat);
    caliper.position.set(isRight ? -0.06 : 0.06, 0.05, 0.15);
    steerGroup.add(caliper);

    return {steerGroup, spinGroup};
  };

  const fl = buildWheel(false);
  fl.steerGroup.position.set(-0.92, 0.35, -1.36);
  const fr = buildWheel(true);
  fr.steerGroup.position.set(0.92, 0.35, -1.36);
  const rl = buildWheel(false);
  rl.steerGroup.position.set(-0.94, 0.35, 1.34);
  const rr = buildWheel(true);
  rr.steerGroup.position.set(0.94, 0.35, 1.34);

  root.add(fl.steerGroup, fr.steerGroup, rl.steerGroup, rr.steerGroup);

  // 11. Contact Shadow Grounding Plane directly underneath
  const shadowGeo = new THREE.PlaneGeometry(3.2, 5.4);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowMap,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
  });
  geometries.push(shadowGeo);
  materials.push(shadowMat);
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.set(0, 0.025, 0);
  root.add(contactShadow);

  // 12. Subtle Door Entry Highlight Ring (only visible on foot near parked car)
  const interactGeo = new THREE.RingGeometry(0.9, 1.15, 28);
  interactGeo.rotateX(-Math.PI / 2);
  const interactMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  geometries.push(interactGeo);
  materials.push(interactMat);
  const interactRing = new THREE.Mesh(interactGeo, interactMat);
  interactRing.position.set(-1.65, 0.04, -0.1);
  interactRing.visible = false;
  root.add(interactRing);

  return {
    root,
    chassisGroup,
    frontLeftSteer: fl.steerGroup,
    frontRightSteer: fr.steerGroup,
    wheelSpins: [fl.spinGroup, fr.spinGroup, rl.spinGroup, rr.spinGroup],
    bodyPaintMat,
    caliperMat,
    tailLightMat,
    headlightLeft,
    headlightRight,
    interactRing,
    nitroJetsGroup,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
