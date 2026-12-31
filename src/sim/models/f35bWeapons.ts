import * as THREE from 'three';

type TrackFn = <T extends { dispose: () => void }>(item: T) => T;

export interface WeaponMaterialSet {
  missileWhiteMat: THREE.MeshStandardMaterial;
  oliveBombMat: THREE.MeshStandardMaterial;
  darkGunmetalMat: THREE.MeshStandardMaterial;
  radomeGrayMat: THREE.MeshStandardMaterial;
  railMat: THREE.MeshStandardMaterial;
  finEdgeMat: THREE.MeshStandardMaterial;
  seekerGlassMat: THREE.MeshPhysicalMaterial;
  yellowBandMat: THREE.MeshStandardMaterial;
  brownBandMat: THREE.MeshStandardMaterial;
  boreMat: THREE.MeshStandardMaterial;
  bayLinerMat: THREE.MeshStandardMaterial;
  bayRecessMat: THREE.MeshStandardMaterial;
}

export function createWeaponMaterialSet(track: TrackFn): WeaponMaterialSet {
  return {
    missileWhiteMat: track(
      new THREE.MeshStandardMaterial({
        color: 0xd6dde3,
        roughness: 0.34,
        metalness: 0.24,
      })
    ),
    oliveBombMat: track(
      new THREE.MeshStandardMaterial({
        color: 0x4b543f,
        roughness: 0.72,
        metalness: 0.16,
      })
    ),
    darkGunmetalMat: track(
      new THREE.MeshStandardMaterial({
        color: 0x2a3037,
        roughness: 0.42,
        metalness: 0.78,
      })
    ),
    radomeGrayMat: track(
      new THREE.MeshStandardMaterial({
        color: 0x3b424a,
        roughness: 0.48,
        metalness: 0.18,
      })
    ),
    railMat: track(
      new THREE.MeshStandardMaterial({
        color: 0x272c32,
        roughness: 0.56,
        metalness: 0.62,
      })
    ),
    finEdgeMat: track(
      new THREE.MeshStandardMaterial({
        color: 0x313942,
        roughness: 0.46,
        metalness: 0.68,
      })
    ),
    seekerGlassMat: track(
      new THREE.MeshPhysicalMaterial({
        color: 0x161a20,
        roughness: 0.08,
        metalness: 0.32,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        ior: 1.62,
      })
    ),
    yellowBandMat: track(
      new THREE.MeshStandardMaterial({
        color: 0xeab308,
        roughness: 0.55,
        metalness: 0.08,
      })
    ),
    brownBandMat: track(
      new THREE.MeshStandardMaterial({
        color: 0x854d27,
        roughness: 0.58,
        metalness: 0.08,
      })
    ),
    boreMat: track(
      new THREE.MeshStandardMaterial({
        color: 0x090b0e,
        roughness: 0.94,
        metalness: 0.08,
      })
    ),
    bayLinerMat: track(
      new THREE.MeshStandardMaterial({
        color: 0xc2cbd4,
        roughness: 0.52,
        metalness: 0.25,
      })
    ),
    bayRecessMat: track(
      new THREE.MeshStandardMaterial({
        color: 0x161c22,
        roughness: 0.85,
        metalness: 0.2,
      })
    ),
  };
}

/**
 * Helper to create a swept trapezoidal fin lying in XY plane, extruded lightly along Z.
 * Oriented so tip faces -Z when rotated into missile longitudinal axis.
 */
function createSweptFinGeometry(
  rootLen: number,
  tipLen: number,
  span: number,
  sweepBack: number,
  thickness: number,
  track: TrackFn
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  // X = span outward, Y = axial (+Y forward toward nose, -Y aft toward tail)
  shape.moveTo(0, rootLen * 0.5);
  shape.lineTo(span, rootLen * 0.5 - sweepBack);
  shape.lineTo(span, rootLen * 0.5 - sweepBack - tipLen);
  shape.lineTo(0, -rootLen * 0.5);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: thickness * 0.25,
    bevelSize: thickness * 0.25,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -thickness * 0.5);
  // Rotate so axial +Y points along -Z (forward nose), span stays +X, thickness along Y
  geo.rotateX(-Math.PI / 2);
  return track(geo);
}

