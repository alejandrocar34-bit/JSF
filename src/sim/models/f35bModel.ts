import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createStealthSkinTexture } from '../proceduralTextures';
import {
  createAim9xMissile,
  createBayLoadoutGroup,
  createWeaponMaterialSet,
  createWingtipRail,
} from './f35bWeapons';

export const F35_GLB_URL = '/assets/models/f35b-vtol.glb';

export interface GlbGearAssembly {
  pivot: THREE.Group;
  swing: THREE.Group;
  leg: THREE.Object3D;
  wheel: THREE.Object3D;
  baseY: number;
  radius: number;
  doors: THREE.Object3D[];
}

export interface GlbLiftStrut {
  tube: THREE.Group;
  rod: THREE.Mesh;
  base: THREE.Vector3;
  pin: THREE.Vector3;
}

export interface GlbVtolRig {
  root: THREE.Group;
  hull: THREE.Object3D | null;
  wings: THREE.Object3D | null;
  canopy: THREE.Object3D | null;
  hatch: THREE.Object3D | null;
  fan: THREE.Object3D | null;
  nozzle: THREE.Object3D | null;
  socket: THREE.Object3D | null;
  flaps: THREE.Object3D[];
  stabs: THREE.Object3D[];
  rudders: THREE.Object3D[];
  brakes: THREE.Object3D[];
  gear: GlbGearAssembly[];
  bayDoorLeft: THREE.Group | null;
  bayDoorRight: THREE.Group | null;
  bayMissiles: THREE.Group | null;
  weaponMeshes: Record<string, THREE.Object3D>;
  struts: GlbLiftStrut[];
  navLights: THREE.Mesh[];
  strobeLights: THREE.Mesh[];
  landingLamp: THREE.Mesh | null;
  gunPod: THREE.Group | null;
  gunBarrelCluster: THREE.Group | null;
  gunMuzzlePoint: THREE.Object3D | null;
  ready: boolean;
}

export interface F35BVisualRefs {
  root: THREE.Group;
  exteriorGroup: THREE.Group;
  proceduralBodyGroup: THREE.Group;
  glbContainer: THREE.Group;
  glbRig: GlbVtolRig;
  cockpitFrameGroup: THREE.Group;
  nozzlePivot: THREE.Group;
  mainPlume: THREE.Mesh;
  mainPlumeInner: THREE.Mesh;
  liftFanDoorLeft: THREE.Group;
  liftFanDoorRight: THREE.Group;
  liftFanPlume: THREE.Mesh;
  liftFanGlow: THREE.Mesh;
  gearGroup: THREE.Group;
  aileronLeft: THREE.Mesh;
  aileronRight: THREE.Mesh;
  elevLeft: THREE.Mesh;
  elevRight: THREE.Mesh;
  rudderLeft: THREE.Mesh;
  rudderRight: THREE.Mesh;
  bayDoorLeft: THREE.Group;
  bayDoorRight: THREE.Group;
  bayWeaponsGroup: THREE.Group;
  weaponMeshes: Record<string, THREE.Object3D>;
  strobeLight: THREE.Mesh;
  gunPodGroup: THREE.Group;
  gunBarrelCluster: THREE.Group;
  gunMuzzlePoint: THREE.Object3D;
  disposables: Array<{ dispose: () => void }>;
}

interface Gau22PodRefs {
  group: THREE.Group;
  barrelCluster: THREE.Group;
  muzzlePoint: THREE.Object3D;
}

/**
 * Builds the composite F-35B centerline external GPU-9/A gun pod housing the
 * 25 mm 4-barrel GAU-22/A Gatling rotary cannon (pivot at top centerline y=0,
 * resting flush against the belly seam; faces -Z; length ~3.14 m).
 */
