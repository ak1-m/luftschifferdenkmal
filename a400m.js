import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';
import { INFO } from './info.js?v=4';

const vec = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const clamp = T.MathUtils.clamp;

export const MONUMENT_HEIGHT_M = 3.8;
// Kompakterer, visuell ausgewogener Maßstab (~62 % der 1:1-Spannweite, damit Denkmal & Flugzeug stark zusammenwirken)
const AIRCRAFT_SCALE = 0.62;
const RAMP_OVER_MONUMENT_X = 9.2;

// Hochdetaillierte 2048×2048 Flugzeug-Außenhaut (Alu-/Verbundbleche, Wartungsklappen, Doppel-Nieten, Verwitterung)
function createAircraftSkinMaps() {
  const size = 1024;
  const colCv = document.createElement('canvas');
  const bumpCv = document.createElement('canvas');
  const roughCv = document.createElement('canvas');
  colCv.width = bumpCv.width = roughCv.width = size;
  colCv.height = bumpCv.height = roughCv.height = size;

  const cCtx = colCv.getContext('2d');
  const bCtx = bumpCv.getContext('2d');
  const rCtx = roughCv.getContext('2d');

  cCtx.fillStyle = '#dfe5e9';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#a0a0a0';
  rCtx.fillRect(0, 0, size, size);

  let seed = 5409;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Feinere Blechfelder (6×12) mit leichter Tönungs- und Glanzvariation
  const cols = 6, rows = 12;
  const pw = size / cols, ph = size / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const shade = Math.round(216 + (rand() - 0.5) * 24);
      cCtx.fillStyle = `rgb(${shade - 3},${shade},${shade + 4})`;
      cCtx.fillRect(c * pw, r * ph, pw, ph);

      const rough = Math.round(138 + (rand() - 0.5) * 44);
      rCtx.fillStyle = `rgb(${rough},${rough},${rough})`;
      rCtx.fillRect(c * pw, r * ph, pw, ph);
    }
  }

  // Wartungsklappen / Inspektionsdeckel mit abgerundeten Konturen
  for (let i = 0; i < 18; i++) {
    const x = Math.floor(rand() * cols) * pw + 12 + rand() * (pw - 44);
    const y = Math.floor(rand() * rows) * ph + 10 + rand() * (ph - 34);
    const w = 18 + rand() * 26, h = 12 + rand() * 18;
    cCtx.fillStyle = 'rgba(205,213,219,0.55)';
    cCtx.fillRect(x, y, w, h);
    cCtx.strokeStyle = 'rgba(24,30,36,0.34)';
    cCtx.lineWidth = 1.2;
    cCtx.strokeRect(x, y, w, h);
    bCtx.strokeStyle = 'rgba(20,20,20,0.85)';
    bCtx.lineWidth = 1.4;
    bCtx.strokeRect(x, y, w, h);
  }

  // Luftstrom-Schlieren & dezente Abgas-/Regenstreifen
  for (let i = 0; i < 650; i++) {
    const x = rand() * size, y = rand() * size;
    const len = 30 + rand() * 160, h = 1 + rand() * 2.5;
    const dark = rand() > 0.3;
    cCtx.fillStyle = dark
      ? `rgba(32,38,44,${(0.018 + rand() * 0.038).toFixed(3)})`
      : `rgba(255,255,255,${(0.016 + rand() * 0.028).toFixed(3)})`;
    cCtx.fillRect(x, y, len, h);
    rCtx.fillStyle = dark
      ? `rgba(225,225,225,${(0.06 + rand() * 0.10).toFixed(3)})`
      : `rgba(95,95,95,0.06)`;
    rCtx.fillRect(x, y, len, h);
  }

  // Scharfe Panel-Fugen & Nietenreihen
  cCtx.strokeStyle = 'rgba(22,28,33,0.30)';
  cCtx.lineWidth = 1.5;
  bCtx.strokeStyle = 'rgba(18,18,18,0.88)';
  bCtx.lineWidth = 1.7;
  rCtx.strokeStyle = 'rgba(242,242,242,0.72)';
  rCtx.lineWidth = 2.0;

  for (let c = 0; c <= cols; c++) {
    const x = c * pw;
    cCtx.beginPath(); cCtx.moveTo(x, 0); cCtx.lineTo(x, size); cCtx.stroke();
    bCtx.beginPath(); bCtx.moveTo(x, 0); bCtx.lineTo(x, size); bCtx.stroke();
    rCtx.beginPath(); rCtx.moveTo(x, 0); rCtx.lineTo(x, size); rCtx.stroke();
  }
  for (let r = 0; r <= rows; r++) {
    const y = r * ph;
    cCtx.beginPath(); cCtx.moveTo(0, y); cCtx.lineTo(size, y); cCtx.stroke();
    bCtx.beginPath(); bCtx.moveTo(0, y); bCtx.lineTo(size, y); bCtx.stroke();
    rCtx.beginPath(); rCtx.moveTo(0, y); rCtx.lineTo(size, y); rCtx.stroke();
  }

  // Doppelte Nietenreihen entlang der Blechstöße
  cCtx.fillStyle = 'rgba(20,26,30,0.28)';
  bCtx.fillStyle = 'rgba(218,218,218,0.68)';
  for (let r = 0; r < rows; r++) {
    const y1 = r * ph + 5, y2 = (r + 1) * ph - 5;
    for (let x = 6; x < size; x += 10) {
      cCtx.fillRect(x, y1, 2, 2); cCtx.fillRect(x, y2, 2, 2);
      bCtx.fillRect(x, y1, 2, 2); bCtx.fillRect(x, y2, 2, 2);
    }
  }
  for (let c = 0; c < cols; c++) {
    const x1 = c * pw + 5, x2 = (c + 1) * pw - 5;
    for (let y = 6; y < size; y += 10) {
      cCtx.fillRect(x1, y, 2, 2); cCtx.fillRect(x2, y, 2, 2);
      bCtx.fillRect(x1, y, 2, 2); bCtx.fillRect(x2, y, 2, 2);
    }
  }

  // Subtiles Oberflächenkorn
  for (let i = 0; i < 16000; i++) {
    const v = rand() > 0.5 ? 255 : 18;
    cCtx.fillStyle = `rgba(${v},${v},${v},0.025)`;
    cCtx.fillRect(rand() * size, rand() * size, 2, 2);
  }

  const wrap = (cv, srgb) => {
    const tex = new T.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    tex.anisotropy = 8;
    if (srgb) tex.colorSpace = T.SRGBColorSpace;
    return tex;
  };
  return {
    map: wrap(colCv, true),
    bumpMap: wrap(bumpCv, false),
    roughnessMap: wrap(roughCv, false),
  };
}