/**
 * Composite LAU-128 wingtip launch rail designed to sit flush along the F-35B wingtip
 * edge (maxX = ±5.35m, y = 0.050m, chord z = 1.56..3.15m).
 * Remains mounted even after the AIM-9X Sidewinder fires.
 */
export function createWingtipRail(
  side: -1 | 1,
  mats: WeaponMaterialSet,
  track: TrackFn
): THREE.Group {
  const group = new THREE.Group();
  group.name = side < 0 ? 'WingtipRail_Left' : 'WingtipRail_Right';

  // Inner fairing collar gripping the exact wingtip edge (overlaps ±5.35 slightly for zero gap)
  const collarProfile = new THREE.Shape();
  collarProfile.moveTo(-0.84, 0.0); // forward tip
  collarProfile.lineTo(0.84, 0.0); // aft tip
  collarProfile.lineTo(0.76, 0.125); // upper aft chamfer
  collarProfile.lineTo(-0.68, 0.125); // upper forward chamfer
  collarProfile.closePath();

  const collarGeo = track(
    new THREE.ExtrudeGeometry(collarProfile, {
      depth: 0.072,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.008,
      bevelSegments: 1,
    })
  );
  collarGeo.rotateY(Math.PI / 2);
  collarGeo.translate(-0.036, -0.062, 0);
  const collarMesh = new THREE.Mesh(collarGeo, mats.radomeGrayMat);
  collarMesh.position.set(side * -0.025, 0, 0.02);
  collarMesh.castShadow = true;
  collarMesh.receiveShadow = true;
  group.add(collarMesh);

  // Main machined launch rail beam extending cleanly forward/aft
  const railGeo = track(new THREE.BoxGeometry(0.062, 0.076, 1.98));
  const railMesh = new THREE.Mesh(railGeo, mats.railMat);
  railMesh.position.set(side * 0.032, 0, -0.08);
  railMesh.castShadow = true;
  railMesh.receiveShadow = true;
  group.add(railMesh);

  // Tapered aerodynamic forward & aft rail caps
  const fwdCapGeo = track(new THREE.ConeGeometry(0.044, 0.18, 6));
  fwdCapGeo.rotateX(-Math.PI / 2);
  fwdCapGeo.scale(0.82, 0.92, 1);
  const fwdCap = new THREE.Mesh(fwdCapGeo, mats.darkGunmetalMat);
  fwdCap.position.set(side * 0.032, 0, -1.16);
  group.add(fwdCap);

  const aftCap = new THREE.Mesh(fwdCapGeo, mats.darkGunmetalMat);
  aftCap.rotation.y = Math.PI;
  aftCap.position.set(side * 0.032, 0, 1.0);
  group.add(aftCap);

  // Twin outboard hanger shoes where the AIM-9X attaches
  const lugGeo = track(new THREE.BoxGeometry(0.056, 0.04, 0.12));
  for (const lz of [-0.62, 0.44]) {
    const lug = new THREE.Mesh(lugGeo, mats.darkGunmetalMat);
    lug.position.set(side * 0.072, 0, lz);
    group.add(lug);
  }

  return group;
}

/**
 * Composite AIM-9X Sidewinder short-range IR air-to-air missile (Station 1 / 11).
 * Faces -Z; length ~2.46m; diameter ~0.126m (slightly scaled up ~12% for crisp 3D read).
 */
