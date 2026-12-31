import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  CameraMode,
  CameraViewPreset,
  CARRIER_DIMS,
  ControlInputs,
  FlightMode,
  RadarMode,
  ScenarioId,
  TelemetrySnapshot,
  TimeOfDay,
} from './types';
import { F35BFlightPhysics } from './flightPhysics';
import { EngineAudio } from './sound';
import { buildF35BModel, F35BVisualRefs, loadExternalF35Glb } from './models/f35bModel';
import { buildWorldModels, WorldRefs } from './models/worldModels';
import { createContactShadowTexture, createOceanBumpTexture, createRadialGlowTexture } from './proceduralTextures';

const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _camTargetPos = new THREE.Vector3();
const _camLookAt = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _offset = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _skyTop = new THREE.Color();
const _skyHorizon = new THREE.Color();
const _fogColor = new THREE.Color();
const _oceanColor = new THREE.Color();
const _strutEnd = new THREE.Vector3();
const _strutDir = new THREE.Vector3();
const _upAxis = new THREE.Vector3(0, 1, 0);
const _muzzleWorldPos = new THREE.Vector3();
const GUN_CLUSTER_REST_Z = -0.91;

interface SkyPalette {
  top: THREE.Color;
  horizon: THREE.Color;
  fog: THREE.Color;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  ocean: THREE.Color;
  starsOpacity: number;
  exposure: number;
}

const SKY_PALETTES: Record<TimeOfDay, SkyPalette> = {
  day: {
    top: new THREE.Color(0x2864a8),
    horizon: new THREE.Color(0xb8d4ea),
    fog: new THREE.Color(0xb0cde4),
    sunDir: new THREE.Vector3(0.48, 0.56, -0.68).normalize(),
    sunColor: new THREE.Color(0xfff4df),
    sunIntensity: 2.2,
    hemiSky: new THREE.Color(0x9ec9f2),
    hemiGround: new THREE.Color(0x3a4a5c),
    hemiIntensity: 1.05,
    ocean: new THREE.Color(0x164463),
    starsOpacity: 0.0,
    exposure: 1.08,
  },
  sunset: {
    top: new THREE.Color(0x1a2847),
    horizon: new THREE.Color(0xe68a5c),
    fog: new THREE.Color(0xc87d63),
    sunDir: new THREE.Vector3(-0.35, 0.14, -0.92).normalize(),
    sunColor: new THREE.Color(0xff9c5a),
    sunIntensity: 2.1,
    hemiSky: new THREE.Color(0x7c6fa0),
    hemiGround: new THREE.Color(0x332b30),
    hemiIntensity: 0.85,
    ocean: new THREE.Color(0x192d45),
    starsOpacity: 0.25,
    exposure: 1.05,
  },
  night: {
    top: new THREE.Color(0x04070d),
    horizon: new THREE.Color(0x101c2d),
    fog: new THREE.Color(0x0c1522),
    sunDir: new THREE.Vector3(0.28, 0.42, -0.86).normalize(),
    sunColor: new THREE.Color(0x88a8d8),
    sunIntensity: 0.65,
    hemiSky: new THREE.Color(0x1c2b42),
    hemiGround: new THREE.Color(0x0b0f14),
    hemiIntensity: 0.52,
    ocean: new THREE.Color(0x07131f),
    starsOpacity: 0.95,
    exposure: 1.15,
  },
};

export const ORBIT_MIN_DIST = 6.2;
export const ORBIT_MAX_DIST = 72.0;
export const ORBIT_DEFAULT_DIST = 19.5;

const ORBIT_PRESETS: Record<CameraViewPreset, { yaw: number; pitch: number; dist: number }> = {
  hero: { yaw: -Math.PI * 0.72, pitch: 0.22, dist: ORBIT_DEFAULT_DIST },
  front: { yaw: Math.PI, pitch: 0.06, dist: 18.0 },
  left: { yaw: -Math.PI / 2, pitch: 0.05, dist: 19.0 },
  right: { yaw: Math.PI / 2, pitch: 0.05, dist: 19.0 },
  rear: { yaw: 0, pitch: 0.08, dist: 17.5 },
  top: { yaw: Math.PI / 2, pitch: 1.24, dist: 23.0 },
  stovl: { yaw: Math.PI * 0.36, pitch: 0.16, dist: 14.5 },
};

const shortestAngleDelta = (from: number, to: number): number => {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
};

export class CockpitEngine {
  private container: HTMLElement;
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;
  private pmremGenerator!: THREE.PMREMGenerator;
  private envMapTex!: THREE.Texture;

  private physics = new F35BFlightPhysics();
  public audio = new EngineAudio();
  private f35!: F35BVisualRefs;
  private world!: WorldRefs;

  private skyMat!: THREE.ShaderMaterial;
  private oceanMat!: THREE.MeshStandardMaterial;
  private oceanBumpTex!: THREE.CanvasTexture;
  private starsMat!: THREE.PointsMaterial;
  private sunLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private contactShadow!: THREE.Mesh;
  private downwashPoints!: THREE.Points;
  private downwashVel: Float32Array = new Float32Array(0);
  private downwashAge: Float32Array = new Float32Array(0);

  private cameraMode: CameraMode = 'cockpit';
  private cameraPreset: CameraViewPreset = 'hero';
  private autoRotate = true;
  private surfaceTest = false;
  private surfaceTestTime = 0;
  private presetTransitionActive = false;
  private timeOfDay: TimeOfDay = 'day';
  private dasNightMode = false;
  private paused = false;

  // Manual look / orbit offsets (relative to aircraft heading in orbit mode)
  private lookYaw = 0;
  private lookPitch = 0;
  private orbitYaw = ORBIT_PRESETS.hero.yaw;
  private orbitPitch = ORBIT_PRESETS.hero.pitch;
  private orbitDist = ORBIT_PRESETS.hero.dist;
  private targetOrbitYaw = ORBIT_PRESETS.hero.yaw;
  private targetOrbitPitch = ORBIT_PRESETS.hero.pitch;
  private targetOrbitDist = ORBIT_PRESETS.hero.dist;
  private isDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private activePointers = new Map<number, { x: number; y: number }>();
  private lastPinchDist: number | null = null;

  // Virtual touch/button control overrides (merged with keyboard)
  private virtualInputs: ControlInputs = {
    pitch: 0,
    roll: 0,
    yaw: 0,
    throttleDelta: 0,
    nozzleDelta: 0,
  };
  private keys = new Set<string>();

  private frameId = 0;
  private lastFrameMs = 0;
  private elapsed = 0;
  private lastEmitMs = 0;
  private onTelemetry: (snap: TelemetrySnapshot) => void;
  private disposed = false;

  private cancelGlbLoad: (() => void) | null = null;
  private disposables: Array<{ dispose: () => void }> = [];
  private activeProjectiles: Array<{
    group: THREE.Group;
    vel: THREE.Vector3;
    age: number;
    life: number;
    kind: 'missile' | 'bomb' | 'gun';
  }> = [];
  private projBodyGeo!: THREE.CylinderGeometry;
  private projFlameGeo!: THREE.ConeGeometry;
  private projBombGeo!: THREE.CapsuleGeometry;
  private projBombBandGeo!: THREE.CylinderGeometry;
  private projFinGeo!: THREE.BoxGeometry;
  private projTracerGeo!: THREE.CylinderGeometry;
  private projBodyMat!: THREE.MeshStandardMaterial;
  private projBombMat!: THREE.MeshStandardMaterial;
  private projBandMat!: THREE.MeshStandardMaterial;
  private projFinMat!: THREE.MeshStandardMaterial;
  private projFlameMat!: THREE.MeshBasicMaterial;
  private projTracerMat!: THREE.MeshBasicMaterial;

  // Interactive 3D MFD FX: muzzle flash, flares/chaff, wingtip fuel dump mist, EOTS laser beam, shake
  private muzzleFlashMesh!: THREE.Mesh;
  private muzzleFlashTimer = 0;
  private gunBarrelSpinVel = 0;
  private gunBarrelRecoil = 0;
  private eotsLaserLine!: THREE.Line;
  private eotsGlintMesh!: THREE.Mesh;
  private fuelDumpPoints!: THREE.Points;
  private fuelDumpVel!: Float32Array;
  private fuelDumpAge!: Float32Array;
  private cmParticles: Array<{
    mesh: THREE.Mesh;
    vel: THREE.Vector3;
    age: number;
    life: number;
    kind: 'flare' | 'chaff';
  }> = [];
  private flareGeo!: THREE.SphereGeometry;
  private chaffGeo!: THREE.BoxGeometry;
  private flareMat!: THREE.MeshBasicMaterial;
  private chaffMat!: THREE.MeshBasicMaterial;
  private cameraShake = 0;