function createGau22GunPod(
  maxAnisotropy: number,
  track: <T extends { dispose: () => void }>(item: T) => T
): Gau22PodRefs {
  const group = new THREE.Group();
  group.name = 'GAU22A_GunPod';

  // Materials calibrated to match the F-35B matte charcoal RAM skin + dark gunmetal steel
  const podShellMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x35393c,
      roughness: 0.62,
      metalness: 0.22,
    })
  );
  const podDarkTrimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1d2227,
      roughness: 0.72,
      metalness: 0.34,
    })
  );
  const pylonMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x2c3034,
      roughness: 0.64,
      metalness: 0.28,
    })
  );
  const boreMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x090b0e,
      roughness: 0.95,
      metalness: 0.05,
    })
  );
  const clampSteelMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x4b535c,
      roughness: 0.32,
      metalness: 0.86,
    })
  );

  // Subtle low-vis tactical pod stencil decal ("GAU-22/A · 25MM")
  const decalCanvas = document.createElement('canvas');
  decalCanvas.width = 512;
  decalCanvas.height = 96;
  const dctx = decalCanvas.getContext('2d')!;
  dctx.clearRect(0, 0, 512, 96);
  dctx.fillStyle = 'rgba(210, 216, 218, 0.86)';
  dctx.font = '700 40px "Chakra Petch", "JetBrains Mono", monospace';
  dctx.textAlign = 'center';
  dctx.textBaseline = 'middle';
  if ('letterSpacing' in dctx) {
    (dctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '3px';
  }
  dctx.fillText('GAU-22/A  25MM', 256, 48);
  const decalTex = track(new THREE.CanvasTexture(decalCanvas));
  decalTex.colorSpace = THREE.SRGBColorSpace;
  decalTex.anisotropy = maxAnisotropy;
  decalTex.needsUpdate = true;

  const decalMat = track(
    new THREE.MeshStandardMaterial({
      map: decalTex,
      transparent: true,
      alphaTest: 0.04,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      roughness: 0.72,
      metalness: 0.06,
      side: THREE.DoubleSide,
    })
  );

  // 1. Centerline stealth pylon (extruded side profile: swept leading & trailing edges)
  const pylonProfile = new THREE.Shape();
  pylonProfile.moveTo(-0.62, 0.0); // forward top flush on belly
  pylonProfile.lineTo(0.66, 0.0); // aft top flush on belly
  pylonProfile.lineTo(0.54, -0.26); // aft bottom meeting pod spine
  pylonProfile.lineTo(-0.48, -0.26); // forward bottom meeting pod spine
  pylonProfile.closePath();

  const pylonGeo = track(
    new THREE.ExtrudeGeometry(pylonProfile, {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.014,
      bevelSegments: 2,
    })
  );
  // Rotate so profile X runs along Z axis (forward -Z, aft +Z)
  pylonGeo.rotateY(Math.PI / 2);
  pylonGeo.translate(-0.07, 0, 0);
  const pylonMesh = new THREE.Mesh(pylonGeo, pylonMat);
  pylonMesh.castShadow = true;
  pylonMesh.receiveShadow = true;
  group.add(pylonMesh);

  // 2. Belly saddle mounting plate (flush flange at y = 0)
  const saddleGeo = track(new THREE.BoxGeometry(0.26, 0.036, 1.38));
  const saddle = new THREE.Mesh(saddleGeo, podDarkTrimMat);
  saddle.position.set(0, -0.012, 0.02);
  saddle.castShadow = true;
  group.add(saddle);

  // 3. Low-profile sway brace fairing ribs flanking pylon-to-pod junction
  const braceGeo = track(new THREE.BoxGeometry(0.28, 0.055, 0.12));
  for (const bz of [-0.34, 0.36]) {
    const brace = new THREE.Mesh(braceGeo, podDarkTrimMat);
    brace.position.set(0, -0.22, bz);
    group.add(brace);
  }

  // 4. Primary faceted stealth pod body (low-RCS chined hexagonal cross-section)
  const podAxisY = -0.46;
  const crossSec = new THREE.Shape();
  crossSec.moveTo(-0.18, 0.22); // upper-left shoulder
  crossSec.lineTo(0.18, 0.22); // upper-right shoulder
  crossSec.lineTo(0.285, 0.04); // right chine edge
  crossSec.lineTo(0.245, -0.15); // lower-right slope
  crossSec.lineTo(0.12, -0.235); // flat-bottom right
  crossSec.lineTo(-0.12, -0.235); // flat-bottom left
  crossSec.lineTo(-0.245, -0.15); // lower-left slope
  crossSec.lineTo(-0.285, 0.04); // left chine edge
  crossSec.closePath();

  const bodyLen = 1.46;
  const bodyGeo = track(
    new THREE.ExtrudeGeometry(crossSec, {
      depth: bodyLen,
      bevelEnabled: true,
      bevelThickness: 0.045,
      bevelSize: 0.02,
      bevelSegments: 2,
    })
  );
  bodyGeo.translate(0, 0, -bodyLen * 0.5);
  const bodyMesh = new THREE.Mesh(bodyGeo, podShellMat);
  bodyMesh.position.set(0, podAxisY, 0);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  group.add(bodyMesh);

  // 5. Tapered stealth tail cone (6-sided faceted aerodynamic aft fairing)
  const tailGeo = track(new THREE.CylinderGeometry(0.052, 0.265, 0.72, 6));
  tailGeo.rotateX(Math.PI / 2);
  tailGeo.rotateZ(Math.PI / 6);
  tailGeo.scale(1.06, 0.86, 1.0);
  const tailMesh = new THREE.Mesh(tailGeo, podShellMat);
  tailMesh.position.set(0, podAxisY + 0.015, bodyLen * 0.5 + 0.34);
  tailMesh.castShadow = true;
  tailMesh.receiveShadow = true;
  group.add(tailMesh);

  // Ventral aft chine keel ridge
  const keelGeo = track(new THREE.BoxGeometry(0.045, 0.05, 1.32));
  const keelMesh = new THREE.Mesh(keelGeo, podDarkTrimMat);
  keelMesh.position.set(0, podAxisY - 0.228, 0.06);
  group.add(keelMesh);

  // 6. Enclosed low-observable stealth nose fairing (no protruding cannon barrel tip)
  const shroudLen = 0.88;
  const shroudGeo = track(new THREE.CylinderGeometry(0.068, 0.268, shroudLen, 6));
  shroudGeo.rotateX(-Math.PI / 2);
  shroudGeo.rotateZ(Math.PI / 6);
  shroudGeo.scale(1.06, 0.86, 1.0);
  const shroudMesh = new THREE.Mesh(shroudGeo, podShellMat);
  shroudMesh.position.set(0, podAxisY + 0.01, -bodyLen * 0.5 - shroudLen * 0.5 + 0.03);
  shroudMesh.castShadow = true;
  shroudMesh.receiveShadow = true;
  group.add(shroudMesh);

  // Flush stealth nose tip cap covering the internal cannon aperture (low-RCS closed look)
  const noseCapGeo = track(new THREE.SphereGeometry(0.062, 12, 8));
  noseCapGeo.scale(1.08, 0.88, 0.55);
  const noseCap = new THREE.Mesh(noseCapGeo, podDarkTrimMat);
  noseCap.position.set(0, podAxisY + 0.01, -bodyLen * 0.5 - shroudLen + 0.03);
  noseCap.castShadow = true;
  group.add(noseCap);

  // 7. Twin side ram-air cooling intake scoops & aft gun-gas purge vents
  const scoopGeo = track(new THREE.BoxGeometry(0.052, 0.082, 0.34));
  const ventSlotGeo = track(new THREE.BoxGeometry(0.025, 0.06, 0.26));
  const bandGeo = track(new THREE.BoxGeometry(0.585, 0.032, 0.075));
  const decalGeo = track(new THREE.PlaneGeometry(0.76, 0.142));

  for (const side of [-1, 1] as const) {
    const scoop = new THREE.Mesh(scoopGeo, podDarkTrimMat);
    scoop.position.set(side * 0.268, podAxisY + 0.075, -0.32);
    scoop.rotation.y = side * -0.06;
    group.add(scoop);

    const scoopInlet = new THREE.Mesh(
      track(new THREE.PlaneGeometry(0.042, 0.058)),
      boreMat
    );
    scoopInlet.rotation.y = Math.PI;
    scoopInlet.position.set(side * 0.278, podAxisY + 0.075, -0.492);
    group.add(scoopInlet);

    const vent = new THREE.Mesh(ventSlotGeo, boreMat);
    vent.position.set(side * 0.278, podAxisY + 0.06, 0.44);
    group.add(vent);

    // Side low-vis stencil decal ("GAU-22/A 25MM")
    const decal = new THREE.Mesh(decalGeo, decalMat);
    decal.position.set(side * 0.281, podAxisY - 0.045, 0.05);
    decal.rotation.y = side === 1 ? Math.PI / 2 : -Math.PI / 2;
    group.add(decal);
  }

  // Structural circumferential access bands
  for (const bandZ of [-0.52, 0.56]) {
    const band = new THREE.Mesh(bandGeo, clampSteelMat);
    band.position.set(0, podAxisY + 0.04, bandZ);
    group.add(band);
  }

  // Internal barrel assembly reference (kept completely concealed inside the closed stealth pod)
  const barrelCluster = new THREE.Group();
  barrelCluster.name = 'GAU22A_BarrelCluster';
  barrelCluster.position.set(0, podAxisY + 0.01, -bodyLen * 0.5 - 0.18);
  barrelCluster.visible = false;
  group.add(barrelCluster);

  // Exact world-space muzzle reference point at the front tip of the closed stealth fairing
  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.name = 'GAU22A_MuzzlePoint';
  muzzlePoint.position.set(0, podAxisY + 0.01, -bodyLen * 0.5 - shroudLen - 0.01);
  group.add(muzzlePoint);

  return { group, barrelCluster, muzzlePoint };
}

/**
 * Composite 3D F-35B Lightning II aircraft (facing -Z) with articulated
 * STOVL LiftFan hatch, 3-Bearing Swivel Module exhaust nozzle, control surfaces,
 * retractable landing gear, dynamic plumes, AND a 1st-person canopy bow/nose frame.
 * Renders a lightweight procedural shell instantaneously while /assets/models/f35b-vtol.glb
 * (27 real articulated F-35B nodes) streams in and takes over.
 */