export function createAim9xMissile(mats: WeaponMaterialSet, track: TrackFn): THREE.Group {
  const group = new THREE.Group();
  group.name = 'AIM9X_Sidewinder';

  const r = 0.064;
  const bodyLen = 2.18;

  // 1. Main missile fuselage
  const bodyGeo = track(new THREE.CylinderGeometry(r, r, bodyLen, 16));
  bodyGeo.rotateX(Math.PI / 2);
  const body = new THREE.Mesh(bodyGeo, mats.missileWhiteMat);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // 2. Gunmetal seeker neck collar (tapers smoothly forward into IR dome)
  const neckGeo = track(new THREE.CylinderGeometry(r * 1.01, r * 0.94, 0.18, 16));
  neckGeo.rotateX(Math.PI / 2);
  const neck = new THREE.Mesh(neckGeo, mats.darkGunmetalMat);
  neck.position.z = -bodyLen * 0.5 - 0.08;
  group.add(neck);

  // 3. Smoked optical IR seeker dome
  const domeGeo = track(new THREE.SphereGeometry(r * 0.92, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55));
  domeGeo.rotateX(-Math.PI / 2);
  domeGeo.scale(1, 1, 1.32);
  const dome = new THREE.Mesh(domeGeo, mats.seekerGlassMat);
  dome.position.z = -bodyLen * 0.5 - 0.165;
  group.add(dome);

  // 4. Tactical yellow (HE warhead) & brown (rocket motor) identification bands
  const bandGeo = track(new THREE.CylinderGeometry(r + 0.0025, r + 0.0025, 0.065, 16));
  bandGeo.rotateX(Math.PI / 2);
  const yellowBand = new THREE.Mesh(bandGeo, mats.yellowBandMat);
  yellowBand.position.z = -0.68;
  group.add(yellowBand);

  const brownBand = new THREE.Mesh(bandGeo, mats.brownBandMat);
  brownBand.position.z = 0.08;
  group.add(brownBand);

  // 5. Four small forward guidance canards (cruciform X)
  const canardGeo = createSweptFinGeometry(0.18, 0.08, 0.088, 0.09, 0.011, track);
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(canardGeo, mats.finEdgeMat);
    fin.position.z = -bodyLen * 0.5 + 0.16;
    fin.rotation.z = Math.PI / 4 + i * (Math.PI / 2);
    group.add(fin);
  }

  // 6. Four cropped delta rear tail fins (AIM-9X signature low-drag silhouette)
  const tailFinGeo = createSweptFinGeometry(0.32, 0.18, 0.125, 0.14, 0.013, track);
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(tailFinGeo, mats.finEdgeMat);
    fin.position.z = bodyLen * 0.5 - 0.2;
    fin.rotation.z = Math.PI / 4 + i * (Math.PI / 2);
    group.add(fin);
  }

  // 7. Aft exhaust nozzle ring & bore
  const nozzleGeo = track(new THREE.CylinderGeometry(r * 0.82, r * 0.96, 0.11, 14));
  nozzleGeo.rotateX(Math.PI / 2);
  const nozzle = new THREE.Mesh(nozzleGeo, mats.darkGunmetalMat);
  nozzle.position.z = bodyLen * 0.5 + 0.05;
  group.add(nozzle);

  const boreGeo = track(new THREE.CircleGeometry(r * 0.62, 12));
  const bore = new THREE.Mesh(boreGeo, mats.boreMat);
  bore.position.z = bodyLen * 0.5 + 0.107;
  group.add(bore);

  return group;
}

/**
 * Composite AIM-120D AMRAAM BVR missile (Internal Bay Stations 5 / 7).
 * Faces -Z; length ~2.76m; diameter ~0.136m.
 */