// Low-Visibility Bundeswehr-Luftwaffe-Markierung (54+01 + Eisernes Kreuz)
function createLuftwaffeMarkingTexture() {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 160;
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, 512, 160);

  ctx.fillStyle = 'rgba(28, 34, 38, 0.85)';
  ctx.font = '700 60px Helvetica, Arial, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('54', 30, 82);

  const cx = 192, cy = 80, s = 40;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.moveTo(-s * 0.34, -s); ctx.lineTo(s * 0.34, -s);
  ctx.quadraticCurveTo(s * 0.16, -s * 0.16, s, -s * 0.34);
  ctx.lineTo(s, s * 0.34);
  ctx.quadraticCurveTo(s * 0.16, s * 0.16, s * 0.34, s);
  ctx.lineTo(-s * 0.34, s);
  ctx.quadraticCurveTo(-s * 0.16, s * 0.16, -s, s * 0.34);
  ctx.lineTo(-s, -s * 0.34);
  ctx.quadraticCurveTo(-s * 0.16, -s * 0.16, -s * 0.34, -s);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(220, 228, 234, 0.36)';
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = 'rgba(28, 34, 38, 0.85)';
  ctx.fillText('01', 258, 82);

  const tex = new T.CanvasTexture(cv);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// Authentische Bundeswehr-Flagge (Fin Flash) fürs Seitenleitwerk