  constructor(container: HTMLElement, onTelemetry: (snap: TelemetrySnapshot) => void) {
    this.container = container;
    this.onTelemetry = onTelemetry;

    // Detect software WebGL by renderer string (never UA)
    this.isSoftwareGl = (() => {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    this.initScene();
    this.bindEvents();
    this.applyTimeOfDay('day', true);
    this.emitTelemetry(true);

    this.lastFrameMs = performance.now();
    this.scheduleNextFrame();
  }

  private track<T extends { dispose: () => void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  private initScene(): void {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);

    const renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !this.isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(width, height);
    this.renderer = renderer;

    this.container.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0xb0cde4, 0.000145);
    this.scene = scene;

    // Studio environment map for PBR metal/glass reflections (on every device)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    this.pmremGenerator = pmremGenerator;
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    this.envMapTex = envTarget.texture;
    scene.environment = this.envMapTex;

    const camera = new THREE.PerspectiveCamera(60, width / height, 0.25, 28000);
    this.camera = camera;

    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    // Lighting rig (warm sun key + cool hemisphere fill)
    const hemiLight = new THREE.HemisphereLight(0x9ec9f2, 0x3a4a5c, 1.05);
    scene.add(hemiLight);
    this.hemiLight = hemiLight;

    const sunLight = new THREE.DirectionalLight(0xfff4df, 2.2);
    sunLight.position.set(160, 190, -220);
    sunLight.castShadow = !this.isSoftwareGl;
    sunLight.shadow.mapSize.width = 1024;
    sunLight.shadow.mapSize.height = 1024;
    sunLight.shadow.camera.near = 20;
    sunLight.shadow.camera.far = 520;
    const d = 140;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.02;
    scene.add(sunLight);
    scene.add(sunLight.target);
    this.sunLight = sunLight;

    // Sky Dome Shader
    const skyGeo = this.track(new THREE.SphereGeometry(22000, 32, 20));
    const skyMat = this.track(
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          uTopColor: { value: SKY_PALETTES.day.top.clone() },
          uHorizonColor: { value: SKY_PALETTES.day.horizon.clone() },
          uSunDir: { value: SKY_PALETTES.day.sunDir.clone() },
          uSunColor: { value: SKY_PALETTES.day.sunColor.clone() },
        },
        vertexShader: `
          varying vec3 vWorldDir;
          void main() {
            vec4 worldPos = modelMatrix * vec4(position, 1.0);
            vWorldDir = normalize(position);
            gl_Position = projectionMatrix * viewMatrix * worldPos;
          }
        `,
        fragmentShader: `
          varying vec3 vWorldDir;
          uniform vec3 uTopColor;
          uniform vec3 uHorizonColor;
          uniform vec3 uSunDir;
          uniform vec3 uSunColor;
          void main() {
            float h = clamp(vWorldDir.y, 0.0, 1.0);
            vec3 sky = mix(uHorizonColor, uTopColor, pow(h, 0.52));
            float sunDot = max(dot(normalize(vWorldDir), normalize(uSunDir)), 0.0);
            float halo = pow(sunDot, 12.0) * 0.25;
            float disc = smoothstep(0.997, 0.9992, sunDot) * 1.4;
            sky += uSunColor * (halo + disc);
            gl_FragColor = vec4(sky, 1.0);
          }
        `,
      })
    );
    this.skyMat = skyMat;
    scene.add(new THREE.Mesh(skyGeo, skyMat));

    // Stars (visible at sunset/night)
    const starCount = 450;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.48;
      const r = 18500;
      starPos[i * 3] = Math.sin(phi) * Math.cos(theta) * r;
      starPos[i * 3 + 1] = Math.cos(phi) * r;
      starPos[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * r;
    }
    const starsGeo = this.track(new THREE.BufferGeometry());
    starsGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starsMat = this.track(
      new THREE.PointsMaterial({
        color: 0xe6f0ff,
        size: 38,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        sizeAttenuation: true,
      })
    );
    this.starsMat = starsMat;
    scene.add(new THREE.Points(starsGeo, starsMat));

    // Expansive Ocean Plane extending past fog horizon
    const oceanBump = this.track(createOceanBumpTexture());
    this.oceanBumpTex = oceanBump;
    const oceanGeo = this.track(new THREE.PlaneGeometry(42000, 42000, 1, 1));
    oceanGeo.rotateX(-Math.PI / 2);
    const oceanMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x164463,
        roughness: 0.24,
        metalness: 0.55,
        bumpMap: oceanBump,
        bumpScale: 0.85,
      })
    );
    this.oceanMat = oceanMat;
    const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
    oceanMesh.position.y = 0;
    oceanMesh.receiveShadow = true;
    scene.add(oceanMesh);

    // Build World (LHD carrier, destroyer, islands, clouds, approach gates)
    this.world = buildWorldModels(maxAniso);
    scene.add(this.world.group);

    // Build F-35B Lightning II model (procedural fallback renders immediately while .glb loads)
    this.f35 = buildF35BModel(maxAniso, this.isSoftwareGl);
    scene.add(this.f35.root);
    this.cancelGlbLoad = loadExternalF35Glb(
      this.f35,
      maxAniso,
      () => {
        this.physics.setNotice('F-35B VTOL 3D model (.glb) loaded', 'good', 2.8);
        this.emitTelemetry(true);
      },
      () => {
        this.physics.setNotice('Using procedural fallback 3D model', 'info', 2.8);
        this.emitTelemetry(true);
      }
    );

    // Grounded soft radial contact shadow underneath jet on deck
    const shadowTex = this.track(createContactShadowTexture());
    const shadowMat = this.track(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
      })
    );
    const shadowGeo = this.track(new THREE.PlaneGeometry(14, 18));
    shadowGeo.rotateX(-Math.PI / 2);
    this.contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    this.contactShadow.position.y = CARRIER_DIMS.deckHeightY + 0.08;
    scene.add(this.contactShadow);

    // Downwash spray/heat-haze particle ring for STOVL hover near deck or sea
    const pCount = 90;
    const pPos = new Float32Array(pCount * 3);
    this.downwashVel = new Float32Array(pCount * 3);
    this.downwashAge = new Float32Array(pCount);
    for (let i = 0; i < pCount; i++) {
      this.downwashAge[i] = Math.random();
    }
    const pGeo = this.track(new THREE.BufferGeometry());
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    const puffTex = this.track(createRadialGlowTexture('rgba(226,240,255,0.85)', 'rgba(180,210,235,0.2)'));
    const pMat = this.track(
      new THREE.PointsMaterial({
        map: puffTex,
        size: 8.5,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      })
    );
    this.downwashPoints = new THREE.Points(pGeo, pMat);
    this.downwashPoints.frustumCulled = false;
    scene.add(this.downwashPoints);

    // Shared lightweight geometries/materials for launched missiles, bombs, and gun tracers
    this.projBodyGeo = this.track(new THREE.CylinderGeometry(0.075, 0.075, 2.55, 10));
    this.projBodyGeo.rotateX(Math.PI / 2);
    this.projFlameGeo = this.track(new THREE.ConeGeometry(0.22, 3.4, 8));
    this.projFlameGeo.rotateX(Math.PI / 2);
    this.projBombGeo = this.track(new THREE.CapsuleGeometry(0.145, 1.55, 6, 12));
    this.projBombGeo.rotateX(Math.PI / 2);
    this.projBombBandGeo = this.track(new THREE.CylinderGeometry(0.15, 0.15, 0.08, 12));
    this.projBombBandGeo.rotateX(Math.PI / 2);
    this.projFinGeo = this.track(new THREE.BoxGeometry(0.38, 0.018, 0.3));
    this.projTracerGeo = this.track(new THREE.CylinderGeometry(0.045, 0.045, 4.2, 5));
    this.projTracerGeo.rotateX(Math.PI / 2);
    this.projBodyMat = this.track(new THREE.MeshStandardMaterial({ color: 0xd6dde3, metalness: 0.28, roughness: 0.34 }));
    this.projBombMat = this.track(new THREE.MeshStandardMaterial({ color: 0x4b543f, metalness: 0.16, roughness: 0.72 }));
    this.projBandMat = this.track(new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.08, roughness: 0.55 }));
    this.projFinMat = this.track(new THREE.MeshStandardMaterial({ color: 0x2f3740, metalness: 0.65, roughness: 0.46 }));
    this.projFlameMat = this.track(
      new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    this.projTracerMat = this.track(
      new THREE.MeshBasicMaterial({ color: 0xfff08a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false })
    );

    // GAU-22/A muzzle flash orb anchored to the rotating 4-barrel pod tip
    const muzzleGeo = this.track(new THREE.SphereGeometry(0.42, 10, 8));
    const muzzleMat = this.track(
      new THREE.MeshBasicMaterial({ color: 0xfff0a8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    this.muzzleFlashMesh = new THREE.Mesh(muzzleGeo, muzzleMat);
    this.muzzleFlashMesh.visible = false;
    scene.add(this.muzzleFlashMesh);

    // Active EOTS Laser Designator beam + nose pod lock glint (synced with MFD 4 FLIR lock)
    const laserGeo = this.track(new THREE.BufferGeometry());
    laserGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    const laserMat = this.track(
      new THREE.LineBasicMaterial({ color: 0x39ff14, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending })
    );
    this.eotsLaserLine = new THREE.Line(laserGeo, laserMat);
    this.eotsLaserLine.frustumCulled = false;
    this.eotsLaserLine.visible = false;
    scene.add(this.eotsLaserLine);

    const glintGeo = this.track(new THREE.SphereGeometry(0.28, 8, 8));
    const glintMat = this.track(
      new THREE.MeshBasicMaterial({ color: 0x39ff14, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    this.eotsGlintMesh = new THREE.Mesh(glintGeo, glintMat);
    this.eotsGlintMesh.visible = false;
    scene.add(this.eotsGlintMesh);

    // Dual wingtip fuel dump vapor streams (synced with MFD 5 DUMP)
    const dCount = 72;
    const dPos = new Float32Array(dCount * 3);
    this.fuelDumpVel = new Float32Array(dCount * 3);
    this.fuelDumpAge = new Float32Array(dCount);
    for (let i = 0; i < dCount; i++) {
      this.fuelDumpAge[i] = Math.random();
    }
    const dGeo = this.track(new THREE.BufferGeometry());
    dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
    const dumpTex = this.track(createRadialGlowTexture('rgba(210,248,255,0.9)', 'rgba(140,210,235,0.18)'));
    const dMat = this.track(
      new THREE.PointsMaterial({
        map: dumpTex,
        size: 3.4,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
      })
    );
    this.fuelDumpPoints = new THREE.Points(dGeo, dMat);
    this.fuelDumpPoints.frustumCulled = false;
    this.fuelDumpPoints.visible = false;
    scene.add(this.fuelDumpPoints);

    // Shared geometries/materials for 3D flare & chaff countermeasures
    this.flareGeo = this.track(new THREE.SphereGeometry(0.32, 8, 8));
    this.chaffGeo = this.track(new THREE.BoxGeometry(0.45, 0.08, 0.45));
    this.flareMat = this.track(
      new THREE.MeshBasicMaterial({ color: 0xffaa33, transparent: true, opacity: 0.96, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    this.chaffMat = this.track(
      new THREE.MeshBasicMaterial({ color: 0xd8f3ff, transparent: true, opacity: 0.85 })
    );

    // Pre-compile shaders on hardware GPUs
    if (!this.isSoftwareGl) {
      renderer.compile(scene, camera);
    }
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);

    const dom = this.renderer.domElement;
    dom.style.touchAction = 'none';
    dom.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
    dom.addEventListener('wheel', this.handleWheel, { passive: false });
    dom.addEventListener('webglcontextlost', this.handleContextLost);
    dom.addEventListener('webglcontextrestored', this.handleContextRestored);
  }

  private handleResize = (): void => {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const code = e.code;
    this.audio.unlock();

    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }

    const wasDown = this.keys.has(code);
    this.keys.add(code);
    if (wasDown) return;

    if (code === 'KeyG') {
      this.physics.toggleGear();
      this.audio.playTone('gear');
    } else if (code === 'KeyB') {
      this.physics.toggleAirbrake();
      this.audio.playTone('click');
    } else if (code === 'KeyV') {
      const next: FlightMode = this.physics.flightMode === 'CTOL' ? 'STOVL' : 'CTOL';
      this.physics.setFlightMode(next);
      this.audio.playTone('mode');
    } else if (code === 'KeyH') {
      const next: FlightMode = this.physics.flightMode === 'HOVER' ? 'STOVL' : 'HOVER';
      this.physics.setFlightMode(next);
      this.audio.playTone('mode');
    } else if (code === 'KeyC') {
      this.cycleCameraMode();
    } else if (code === 'KeyN') {
      this.toggleDasNightMode();
    } else if (code === 'KeyM') {
      this.audio.toggleMute();
    } else if (code === 'KeyP') {
      this.paused = !this.paused;
    } else if (code === 'KeyO') {
      this.physics.toggleBay();
      this.audio.playTone('click');
    } else if (code === 'Digit1') {
      this.setCameraPreset('front');
    } else if (code === 'Digit2') {
      this.setCameraPreset('left');
    } else if (code === 'Digit3') {
      this.setCameraPreset('right');
    } else if (code === 'Digit4') {
      this.setCameraPreset('rear');
    } else if (code === 'Digit5') {
      this.setCameraPreset('top');
    } else if (code === 'Digit6') {
      this.setCameraPreset('stovl');
    } else if (code === 'KeyT' || (code === 'Space' && this.cameraMode === 'orbit')) {
      this.toggleAutoRotate();
    } else if (code === 'KeyK') {
      this.toggleSurfaceTest();
    } else if (code === 'KeyL') {
      this.toggleLiftFanDoor();
    } else if (
      (code === 'Equal' || code === 'NumpadAdd' || e.key === '+') &&
      this.cameraMode !== 'cockpit'
    ) {
      e.preventDefault();
      this.zoomOrbit(-this.targetOrbitDist * 0.22);
    } else if (
      (code === 'Minus' || code === 'NumpadSubtract' || e.key === '-') &&
      this.cameraMode !== 'cockpit'
    ) {
      e.preventDefault();
      this.zoomOrbit(this.targetOrbitDist * 0.26);
    } else if (code === 'Digit0' && this.cameraMode === 'orbit') {
      this.setOrbitDist(ORBIT_DEFAULT_DIST);
    } else if (code === 'KeyJ' || code === 'Enter') {
      this.fireSelectedWeapon();
      return;
    }
    this.emitTelemetry(true);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.audio.unlock();
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.isDragging = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      this.lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    }
    if (this.cameraMode === 'orbit') {
      // Cancel preset transition and auto-rotate so camera never fights manual drag
      this.presetTransitionActive = false;
      if (this.autoRotate) {
        this.autoRotate = false;
        this.emitTelemetry(true);
      }
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.activePointers.has(e.pointerId)) {
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // Two-finger pinch-to-zoom on touch screens
    if (this.activePointers.size === 2 && this.cameraMode !== 'cockpit') {
      const pts = Array.from(this.activePointers.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (this.lastPinchDist !== null && dist > 1) {
        const scale = this.lastPinchDist / dist;
        this.setOrbitDist(this.targetOrbitDist * scale);
      }
      this.lastPinchDist = dist;
      return;
    }

    if (!this.isDragging) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    if (this.cameraMode === 'cockpit') {
      this.lookYaw = THREE.MathUtils.clamp(this.lookYaw - dx * 0.0045, -1.25, 1.25);
      this.lookPitch = THREE.MathUtils.clamp(this.lookPitch - dy * 0.0038, -0.52, 0.82);
    } else {
      this.orbitYaw -= dx * 0.007;
      this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + dy * 0.006, -0.06, 1.32);
      this.targetOrbitYaw = this.orbitYaw;
      this.targetOrbitPitch = this.orbitPitch;
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    this.activePointers.delete(e.pointerId);
    if (this.activePointers.size < 2) {
      this.lastPinchDist = null;
    }
    if (this.activePointers.size === 0) {
      this.isDragging = false;
    }
  };

  private handleWheel = (e: WheelEvent): void => {
    if (this.cameraMode === 'cockpit') return;
    e.preventDefault();
    const factor = e.ctrlKey ? 0.0085 : 0.0024;
    const delta = e.deltaY * Math.max(4, this.targetOrbitDist) * factor;
    this.setOrbitDist(this.targetOrbitDist + delta);
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
  };

  private handleContextRestored = (): void => {
    this.lastFrameMs = performance.now();
    this.scheduleNextFrame();
  };

  // ---- PUBLIC CONTROLS FOR UI ----
  public loadScenario(id: ScenarioId): void {
    this.physics.loadScenario(id);
    this.lookYaw = 0;
    this.lookPitch = 0;
    this.audio.playTone('mode');
    this.emitTelemetry(true);
  }

  public setFlightMode(mode: FlightMode): void {
    this.audio.unlock();
    this.physics.setFlightMode(mode);
    this.audio.playTone('mode');
    this.emitTelemetry(true);
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    if (mode === 'cockpit') {
      this.lookYaw = 0;
      this.lookPitch = 0;
      this.presetTransitionActive = false;
    } else if (mode === 'orbit') {
      const preset = ORBIT_PRESETS[this.cameraPreset];
      this.targetOrbitYaw = preset.yaw;
      this.targetOrbitPitch = preset.pitch;
      this.targetOrbitDist = preset.dist;
      this.presetTransitionActive = true;
    }
    this.audio.playTone('click');
    this.emitTelemetry(true);
  }

  public setCameraPreset(preset: CameraViewPreset): void {
    this.cameraMode = 'orbit';
    this.cameraPreset = preset;
    this.autoRotate = false;
    const cfg = ORBIT_PRESETS[preset];
    this.targetOrbitYaw = cfg.yaw;
    this.targetOrbitPitch = cfg.pitch;
    this.targetOrbitDist = cfg.dist;
    this.presetTransitionActive = true;
    this.audio.playTone('click');
    this.emitTelemetry(true);
  }

  public toggleAutoRotate(): void {
    if (this.cameraMode !== 'orbit') {
      this.cameraMode = 'orbit';
    }
    this.autoRotate = !this.autoRotate;
    if (this.autoRotate) {
      this.presetTransitionActive = false;
    }
    this.audio.playTone('click');
    this.emitTelemetry(true);
  }

  public toggleSurfaceTest(): void {
    this.surfaceTest = !this.surfaceTest;
    if (this.surfaceTest) {
      this.surfaceTestTime = 0;
      this.physics.setNotice('Nozzle and surface test active', 'info', 2.8);
    } else {
      this.physics.setNotice('Surface test complete', 'info', 2.0);
    }
    this.audio.playTone('click');
    this.emitTelemetry(true);
  }

  public toggleLiftFanDoor(): void {
    this.audio.unlock();
    this.physics.toggleLiftFanDoor();
    this.audio.playTone('gear');
    this.emitTelemetry(true);
  }

  public setOrbitDist(dist: number): void {
    this.targetOrbitDist = THREE.MathUtils.clamp(dist, ORBIT_MIN_DIST, ORBIT_MAX_DIST);
    this.emitTelemetry(true);
  }

  public zoomOrbit(delta: number): void {
    this.setOrbitDist(this.targetOrbitDist + delta);
  }

  public cycleCameraMode(): void {
    const order: CameraMode[] = ['cockpit', 'chase', 'orbit'];
    const next = order[(order.indexOf(this.cameraMode) + 1) % order.length];
    this.setCameraMode(next);
  }

  public setTimeOfDay(tod: TimeOfDay): void {
    this.timeOfDay = tod;
    this.applyTimeOfDay(tod, false);
    this.audio.playTone('click');
    this.emitTelemetry(true);
  }

  public toggleGear(): void {
    this.audio.unlock();
    this.physics.toggleGear();
    this.audio.playTone('gear');
    this.emitTelemetry(true);
  }

  public toggleAirbrake(): void {
    this.audio.unlock();
    this.physics.toggleAirbrake();
    this.audio.playTone('click');
    this.emitTelemetry(true);
  }

  public toggleBay(): void {
    this.audio.unlock();
    this.physics.toggleBay();
    this.audio.playTone('click');
    this.emitTelemetry(true);
  }

  public toggleDasNightMode(): void {
    this.dasNightMode = !this.dasNightMode;
    this.audio.playTone('click');
    this.emitTelemetry(true);
  }

  public toggleMute(): void {
    this.audio.toggleMute();
    this.emitTelemetry(true);
  }

  public togglePause(): void {
    this.paused = !this.paused;
    this.emitTelemetry(true);
  }

  public setThrottle(val: number): void {
    this.audio.unlock();
    this.physics.setThrottle(val);
    this.emitTelemetry(true);
  }

  public setTargetNozzle(deg: number): void {
    this.audio.unlock();
    this.physics.setTargetNozzle(deg);
    this.emitTelemetry(true);
  }

  public setRadarMode(mode: RadarMode): void {
    this.physics.radarMode = mode;
    this.audio.playTone('click');
    this.emitTelemetry(true);
  }

  public setSelectedWeapon(id: string): void {
    this.physics.selectedWeapon = id;
    this.audio.playTone('click');
    this.emitTelemetry(true);
  }

  public toggleMasterArm(): void {
    this.audio.unlock();
    this.physics.toggleMasterArm();
    this.audio.playTone('click');
    this.emitTelemetry(true);
  }

  public cycleDeliveryMode(): void {
    this.audio.unlock();
    this.physics.cycleDeliveryMode();
    this.audio.playTone('click');
    this.emitTelemetry(true);
  }

  public fireSelectedWeapon(): void {
    this.audio.unlock();
    const sel = this.physics.weaponStations.find((s) => s.id === this.physics.selectedWeapon);
    const wasGunEmpty = sel?.code === 'GUN' && this.physics.gunRounds <= 0 && this.physics.masterArm;
    const evt = this.physics.fireSelectedWeapon();
    if (!evt) {
      this.audio.playTone(wasGunEmpty ? 'empty' : 'warning');
      this.emitTelemetry(true);
      return;
    }
    if (evt.code === 'GUN') {
      this.audio.playTone('gun');
      this.triggerGunFx();
    } else if (evt.code === 'BOMB-C') {
      this.audio.playTone('bomb');
      this.spawnProjectile('bomb', evt.side, evt.internal, evt.stationId);
      this.triggerCameraShake(0.35);
    } else {
      this.audio.playTone('missile');
      this.spawnProjectile('missile', evt.side, evt.internal, evt.stationId);
      this.triggerCameraShake(0.28);
    }
    this.emitTelemetry(true);
  }

  public fireWeaponStation(stationId: string, keepLoaded = false): void {
    this.audio.unlock();
    const st = this.physics.weaponStations.find((s) => s.id === stationId);
    const wasGunEmpty = st?.code === 'GUN' && this.physics.gunRounds <= 0 && this.physics.masterArm;
    const evt = this.physics.fireWeaponStation(stationId, keepLoaded);
    if (!evt) {
      this.audio.playTone(wasGunEmpty ? 'empty' : 'warning');
      this.emitTelemetry(true);
      return;
    }
    if (evt.code === 'GUN') {
      this.audio.playTone('gun');
      this.triggerGunFx();
    } else if (evt.code === 'BOMB-C') {
      this.audio.playTone('bomb');
      this.spawnProjectile('bomb', evt.side, evt.internal, evt.stationId);
      this.triggerCameraShake(0.35);
    } else {
      this.audio.playTone('missile');
      this.spawnProjectile('missile', evt.side, evt.internal, evt.stationId);
      this.triggerCameraShake(0.28);
    }
    this.emitTelemetry(true);
  }

  public playSound(type: 'click' | 'lock' | 'explosion' | 'warning' | 'bomb' | 'empty' | 'bingo' | 'dump'): void {
    this.audio.unlock();
    this.audio.playTone(type);
  }

  public dumpFuelStep(amountLbs: number): void {
    this.physics.dumpFuelStep(amountLbs);
    this.emitTelemetry(true);
  }

  public setFuelDumping(active: boolean): void {
    this.physics.setFuelDumping(active);
    this.emitTelemetry(true);
  }

  public setRadarRangeNm(nm: number): void {
    this.physics.setRadarRangeNm(nm);
    this.emitTelemetry(true);
  }

  public toggleSpEnabled(): void {
    this.audio.unlock();
    this.physics.toggleSpEnabled();
    this.audio.playTone('click');
    this.emitTelemetry(true);
  }

  public setFlirLocked(id: string | null): void {
    this.physics.setFlirLockedId(id);
    this.emitTelemetry(true);
  }

  public triggerCameraShake(intensity = 0.45): void {
    this.cameraShake = Math.min(1.0, Math.max(this.cameraShake, intensity));
  }

  public refuelFull(): void {
    this.audio.unlock();
    this.physics.refuelFull();
    this.audio.playTone('mode');
    this.emitTelemetry(true);
  }

  public setFuelLbs(lbs: number): void {
    this.audio.unlock();
    this.physics.setFuelLbs(lbs);
    this.audio.playTone('click');
    this.emitTelemetry(true);
  }

  public triggerBingoAlert(): void {
    this.audio.unlock();
    this.audio.playTone('bingo');
    this.audio.speakAlert('Bingo, fuel low');
  }

  public fireGunBurst(): void {
    this.audio.unlock();
    const wasGunEmpty = this.physics.gunRounds <= 0 && this.physics.masterArm;
    const evt = this.physics.fireGunBurst();
    if (!evt) {
      this.audio.playTone(wasGunEmpty ? 'empty' : 'warning');
      this.emitTelemetry(true);
      return;
    }
    this.audio.playTone('gun');
    this.triggerGunFx();
    this.emitTelemetry(true);
  }

  private triggerGunFx(): void {
    this.muzzleFlashTimer = 0.095;
    this.gunBarrelSpinVel = 46;
    this.gunBarrelRecoil = 0.048;
    this.triggerCameraShake(0.2);
    // Rapid 3-tracer cluster per 25-round burst from center belly GAU-22/A pod
    this.spawnProjectile('gun', 0, false);
    this.spawnProjectile('gun', -0.06, false);
    this.spawnProjectile('gun', 0.06, false);
  }

  public dispenseChaff(): void {
    this.audio.unlock();
    const prev = this.physics.chaffCount;
    this.physics.dispenseChaff();
    if (prev > 0) {
      this.spawnCountermeasure('chaff', 8);
      this.audio.playTone('chaff');
    } else {
      this.audio.playTone('warning');
    }
    this.emitTelemetry(true);
  }

  public dispenseFlare(): void {
    this.audio.unlock();
    const prev = this.physics.flareCount;
    this.physics.dispenseFlare();
    if (prev > 0) {
      this.spawnCountermeasure('flare', 4);
      this.audio.playTone('chaff');
    } else {
      this.audio.playTone('warning');
    }
    this.emitTelemetry(true);
  }

  private spawnCountermeasure(kind: 'flare' | 'chaff', count: number): void {
    const p = this.physics;
    _euler.set(p.pitchRad, p.headingRad, p.rollRad, 'YXZ');
    _quat.setFromEuler(_euler);
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      _offset.set(side * (1.2 + Math.random() * 0.4), -0.45, 4.2 + Math.random() * 0.6).applyQuaternion(_quat);
      const mesh = new THREE.Mesh(
        kind === 'flare' ? this.flareGeo : this.chaffGeo,
        kind === 'flare' ? this.flareMat : this.chaffMat
      );
      mesh.position.copy(p.position).add(_offset);
      const spread = new THREE.Vector3(
        side * (4 + Math.random() * 7),
        (Math.random() - 0.35) * 4,
        8 + Math.random() * 8
      ).applyQuaternion(_quat);
      const vel = p.velocity.clone().multiplyScalar(0.55).add(spread);
      this.scene.add(mesh);
      this.cmParticles.push({
        mesh,
        vel,
        age: 0,
        life: kind === 'flare' ? 2.4 + Math.random() * 0.8 : 2.0 + Math.random() * 0.7,
        kind,
      });
    }
  }

  public rearmWeapons(): void {
    this.audio.unlock();
    this.physics.rearmWeapons();
    this.audio.playTone('mode');
    this.emitTelemetry(true);
  }

  private spawnProjectile(
    kind: 'missile' | 'bomb' | 'gun',
    side: number,
    internal: boolean,
    stationId?: string
  ): void {
    const p = this.physics;
    _euler.set(p.pitchRad, p.headingRad, p.rollRad, 'YXZ');
    _quat.setFromEuler(_euler);

    const group = new THREE.Group();
    if (kind === 'gun') {
      // Spawn dead-center from the actual 3D GAU-22/A pod tip
      this.f35.root.updateMatrixWorld(true);
      this.f35.gunMuzzlePoint.getWorldPosition(_muzzleWorldPos);
      group.position.copy(_muzzleWorldPos);
      _offset.set(side * 0.45, 0, 0).applyQuaternion(_quat);
      group.position.add(_offset);
    } else if (stationId && this.f35.weaponMeshes[stationId]) {
      // Spawn from exact 3D world-space wingtip rail or internal weapons bay hardpoint
      this.f35.root.updateMatrixWorld(true);
      this.f35.weaponMeshes[stationId].getWorldPosition(_muzzleWorldPos);
      group.position.copy(_muzzleWorldPos);
    } else {
      const xOffset = internal ? side * 0.85 : side * 5.5;
      const yOffset = internal ? -1.2 : 0.05;
      const zOffset = internal ? 0.6 : 2.0;
      _offset.set(xOffset, yOffset, zOffset).applyQuaternion(_quat);
      group.position.copy(p.position).add(_offset);
    }
    group.quaternion.copy(_quat);

    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(_quat);
    const vel = p.velocity.clone();

    if (kind === 'missile') {
      const body = new THREE.Mesh(this.projBodyGeo, this.projBodyMat);
      const finH = new THREE.Mesh(this.projFinGeo, this.projFinMat);
      finH.position.z = 1.0;
      finH.rotation.z = Math.PI / 4;
      const finV = new THREE.Mesh(this.projFinGeo, this.projFinMat);
      finV.position.z = 1.0;
      finV.rotation.z = -Math.PI / 4;
      const flame = new THREE.Mesh(this.projFlameGeo, this.projFlameMat);
      flame.position.z = 2.85;
      group.add(body, finH, finV, flame);
      vel.addScaledVector(forward, 195);
    } else if (kind === 'bomb') {
      const body = new THREE.Mesh(this.projBombGeo, this.projBombMat);
      const band = new THREE.Mesh(this.projBombBandGeo, this.projBandMat);
      band.position.z = -0.42;
      const finH = new THREE.Mesh(this.projFinGeo, this.projFinMat);
      finH.position.z = 0.85;
      finH.rotation.z = Math.PI / 4;
      const finV = new THREE.Mesh(this.projFinGeo, this.projFinMat);
      finV.position.z = 0.85;
      finV.rotation.z = -Math.PI / 4;
      group.add(body, band, finH, finV);
      vel.y -= 6.5;
      vel.addScaledVector(forward, 8);
    } else if (kind === 'gun') {
      const tracer = new THREE.Mesh(this.projTracerGeo, this.projTracerMat);
      group.add(tracer);
      const jitter = new THREE.Vector3((Math.random() - 0.5) * 4, (Math.random() - 0.5) * 3, 0).applyQuaternion(_quat);
      vel.addScaledVector(forward, 320).add(jitter);
    }

    this.scene.add(group);
    this.activeProjectiles.push({
      group,
      vel,
      age: 0,
      life: kind === 'gun' ? 0.65 : kind === 'bomb' ? 3.2 : 2.6,
      kind,
    });
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.activeProjectiles.length - 1; i >= 0; i--) {
      const item = this.activeProjectiles[i];
      item.age += dt;
      if (item.kind === 'bomb') {
        item.vel.y -= 9.81 * dt;
        item.group.rotation.x -= dt * 0.25;
      } else if (item.kind === 'missile') {
        // Accelerate forward along missile axis
        const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(item.group.quaternion);
        item.vel.addScaledVector(fwd, 95 * dt);
      }
      item.group.position.addScaledVector(item.vel, dt);
      if (item.age >= item.life || item.group.position.y <= 0.2) {
        this.scene.remove(item.group);
        this.activeProjectiles.splice(i, 1);
      }
    }

    // Update 3D flare & chaff countermeasures
    for (let i = this.cmParticles.length - 1; i >= 0; i--) {
      const c = this.cmParticles[i];
      c.age += dt;
      c.vel.y -= (c.kind === 'flare' ? 6.5 : 1.4) * dt;
      c.vel.multiplyScalar(c.kind === 'chaff' ? 1 - Math.min(0.4, dt * 1.1) : 1 - Math.min(0.2, dt * 0.35));
      c.mesh.position.addScaledVector(c.vel, dt);
      if (c.kind === 'chaff') {
        c.mesh.rotation.x += dt * 7;
        c.mesh.rotation.y += dt * 9;
      } else {
        const s = 0.85 + Math.sin(this.elapsed * 42 + i) * 0.25 + (1 - c.age / c.life) * 0.5;
        c.mesh.scale.setScalar(Math.max(0.15, s));
      }
      if (c.age >= c.life || c.mesh.position.y <= 0.2) {
        this.scene.remove(c.mesh);
        this.cmParticles.splice(i, 1);
      }
    }
  }

  public setSelectedTrack(id: string | null): void {
    this.physics.selectedTrackId = id;
    this.audio.playTone('click');
    this.emitTelemetry(true);
  }

  public acknowledgeAnnunciators(): void {
    this.physics.acknowledgeAllAnnunciators();
    this.audio.playTone('click');
    this.emitTelemetry(true);
  }

  public setVirtualInput(key: keyof ControlInputs, value: number): void {
    this.virtualInputs[key] = value;
  }

  public recenterView(): void {
    this.lookYaw = 0;
    this.lookPitch = 0;
    this.setCameraPreset('hero');
    this.autoRotate = true;
  }

  private applyTimeOfDay(tod: TimeOfDay, instant: boolean): void {
    const pal = SKY_PALETTES[tod];
    if (instant) {
      this.skyMat.uniforms.uTopColor.value.copy(pal.top);
      this.skyMat.uniforms.uHorizonColor.value.copy(pal.horizon);
      this.skyMat.uniforms.uSunDir.value.copy(pal.sunDir);
      this.skyMat.uniforms.uSunColor.value.copy(pal.sunColor);
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.color.copy(pal.fog);
      }
      this.oceanMat.color.copy(pal.ocean);
      this.sunLight.color.copy(pal.sunColor);
      this.sunLight.intensity = pal.sunIntensity;
      this.hemiLight.color.copy(pal.hemiSky);
      this.hemiLight.groundColor.copy(pal.hemiGround);
      this.hemiLight.intensity = pal.hemiIntensity;
      this.starsMat.opacity = pal.starsOpacity;
      this.renderer.toneMappingExposure = pal.exposure;
      this.world.deckLightsGroup.visible = tod !== 'day';
    }
  }

  private collectInputs(): ControlInputs {
    let pitch = this.virtualInputs.pitch;
    let roll = this.virtualInputs.roll;
    let yaw = this.virtualInputs.yaw;
    let throttleDelta = this.virtualInputs.throttleDelta;
    let nozzleDelta = this.virtualInputs.nozzleDelta;

    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) pitch -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) pitch += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) roll -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) roll += 1;
    if (this.keys.has('KeyZ')) yaw -= 1;
    if (this.keys.has('KeyX')) yaw += 1;
    if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.keys.has('KeyR')) throttleDelta += 1;
    if (this.keys.has('ControlLeft') || this.keys.has('ControlRight') || this.keys.has('KeyF')) throttleDelta -= 1;
    if (this.keys.has('KeyQ')) nozzleDelta -= 1;
    if (this.keys.has('KeyE')) nozzleDelta += 1;

    return {
      pitch: THREE.MathUtils.clamp(pitch, -1, 1),
      roll: THREE.MathUtils.clamp(roll, -1, 1),
      yaw: THREE.MathUtils.clamp(yaw, -1, 1),
      throttleDelta: THREE.MathUtils.clamp(throttleDelta, -1, 1),
      nozzleDelta: THREE.MathUtils.clamp(nozzleDelta, -1, 1),
    };
  }

  private updateAtmosphere(dt: number): void {
    const pal = SKY_PALETTES[this.timeOfDay];
    const k = Math.min(1, dt * 3.5);
    this.skyMat.uniforms.uTopColor.value.lerp(_skyTop.copy(pal.top), k);
    this.skyMat.uniforms.uHorizonColor.value.lerp(_skyHorizon.copy(pal.horizon), k);
    this.skyMat.uniforms.uSunDir.value.lerp(pal.sunDir, k).normalize();
    this.skyMat.uniforms.uSunColor.value.lerp(pal.sunColor, k);

    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.lerp(_fogColor.copy(pal.fog), k);
    }
    this.oceanMat.color.lerp(_oceanColor.copy(pal.ocean), k);
    this.sunLight.color.lerp(pal.sunColor, k);
    this.sunLight.intensity = THREE.MathUtils.lerp(this.sunLight.intensity, pal.sunIntensity, k);
    this.hemiLight.color.lerp(pal.hemiSky, k);
    this.hemiLight.groundColor.lerp(pal.hemiGround, k);
    this.hemiLight.intensity = THREE.MathUtils.lerp(this.hemiLight.intensity, pal.hemiIntensity, k);
    this.starsMat.opacity = THREE.MathUtils.lerp(this.starsMat.opacity, pal.starsOpacity, k);
    this.renderer.toneMappingExposure = THREE.MathUtils.lerp(this.renderer.toneMappingExposure, pal.exposure, k);

    this.world.deckLightsGroup.visible = this.timeOfDay !== 'day';

    // Keep shadow frustum anchored around aircraft for razor-sharp self shadows
    this.sunLight.position
      .copy(this.physics.position)
      .addScaledVector(this.skyMat.uniforms.uSunDir.value, 220);
    this.sunLight.target.position.copy(this.physics.position);
  }

  private updateAircraftVisuals(dt: number): void {
    const p = this.physics;
    this.f35.root.position.copy(p.position);
    _euler.set(p.pitchRad, p.headingRad, p.rollRad, 'YXZ');
    this.f35.root.quaternion.setFromEuler(_euler);

    // Show full exterior jet in chase/orbit, and subtle cockpit frame/nose in cockpit view
    const isCockpit = this.cameraMode === 'cockpit';
    this.f35.exteriorGroup.visible = !isCockpit;
    this.f35.cockpitFrameGroup.visible = isCockpit;

    // Compute live vs. animated sweep-test deflections for nozzle & control surfaces
    if (this.surfaceTest) {
      this.surfaceTestTime += dt;
    }
    const tTest = this.surfaceTestTime;
    const animNozzleDeg = this.surfaceTest
      ? 47.5 - 47.5 * Math.cos(tTest * 1.15)
      : p.nozzleDeg;
    const animElevator = this.surfaceTest
      ? Math.sin(tTest * 2.15)
      : p.elevatorInput;
    const animAileron = this.surfaceTest
      ? Math.sin(tTest * 2.65 + 0.6)
      : p.aileronInput;
    const animRudder = this.surfaceTest
      ? Math.sin(tTest * 1.9 + 1.2)
      : p.rudderInput;
    const animFlapDroop = this.surfaceTest
      ? THREE.MathUtils.clamp(animNozzleDeg / 85, 0, 1)
      : THREE.MathUtils.clamp((p.nozzleDeg / 90) * 0.85 + p.gearPos * 0.35, 0, 1);
    const animThrottleAB = this.surfaceTest
      ? 0.5 + 0.5 * Math.sin(tTest * 2.3)
      : THREE.MathUtils.clamp((p.throttle - 0.62) / 0.38, 0, 1);
    const animBrake = this.surfaceTest
      ? 0.5 + 0.5 * Math.sin(tTest * 1.4 - 0.5)
      : p.airbrakePos;
    const animCanopy = this.surfaceTest
      ? Math.max(0, Math.sin(tTest * 0.85)) * 0.65
      : 0;

    // 3BSM Exhaust Nozzle plume pivot (positive X rotation tilts +Z aft plume downward toward -Y)
    this.f35.nozzlePivot.rotation.x = THREE.MathUtils.degToRad(animNozzleDeg);

    // Dorsal LiftFan doors fold open vertically in STOVL/HOVER (and sweep during surfaceTest)
    const doorOpen = this.surfaceTest
      ? THREE.MathUtils.clamp(animNozzleDeg / 45, 0, 1)
      : p.liftFanDoorOpen;
    const doorAng = doorOpen * 1.48;
    this.f35.liftFanDoorLeft.rotation.z = doorAng;
    this.f35.liftFanDoorRight.rotation.z = -doorAng;
    (this.f35.liftFanGlow.material as THREE.MeshBasicMaterial).opacity =
      doorOpen * (0.2 + (p.liftFanPct / 100) * 0.55);

    const pulse = this.elapsed % 1.32;
    const strobeOn = pulse < 0.065 || (pulse > 0.16 && pulse < 0.22);

    // Real 27-part rigged F-35B VTOL .glb articulation (native pivots & geometry!)
    const rig = this.f35.glbRig;
    if (rig.ready) {
      const easedDoor = doorOpen * doorOpen * (3 - 2 * doorOpen);
      const nozzleRad = THREE.MathUtils.degToRad(animNozzleDeg);

      // 3-Bearing Swivel Module (3BSM) exhaust nozzle + counter-rotating knuckle socket
      if (rig.nozzle) rig.nozzle.rotation.x = nozzleRad;
      if (rig.socket) rig.socket.rotation.x = nozzleRad * 0.49;

      // Dorsal rear-hinged LiftFan hatch + spinning 16-blade Rolls-Royce turbine
      if (rig.hatch) rig.hatch.rotation.x = easedDoor * 1.12;
      if (rig.fan) {
        rig.fan.visible = easedDoor > 0.005;
        const fanRate = this.surfaceTest
          ? 2.0 + easedDoor * 26.0
          : (p.liftFanPct / 100) * 34.0 * easedDoor + easedDoor * 3.0;
        rig.fan.rotation.y += dt * fanRate;
      }

      // Twin telescoping chrome hydraulic struts connecting hull -> LiftFan hatch
      if (rig.hatch && rig.struts.length > 0) {
        for (const s of rig.struts) {
          s.tube.visible = easedDoor > 0.03;
          if (!s.tube.visible) continue;
          _strutEnd
            .copy(s.pin)
            .applyQuaternion(rig.hatch.quaternion)
            .add(rig.hatch.position)
            .sub(s.base);
          const len = _strutEnd.length();
          if (len < 0.001) continue;
          s.rod.scale.y = Math.max(0.05, (len - 0.1) / 0.52);
          s.rod.position.y = (len + 0.1) * 0.5;
          _strutDir.copy(_strutEnd).divideScalar(len);
          s.tube.quaternion.setFromUnitVectors(_upAxis, _strutDir);
        }
      }

      // Bubble canopy (front-hinged, gently sweeps during surfaceTest)
      if (rig.canopy) rig.canopy.rotation.x = -animCanopy * 0.894;

      // Differential trailing-edge flaperons (+ STOVL flap droop)
      for (let i = 0; i < rig.flaps.length; i++) {
        const side = i === 1 ? 1 : -1;
        rig.flaps[i].rotation.x = 0.34 * animFlapDroop - side * animAileron * 0.289;
      }

      // All-moving horizontal stabilators (pitch + authentic F-35B taileron roll assist)
      for (let i = 0; i < rig.stabs.length; i++) {
        const side = i === 1 ? 1 : -1;
        rig.stabs[i].rotation.x = -animElevator * 0.279 + side * animAileron * 0.126;
      }

      // Twin canted vertical tail rudders (yaw)
      for (const rud of rig.rudders) {
        rud.rotation.y = animRudder * 0.332;
      }

      // Twin dorsal airbrakes
      for (const brk of rig.brakes) {
        brk.rotation.x = -animBrake * 0.93;
      }

      // Sequenced landing gear (doors open fully before legs swing down, tyres spin on deck)
      const smooth01 = (v: number) => v * v * (3 - 2 * v);
      const opening = smooth01(THREE.MathUtils.clamp(p.gearPos / 0.26, 0, 1));
      const extension = smooth01(THREE.MathUtils.clamp((p.gearPos - 0.26) / 0.74, 0, 1));
      const wheelSpeed = p.onGround ? Math.hypot(p.velocity.x, p.velocity.z) : 0;

      for (let i = 0; i < rig.gear.length; i++) {
        const g = rig.gear[i];
        for (let k = 0; k < g.doors.length; k++) {
          g.doors[k].rotation.z = (k === 1 ? 1 : -1) * opening * 1.42;
        }
        g.pivot.position.y = g.baseY + 0.28 * (1 - extension);
        g.swing.rotation.x = (i === 0 ? -1 : 1) * (1 - extension) * (Math.PI / 2);
        g.wheel.rotation.x -= (wheelSpeed / g.radius) * dt;
        g.pivot.visible = opening > 0.005;
        if (i === 0) {
          g.pivot.rotation.y = -animRudder * 0.37 * extension;
        }
      }

      if (rig.bayDoorLeft && rig.bayDoorRight) {
        // Keep central weapons bay doors open automatically in STOVL/HOVER (and respect manual bay toggle)
        const bayAngGlb = THREE.MathUtils.clamp(p.bayPos, 0, 1) * 1.44;
        rig.bayDoorLeft.rotation.z = -bayAngGlb;
        rig.bayDoorRight.rotation.z = bayAngGlb;
        if (rig.bayMissiles) {
          rig.bayMissiles.visible = p.bayPos > 0.06;
        }
      }

      if (rig.landingLamp) {
        rig.landingLamp.visible = p.gearPos > 0.85;
      }
      for (const s of rig.strobeLights) {
        s.visible = strobeOn;
      }
      for (const n of rig.navLights) {
        n.visible = true;
      }
    }

    // LiftFan downward cold-air plume (extinguished on fuel flameout)
    const hasFuel = p.fuelLbs > 1;
    const fanMat = this.f35.liftFanPlume.material as THREE.MeshBasicMaterial;
    const fanActive = this.surfaceTest
      ? animNozzleDeg > 35
      : hasFuel && p.liftFanPct > 20 && p.liftFanDoorOpen > 0.3;
    fanMat.opacity = fanActive
      ? this.surfaceTest
        ? THREE.MathUtils.clamp((animNozzleDeg - 35) / 55, 0, 1) * 0.26
        : ((p.liftFanPct - 15) / 85) * 0.28
      : 0;
    const fanFlicker = 0.92 + Math.sin(this.elapsed * 32) * 0.08;
    this.f35.liftFanPlume.scale.set(1, fanFlicker, 1);

    // Main exhaust afterburner plume (extinguished on fuel flameout)
    const abActive = this.surfaceTest ? animThrottleAB > 0.55 : hasFuel && p.throttle > 0.72;
    const outerMat = this.f35.mainPlume.material as THREE.MeshBasicMaterial;
    const innerMat = this.f35.mainPlumeInner.material as THREE.MeshBasicMaterial;
    const intensity = this.surfaceTest
      ? 0.45 + animThrottleAB * 0.5
      : hasFuel
      ? THREE.MathUtils.clamp((p.throttle - 0.3) / 0.7, 0, 1)
      : 0;
    outerMat.opacity = intensity * (abActive ? 0.85 : 0.42);
    innerMat.opacity = intensity * (abActive ? 0.95 : 0.35);
    const flicker = 0.9 + Math.sin(this.elapsed * 44) * 0.1;
    const plumeScaleZ = (0.35 + intensity * (abActive ? 1.45 : 0.65)) * flicker;
    this.f35.mainPlume.scale.set(1, 1, plumeScaleZ);
    this.f35.mainPlumeInner.scale.set(1, 1, plumeScaleZ * 0.85);

    // Procedural fallback landing gear, bay doors & control surfaces
    this.f35.gearGroup.visible = p.gearPos > 0.05;
    this.f35.gearGroup.scale.y = Math.max(0.01, p.gearPos);
    const bayAng = p.bayPos * 1.45;
    this.f35.bayDoorLeft.rotation.z = -bayAng;
    this.f35.bayDoorRight.rotation.z = bayAng;
    this.f35.bayWeaponsGroup.visible = p.bayPos > 0.06;
    this.f35.aileronLeft.rotation.x = animAileron * 0.38 - animFlapDroop * 0.28;
    this.f35.aileronRight.rotation.x = -animAileron * 0.38 - animFlapDroop * 0.28;
    this.f35.elevLeft.rotation.x = animElevator * 0.38;
    this.f35.elevRight.rotation.x = animElevator * 0.38;
    this.f35.rudderLeft.rotation.y = animRudder * 0.35;
    this.f35.rudderRight.rotation.y = animRudder * 0.35;
    this.f35.strobeLight.visible = strobeOn;

    // Sync every 3D weapon mesh (wingtip AIM-9X always visible when loaded; bay weapons hide when bay closes)
    const bayOpenForWeapons = p.bayPos > 0.06;
    for (const station of p.weaponStations) {
      const mesh = this.f35.weaponMeshes[station.id];
      if (!mesh) continue;
      mesh.visible = station.internal
        ? bayOpenForWeapons && !station.fired
        : !station.fired;
    }

    // Grounded contact shadow on LHD deck
    const overDeck =
      Math.abs(p.position.x - CARRIER_DIMS.centerX) <= CARRIER_DIMS.width * 0.5 &&
      Math.abs(p.position.z - CARRIER_DIMS.centerZ) <= CARRIER_DIMS.length * 0.5;
    const aglDeck = p.position.y - CARRIER_DIMS.deckHeightY;
    if (overDeck && aglDeck < 55) {
      this.contactShadow.visible = true;
      this.contactShadow.position.set(p.position.x, CARRIER_DIMS.deckHeightY + 0.08, p.position.z);
      const scale = THREE.MathUtils.clamp(1 + aglDeck * 0.015, 1, 1.8);
      this.contactShadow.scale.set(scale, scale, 1);
      (this.contactShadow.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.clamp(
        0.55 - aglDeck * 0.009,
        0,
        0.55
      );
    } else {
      this.contactShadow.visible = false;
    }

    // Downwash spray ring when hovering low near deck or ocean
    const groundY = overDeck ? CARRIER_DIMS.deckHeightY : 0;
    const heightAbove = p.position.y - groundY;
    const showWash = p.nozzleDeg > 35 && p.throttle > 0.35 && heightAbove < 36;
    this.downwashPoints.visible = showWash;
    if (showWash) {
      const posAttr = this.downwashPoints.geometry.attributes.position as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const count = this.downwashAge.length;
      for (let i = 0; i < count; i++) {
        this.downwashAge[i] += dt * 1.45;
        if (this.downwashAge[i] >= 1) {
          this.downwashAge[i] = 0;
          const ang = Math.random() * Math.PI * 2;
          const r = 1.5 + Math.random() * 2.5;
          arr[i * 3] = p.position.x + Math.cos(ang) * r;
          arr[i * 3 + 1] = groundY + 0.6 + Math.random() * 0.8;
          arr[i * 3 + 2] = p.position.z + Math.sin(ang) * r;
          const spd = 12 + Math.random() * 14;
          this.downwashVel[i * 3] = Math.cos(ang) * spd;
          this.downwashVel[i * 3 + 1] = 1.8 + Math.random() * 2.4;
          this.downwashVel[i * 3 + 2] = Math.sin(ang) * spd;
        } else {
          arr[i * 3] += this.downwashVel[i * 3] * dt;
          arr[i * 3 + 1] += this.downwashVel[i * 3 + 1] * dt;
          arr[i * 3 + 2] += this.downwashVel[i * 3 + 2] * dt;
        }
      }
      posAttr.needsUpdate = true;
      (this.downwashPoints.material as THREE.PointsMaterial).opacity =
        THREE.MathUtils.clamp((1 - heightAbove / 36) * 0.45 * p.throttle, 0, 0.42);
    }

    // GAU-22/A rotating 4-barrel cluster spin-down, mechanical recoil & muzzle flash
    if (this.gunBarrelSpinVel > 0.05 || this.gunBarrelRecoil > 0.0005) {
      this.f35.gunBarrelCluster.rotation.z += this.gunBarrelSpinVel * dt;
      this.gunBarrelSpinVel = THREE.MathUtils.damp(this.gunBarrelSpinVel, 0, 5.5, dt);
      this.gunBarrelRecoil = THREE.MathUtils.damp(this.gunBarrelRecoil, 0, 22, dt);
      this.f35.gunBarrelCluster.position.z = GUN_CLUSTER_REST_Z + this.gunBarrelRecoil;
    } else {
      this.f35.gunBarrelCluster.position.z = GUN_CLUSTER_REST_Z;
    }

    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer = Math.max(0, this.muzzleFlashTimer - dt);
      this.f35.root.updateMatrixWorld(true);
      this.f35.gunMuzzlePoint.getWorldPosition(_muzzleWorldPos);
      this.muzzleFlashMesh.position.copy(_muzzleWorldPos);
      const flashRatio = this.muzzleFlashTimer / 0.095;
      this.muzzleFlashMesh.visible = true;
      this.muzzleFlashMesh.scale.setScalar(0.65 + flashRatio * 0.95);
      (this.muzzleFlashMesh.material as THREE.MeshBasicMaterial).opacity = flashRatio * 0.95;
    } else {
      this.muzzleFlashMesh.visible = false;
    }

    // Active EOTS Laser Designator beam (synced with MFD 4 FLIR lock)
    const showLaser = p.flirLockedId !== null;
    this.eotsLaserLine.visible = showLaser;
    this.eotsGlintMesh.visible = showLaser;
    if (showLaser) {
      _euler.set(p.pitchRad, p.headingRad, p.rollRad, 'YXZ');
      _quat.setFromEuler(_euler);
      _offset.set(0, -0.9, -4.75).applyQuaternion(_quat);
      const startX = p.position.x + _offset.x;
      const startY = p.position.y + _offset.y;
      const startZ = p.position.z + _offset.z;
      this.eotsGlintMesh.position.set(startX, startY, startZ);
      this.eotsGlintMesh.scale.setScalar(0.85 + Math.sin(this.elapsed * 26) * 0.25);

      const aimDir = new THREE.Vector3(0, -0.32, -1).normalize().applyQuaternion(_quat);
      const len = Math.min(420, Math.max(40, (startY - groundY) / Math.max(0.18, -aimDir.y)));
      const lp = this.eotsLaserLine.geometry.attributes.position as THREE.BufferAttribute;
      lp.setXYZ(0, startX, startY, startZ);
      lp.setXYZ(1, startX + aimDir.x * len, Math.max(0, startY + aimDir.y * len), startZ + aimDir.z * len);
      lp.needsUpdate = true;
    }

    // Dual wingtip fuel dump vapor streams (synced with MFD 5 DUMP)
    const showDump = p.fuelDumping && p.fuelLbs > 10;
    this.fuelDumpPoints.visible = showDump;
    if (showDump) {
      _euler.set(p.pitchRad, p.headingRad, p.rollRad, 'YXZ');
      _quat.setFromEuler(_euler);
      const dpAttr = this.fuelDumpPoints.geometry.attributes.position as THREE.BufferAttribute;
      const dArr = dpAttr.array as Float32Array;
      const dCount = this.fuelDumpAge.length;
      for (let i = 0; i < dCount; i++) {
        this.fuelDumpAge[i] += dt * 1.9;
        if (this.fuelDumpAge[i] >= 1) {
          this.fuelDumpAge[i] = 0;
          const side = i % 2 === 0 ? -1 : 1;
          _offset.set(side * 4.85, 0.02, 2.25).applyQuaternion(_quat);
          dArr[i * 3] = p.position.x + _offset.x;
          dArr[i * 3 + 1] = p.position.y + _offset.y;
          dArr[i * 3 + 2] = p.position.z + _offset.z;
          const back = new THREE.Vector3(side * (0.4 + Math.random() * 0.9), -0.6 - Math.random() * 0.6, 12 + Math.random() * 6).applyQuaternion(_quat);
          this.fuelDumpVel[i * 3] = back.x;
          this.fuelDumpVel[i * 3 + 1] = back.y;
          this.fuelDumpVel[i * 3 + 2] = back.z;
        } else {
          dArr[i * 3] += this.fuelDumpVel[i * 3] * dt;
          dArr[i * 3 + 1] += this.fuelDumpVel[i * 3 + 1] * dt;
          dArr[i * 3 + 2] += this.fuelDumpVel[i * 3 + 2] * dt;
        }
      }
      dpAttr.needsUpdate = true;
    }

    // Animate ocean waves & carrier radar
    this.oceanBumpTex.offset.x += dt * 0.018;
    this.oceanBumpTex.offset.y += dt * 0.012;
    this.world.radarSpinner.rotation.y += dt * 1.65;
  }

  private updateCamera(dt: number): void {
    const p = this.physics;
    _euler.set(p.pitchRad, p.headingRad, p.rollRad, 'YXZ');
    _quat.setFromEuler(_euler);

    if (this.cameraMode === 'cockpit') {
      // Pilot eye inside bubble canopy looking forward past the nose cone
      _offset.set(0, 1.32, -3.55).applyQuaternion(_quat);
      this.camera.position.copy(p.position).add(_offset);

      // Slowly re-center head look if not dragging
      if (!this.isDragging && p.velocity.length() > 25) {
        this.lookYaw = THREE.MathUtils.damp(this.lookYaw, 0, 0.25, dt);
        this.lookPitch = THREE.MathUtils.damp(this.lookPitch, 0, 0.25, dt);
      }

      const lookEuler = new THREE.Euler(this.lookPitch, this.lookYaw, 0, 'YXZ');
      const headQuat = new THREE.Quaternion().setFromEuler(lookEuler);
      this.camera.quaternion.copy(_quat).multiply(headQuat);

      // Subtle dynamic FOV expansion at high speed
      const speedKts = p.velocity.length() * 1.94384;
      const targetFov = THREE.MathUtils.clamp(58 + (speedKts / 650) * 14, 58, 72);
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 4));
      this.camera.updateProjectionMatrix();
    } else if (this.cameraMode === 'chase') {
      // Smooth third-person chase camera behind & slightly above F-35B
      _offset.set(0, 4.8, 18.5).applyQuaternion(_quat);
      _camTargetPos.copy(p.position).add(_offset);
      this.camera.position.lerp(_camTargetPos, Math.min(1, dt * 6.5));

      _camLookAt.set(0, 0.8, -6).applyQuaternion(_quat).add(p.position);
      _camUp.set(0, 1, 0).applyQuaternion(_quat);
      this.camera.up.lerp(_camUp, Math.min(1, dt * 4));
      this.camera.lookAt(_camLookAt);
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, 54, Math.min(1, dt * 4));
      this.camera.updateProjectionMatrix();
    } else {
      // Smooth 3D rotating & preset orbit camera around the F-35B (relative to aircraft heading!)
      if (this.autoRotate && !this.isDragging) {
        this.orbitYaw += dt * (this.isSoftwareGl ? 0.45 : 0.36);
        this.targetOrbitYaw = this.orbitYaw;
      } else if (this.presetTransitionActive) {
        const yawDiff = shortestAngleDelta(this.orbitYaw, this.targetOrbitYaw);
        const step = 1 - Math.exp(-5.8 * dt);
        this.orbitYaw += yawDiff * step;
        this.orbitPitch = THREE.MathUtils.damp(this.orbitPitch, this.targetOrbitPitch, 5.8, dt);
        if (Math.abs(yawDiff) < 0.004 && Math.abs(this.orbitPitch - this.targetOrbitPitch) < 0.004) {
          this.orbitYaw = this.targetOrbitYaw;
          this.orbitPitch = this.targetOrbitPitch;
          this.presetTransitionActive = false;
        }
      }

      this.orbitDist = THREE.MathUtils.damp(this.orbitDist, this.targetOrbitDist, 7.2, dt);

      const totalYaw = p.headingRad + this.orbitYaw;
      const ox = Math.sin(totalYaw) * Math.cos(this.orbitPitch) * this.orbitDist;
      const oy = Math.sin(this.orbitPitch) * this.orbitDist;
      const oz = Math.cos(totalYaw) * Math.cos(this.orbitPitch) * this.orbitDist;

      const camX = p.position.x + ox;
      const camZ = p.position.z + oz;
      const overDeck =
        Math.abs(camX - CARRIER_DIMS.centerX) <= CARRIER_DIMS.width * 0.52 &&
        Math.abs(camZ - CARRIER_DIMS.centerZ) <= CARRIER_DIMS.length * 0.52;
      const floorY = overDeck ? CARRIER_DIMS.deckHeightY + 1.4 : 2.2;

      _camTargetPos.set(camX, Math.max(floorY, p.position.y + oy), camZ);
      this.camera.position.lerp(_camTargetPos, Math.min(1, dt * 10));
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(p.position.x, p.position.y + 0.15, p.position.z);
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, 46, Math.min(1, dt * 5));
      this.camera.updateProjectionMatrix();
    }

    // Subtle camera shake from gunfire, weapon launches, and FLIR impacts
    if (this.cameraShake > 0.004) {
      const mag = this.cameraShake * 0.35;
      this.camera.position.x += (Math.random() - 0.5) * mag;
      this.camera.position.y += (Math.random() - 0.5) * mag;
      this.camera.position.z += (Math.random() - 0.5) * mag;
      this.cameraShake = THREE.MathUtils.damp(this.cameraShake, 0, 8.5, dt);
    } else {
      this.cameraShake = 0;
    }
  }

  private emitTelemetry(force = false): void {
    const now = performance.now();
    if (!force && now - this.lastEmitMs < 65) return; // ~15 Hz to keep React snappy
    this.lastEmitMs = now;
    this.onTelemetry(
      this.physics.getSnapshot(
        this.cameraMode,
        this.cameraPreset,
        this.autoRotate,
        this.targetOrbitDist,
        this.timeOfDay,
        this.audio.isMuted(),
        this.paused,
        this.dasNightMode,
        this.surfaceTest
      )
    );
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameMs) / 1000));
    this.lastFrameMs = now;

    if (!this.paused) {
      this.elapsed += dt;
      const inputs = this.collectInputs();
      this.physics.step(dt, inputs);

      // Update Web Audio engine synthesis
      this.audio.update(
        this.physics.rpmPct,
        this.physics.liftFanPct,
        this.physics.throttle > 0.85 && this.physics.nozzleDeg < 22,
        this.physics.velocity.length() * 1.94384
      );
      if (this.physics.stalled) {
        this.audio.playTone('warning');
      }
    }

    this.updateAtmosphere(dt);
    this.updateAircraftVisuals(dt);
    if (!this.paused) {
      this.updateProjectiles(dt);
    }
    this.updateCamera(dt);

    this.renderer.render(this.scene, this.camera);
    this.emitTelemetry(false);
    this.scheduleNextFrame();
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    dom.removeEventListener('wheel', this.handleWheel);
    dom.removeEventListener('webglcontextlost', this.handleContextLost);
    dom.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.cancelGlbLoad?.();
    this.audio.dispose();
    for (const d of this.f35.disposables) d.dispose();
    for (const d of this.world.disposables) d.dispose();
    for (const d of this.disposables) d.dispose();
    this.envMapTex.dispose();
    this.pmremGenerator.dispose();
    this.renderer.dispose();

    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}
