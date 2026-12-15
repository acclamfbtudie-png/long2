import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// Pre-allocated scratch math helpers (Zero GC inside render loop)
const _v3A = new THREE.Vector3();
const _v3B = new THREE.Vector3();
const _targetCamPos = new THREE.Vector3();
const _targetLookAt = new THREE.Vector3();
const _colA = new THREE.Color();
const _colB = new THREE.Color();

// Detect Software WebGL (SwiftShader / llvmpipe / WARP) once via renderer string
const isSoftwareGl = (() => {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
})();

// Deterministic hash for terrain relief and organic scale spots
function hash2(x, z) {
  const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

function groundHeightAt(x, z) {
  const r = Math.hypot(x, z);
  const centerFlat = THREE.MathUtils.smoothstep(r, 3.2, 12);
  const hills =
    (Math.sin(x * 0.24) * Math.cos(z * 0.22) * 1.15 +
      Math.sin(x * 0.55 + z * 0.4) * 0.35) *
    centerFlat;
  return hills;
}

// Species palette presets matched to clade + individuality
function getSpeciesPalette(dino) {
  const paletteOverrides = {
    tyrannosaurus: { primary: '#5c3b28', secondary: '#b99b7a', accent: '#8c2d19', stripe: '#382216' },
    spinosaurus: { primary: '#3d5a58', secondary: '#c7b897', accent: '#b44825', stripe: '#1e3235' },
    velociraptor: { primary: '#7a4928', secondary: '#e3c898', accent: '#b83e1f', stripe: '#2e1b0e' },
    dilophosaurus: { primary: '#44634f', secondary: '#d6ca9e', accent: '#c93b2b', stripe: '#203328' },
    carnotaurus: { primary: '#6e2d24', secondary: '#bfa082', accent: '#281715', stripe: '#421712' },
    giganotosaurus: { primary: '#4d5943', secondary: '#c6bc9c', accent: '#804127', stripe: '#293022' },
    allosaurus: { primary: '#495463', secondary: '#cad1d6', accent: '#9e3e24', stripe: '#272f38' },
    carcharodontosaurus: { primary: '#7d5736', secondary: '#d6be9c', accent: '#543118', stripe: '#4a311b' },
    yutyrannus: { primary: '#787e85', secondary: '#e6dfd3', accent: '#4a4e54', stripe: '#3b3e42' },
    cryolophosaurus: { primary: '#4d6c7d', secondary: '#dbe7ed', accent: '#b8482c', stripe: '#273b47' },
    brachiosaurus: { primary: '#576b49', secondary: '#b9c49d', accent: '#394a2e', stripe: '#36452c' },
    diplodocus: { primary: '#635c47', secondary: '#c4ba99', accent: '#453f2f', stripe: '#3b3628' },
    argentinosaurus: { primary: '#5b6657', secondary: '#bfc7b4', accent: '#3e473b', stripe: '#363d33' },
    mamenchisaurus: { primary: '#6a7856', secondary: '#cbd4b0', accent: '#8c693a', stripe: '#424d34' },
    triceratops: { primary: '#69513d', secondary: '#c9b399', accent: '#995833', stripe: '#423022' },
    styracosaurus: { primary: '#7d412d', secondary: '#d4b898', accent: '#b85c2e', stripe: '#4a2216' },
    stegosaurus: { primary: '#4e6644', secondary: '#c2cc9d', accent: '#a84725', stripe: '#2c3d25' },
    ankylosaurus: { primary: '#594e43', secondary: '#b3a392', accent: '#8c6e46', stripe: '#362e27' },
    parasaurolophus: { primary: '#486b5c', secondary: '#c9d4b4', accent: '#b85028', stripe: '#253d32' },
    iguanodon: { primary: '#5e6b48', secondary: '#c7cca8', accent: '#475234', stripe: '#384029' },
    mosasaurus: { primary: '#2b4f66', secondary: '#b8d0db', accent: '#1a3345', stripe: '#142636' },
    plesiosaurus: { primary: '#336270', secondary: '#c5dde3', accent: '#1e424f', stripe: '#193540' },
    elasmosaurus: { primary: '#2d586e', secondary: '#bed8e3', accent: '#1a3b4f', stripe: '#142d3d' },
    ichthyosaurus: { primary: '#39556b', secondary: '#d2e1e8', accent: '#1f3647', stripe: '#1a2c3b' },
    liopleurodon: { primary: '#243c4d', secondary: '#adc4cf', accent: '#142533', stripe: '#0e1a24' },
  };
  if (paletteOverrides[dino.id]) return paletteOverrides[dino.id];
  if (dino.habitatCategory === 'aquatic') {
    return { primary: '#2d586e', secondary: '#bdd6e0', accent: '#1a3b4f', stripe: '#152d3d' };
  }
  if (dino.habitatCategory === 'herbivore') {
    return { primary: '#546b48', secondary: '#c4cfab', accent: '#8c5e35', stripe: '#32422b' };
  }
  return { primary: '#694430', secondary: '#cfb393', accent: '#99381f', stripe: '#3d2417' };
}

// Generate procedural CanvasTexture for dinosaur skin & scales
function createDinoSkinTexture(palette, isMarine, maxAnisotropy) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  // Base gradient
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, palette.stripe);
  grad.addColorStop(0.35, palette.primary);
  grad.addColorStop(0.75, palette.primary);
  grad.addColorStop(1, palette.secondary);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle dorsal striping / camouflage bands
  ctx.fillStyle = palette.stripe;
  for (let i = 0; i < 14; i++) {
    const x = i * 40 + (i % 2) * 12;
    ctx.globalAlpha = 0.24;
    ctx.beginPath();
    ctx.ellipse(x, 120 + (i % 3) * 28, 14, 95, 0.22, 0, Math.PI * 2);
    ctx.fill();
  }

  // Organic reptile scales / pebble bump pattern
  ctx.globalAlpha = isMarine ? 0.12 : 0.22;
  for (let y = 0; y < 512; y += 14) {
    for (let x = 0; x < 512; x += 14) {
      const n = hash2(x, y);
      ctx.fillStyle = n > 0.5 ? '#ffffff' : '#000000';
      ctx.globalAlpha = isMarine ? 0.045 : 0.085;
      ctx.beginPath();
      ctx.arc(x + (y % 28 === 0 ? 7 : 0), y, 3.2 + n * 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

// Create radial contact shadow texture (zero 404)
function createRadialShadowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
  grad.addColorStop(0, 'rgba(15, 12, 10, 0.65)');
  grad.addColorStop(0.55, 'rgba(15, 12, 10, 0.28)');
  grad.addColorStop(1, 'rgba(15, 12, 10, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Procedural 5D Web Audio Engine (roars, footsteps, rain/wind ambience)
class SimAudioEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.ambienceGain = null;
    this.ambienceNode = null;
  }

  ensureContext() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  playRoar(dino) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const isHeavy = (dino?.weightKg || 2000) > 3000;
    const isTiny = (dino?.weightKg || 2000) < 120;
    const isAquatic = dino?.habitatCategory === 'aquatic';

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    if (isAquatic) {
      osc1.type = 'sine';
      osc2.type = 'triangle';
      osc1.frequency.setValueAtTime(140, now);
      osc1.frequency.exponentialRampToValueAtTime(52, now + 1.15);
      osc2.frequency.setValueAtTime(210, now);
      osc2.frequency.exponentialRampToValueAtTime(75, now + 1.15);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(480, now);
    } else if (isTiny) {
      osc1.type = 'sawtooth';
      osc2.type = 'square';
      osc1.frequency.setValueAtTime(520, now);
      osc1.frequency.exponentialRampToValueAtTime(240, now + 0.55);
      osc2.frequency.setValueAtTime(640, now);
      osc2.frequency.exponentialRampToValueAtTime(290, now + 0.55);
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(900, now);
    } else {
      const baseFreq = isHeavy ? 88 : 135;
      osc1.type = 'sawtooth';
      osc2.type = 'triangle';
      osc1.frequency.setValueAtTime(baseFreq * 1.4, now);
      osc1.frequency.exponentialRampToValueAtTime(baseFreq * 0.52, now + 1.25);
      osc2.frequency.setValueAtTime(baseFreq * 0.72, now);
      osc2.frequency.exponentialRampToValueAtTime(baseFreq * 0.35, now + 1.25);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(isHeavy ? 420 : 620, now);
      filter.frequency.exponentialRampToValueAtTime(160, now + 1.2);
    }

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.14);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.3);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 1.35);
    osc2.stop(now + 1.35);
  }

  playFootstep(weightKg = 3000) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const startFreq = weightKg > 5000 ? 74 : 105;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.18);

    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  setWeatherAmbience(weather) {
    this.stopAmbience();
    if (!this.enabled || weather === 'clear') return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const bufferSize = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    if (weather === 'rain') {
      filter.type = 'bandpass';
      filter.frequency.value = 1100;
      filter.Q.value = 0.7;
      gain.gain.value = 0.04;
    } else if (weather === 'ash') {
      filter.type = 'lowpass';
      filter.frequency.value = 240;
      gain.gain.value = 0.055;
    } else {
      filter.type = 'bandpass';
      filter.frequency.value = 460;
      filter.Q.value = 1.6;
      gain.gain.value = 0.025;
    }

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start();

    this.ambienceNode = noise;
    this.ambienceGain = gain;
  }

  stopAmbience() {
    if (this.ambienceNode) {
      try {
        this.ambienceNode.stop();
        this.ambienceNode.disconnect();
      } catch {
        // ignore
      }
      this.ambienceNode = null;
      this.ambienceGain = null;
    }
  }
}