function createFinFlashTexture() {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 150;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#1b1d20'; ctx.fillRect(0, 0, 256, 50);
  ctx.fillStyle = '#a82626'; ctx.fillRect(0, 50, 256, 50);
  ctx.fillStyle = '#c8a22e'; ctx.fillRect(0, 100, 256, 50);
  const tex = new T.CanvasTexture(cv);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

// Weicher Radial-Glow-Sprite für Positionslichter & Anti-Collision-Beacons
function createGlowSpriteTexture(hex) {
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 128;
  const ctx = cv.getContext('2d');
  const col = new T.Color(hex);
  const r = Math.round(col.r * 255), g = Math.round(col.g * 255), b = Math.round(col.b * 255);
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0, `rgba(255,255,255,1)`);
  grad.addColorStop(0.22, `rgba(${r},${g},${b},0.92)`);
  grad.addColorStop(0.55, `rgba(${r},${g},${b},0.28)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new T.CanvasTexture(cv);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

export function createAircraft(scene, pointStyle, renderer, onReady) {
  const root = new T.Group();
  const modelWrap = new T.Group();
  const hits = new T.Group();
  const groundRef = new T.Group();
  const picks = [];
  const props = [];
  const beacons = [];
  const strobes = [];

  // Ankerpunkte in echten A400M-Meterkoordinaten
  const anchors = {
    bug: vec(-18.6, 0.5, 2.2),
    'rumpf-vorn': vec(-11.0, 0.2, 2.9),
    'rumpf-mitte': vec(-1.0, 0.0, 3.0),
    fluegel: vec(-2.5, 2.0, 12.0),
    triebwerk: vec(-9.4, 0.5, 6.9),
    'leitwerk-oben': vec(18.5, 7.6, 1.0),
    'rumpf-hinten': vec(13.5, 0.8, 2.3),
    heckrampe: vec(11.4, -1.9, 0.0),
  };

  scene.add(root);
  scene.add(groundRef);
  root.add(modelWrap);
  root.add(hits);
  root.visible = false;
  hits.visible = false;
  groundRef.visible = false;

  // Dynamische Fluglage: leichte Kurvenneigung (Roll -8°, Pitch +2,5°, diagonal eingedreht -22°)
  root.rotation.order = 'YXZ';
  root.rotation.set(
    T.MathUtils.degToRad(-8.5),  // leichtes Eindrehen / Banking (Roll um X)
    T.MathUtils.degToRad(-22),   // diagonal gedreht über dem Denkmal
    T.MathUtils.degToRad(-3.0)   // Nase leicht angehoben (Nose-up, da Nase bei -X)
  );

  // Realistische IBL-Umgebungsreflexionen + Studio-/Tageslicht (wirkt auf A400M & das gecleante PBR-Denkmal!)
  if (renderer) {
    const pmrem = new T.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();
  }
  const hemi = new T.HemisphereLight(0xeef5fc, 0x3a434d, 1.15);
  const keyLight = new T.DirectionalLight(0xfff8ee, 2.35);
  keyLight.position.set(-48, 82, 58);
  const fillLight = new T.DirectionalLight(0xa4c8eb, 0.95);
  fillLight.position.set(58, 22, -46);
  const rimLight = new T.DirectionalLight(0xdce8f5, 0.78);
  rimLight.position.set(14, -28, 24);
  scene.add(hemi, keyLight, fillLight, rimLight);

  const skinMaps = createAircraftSkinMaps();

  function target(part, x, y, z, a, b, c) {
    const m = new T.Mesh(new T.SphereGeometry(1, 10, 8));
    m.position.set(x, y, z);
    m.scale.set(a, b, c);
    m.userData.part = part;
    hits.add(m);
    picks.push(m);
    return m;
  }
  target('bug', -17.5, -0.2, 0, 4.2, 2.5, 2.6);
  target('rumpf-vorn', -10.5, -0.1, 0, 5.2, 2.9, 3.0);
  target('rumpf-mitte', -1.0, 0.0, 0, 6.2, 3.1, 3.2);
  target('rumpf-hinten', 13.5, 0.9, 0, 6.2, 2.6, 2.6);
  target('heckrampe', 9.8, -1.6, 0, 4.5, 2.4, 2.4);
  target('fluegel', -2.5, 1.6, 12.5, 4.6, 1.5, 9.2);
  target('fluegel', -2.5, 1.6, -12.5, 4.6, 1.5, 9.2);
  target('triebwerk', -9.4, 0.5, 6.9, 3.0, 2.8, 2.8);
  target('triebwerk', -9.4, 0.5, -6.8, 3.0, 2.8, 2.8);
  target('triebwerk', -7.7, 0.1, 12.8, 3.0, 2.8, 2.8);
  target('triebwerk', -7.7, 0.1, -12.7, 3.0, 2.8, 2.8);
  target('leitwerk-oben', 17.5, 6.8, 0, 5.8, 4.6, 9.5);

  let points = null;
  let pointsGeo = null;
  let pointsBaseColors = null;
  let pointsPartIds = null;
  let loaded = false;

  const mat = pointStyle.clone();
  Object.assign(mat.uniforms, pointStyle.uniforms, {
    uClipY: { value: 1e6 },
    uYMin: { value: -4 },
    uYMax: { value: 11 },
    uCenter: { value: vec() },
    uSpan: { value: 48 },
  });

  function addAircraftDetails() {
    // 1. Bundeswehr-Markierungen (54+01 + Eisernes Kreuz) seitlich am Rumpf
    const markTex = createLuftwaffeMarkingTexture();
    const markMat = new T.MeshStandardMaterial({
      map: markTex,
      transparent: true,
      roughness: 0.75,
      metalness: 0.12,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    for (const side of [-1, 1]) {
      const decal = new T.Mesh(new T.PlaneGeometry(4.5, 1.42), markMat);
      decal.position.set(4.5, 0.32, side * 2.86);
      decal.rotation.y = side > 0 ? 0 : Math.PI;
      modelWrap.add(decal);
    }

    // 2. Deutsche Flagge (Fin Flash) beidseitig am oberen Seitenleitwerk
    const flagTex = createFinFlashTexture();
    const flagMat = new T.MeshStandardMaterial({
      map: flagTex,
      roughness: 0.65,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    for (const side of [-1, 1]) {
      const flag = new T.Mesh(new T.PlaneGeometry(1.45, 0.85), flagMat);
      flag.position.set(17.8, 7.6, side * 0.44);
      flag.rotation.y = side > 0 ? 0 : Math.PI;
      modelWrap.add(flag);
    }

    // 3. Antennen / Blade-Finnen & SATCOM-Radom auf dem Rumpfrücken
    const antMat = new T.MeshStandardMaterial({ color: 0x3c444b, roughness: 0.45, metalness: 0.5 });
    for (const [ax, ay, az, h, l] of [
      [-13.2, 2.28, 0, 0.52, 0.42],
      [-7.4,  2.42, 0, 0.44, 0.36],
      [ 4.2,  2.42, 0, 0.48, 0.40],
      [ 9.6,  2.32, 0, 0.38, 0.32],
    ]) {
      const blade = new T.Mesh(new T.BoxGeometry(l, h, 0.06), antMat);
      blade.position.set(ax, ay + h / 2, az);
      blade.rotation.z = -0.35;
      modelWrap.add(blade);
    }
    // SATCOM-Haube auf dem vorderen Rumpfrücken
    const satcom = new T.Mesh(
      new T.SphereGeometry(1, 16, 10),
      new T.MeshStandardMaterial({ color: 0x8f9aa2, roughness: 0.42, metalness: 0.25 })
    );
    satcom.position.set(-10.2, 2.38, 0);
    satcom.scale.set(1.55, 0.32, 0.55);
    modelWrap.add(satcom);

    // 4. Warmes Sprunglicht (Amber) im geöffneten Laderaum
    const bayLamp = new T.Mesh(
      new T.BoxGeometry(2.8, 0.14, 0.45),
      new T.MeshBasicMaterial({ color: 0xffb155 })
    );
    bayLamp.position.set(9.4, 0.65, 0);
    modelWrap.add(bayLamp);

    // 5. Realistische Positionslichter (Rot links, Grün rechts, Weiß Heck) + pulsierende Beacons
    const addLightSprite = (hex, x, y, z, scale) => {
      const sp = new T.Sprite(new T.SpriteMaterial({
        map: createGlowSpriteTexture(hex),
        transparent: true,
        blending: T.AdditiveBlending,
        depthWrite: false,
      }));
      sp.position.set(x, y, z);
      sp.scale.setScalar(scale);
      modelWrap.add(sp);
      return sp;
    };
    addLightSprite(0xff3030, 1.3, 1.25, -20.88, 1.7);  // Backbord (Rot)
    addLightSprite(0x28ff6a, 1.3, 1.25,  20.88, 1.7);  // Steuerbord (Grün)
    strobes.push(
      addLightSprite(0xf2f8ff, 1.65, 1.25, -20.92, 2.1),
      addLightSprite(0xf2f8ff, 1.65, 1.25,  20.92, 2.1),
      addLightSprite(0xf2f8ff, 22.35, 9.55, 0, 2.0)
    );
    beacons.push(
      addLightSprite(0xff2828, -2.5, 2.68, 0, 2.2),
      addLightSprite(0xff2828,  1.2, -3.05, 0, 2.2)
    );
  }

  const gltfLoader = new GLTFLoader();
  gltfLoader.load(
    'models/a400m.glb?v=4',
    gltf => {
      const sc = gltf.scene;
      modelWrap.add(sc);
      sc.updateMatrixWorld(true);

      const spinDirs = { prop0: -1, prop1: 1, prop2: -1, prop3: 1 };
      sc.traverse(o => {
        if (o.name in spinDirs) {
          props.push({ node: o, spin: spinDirs[o.name] });
        }
        if (o.isMesh && o.material) {
          const m = o.material.clone();
          m.side = T.DoubleSide;
          const mName = m.name || '';
          if (mName.startsWith('skin_')) {
            m.map = skinMaps.map;
            m.bumpMap = skinMaps.bumpMap;
            m.bumpScale = 0.055;
            m.roughnessMap = skinMaps.roughnessMap;
            m.roughness = 0.68;
            m.metalness = 0.28;
            m.envMapIntensity = 0.95;
          } else if (mName.startsWith('glass_')) {
            m.roughness = 0.05;
            m.metalness = 0.28;
            m.envMapIntensity = 2.1;
          } else if (mName.startsWith('metal_')) {
            m.roughness = 0.32;
            m.metalness = 0.65;
            m.envMapIntensity = 1.35;
          } else {
            m.envMapIntensity = 0.75;
          }
          m.needsUpdate = true;
          o.material = m;
          o.userData.origEmissive = m.emissive ? m.emissive.clone() : new T.Color(0);
          o.userData.part = classifyPart(o);
          picks.push(o);
        }
      });

      addAircraftDetails();
      buildPointCloud(sc);
      loaded = true;
      if (lastBox) {
        layoutAtAltitude(api.rings);
        onReady?.();
      }
    },
    undefined,
    err => console.error('A400M-Modell konnte nicht geladen werden:', err)
  );

  function classifyPart(obj) {
    for (let p = obj; p; p = p.parent) {
      if (/^prop\d$/.test(p.name)) return 'triebwerk';
    }
    return 'rumpf-mitte';
  }

  function buildPointCloud(sc) {
    const arrays = { position: [], normal: [], aColor: [], aDir: [], aRand: [] };
    const ids = [];
    const v = vec(), n = vec(), color = new T.Color(), tri = new T.Triangle();

    sc.updateMatrixWorld(true);
    sc.traverse(m => {
      if (!m.isMesh || !m.geometry?.attributes?.position) return;
      const geo = m.geometry.clone().applyMatrix4(m.matrixWorld);
      const pos = geo.attributes.position;
      const idx = geo.index;
      let area = 0;
      for (let i = 0; i < (idx?.count ?? pos.count); i += 3) {
        tri.setFromAttributeAndIndices(
          pos,
          idx ? idx.getX(i) : i,
          idx ? idx.getX(i + 1) : i + 1,
          idx ? idx.getX(i + 2) : i + 2
        );
        area += tri.getArea();
      }
      const count = clamp(Math.round(area * 28), 40, 12000);
      const sampler = new MeshSurfaceSampler(new T.Mesh(geo)).build();
      const baseCol = m.material?.color ? m.material.color.clone() : new T.Color(0x88949c);
      for (let i = 0; i < count; i++) {
        sampler.sample(v, n);
        const shade = 0.55 + 0.45 * clamp(n.y * 0.5 + 0.5, 0, 1);
        color.copy(baseCol).multiplyScalar(shade);
        arrays.position.push(v.x, v.y, v.z);
        arrays.normal.push(n.x, n.y, n.z);
        arrays.aColor.push(color.r, color.g, color.b);
        arrays.aDir.push(n.x, n.y, n.z);
        arrays.aRand.push(Math.random(), Math.random(), Math.random(), Math.random());
        ids.push(m.userData.part || 'rumpf-mitte');
      }
      geo.dispose();
    });

    pointsGeo = new T.BufferGeometry();
    for (const [k, data] of Object.entries(arrays)) {
      pointsGeo.setAttribute(k, new T.Float32BufferAttribute(data, k === 'aRand' ? 4 : 3));
    }
    pointsBaseColors = arrays.aColor;
    pointsPartIds = ids;
    points = new T.Points(pointsGeo, mat);
    root.add(points);
  }

  // Dezentes 120 m × 80 m Bodenraster (Mierendorffplatz-Referenz)
  function buildGroundRef(box, k) {
    while (groundRef.children.length) {
      const c = groundRef.children.pop();
      c.geometry?.dispose();
      c.material?.dispose();
    }
    const cx = (box.min.x + box.max.x) / 2;
    const cz = (box.min.z + box.max.z) / 2;
    const y = box.min.y + 0.02;
    const hx = 60 * k;
    const hz = 40 * k;
    const lineMat = new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.12 });
    const faintMat = new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.05 });

    const rectPts = [
      vec(cx - hx, y, cz - hz), vec(cx + hx, y, cz - hz),
      vec(cx + hx, y, cz - hz), vec(cx + hx, y, cz + hz),
      vec(cx + hx, y, cz + hz), vec(cx - hx, y, cz + hz),
      vec(cx - hx, y, cz + hz), vec(cx - hx, y, cz - hz),
    ];
    groundRef.add(new T.LineSegments(new T.BufferGeometry().setFromPoints(rectPts), lineMat));

    const gridPts = [];
    for (let m = -40; m <= 40; m += 20) {
      gridPts.push(vec(cx + m * k, y, cz - hz), vec(cx + m * k, y, cz + hz));
    }
    for (let m = -20; m <= 20; m += 20) {
      gridPts.push(vec(cx - hx, y, cz + m * k), vec(cx + hx, y, cz + m * k));
    }
    groundRef.add(new T.LineSegments(new T.BufferGeometry().setFromPoints(gridPts), faintMat));
    groundRef.visible = true;
  }

  let active = null;
  let altitudeM = 11; // Kompakter, näher am Denkmal: Figur und A400M sind beide stark im Bild
  let lastBox = null;
  let monumentRings = [];
  let meterUnit = 1;

  function layoutAtAltitude(rings) {
    if (!lastBox) return;
    const center = lastBox.getCenter(vec());
    const k = meterUnit;
    const sk = k * AIRCRAFT_SCALE;

    root.scale.setScalar(sk);
    // Heckrampe über dem Denkmal zentrieren (unter Berücksichtigung der gedrehten Fluglage)
    const rampOffset = vec(RAMP_OVER_MONUMENT_X, 0, 0).applyEuler(root.rotation).multiplyScalar(sk);
    root.position.set(
      center.x - rampOffset.x,
      lastBox.min.y + altitudeM * k,
      center.z - rampOffset.z
    );
    root.visible = true;
    root.updateMatrixWorld(true);

    rings.length = 0;
    for (const pair of monumentRings) rings.push(pair);

    const shipCenterWorld = vec(1.0, 1.0, 0).applyMatrix4(root.matrixWorld);
    const shipOffset = Math.hypot(shipCenterWorld.x - center.x, shipCenterWorld.z - center.z);
    const shipRadius = Math.hypot(22.8, 21.0) * sk + shipOffset;
    rings.push(
      [root.position.y - 4.0 * sk, shipRadius],
      [root.position.y + 10.6 * sk, shipRadius]
    );
  }

  const vTmp = vec();
  const api = {
    root,
    groundRef,
    anchors,
    picks,
    rings: [],
    get loaded() { return loaded; },
    get altitude() { return altitudeM; },
    get meterUnit() { return meterUnit; },
    get aircraftScale() { return meterUnit * AIRCRAFT_SCALE; },
    setAltitude(meters) {
      altitudeM = clamp(meters, 8, 80);
      layoutAtAltitude(this.rings);
    },
    place(box, obj) {
      lastBox = box.clone();
      const height = box.max.y - box.min.y;
      meterUnit = height / MONUMENT_HEIGHT_M;
      const center = box.getCenter(vec());
      const bands = Array.from({ length: 24 }, () => ({ r2: 0, low: Infinity, high: -Infinity }));

      obj.traverse(o => {
        const positions = o.isMesh && o.geometry.attributes.position;
        if (!positions) return;
        for (let i = 0; i < positions.count; i++) {
          vTmp.fromBufferAttribute(positions, i).applyMatrix4(o.matrixWorld);
          const band = bands[clamp(Math.floor(((vTmp.y - box.min.y) / height) * bands.length), 0, bands.length - 1)];
          band.r2 = Math.max(band.r2, (vTmp.x - center.x) ** 2 + (vTmp.z - center.z) ** 2);
          band.low = Math.min(band.low, vTmp.y);
          band.high = Math.max(band.high, vTmp.y);
        }
      });

      monumentRings = [];
      for (const band of bands) {
        if (band.low <= band.high) {
          const radius = Math.sqrt(band.r2);
          monumentRings.push([band.low, radius], [band.high, radius]);
        }
      }

      buildGroundRef(box, meterUnit);
      layoutAtAltitude(this.rings);
    },
    tick(time, reduced, cloud) {
      if (!reduced) {
        for (const p of props) p.node.rotation.x = time * 0.016 * p.spin;
        // Realistische Anti-Collision-Beacons & Doppelblitz-Strobes
        const sec = time * 0.001;
        const beaconPulse = Math.pow(Math.max(0, Math.sin(sec * 3.8)), 6);
        for (const b of beacons) b.material.opacity = 0.25 + 0.75 * beaconPulse;
        const stPhase = sec % 1.45;
        const strobeOn = (stPhase < 0.06 || (stPhase > 0.14 && stPhase < 0.20)) ? 1 : 0.08;
        for (const s of strobes) s.material.opacity = strobeOn;
      }
      modelWrap.visible = !cloud;
      if (points) points.visible = cloud;
      mat.blending = pointStyle.blending;
      mat.depthWrite = pointStyle.depthWrite;
    },
    anchor(part, out) {
      const a = anchors[part] || anchors['rumpf-mitte'];
      return root.localToWorld(out.copy(a));
    },
    highlight(part) {
      if (active === part) return;
      active = part;
      modelWrap.traverse(m => {
        if (!m.isMesh || !m.material?.emissive) return;
        const orig = m.userData.origEmissive || new T.Color(0);
        if (part && m.userData.part === part) m.material.emissive.setRGB(0.28, 0.2, 0.08);
        else m.material.emissive.copy(orig);
      });
      if (pointsGeo && pointsBaseColors && pointsPartIds) {
        const attr = pointsGeo.attributes.aColor;
        for (let i = 0; i < pointsPartIds.length; i++) {
          const k = pointsPartIds[i] === part ? 1.8 : 1;
          attr.setXYZ(i, pointsBaseColors[i * 3] * k, pointsBaseColors[i * 3 + 1] * k, pointsBaseColors[i * 3 + 2] * k);
        }
        attr.needsUpdate = true;
      }
    },
  };
  return api;
}

export function infoOverlay(ship, camera, canvas, { focus, restore, prepare, modeChange }) {
  const $ = id => document.getElementById(id), layer = $('markers'), panel = $('story'), toggle = $('bInfo');
  const ray = new T.Raycaster(), mouse = new T.Vector2(), world = vec(), localEye = vec(), screen = vec(), intersections = [];
  const pairs = [
    ['bug', 'leitwerk-oben'],
    ['rumpf-vorn', 'rumpf-hinten'],
    ['rumpf-mitte', 'heckrampe'],
    ['triebwerk', 'fluegel'],
  ].map(parts => ({
    ids: parts.map(part => INFO.findIndex(entry => entry.part === part)),
    reversed: false,
    alpha: 1,
  }));

  let enabled = false, selected = -1, previous = -1, down = null, shown = false, mouseAt = null, lastLayout = 0;
  let keyboard = false, keyboardReturn = false, position = null, sizesFor = 0, scanHover = false;
  let laneTop = 0, laneBottom = 0, hoverUntil = 0, nextPick = 0, viewWidth = 0, viewHeight = 0;
  const topPanels = [document.querySelector('header'), $('hint'), $('status')];
  const bottomPanels = [$('credit'), document.querySelector('.bar')];
  const sizeObserver = new ResizeObserver(() => { sizesFor = 0; });
  for (const el of [...topPanels, ...bottomPanels]) if (el) sizeObserver.observe(el);
  const touch = matchMedia('(hover: none)'), reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const zone = { x0: 0, x1: 0, y0: 0, y1: 0 };

  const markers = INFO.map((entry, i) => {
    const b = document.createElement('button'), line = document.createElement('i');
    b.textContent = entry.title;
    b.dataset.short = String(i + 1);
    b.setAttribute('aria-label', entry.title);
    b.onclick = e => open(i, e.detail === 0);
    b.onfocus = b.onmouseenter = () => ship.highlight(entry.part);
    b.onblur = b.onmouseleave = () => ship.highlight(selected < 0 ? null : INFO[selected].part);
    layer.append(line, b);
    return { b, line };
  });

  function open(i, fromKeyboard = false) {
    if (!ship.rings.length) return;
    if (selected < 0) keyboardReturn = fromKeyboard;
    prepare();
    previous = i;
    focus(INFO[i].part, selected < 0);
    selected = i;
    ship.highlight(INFO[i].part);
    const entry = INFO[i];
    $('storyTitle').textContent = entry.title;
    $('storyText').textContent = entry.text;
    $('storySources').replaceChildren(...entry.sources.map(([label, url]) => {
      const a = document.createElement('a');
      a.href = url;
      a.textContent = label;
      a.target = '_blank';
      a.rel = 'noopener';
      return a;
    }));
    panel.hidden = false;
    layer.hidden = true;
    panel.scrollTop = 0;
    $('storyClose').focus();
    layout();
  }

  function close() {
    if (selected < 0) return;
    selected = -1;
    restore();
    panel.hidden = true;
    layer.hidden = !enabled;
    shown = false;
    scanHover = false;
    position = null;
    keyboard = keyboardReturn;
    ship.highlight(null);
    (keyboardReturn ? markers[previous].b : canvas).focus({ preventScroll: true });
    updateShown();
  }

  function set(on) {
    close();
    enabled = on;
    layer.hidden = !on || !ship.rings.length;
    toggle.setAttribute('aria-pressed', String(on));
    position = null;
    shown = false;
    scanHover = true;
    document.body.classList.toggle('info-on', on);
    sizesFor = 0;
    if (on) prepare();
    else { ship.highlight(null); canvas.style.cursor = ''; }
    modeChange();
    layout();
  }

  toggle.onclick = e => {
    set(!enabled);
    if (enabled && e.detail === 0) {
      keyboard = true;
      markers[0].b.focus({ preventScroll: true });
      updateShown();
    }
  };
  $('storyClose').onclick = close;
  $('storyPrev').onclick = () => open((selected + INFO.length - 1) % INFO.length);
  $('storyNext').onclick = () => open((selected + 1) % INFO.length);

  function pick(e) {
    mouse.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
    ray.setFromCamera(mouse, camera);
    intersections.length = 0;
    ray.intersectObjects(ship.picks, false, intersections);
    return intersections[0]?.object.userData.part;
  }

  canvas.addEventListener('pointerdown', e => { down = enabled ? [e.clientX, e.clientY] : null; });
  canvas.addEventListener('pointermove', e => {
    if (!enabled || selected >= 0) return;
    if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) down = null;
    const part = pick(e);
    ship.highlight(part);
    canvas.style.cursor = part ? 'pointer' : '';
    if (part) shown = true;
  });
  canvas.addEventListener('pointerup', e => {
    if (enabled && down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) <= 6) {
      const part = pick(e);
      const i = INFO.findIndex(x => x.part === part);
      if (i >= 0) open(i);
    }
    down = null;
  });
  canvas.addEventListener('pointercancel', () => { down = null; });
  addEventListener('keydown', e => { if (e.key === 'Tab') keyboard = true; }, true);
  addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse') {
      mouseAt = [e.clientX, e.clientY];
      keyboard = false;
      scanHover = true;
      hoverUntil = performance.now() + 360;
      nextPick = 0;
    }
  }, true);
  document.documentElement.addEventListener('pointerleave', () => { mouseAt = null; shown = false; });

  function updateShown() {
    if (shown && (!mouseAt || mouseAt[0] < zone.x0 || mouseAt[0] > zone.x1 || mouseAt[1] < zone.y0 || mouseAt[1] > zone.y1)) {
      shown = false;
      ship.highlight(null);
    }
    layer.classList.toggle('shown', shown || touch.matches || (keyboard && layer.contains(document.activeElement)));
  }

  function project(i) {
    ship.anchor(INFO[i].part, world);
    screen.copy(world).project(camera);
    screen.x = ((screen.x + 1) * innerWidth) / 2;
    screen.y = ((1 - screen.y) * innerHeight) / 2;
  }

  function layout() {
    if (!enabled || !ship.rings.length) return;
    layer.hidden = selected >= 0;
    camera.updateMatrixWorld();
    ship.root.worldToLocal(localEye.copy(camera.position));
    const mobile = innerWidth <= 760, w = innerWidth, h = innerHeight;
    if (selected >= 0) {
      if (!mobile) {
        panel.style.left = Math.round(w * 0.54) + 'px';
        panel.style.top = Math.round(clamp((h - panel.offsetHeight) / 2, 100, h - panel.offsetHeight - 96)) + 'px';
      }
      return;
    }
    const now = performance.now(), dt = Math.min((now - lastLayout) / 1000, 0.08);
    lastLayout = now;
    if (viewWidth !== w || viewHeight !== h) {
      viewWidth = w;
      viewHeight = h;
      position = null;
      sizesFor = 0;
    }
    if (!sizesFor) {
      sizesFor = w;
      laneTop = Math.max(0, ...topPanels.filter(Boolean).map(el => el.getBoundingClientRect().bottom)) + 6;
      laneBottom = Math.min(h, ...bottomPanels.filter(Boolean).map(el => el.getBoundingClientRect()).filter(r => r.height).map(r => r.top)) - 6;
      for (const m of markers) { m.w = m.b.offsetWidth; m.h = m.b.offsetHeight; }
    }
    let lo = Infinity, hi = -Infinity, yl = Infinity, yh = -Infinity;
    for (let i = 0; i < markers.length; i++) {
      project(i);
      const m = markers[i];
      m.sx = screen.x;
      m.sy = screen.y;
      lo = Math.min(lo, m.sx);
      hi = Math.max(hi, m.sx);
      yl = Math.min(yl, m.sy);
      yh = Math.max(yh, m.sy);
    }
    const width = Math.max(...markers.map(m => m.w)), height = Math.max(...markers.map(m => m.h));
    const rows = pairs.length;
    const gap = Math.min(mobile ? 34 : 39, Math.max(height + 2, (laneBottom - laneTop - height) / Math.max(1, rows - 1)));
    const pad = mobile ? 8 : 16, mid = w / 2, leader = mobile ? 12 : 44;
    const left = clamp(lo - leader, width + pad, mid - 3), right = clamp(hi + leader, mid + 3, w - pad - width);
    const latestTop = Math.max(2, laneBottom - (rows - 1) * gap - height);
    const top = clamp((yl + yh) / 2 - ((rows - 1) / 2) * gap - height / 2, Math.min(laneTop, latestTop), latestTop);
    const dest = [left, right, top];
    const firstLayout = !position;
    if (firstLayout) position = dest;
    else if (!layer.matches(':hover') || touch.matches) {
      const dx = Math.max(Math.abs(left - position[0]), Math.abs(right - position[1]));
      const step = Math.min(reduce.matches ? 1 : 1 - Math.exp(-dt * 12), 10 / Math.max(0.001, Math.hypot(dx, top - position[2])));
      for (let j = 0; j < 3; j++) position[j] += (dest[j] - position[j]) * step;
    }
    zone.x0 = lo - 8; zone.x1 = hi + 8; zone.y0 = yl - 12; zone.y1 = yh + 12;
    const focused = keyboard && layer.contains(document.activeElement);
    for (const [row, pair] of pairs.entries()) {
      const [a, b] = pair.ids.map(i => markers[i]), delta = a.sx - b.sx;
      const reverse = delta > 12 ? true : delta < -12 ? false : pair.reversed;
      const held = pair.ids.some(i => markers[i].b.matches(':hover') || (focused && markers[i].b === document.activeElement));
      if (firstLayout) { pair.reversed = reverse; pair.alpha = 1; }
      else if (reverse !== pair.reversed && !held) {
        if (pair.alpha === 0) pair.reversed = reverse;
        else pair.alpha = Math.max(0, pair.alpha - (reduce.matches ? 1 : dt / 0.14));
      } else pair.alpha = Math.min(1, pair.alpha + (reduce.matches ? 1 : dt / 0.18));
      for (const [col, i] of pair.ids.entries()) {
        const m = markers[i], rightSide = !!col !== pair.reversed;
        const edge = position[rightSide ? 1 : 0], x = rightSide ? edge : edge - m.w, y = position[2] + gap * row, cy = y + m.h / 2;
        const anchor = ship.anchors[INFO[i].part];
        const back = (localEye.z - anchor.z) * anchor.z + (localEye.y - anchor.y) * anchor.y < 0;
        m.b.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
        m.b.style.opacity = pair.alpha * (back ? 0.57 : 1);
        m.b.style.pointerEvents = pair.alpha === 0 ? 'none' : '';
        m.line.style.opacity = pair.alpha * 0.5;
        m.line.style.transform = 'translate3d(' + edge + 'px,' + cy + 'px,0) rotate(' + Math.atan2(m.sy - cy, m.sx - edge) + 'rad) scaleX(' + Math.hypot(m.sx - edge, m.sy - cy) / 100 + ')';
        zone.x0 = Math.min(zone.x0, x - 6); zone.x1 = Math.max(zone.x1, x + m.w + 6);
        zone.y0 = Math.min(zone.y0, y - 6); zone.y1 = Math.max(zone.y1, y + m.h + 6);
      }
    }
    if (scanHover && mouseAt && !touch.matches && now >= nextPick) {
      nextPick = now + 90;
      const element = document.elementFromPoint(...mouseAt);
      const nearHull = mouseAt[0] >= lo - 18 && mouseAt[0] <= hi + 18 && mouseAt[1] >= yl - 18 && mouseAt[1] <= yh + 18;
      const part = element === canvas && nearHull && pick({ clientX: mouseAt[0], clientY: mouseAt[1] });
      if (part || layer.contains(element)) { shown = true; hoverUntil = now + 360; }
      else if (now > hoverUntil) shown = false;
    }
    updateShown();
  }

  return {
    layout,
    close,
    set,
    get enabled() { return enabled; },
    get opened() { return selected >= 0; },
  };
}
