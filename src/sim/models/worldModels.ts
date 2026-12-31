import * as THREE from 'three';
import { CARRIER_DIMS } from '../types';
import { createCarrierDeckTexture } from '../proceduralTextures';

export interface WorldRefs {
  group: THREE.Group;
  radarSpinner: THREE.Group;
  deckLightsGroup: THREE.Group;
  approachGates: THREE.Group;
  escortShip: THREE.Group;
  cloudGroup: THREE.Group;
  disposables: Array<{ dispose: () => void }>;
}

/**
 * Builds the marine operational environment:
 * - Detailed LHD-class Amphibious Assault Carrier (composite hull, painted deck, island, rotating radar, deck lighting)
 * - Escort DDG destroyer
 * - Volcanic coastal islands framing the horizon naturally
 * - Volumetric-style layered clouds
 * - Optional aerial approach gate hoops aligned with the LHD carrier deck
 */
export function buildWorldModels(maxAnisotropy: number): WorldRefs {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const group = new THREE.Group();

  // ---- 1. LHD AMPHIBIOUS ASSAULT CARRIER ----
  const carrier = new THREE.Group();
  carrier.position.set(CARRIER_DIMS.centerX, 0, CARRIER_DIMS.centerZ);
  group.add(carrier);

  const hullGrayMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x5c6670,
      roughness: 0.62,
      metalness: 0.28,
    })
  );
  const hullDarkMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x2a3138,
      roughness: 0.72,
      metalness: 0.22,
    })
  );
  const redWaterlineMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x6b2824,
      roughness: 0.78,
      metalness: 0.1,
    })
  );
  const deckTex = track(createCarrierDeckTexture(maxAnisotropy));
  const deckMat = track(
    new THREE.MeshStandardMaterial({
      map: deckTex,
      roughness: 0.85,
      metalness: 0.12,
    })
  );

  // Lower hull resting at waterline
  const lowerHull = new THREE.Mesh(
    track(new THREE.BoxGeometry(CARRIER_DIMS.width - 3, 6, CARRIER_DIMS.length - 8)),
    redWaterlineMat
  );
  lowerHull.position.set(0, -1, 0);
  carrier.add(lowerHull);

  // Main armored hull block
  const mainHull = new THREE.Mesh(
    track(new THREE.BoxGeometry(CARRIER_DIMS.width - 1.5, 22, CARRIER_DIMS.length)),
    hullGrayMat
  );
  mainHull.position.set(0, 10.6, 0);
  mainHull.receiveShadow = true;
  mainHull.castShadow = true;
  carrier.add(mainHull);

  // Flight deck top surface (slightly proud at deckHeightY to avoid Z-fighting)
  const deckSlab = new THREE.Mesh(
    track(new THREE.BoxGeometry(CARRIER_DIMS.width, 0.8, CARRIER_DIMS.length)),
    deckMat
  );
  deckSlab.position.set(0, CARRIER_DIMS.deckHeightY - 0.4, 0);
  deckSlab.receiveShadow = true;
  carrier.add(deckSlab);

  // Deck-edge elevators (port & starboard)
  for (const side of [-1, 1]) {
    const elevator = new THREE.Mesh(
      track(new THREE.BoxGeometry(7.2, 1.4, 16)),
      hullDarkMat
    );
    elevator.position.set(side * (CARRIER_DIMS.width * 0.5 + 3.2), CARRIER_DIMS.deckHeightY - 1.2, 48);
    carrier.add(elevator);
  }

  // Island Superstructure (starboard side +X)
  const islandGroup = new THREE.Group();
  islandGroup.position.set(CARRIER_DIMS.width * 0.5 - 5.2, CARRIER_DIMS.deckHeightY, -10);
  carrier.add(islandGroup);

  const islandBase = new THREE.Mesh(track(new THREE.BoxGeometry(7.8, 12.5, 58)), hullGrayMat);
  islandBase.position.set(0, 6.25, 0);
  islandBase.castShadow = true;
  islandBase.receiveShadow = true;
  islandGroup.add(islandBase);

  const islandMid = new THREE.Mesh(track(new THREE.BoxGeometry(6.8, 8.5, 36)), hullGrayMat);
  islandMid.position.set(0.2, 16.5, -2);
  islandMid.castShadow = true;
  islandGroup.add(islandMid);

  // Bridge glass strip (dark reflective windows)
  const bridgeWindowMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x0f1f2b,
      roughness: 0.08,
      metalness: 0.85,
      clearcoat: 1,
    })
  );
  const bridgeWin = new THREE.Mesh(track(new THREE.BoxGeometry(7.1, 2.2, 16)), bridgeWindowMat);
  bridgeWin.position.set(-0.05, 19.2, -10);
  islandGroup.add(bridgeWin);

  // Aft funnels / exhaust stacks
  for (const fz of [-10, 14]) {
    const funnel = new THREE.Mesh(track(new THREE.BoxGeometry(4.5, 7.2, 7.5)), hullDarkMat);
    funnel.position.set(0.8, 22.4, fz);
    funnel.rotation.x = 0.08;
    islandGroup.add(funnel);
  }

  // Integrated radar mast
  const mast = new THREE.Mesh(track(new THREE.CylinderGeometry(0.45, 1.35, 18, 6)), hullDarkMat);
  mast.position.set(0, 29, -8);
  islandGroup.add(mast);

  // Rotating Radar Spinner
  const radarSpinner = new THREE.Group();
  radarSpinner.position.set(0, 38.2, -8);
  const radarBar = new THREE.Mesh(track(new THREE.BoxGeometry(10.5, 1.2, 0.9)), hullGrayMat);
  radarSpinner.add(radarBar);
  islandGroup.add(radarSpinner);

  // Secondary comms whip antennas
  for (const az of [-22, -2, 22]) {
    const whip = new THREE.Mesh(track(new THREE.CylinderGeometry(0.08, 0.14, 14, 6)), hullDarkMat);
    whip.position.set(2.4, 24, az);
    islandGroup.add(whip);
  }

  // Deck perimeter glowing marker lights (brightened at sunset/night)
  const deckLightsGroup = new THREE.Group();
  carrier.add(deckLightsGroup);
  const edgeLightGeo = track(new THREE.SphereGeometry(0.42, 6, 6));
  const amberMat = track(new THREE.MeshBasicMaterial({ color: 0xf59e0b }));
  const whiteMat = track(new THREE.MeshBasicMaterial({ color: 0xf8fafc }));
  const redMat = track(new THREE.MeshBasicMaterial({ color: 0xef4444 }));

  for (let z = -CARRIER_DIMS.length * 0.48; z <= CARRIER_DIMS.length * 0.48; z += 18) {
    const lPort = new THREE.Mesh(edgeLightGeo, amberMat);
    lPort.position.set(-CARRIER_DIMS.width * 0.48, CARRIER_DIMS.deckHeightY + 0.35, z);
    deckLightsGroup.add(lPort);

    const lStbd = new THREE.Mesh(edgeLightGeo, amberMat);
    lStbd.position.set(CARRIER_DIMS.width * 0.48, CARRIER_DIMS.deckHeightY + 0.35, z);
    deckLightsGroup.add(lStbd);
  }

  // Centerline stern optical guide lights
  for (let i = 0; i < 6; i++) {
    const cl = new THREE.Mesh(edgeLightGeo, whiteMat);
    cl.position.set(-2.2, CARRIER_DIMS.deckHeightY + 0.28, CARRIER_DIMS.length * 0.46 - i * 16);
    deckLightsGroup.add(cl);
  }

  // Red mast warning beacon
  const mastBeacon = new THREE.Mesh(track(new THREE.SphereGeometry(0.6, 8, 8)), redMat);
  mastBeacon.position.set(CARRIER_DIMS.width * 0.5 - 5.2, CARRIER_DIMS.deckHeightY + 39.2, -18);
  deckLightsGroup.add(mastBeacon);

  // Subtle wake foam behind carrier
  const wakeGeo = track(new THREE.PlaneGeometry(32, 220));
  wakeGeo.rotateX(-Math.PI / 2);
  const wakeMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xd9edf7,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    })
  );
  const wake = new THREE.Mesh(wakeGeo, wakeMat);
  wake.position.set(0, 0.25, CARRIER_DIMS.length * 0.5 + 105);
  carrier.add(wake);

  // ---- 2. ESCORT DESTROYER ----
  const escortShip = new THREE.Group();
  escortShip.position.set(680, 0, -540);
  const ddgHull = new THREE.Mesh(track(new THREE.BoxGeometry(18, 9, 132)), hullGrayMat);
  ddgHull.position.set(0, 4, 0);
  escortShip.add(ddgHull);
  const ddgSuper = new THREE.Mesh(track(new THREE.BoxGeometry(13, 14, 42)), hullGrayMat);
  ddgSuper.position.set(0, 14, -8);
  escortShip.add(ddgSuper);
  const ddgMast = new THREE.Mesh(track(new THREE.CylinderGeometry(0.5, 2.2, 16, 6)), hullDarkMat);
  ddgMast.position.set(0, 26, -12);
  escortShip.add(ddgMast);
  const ddgWake = new THREE.Mesh(
    track(new THREE.PlaneGeometry(16, 120)).rotateX(-Math.PI / 2),
    wakeMat
  );
  ddgWake.position.set(0, 0.22, 124);
  escortShip.add(ddgWake);
  group.add(escortShip);

  // ---- 3. COASTAL VOLCANIC ARCHIPELAGO (natural horizon landmarks) ----
  const rockMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x475249,
      roughness: 0.94,
      metalness: 0.04,
      flatShading: true,
    })
  );
  const peakMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x5c6469,
      roughness: 0.9,
      metalness: 0.05,
      flatShading: true,
    })
  );

  const islandConfigs = [
    { x: -1950, z: -2600, r: 620, h: 240 },
    { x: -1350, z: -3100, r: 420, h: 160 },
    { x: 2600, z: -3800, r: 780, h: 310 },
    { x: 3250, z: -3200, r: 380, h: 135 },
    { x: -3400, z: 1800, r: 580, h: 210 },
    { x: 4200, z: 2400, r: 690, h: 250 },
    { x: 200, z: -5600, r: 1050, h: 420 },
  ];

  for (const cfg of islandConfigs) {
    const islGroup = new THREE.Group();
    islGroup.position.set(cfg.x, -8, cfg.z);

    const baseGeo = track(new THREE.ConeGeometry(cfg.r, cfg.h, 9, 2));
    const posAttr = baseGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const y = posAttr.getY(i);
      if (y < cfg.h * 0.45) {
        const jx = (Math.sin(i * 12.9898) * 43758.5453) % 1;
        posAttr.setX(i, posAttr.getX(i) * (0.88 + Math.abs(jx) * 0.28));
        posAttr.setZ(i, posAttr.getZ(i) * (0.88 + Math.abs(jx) * 0.28));
      }
    }
    baseGeo.computeVertexNormals();
    const base = new THREE.Mesh(baseGeo, rockMat);
    base.position.y = cfg.h * 0.45;
    islGroup.add(base);

    const ridge = new THREE.Mesh(
      track(new THREE.ConeGeometry(cfg.r * 0.48, cfg.h * 0.85, 7)),
      peakMat
    );
    ridge.position.set(cfg.r * 0.22, cfg.h * 0.42, cfg.r * 0.14);
    islGroup.add(ridge);

    group.add(islGroup);
  }

  // ---- 4. LAYERED CUMULUS CLOUDS (InstancedMesh puffs for high perf) ----
  const cloudGroup = new THREE.Group();
  const puffGeo = track(new THREE.IcosahedronGeometry(1, 1));
  const puffMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xeef4f9,
      roughness: 0.96,
      metalness: 0,
      flatShading: false,
      transparent: true,
      opacity: 0.84,
    })
  );
  const puffCount = 220;
  const cloudInst = new THREE.InstancedMesh(puffGeo, puffMat, puffCount);
  cloudInst.frustumCulled = false;

  const dummy = new THREE.Object3D();
  let idx = 0;
  for (let c = 0; c < 36; c++) {
    const cx = (Math.sin(c * 43.13) * 0.5) * 14000;
    const cz = (Math.cos(c * 29.71) * 0.5) * 14000;
    const cy = 620 + (c % 5) * 165;
    const puffs = 5 + (c % 3);
    for (let p = 0; p < puffs && idx < puffCount; p++) {
      const ang = (p / puffs) * Math.PI * 2;
      const dist = 80 + (p % 3) * 95;
      dummy.position.set(
        cx + Math.cos(ang) * dist,
        cy + (p % 2) * 28,
        cz + Math.sin(ang) * dist
      );
      dummy.scale.set(
        130 + ((c + p) % 4) * 55,
        42 + ((c * 3 + p) % 3) * 16,
        110 + ((c + p * 2) % 4) * 45
      );
      dummy.updateMatrix();
      cloudInst.setMatrixAt(idx++, dummy.matrix);
    }
  }
  cloudInst.count = idx;
  cloudInst.instanceMatrix.needsUpdate = true;
  cloudInst.computeBoundingSphere();
  cloudGroup.add(cloudInst);
  group.add(cloudGroup);

  // ---- 5. APPROACH GUIDANCE HOOPS (Subtle cyan tactical gates aft of carrier) ----
  const approachGates = new THREE.Group();
  const gateMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  const gateGeo = track(new THREE.RingGeometry(24, 26.2, 4));
  gateGeo.rotateZ(Math.PI / 4);
  for (let i = 1; i <= 4; i++) {
    const gate = new THREE.Mesh(gateGeo, gateMat);
    gate.position.set(0, CARRIER_DIMS.deckHeightY + i * 26, 220 + i * 280);
    approachGates.add(gate);
  }
  group.add(approachGates);

  return {
    group,
    radarSpinner,
    deckLightsGroup,
    approachGates,
    escortShip,
    cloudGroup,
    disposables,
  };
}