// Helper to track geometries/materials/textures for proper disposal
function disposeObjectTree(root) {
  if (!root) return;
  const geoms = new Set();
  const mats = new Set();
  const texs = new Set();

  root.traverse((obj) => {
    if (obj.geometry) geoms.add(obj.geometry);
    if (obj.material) {
      const arr = Array.isArray(obj.material) ? obj.material : [obj.material];
      arr.forEach((m) => {
        mats.add(m);
        ['map', 'roughnessMap', 'normalMap', 'alphaMap'].forEach((k) => {
          if (m[k]) texs.add(m[k]);
        });
      });
    }
  });

  geoms.forEach((g) => g.dispose());
  mats.forEach((m) => m.dispose());
  texs.forEach((t) => t.dispose());
}

// Build proportional 1.75m Modern Human Scale Figure (grounded at y=0)
function buildHumanScaleFigure() {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: 0xe6dec8,
    roughness: 0.55,
    metalness: 0.08,
  });
  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x9a4728,
    roughness: 0.5,
    metalness: 0.15,
  });

  // Pedestal ring
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, 0.06, 24), baseMat);
  disc.position.y = 0.03;
  group.add(disc);

  // Legs
  const legGeo = new THREE.CapsuleGeometry(0.08, 0.68, 6, 12);
  const leftLeg = new THREE.Mesh(legGeo, mat);
  leftLeg.position.set(-0.12, 0.44, 0);
  const rightLeg = new THREE.Mesh(legGeo, mat);
  rightLeg.position.set(0.12, 0.44, 0);
  group.add(leftLeg, rightLeg);

  // Torso
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.44, 8, 14), mat);
  torso.position.set(0, 1.12, 0);
  group.add(torso);

  // Arms
  const armGeo = new THREE.CapsuleGeometry(0.055, 0.46, 6, 10);
  const leftArm = new THREE.Mesh(armGeo, mat);
  leftArm.position.set(-0.26, 1.1, 0);
  leftArm.rotation.z = 0.12;
  const rightArm = new THREE.Mesh(armGeo, mat);
  rightArm.position.set(0.26, 1.1, 0);
  rightArm.rotation.z = -0.12;
  group.add(leftArm, rightArm);

  // Head
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 16), mat);
  head.position.set(0, 1.62, 0);
  group.add(head);

  group.traverse((m) => {
    if (m.isMesh) {
      m.castShadow = !isSoftwareGl;
      m.receiveShadow = true;
    }
  });

  return group;
}