export function createAim120dMissile(mats: WeaponMaterialSet, track: TrackFn): THREE.Group {
  const group = new THREE.Group();
  group.name = 'AIM120D_AMRAAM';

  const r = 0.068;
  const bodyLen = 2.26;

  // 1. Main white tactical fuselage
  const bodyGeo = track(new THREE.CylinderGeometry(r, r, bodyLen, 16));
  bodyGeo.rotateX(Math.PI / 2);
  const body = new THREE.Mesh(bodyGeo, mats.missileWhiteMat);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // 2. Smooth ogive dark-gray radar nose cone (LatheGeometry)
  const ogivePts = [
    new THREE.Vector2(0.002, 0.42),
    new THREE.Vector2(r * 0.34, 0.31),
    new THREE.Vector2(r * 0.66, 0.19),
    new THREE.Vector2(r * 0.9, 0.08),
    new THREE.Vector2(r, 0),
  ];
  const radomeGeo = track(new THREE.LatheGeometry(ogivePts, 16));
  radomeGeo.rotateX(-Math.PI / 2);
  const radome = new THREE.Mesh(radomeGeo, mats.radomeGrayMat);
  radome.position.z = -bodyLen * 0.5;
  radome.castShadow = true;
  group.add(radome);

  // 3. Tactical warhead (yellow) & rocket motor (brown) bands
  const bandGeo = track(new THREE.CylinderGeometry(r + 0.0025, r + 0.0025, 0.072, 16));
  bandGeo.rotateX(Math.PI / 2);
  const yellowBand = new THREE.Mesh(bandGeo, mats.yellowBandMat);
  yellowBand.position.z = -0.78;
  group.add(yellowBand);

  const brownBand = new THREE.Mesh(bandGeo, mats.brownBandMat);
  brownBand.position.z = 0.18;
  group.add(brownBand);

  // 4. Four clipped mid-body delta wings (X-configuration matching F-35 bay carriage)
  const midWingGeo = createSweptFinGeometry(0.46, 0.12, 0.115, 0.32, 0.012, track);
  for (let i = 0; i < 4; i++) {
    const wing = new THREE.Mesh(midWingGeo, mats.missileWhiteMat);
    wing.position.z = -0.05;
    wing.rotation.z = Math.PI / 4 + i * (Math.PI / 2);
    group.add(wing);
  }

  // 5. Four cropped aft steering fins
  const aftFinGeo = createSweptFinGeometry(0.32, 0.15, 0.125, 0.17, 0.012, track);
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(aftFinGeo, mats.finEdgeMat);
    fin.position.z = bodyLen * 0.5 - 0.18;
    fin.rotation.z = Math.PI / 4 + i * (Math.PI / 2);
    group.add(fin);
  }

  // 6. Dark boattail nozzle collar + exhaust bore
  const tailGeo = track(new THREE.CylinderGeometry(r * 0.78, r, 0.14, 16));
  tailGeo.rotateX(Math.PI / 2);
  const tail = new THREE.Mesh(tailGeo, mats.darkGunmetalMat);
  tail.position.z = bodyLen * 0.5 + 0.07;
  group.add(tail);

  const boreGeo = track(new THREE.CircleGeometry(r * 0.58, 12));
  const bore = new THREE.Mesh(boreGeo, mats.boreMat);
  bore.position.z = bodyLen * 0.5 + 0.142;
  group.add(bore);

  return group;
}

/**
 * Composite GBU-31 (Mk 84) 2,000-lb JDAM GPS-guided bomb (Internal Bay Stations 4 / 8).
 * Faces -Z; length ~2.42m; max body radius ~0.135m; tail fin span ±0.195m.
 */