export function buildF35BModel(maxAnisotropy: number, isSoftwareGl: boolean): F35BVisualRefs {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const skinTex = track(createStealthSkinTexture(maxAnisotropy));

  const root = new THREE.Group();
  const exteriorGroup = new THREE.Group();
  root.add(exteriorGroup);

  // Procedural fallback body shell (hidden once real .glb finishes loading)
  const proceduralBodyGroup = new THREE.Group();
  exteriorGroup.add(proceduralBodyGroup);

  // Container where /assets/models/f35b-vtol.glb is mounted
  const glbContainer = new THREE.Group();
  exteriorGroup.add(glbContainer);

  const hullMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x3b4043,
      map: skinTex,
      roughness: 0.62,
      metalness: 0.22,
    })
  );

  const darkTrimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x20262e,
      roughness: 0.72,
      metalness: 0.35,
    })
  );

  const titaniumMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x3b4048,
      roughness: 0.24,
      metalness: 0.92,
      anisotropy: 0.6,
    })
  );

  const canopyGoldMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x886b2d,
      metalness: 0.15,
      roughness: 0.08,
      transparent: true,
      opacity: isSoftwareGl ? 0.58 : 0.72,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      ior: 1.52,
    })
  );

  const intakeInnerMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x101419,
      roughness: 0.9,
      metalness: 0.1,
    })
  );

  const fallbackWeaponMats = createWeaponMaterialSet(track);

  // 1. Primary sculpted stealth fuselage body (fallback while GLB loads)
  const fuselageShape = new THREE.Shape();
  fuselageShape.moveTo(-2.1, -0.55);
  fuselageShape.lineTo(2.1, -0.55);
  fuselageShape.lineTo(2.55, -0.05);
  fuselageShape.lineTo(1.7, 0.72);
  fuselageShape.lineTo(0.85, 0.85);
  fuselageShape.lineTo(-0.85, 0.85);
  fuselageShape.lineTo(-1.7, 0.72);
  fuselageShape.lineTo(-2.55, -0.05);
  fuselageShape.closePath();

  const fuselageGeo = track(
    new THREE.ExtrudeGeometry(fuselageShape, {
      depth: 7.4,
      bevelEnabled: true,
      bevelThickness: 0.35,
      bevelSize: 0.18,
      bevelSegments: 2,
    })
  );
  fuselageGeo.translate(0, 0, -2.5);
  const fuselage = new THREE.Mesh(fuselageGeo, hullMat);
  fuselage.castShadow = true;
  fuselage.receiveShadow = true;
  proceduralBodyGroup.add(fuselage);

  const fwdFuselageGeo = track(new THREE.CylinderGeometry(1.15, 2.05, 4.4, 6));
  fwdFuselageGeo.rotateX(Math.PI / 2);
  fwdFuselageGeo.scale(1.18, 0.48, 1);
  const fwdFuselage = new THREE.Mesh(fwdFuselageGeo, hullMat);
  fwdFuselage.position.set(0, 0.08, -4.3);
  proceduralBodyGroup.add(fwdFuselage);

  const noseGeo = track(new THREE.ConeGeometry(1.18, 3.3, 6));
  noseGeo.rotateX(-Math.PI / 2);
  noseGeo.scale(1.06, 0.52, 1);
  const noseMat = track(new THREE.MeshStandardMaterial({ color: 0x474c4f, roughness: 0.6, metalness: 0.2 }));
  const nose = new THREE.Mesh(noseGeo, noseMat);
  nose.position.set(0, 0.06, -7.85);
  proceduralBodyGroup.add(nose);

  const canopyGeo = track(new THREE.SphereGeometry(0.92, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.56));
  canopyGeo.scale(0.9, 1.02, 2.55);
  const canopy = new THREE.Mesh(canopyGeo, canopyGoldMat);
  canopy.position.set(0, 0.58, -3.55);
  proceduralBodyGroup.add(canopy);

  // Main wings (fallback)
  const wingShapeL = new THREE.Shape();
  wingShapeL.moveTo(-1.8, 0.2);
  wingShapeL.lineTo(-5.4, -1.65);
  wingShapeL.lineTo(-5.4, -2.95);
  wingShapeL.lineTo(-1.7, -3.35);
  wingShapeL.closePath();
  const wingGeoL = track(
    new THREE.ExtrudeGeometry(wingShapeL, {
      depth: 0.22,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.06,
      bevelSegments: 2,
    })
  );
  wingGeoL.rotateX(Math.PI / 2);
  const wingLeft = new THREE.Mesh(wingGeoL, hullMat);
  wingLeft.position.set(0, 0.25, -0.6);
  proceduralBodyGroup.add(wingLeft);

  const wingShapeR = new THREE.Shape();
  wingShapeR.moveTo(1.8, 0.2);
  wingShapeR.lineTo(5.4, -1.65);
  wingShapeR.lineTo(5.4, -2.95);
  wingShapeR.lineTo(1.7, -3.35);
  wingShapeR.closePath();
  const wingGeoR = track(
    new THREE.ExtrudeGeometry(wingShapeR, {
      depth: 0.22,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.06,
      bevelSegments: 2,
    })
  );
  wingGeoR.rotateX(Math.PI / 2);
  const wingRight = new THREE.Mesh(wingGeoR, hullMat);
  wingRight.position.set(0, 0.25, -0.6);
  proceduralBodyGroup.add(wingRight);

  // Fallback control surfaces
  const aileronGeo = track(new THREE.BoxGeometry(2.6, 0.12, 0.55));
  const aileronLeft = new THREE.Mesh(aileronGeo, darkTrimMat);
  aileronLeft.position.set(-3.75, 0.14, 2.6);
  aileronLeft.rotation.y = -0.14;
  proceduralBodyGroup.add(aileronLeft);

  const aileronRight = new THREE.Mesh(aileronGeo, darkTrimMat);
  aileronRight.position.set(3.75, 0.14, 2.6);
  aileronRight.rotation.y = 0.14;
  proceduralBodyGroup.add(aileronRight);

  const stabGeo = track(new THREE.BoxGeometry(2.45, 0.14, 1.75));
  const elevLeft = new THREE.Mesh(stabGeo, hullMat);
  elevLeft.position.set(-2.3, 0.12, 5.45);
  elevLeft.rotation.y = -0.22;
  proceduralBodyGroup.add(elevLeft);

  const elevRight = new THREE.Mesh(stabGeo, hullMat);
  elevRight.position.set(2.3, 0.12, 5.45);
  elevRight.rotation.y = 0.22;
  proceduralBodyGroup.add(elevRight);

  const tailGeo = track(new THREE.BoxGeometry(0.16, 2.55, 2.25));
  const rudderGeo = track(new THREE.BoxGeometry(0.14, 1.7, 0.52));
  const tailLeft = new THREE.Mesh(tailGeo, hullMat);
  tailLeft.position.set(-1.72, 1.48, 4.95);
  tailLeft.rotation.z = 0.42;
  proceduralBodyGroup.add(tailLeft);

  const rudderLeft = new THREE.Mesh(rudderGeo, darkTrimMat);
  rudderLeft.position.set(-1.95, 1.48, 6.08);
  rudderLeft.rotation.z = 0.42;
  proceduralBodyGroup.add(rudderLeft);

  const tailRight = new THREE.Mesh(tailGeo, hullMat);
  tailRight.position.set(1.72, 1.48, 4.95);
  tailRight.rotation.z = -0.42;
  proceduralBodyGroup.add(tailRight);

  const rudderRight = new THREE.Mesh(rudderGeo, darkTrimMat);
  rudderRight.position.set(1.95, 1.48, 6.08);
  rudderRight.rotation.z = -0.42;
  proceduralBodyGroup.add(rudderRight);

  // Fallback LiftFan bay & doors
  const liftFanHousing = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.88, 0.88, 1.2, 20)),
    intakeInnerMat
  );
  liftFanHousing.position.set(0, 0.42, -1.25);
  proceduralBodyGroup.add(liftFanHousing);

  const doorGeo = track(new THREE.BoxGeometry(0.92, 0.1, 1.82));
  const liftFanDoorLeft = new THREE.Group();
  liftFanDoorLeft.position.set(-0.92, 1.0, -1.25);
  const doorLMesh = new THREE.Mesh(doorGeo, hullMat);
  doorLMesh.position.set(0.46, 0, 0);
  liftFanDoorLeft.add(doorLMesh);
  proceduralBodyGroup.add(liftFanDoorLeft);

  const liftFanDoorRight = new THREE.Group();
  liftFanDoorRight.position.set(0.92, 1.0, -1.25);
  const doorRMesh = new THREE.Mesh(doorGeo, hullMat);
  doorRMesh.position.set(-0.46, 0, 0);
  liftFanDoorRight.add(doorRMesh);
  proceduralBodyGroup.add(liftFanDoorRight);

  const liftFanGlow = new THREE.Mesh(
    track(new THREE.CircleGeometry(0.84, 20)),
    track(new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.45 }))
  );
  liftFanGlow.rotation.x = -Math.PI / 2;
  liftFanGlow.position.set(0, 0.88, -1.25);
  proceduralBodyGroup.add(liftFanGlow);

  // Downward LiftFan cold-air thrust plume (used by both .glb & fallback)
  const liftPlumeGeo = track(new THREE.ConeGeometry(1.12, 7.2, 16, 1, true));
  liftPlumeGeo.rotateX(Math.PI);
  const liftFanPlume = new THREE.Mesh(
    liftPlumeGeo,
    track(
      new THREE.MeshBasicMaterial({
        color: 0xcbe8ff,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    )
  );
  liftFanPlume.position.set(0, -4.15, -3.1);
  exteriorGroup.add(liftFanPlume);

  // Fallback nozzle geometry + Shared dynamic afterburner plume (re-parented/aligned to GLB Nozzle pivot)
  const nozzlePivot = new THREE.Group();
  nozzlePivot.position.set(0, 0.12, 4.95);
  exteriorGroup.add(nozzlePivot);

  const nozzleRingOuter = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.76, 0.88, 1.45, 16)),
    titaniumMat
  );
  nozzleRingOuter.rotation.x = Math.PI / 2;
  nozzleRingOuter.position.set(0, 0, 0.65);
  nozzlePivot.add(nozzleRingOuter);

  const nozzleLip = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.62, 0.72, 0.7, 14)),
    darkTrimMat
  );
  nozzleLip.rotation.x = Math.PI / 2;
  nozzleLip.position.set(0, 0, 1.38);
  nozzlePivot.add(nozzleLip);

  const turbineCore = new THREE.Mesh(
    track(new THREE.CircleGeometry(0.56, 14)),
    track(new THREE.MeshBasicMaterial({ color: 0xffa43b }))
  );
  turbineCore.position.set(0, 0, 1.72);
  nozzlePivot.add(turbineCore);

  const plumeOuterGeo = track(new THREE.ConeGeometry(0.62, 6.0, 16, 1, true));
  plumeOuterGeo.rotateX(Math.PI / 2);
  plumeOuterGeo.translate(0, 0, 3.0);
  const mainPlume = new THREE.Mesh(
    plumeOuterGeo,
    track(
      new THREE.MeshBasicMaterial({
        color: 0xff8a24,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    )
  );
  mainPlume.position.set(0, 0, 1.25);
  nozzlePivot.add(mainPlume);

  const plumeInnerGeo = track(new THREE.ConeGeometry(0.35, 3.6, 12, 1, true));
  plumeInnerGeo.rotateX(Math.PI / 2);
  plumeInnerGeo.translate(0, 0, 1.8);
  const mainPlumeInner = new THREE.Mesh(
    plumeInnerGeo,
    track(
      new THREE.MeshBasicMaterial({
        color: 0xd9f2ff,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    )
  );
  mainPlumeInner.position.set(0, 0, 1.25);
  nozzlePivot.add(mainPlumeInner);

  // Fallback internal weapons bay + full MFD 3 loadout (2x GBU-31 JDAM, 2x AIM-120D)
  const bayDoorGeo = track(new THREE.BoxGeometry(0.98, 0.08, 3.4));
  const bayDoorLeft = new THREE.Group();
  bayDoorLeft.position.set(-0.98, -0.58, 0.65);
  const bdl = new THREE.Mesh(bayDoorGeo, hullMat);
  bdl.position.set(0.49, 0, 0);
  bayDoorLeft.add(bdl);
  proceduralBodyGroup.add(bayDoorLeft);

  const bayDoorRight = new THREE.Group();
  bayDoorRight.position.set(0.98, -0.58, 0.65);
  const bdr = new THREE.Mesh(bayDoorGeo, hullMat);
  bdr.position.set(-0.49, 0, 0);
  bayDoorRight.add(bdr);
  proceduralBodyGroup.add(bayDoorRight);

  const fallbackBayLoadout = createBayLoadoutGroup(-0.56, 0.65, 1.96, 3.4, fallbackWeaponMats, track);
  proceduralBodyGroup.add(fallbackBayLoadout.group);

  // Fallback wingtip LAU-128 rails & AIM-9X Sidewinders (srm-1 left, srm-11 right)
  const fallbackWeaponMeshes: Record<string, THREE.Object3D> = {
    ...fallbackBayLoadout.weaponMeshes,
  };
  for (const side of [-1, 1] as const) {
    const rail = createWingtipRail(side, fallbackWeaponMats, track);
    rail.position.set(side * 5.42, 0.16, 1.65);
    proceduralBodyGroup.add(rail);

    const aim9x = createAim9xMissile(fallbackWeaponMats, track);
    aim9x.position.set(side * 5.54, 0.16, 1.38);
    proceduralBodyGroup.add(aim9x);
    fallbackWeaponMeshes[side < 0 ? 'srm-1' : 'srm-11'] = aim9x;
  }

  // Centerline GAU-22/A (GPU-9/A) stealth gun pod beneath the fallback fuselage belly
  const fallbackPod = createGau22GunPod(maxAnisotropy, track);
  fallbackPod.group.position.set(0, -0.73, 0.55);
  proceduralBodyGroup.add(fallbackPod.group);

  // Fallback landing gear
  const gearGroup = new THREE.Group();
  proceduralBodyGroup.add(gearGroup);
  const strutMat = track(new THREE.MeshStandardMaterial({ color: 0xc8d1db, roughness: 0.35, metalness: 0.72 }));
  const tireMat = track(new THREE.MeshStandardMaterial({ color: 0x171b20, roughness: 0.92, metalness: 0.05 }));
  const makeWheelAssembly = (x: number, y: number, z: number, wheelR: number) => {
    const strut = new THREE.Mesh(track(new THREE.CylinderGeometry(0.08, 0.09, 1.45, 10)), strutMat);
    strut.position.set(x, y + 0.72, z);
    gearGroup.add(strut);
    const tire = new THREE.Mesh(track(new THREE.CylinderGeometry(wheelR, wheelR, 0.24, 14)), tireMat);
    tire.rotation.z = Math.PI / 2;
    tire.position.set(x, y, z);
    gearGroup.add(tire);
  };
  makeWheelAssembly(0, -1.72, -3.55, 0.34);
  makeWheelAssembly(-1.68, -1.68, 1.45, 0.42);
  makeWheelAssembly(1.68, -1.68, 1.45, 0.42);

  // Dorsal strobe fallback
  const strobeLight = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.08, 8, 8)),
    track(new THREE.MeshBasicMaterial({ color: 0xffffff }))
  );
  strobeLight.position.set(0, 1.12, -1.65);
  proceduralBodyGroup.add(strobeLight);

  // 1st-Person Cockpit Frame & Forward Nose (only visible in cockpit camera)
  const cockpitFrameGroup = new THREE.Group();
  root.add(cockpitFrameGroup);

  const matteGlareMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x11161c,
      roughness: 0.88,
      metalness: 0.12,
    })
  );

  const glareShield = new THREE.Mesh(track(new THREE.BoxGeometry(2.6, 0.26, 0.9)), matteGlareMat);
  glareShield.position.set(0, 0.56, -4.45);
  cockpitFrameGroup.add(glareShield);

  for (const side of [-1, 1]) {
    const sill = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 0.22, 2.8)), matteGlareMat);
    sill.position.set(side * 1.08, 0.62, -3.6);
    cockpitFrameGroup.add(sill);

    const archCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 1.08, 0.72, -4.3),
      new THREE.Vector3(side * 0.95, 1.42, -3.6),
      new THREE.Vector3(side * 0.48, 1.78, -3.05),
      new THREE.Vector3(0, 1.88, -2.95),
    ]);
    const archGeo = track(new THREE.TubeGeometry(archCurve, 18, 0.035, 8, false));
    const archMesh = new THREE.Mesh(archGeo, darkTrimMat);
    cockpitFrameGroup.add(archMesh);
  }

  const cockpitNose = new THREE.Mesh(
    noseGeo,
    track(new THREE.MeshStandardMaterial({ color: 0x474c4f, roughness: 0.6, metalness: 0.2 }))
  );
  cockpitNose.position.set(0, 0.12, -7.85);
  cockpitFrameGroup.add(cockpitNose);

  const glbRig: GlbVtolRig = {
    root: glbContainer,
    hull: null,
    wings: null,
    canopy: null,
    hatch: null,
    fan: null,
    nozzle: null,
    socket: null,
    flaps: [],
    stabs: [],
    rudders: [],
    brakes: [],
    gear: [],
    bayDoorLeft: null,
    bayDoorRight: null,
    bayMissiles: null,
    weaponMeshes: {},
    struts: [],
    navLights: [],
    strobeLights: [],
    landingLamp: null,
    gunPod: null,
    gunBarrelCluster: null,
    gunMuzzlePoint: null,
    ready: false,
  };

  return {
    root,
    exteriorGroup,
    proceduralBodyGroup,
    glbContainer,
    glbRig,
    cockpitFrameGroup,
    nozzlePivot,
    mainPlume,
    mainPlumeInner,
    liftFanDoorLeft,
    liftFanDoorRight,
    liftFanPlume,
    liftFanGlow,
    gearGroup,
    aileronLeft,
    aileronRight,
    elevLeft,
    elevRight,
    rudderLeft,
    rudderRight,
    bayDoorLeft,
    bayDoorRight,
    bayWeaponsGroup: fallbackBayLoadout.group,
    weaponMeshes: fallbackWeaponMeshes,
    strobeLight,
    gunPodGroup: fallbackPod.group,
    gunBarrelCluster: fallbackPod.barrelCluster,
    gunMuzzlePoint: fallbackPod.muzzlePoint,
    disposables,
  };
}