// Build composite 15–24 part articulated Dinosaur / Marine Reptile 3D Rig
function buildDinoRig(dino, maxAnisotropy) {
  const root = new THREE.Group();
  const palette = getSpeciesPalette(dino);
  const isMarine = dino.habitatCategory === 'aquatic';
  const skinTex = createDinoSkinTexture(palette, isMarine, maxAnisotropy);

  const skinMat = new THREE.MeshStandardMaterial({
    map: skinTex,
    roughness: isMarine ? 0.42 : 0.72,
    metalness: isMarine ? 0.12 : 0.04,
  });

  const bellyMat = new THREE.MeshStandardMaterial({
    color: palette.secondary,
    roughness: isMarine ? 0.46 : 0.78,
    metalness: 0.02,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: palette.accent,
    roughness: 0.56,
    metalness: 0.08,
  });

  const hornMat = new THREE.MeshStandardMaterial({
    color: 0xf4ead5,
    roughness: 0.3,
    metalness: 0.05,
  });

  const eyeWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    roughness: 0.12,
    metalness: 0.05,
  });

  const pupilMat = new THREE.MeshStandardMaterial({
    color: 0x111111,
    roughness: 0.1,
    metalness: 0.1,
  });

  const xrayBoneMat = new THREE.MeshStandardMaterial({
    color: 0xf8e7c4,
    emissive: 0x6b4f1d,
    emissiveIntensity: 0.65,
    roughness: 0.35,
    metalness: 0.1,
  });

  const xrayWireMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.35,
    transparent: true,
    opacity: 0.22,
    wireframe: true,
  });

  const skinMeshes = [];
  const boneGroup = new THREE.Group();
  boneGroup.visible = false;

  function addSkin(mesh, parent) {
    mesh.userData.originalMat = mesh.material;
    skinMeshes.push(mesh);
    parent.add(mesh);
    return mesh;
  }

  function addBone(geo, pos, rot, parent = boneGroup) {
    const m = new THREE.Mesh(geo, xrayBoneMat);
    if (pos) m.position.set(pos[0], pos[1], pos[2]);
    if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
    parent.add(m);
    return m;
  }

  // Normalized stage scale factor so small & giant species stay nicely inspectable while preserving posture
  const normScale = THREE.MathUtils.clamp(Math.pow((dino.lengthM || 10) / 10, 0.35), 0.75, 1.48);

  const rig = {
    root,
    bodyGroup: new THREE.Group(),
    headGroup: new THREE.Group(),
    lowerJawPivot: new THREE.Group(),
    neckSegments: [],
    tailSegments: [],
    limbs: {},
    skinMeshes,
    boneGroup,
    xrayWireMat,
    type: 'theropod',
    normScale,
  };

  root.add(rig.bodyGroup);
  rig.bodyGroup.add(boneGroup);

  // Determine architectural body plan
  const isSauropod = dino.clade === 'sauropods';
  const isCeratopsian = dino.clade === 'ceratopsians';
  const isThyreophoran = dino.clade === 'thyreophorans';
  const isOrnithopod = dino.clade === 'ornithopods';

  if (isMarine) {
    rig.type = 'aquatic';
    const isLongNeck = dino.id === 'plesiosaurus' || dino.id === 'elasmosaurus';
    const isIchthyo = dino.id === 'ichthyosaurus';
    const bodyHeight = 2.15;
    rig.bodyGroup.position.y = bodyHeight;

    // Streamlined marine torso
    const torsoGeo = new THREE.CapsuleGeometry(isLongNeck ? 0.72 : 0.85, isLongNeck ? 1.8 : 2.35, 12, 24);
    torsoGeo.rotateZ(Math.PI / 2);
    const torso = addSkin(new THREE.Mesh(torsoGeo, skinMat), rig.bodyGroup);
    torso.scale.set(1, 0.85, 1.05);

    const bellyGeo = new THREE.CapsuleGeometry(0.62, 1.8, 10, 18);
    bellyGeo.rotateZ(Math.PI / 2);
    const belly = addSkin(new THREE.Mesh(bellyGeo, bellyMat), rig.bodyGroup);
    belly.position.set(0, -0.22, 0);
    belly.scale.set(1, 0.65, 0.92);

    // Dorsal fin for Ichthyosaurus
    if (isIchthyo) {
      const finShape = new THREE.Shape();
      finShape.moveTo(-0.35, 0);
      finShape.quadraticCurveTo(-0.1, 0.95, 0.45, 0.92);
      finShape.quadraticCurveTo(0.18, 0.35, 0.32, 0);
      const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.08, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02 });
      finGeo.translate(0, 0, -0.04);
      const fin = addSkin(new THREE.Mesh(finGeo, accentMat), rig.bodyGroup);
      fin.position.set(0, 0.55, 0);
    }

    // 4 Hydrofoil Flippers
    const flipperShape = new THREE.Shape();
    flipperShape.moveTo(0, 0);
    flipperShape.quadraticCurveTo(0.38, -0.22, 1.15, -0.68);
    flipperShape.quadraticCurveTo(0.42, -0.62, -0.15, -0.22);
    flipperShape.closePath();
    const flipperGeo = new THREE.ExtrudeGeometry(flipperShape, {
      depth: 0.08,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.025,
      bevelSegments: 2,
    });
    flipperGeo.rotateX(Math.PI / 2);

    const makeFlipper = (x, y, z, sideSign, scale = 1) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, z);
      const mesh = addSkin(new THREE.Mesh(flipperGeo, accentMat), pivot);
      mesh.scale.set(scale, scale, scale * sideSign);
      rig.bodyGroup.add(pivot);
      return pivot;
    };

    rig.limbs.fl = makeFlipper(0.75, -0.15, 0.68, 1, isLongNeck ? 1.2 : 1.05);
    rig.limbs.fr = makeFlipper(0.75, -0.15, -0.68, -1, isLongNeck ? 1.2 : 1.05);
    rig.limbs.hl = makeFlipper(-0.75, -0.15, 0.58, 1, isLongNeck ? 1.1 : 0.72);
    rig.limbs.hr = makeFlipper(-0.75, -0.15, -0.58, -1, isLongNeck ? 1.1 : 0.72);

    // Neck chain (long for Plesiosaurus/Elasmosaurus, muscular short for Mosasaurus/Liopleurodon)
    let neckParent = rig.bodyGroup;
    const segCount = isLongNeck ? 5 : 2;
    const segLen = dino.id === 'elasmosaurus' ? 0.68 : isLongNeck ? 0.5 : 0.48;
    for (let i = 0; i < segCount; i++) {
      const segPivot = new THREE.Group();
      segPivot.position.set(i === 0 ? 1.25 : segLen, i === 0 ? 0.1 : 0.14, 0);
      const r0 = isLongNeck ? 0.24 - i * 0.02 : 0.54 - i * 0.08;
      const segGeo = new THREE.CapsuleGeometry(r0, segLen * 0.85, 8, 14);
      segGeo.rotateZ(Math.PI / 2);
      const segMesh = addSkin(new THREE.Mesh(segGeo, skinMat), segPivot);
      segMesh.position.x = segLen * 0.45;
      neckParent.add(segPivot);
      rig.neckSegments.push(segPivot);
      neckParent = segPivot;
    }

    // Marine Skull + Hinged Jaw + Teeth
    rig.headGroup.position.set(segLen * 0.9, 0.04, 0);
    neckParent.add(rig.headGroup);
    const snoutLen = isLongNeck ? 0.65 : 1.28;
    const upperGeo = new THREE.CapsuleGeometry(isLongNeck ? 0.16 : 0.28, snoutLen, 8, 16);
    upperGeo.rotateZ(Math.PI / 2);
    const upperSkull = addSkin(new THREE.Mesh(upperGeo, skinMat), rig.headGroup);
    upperSkull.position.set(snoutLen * 0.42, 0.1, 0);
    upperSkull.scale.set(1, 0.72, 0.85);

    rig.lowerJawPivot.position.set(0.08, -0.02, 0);
    rig.headGroup.add(rig.lowerJawPivot);
    const lowerGeo = new THREE.CapsuleGeometry(isLongNeck ? 0.12 : 0.22, snoutLen * 0.94, 8, 14);
    lowerGeo.rotateZ(Math.PI / 2);
    const lowerJaw = addSkin(new THREE.Mesh(lowerGeo, bellyMat), rig.lowerJawPivot);
    lowerJaw.position.set(snoutLen * 0.38, -0.04, 0);
    lowerJaw.scale.set(1, 0.52, 0.76);

    // Marine Teeth
    const toothGeo = new THREE.ConeGeometry(0.032, 0.11, 6);
    for (let t = 0; t < 5; t++) {
      const tx = 0.26 + t * (snoutLen * 0.16);
      [-0.14, 0.14].forEach((tz) => {
        const ut = addSkin(new THREE.Mesh(toothGeo, hornMat), rig.headGroup);
        ut.position.set(tx, -0.05, tz);
        ut.rotation.x = Math.PI;
        const lt = addSkin(new THREE.Mesh(toothGeo, hornMat), rig.lowerJawPivot);
        lt.position.set(tx, 0.03, tz * 0.85);
      });
    }

    // Eyes
    const eyeR = isLongNeck ? 0.075 : 0.11;
    [-0.22, 0.22].forEach((ez) => {
      const eye = addSkin(new THREE.Mesh(new THREE.SphereGeometry(eyeR, 12, 12), eyeWhiteMat), rig.headGroup);
      eye.position.set(0.28, 0.2, ez);
      const pupil = addSkin(new THREE.Mesh(new THREE.SphereGeometry(eyeR * 0.56, 10, 10), pupilMat), rig.headGroup);
      pupil.position.set(0.3, 0.2, ez + Math.sign(ez) * eyeR * 0.55);
    });

    // Articulated Fluke Tail Chain
    let tailParent = rig.bodyGroup;
    for (let i = 0; i < 4; i++) {
      const tPivot = new THREE.Group();
      tPivot.position.set(i === 0 ? -1.45 : -0.78, 0, 0);
      const r = 0.45 - i * 0.09;
      const tGeo = new THREE.CapsuleGeometry(r, 0.75, 8, 14);
      tGeo.rotateZ(Math.PI / 2);
      const tMesh = addSkin(new THREE.Mesh(tGeo, skinMat), tPivot);
      tMesh.position.x = -0.38;
      if (i === 3) {
        const flukeShape = new THREE.Shape();
        flukeShape.moveTo(0, 0);
        flukeShape.quadraticCurveTo(-0.45, 0.72, -0.78, 0.92);
        flukeShape.quadraticCurveTo(-0.45, 0, -0.78, -0.82);
        flukeShape.quadraticCurveTo(-0.4, -0.45, 0, 0);
        const flukeGeo = new THREE.ExtrudeGeometry(flukeShape, { depth: 0.06, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02 });
        flukeGeo.translate(0, 0, -0.03);
        const fluke = addSkin(new THREE.Mesh(flukeGeo, accentMat), tPivot);
        fluke.position.x = -0.72;
      }
      tailParent.add(tPivot);
      rig.tailSegments.push(tPivot);
      tailParent = tPivot;
    }

    // Internal Spine & Rib Bones for X-Ray Mode
    for (let x = -1.2; x <= 1.2; x += 0.35) {
      addBone(new THREE.SphereGeometry(0.11, 8, 8), [x, 0.18, 0]);
      addBone(new THREE.TorusGeometry(0.45 - Math.abs(x) * 0.14, 0.035, 6, 12, Math.PI * 1.35), [x, -0.08, 0], [0, Math.PI / 2, -0.7]);
    }
  } else if (isSauropod) {
    rig.type = 'quadruped';
    const isBrachio = dino.id === 'brachiosaurus';
    const torsoY = isBrachio ? 2.9 : 2.35;
    rig.bodyGroup.position.y = torsoY;

    // Massive Sauropod Barrel Torso
    const torsoGeo = new THREE.CapsuleGeometry(1.05, 1.85, 12, 24);
    torsoGeo.rotateZ(Math.PI / 2);
    const torso = addSkin(new THREE.Mesh(torsoGeo, skinMat), rig.bodyGroup);
    if (isBrachio) torso.rotation.z = 0.24;

    const bellyGeo = new THREE.CapsuleGeometry(0.9, 1.5, 10, 18);
    bellyGeo.rotateZ(Math.PI / 2);
    const belly = addSkin(new THREE.Mesh(bellyGeo, bellyMat), rig.bodyGroup);
    belly.position.set(0, -0.26, 0);
    if (isBrachio) belly.rotation.z = 0.24;

    // 4 Pillar Legs
    const makePillarLeg = (x, yOffset, z, h) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, yOffset, z);
      const legMesh = addSkin(new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.26, h, 14), skinMat), pivot);
      legMesh.position.y = -h * 0.5;
      const foot = addSkin(new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.36, 0.22, 14), accentMat), pivot);
      foot.position.y = -h + 0.11;
      rig.bodyGroup.add(pivot);
      return pivot;
    };

    const frontH = isBrachio ? 3.05 : 2.25;
    const hindH = isBrachio ? 2.25 : 2.35;
    rig.limbs.fl = makePillarLeg(0.95, 0.15, 0.65, frontH);
    rig.limbs.fr = makePillarLeg(0.95, 0.15, -0.65, frontH);
    rig.limbs.hl = makePillarLeg(-0.95, -0.05, 0.65, hindH);
    rig.limbs.hr = makePillarLeg(-0.95, -0.05, -0.65, hindH);

    // Sweeping 4-Segment Long Neck
    let neckParent = rig.bodyGroup;
    const segLen = dino.id === 'mamenchisaurus' ? 1.12 : 0.92;
    for (let i = 0; i < 4; i++) {
      const nPivot = new THREE.Group();
      nPivot.position.set(i === 0 ? 1.25 : segLen * 0.85, i === 0 ? (isBrachio ? 0.55 : 0.25) : 0.45, 0);
      nPivot.rotation.z = isBrachio ? (i === 0 ? 0.55 : 0.15) : (i === 0 ? 0.3 : 0.08);
      const r = 0.46 - i * 0.075;
      const nGeo = new THREE.CapsuleGeometry(r, segLen, 8, 16);
      nGeo.rotateZ(Math.PI / 2);
      const nMesh = addSkin(new THREE.Mesh(nGeo, skinMat), nPivot);
      nMesh.position.x = segLen * 0.45;
      neckParent.add(nPivot);
      rig.neckSegments.push(nPivot);
      neckParent = nPivot;
    }

    // Sauropod Head + Nasal Crest + Jaw
    rig.headGroup.position.set(segLen * 0.9, 0.05, 0);
    rig.headGroup.rotation.z = -0.45;
    neckParent.add(rig.headGroup);
    const skullGeo = new THREE.CapsuleGeometry(0.24, 0.46, 8, 14);
    skullGeo.rotateZ(Math.PI / 2);
    const skull = addSkin(new THREE.Mesh(skullGeo, skinMat), rig.headGroup);
    skull.position.set(0.22, 0.08, 0);
    if (isBrachio) {
      const crest = addSkin(new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 12), accentMat), rig.headGroup);
      crest.position.set(0.22, 0.24, 0);
      crest.scale.set(1.2, 1.35, 0.8);
    }

    rig.lowerJawPivot.position.set(0.05, -0.05, 0);
    rig.headGroup.add(rig.lowerJawPivot);
    const jawGeo = new THREE.CapsuleGeometry(0.14, 0.42, 6, 12);
    jawGeo.rotateZ(Math.PI / 2);
    const jaw = addSkin(new THREE.Mesh(jawGeo, bellyMat), rig.lowerJawPivot);
    jaw.position.set(0.2, -0.03, 0);

    [-0.17, 0.17].forEach((ez) => {
      const eye = addSkin(new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 10), eyeWhiteMat), rig.headGroup);
      eye.position.set(0.2, 0.16, ez);
      const pupil = addSkin(new THREE.Mesh(new THREE.SphereGeometry(0.038, 8, 8), pupilMat), rig.headGroup);
      pupil.position.set(0.22, 0.16, ez + Math.sign(ez) * 0.035);
    });

    // Long Whip Tail (5 segments)
    let tailParent = rig.bodyGroup;
    for (let i = 0; i < 5; i++) {
      const tPivot = new THREE.Group();
      tPivot.position.set(i === 0 ? -1.4 : -0.82, i === 0 ? 0.1 : 0, 0);
      const r = 0.44 - i * 0.072;
      const tGeo = new THREE.CapsuleGeometry(Math.max(0.06, r), 0.82, 8, 12);
      tGeo.rotateZ(Math.PI / 2);
      const tMesh = addSkin(new THREE.Mesh(tGeo, skinMat), tPivot);
      tMesh.position.x = -0.4;
      tailParent.add(tPivot);
      rig.tailSegments.push(tPivot);
      tailParent = tPivot;
    }

    for (let x = -1.2; x <= 1.1; x += 0.38) {
      addBone(new THREE.SphereGeometry(0.15, 8, 8), [x, 0.35, 0]);
      addBone(new THREE.TorusGeometry(0.68 - Math.abs(x) * 0.15, 0.05, 6, 12, Math.PI * 1.4), [x, 0.0, 0], [0, Math.PI / 2, -0.75]);
    }
  } else if (isCeratopsian || isThyreophoran) {
    rig.type = 'quadruped';
    const isDomed = dino.id === 'pachycephalosaurus';
    rig.bodyGroup.position.y = 1.68;

    // Armored Quadruped Torso
    const torsoGeo = new THREE.CapsuleGeometry(0.9, 1.55, 12, 22);
    torsoGeo.rotateZ(Math.PI / 2);
    const torso = addSkin(new THREE.Mesh(torsoGeo, skinMat), rig.bodyGroup);
    torso.scale.set(1, 0.92, 1.15);

    const bellyGeo = new THREE.CapsuleGeometry(0.75, 1.35, 10, 18);
    bellyGeo.rotateZ(Math.PI / 2);
    const belly = addSkin(new THREE.Mesh(bellyGeo, bellyMat), rig.bodyGroup);
    belly.position.set(0, -0.25, 0);

    // 4 Sturdy Legs
    const makeLeg = (x, z, h) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, -0.1, z);
      const m = addSkin(new THREE.Mesh(new THREE.CapsuleGeometry(0.24, h - 0.35, 8, 12), skinMat), pivot);
      m.position.y = -h * 0.48;
      const foot = addSkin(new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.2, 12), accentMat), pivot);
      foot.position.y = -h + 0.14;
      rig.bodyGroup.add(pivot);
      return pivot;
    };
    rig.limbs.fl = makeLeg(0.75, 0.62, 1.58);
    rig.limbs.fr = makeLeg(0.75, -0.62, 1.58);
    rig.limbs.hl = makeLeg(-0.78, 0.62, 1.58);
    rig.limbs.hr = makeLeg(-0.78, -0.62, 1.58);

    // Stegosaurus Diamond Plates OR Ankylosaurus Armor Scutes
    if (dino.id === 'stegosaurus') {
      const plateShape = new THREE.Shape();
      plateShape.moveTo(-0.32, 0);
      plateShape.lineTo(-0.18, 0.72);
      plateShape.lineTo(0.18, 0.95);
      plateShape.lineTo(0.36, 0.38);
      plateShape.lineTo(0.24, 0);
      plateShape.closePath();
      const plateGeo = new THREE.ExtrudeGeometry(plateShape, { depth: 0.06, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015 });
      plateGeo.translate(0, 0, -0.03);
      for (let i = 0; i < 6; i++) {
        const p = addSkin(new THREE.Mesh(plateGeo, accentMat), rig.bodyGroup);
        const s = 1 - Math.abs(i - 2.5) * 0.14;
        p.scale.set(s, s, 1);
        p.position.set(1.0 - i * 0.44, 0.65, (i % 2 === 0 ? 1 : -1) * 0.16);
      }
    } else if (dino.id === 'ankylosaurus') {
      const spikeGeo = new THREE.ConeGeometry(0.12, 0.34, 8);
      for (let r = -0.8; r <= 0.8; r += 0.4) {
        [-0.85, -0.45, 0, 0.45, 0.85].forEach((zPos) => {
          const sp = addSkin(new THREE.Mesh(spikeGeo, hornMat), rig.bodyGroup);
          sp.position.set(r, 0.68 - Math.abs(zPos) * 0.32, zPos);
          sp.rotation.x = zPos * 0.7;
        });
      }
    }

    // Neck + Head
    const neck = new THREE.Group();
    neck.position.set(1.05, 0.18, 0);
    rig.bodyGroup.add(neck);
    rig.neckSegments.push(neck);

    rig.headGroup.position.set(0.35, 0.08, 0);
    neck.add(rig.headGroup);

    const skullGeo = new THREE.CapsuleGeometry(0.42, 0.65, 10, 16);
    skullGeo.rotateZ(Math.PI / 2);
    const skull = addSkin(new THREE.Mesh(skullGeo, skinMat), rig.headGroup);
    skull.position.set(0.38, 0.1, 0);

    // Beak / Lower Jaw
    rig.lowerJawPivot.position.set(0.15, -0.14, 0);
    rig.headGroup.add(rig.lowerJawPivot);
    const jawGeo = new THREE.CapsuleGeometry(0.24, 0.54, 8, 12);
    jawGeo.rotateZ(Math.PI / 2);
    const jaw = addSkin(new THREE.Mesh(jawGeo, bellyMat), rig.lowerJawPivot);
    jaw.position.set(0.34, -0.02, 0);

    // Ceratopsian Frill & Horns
    if (isCeratopsian && !isDomed) {
      const frillShape = new THREE.Shape();
      frillShape.absarc(0, 0.25, 0.92, -0.25, Math.PI + 0.25, false);
      frillShape.closePath();
      const frillGeo = new THREE.ExtrudeGeometry(frillShape, {
        depth: 0.14,
        bevelEnabled: true,
        bevelThickness: 0.04,
        bevelSize: 0.04,
        bevelSegments: 2,
      });
      frillGeo.rotateY(Math.PI / 2);
      frillGeo.rotateZ(-0.36);
      const frill = addSkin(new THREE.Mesh(frillGeo, accentMat), rig.headGroup);
      frill.position.set(-0.18, 0.18, 0);

      // Brow Horns & Nasal Horn
      if (dino.id === 'styracosaurus') {
        const nasalHorn = addSkin(new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.72, 10), hornMat), rig.headGroup);
        nasalHorn.position.set(0.75, 0.52, 0);
        nasalHorn.rotation.z = -0.35;
        for (let a = -2; a <= 2; a++) {
          const sp = addSkin(new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.56, 8), hornMat), frill);
          sp.position.set(-0.25, 0.95 + Math.cos(a * 0.45) * 0.2, a * 0.34);
          sp.rotation.z = 0.55;
          sp.rotation.x = a * 0.28;
        }
      } else {
        const browHornGeo = new THREE.ConeGeometry(0.08, 0.88, 10);
        [-0.24, 0.24].forEach((hz) => {
          const h = addSkin(new THREE.Mesh(browHornGeo, hornMat), rig.headGroup);
          h.position.set(0.55, 0.52, hz);
          h.rotation.z = -0.82;
          h.rotation.x = hz * 0.25;
        });
        const nasal = addSkin(new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.34, 8), hornMat), rig.headGroup);
        nasal.position.set(0.84, 0.32, 0);
        nasal.rotation.z = -0.4;
      }
    } else if (isDomed) {
      const dome = addSkin(new THREE.Mesh(new THREE.SphereGeometry(0.38, 16, 16), hornMat), rig.headGroup);
      dome.position.set(0.32, 0.42, 0);
      dome.scale.set(1.15, 0.85, 0.95);
    }

    [-0.3, 0.3].forEach((ez) => {
      const eye = addSkin(new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 10), eyeWhiteMat), rig.headGroup);
      eye.position.set(0.38, 0.22, ez);
      const pupil = addSkin(new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 8), pupilMat), rig.headGroup);
      pupil.position.set(0.4, 0.22, ez + Math.sign(ez) * 0.04);
    });

    // Tail Chain (+ Tail Club or Thagomizer Spikes)
    let tailParent = rig.bodyGroup;
    for (let i = 0; i < 4; i++) {
      const tPivot = new THREE.Group();
      tPivot.position.set(i === 0 ? -1.15 : -0.62, 0, 0);
      const r = 0.36 - i * 0.065;
      const tGeo = new THREE.CapsuleGeometry(Math.max(0.08, r), 0.62, 8, 12);
      tGeo.rotateZ(Math.PI / 2);
      const tMesh = addSkin(new THREE.Mesh(tGeo, skinMat), tPivot);
      tMesh.position.x = -0.3;

      if (i === 3 && dino.id === 'ankylosaurus') {
        const club = addSkin(new THREE.Mesh(new THREE.SphereGeometry(0.34, 14, 14), hornMat), tPivot);
        club.position.x = -0.65;
        club.scale.set(1.25, 0.85, 1.15);
      } else if (i === 3 && dino.id === 'stegosaurus') {
        const thagGeo = new THREE.ConeGeometry(0.055, 0.56, 8);
        [-0.16, 0.16].forEach((sz) => {
          const sp1 = addSkin(new THREE.Mesh(thagGeo, hornMat), tPivot);
          sp1.position.set(-0.45, 0.2, sz);
          sp1.rotation.set(sz * 2.2, 0, 0.45);
          const sp2 = addSkin(new THREE.Mesh(thagGeo, hornMat), tPivot);
          sp2.position.set(-0.66, 0.16, sz);
          sp2.rotation.set(sz * 2.2, 0, 0.65);
        });
      }
      tailParent.add(tPivot);
      rig.tailSegments.push(tPivot);
      tailParent = tPivot;
    }

    for (let x = -0.95; x <= 0.95; x += 0.32) {
      addBone(new THREE.SphereGeometry(0.13, 8, 8), [x, 0.32, 0]);
      addBone(new THREE.TorusGeometry(0.56 - Math.abs(x) * 0.14, 0.04, 6, 12, Math.PI * 1.4), [x, 0, 0], [0, Math.PI / 2, -0.75]);
    }
  } else {
    // Bipedal Theropods & Ornithopods
    rig.type = 'theropod';
    const isSpino = dino.id === 'spinosaurus';
    const isFeathered = dino.id === 'velociraptor' || dino.id === 'yutyrannus' || dino.id === 'deinonychus';
    const isPara = dino.id === 'parasaurolophus';
    const isCory = dino.id === 'corythosaurus';
    const hasDoubleCrest = dino.id === 'dilophosaurus' || dino.id === 'cryolophosaurus';
    const hasHorns = dino.id === 'carnotaurus';

    const hipHeight = 2.05;
    rig.bodyGroup.position.y = hipHeight;

    // Muscular Bipedal Torso
    const torsoGeo = new THREE.CapsuleGeometry(0.76, 1.55, 12, 24);
    torsoGeo.rotateZ(Math.PI / 2 - 0.14);
    const torso = addSkin(new THREE.Mesh(torsoGeo, skinMat), rig.bodyGroup);

    const bellyGeo = new THREE.CapsuleGeometry(0.62, 1.28, 10, 18);
    bellyGeo.rotateZ(Math.PI / 2 - 0.14);
    const belly = addSkin(new THREE.Mesh(bellyGeo, bellyMat), rig.bodyGroup);
    belly.position.set(0.04, -0.22, 0);

    // Spinosaurus Dorsal Sail
    if (isSpino) {
      const sailShape = new THREE.Shape();
      sailShape.moveTo(-0.95, 0);
      sailShape.quadraticCurveTo(-0.45, 1.75, 0.15, 1.82);
      sailShape.quadraticCurveTo(0.85, 1.6, 1.05, 0);
      sailShape.closePath();
      const sailGeo = new THREE.ExtrudeGeometry(sailShape, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02 });
      sailGeo.translate(0, 0, -0.04);
      const sail = addSkin(new THREE.Mesh(sailGeo, accentMat), rig.bodyGroup);
      sail.position.set(-0.08, 0.45, 0);
    }

    // Hind Legs (Thigh + Shin + Clawed Foot)
    const makeBipedLeg = (zSide) => {
      const pivot = new THREE.Group();
      pivot.position.set(-0.15, -0.1, zSide);
      const thigh = addSkin(new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.72, 8, 14), skinMat), pivot);
      thigh.position.set(0.05, -0.42, 0);
      thigh.rotation.z = 0.25;

      const shin = addSkin(new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.85, 8, 12), skinMat), pivot);
      shin.position.set(-0.04, -1.16, 0);
      shin.rotation.z = -0.22;

      const foot = addSkin(new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.45, 6, 10), accentMat), pivot);
      foot.rotation.z = Math.PI / 2;
      foot.position.set(0.18, -1.8, 0);

      [-0.1, 0, 0.1].forEach((cz) => {
        const claw = addSkin(new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.2, 6), hornMat), pivot);
        claw.position.set(0.46, -1.82, cz);
        claw.rotation.z = -Math.PI / 2 + 0.3;
      });
      rig.bodyGroup.add(pivot);
      return pivot;
    };

    rig.limbs.hl = makeBipedLeg(0.54);
    rig.limbs.hr = makeBipedLeg(-0.54);

    // Forelimbs / Arms
    const armScale = dino.id === 'tyrannosaurus' || dino.id === 'carnotaurus' ? 0.55 : isOrnithopod ? 1.25 : 0.92;
    const makeArm = (zSide) => {
      const pivot = new THREE.Group();
      pivot.position.set(0.88, -0.12, zSide);
      const arm = addSkin(new THREE.Mesh(new THREE.CapsuleGeometry(0.11 * armScale, 0.52 * armScale, 6, 10), skinMat), pivot);
      arm.position.set(0.16 * armScale, -0.22 * armScale, 0);
      arm.rotation.z = 0.55;
      const hand = addSkin(new THREE.Mesh(new THREE.ConeGeometry(0.06 * armScale, 0.24 * armScale, 6), hornMat), pivot);
      hand.position.set(0.32 * armScale, -0.45 * armScale, 0);
      hand.rotation.z = -0.6;
      rig.bodyGroup.add(pivot);
      return pivot;
    };
    rig.limbs.fl = makeArm(0.5);
    rig.limbs.fr = makeArm(-0.5);

    // S-Curved Neck
    const neckPivot = new THREE.Group();
    neckPivot.position.set(0.95, 0.38, 0);
    const neckGeo = new THREE.CapsuleGeometry(0.36, 0.72, 8, 14);
    neckGeo.rotateZ(Math.PI / 2 - 0.55);
    const neckMesh = addSkin(new THREE.Mesh(neckGeo, skinMat), neckPivot);
    neckMesh.position.set(0.28, 0.3, 0);
    rig.bodyGroup.add(neckPivot);
    rig.neckSegments.push(neckPivot);

    // Skull + Teeth + Eyes + Species Crests
    rig.headGroup.position.set(0.62, 0.62, 0);
    neckPivot.add(rig.headGroup);

    const skullLen = isSpino ? 1.15 : isOrnithopod ? 0.88 : 0.98;
    const skullGeo = new THREE.CapsuleGeometry(isOrnithopod ? 0.28 : 0.34, skullLen, 10, 16);
    skullGeo.rotateZ(Math.PI / 2);
    const skull = addSkin(new THREE.Mesh(skullGeo, skinMat), rig.headGroup);
    skull.position.set(skullLen * 0.44, 0.14, 0);
    skull.scale.set(1, 0.85, 0.82);

    rig.lowerJawPivot.position.set(0.1, -0.02, 0);
    rig.headGroup.add(rig.lowerJawPivot);
    const jawGeo = new THREE.CapsuleGeometry(0.2, skullLen * 0.88, 8, 14);
    jawGeo.rotateZ(Math.PI / 2);
    const jaw = addSkin(new THREE.Mesh(jawGeo, bellyMat), rig.lowerJawPivot);
    jaw.position.set(skullLen * 0.4, -0.06, 0);
    jaw.scale.set(1, 0.65, 0.74);

    if (!isOrnithopod) {
      const toothGeo = new THREE.ConeGeometry(0.036, 0.14, 6);
      for (let t = 0; t < 5; t++) {
        const tx = 0.25 + t * 0.15;
        [-0.17, 0.17].forEach((tz) => {
          const ut = addSkin(new THREE.Mesh(toothGeo, hornMat), rig.headGroup);
          ut.position.set(tx, -0.07, tz);
          ut.rotation.x = Math.PI;
          const lt = addSkin(new THREE.Mesh(toothGeo, hornMat), rig.lowerJawPivot);
          lt.position.set(tx, 0.02, tz * 0.86);
        });
      }
    }

    if (isPara) {
      const crest = addSkin(new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.95, 8, 12), accentMat), rig.headGroup);
      crest.position.set(-0.22, 0.56, 0);
      crest.rotation.z = 0.88;
    } else if (isCory) {
      const helm = addSkin(new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 14), accentMat), rig.headGroup);
      helm.position.set(0.22, 0.44, 0);
      helm.scale.set(1.3, 1.1, 0.45);
    } else if (hasDoubleCrest) {
      [-0.12, 0.12].forEach((cz) => {
        const c = addSkin(new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 12), accentMat), rig.headGroup);
        c.position.set(0.42, 0.48, cz);
        c.scale.set(1.4, 0.9, 0.22);
      });
    } else if (hasHorns) {
      [-0.22, 0.22].forEach((hz) => {
        const h = addSkin(new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.34, 8), hornMat), rig.headGroup);
        h.position.set(0.22, 0.48, hz);
        h.rotation.x = hz * 1.4;
      });
    }

    [-0.26, 0.26].forEach((ez) => {
      const eye = addSkin(new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 12), eyeWhiteMat), rig.headGroup);
      eye.position.set(0.28, 0.26, ez);
      const pupil = addSkin(new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 10), pupilMat), rig.headGroup);
      pupil.position.set(0.3, 0.26, ez + Math.sign(ez) * 0.045);
    });

    // Articulated Tail Chain (4 segments)
    let tailParent = rig.bodyGroup;
    for (let i = 0; i < 4; i++) {
      const tPivot = new THREE.Group();
      tPivot.position.set(i === 0 ? -1.05 : -0.72, i === 0 ? 0.12 : 0, 0);
      const r = 0.42 - i * 0.08;
      const tGeo = new THREE.CapsuleGeometry(Math.max(0.08, r), 0.72, 8, 14);
      tGeo.rotateZ(Math.PI / 2);
      const tMesh = addSkin(new THREE.Mesh(tGeo, skinMat), tPivot);
      tMesh.position.x = -0.35;

      if (i === 3 && isFeathered) {
        const fan = addSkin(new THREE.Mesh(new THREE.SphereGeometry(0.38, 12, 12), accentMat), tPivot);
        fan.position.x = -0.68;
        fan.scale.set(1.6, 0.2, 1.15);
      }
      tailParent.add(tPivot);
      rig.tailSegments.push(tPivot);
      tailParent = tPivot;
    }

    for (let x = -0.9; x <= 0.9; x += 0.32) {
      addBone(new THREE.SphereGeometry(0.14, 8, 8), [x, 0.3, 0]);
      addBone(new THREE.TorusGeometry(0.5 - Math.abs(x) * 0.15, 0.042, 6, 12, Math.PI * 1.35), [x, 0, 0], [0, Math.PI / 2, -0.7]);
    }
  }

  root.scale.setScalar(normScale);
  root.traverse((m) => {
    if (m.isMesh) {
      m.castShadow = !isSoftwareGl;
      m.receiveShadow = true;
    }
  });

  return rig;
}

