import * as T from 'three';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';
import { INFO } from './info.js';

const vec = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const clamp = T.MathUtils.clamp;

// Reale Bezugsmaße (Meter): Denkmal Victor Seifert ≈ 3,8 m, Airbus A400M Atlas = 45,1 m × 42,36 m × 14,7 m
export const MONUMENT_HEIGHT_M = 3.8;
export const A400M_DIMS = {
  length: 45.1,
  wingspan: 42.36,
  height: 14.7,
  fuselageDiameter: 5.64,
  propDiameter: 5.33,
};

// Lokaler Referenzpunkt der offenen Heckrampe (in Metern, A400M-Koordinaten)
const RAMP_DROP_LOCAL = vec(13.1, -2.85, 0);

export function createAircraft(scene, pointStyle) {
  const root = new T.Group();
  const skin = new T.Group();
  const hits = new T.Group();
  const groundRef = new T.Group();
  const picks = [];
  const props = [];
  const anchors = {};

  scene.add(root);
  scene.add(groundRef);
  root.add(skin);
  root.add(hits);
  root.visible = false;
  hits.visible = false;
  groundRef.visible = false;

  // Mattes taktisches Luftwaffen-Grau mit subtiler Blech-/Panel-Textur
  const metalCanvas = document.createElement('canvas');
  metalCanvas.width = 512;
  metalCanvas.height = 512;
  const ctx = metalCanvas.getContext('2d');
  ctx.fillStyle = '#d4d9dd';
  ctx.fillRect(0, 0, 512, 512);
  let seed = 4001;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 16; i++) {
    const y = i * 32;
    ctx.fillStyle = `rgba(0,0,0,${(0.02 + rand() * 0.035).toFixed(3)})`;
    ctx.fillRect(0, y, 512, 1);
  }
  for (let i = 0; i < 8; i++) {
    const x = i * 64;
    ctx.fillStyle = `rgba(0,0,0,${(0.02 + rand() * 0.03).toFixed(3)})`;
    ctx.fillRect(x, 0, 1, 512);
  }
  for (let i = 0; i < 6000; i++) {
    const v = rand() > 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${v},${v},${v},${(rand() * 0.045).toFixed(3)})`;
    ctx.fillRect(rand() * 512, rand() * 512, 2, 2);
  }
  const skinTex = new T.CanvasTexture(metalCanvas);
  skinTex.colorSpace = T.SRGBColorSpace;
  skinTex.wrapS = skinTex.wrapT = T.RepeatWrapping;
  skinTex.repeat.set(3, 2);

  function mesh(part, geometry, color, x = 0, y = 0, z = 0, opts = {}) {
    const mat = new T.MeshBasicMaterial({
      color,
      vertexColors: !!geometry.attributes.color,
      map: opts.textured ? skinTex : null,
      side: opts.doubleSide ? T.DoubleSide : T.FrontSide,
    });
    const m = new T.Mesh(geometry, mat);
    m.userData.part = part;
    if (opts.noBake) m.userData.noBake = true;
    m.position.set(x, y, z);
    skin.add(m);
    picks.push(m);
    return m;
  }

  function target(part, x, y, z, a, b, c) {
    const m = new T.Mesh(new T.SphereGeometry(1, 10, 8));
    m.position.set(x, y, z);
    m.scale.set(a, b, c);
    m.userData.part = part;
    hits.add(m);
    picks.push(m);
    return m;
  }

  // -------------------------------------------------------------------
  // 1. RUMPF (45,10 m lang: x von -22,55 bis +22,55; Ø 5,64 m => r = 2,82 m)
  //    Charakteristischer A400M-Querschnitt mit abgesenkter Nase & hochgezogenem Heck
  // -------------------------------------------------------------------
  const stations = [
    // [x, rx (half-width), ryTop, ryBot, yCenter]
    [-22.55, 0.06, 0.06, 0.06, -0.55],
    [-22.15, 0.72, 0.62, 0.56, -0.52],
    [-21.2,  1.42, 1.24, 1.08, -0.45],
    [-19.8,  2.05, 1.75, 1.62, -0.35],
    [-18.3,  2.42, 2.22, 1.98, -0.22], // Cockpit-Stirn
    [-16.5,  2.72, 2.66, 2.48, -0.06],
    [-14.5,  2.82, 2.82, 2.80,  0.00],
    [-10.0,  2.82, 2.82, 2.82,  0.00],
    [-3.0,   2.82, 2.82, 2.82,  0.00],
    [4.0,    2.82, 2.82, 2.82,  0.00],
    [9.2,    2.82, 2.82, 2.78,  0.02], // Beginn Heckrampe
    [12.4,   2.55, 2.68, 1.85,  0.48], // Hochgezogenes Heck über Rampe
    [15.8,   2.02, 2.25, 1.15,  1.08],
    [19.2,   1.22, 1.50, 0.72,  1.65],
    [21.6,   0.48, 0.62, 0.42,  2.02],
    [22.55,  0.08, 0.10, 0.08,  2.14],
  ];

  const radialSegs = 28;
  function fuselageSection(part, iStart, iEnd, baseHex) {
    const positions = [];
    const uvs = [];
    const indices = [];
    const rings = iEnd - iStart + 1;
    for (let r = 0; r < rings; r++) {
      const [x, rx, ryTop, ryBot, yc] = stations[iStart + r];
      const u = (x + 22.55) / 45.1;
      for (let j = 0; j <= radialSegs; j++) {
        const theta = (j / radialSegs) * Math.PI * 2;
        const cs = Math.cos(theta); // +1 oben, -1 unten
        const sn = Math.sin(theta);
        const ry = cs >= 0 ? ryTop : ryBot;
        // Leicht abgeflachter Frachtraumboden unten
        const flat = cs < -0.55 ? 1 - (-cs - 0.55) * 0.14 : 1;
        const y = yc + cs * ry * flat;
        const z = sn * rx;
        positions.push(x, y, z);
        uvs.push(u * 6, (j / radialSegs) * 2);
      }
    }
    const stride = radialSegs + 1;
    const isRearBay = part === 'rumpf-hinten';
    for (let r = 0; r < rings - 1; r++) {
      const stationIdx = iStart + r;
      for (let j = 0; j < radialSegs; j++) {
        // Offene Heckrampe: Unterseite zwischen Station 10 und 12 aussparen, damit der Blick frei nach unten fällt
        if (isRearBay && stationIdx >= 10 && stationIdx <= 11) {
          const thetaMid = ((j + 0.5) / radialSegs) * Math.PI * 2;
          if (Math.cos(thetaMid) < -0.45) continue;
        }
        const a = r * stride + j;
        const b = (r + 1) * stride + j;
        const c = (r + 1) * stride + j + 1;
        const d = r * stride + j + 1;
        indices.push(a, d, b, b, d, c);
      }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    mesh(part, geo, baseHex, 0, 0, 0, { textured: true, doubleSide: true });
    const mid = stations[Math.floor((iStart + iEnd) / 2)];
    anchors[part] = vec(mid[0], mid[4], mid[1] + 0.2);
  }

  const hullColor = 0x94a1a9;
  const hullShade = 0x8b98a0;
  fuselageSection('bug', 0, 5, hullColor);
  fuselageSection('rumpf-vorn', 5, 8, hullColor);
  fuselageSection('rumpf-mitte', 8, 10, hullShade);
  fuselageSection('rumpf-hinten', 10, 15, hullColor);

  // Radarkuppel (dunklere Nase)
  const radome = new T.SphereGeometry(0.95, 16, 12);
  const radomeMesh = mesh('bug', radome, 0x566066, -21.7, -0.50, 0);
  radomeMesh.scale.set(1.1, 0.72, 0.85);

  // Cockpit-Verglasung (mehrteilige Wrap-around-Scheibe)
  const cockpitWin = [
    [-19.15, 0.68, 0.42, 0.85, 0.48, 0.62, 0.28, -0.35, 0.12],
    [-19.15, 0.68, -0.42, 0.85, 0.48, 0.62, -0.28, 0.35, 0.12],
    [-18.25, 0.78, 1.38, 1.15, 0.46, 0.25, 0.12, -0.62, 0.08],
    [-18.25, 0.78, -1.38, 1.15, 0.46, 0.25, -0.12, 0.62, 0.08],
    [-17.20, 0.84, 1.98, 0.95, 0.44, 0.18, 0.06, -0.38, 0.04],
    [-17.20, 0.84, -1.98, 0.95, 0.44, 0.18, -0.06, 0.38, 0.04],
  ];
  for (const [x, y, z, sx, sy, sz, rx, ry, rz] of cockpitWin) {
    const w = mesh('bug', new T.BoxGeometry(sx, sy, sz), 0x1a2329, x, y, z, { noBake: true });
    w.rotation.set(rx, ry, rz);
  }
  // Luftbetankungssonde über dem Cockpit (typisch A400M)
  const probe = mesh('bug', new T.CylinderGeometry(0.07, 0.10, 3.2, 8), 0x5c666c, -18.5, 2.02, 0.58);
  probe.rotation.z = Math.PI / 2 - 0.06;
  anchors.bug = vec(-19.0, 0.5, 2.3);

  // Seitliche Fallschirmjäger-Türen (links & rechts vor dem Heck)
  for (const s of [-1, 1]) {
    mesh('rumpf-hinten', new T.BoxGeometry(1.15, 1.95, 0.12), 0x3b444a, 7.2, -0.45, s * 2.80);
  }

  // -------------------------------------------------------------------
  // 2. OFFENE HECKRAMPE & LADERAUM-EINBLICK (x = +9,2 .. +14,6)
  // -------------------------------------------------------------------
  // Dunkle Laderaum-Seitenwände & Decke (Boden/Heck offen für freien Blick nach unten!)
  mesh('heckrampe', new T.BoxGeometry(5.2, 0.25, 3.3), 0x1b2227, 11.4, 0.72, 0, { noBake: true });
  for (const s of [-1, 1]) {
    mesh('heckrampe', new T.BoxGeometry(5.2, 2.3, 0.16), 0x1a2025, 11.4, -0.45, s * 1.62, { noBake: true });
  }
  // Warmes Sprunglicht (Amber) an der Laderaumdecke
  mesh('heckrampe', new T.BoxGeometry(3.2, 0.14, 0.42), 0xe39642, 11.2, 0.56, 0, { noBake: true });
  // Abgesenkte Heckrampe (in Flug-Absprungstellung leicht nach unten geneigt)
  const rampPlate = mesh('heckrampe', new T.BoxGeometry(4.4, 0.24, 3.35), 0x748088, 11.6, -2.35, 0, { textured: true });
  rampPlate.rotation.z = -0.22;
  // Seitliche Rampen-Hydraulikstreben
  for (const s of [-1, 1]) {
    const strut = mesh('heckrampe', new T.BoxGeometry(0.16, 1.85, 0.16), 0x566168, 12.1, -1.58, s * 1.62);
    strut.rotation.z = 0.28;
  }
  // Unverbauter Absprungpunkt an der offenen Rampenkante mit freiem Blick nach unten
  anchors.heckrampe = vec(14.35, -2.25, 0);
  target('heckrampe', 11.8, -1.6, 0, 3.2, 2.2, 2.4);

  // -------------------------------------------------------------------
  // 3. FAHRWERKSGONDELN (Sponsons links & rechts am Unterrumpf)
  // -------------------------------------------------------------------
  for (const s of [-1, 1]) {
    const pod = mesh('fahrwerk', new T.SphereGeometry(1, 18, 12), 0x677279, 1.2, -1.85, s * 2.75);
    pod.scale.set(5.4, 1.15, 0.82);
    // Angedeutete Hauptfahrwerks-Klappenkante
    mesh('fahrwerk', new T.BoxGeometry(5.2, 0.08, 0.9), 0x465056, 1.3, -2.85, s * 2.75);
  }
  anchors.fahrwerk = vec(1.2, -1.85, 3.7);
  target('fahrwerk', 1.2, -1.85, 2.8, 5.5, 1.4, 1.2);

  // -------------------------------------------------------------------
  // 4. HOCHDECKER-FLÜGEL (42,36 m Spannweite => z von -21,18 bis +21,18)
  // -------------------------------------------------------------------
  // Zentraler Flügelkasten-Aufsatz auf dem Rumpfrücken
  const wingBox = mesh('fluegel', new T.BoxGeometry(8.2, 1.35, 5.6), 0x758087, -0.6, 2.42, 0, { textured: true });
  wingBox.scale.set(1, 0.9, 0.96);

  function buildWing(side) {
    // 2D-Grundriss im (x, z)-Plan, extrudiert als schlankes Tragflächenprofil
    const halfSpan = 21.18;
    const sections = [
      // [zAbs, xLead, xTrail, thickness, yCenter]
      [2.5,  -4.6,  2.5, 0.88, 2.45],
      [6.4,  -3.6,  2.3, 0.72, 2.24],
      [12.8, -1.8,  2.1, 0.54, 1.90],
      [18.5, -0.1,  2.2, 0.36, 1.60],
      [halfSpan, 0.9, 2.55, 0.22, 1.44],
    ];
    const profilePts = 14;
    const positions = [];
    const uvs = [];
    const indices = [];
    for (let s = 0; s < sections.length; s++) {
      const [zAbs, xL, xT, thick, yc] = sections[s];
      const chord = xT - xL;
      const z = side * zAbs;
      for (let j = 0; j <= profilePts; j++) {
        const a = (j / profilePts) * Math.PI * 2;
        const u = 0.5 * (1 - Math.cos(a)); // 0 = Nasenkante, 1 = Hinterkante
        // Tragflächen-Dickenverteilung
        const yOff = Math.sin(a) * thick * 0.52 * (1 - 0.45 * u);
        const camber = Math.sin(Math.PI * u) * thick * 0.12;
        positions.push(xL + u * chord, yc + yOff + camber, z);
        uvs.push(u * 2, zAbs / halfSpan * 4);
      }
    }
    const stride = profilePts + 1;
    for (let s = 0; s < sections.length - 1; s++) {
      for (let j = 0; j < profilePts; j++) {
        const a = s * stride + j;
        const b = (s + 1) * stride + j;
        const c = (s + 1) * stride + j + 1;
        const d = s * stride + j + 1;
        if (side > 0) indices.push(a, b, d, b, c, d);
        else indices.push(a, d, b, b, d, c);
      }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    mesh('fluegel', geo, 0x99a6ae, 0, 0, 0, { textured: true, doubleSide: true });

    // Flap-Track-Verkleidungen unter dem Flügel (charakteristisch)
    for (const [zf, xf, yf] of [[4.6, 1.3, 1.95], [9.5, 1.4, 1.72], [15.2, 1.5, 1.45]]) {
      const fair = mesh('fluegel', new T.SphereGeometry(1, 10, 8), 0x616c73, xf, yf, side * zf);
      fair.scale.set(1.5, 0.22, 0.22);
    }
  }
  buildWing(1);
  buildWing(-1);
  anchors.fluegel = vec(-0.8, 2.0, 11.5);
  target('fluegel', -0.8, 2.0, 12.0, 4.5, 1.4, 8.5);

  // -------------------------------------------------------------------
  // 5. VIER TP400-TURBOPROPS + 8-BLATT-SCIMITAR-PROPELLER (Ø 5,33 m!)
  // -------------------------------------------------------------------
  const engineSpecs = [
    { x: -3.7, y: 1.52, z:  6.4, spin:  1 },
    { x: -3.7, y: 1.52, z: -6.4, spin: -1 },
    { x: -1.8, y: 1.18, z: 12.8, spin: -1 },
    { x: -1.8, y: 1.18, z: -12.8, spin:  1 },
  ];
  for (const e of engineSpecs) {
    // Triebwerksgondel
    const nac = mesh('triebwerk', new T.SphereGeometry(1, 14, 10), 0x626d74, e.x + 1.0, e.y, e.z);
    nac.scale.set(2.55, 0.68, 0.62);
    // Unterer Lufteinlass
    mesh('triebwerk', new T.BoxGeometry(1.3, 0.44, 0.62), 0x262e33, e.x - 0.55, e.y - 0.42, e.z);
    // Spinner-Kegel vorn
    const spinner = mesh('triebwerk', new T.ConeGeometry(0.46, 1.15, 12), 0x454f56, e.x - 1.78, e.y, e.z);
    spinner.rotation.z = Math.PI / 2;

    // 8-Blatt-Propeller (Durchmesser 5,33 m => Radius 2,665 m)
    const hub = new T.Group();
    hub.position.set(e.x - 1.48, e.y, e.z);
    skin.add(hub);
    for (let b = 0; b < 8; b++) {
      const ang = (b / 8) * Math.PI * 2;
      const bladeWrap = new T.Group();
      bladeWrap.rotation.x = ang;
      // Scimitar-Blatt: Länge 2,35 m ab Nabe (bis r = 2,665 m)
      const bladeGeo = new T.BoxGeometry(0.08, 2.35, 0.34);
      const blade = new T.Mesh(
        bladeGeo,
        new T.MeshBasicMaterial({ color: 0x2f363b, side: T.DoubleSide })
      );
      blade.position.set(0, 1.48, 0);
      blade.rotation.y = 0.32 * e.spin; // Blattanstellung
      blade.userData.part = 'triebwerk';
      bladeWrap.add(blade);

      // Gelb-graue Blattspitze
      const tip = new T.Mesh(
        new T.BoxGeometry(0.09, 0.26, 0.28),
        new T.MeshBasicMaterial({ color: 0xc9b468 })
      );
      tip.position.set(0, 2.53, 0);
      tip.rotation.y = 0.32 * e.spin;
      tip.userData.part = 'triebwerk';
      bladeWrap.add(tip);

      hub.add(bladeWrap);
    }
    props.push({ hub, spin: e.spin });
    target('triebwerk', e.x, e.y, e.z, 2.8, 2.7, 2.7);
  }
  anchors.triebwerk = vec(-3.9, 1.5, 6.4);

  // -------------------------------------------------------------------
  // 6. HOHES T-LEITWERK (Gesamthöhe von Bauch -2,82 bis Spitze +11,88 = 14,70 m)
  // -------------------------------------------------------------------
  const finShape = new T.Shape();
  finShape.moveTo(11.4, 1.85);
  finShape.lineTo(17.7, 11.88);
  finShape.lineTo(22.1, 11.88);
  finShape.lineTo(20.6, 2.05);
  finShape.closePath();
  const vFinGeo = new T.ExtrudeGeometry(finShape, { depth: 0.56, bevelEnabled: false });
  vFinGeo.translate(0, 0, -0.28);
  mesh('leitwerk-oben', vFinGeo, 0x8f9ca4, 0, 0, 0, { textured: true });

  // Höhenleitwerk ganz oben am T-Leitwerk (Spannweite 19,0 m => z = ±9,5 m)
  for (const side of [-1, 1]) {
    const hShape = new T.Shape();
    hShape.moveTo(17.6, 0.0);
    hShape.lineTo(21.4, 9.5);
    hShape.lineTo(22.9, 9.5);
    hShape.lineTo(22.1, 0.0);
    hShape.closePath();
    const hGeo = new T.ExtrudeGeometry(hShape, { depth: 0.34, bevelEnabled: false });
    hGeo.rotateX(side > 0 ? Math.PI / 2 : -Math.PI / 2);
    const hm = mesh('leitwerk-oben', hGeo, 0x9ca9b1, 0, side > 0 ? 11.72 : 11.38, 0, { textured: true });
    if (side < 0) hm.scale.z = 1;
  }
  // Obere T-Verkleidungs-Kugel (Bullet Fairing)
  const bullet = mesh('leitwerk-oben', new T.SphereGeometry(1, 14, 10), 0x626c72, 19.6, 11.55, 0);
  bullet.scale.set(2.9, 0.55, 0.58);
  anchors['leitwerk-oben'] = vec(19.2, 9.2, 1.2);
  target('leitwerk-oben', 18.8, 8.2, 0, 5.2, 4.8, 8.5);

  // -------------------------------------------------------------------
  // 7. SPRUNGLINIE / SEIL (von der offenen Heckrampe hinunter zum Denkmal)
  // -------------------------------------------------------------------
  const cableBaseLen = 50;
  const cable = mesh('seil', new T.CylinderGeometry(0.065, 0.045, cableBaseLen, 8), 0xc5cdd1, RAMP_DROP_LOCAL.x, RAMP_DROP_LOCAL.y - cableBaseLen / 2, 0, { noBake: true });
  const cableHit = target('seil', RAMP_DROP_LOCAL.x, RAMP_DROP_LOCAL.y - cableBaseLen / 2, 0, 1.2, cableBaseLen / 2, 1.2);
  anchors.seil = cable.position.clone();

  skin.updateMatrixWorld(true);

  // Direktionales Sonnenlicht in Vertexfarben einbacken (MeshBasicMaterial)
  const nm = new T.Matrix3();
  const nv = vec();
  const sun = vec(0.22, 0.85, 0.48).normalize();
  skin.traverse(m => {
    if (!m.isMesh || m.userData.noBake || m.geometry.attributes.color) return;
    const no = m.geometry.attributes.normal;
    if (!no) return;
    const col = [];
    nm.getNormalMatrix(m.matrixWorld);
    for (let i = 0; i < no.count; i++) {
      const k = 0.46 + 0.54 * Math.max(0, nv.fromBufferAttribute(no, i).applyMatrix3(nm).normalize().dot(sun) * 0.5 + 0.5);
      col.push(m.material.color.r * k, m.material.color.g * k, m.material.color.b * k);
    }
    m.geometry.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    m.material.color.set(0xffffff);
    m.material.vertexColors = true;
  });

  // -------------------------------------------------------------------
  // 8. POINT-CLOUD-SAMPLING FÜR DEN A400M (skaliert für 45 m Realfläche)
  // -------------------------------------------------------------------
  const arrays = { position: [], normal: [], aColor: [], aDir: [], aRand: [] };
  const ids = [];
  const v = vec(), n = vec(), color = new T.Color(), tri = new T.Triangle();

  skin.traverse(m => {
    if (!m.isMesh) return;
    const geo = m.geometry.clone().applyMatrix4(m.matrixWorld);
    const pos = geo.attributes.position;
    const idx = geo.index;
    let area = 0;
    for (let i = 0; i < (idx?.count ?? pos.count); i += 3) {
      tri.setFromAttributeAndIndices(pos, idx ? idx.getX(i) : i, idx ? idx.getX(i + 1) : i + 1, idx ? idx.getX(i + 2) : i + 2);
      area += tri.getArea();
    }
    const count = m.userData.part === 'seil' ? 500 : clamp(Math.round(area * 34), 30, 8000);
    const sampler = new MeshSurfaceSampler(new T.Mesh(geo)).build();
    for (let i = 0; i < count; i++) {
      color.copy(m.material.color);
      sampler.sample(v, n, color);
      arrays.position.push(v.x, v.y, v.z);
      arrays.normal.push(n.x, n.y, n.z);
      arrays.aColor.push(color.r, color.g, color.b);
      arrays.aDir.push(n.x, n.y, n.z);
      arrays.aRand.push(Math.random(), Math.random(), Math.random(), Math.random());
      ids.push(m.userData.part);
    }
    geo.dispose();
  });

  const pg = new T.BufferGeometry();
  for (const [k, data] of Object.entries(arrays)) {
    pg.setAttribute(k, new T.Float32BufferAttribute(data, k === 'aRand' ? 4 : 3));
  }
  const mat = pointStyle.clone();
  Object.assign(mat.uniforms, pointStyle.uniforms, {
    uClipY: { value: 1e6 },
    uYMin: { value: -55 },
    uYMax: { value: 13 },
    uCenter: { value: vec() },
    uSpan: { value: 50 },
  });
  const points = new T.Points(pg, mat);
  root.add(points);

  // -------------------------------------------------------------------
  // 9. SUBTILER MIERENDORFFPLATZ-MASSSTABSRAHMEN AM BODEN (120 m × 80 m)
  // -------------------------------------------------------------------
  function buildGroundRef(box, meterUnit) {
    while (groundRef.children.length) {
      const c = groundRef.children.pop();
      c.geometry?.dispose();
      c.material?.dispose();
    }
    const cx = (box.min.x + box.max.x) / 2;
    const cz = (box.min.z + box.max.z) / 2;
    const y = box.min.y + 0.02;
    const hx = 60 * meterUnit; // 120 m Länge (Nordteil Mierendorffplatz)
    const hz = 40 * meterUnit; // 80 m Breite
    const lineMat = new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.14 });
    const faintMat = new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.065 });

    // Außenrechteck 120 m × 80 m
    const rectPts = [
      vec(cx - hx, y, cz - hz), vec(cx + hx, y, cz - hz),
      vec(cx + hx, y, cz - hz), vec(cx + hx, y, cz + hz),
      vec(cx + hx, y, cz + hz), vec(cx - hx, y, cz + hz),
      vec(cx - hx, y, cz + hz), vec(cx - hx, y, cz - hz),
    ];
    groundRef.add(new T.LineSegments(new T.BufferGeometry().setFromPoints(rectPts), lineMat));

    // Dezentes 20-m-Raster innerhalb des Platzes
    const gridPts = [];
    for (let m = -40; m <= 40; m += 20) {
      gridPts.push(vec(cx + m * meterUnit, y, cz - hz), vec(cx + m * meterUnit, y, cz + hz));
    }
    for (let m = -20; m <= 20; m += 20) {
      gridPts.push(vec(cx - hx, y, cz + m * meterUnit), vec(cx + hx, y, cz + m * meterUnit));
    }
    groundRef.add(new T.LineSegments(new T.BufferGeometry().setFromPoints(gridPts), faintMat));
    groundRef.visible = true;
  }

  let active = null;
  let altitudeM = 50;
  let lastBox = null;
  let lastObj = null;
  let monumentRings = [];
  let handWorld = null;
  let meterUnit = 1;

  // Hand-/Schulterpunkt der Figur bestimmen (ca. 72–86 % der Denkmalhöhe, leicht seitlich/vorne)
  function findAnchorOnMonument(box, obj) {
    const height = box.max.y - box.min.y;
    const center = box.getCenter(vec());
    const targetY = box.min.y + height * 0.78;
    const best = vec(center.x, box.min.y + height * 0.80, center.z);
    let bestScore = Infinity;
    obj.traverse(o => {
      const p = o.isMesh && o.geometry.attributes.position;
      if (!p) return;
      for (let i = 0; i < p.count; i += 5) {
        v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
        if (v.y < box.min.y + height * 0.68 || v.y > box.min.y + height * 0.88) continue;
        // Bevorzuge äußere Punkte auf Arm-/Handhöhe (Fallschirmleinen) statt Kopfmitte
        const r = Math.hypot(v.x - center.x, v.z - center.z);
        const score = Math.abs(v.y - targetY) * 2.2 - r * 0.45;
        if (score < bestScore) {
          bestScore = score;
          best.copy(v);
        }
      }
    });
    return best;
  }

  function tieCableTo(worldBottom) {
    const before = cable.matrix.clone();
    const top = RAMP_DROP_LOCAL.clone();
    const bottomLocal = root.worldToLocal(worldBottom.clone());
    const dir = bottomLocal.clone().sub(top);
    const len = Math.max(0.5, dir.length());
    const mid = top.clone().add(bottomLocal).multiplyScalar(0.5);
    const quat = new T.Quaternion().setFromUnitVectors(vec(0, -1, 0), dir.clone().normalize());

    cable.position.copy(mid);
    cable.quaternion.copy(quat);
    cable.scale.set(1, len / cableBaseLen, 1);
    cable.updateMatrix();

    cableHit.position.copy(mid);
    cableHit.quaternion.copy(quat);
    cableHit.scale.set(1.2, len / 2, 1.2);
    cableHit.updateMatrix();

    anchors.seil.copy(mid);

    const move = cable.matrix.clone().multiply(before.invert());
    const pa = pg.attributes.position;
    for (let i = 0; i < ids.length; i++) {
      if (ids[i] === 'seil') {
        v.fromBufferAttribute(pa, i).applyMatrix4(move);
        pa.setXYZ(i, v.x, v.y, v.z);
      }
    }
    pa.needsUpdate = true;
    pg.computeBoundingSphere();
    root.updateMatrixWorld(true);
  }

  function layoutAtAltitude(rings) {
    if (!lastBox || !handWorld) return;
    const center = lastBox.getCenter(vec());
    const k = meterUnit;

    // Offene Heckrampe exakt senkrecht über dem Hand-/Fallschirm-Anker positionieren
    root.scale.setScalar(k);
    root.position.set(
      handWorld.x - RAMP_DROP_LOCAL.x * k,
      lastBox.min.y + altitudeM * k,
      handWorld.z - RAMP_DROP_LOCAL.z * k
    );
    root.visible = true;
    root.updateMatrixWorld(true);

    tieCableTo(handWorld);

    // Hüllringe für Gesamt-Kamera (Denkmal + A400M + Sprunglinie, ohne Bodenraster)
    rings.length = 0;
    for (const pair of monumentRings) rings.push(pair);

    const shipCenterWorld = vec(0, 0, 0).applyMatrix4(root.matrixWorld);
    const shipOffset = Math.hypot(shipCenterWorld.x - center.x, shipCenterWorld.z - center.z);
    const shipRadius = Math.hypot(22.6, 21.2) * k + shipOffset;
    rings.push(
      [root.position.y - 3.4 * k, shipRadius],
      [root.position.y + 12.1 * k, shipRadius]
    );
    // Seil-Endpunkte
    rings.push(
      [handWorld.y, Math.hypot(handWorld.x - center.x, handWorld.z - center.z) + 0.1 * k],
      [root.position.y + RAMP_DROP_LOCAL.y * k, Math.hypot(handWorld.x - center.x, handWorld.z - center.z) + 0.1 * k]
    );
  }

  const api = {
    root,
    groundRef,
    anchors,
    picks,
    rings: [],
    get altitude() { return altitudeM; },
    get meterUnit() { return meterUnit; },
    setAltitude(meters) {
      altitudeM = clamp(meters, 20, 400);
      layoutAtAltitude(this.rings);
    },
    place(box, obj) {
      lastBox = box.clone();
      lastObj = obj;
      const height = box.max.y - box.min.y;
      meterUnit = height / MONUMENT_HEIGHT_M;
      const center = box.getCenter(vec());
      const bands = Array.from({ length: 24 }, () => ({ r2: 0, low: Infinity, high: -Infinity }));

      obj.traverse(o => {
        const positions = o.isMesh && o.geometry.attributes.position;
        if (!positions) return;
        for (let i = 0; i < positions.count; i++) {
          v.fromBufferAttribute(positions, i).applyMatrix4(o.matrixWorld);
          const band = bands[clamp(Math.floor(((v.y - box.min.y) / height) * bands.length), 0, bands.length - 1)];
          band.r2 = Math.max(band.r2, (v.x - center.x) ** 2 + (v.z - center.z) ** 2);
          band.low = Math.min(band.low, v.y);
          band.high = Math.max(band.high, v.y);
        }
      });

      monumentRings = [];
      for (const band of bands) {
        if (band.low <= band.high) {
          const radius = Math.sqrt(band.r2);
          monumentRings.push([band.low, radius], [band.high, radius]);
        }
      }

      handWorld = findAnchorOnMonument(box, obj);
      buildGroundRef(box, meterUnit);
      layoutAtAltitude(this.rings);
    },
    tick(time, reduced, cloud) {
      if (!reduced) {
        for (const p of props) p.hub.rotation.x = time * 0.014 * p.spin;
      }
      skin.visible = !cloud;
      points.visible = cloud;
      mat.blending = pointStyle.blending;
      mat.depthWrite = pointStyle.depthWrite;
    },
    anchor(part, out) {
      return root.localToWorld(out.copy(anchors[part]));
    },
    highlight(part) {
      if (active === part) return;
      active = part;
      skin.traverse(m => {
        if (!m.isMesh) return;
        m.material.userData.original ??= m.material.color.clone();
        m.material.color.copy(m.material.userData.original);
        if (m.userData.part === part) m.material.color.setRGB(1.75, 1.35, 0.8);
      });
      const attr = pg.attributes.aColor;
      for (let i = 0; i < ids.length; i++) {
        const k = ids[i] === part ? 1.8 : 1;
        attr.setXYZ(i, arrays.aColor[i * 3] * k, arrays.aColor[i * 3 + 1] * k, arrays.aColor[i * 3 + 2] * k);
      }
      attr.needsUpdate = true;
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
    ['fahrwerk', 'seil'],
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
    const gap = Math.min(mobile ? 34 : 39, Math.max(height + 2, (laneBottom - laneTop - height) / 4));
    const pad = mobile ? 8 : 16, mid = w / 2, leader = mobile ? 12 : 44;
    const left = clamp(lo - leader, width + pad, mid - 3), right = clamp(hi + leader, mid + 3, w - pad - width);
    const latestTop = Math.max(2, laneBottom - 4 * gap - height);
    const top = clamp((yl + yh) / 2 - 2 * gap - height / 2, Math.min(laneTop, latestTop), latestTop);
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