export function createGbu31JdamBomb(mats: WeaponMaterialSet, track: TrackFn): THREE.Group {
  const group = new THREE.Group();
  group.name = 'GBU31_JDAM';

  // 1. Sculpted Mk 84 teardrop bomb body (LatheGeometry, y runs aft→nose, then rotated -Z forward)
  const bodyPts = [
    new THREE.Vector2(0.068, -0.78), // aft warhead flange meeting tail kit
    new THREE.Vector2(0.118, -0.52),
    new THREE.Vector2(0.135, -0.18), // widest waist
    new THREE.Vector2(0.135, 0.34),
    new THREE.Vector2(0.122, 0.62),
    new THREE.Vector2(0.09, 0.86),
    new THREE.Vector2(0.044, 1.05),
    new THREE.Vector2(0.018, 1.12), // hardened nose base
  ];
  const bodyGeo = track(new THREE.LatheGeometry(bodyPts, 20));
  bodyGeo.rotateX(-Math.PI / 2);
  const body = new THREE.Mesh(bodyGeo, mats.oliveBombMat);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // 2. Hardened gunmetal conical nose fuze tip
  const fuzeGeo = track(new THREE.ConeGeometry(0.026, 0.14, 12));
  fuzeGeo.rotateX(-Math.PI / 2);
  const fuze = new THREE.Mesh(fuzeGeo, mats.darkGunmetalMat);
  fuze.position.z = -1.18;
  group.add(fuze);

  // 3. Twin yellow high-explosive warhead bands (tapers smoothly toward forward -Z nose)
  const noseBandGeo = track(new THREE.CylinderGeometry(0.117, 0.106, 0.055, 20));
  noseBandGeo.rotateX(Math.PI / 2);
  const noseBand = new THREE.Mesh(noseBandGeo, mats.yellowBandMat);
  noseBand.position.z = -0.72;
  group.add(noseBand);

  const midBandGeo = track(new THREE.CylinderGeometry(0.137, 0.137, 0.042, 20));
  midBandGeo.rotateX(Math.PI / 2);
  const midBand = new THREE.Mesh(midBandGeo, mats.yellowBandMat);
  midBand.position.z = -0.35;
  group.add(midBand);

  // 4. JDAM dorsal/ventral longitudinal aerodynamic guidance strakes
  const strakeGeo = track(new THREE.BoxGeometry(0.024, 0.068, 0.96));
  const strakeTop = new THREE.Mesh(strakeGeo, mats.radomeGrayMat);
  strakeTop.position.set(0, 0.13, -0.02);
  group.add(strakeTop);

  const strakeBot = new THREE.Mesh(strakeGeo, mats.radomeGrayMat);
  strakeBot.position.set(0, -0.13, -0.02);
  group.add(strakeBot);

  // 5. Aft dark-gunmetal JDAM tail guidance unit (KMS cone + collar)
  const collarGeo = track(new THREE.CylinderGeometry(0.106, 0.116, 0.18, 18));
  collarGeo.rotateX(Math.PI / 2);
  const collar = new THREE.Mesh(collarGeo, mats.darkGunmetalMat);
  collar.position.z = 0.72;
  collar.castShadow = true;
  group.add(collar);

  const tailConeGeo = track(new THREE.CylinderGeometry(0.072, 0.108, 0.44, 18));
  tailConeGeo.rotateX(Math.PI / 2);
  const tailCone = new THREE.Mesh(tailConeGeo, mats.radomeGrayMat);
  tailCone.position.z = 1.02;
  tailCone.castShadow = true;
  group.add(tailCone);

  // 6. Four cruciform JDAM tail fins (X-orientation matching MFD 3 / bay stowage)
  const finGeo = createSweptFinGeometry(0.32, 0.17, 0.165, 0.14, 0.015, track);
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(finGeo, mats.finEdgeMat);
    fin.position.z = 1.04;
    fin.rotation.z = Math.PI / 4 + i * (Math.PI / 2);
    fin.castShadow = true;
    group.add(fin);
  }

  // 7. Upper twin BRU-67/A suspension shackles (connect cleanly upward into bay rack)
  const lugGeo = track(new THREE.BoxGeometry(0.048, 0.085, 0.09));
  for (const lz of [-0.36, 0.18]) {
    const lug = new THREE.Mesh(lugGeo, mats.darkGunmetalMat);
    lug.position.set(0, 0.145, lz);
    group.add(lug);
  }

  return group;
}