export function createSim5dController(hostEl, { onSpeciesSync } = {}) {
  let renderer = null;
  let scene = null;
  let camera = null;
  let controls = null;
  let pmremGenerator = null;
  let envMapTex = null;

  let activeDino = null;
  let dinoRig = null;
  let humanGroup = null;
  let contactShadowMesh = null;
  let shockwaveMesh = null;
  let shockwaveProgress = 1;

  // Environment references
  let keyLight = null;
  let hemiLight = null;
  let rimLight = null;
  let groundMesh = null;
  let waterPlane = null;
  let instancedRocks = null;
  let instancedFerns = null;
  let weatherPoints = null;
  let weatherPositions = null;

  const audio = new SimAudioEngine();

  let actionMode = 'idle'; // 'idle' | 'walk' | 'roar' | 'charge'
  let timeMode = 'noon'; // 'dawn' | 'noon' | 'dusk' | 'night'
  let weatherMode = 'clear'; // 'clear' | 'ash' | 'rain' | 'spores'
  let layerMode = 'skin'; // 'skin' | 'xray'
  let showHuman = false;
  let cameraTransitionActive = false;

  let frameId = 0;
  let isPaused = true;
  let lastStepPhase = 0;
  const clock = new THREE.Clock();

  function afterDraw(cb) {
    try {
      const gl = renderer.getContext();
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (isPaused) {
            gl.deleteSync(sync);
            return;
          }
          const st = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (st === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 6);
          } else {
            gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 6);
        return;
      }
    } catch {
      // fallback
    }
    frameId = window.setTimeout(cb, 80);
  }

  function initRendererAndScene() {
    if (renderer) return;

    const width = hostEl.clientWidth || 960;
    const height = hostEl.clientHeight || 600;

    renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    hostEl.innerHTML = '';
    hostEl.appendChild(renderer.domElement);

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0xc7d6e0);
    scene.fog = new THREE.FogExp2(0xc7d6e0, 0.022);

    pmremGenerator = new THREE.PMREMGenerator(renderer);
    envMapTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envMapTex;

    camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 140);
    camera.position.set(6.8, 3.6, 7.6);

    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 3.2;
    controls.maxDistance = 24;
    controls.maxPolarAngle = Math.PI * 0.485;
    controls.target.set(0, 1.5, 0);
    controls.addEventListener('start', () => {
      cameraTransitionActive = false;
    });

    // 3-Point Warm/Cool Studio + Outdoor Lighting Rig
    hemiLight = new THREE.HemisphereLight(0xcbe2f5, 0x5c4b37, 0.85);
    scene.add(hemiLight);

    keyLight = new THREE.DirectionalLight(0xfff0d6, 2.2);
    keyLight.position.set(9, 14, 7);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    const d = 10;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    rimLight = new THREE.DirectionalLight(0x88c0d0, 0.75);
    rimLight.position.set(-8, 6, -9);
    scene.add(rimLight);

    buildTerrainAndPerimeter();
    buildWeatherParticles();

    // Radial Contact Shadow Grounding Disc
    const shadowTex = createRadialShadowTexture();
    contactShadowMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(5.6, 5.6),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
      })
    );
    contactShadowMesh.rotation.x = -Math.PI / 2;
    contactShadowMesh.position.y = 0.02;
    scene.add(contactShadowMesh);

    // Expanding 5D Shockwave Ring (for Roar & Heavy Charge Footsteps)
    shockwaveMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.7, 0.95, 48),
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    shockwaveMesh.rotation.x = -Math.PI / 2;
    shockwaveMesh.position.y = 0.05;
    scene.add(shockwaveMesh);

    // 1.75m Modern Human Scale Figure
    humanGroup = buildHumanScaleFigure();
    humanGroup.position.set(1.8, 0, 2.15);
    humanGroup.visible = showHuman;
    scene.add(humanGroup);

    window.addEventListener('resize', handleResize);
  }

  function buildTerrainAndPerimeter() {
    const geo = new THREE.PlaneGeometry(76, 76, 54, 54);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, groundHeightAt(x, z));
    }
    geo.computeVertexNormals();

    groundMesh = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        color: 0x7a6852,
        roughness: 0.92,
        metalness: 0.02,
      })
    );
    groundMesh.receiveShadow = true;
    scene.add(groundMesh);

    // Translucent Ocean Surface Layer (shown for aquatic species)
    const waterGeo = new THREE.PlaneGeometry(76, 76, 32, 32);
    waterGeo.rotateX(-Math.PI / 2);
    waterPlane = new THREE.Mesh(
      waterGeo,
      new THREE.MeshPhysicalMaterial({
        color: 0x1e6f8c,
        roughness: 0.14,
        metalness: 0.08,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
      })
    );
    waterPlane.position.y = 4.6;
    waterPlane.visible = false;
    scene.add(waterPlane);

    // Instanced Natural Rock Outcrops around perimeter
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x6b6257, roughness: 0.88, metalness: 0.04 });
    const rockCount = 26;
    instancedRocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < rockCount; i++) {
      const ang = (i / rockCount) * Math.PI * 2 + hash2(i, 3) * 0.4;
      const dist = 7.5 + hash2(i, 7) * 14;
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist;
      const y = groundHeightAt(x, z);
      const s = 0.55 + hash2(i, 11) * 1.4;
      dummy.position.set(x, y + s * 0.28, z);
      dummy.rotation.set(hash2(i, 1) * 1.2, hash2(i, 2) * 3.1, 0);
      dummy.scale.set(s * 1.3, s * 0.72, s);
      dummy.updateMatrix();
      instancedRocks.setMatrixAt(i, dummy.matrix);
      _colA.setHex(0x6e6459).offsetHSL(0, 0, (hash2(i, 5) - 0.5) * 0.12);
      instancedRocks.setColorAt(i, _colA);
    }
    instancedRocks.instanceMatrix.needsUpdate = true;
    instancedRocks.instanceColor.needsUpdate = true;
    instancedRocks.computeBoundingSphere();
    instancedRocks.receiveShadow = true;
    instancedRocks.castShadow = !isSoftwareGl;
    scene.add(instancedRocks);

    // Instanced Prehistoric Cycad Ferns around outer grove
    const fernGeo = new THREE.ConeGeometry(0.85, 1.5, 6);
    const fernMat = new THREE.MeshStandardMaterial({ color: 0x3b6137, roughness: 0.76, metalness: 0.02 });
    const fernCount = 34;
    instancedFerns = new THREE.InstancedMesh(fernGeo, fernMat, fernCount);
    for (let i = 0; i < fernCount; i++) {
      const ang = (i / fernCount) * Math.PI * 2 + 0.17;
      const dist = 6.8 + hash2(i, 19) * 15;
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist;
      const y = groundHeightAt(x, z);
      const s = 0.75 + hash2(i, 23) * 0.95;
      dummy.position.set(x, y + s * 0.65, z);
      dummy.rotation.set(0, hash2(i, 29) * Math.PI, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      instancedFerns.setMatrixAt(i, dummy.matrix);
      _colA.setHex(0x3f693b).offsetHSL((hash2(i, 31) - 0.5) * 0.04, 0, (hash2(i, 37) - 0.5) * 0.1);
      instancedFerns.setColorAt(i, _colA);
    }
    instancedFerns.instanceMatrix.needsUpdate = true;
    instancedFerns.instanceColor.needsUpdate = true;
    instancedFerns.computeBoundingSphere();
    scene.add(instancedFerns);
  }

  function buildWeatherParticles() {
    const count = 420;
    const geo = new THREE.BufferGeometry();
    weatherPositions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      weatherPositions[i * 3] = (Math.random() - 0.5) * 24;
      weatherPositions[i * 3 + 1] = Math.random() * 11;
      weatherPositions[i * 3 + 2] = (Math.random() - 0.5) * 24;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(weatherPositions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 0.12,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    });
    weatherPoints = new THREE.Points(geo, mat);
    weatherPoints.visible = false;
    weatherPoints.frustumCulled = false;
    scene.add(weatherPoints);
  }

  function triggerShockwave(colorHex = 0xf59e0b) {
    if (!shockwaveMesh) return;
    shockwaveMesh.material.color.setHex(colorHex);
    shockwaveProgress = 0;
  }

  function applyLayerMode() {
    if (!dinoRig) return;
    const isXray = layerMode === 'xray';
    dinoRig.boneGroup.visible = isXray;
    dinoRig.skinMeshes.forEach((m) => {
      m.material = isXray ? dinoRig.xrayWireMat : m.userData.originalMat;
    });
  }

  function updateHumanScaleProportion() {
    if (!humanGroup || !activeDino || !dinoRig) return;
    humanGroup.visible = showHuman;
    if (!showHuman) return;
    // Scale the 1.75m human relative to the dinosaur's rendered length vs real lengthM
    const realHeightM = Math.max(1.2, activeDino.heightM || 3.5);
    const modelStandingHeight = dinoRig.type === 'aquatic' ? 2.4 : 3.2 * dinoRig.normScale;
    const humanScaleFactor = THREE.MathUtils.clamp((1.75 / realHeightM) * (modelStandingHeight / 3.2), 0.18, 1.4);
    humanGroup.scale.setScalar(humanScaleFactor);
    const x = 1.9;
    const z = 2.15;
    humanGroup.position.set(x, groundHeightAt(x, z), z);
  }

  function setSpecies(dino) {
    if (!dino) return;
    activeDino = dino;
    initRendererAndScene();

    if (dinoRig) {
      scene.remove(dinoRig.root);
      disposeObjectTree(dinoRig.root);
      dinoRig = null;
    }

    const maxAniso = renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 4;
    dinoRig = buildDinoRig(dino, maxAniso);
    scene.add(dinoRig.root);

    const isAquatic = dino.habitatCategory === 'aquatic';
    if (waterPlane) waterPlane.visible = isAquatic;
    if (groundMesh) {
      groundMesh.material.color.setHex(isAquatic ? 0x3b5861 : 0x7a6852);
    }
    if (instancedFerns) {
      instancedFerns.visible = !isAquatic;
    }

    applyLayerMode();
    updateHumanScaleProportion();
    setCameraPreset('hero');

    if (onSpeciesSync) onSpeciesSync(dino);
  }

  function setCameraPreset(preset) {
    if (!dinoRig) return;
    const s = dinoRig.normScale;
    if (preset === 'side') {
      _targetCamPos.set(0.2, 2.3 * s, 8.2 * s);
      _targetLookAt.set(0.2, 1.55 * s, 0);
    } else if (preset === 'head') {
      _targetCamPos.set(3.4 * s, 2.3 * s, 2.5 * s);
      _targetLookAt.set(1.5 * s, 1.9 * s, 0);
    } else if (preset === 'top') {
      _targetCamPos.set(0.1, 10.2 * s, 2.2 * s);
      _targetLookAt.set(0, 1.2 * s, 0);
    } else {
      // 3/4 Hero
      _targetCamPos.set(5.8 * s, 3.2 * s, 6.2 * s);
      _targetLookAt.set(0.2, 1.55 * s, 0);
    }
    cameraTransitionActive = true;
  }

  function setActionMode(mode) {
    actionMode = mode;
    if (mode === 'roar' && activeDino) {
      audio.playRoar(activeDino);
      triggerShockwave(activeDino.habitatCategory === 'aquatic' ? 0x38bdf8 : 0xf59e0b);
      if (navigator.vibrate) navigator.vibrate([45, 30, 85]);
    } else if (mode === 'charge' && activeDino) {
      triggerShockwave(0xd97706);
    }
  }

  function setTimeMode(mode) {
    timeMode = mode;
  }

  function setWeatherMode(mode) {
    weatherMode = mode;
    if (weatherPoints) {
      weatherPoints.visible = mode !== 'clear';
      if (mode === 'ash') {
        weatherPoints.material.color.setHex(0xf97316);
        weatherPoints.material.size = 0.14;
      } else if (mode === 'rain') {
        weatherPoints.material.color.setHex(0xbae6fd);
        weatherPoints.material.size = 0.09;
      } else if (mode === 'spores') {
        weatherPoints.material.color.setHex(0x5eead4);
        weatherPoints.material.size = 0.16;
      }
    }
    audio.setWeatherAmbience(mode);
  }

  function setLayerMode(mode) {
    layerMode = mode;
    applyLayerMode();
  }

  function setShowHuman(flag) {
    showHuman = Boolean(flag);
    updateHumanScaleProportion();
  }

  function setSoundEnabled(flag) {
    audio.enabled = Boolean(flag);
    if (!audio.enabled) {
      audio.stopAmbience();
    } else {
      audio.setWeatherAmbience(weatherMode);
    }
  }

  function handleResize() {
    if (!renderer || !camera || !hostEl) return;
    const w = hostEl.clientWidth || 960;
    const h = hostEl.clientHeight || 600;
    if (w <= 0 || h <= 0) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  }

  function updateEnvironmentAtmosphere(delta, elapsed) {
    const isAquatic = activeDino?.habitatCategory === 'aquatic';
    let bgHex = 0xc7d6e0;
    let sunHex = 0xfff0d6;
    let skyHex = 0xcbe2f5;
    let groundHex = 0x5c4b37;
    let sunInt = 2.2;
    let hemiInt = 0.85;
    let sunPos = [9, 14, 7];

    if (isAquatic) {
      if (timeMode === 'dawn') {
        bgHex = 0x4b778d; sunHex = 0xffd2a6; skyHex = 0x7ab8cc; groundHex = 0x163847; sunInt = 1.65; sunPos = [12, 7, 6];
      } else if (timeMode === 'dusk') {
        bgHex = 0x2c475e; sunHex = 0xfb923c; skyHex = 0x4e7994; groundHex = 0x122b38; sunInt = 1.6; sunPos = [-12, 6, 5];
      } else if (timeMode === 'night') {
        bgHex = 0x0b1a26; sunHex = 0x7dd3fc; skyHex = 0x1d4e6b; groundHex = 0x081621; sunInt = 0.95; hemiInt = 0.5; sunPos = [-4, 14, -6];
      } else {
        bgHex = 0x2f6880; sunHex = 0xbae6fd; skyHex = 0x67b3cc; groundHex = 0x183d4d; sunInt = 2.0; sunPos = [7, 15, 6];
      }
    } else {
      if (timeMode === 'dawn') {
        bgHex = 0xe8cbb1; sunHex = 0xffb677; skyHex = 0xf5d6bc; groundHex = 0x5c4637; sunInt = 1.85; sunPos = [14, 6, 6];
      } else if (timeMode === 'dusk') {
        bgHex = 0x82422b; sunHex = 0xf97316; skyHex = 0xd97745; groundHex = 0x2e1a14; sunInt = 2.1; hemiInt = 0.65; sunPos = [-13, 5, 6];
      } else if (timeMode === 'night') {
        bgHex = 0x0f172a; sunHex = 0x93c5fd; skyHex = 0x1e293b; groundHex = 0x0c111d; sunInt = 1.05; hemiInt = 0.45; sunPos = [-5, 14, -6];
      } else {
        bgHex = 0xc9d7df; sunHex = 0xfff3dc; skyHex = 0xdbeafe; groundHex = 0x5c4b37; sunInt = 2.25; sunPos = [9, 14, 7];
      }
    }

    const k = 1 - Math.exp(-delta * 3.5);
    _colA.setHex(bgHex);
    scene.background.lerp(_colA, k);
    scene.fog.color.lerp(_colA, k);

    _colB.setHex(sunHex);
    keyLight.color.lerp(_colB, k);
    keyLight.intensity = THREE.MathUtils.damp(keyLight.intensity, sunInt, 3.5, delta);
    keyLight.position.x = THREE.MathUtils.damp(keyLight.position.x, sunPos[0], 3, delta);
    keyLight.position.y = THREE.MathUtils.damp(keyLight.position.y, sunPos[1], 3, delta);
    keyLight.position.z = THREE.MathUtils.damp(keyLight.position.z, sunPos[2], 3, delta);

    _colB.setHex(skyHex);
    hemiLight.color.lerp(_colB, k);
    _colB.setHex(groundHex);
    hemiLight.groundColor.lerp(_colB, k);
    hemiLight.intensity = THREE.MathUtils.damp(hemiLight.intensity, hemiInt, 3.5, delta);

    if (waterPlane && waterPlane.visible) {
      waterPlane.position.y = 4.6 + Math.sin(elapsed * 1.4) * 0.08;
    }

    // Animate 5D Weather Particle Field
    if (weatherPoints && weatherPoints.visible && weatherPositions) {
      const count = weatherPositions.length / 3;
      for (let i = 0; i < count; i++) {
        const ix = i * 3;
        if (weatherMode === 'rain') {
          weatherPositions[ix + 1] -= delta * 14.5;
          weatherPositions[ix] -= delta * 1.6;
          if (weatherPositions[ix + 1] < 0) {
            weatherPositions[ix + 1] = 11;
            weatherPositions[ix] = (Math.random() - 0.5) * 24;
          }
        } else if (weatherMode === 'ash') {
          weatherPositions[ix + 1] += delta * (0.9 + (i % 5) * 0.25);
          weatherPositions[ix] += Math.sin(elapsed + i) * delta * 0.6;
          if (weatherPositions[ix + 1] > 11) {
            weatherPositions[ix + 1] = 0.1;
          }
        } else if (weatherMode === 'spores') {
          weatherPositions[ix + 1] += Math.sin(elapsed * 1.5 + i) * delta * 0.45;
          weatherPositions[ix] += Math.cos(elapsed * 0.9 + i) * delta * 0.35;
        }
      }
      weatherPoints.geometry.attributes.position.needsUpdate = true;
    }

    // Shockwave ring expansion
    if (shockwaveMesh && shockwaveProgress < 1) {
      shockwaveProgress += delta * 1.45;
      const p = Math.min(1, shockwaveProgress);
      const scale = 1 + p * 7.5;
      shockwaveMesh.scale.set(scale, scale, 1);
      shockwaveMesh.material.opacity = (1 - p) * 0.65;
    }
  }

  function updateDinosaurKinematics(delta, elapsed) {
    if (!dinoRig) return;

    const speed = actionMode === 'charge' ? 8.2 : actionMode === 'walk' ? 4.2 : 1.5;
    const t = elapsed * speed;

    // Breathing + stride bounce
    let bodyBob = Math.sin(elapsed * 2.2) * 0.04;
    let torsoPitch = 0;
    let jawTarget = 0.03;

    if (actionMode === 'walk' || actionMode === 'charge') {
      const amp = actionMode === 'charge' ? 0.52 : 0.34;
      bodyBob = Math.abs(Math.sin(t)) * (actionMode === 'charge' ? 0.16 : 0.09);
      torsoPitch = actionMode === 'charge' ? -0.14 : -0.04;

      if (dinoRig.type === 'aquatic') {
        const flap = Math.sin(t) * amp;
        if (dinoRig.limbs.fl) dinoRig.limbs.fl.rotation.z = flap;
        if (dinoRig.limbs.fr) dinoRig.limbs.fr.rotation.z = flap;
        if (dinoRig.limbs.hl) dinoRig.limbs.hl.rotation.z = -flap * 0.85;
        if (dinoRig.limbs.hr) dinoRig.limbs.hr.rotation.z = -flap * 0.85;
        bodyBob = Math.sin(t * 0.7) * 0.18;
      } else if (dinoRig.type === 'quadruped') {
        const stride = Math.sin(t) * amp;
        if (dinoRig.limbs.fl) dinoRig.limbs.fl.rotation.z = stride;
        if (dinoRig.limbs.hr) dinoRig.limbs.hr.rotation.z = stride;
        if (dinoRig.limbs.fr) dinoRig.limbs.fr.rotation.z = -stride;
        if (dinoRig.limbs.hl) dinoRig.limbs.hl.rotation.z = -stride;
      } else {
        const stride = Math.sin(t) * amp;
        if (dinoRig.limbs.hl) dinoRig.limbs.hl.rotation.z = stride;
        if (dinoRig.limbs.hr) dinoRig.limbs.hr.rotation.z = -stride;
        if (dinoRig.limbs.fl) dinoRig.limbs.fl.rotation.z = -stride * 0.35;
        if (dinoRig.limbs.fr) dinoRig.limbs.fr.rotation.z = stride * 0.35;
      }

      // Synced footstep audio & shockwave during Charge
      const phaseSign = Math.sin(t) >= 0 ? 1 : -1;
      if (phaseSign !== lastStepPhase && dinoRig.type !== 'aquatic') {
        lastStepPhase = phaseSign;
        audio.playFootstep(activeDino?.weightKg || 3000);
        if (actionMode === 'charge') triggerShockwave(0xb45309);
      }
    } else {
      // Smoothly return limbs to neutral rest pose
      Object.values(dinoRig.limbs).forEach((limb) => {
        if (limb) limb.rotation.z = THREE.MathUtils.damp(limb.rotation.z, 0, 6, delta);
      });
    }

    if (actionMode === 'roar') {
      torsoPitch = 0.24;
      jawTarget = -0.58 + Math.sin(elapsed * 18) * 0.06;
      bodyBob += Math.sin(elapsed * 14) * 0.03;
    }

    const baseHeight =
      dinoRig.type === 'aquatic'
        ? 2.15
        : dinoRig.type === 'quadruped'
        ? activeDino?.clade === 'sauropods'
          ? activeDino.id === 'brachiosaurus'
            ? 2.9
            : 2.35
          : 1.68
        : 2.05;

    dinoRig.bodyGroup.position.y = THREE.MathUtils.damp(
      dinoRig.bodyGroup.position.y,
      baseHeight + bodyBob,
      8,
      delta
    );
    dinoRig.bodyGroup.rotation.z = THREE.MathUtils.damp(dinoRig.bodyGroup.rotation.z, torsoPitch, 7, delta);
    dinoRig.lowerJawPivot.rotation.z = THREE.MathUtils.damp(dinoRig.lowerJawPivot.rotation.z, jawTarget, 10, delta);

    // Subtle Head Look & Roar Rear-Back
    const headPitch = actionMode === 'roar' ? 0.32 : Math.sin(elapsed * 1.4) * 0.05;
    const headYaw = actionMode === 'roar' ? Math.sin(elapsed * 9) * 0.14 : Math.sin(elapsed * 0.85) * 0.12;
    dinoRig.headGroup.rotation.z = THREE.MathUtils.damp(
      dinoRig.headGroup.rotation.z,
      (activeDino?.clade === 'sauropods' ? -0.45 : 0) + headPitch,
      6,
      delta
    );
    dinoRig.headGroup.rotation.y = THREE.MathUtils.damp(dinoRig.headGroup.rotation.y, headYaw, 5, delta);

    // Travelling Wave along Neck & Tail Chains
    dinoRig.neckSegments.forEach((seg, idx) => {
      seg.rotation.y = Math.sin(elapsed * (actionMode === 'charge' ? 5 : 1.5) - idx * 0.45) * 0.06;
    });

    const tailAmp = actionMode === 'charge' ? 0.22 : actionMode === 'walk' ? 0.16 : 0.07;
    dinoRig.tailSegments.forEach((seg, idx) => {
      seg.rotation.y = Math.sin(elapsed * (actionMode === 'walk' || actionMode === 'charge' ? 4.2 : 1.8) - idx * 0.6) * tailAmp;
    });

    if (contactShadowMesh) {
      const s = 4.6 * dinoRig.normScale;
      contactShadowMesh.scale.set(s, s * 0.72, 1);
    }
  }

  function tick() {
    if (isPaused || !renderer || !scene || !camera) return;
    const delta = Math.min(clock.getDelta(), 0.08);
    const elapsed = clock.getElapsedTime();

    updateEnvironmentAtmosphere(delta, elapsed);
    updateDinosaurKinematics(delta, elapsed);

    if (cameraTransitionActive) {
      camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetCamPos.x, 5.5, delta);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetCamPos.y, 5.5, delta);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetCamPos.z, 5.5, delta);
      controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetLookAt.x, 5.5, delta);
      controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetLookAt.y, 5.5, delta);
      controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetLookAt.z, 5.5, delta);

      if (camera.position.distanceTo(_targetCamPos) < 0.05) {
        cameraTransitionActive = false;
      }
    }

    if (controls) controls.update();
    renderer.render(scene, camera);

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }
  }

  function start(dino) {
    if (dino && (!activeDino || activeDino.id !== dino.id)) {
      setSpecies(dino);
    } else {
      initRendererAndScene();
      if (!activeDino && dino) setSpecies(dino);
    }
    handleResize();
    if (isPaused) {
      isPaused = false;
      clock.getDelta();
      audio.setWeatherAmbience(weatherMode);
      tick();
    }
  }

  function pause() {
    isPaused = true;
    cancelAnimationFrame(frameId);
    clearTimeout(frameId);
    audio.stopAmbience();
  }

  function destroy() {
    pause();
    window.removeEventListener('resize', handleResize);
    if (controls) controls.dispose();
    if (dinoRig) disposeObjectTree(dinoRig.root);
    if (humanGroup) disposeObjectTree(humanGroup);
    if (scene) disposeObjectTree(scene);
    if (envMapTex) envMapTex.dispose();
    if (pmremGenerator) pmremGenerator.dispose();
    if (renderer) renderer.dispose();
    renderer = null;
  }

  return {
    start,
    pause,
    destroy,
    setSpecies,
    setActionMode,
    setTimeMode,
    setWeatherMode,
    setLayerMode,
    setShowHuman,
    setCameraPreset,
    setSoundEnabled,
    getState: () => ({
      speciesId: activeDino?.id || null,
      actionMode,
      timeMode,
      weatherMode,
      layerMode,
      showHuman,
      soundEnabled: audio.enabled,
    }),
  };
}