/**
 * Loads the authentic 27-part rigged F-35B VTOL model (/assets/models/f35b-vtol.glb),
 * extracts every articulated node (Hatch, Fan, Nozzle, Socket, Flap0/1, Stab0/1,
 * Rudder0/1, Brake0/1, Canopy, Leg0..2, Tyre0..2, Door0..2 L/R), builds hydraulic
 * LiftFan actuator struts, aligns tires flush to deck, and attaches exhaust/nav lights.
 */
export function loadExternalF35Glb(
  refs: F35BVisualRefs,
  maxAnisotropy: number,
  onLoaded?: () => void,
  onError?: (err: unknown) => void
): () => void {
  let cancelled = false;
  const loader = new GLTFLoader();

  loader.load(
    F35_GLB_URL,
    (gltf) => {
      if (cancelled) {
        gltf.scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry?.dispose();
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const m of mats) m?.dispose();
          }
        });
        return;
      }

      const model = gltf.scene;
      // Offset Y slightly so tyre bottoms (-2.17m) rest cleanly at gearHeightOffset (-2.08m)
      model.position.set(0, 0.09, 0);

      // Material names belonging to the 5 built-in curved GLB decal meshes
      const DECAL_MAT_NAMES = new Set(['flag', 'ident', 'tailnumber', 'serial', 'cautiontag']);
      // Exterior flat-gray structural materials darkened to match tactical charcoal airframe
      const DARKEN_SOLID_MATS = new Set([
        'plain',
        'lip',
        'c727d86',
        'c444e57',
        'c4a545a',
      ]);
      // Interior landing gear bay/strut light metallic tones kept bright like reference photo
      const BRIGHT_BAY_MATS = new Set(['liner', 'cb9beba', 'c8e989e', 'c98a1a4', 'c858f90']);

      // ---- Procedural Low-Vis USMC VMFAT-501 #01 Decal Texture Builders ----
      const makeDecalTexture = (
        w: number,
        h: number,
        draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
      ): THREE.CanvasTexture => {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d')!;
        ctx.clearRect(0, 0, w, h);
        draw(ctx, w, h);
        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = maxAnisotropy;
        tex.needsUpdate = true;
        refs.disposables.push(tex);
        return tex;
      };

      const LOW_VIS_LIGHT = 'rgba(214, 220, 221, 0.90)';
      const LOW_VIS_MID = 'rgba(182, 190, 192, 0.78)';
      const LOW_VIS_DARK = 'rgba(34, 38, 40, 0.85)';

      const drawStarAndBar = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
        const cx = w / 2;
        const cy = h / 2;
        const r = h * 0.36;
        const barW = w * 0.42;
        const barH = r * 0.56;

        // Outer horizontal flank bars (low-vis tactical outline)
        ctx.fillStyle = LOW_VIS_DARK;
        ctx.fillRect(cx - barW, cy - barH / 2 - 4, barW * 2, barH + 8);
        ctx.fillStyle = LOW_VIS_LIGHT;
        ctx.fillRect(cx - barW + 4, cy - barH / 2, barW * 2 - 8, barH);
        // Inner dark divider stripe inside bars
        ctx.fillStyle = LOW_VIS_DARK;
        ctx.fillRect(cx - barW + 6, cy - barH * 0.16, barW * 2 - 12, barH * 0.32);

        // Central roundel circle
        ctx.beginPath();
        ctx.arc(cx, cy, r + 5, 0, Math.PI * 2);
        ctx.fillStyle = LOW_VIS_LIGHT;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(cx, cy, r - 4, 0, Math.PI * 2);
        ctx.fillStyle = LOW_VIS_DARK;
        ctx.fill();

        // Crisp 5-point star
        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
          const rad = i % 2 === 0 ? r * 0.86 : r * 0.34;
          const ang = -Math.PI / 2 + (i * Math.PI) / 5;
          const sx = cx + Math.cos(ang) * rad;
          const sy = cy + Math.sin(ang) * rad;
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.closePath();
        ctx.fillStyle = LOW_VIS_LIGHT;
        ctx.fill();
      };

      const roundelTex = makeDecalTexture(512, 256, drawStarAndBar);

      const makeStencilTex = (
        text: string,
        w: number,
        h: number,
        fontPx: number,
        tracking = 2
      ): THREE.CanvasTexture =>
        makeDecalTexture(w, h, (ctx, cw, ch) => {
          ctx.fillStyle = LOW_VIS_LIGHT;
          ctx.font = `700 ${fontPx}px "Chakra Petch", "JetBrains Mono", monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          if ('letterSpacing' in ctx) {
            (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${tracking}px`;
          }
          ctx.fillText(text, cw / 2, ch / 2 + 2);
        });

      const noseModexTex = makeStencilTex('01', 256, 128, 86, 4);
      const tailModexTex = makeStencilTex('01', 256, 128, 92, 6);
      const vmfatTex = makeStencilTex('VMFAT-501', 640, 148, 92, 5);
      const marinesTex = makeStencilTex('MARINES', 512, 128, 88, 6);
      const tailCodeTex = makeStencilTex('WF', 384, 160, 118, 12);
      const tailEmblemTex = makeDecalTexture(384, 256, (ctx, cw, ch) => {
        // Low-vis Warlords wing shield emblem + MARINES label
        ctx.strokeStyle = LOW_VIS_MID;
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.moveTo(cw * 0.18, ch * 0.24);
        ctx.lineTo(cw * 0.82, ch * 0.24);
        ctx.lineTo(cw * 0.72, ch * 0.54);
        ctx.lineTo(cw * 0.5, ch * 0.68);
        ctx.lineTo(cw * 0.28, ch * 0.54);
        ctx.closePath();
        ctx.stroke();

        ctx.fillStyle = LOW_VIS_LIGHT;
        ctx.font = '700 54px "Chakra Petch", "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('MARINES', cw / 2, ch * 0.84);
      });
      const dangerIntakeTex = makeStencilTex('DANGER JET INTAKE', 512, 112, 42, 3);

      // Erase the two baked-in wing crescent-and-star roundels from the 2048x2048 paint texture
      const cleanWingRoundels = (sourceTex: THREE.Texture): THREE.CanvasTexture | null => {
        const img = sourceTex.image as HTMLImageElement | HTMLCanvasElement | ImageBitmap | undefined;
        if (!img) return null;
        const w = 'naturalWidth' in img && img.naturalWidth ? img.naturalWidth : img.width;
        const h = 'naturalHeight' in img && img.naturalHeight ? img.naturalHeight : img.height;
        if (!w || !h) return null;

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        ctx.drawImage(img as CanvasImageSource, 0, 0, w, h);

        // Exact pixel centers measured from 1_paint.png (2048x2048): L=(542,1224), R=(1512,1224)
        const sx = w / 2048;
        const sy = h / 2048;
        const spots = [
          { cx: 542 * sx, cy: 1224 * sy, r: 32 * sx, srcDy: 74 * sy },
          { cx: 1512 * sx, cy: 1224 * sy, r: 32 * sx, srcDy: 74 * sy },
        ];

        for (const s of spots) {
          const patch = document.createElement('canvas');
          const size = Math.ceil(s.r * 2 + 4);
          patch.width = size;
          patch.height = size;
          const pctx = patch.getContext('2d');
          if (!pctx) continue;

          pctx.drawImage(
            canvas,
            s.cx - s.r,
            s.cy + s.srcDy - s.r,
            s.r * 2,
            s.r * 2,
            2,
            2,
            s.r * 2,
            s.r * 2
          );

          pctx.globalCompositeOperation = 'destination-in';
          const grad = pctx.createRadialGradient(
            size / 2,
            size / 2,
            s.r * 0.72,
            size / 2,
            size / 2,
            s.r
          );
          grad.addColorStop(0, 'rgba(0,0,0,1)');
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          pctx.fillStyle = grad;
          pctx.fillRect(0, 0, size, size);

          ctx.drawImage(patch, s.cx - s.r - 2, s.cy - s.r - 2);
        }

        const cleaned = new THREE.CanvasTexture(canvas);
        cleaned.colorSpace = sourceTex.colorSpace;
        cleaned.flipY = sourceTex.flipY;
        cleaned.wrapS = sourceTex.wrapS;
        cleaned.wrapT = sourceTex.wrapT;
        cleaned.anisotropy = maxAnisotropy;
        cleaned.needsUpdate = true;
        refs.disposables.push(cleaned);
        return cleaned;
      };

      // Cache modified materials so shared material instances aren't processed twice
      const processedMats = new Set<THREE.Material>();
      const parts: Record<string, THREE.Object3D> = {};

      // Deep matte tactical charcoal-slate gray matching the USMC VMFAT-501 #01 reference photo
      const darkR = 0.32;
      const darkG = 0.34;
      const darkB = 0.355;

      model.traverse((child) => {
        if (child.name) parts[child.name] = child;
        if (!(child instanceof THREE.Mesh)) return;

        const mats = Array.isArray(child.material) ? child.material : [child.material];
        const isDecal = mats.some(
          (m) => m && DECAL_MAT_NAMES.has((m.name || '').toLowerCase())
        );

        if (isDecal) {
          child.visible = true;
          child.castShadow = false;
          child.receiveShadow = false;
          if (child.geometry) refs.disposables.push(child.geometry);
        } else {
          child.castShadow = true;
          child.receiveShadow = true;
          if (child.geometry) refs.disposables.push(child.geometry);
        }

        for (const mat of mats) {
          if (!mat || processedMats.has(mat)) continue;
          processedMats.add(mat);
          refs.disposables.push(mat);

          if (mat instanceof THREE.MeshStandardMaterial) {
            mat.envMapIntensity = 1.05;
            const maps = [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap, mat.emissiveMap];
            for (const tex of maps) {
              if (tex) {
                tex.anisotropy = maxAnisotropy;
                refs.disposables.push(tex);
              }
            }
            const mName = (mat.name || '').toLowerCase();

            if (DECAL_MAT_NAMES.has(mName)) {
              // Replace built-in curved GLB decal meshes with crisp USMC VMFAT-501 #01 markings
              const texMap: Record<string, THREE.CanvasTexture> = {
                ident: roundelTex,
                cautiontag: noseModexTex,
                serial: tailModexTex,
                tailnumber: tailCodeTex,
                flag: tailEmblemTex,
              };
              const targetTex = texMap[mName];
              if (targetTex) {
                mat.map = targetTex;
              }
              mat.color.setHex(0xffffff);
              mat.transparent = true;
              mat.alphaTest = 0.04;
              mat.depthWrite = false;
              mat.polygonOffset = true;
              mat.polygonOffsetFactor = -2;
              mat.polygonOffsetUnits = -2;
              mat.roughness = 0.72;
              mat.metalness = 0.06;
              mat.side = THREE.DoubleSide;
            } else if (mName === 'varnish' || mName.includes('glass')) {
              mat.transparent = true;
              mat.opacity = 0.56;
              mat.roughness = 0.08;
              mat.metalness = 0.28;
              mat.envMapIntensity = 1.75;
              mat.depthWrite = false;
            } else if (mName === 'paint') {
              // Clean old crescent-and-star wing roundels & apply tactical matte charcoal-slate tint
              if (mat.map) {
                const cleaned = cleanWingRoundels(mat.map);
                if (cleaned) mat.map = cleaned;
              }
              mat.color.setRGB(darkR, darkG, darkB);
              mat.roughness = 0.62;
              mat.metalness = 0.22;
            } else if (mName === 'sidepaint' || mName === 'bellypaint') {
              // Tactical charcoal fuselage sides & belly with subtle slightly lighter nose radome
              mat.roughness = 0.62;
              mat.metalness = 0.22;
              mat.customProgramCacheKey = () => `f35b-vmfat501-charcoal-v2-${mName}`;
              mat.onBeforeCompile = (shader) => {
                shader.vertexShader = shader.vertexShader
                  .replace(
                    '#include <common>',
                    `#include <common>
                    varying float vF35LocalZ;`
                  )
                  .replace(
                    '#include <begin_vertex>',
                    `#include <begin_vertex>
                    vF35LocalZ = position.z;`
                  );
                shader.fragmentShader = shader.fragmentShader
                  .replace(
                    '#include <common>',
                    `#include <common>
                    varying float vF35LocalZ;`
                  )
                  .replace(
                    '#include <map_fragment>',
                    `#include <map_fragment>
                    float f35AftMask = smoothstep(-6.70, -6.45, vF35LocalZ);
                    vec3 f35NoseTint = vec3(0.41, 0.43, 0.445);
                    vec3 f35DarkTint = vec3(0.32, 0.34, 0.355);
                    diffuseColor.rgb *= mix(f35NoseTint, f35DarkTint, f35AftMask);`
                  );
              };
            } else if (BRIGHT_BAY_MATS.has(mName)) {
              // Keep gear wells, inner door liners, and landing gear struts crisp light-silver like the photo
              mat.color.multiplyScalar(1.08);
              mat.roughness = 0.48;
            } else if (DARKEN_SOLID_MATS.has(mName)) {
              mat.color.multiplyScalar(0.38);
            }

            mat.needsUpdate = true;
          }
        }
      });

      const rig = refs.glbRig;
      rig.root = model;
      rig.hull = parts.Hull ?? null;
      rig.wings = parts.Wings ?? null;
      rig.canopy = parts.Canopy ?? null;
      rig.hatch = parts.Hatch ?? null;
      rig.fan = parts.Fan ?? null;
      rig.nozzle = parts.Nozzle ?? null;
      rig.socket = parts.Socket ?? null;
      rig.flaps = [parts.Flap0, parts.Flap1].filter((o): o is THREE.Object3D => Boolean(o));
      rig.stabs = [parts.Stab0, parts.Stab1].filter((o): o is THREE.Object3D => Boolean(o));
      rig.rudders = [parts.Rudder0, parts.Rudder1].filter((o): o is THREE.Object3D => Boolean(o));
      rig.brakes = [parts.Brake0, parts.Brake1].filter((o): o is THREE.Object3D => Boolean(o));

      // Apply authentic hinge Euler rotation orders matching F-35B geometry
      for (const f of rig.flaps) f.rotation.reorder('YXZ');
      for (const r of rig.rudders) r.rotation.reorder('ZXY');

      // Reparent each retractable gear leg + wheel onto a pivot at its bay hinge
      // - Lengthens all 3 landing gear struts (+0.34m taller stance, tires rest flush at y = -2.51m)
      // - Keeps tyres strictly 1:1 unscaled inside `swing` (sibling of `strutWrap`) so wheels stay perfectly round!
      // - Shifts left/right main gear outward by ±0.44m (|x| = 1.73m) right beneath the fuselage-wing junction
      const EXTRA_CLEARANCE = 0.34;
      const TARGET_WHEEL_BOTTOM_Y = -2.17 - EXTRA_CLEARANCE; // -2.51m
      const MAIN_OUTWARD_SHIFT = 0.44;
      const MAIN_BASE_Y = -0.44;

      rig.gear = [];
      model.updateMatrixWorld(true);
      for (let i = 0; i < 3; i++) {
        const leg = parts[`Leg${i}`];
        const wheel = parts[`Tyre${i}`];
        if (!leg || !wheel) continue;

        const isMain = i !== 0;
        const side = i === 1 ? -1 : i === 2 ? 1 : 0;
        const radius = isMain ? 0.374 : 0.31;
        const baseY = isMain ? MAIN_BASE_Y : leg.position.y;
        const origDrop = Math.max(0.1, leg.position.y - wheel.position.y);
        const targetAxleY = TARGET_WHEEL_BOTTOM_Y + radius;
        const newDrop = baseY - targetAxleY;
        const legScaleY = newDrop / origDrop;

        const pivot = new THREE.Group();
        pivot.position.set(
          leg.position.x + side * MAIN_OUTWARD_SHIFT,
          baseY,
          leg.position.z
        );
        model.add(pivot);

        const swing = new THREE.Group();
        pivot.add(swing);

        const strutWrap = new THREE.Group();
        strutWrap.scale.y = legScaleY;
        swing.add(strutWrap);

        leg.position.set(0, 0, 0);
        strutWrap.add(leg);

        // Attach tyre directly to swing (unscaled 1:1:1!) at exact lengthened axle height
        wheel.position.set(0, -newDrop, 0);
        swing.add(wheel);

        const doors = [`Door${i}L`, `Door${i}R`]
          .map((n) => parts[n])
          .filter((o): o is THREE.Object3D => Boolean(o));

        if (isMain) {
          for (const d of doors) {
            d.position.x += side * MAIN_OUTWARD_SHIFT;
            d.position.y += 0.25;
          }
        }

        rig.gear.push({
          pivot,
          swing,
          leg,
          wheel,
          baseY,
          radius,
          doors,
        });
      }

      // Central Internal Weapons Bay (flush under flat belly y=-1.07, |x|<=0.98m inside ±1.005m belly)
      // Holds all 4 internal MFD 3 stations: GBU-31 (bomb-4, bomb-8) & AIM-120D (mrm-5, mrm-7)
      // Automatically stays open in STOVL/HOVER mode and toggles via 'O' / PCD DOORS button
      const bayCenterZ = 0.65;
      const bayY = -1.07;
      const bayWidth = 1.96;
      const bayLen = 3.4;

      const bayOuterMat = new THREE.MeshStandardMaterial({
        color: 0x2c3032,
        roughness: 0.62,
        metalness: 0.22,
      });
      const bayInnerMat = new THREE.MeshStandardMaterial({
        color: 0xc2cbd4,
        roughness: 0.52,
        metalness: 0.25,
      });

      const bayDoorOuterGeo = new THREE.BoxGeometry(bayWidth * 0.5, 0.032, bayLen);
      const bayDoorInnerGeo = new THREE.BoxGeometry(bayWidth * 0.5 - 0.06, 0.018, bayLen - 0.12);
      refs.disposables.push(bayOuterMat, bayInnerMat, bayDoorOuterGeo, bayDoorInnerGeo);

      const glbTrack = <T extends { dispose: () => void }>(item: T): T => {
        refs.disposables.push(item);
        return item;
      };
      const glbWeaponMats = createWeaponMaterialSet(glbTrack);

      const glbBayLoadout = createBayLoadoutGroup(
        bayY,
        bayCenterZ,
        bayWidth,
        bayLen,
        glbWeaponMats,
        glbTrack
      );
      model.add(glbBayLoadout.group);
      rig.bayMissiles = glbBayLoadout.group;
      rig.weaponMeshes = { ...glbBayLoadout.weaponMeshes };

      // Permanent LAU-128 wingtip launch rails & AIM-9X Sidewinders (srm-1 left, srm-11 right)
      // Exact GLB wingtip edge: maxX = ±5.35m, y = 0.050m, chord z = 1.56..3.15m
      for (const side of [-1, 1] as const) {
        const rail = createWingtipRail(side, glbWeaponMats, glbTrack);
        rail.position.set(side * 5.395, 0.05, 2.32);
        model.add(rail);

        const aim9x = createAim9xMissile(glbWeaponMats, glbTrack);
        aim9x.position.set(side * 5.515, 0.05, 2.02);
        model.add(aim9x);
        rig.weaponMeshes[side < 0 ? 'srm-1' : 'srm-11'] = aim9x;
      }

      // Sync refs to the active GLB weapon meshes for exact world-space launch origins
      refs.bayWeaponsGroup = glbBayLoadout.group;
      refs.weaponMeshes = rig.weaponMeshes;

      // Twin central hinged weapons bay doors (fold straight downward ±82° when open)
      const glbBayDoorLeft = new THREE.Group();
      glbBayDoorLeft.position.set(-bayWidth * 0.5, bayY, bayCenterZ);
      const bdlOuter = new THREE.Mesh(bayDoorOuterGeo, bayOuterMat);
      bdlOuter.position.set(bayWidth * 0.25, -0.012, 0);
      bdlOuter.castShadow = true;
      bdlOuter.receiveShadow = true;
      glbBayDoorLeft.add(bdlOuter);
      const bdlInner = new THREE.Mesh(bayDoorInnerGeo, bayInnerMat);
      bdlInner.position.set(bayWidth * 0.25, 0.008, 0);
      glbBayDoorLeft.add(bdlInner);
      model.add(glbBayDoorLeft);

      const glbBayDoorRight = new THREE.Group();
      glbBayDoorRight.position.set(bayWidth * 0.5, bayY, bayCenterZ);
      const bdrOuter = new THREE.Mesh(bayDoorOuterGeo, bayOuterMat);
      bdrOuter.position.set(-bayWidth * 0.25, -0.012, 0);
      bdrOuter.castShadow = true;
      bdrOuter.receiveShadow = true;
      glbBayDoorRight.add(bdrOuter);
      const bdrInner = new THREE.Mesh(bayDoorInnerGeo, bayInnerMat);
      bdrInner.position.set(-bayWidth * 0.25, 0.008, 0);
      glbBayDoorRight.add(bdrInner);
      model.add(glbBayDoorRight);

      rig.bayDoorLeft = glbBayDoorLeft;
      rig.bayDoorRight = glbBayDoorRight;

      // Centerline external GPU-9/A GAU-22/A 25mm gun pod mounted flush beneath belly (y = -1.07, z = 0.55)
      // Width (0.57m) and pylon (0.14m) clear both open internal weapons bay doors (x = ±0.74) & missiles (x = ±0.34).
      const glbGunPod = createGau22GunPod(maxAnisotropy, (item) => {
        refs.disposables.push(item);
        return item;
      });
      glbGunPod.group.position.set(0, bayY, 0.55);
      model.add(glbGunPod.group);
      rig.gunPod = glbGunPod.group;
      rig.gunBarrelCluster = glbGunPod.barrelCluster;
      rig.gunMuzzlePoint = glbGunPod.muzzlePoint;
      refs.gunPodGroup = glbGunPod.group;
      refs.gunBarrelCluster = glbGunPod.barrelCluster;
      refs.gunMuzzlePoint = glbGunPod.muzzlePoint;

      // Nose landing lamp mounted on front strut
      if (rig.gear[0]) {
        const lampGeo = new THREE.SphereGeometry(0.06, 10, 10);
        const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff6dc });
        refs.disposables.push(lampGeo, lampMat);
        const lamp = new THREE.Mesh(lampGeo, lampMat);
        lamp.position.set(0, -0.63, -0.104);
        rig.gear[0].leg.add(lamp);
        rig.landingLamp = lamp;
      }

      // Twin telescoping hydraulic LiftFan hatch actuator struts
      rig.struts = [];
      if (rig.hatch) {
        const barrelGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.2, 10);
        const rodGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.52, 10);
        const pinGeo = new THREE.SphereGeometry(0.026, 8, 8);
        const barrelMat = new THREE.MeshStandardMaterial({ color: 0x3b414a, roughness: 0.35, metalness: 0.85 });
        const rodMat = new THREE.MeshStandardMaterial({ color: 0xd9e1ea, roughness: 0.18, metalness: 0.96 });
        refs.disposables.push(barrelGeo, rodGeo, pinGeo, barrelMat, rodMat);

        for (const side of [-1, 1]) {
          const base = new THREE.Vector3(side * 0.5, 0.78, -2.62);
          const pin = new THREE.Vector3(side * 0.5, -0.09, -0.85);
          const tube = new THREE.Group();
          tube.position.copy(base);
          const barrel = new THREE.Mesh(barrelGeo, barrelMat);
          barrel.position.y = 0.1;
          tube.add(barrel);
          const rod = new THREE.Mesh(rodGeo, rodMat);
          rod.position.y = 0.36;
          tube.add(rod);
          model.add(tube);

          const pinBall = new THREE.Mesh(pinGeo, barrelMat);
          pinBall.position.copy(pin);
          rig.hatch.add(pinBall);

          rig.struts.push({ tube, rod, base, pin });
        }
      }

      // Wingtip navigation lights & white strobes mounted cleanly atop LAU-128 rail fairing
      rig.navLights = [];
      rig.strobeLights = [];
      const navGeo = new THREE.SphereGeometry(0.042, 8, 8);
      const strobeGeo = new THREE.SphereGeometry(0.048, 8, 8);
      const strobeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      refs.disposables.push(navGeo, strobeGeo, strobeMat);
      for (const side of [-1, 1]) {
        const navMat = new THREE.MeshBasicMaterial({ color: side === 1 ? 0x3affa6 : 0xff4237 });
        refs.disposables.push(navMat);
        const nav = new THREE.Mesh(navGeo, navMat);
        nav.scale.set(0.65, 0.65, 2.0);
        nav.position.set(side * 5.37, 0.125, 1.78);
        model.add(nav);
        rig.navLights.push(nav);

        const strobe = new THREE.Mesh(strobeGeo, strobeMat);
        strobe.position.set(side * 5.37, 0.125, 2.86);
        model.add(strobe);
        rig.strobeLights.push(strobe);
      }

      // ---- Raycast-aligned flush tactical decals (VMFAT-501, MARINES, wing roundels, slime lights, LiftFan intake) ----
      model.updateMatrixWorld(true);
      const raycaster = new THREE.Raycaster();
      const tmpNormal = new THREE.Vector3();
      const upVec = new THREE.Vector3(0, 1, 0);

      const makeDecalMat = (map: THREE.CanvasTexture): THREE.MeshStandardMaterial => {
        const m = new THREE.MeshStandardMaterial({
          map,
          color: 0xffffff,
          transparent: true,
          alphaTest: 0.04,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -3,
          polygonOffsetUnits: -3,
          roughness: 0.7,
          metalness: 0.06,
          side: THREE.DoubleSide,
        });
        refs.disposables.push(m);
        return m;
      };

      const vmfatMat = makeDecalMat(vmfatTex);
      const marinesMat = makeDecalMat(marinesTex);
      const wingRoundelMat = makeDecalMat(roundelTex);
      const slimeMat = new THREE.MeshBasicMaterial({
        color: 0xaef4ff,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      refs.disposables.push(slimeMat);

      const placeHullDecal = (
        target: THREE.Object3D | null,
        side: -1 | 1,
        y: number,
        z: number,
        w: number,
        h: number,
        mat: THREE.Material
      ) => {
        if (!target) return;
        const origin = new THREE.Vector3(side * 4.5, y + model.position.y, z);
        const dir = new THREE.Vector3(-side, 0, 0);
        raycaster.set(origin, dir);
        const hits = raycaster.intersectObject(target, true).filter((hit) => hit.point.x * side > 1.15);
        if (!hits.length) return;
        const hit = hits[0];
        if (!hit.face) return;

        tmpNormal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld).normalize();
        if (tmpNormal.x * side < 0) tmpNormal.negate();

        // Build exact tangent basis: decal +X runs forward-to-aft cleanly on BOTH left and right sides
        const rightAxis = new THREE.Vector3().crossVectors(upVec, tmpNormal).normalize();
        const trueUp = new THREE.Vector3().crossVectors(tmpNormal, rightAxis).normalize();
        const basis = new THREE.Matrix4().makeBasis(rightAxis, trueUp, tmpNormal);

        const geo = new THREE.PlaneGeometry(w, h);
        refs.disposables.push(geo);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(
          hit.point.x + tmpNormal.x * 0.018,
          hit.point.y - model.position.y + tmpNormal.y * 0.018,
          hit.point.z + tmpNormal.z * 0.018
        );
        mesh.quaternion.setFromRotationMatrix(basis);
        model.add(mesh);
      };

      const placeWingDecal = (
        target: THREE.Object3D | null,
        x: number,
        z: number,
        fromTop: boolean,
        w: number,
        h: number,
        mat: THREE.Material
      ) => {
        if (!target) return;
        const origin = new THREE.Vector3(x, fromTop ? 2.5 : -2.5, z);
        const dir = new THREE.Vector3(0, fromTop ? -1 : 1, 0);
        raycaster.set(origin, dir);
        const hits = raycaster.intersectObject(target, true);
        if (!hits.length) return;
        const hit = hits[0];
        if (!hit.face) return;

        tmpNormal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld).normalize();
        if ((fromTop && tmpNormal.y < 0) || (!fromTop && tmpNormal.y > 0)) tmpNormal.negate();

        const xAxis = new THREE.Vector3(1, 0, 0);
        const yAxis = new THREE.Vector3().crossVectors(tmpNormal, xAxis).normalize();
        const orthoX = new THREE.Vector3().crossVectors(yAxis, tmpNormal).normalize();
        const basis = new THREE.Matrix4().makeBasis(orthoX, yAxis, tmpNormal);

        const geo = new THREE.PlaneGeometry(w, h);
        refs.disposables.push(geo);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(
          hit.point.x + tmpNormal.x * 0.016,
          hit.point.y - model.position.y + tmpNormal.y * 0.016,
          hit.point.z + tmpNormal.z * 0.016
        );
        mesh.quaternion.setFromRotationMatrix(basis);
        model.add(mesh);
      };

      // Left & right fuselage squadron/branch markings + pale cyan-white slime strips
      for (const side of [-1, 1] as const) {
        placeHullDecal(rig.hull, side, -0.14, -1.08, 1.38, 0.32, vmfatMat);
        placeHullDecal(rig.hull, side, -0.12, 2.38, 0.96, 0.24, marinesMat);
        placeHullDecal(rig.hull, side, 0.02, -2.18, 0.44, 0.048, slimeMat);
      }

      // Upper & lower low-vis US Star-and-Bar wing roundels
      placeWingDecal(rig.wings, -3.28, 1.38, true, 1.48, 0.74, wingRoundelMat);
      placeWingDecal(rig.wings, 3.28, 1.38, true, 1.48, 0.74, wingRoundelMat);
      placeWingDecal(rig.wings, -3.28, 1.38, false, 1.48, 0.74, wingRoundelMat);
      placeWingDecal(rig.wings, 3.28, 1.38, false, 1.48, 0.74, wingRoundelMat);

      // DANGER JET INTAKE stencil on underside of LiftFan hatch (visible when open in STOVL/HOVER)
      if (rig.hatch) {
        const hatchStencilMat = makeDecalMat(dangerIntakeTex);
        const hatchStencilGeo = new THREE.PlaneGeometry(0.86, 0.19);
        refs.disposables.push(hatchStencilGeo);
        const hatchStencil = new THREE.Mesh(hatchStencilGeo, hatchStencilMat);
        hatchStencil.rotation.set(Math.PI / 2, 0, Math.PI);
        hatchStencil.position.set(0, -0.175, -1.18);
        rig.hatch.add(hatchStencil);
      }

      refs.glbContainer.add(model);
      refs.proceduralBodyGroup.visible = false;

      // Align dynamic afterburner plume & LiftFan downwash plume right to the GLB 3BSM Nozzle & LiftFan bay
      refs.nozzlePivot.position.set(0, -0.14 + 0.09, 4.48);
      for (const child of refs.nozzlePivot.children) {
        if (child !== refs.mainPlume && child !== refs.mainPlumeInner) {
          child.visible = false;
        }
      }
      refs.liftFanPlume.position.set(0, -4.15, -3.1);

      rig.ready = true;
      onLoaded?.();
    },
    undefined,
    (err) => {
      if (!cancelled) {
        console.warn('No se pudo cargar /assets/models/f35b-vtol.glb, usando modelo procedural.', err);
        onError?.(err);
      }
    }
  );

  return () => {
    cancelled = true;
  };
}