export interface BayLoadoutRefs {
  group: THREE.Group;
  weaponMeshes: Record<string, THREE.Object3D>;
}

/**
 * Builds the complete F-35B internal weapons bay ceiling liner, 4 longitudinal
 * carriage racks, and all 4 weapons matching MFD 3 left-to-right:
 *   bomb-4 (GBU-31, x=-0.68), mrm-5 (AIM-120D, x=-0.31),
 *   mrm-7 (AIM-120D, x=+0.31), bomb-8 (GBU-31, x=+0.68).
 */
export function createBayLoadoutGroup(
  bayY: number,
  bayCenterZ: number,
  bayWidth: number,
  bayLen: number,
  mats: WeaponMaterialSet,
  track: TrackFn
): BayLoadoutRefs {
  const group = new THREE.Group();
  group.name = 'InternalWeaponsBay_Loadout';

  // Dark upper bay cavity plate so looking up into the open bay shows true depth
  const cavityGeo = track(new THREE.BoxGeometry(bayWidth - 0.04, 0.045, bayLen - 0.06));
  const cavity = new THREE.Mesh(cavityGeo, mats.bayRecessMat);
  cavity.position.set(0, bayY + 0.008, bayCenterZ);
  group.add(cavity);

  // Light-silver interior bay ceiling liner strips & structural ribs (matches F-35B gear bays)
  const linerGeo = track(new THREE.BoxGeometry(bayWidth - 0.12, 0.014, bayLen - 0.14));
  const liner = new THREE.Mesh(linerGeo, mats.bayLinerMat);
  liner.position.set(0, bayY - 0.016, bayCenterZ);
  group.add(liner);

  const ribGeo = track(new THREE.BoxGeometry(bayWidth - 0.1, 0.036, 0.055));
  for (const rz of [-1.25, -0.45, 0.35, 1.15, 1.95]) {
    const rib = new THREE.Mesh(ribGeo, mats.darkGunmetalMat);
    rib.position.set(0, bayY - 0.028, bayCenterZ + rz * 0.72);
    group.add(rib);
  }

  // 4 longitudinal rack launcher rails (outer heavy BRU-67/A for bombs, inner slim LAU-147 for AMRAAM)
  const bombRailGeo = track(new THREE.BoxGeometry(0.088, 0.058, 1.92));
  const mrmRailGeo = track(new THREE.BoxGeometry(0.056, 0.042, 2.15));

  for (const side of [-1, 1] as const) {
    const bombRail = new THREE.Mesh(bombRailGeo, mats.railMat);
    bombRail.position.set(side * 0.68, bayY - 0.048, bayCenterZ - 0.04);
    group.add(bombRail);

    const mrmRail = new THREE.Mesh(mrmRailGeo, mats.railMat);
    mrmRail.position.set(side * 0.31, bayY - 0.036, bayCenterZ - 0.08);
    group.add(mrmRail);
  }

  // Mount the 4 internal bay weapons matching MFD 3 stations 4, 5, 7, 8
  const bomb4 = createGbu31JdamBomb(mats, track);
  bomb4.position.set(-0.68, bayY - 0.145, bayCenterZ - 0.03);
  group.add(bomb4);

  const mrm5 = createAim120dMissile(mats, track);
  mrm5.position.set(-0.31, bayY - 0.088, bayCenterZ - 0.07);
  group.add(mrm5);

  const mrm7 = createAim120dMissile(mats, track);
  mrm7.position.set(0.31, bayY - 0.088, bayCenterZ - 0.07);
  group.add(mrm7);

  const bomb8 = createGbu31JdamBomb(mats, track);
  bomb8.position.set(0.68, bayY - 0.145, bayCenterZ - 0.03);
  group.add(bomb8);

  return {
    group,
    weaponMeshes: {
      'bomb-4': bomb4,
      'mrm-5': mrm5,
      'mrm-7': mrm7,
      'bomb-8': bomb8,
    },
  };
}
