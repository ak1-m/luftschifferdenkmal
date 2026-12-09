import {createAircraft as createShip,infoOverlay} from './a400m.js?v=4';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const pad = n => String(n).padStart(2, '0');
// Räume samt Zuordnung zum Grundriss (tools/rooms_json.py); ohne Datei die ursprüngliche Liste
const FALLBACK = ['105600','110408','111252','111340','111430','111929','112027','112240','112429','112839','115149']
  .map((t, i) => ({ url:`models/raum-${pad(i+1)}.glb`, name:`Raum ${pad(i+1)}`, time:`${t.slice(0,2)}:${t.slice(2,4)}` }));
// Nur ein Modell: Luftschifferdenkmal (Zenodo 10381004), Geometrie unverändert
const RJ = { rooms:[{ name:'Luftschifferdenkmal', time:'', url:'models/luftschifferdenkmal.glb', mobile:'models/luftschifferdenkmal-mobil.glb',
  credit:{ title:'Luftschifferdenkmal', artist:'Victor Seifert', author:'vimune', source:'https://zenodo.org/records/10381004', license:'CC BY-SA 2.5',
    licenseUrl:'https://creativecommons.org/licenses/by-sa/2.5/', changes:'A400M-3D-Modell: FGUK/FGMEMBERS (GPL-2.0), 1:1-Maßstab' } }] };
const ROOMS = (RJ?.rooms || FALLBACK).map((r, i) => ({ i, url:r.url, lod:r.lod || null, name:r.name, time:r.time, floor:r.floor || null, conf:r.conf || null, extern:!!r.extern, mobile:r.mobile || null, credit:r.credit || null }));
const HAS_BUILDING = ROOMS.some(r => r.lod);
if (HAS_BUILDING) ROOMS.push({ i:ROOMS.length, building:true, name:'Gebäude', time:'', floor:null });
const BIDX = HAS_BUILDING ? ROOMS.length - 1 : -1;
const SCANS = ROOMS.filter(r => !r.building && !r.extern);   // nur die Klinik-Scans: Gebäude, Rundgang „alle Räume“
const EXTRA = ROOMS.filter(r => r.extern);
const FLOORS = ['OG3', 'OG2', 'OG1', 'EG', 'UG1', 'UG2', 'UG3'];
const FLOOR_NAME = { OG3:'Obergeschoss 3', OG2:'Obergeschoss 2', OG1:'Obergeschoss 1', EG:'Erdgeschoss', UG1:'Untergeschoss 1', UG2:'Untergeschoss 2', UG3:'Untergeschoss 3' };
let PLAN = null;
const planReady = Promise.resolve(null);
const roomLabel = R => R.name;

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(pointer: coarse)').matches;
const IDLE_MS = 4000;
const SPEED = 3;                       // OrbitControls: 60 / SPEED Sekunden pro Umdrehung
const VIEW_LABEL = { zep:'Heckrampe', out:'Gesamt (1:1)', statue:'Denkmal', in:'Innen', walk:'Bewegen' };
const MAX_DENSITY = coarse ? 800 : 1500;
// Geräte mit wenig Speicher: Texturen halbieren, Farbabtastung kleiner
const lowMem = coarse || (navigator.deviceMemory || 8) <= 4;
const TEX_MAX = lowMem ? 2048 : 4096;
const SAMPLE_MAX = lowMem ? 1024 : 2048;
const MAX_PR = Math.min(devicePixelRatio || 1, coarse ? 1.5 : 2);
const Q_LEVELS = [1, 0.85, 0.7, 0.58, 0.48];     // Anteil der vollen Auflösung bei „Automatisch“
const QSTORE = 'lsd-quality-v1';
const Q = { mode:'auto', level:0, fps:0, frames:0, t0:0, lastChange:0, lastUp:-1e9, blockUpUntil:0 };
try { const m = localStorage.getItem(QSTORE); if (['auto', 'high', 'low'].includes(m)) Q.mode = m; } catch {}

/* =====================================================================
   Einstellungen: eine Liste beschreibt Regler, Standardwerte und Wirkung
   ===================================================================== */
const pct = v => `${Math.round(v * 100)} %`;
const mul = v => `${v.toFixed(2)} ×`;
const CHARSETS = {
  ramp:   ' .,:;-=+*#%@',
  ramp2:  ' .\'`^",:;Il!i><~+_-?][}{1)(|/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$',
  binary: '01',
  blocks: ' ░▒▓█',
  matrix: 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ0123456789',
  hex:    '0123456789ABCDEF',
  letters:'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  custom: null,
};
const notOriginal = () => P.colorMode !== 'original' && P.colorMode !== 'normal';
const isAscii = () => P.shape === 'ascii';

const SECTIONS = [
  { title:'Punkte', open:true, rows:[
    { k:'shape', label:'Form', type:'select', def:'circle', options:[['circle','Kreis'],['soft','Weicher Kreis'],['square','Quadrat'],['ascii','Buchstaben']] },
    { k:'density', label:'Dichte', type:'range', min:10, max:MAX_DENSITY, step:10, def:450, fmt:v => `${v}.000 Punkte`, on:'rebuild', live:false },
    { k:'size', label:'Größe', type:'range', min:0.1, max:6, step:0.05, def:1, fmt:mul },
    { k:'sizeVar', label:'Größe zufällig', type:'range', min:0, max:1, step:0.01, def:0, fmt:pct },
    { k:'maxPx', label:'Maximale Größe', type:'range', min:1, max:40, step:1, def:6, fmt:v => `${v} px` },
    { k:'atten', label:'Größe nach Entfernung', type:'check', def:true },
    { k:'opacity', label:'Deckkraft', type:'range', min:0.03, max:1, step:0.01, def:1, fmt:pct },
    { k:'additive', label:'Leuchtende Überlagerung', type:'check', def:false },
    { k:'cull', label:'Rückseiten ausblenden', type:'check', def:true },
  ]},
  { title:'Buchstaben statt Punkte', rows:[
    { k:'note', type:'note', text:'Wirkt, wenn bei Punkte die Form „Buchstaben“ gewählt ist. Dann trägt jeder Punkt ein Zeichen. Gut lesbar mit Dichte 20 bis 60 und Größe um 2.' },
    { k:'charset', label:'Zeichensatz', type:'select', def:'ramp2', on:'atlas', options:[['ramp2','ASCII nach Helligkeit'],['ramp','ASCII kurz'],['letters','Buchstaben A bis Z'],['binary','Binär 0 1'],['blocks','Blöcke ░▒▓█'],['matrix','Matrix'],['hex','Hexadezimal'],['custom','Eigener Text']] },
    { k:'customText', label:'Eigener Text', type:'text', def:'ST MORITZ', on:'atlas', when:() => P.charset === 'custom' },
    { k:'glyphMode', label:'Zeichenwahl', type:'select', def:'lum', options:[['lum','Nach Helligkeit'],['random','Zufällig'],['seq','Text der Reihe nach']] },
    { k:'glyphRate', label:'Zeichenwechsel', type:'range', min:0, max:20, step:0.5, def:0, fmt:v => v ? `${v} pro s` : 'aus' },
    { k:'font', label:'Schrift', type:'select', def:'mono', on:'atlas', options:[['mono','Monospace'],['sans','Grotesk'],['serif','Serif']] },
    { k:'bold', label:'Fett', type:'check', def:true, on:'atlas' },
    { k:'asciiFilter', label:'Zusätzlich: ganzes Bild als ASCII-Raster', type:'check', def:false },
    { k:'asciiCell', label:'Rastergröße', type:'range', min:4, max:40, step:1, def:10, fmt:v => `${v} px`, when:() => P.asciiFilter },
    { k:'asciiGain', label:'Raster-Verstärkung', type:'range', min:0.3, max:5, step:0.05, def:1.6, fmt:mul, when:() => P.asciiFilter },
    { k:'asciiColorMode', label:'Rasterfarbe', type:'select', def:'original', options:[['original','Farbe der Szene'],['solid','Eine Farbe']], when:() => P.asciiFilter },
    { k:'asciiTint', label:'Farbe', type:'color', def:'#9dffb0', when:() => P.asciiFilter && P.asciiColorMode === 'solid' },
  ]},
  { title:'Farbe', rows:[
    { k:'colorMode', label:'Farbmodus', type:'select', def:'original', options:[['original','Original aus dem Scan'],['solid','Einfarbig'],['height','Verlauf nach Höhe'],['depth','Verlauf nach Tiefe'],['normal','Flächenrichtung']] },
    { k:'colA', label:'Farbe A', type:'color', def:'#7fe7ff', when:notOriginal },
    { k:'colB', label:'Farbe B', type:'color', def:'#ff4fa3', when:() => P.colorMode === 'height' || P.colorMode === 'depth' },
    { k:'bright', label:'Helligkeit', type:'range', min:0, max:3, step:0.01, def:1, fmt:mul },
    { k:'contrast', label:'Kontrast', type:'range', min:0.3, max:2.5, step:0.01, def:1, fmt:mul },
    { k:'sat', label:'Sättigung', type:'range', min:0, max:2.5, step:0.01, def:1, fmt:mul },
    { k:'hue', label:'Farbton drehen', type:'range', min:-180, max:180, step:1, def:0, fmt:v => `${v}°` },
  ]},
  { title:'Bewegung', rows:[
    { k:'jitter', label:'Streuung', type:'range', min:0, max:0.6, step:0.005, def:0, fmt:v => v.toFixed(3) },
    { k:'noiseAmp', label:'Flimmern', type:'range', min:0, max:0.4, step:0.002, def:0, fmt:v => v.toFixed(3) },
    { k:'noiseSpeed', label:'Tempo Flimmern', type:'range', min:0, max:5, step:0.05, def:1, fmt:mul },
    { k:'noiseScale', label:'Feinheit Flimmern', type:'range', min:0.2, max:12, step:0.1, def:3, fmt:v => v.toFixed(1) },
    { k:'pulse', label:'Pulsieren', type:'range', min:0, max:1, step:0.01, def:0, fmt:pct },
    { k:'explode', label:'Auflösen', type:'range', min:0, max:1, step:0.005, def:0, fmt:pct },
    { k:'twist', label:'Verdrehen', type:'range', min:-1, max:1, step:0.01, def:0, fmt:pct },
    { k:'rise', label:'Aufsteigen', type:'range', min:0, max:1, step:0.01, def:0, fmt:pct },
  ]},
  { title:'Scanlinie', rows:[
    { k:'scan', label:'Scanlinie zeigen', type:'check', def:false },
    { k:'scanDir', label:'Richtung', type:'select', def:'up', options:[['up','Von unten nach oben'],['down','Von oben nach unten'],['ping','Hin und her']] },
    { k:'scanSpeed', label:'Tempo', type:'range', min:0.02, max:1, step:0.01, def:0.15, fmt:v => `${(1 / v).toFixed(1)} s pro Durchlauf` },
    { k:'scanWidth', label:'Breite', type:'range', min:0.02, max:3, step:0.01, def:0.3, fmt:v => v.toFixed(2) },
    { k:'scanAmt', label:'Stärke', type:'range', min:0, max:1, step:0.01, def:0.85, fmt:pct },
    { k:'scanColor', label:'Farbe', type:'color', def:'#ffffff' },
  ]},
  { title:'Aufbau', rows:[
    { k:'buildOnLoad', label:'Beim Laden aufbauen', type:'check', def:true },
    { k:'buildMode', label:'Reihenfolge', type:'select', def:'random', options:[['random','Zufällig'],['bottom','Von unten'],['center','Von der Mitte']] },
    { k:'buildDur', label:'Dauer', type:'range', min:0.5, max:12, step:0.1, def:3, fmt:v => `${v.toFixed(1)} s` },
    { k:'buildNow', label:'Aufbau abspielen', type:'button' },
  ]},
  { title:'Atmosphäre', open:true, rows:[
    { k:'fog', label:'Nebel', type:'range', min:0, max:1, step:0.01, def:0, fmt:pct },
    { k:'groundFog', label:'Bodennebel', type:'range', min:0, max:1, step:0.01, def:0, fmt:pct },
    { k:'wisps', label:'Nebelschwaden', type:'range', min:0, max:1, step:0.01, def:0, fmt:pct },
    { k:'wispSpeed', label:'Tempo Schwaden', type:'range', min:0, max:3, step:0.05, def:1, fmt:mul },
    { k:'wispSize', label:'Größe Schwaden', type:'range', min:0.3, max:3, step:0.05, def:1, fmt:mul },
    { k:'fogColor', label:'Nebelfarbe', type:'color', def:'#2a3440' },
    { k:'bg', label:'Hintergrund', type:'color', def:'#0d0d0d' },
  ]},
  { title:'Bild', rows:[
    { k:'bloom', label:'Glow', type:'range', min:0, max:3, step:0.01, def:0, fmt:mul },
    { k:'bloomRadius', label:'Glow-Radius', type:'range', min:0, max:1.5, step:0.01, def:0.5, fmt:v => v.toFixed(2) },
    { k:'bloomThreshold', label:'Glow ab Helligkeit', type:'range', min:0, max:1, step:0.01, def:0.2, fmt:pct },
    { k:'vignette', label:'Vignette', type:'range', min:0, max:1, step:0.01, def:0, fmt:pct },
    { k:'grain', label:'Filmkorn', type:'range', min:0, max:1, step:0.01, def:0, fmt:pct },
    { k:'ca', label:'Farbsäume', type:'range', min:0, max:1, step:0.01, def:0, fmt:pct },
    { k:'exposure', label:'Belichtung', type:'range', min:0.3, max:2.5, step:0.01, def:1, fmt:mul },
  ]},
  { title:'Grundriss', rows:[
    { k:'note2', type:'note', text:'Wände aus den Brandschutzplänen vom 16.03.2026, unter den zugeordneten Scans. „Ergänzt“ sind Wand- und Bodenstücke, die im Scan fehlten und aus Plan und Nachbarflächen geschlossen wurden. In der Raumliste: ohne Zeichen sicher zugeordnet, „?“ wahrscheinlich, „??“ geschätzt.' },
    { k:'plan', label:'Grundriss zeigen', type:'check', def:true },
    { k:'planOpacity', label:'Deckkraft Grundriss', type:'range', min:0.05, max:1, step:0.01, def:0.55, fmt:pct },
    { k:'planColor', label:'Linienfarbe', type:'color', def:'#d8d8d8' },
    { k:'patches', label:'Ergänzte Flächen zeigen', type:'check', def:true, on:'refresh' },
    ...FLOORS.map(f => ({ k:`fl_${f}`, label:`${FLOOR_NAME[f]} zeigen`, type:'check', def:true, on:'refresh', when:() => !!ROOMS[S.room]?.building })),
  ]},
  { title:'Kamera und Schnitt', rows:[
    { k:'orbitSpeed', label:'Orbit-Tempo', type:'range', min:0.1, max:4, step:0.05, def:1, fmt:mul },
    { k:'camEl', label:'Kamerahöhe außen', type:'range', min:5, max:85, step:1, def:10, fmt:v => `${v}°`, on:'view', live:false },
    { k:'camDist', label:'Abstand außen', type:'range', min:0.4, max:2.5, step:0.01, def:0.9, fmt:mul, on:'view', live:false },
    { k:'fovOut', label:'Brennweite außen', type:'range', min:15, max:90, step:1, def:50, fmt:v => `${v}° Bildwinkel`, on:'view', live:false },
    { k:'fovIn', label:'Brennweite innen', type:'range', min:40, max:120, step:1, def:75, fmt:v => `${v}° Bildwinkel`, on:'view', live:false },
    { k:'shake', label:'Kamera schwankt', type:'range', min:0, max:1, step:0.01, def:0, fmt:pct },
    { k:'clip', label:'Decke abschneiden', type:'range', min:0, max:0.9, step:0.01, def:0, fmt:v => v ? `obere ${pct(v)}` : 'aus' },
  ]},
];
const DEFS = Object.fromEntries(SECTIONS.flatMap(s => s.rows).filter(r => 'def' in r).map(r => [r.k, r.def]));

const PRESETS = {
  'Standard': {},
  'Mystisch': { shape:'soft', size:0.9, sizeVar:0.5, opacity:0.9, bright:1.15, sat:0.75, contrast:1.1, noiseAmp:0.012, noiseSpeed:0.4,
    fog:0.45, groundFog:0.7, wisps:0.75, wispSpeed:0.6, wispSize:1.3, fogColor:'#2b3642', bg:'#06080b',
    bloom:0.6, bloomRadius:0.8, bloomThreshold:0.15, vignette:0.75, grain:0.25, ca:0.2, shake:0.25, orbitSpeed:0.6, buildMode:'bottom', buildDur:5 },
  'ASCII': { shape:'ascii', density:30, atten:true, size:2, maxPx:18, bold:false, charset:'ramp2', glyphMode:'lum', bright:1.3, contrast:1.2,
    bg:'#050505', fogColor:'#050505', fog:0.15, vignette:0.35 },
  'Buchstaben': { shape:'ascii', density:25, atten:true, size:2.2, maxPx:20, charset:'letters', glyphMode:'random', font:'sans', bright:1.2,
    bg:'#0a0a0a', fogColor:'#0a0a0a', fog:0.2, vignette:0.3 },
  'Matrix': { shape:'ascii', density:30, atten:true, size:2, maxPx:18, charset:'matrix', glyphMode:'random', glyphRate:5, colorMode:'solid', colA:'#3dff7a', bright:0.8,
    scan:true, scanColor:'#ffffff', scanDir:'down', scanSpeed:0.12, scanAmt:0.6, bg:'#000000', fogColor:'#000000', fog:0.3, bloom:0.4, bloomThreshold:0.3, vignette:0.6, grain:0.1 },
  'Hologramm': { shape:'soft', colorMode:'solid', colA:'#59e1ff', additive:true, opacity:0.55, size:1.1, noiseAmp:0.008, scan:true, scanColor:'#ffffff', scanWidth:0.2,
    bg:'#02060a', fogColor:'#02131c', fog:0.25, bloom:1, bloomThreshold:0.05, vignette:0.5, ca:0.35 },
  'Blaupause': { colorMode:'height', colA:'#1a4fd6', colB:'#bff1ff', size:0.8, bg:'#04102a', fogColor:'#04102a', fog:0.35, clip:0.15, vignette:0.3 },
  'Wärmebild': { colorMode:'depth', colA:'#ffe066', colB:'#4b0082', bright:1.2, bloom:0.5, vignette:0.4, bg:'#07000c', fogColor:'#07000c' },
  'Staub': { shape:'soft', size:0.5, sizeVar:0.9, jitter:0.04, noiseAmp:0.03, noiseSpeed:0.5, opacity:0.85, bloom:0.35, wisps:0.35, fog:0.2, grain:0.2, rise:0.25 },
  'Zerfall': { shape:'soft', explode:0.35, noiseAmp:0.05, sizeVar:0.6, additive:true, opacity:0.8, twist:0.2, bloom:0.5, fog:0.2, vignette:0.5 },
  'Papier': { sat:0, contrast:1.4, bright:0.85, bg:'#ece9e2', fogColor:'#ece9e2', fog:0.2, size:0.8, vignette:0.2 },
};

const P = { ...DEFS };
const STORE = 'lsd-look-v1';
try { Object.assign(P, JSON.parse(localStorage.getItem(STORE) || '{}')); } catch {}
let fromLink = false;
try {
  const m = location.hash.match(/look=([\w-]+)/);
  if (m) { Object.assign(P, DEFS, JSON.parse(decodeURIComponent(escape(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')))))); fromLink = true; }
} catch {}
for (const k of Object.keys(P)) if (!(k in DEFS)) delete P[k];
P.density = Math.min(P.density, MAX_DENSITY);

/* =====================================================================
   Renderer, Szene, Nachbearbeitung
   ===================================================================== */
const $ = id => document.getElementById(id);
const canvas = $('c');
// Kantenglättung nur auf normalen Bildschirmen; auf Retina kostet sie viel und bringt wenig
const renderer = new THREE.WebGLRenderer({ canvas, antialias:(devicePixelRatio || 1) < 1.5, powerPreference:'high-performance' });
renderer.setPixelRatio(Q.mode === 'low' ? Math.max(0.5, MAX_PR * 0.6) : MAX_PR);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.localClippingEnabled = true;
const scene = new THREE.Scene();
scene.background = new THREE.Color(P.bg);
scene.fog = new THREE.FogExp2(new THREE.Color(P.fogColor), 0);
const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 12000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
const clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e6);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(new THREE.Vector2(256, 256), 0, 0.5, 0.2);
composer.addPass(bloomPass);
const outputPass = new OutputPass();
composer.addPass(outputPass);
const fxPass = new ShaderPass({
  uniforms:{ tDiffuse:{ value:null }, uSRGB:{ value:0 }, uVig:{ value:0 }, uGrain:{ value:0 }, uCA:{ value:0 }, uTime:{ value:0 }, uExposure:{ value:1 }, uAspect:{ value:1 } },
  vertexShader:`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader:`
    uniform sampler2D tDiffuse; uniform float uSRGB, uVig, uGrain, uCA, uTime, uExposure, uAspect; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    vec3 toSRGB(vec3 c){ c = max(c, 0.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
    void main(){
      vec2 d = vUv - 0.5;
      vec3 c;
      if (uCA > 0.0) { vec2 o = d * uCA * 0.012; c = vec3(texture2D(tDiffuse, vUv + o).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - o).b); }
      else c = texture2D(tDiffuse, vUv).rgb;
      if (uSRGB > 0.5) c = toSRGB(c);   // ersetzt den OutputPass, spart einen Durchgang
      c *= uExposure;
      float r = length(d * vec2(uAspect, 1.0)) / length(vec2(uAspect, 1.0) * 0.5);
      c *= mix(1.0, smoothstep(1.15, 0.25, r), uVig);
      c += (hash(vUv * 1000.0 + fract(uTime) * 100.0) - 0.5) * uGrain * 0.18;
      gl_FragColor = vec4(c, 1.0);
    }`,
});
// ASCII-Filter: Bild in Zellen zerlegen, je Zelle ein Zeichen nach Helligkeit
const asciiPass = new ShaderPass({
  uniforms:{ tDiffuse:{ value:null }, uAtlas:{ value:null }, uCount:{ value:1 }, uCell:{ value:10 }, uRes:{ value:new THREE.Vector2(1, 1) },
    uGain:{ value:1.6 }, uMode:{ value:0 }, uTint:{ value:new THREE.Color() }, uBg:{ value:new THREE.Color() }, uRandom:{ value:0 }, uRate:{ value:0 }, uTime:{ value:0 } },
  vertexShader:`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader:`
    uniform sampler2D tDiffuse, uAtlas; uniform float uCount, uCell, uGain, uMode, uRandom, uRate, uTime; uniform vec2 uRes; uniform vec3 uTint, uBg;
    varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    void main(){
      vec2 px = vUv * uRes;
      vec2 id = floor(px / uCell);
      vec2 c0 = (id + 0.5) * uCell / uRes, o = vec2(uCell * 0.25) / uRes;
      vec3 src = (texture2D(tDiffuse, c0 + o).rgb + texture2D(tDiffuse, c0 - o).rgb + texture2D(tDiffuse, c0 + vec2(o.x, -o.y)).rgb + texture2D(tDiffuse, c0 + vec2(-o.x, o.y)).rgb) * 0.25;
      float bgL = dot(uBg, vec3(0.299, 0.587, 0.114));
      float l = clamp((dot(src, vec3(0.299, 0.587, 0.114)) - bgL) * uGain, 0.0, 1.0);
      float gi;
      float vis = smoothstep(0.03, 0.12, l);
      if (uRandom > 0.5) { gi = floor(hash(id + floor(uTime * uRate * (0.5 + hash(id.yx)))) * uCount); vis = smoothstep(0.04, 0.25, l); }
      else gi = floor(min(pow(l, 0.85), 0.999) * uCount);
      if (uRate > 0.0 && uRandom < 0.5) gi = mod(gi + floor(uTime * uRate * (0.5 + hash(id))), uCount);
      vec2 f = fract(px / uCell);
      vec2 cell = vec2(mod(gi, 16.0), floor(gi / 16.0));
      float a = texture2D(uAtlas, vec2((cell.x + f.x) / 16.0, 1.0 - (cell.y + 1.0 - f.y) / 16.0)).a * vis;
      vec3 col = uMode < 0.5 ? clamp(src * (1.0 + uGain * 0.4), 0.0, 1.0) : uTint * (0.35 + 0.9 * l);
      gl_FragColor = vec4(mix(uBg, col, a), 1.0);
    }`,
});
asciiPass.enabled = false;
composer.addPass(asciiPass);
composer.addPass(fxPass);

const draco = new DRACOLoader().setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.169.0/examples/jsm/libs/draco/gltf/');
draco.preload();   // Decoder schon laden, während die Seite startet
const loader = new GLTFLoader().setDRACOLoader(draco);

/* ---------- ASCII-Zeichenatlas ---------- */
const ATLAS_COLS = 16, CELL = 64;
const atlasCanvas = document.createElement('canvas');
atlasCanvas.width = atlasCanvas.height = ATLAS_COLS * CELL;
const atlasTex = new THREE.CanvasTexture(atlasCanvas);
atlasTex.minFilter = THREE.LinearMipmapLinearFilter;
let glyphCount = 1;
function buildAtlas() {
  let chars = Array.from(P.charset === 'custom' ? (P.customText || 'ST MORITZ') : CHARSETS[P.charset]).slice(0, ATLAS_COLS * ATLAS_COLS);
  if (!chars.length) chars = ['#'];
  glyphCount = chars.length;
  const ctx = atlasCanvas.getContext('2d');
  ctx.clearRect(0, 0, atlasCanvas.width, atlasCanvas.height);
  const fam = { mono:'"SF Mono", Menlo, "Courier New", monospace', sans:'Helvetica, Arial, sans-serif', serif:'Georgia, "Times New Roman", serif' }[P.font];
  ctx.font = `${P.bold ? 700 : 400} ${CELL * 0.82}px ${fam}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff';
  chars.forEach((ch, i) => ctx.fillText(ch, (i % ATLAS_COLS + 0.5) * CELL, (Math.floor(i / ATLAS_COLS) + 0.54) * CELL));
  atlasTex.needsUpdate = true;
}

/* ---------- Point-Cloud-Shader ---------- */
const U = {
  uTime:{value:0}, uSize:{value:0.03}, uSizeVar:{value:0}, uAtten:{value:1}, uScale:{value:500}, uMaxPx:{value:6}, uShape:{value:1}, uOpacity:{value:1},
  uMode:{value:0}, uColA:{value:new THREE.Color()}, uColB:{value:new THREE.Color()}, uBright:{value:1}, uSat:{value:1}, uContrast:{value:1}, uHue:{value:0},
  uJitter:{value:0}, uNoiseAmp:{value:0}, uNoiseSpeed:{value:1}, uNoiseScale:{value:3}, uPulse:{value:0}, uExplode:{value:0}, uTwist:{value:0}, uRise:{value:0},
  uScan:{value:0}, uScanPos:{value:0}, uScanWidth:{value:0.3}, uScanAmt:{value:0.85}, uScanColor:{value:new THREE.Color()},
  uBuild:{value:1}, uBuildMode:{value:0}, uClipY:{value:1e6}, uCull:{value:1},
  uFogDensity:{value:0}, uGroundFog:{value:0}, uFogColor:{value:new THREE.Color()}, uDepthNear:{value:0}, uDepthFar:{value:10},
  uCenter:{value:new THREE.Vector3()}, uYMin:{value:0}, uYMax:{value:5}, uSpan:{value:10},
  uAtlas:{value:atlasTex}, uGlyphCount:{value:1}, uGlyphMode:{value:0}, uGlyphRate:{value:0},
};
const pcMaterial = new THREE.ShaderMaterial({
  uniforms:U, transparent:true, depthWrite:true,
  vertexShader:`
    uniform float uTime, uSize, uSizeVar, uAtten, uScale, uMaxPx, uOpacity, uMode, uBright, uSat, uContrast, uHue;
    uniform float uJitter, uNoiseAmp, uNoiseSpeed, uNoiseScale, uPulse, uExplode, uTwist, uRise;
    uniform float uScan, uScanPos, uScanWidth, uScanAmt, uBuild, uBuildMode, uClipY, uCull;
    uniform float uFogDensity, uGroundFog, uDepthNear, uDepthFar, uYMin, uYMax, uSpan, uGlyphCount, uGlyphMode, uGlyphRate;
    uniform vec3 uColA, uColB, uScanColor, uFogColor, uCenter;
    attribute vec3 aColor; attribute vec4 aRand; attribute vec3 aDir;
    varying vec3 vColor; varying float vAlpha; varying float vGlyph;
    float lum(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
    vec3 hueShift(vec3 c, float a){ const vec3 k = vec3(0.57735); float ca = cos(a); return c * ca + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - ca); }
    void main(){
      vec3 base = position;
      float r = aRand.x;
      float hN = clamp((base.y - uYMin) / max(uYMax - uYMin, 1e-4), 0.0, 1.0);
      float order = uBuildMode < 0.5 ? aRand.y : (uBuildMode < 1.5 ? hN : clamp(length(base.xz - uCenter.xz) / (uSpan * 0.5), 0.0, 1.0));
      float vis = uBuild >= 1.0 ? 1.0 : smoothstep(order, order + 0.08, uBuild * 1.08);

      vec3 p = base;
      vec3 outward = normalize(base - uCenter + vec3(1e-4));
      p += (outward * 0.7 + aDir * 0.3) * uExplode * (0.4 + r) * uSpan * 0.5;
      p += aDir * uJitter * aRand.z;
      float t = uTime * uNoiseSpeed;
      p += uNoiseAmp * vec3(sin(base.y * uNoiseScale + t + aRand.w * 6.283),
                            sin(base.z * uNoiseScale * 1.3 + t * 1.17 + aRand.z * 6.283),
                            sin(base.x * uNoiseScale * 0.9 + t * 0.83 + r * 6.283));
      if (uRise > 0.0) {                       // ein Teil der Punkte steigt langsam auf und taucht unten wieder auf
        float sel = step(1.0 - uRise * 0.6, aRand.w);
        float h = uYMax - uYMin;
        p.y = mix(p.y, uYMin + mod(p.y - uYMin + uTime * 0.25 * (0.4 + r) * h * 0.1, h), sel);
      }
      if (uTwist != 0.0) {
        float a = uTwist * (hN - 0.5) * 3.1416 * (0.75 + 0.25 * sin(uTime * 0.4));
        vec2 q = p.xz - uCenter.xz; float ca = cos(a), sa = sin(a);
        p.xz = uCenter.xz + vec2(q.x * ca - q.y * sa, q.x * sa + q.y * ca);
      }
      p += aDir * (1.0 - vis) * uSpan * 0.08;

      vec4 wp = modelMatrix * vec4(p, 1.0);
      vec4 mv = viewMatrix * wp;
      gl_Position = projectionMatrix * mv;
      float dist = -mv.z;

      vec3 c = aColor;
      if (uMode > 0.5 && uMode < 1.5) c = uColA * clamp(0.25 + 1.6 * lum(aColor), 0.0, 2.0);
      else if (uMode > 1.5 && uMode < 2.5) c = mix(uColA, uColB, hN);
      else if (uMode > 2.5 && uMode < 3.5) c = mix(uColA, uColB, clamp((dist - uDepthNear) / max(uDepthFar - uDepthNear, 1e-3), 0.0, 1.0));
      else if (uMode > 3.5) c = normal * 0.5 + 0.5;
      if (uHue != 0.0) c = max(hueShift(c, uHue), 0.0);
      c *= uBright;
      float l = lum(c);
      c = mix(vec3(l), c, uSat);
      c = max((c - 0.18) * uContrast + 0.18, 0.0);

      float band = 0.0;
      if (uScan > 0.5) band = 1.0 - smoothstep(0.0, uScanWidth, abs(base.y - uScanPos));
      c = mix(c, uScanColor * 1.5, band * uScanAmt);

      float fogF = 1.0 - exp(-pow(uFogDensity * dist, 2.0));
      fogF = max(fogF, uGroundFog * (1.0 - smoothstep(0.0, 0.45, hN)) * 0.85);
      c = mix(c, uFogColor, clamp(fogF, 0.0, 1.0));

      vColor = c;
      vAlpha = uOpacity * vis;
      float glum = lum(aColor) * uBright;
      float gi = uGlyphMode < 0.5 ? floor(clamp(pow(glum * 1.7, 0.8), 0.0, 0.999) * uGlyphCount)
               : (uGlyphMode < 1.5 ? floor(aRand.w * uGlyphCount) : floor(fract(aRand.y * 37.0) * uGlyphCount));
      if (uGlyphRate > 0.0) gi = mod(gi + floor(uTime * uGlyphRate * (0.5 + aRand.z)), uGlyphCount);
      vGlyph = gi;

      float sz = uSize * max(0.05, 1.0 + (r * 2.0 - 1.0) * uSizeVar) * (1.0 + uPulse * 0.6 * sin(uTime * 2.2 + r * 6.283)) * (1.0 + band * uScanAmt);
      gl_PointSize = uAtten > 0.5 ? sz * uScale / max(dist, 0.01) : sz;
      gl_PointSize = min(gl_PointSize, uMaxPx * (1.0 + band)) * mix(0.2, 1.0, vis);
      bool hide = vis < 0.01 || base.y > uClipY || (uCull > 0.5 && dot(normal, cameraPosition - wp.xyz) < 0.0);
      if (hide) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    }`,
  fragmentShader:`
    uniform float uShape; uniform sampler2D uAtlas;
    varying vec3 vColor; varying float vAlpha; varying float vGlyph;
    void main(){
      vec2 q = gl_PointCoord * 2.0 - 1.0; float d = dot(q, q); float a = vAlpha;
      if (uShape < 0.5) { if (d > 1.0) discard; }
      else if (uShape < 1.5) { if (d > 1.0) discard; a *= 1.0 - smoothstep(0.05, 1.0, d); }
      else if (uShape > 2.5) {
        float g = floor(vGlyph + 0.5);
        vec2 cell = vec2(mod(g, ${ATLAS_COLS}.0), floor(g / ${ATLAS_COLS}.0));
        vec2 uv = vec2((cell.x + gl_PointCoord.x) / ${ATLAS_COLS}.0, 1.0 - (cell.y + gl_PointCoord.y) / ${ATLAS_COLS}.0);
        a *= texture2D(uAtlas, uv).a;
        if (a < 0.05) discard;
      }
      gl_FragColor = vec4(vColor, a);
      #include <colorspace_fragment>
    }`,
});
const SHAPE_ID = { circle:0, soft:1, square:2, ascii:3 };
const MODE_ID = { original:0, solid:1, height:2, depth:3, normal:4 };

/* ---------- Nebelschwaden: große weiche Sprites, die langsam ziehen ---------- */
const WISPS = 140;
const wispGeo = new THREE.BufferGeometry();
{
  const pos = new Float32Array(WISPS * 3), rnd = new Float32Array(WISPS * 4);
  for (let i = 0; i < WISPS; i++) {
    pos.set([Math.random() * 2 - 1, Math.random(), Math.random() * 2 - 1], i * 3);
    rnd.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
  }
  wispGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  wispGeo.setAttribute('aRand', new THREE.BufferAttribute(rnd, 4));
}
const WU = { uTime:{value:0}, uAmt:{value:0}, uSpeed:{value:1}, uSize:{value:1}, uScale:{value:500}, uColor:{value:new THREE.Color()},
  uMin:{value:new THREE.Vector3()}, uMax:{value:new THREE.Vector3()}, uGround:{value:0}, uMaxPx:{value:1000} };
const wispMat = new THREE.ShaderMaterial({
  uniforms:WU, transparent:true, depthWrite:false,
  vertexShader:`
    uniform float uTime, uSpeed, uSize, uScale, uGround, uMaxPx; uniform vec3 uMin, uMax;
    attribute vec4 aRand; varying float vR; varying float vFade;
    void main(){
      vec3 s = uMax - uMin;
      float y = pow(position.y, 1.0 + uGround * 3.0);
      vec3 p = uMin + vec3(position.x * 0.5 + 0.5, y * 0.85 + 0.05, position.z * 0.5 + 0.5) * s;
      float t = uTime * uSpeed * 0.08;
      p.x += sin(t + aRand.x * 6.283) * s.x * 0.12;
      p.z += cos(t * 0.8 + aRand.y * 6.283) * s.z * 0.12;
      p.y += sin(t * 0.6 + aRand.z * 6.283) * s.y * 0.04;
      vec4 mv = viewMatrix * modelMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      float size = (1.2 + aRand.w * 2.0) * uSize * length(s) * 0.12;
      gl_PointSize = min(size * uScale / max(-mv.z, 0.05), uMaxPx);
      vFade = smoothstep(0.1, 1.2, -mv.z);
      vR = aRand.x;
    }`,
  fragmentShader:`
    uniform float uAmt, uTime; uniform vec3 uColor; varying float vR; varying float vFade;
    void main(){
      vec2 q = gl_PointCoord * 2.0 - 1.0; float d = length(q);
      if (d > 1.0) discard;
      float n = 0.6 + 0.4 * sin(q.x * 3.0 + vR * 20.0 + uTime * 0.2) * sin(q.y * 2.5 - vR * 13.0);
      float a = pow(1.0 - d, 2.2) * n * uAmt * 0.16 * vFade;
      gl_FragColor = vec4(uColor, a);
      #include <colorspace_fragment>
    }`,
});
const wisps = new THREE.Points(wispGeo, wispMat);
wisps.frustumCulled = false;
wisps.renderOrder = 10;
scene.add(wisps);

/* =====================================================================
   Zustand und Laden
   ===================================================================== */
const S = { room:0, view:'out', render:fromLink ? 'points' : 'mesh', finish:'clean', orbit:!reduced, tour:false };
const cache = new Map();
let cur = null, tween = null, lastInput = -Infinity, segStart = 0, loadToken = 0, rec = null;
let build = { t0:0, dur:1 };
const walk = { yaw:0, pitch:0, keys:new Set(), goal:null, drag:null, lastTap:0 };

// Auf schwachen Geräten 4096er-Texturen vor dem Hochladen halbieren: ein Viertel des Grafikspeichers
function shrinkTexture(map) {
  const img = map.image;
  if (!img || Math.max(img.width, img.height) <= TEX_MAX) return;
  const f = TEX_MAX / Math.max(img.width, img.height);
  const cv = document.createElement('canvas');
  cv.width = Math.round(img.width * f); cv.height = Math.round(img.height * f);
  const ctx = cv.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, cv.width, cv.height);
  img.close?.();
  map.image = cv;
  map.needsUpdate = true;
}
const isPatch = o => { for (let p = o; p; p = p.parent) if (/ergaenzt/.test(p.name)) return true; return false; };
function makeCleanTexture(map) {
  const img = map?.image;
  if (!img) return null;
  const f = Math.min(1, 1024 / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * f)), h = Math.max(1, Math.round(img.height * f));
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const im = ctx.getImageData(0, 0, w, h), d = im.data;
  // Entfernt Rostgrün, Patina und Moosflecken vollständig und behält nur feine skulpturale Tiefe (AO)
  for (let i = 0; i < d.length; i += 4) {
    const lum = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
    // Sanfte Kompression in hellen, gleichmäßigen Bereich (0.76 .. 1.0) für einen sauberen modernen Guss-Look
    const clean = Math.round((0.76 + 0.24 * Math.pow(THREE.MathUtils.clamp(lum * 1.18, 0, 1), 0.72)) * 255);
    d[i] = clean; d[i + 1] = clean; d[i + 2] = Math.min(255, clean + 2);
  }
  ctx.putImageData(im, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.flipY = map.flipY;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}
function addCleanHeightColors(geo) {
  const pos = geo.attributes.position;
  if (!pos) return;
  let minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const span = Math.max(1e-4, maxY - minY);
  const col = new Float32Array(pos.count * 3);
  const cBase = new THREE.Color(0x3a4047);   // Clean dunkler Architektursockel (statt Rasen/Moos)
  const cPlinth = new THREE.Color(0x7c848d); // Heller Architekturbeton am Granitsockel
  const cStatue = new THREE.Color(0xdce2e8); // Modernes satiniertes Hell-Silber/Aluminium für die Figur
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) - minY) / span;
    if (t < 0.14) tmp.copy(cBase);
    else if (t < 0.24) tmp.copy(cBase).lerp(cPlinth, (t - 0.14) / 0.10);
    else if (t < 0.37) tmp.copy(cPlinth);
    else if (t < 0.44) tmp.copy(cPlinth).lerp(cStatue, (t - 0.37) / 0.07);
    else tmp.copy(cStatue);
    col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}
function prepMesh(o) {
  if (!o.isMesh) return;
  const m = o.material, map = m.map || null, patch = isPatch(o);
  if (map) { map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); shrinkTexture(map); }
  if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
  const origMat = new THREE.MeshBasicMaterial({ map, color: map ? 0xffffff : (patch ? m.color.clone() : 0xbbbbbb), clippingPlanes:[clipPlane], side: patch ? THREE.DoubleSide : THREE.FrontSide });
  addCleanHeightColors(o.geometry);
  const cleanMap = makeCleanTexture(map);
  const cleanMat = new THREE.MeshStandardMaterial({
    map: cleanMap,
    vertexColors: true,
    roughness: 0.36,
    metalness: 0.30,
    envMapIntensity: 1.1,
    clippingPlanes: [clipPlane],
    side: THREE.DoubleSide,
  });
  o.userData.origMat = origMat;
  o.userData.cleanMat = cleanMat;
  o.material = S.finish === 'clean' ? cleanMat : origMat;
  o.userData.patch = patch;
  m.dispose();
}
function applyFinish() {
  if (!cur) return;
  cur.obj.traverse(o => {
    if (!o.isMesh || !o.userData.cleanMat) return;
    o.material = S.finish === 'clean' ? o.userData.cleanMat : o.userData.origMat;
  });
}
const loadGLB = url => new Promise((res, rej) => loader.load(url, g => res(g.scene), undefined, rej));
async function loadBuilding() {
  const grp = new THREE.Group();
  const parts = SCANS.filter(r => r.lod);
  const scenes = await Promise.all(parts.map(r => loadGLB(r.lod).catch(() => null)));
  scenes.forEach((sc, k) => { if (!sc) return; sc.userData.floor = parts[k].floor; sc.userData.room = parts[k].i; grp.add(sc); });
  return grp;
}
// Grundrisslinien in Scan-Koordinaten (Meter, glTF: x, Höhe, −y)
const planMat = new THREE.LineBasicMaterial({ color:0xd8d8d8, transparent:true, opacity:0.55, depthWrite:false, fog:true, clippingPlanes:[clipPlane] });
function makePlan(ids) {
  if (!PLAN || !ids.length) return null;
  const g = new THREE.Group();
  for (const f of PLAN.floors) {
    if (!ids.includes(f.id)) continue;
    const s = f.segs, pos = new Float32Array(s.length / 4 * 6), z = f.z + 0.015;
    for (let i = 0, j = 0; i < s.length; i += 4, j += 6) pos.set([s[i], z, -s[i+1], s[i+2], z, -s[i+3]], j);
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const ls = new THREE.LineSegments(geo, planMat); ls.userData.floor = f.id; ls.frustumCulled = false;
    g.add(ls);
  }
  return g;
}
function load(i) {
  if (cache.has(i)) return cache.get(i);
  const R = ROOMS[i];
  const p = (R.building ? loadBuilding() : loadGLB(lowMem && R.mobile ? R.mobile : R.url)).then(async obj => {
    await planReady;
    obj.traverse(prepMesh);
    let box = new THREE.Box3().setFromObject(obj);
    const size = box.getSize(new THREE.Vector3());
    obj.scale.multiplyScalar(10 / Math.max(size.x, size.y, size.z));
    box = new THREE.Box3().setFromObject(obj);
    const c = box.getCenter(new THREE.Vector3());
    obj.position.sub(new THREE.Vector3(c.x, box.min.y, c.z));
    obj.updateMatrixWorld(true);
    box = new THREE.Box3().setFromObject(obj);
    const bsize = box.getSize(new THREE.Vector3());
    const plan = makePlan(R.building ? FLOORS : R.floor ? [R.floor] : []);
    if (plan) { plan.position.copy(obj.position); plan.scale.copy(obj.scale); }
    const patches = []; obj.traverse(o => o.userData.patch && patches.push(o));
    return { i, obj, box, size:bsize, span:bsize.length(), center:box.getCenter(new THREE.Vector3()), points:null, pointsN:0, plan, patches };
  });
  cache.set(i, p);
  return p;
}
function disposePoints(r) {
  if (r.job) { r.job.cancelled = true; r.job = null; }
  if (r.points) { r.points.parent?.remove(r.points); r.points.geometry.dispose(); r.points = null; r.pointsN = 0; }
}
function disposeRoom(r) {
  r.obj.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.map?.dispose(); o.material.dispose(); } });
  r.plan?.traverse(o => o.geometry?.dispose()); r.plan?.parent?.remove(r.plan);
  disposePoints(r);
  r.sampling = null;
}
function trimCache(keep) {
  for (const [i, p] of cache) if (!keep.includes(i)) {
    cache.delete(i);
    p.then(r => { if (cur !== r) disposeRoom(r); }).catch(() => {});
  }
}

/* ---------- Punkte gleichmäßig auf der Oberfläche verteilen, Farbe aus der Textur ----------
   Die Punkte liegen in zufälliger Reihenfolge. Weniger Dichte heißt deshalb nur: weniger davon zeichnen.
   Berechnet wird in Häppchen, damit das Bild nicht einfriert, und der nächste Raum im Leerlauf vorab. */
function samplingFor(r) {
  if (r.sampling) return r.sampling;
  const items = [];
  r.obj.traverse(o => {
    if (!o.isMesh) return;
    if (o.userData.patch && !P.patches) return;
    for (let q = o; q; q = q.parent) if (q.userData.floor && P[`fl_${q.userData.floor}`] === false && ROOMS[r.i].building) return;
    const g = o.geometry, tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
    const map = o.material.map, img = map?.image;
    let data = null, w = 0, h = 0;
    if (img) {
      const f = Math.min(1, SAMPLE_MAX / Math.max(img.width, img.height));
      w = Math.max(1, Math.round(img.width * f)); h = Math.max(1, Math.round(img.height * f));
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const ctx = cv.getContext('2d', { willReadFrequently:true });
      ctx.drawImage(img, 0, 0, w, h);
      data = ctx.getImageData(0, 0, w, h).data;
    }
    items.push({ sampler:new MeshSurfaceSampler(o).build(), mw:o.matrixWorld, nm:new THREE.Matrix3().getNormalMatrix(o.matrixWorld), flipY:!!map?.flipY, data, w, h, tris, col:o.material.color.clone().multiplyScalar(o.userData.patch ? 0.85 : 1) });
  });
  const total = items.reduce((s, m) => s + m.tris, 0) || 1;
  let acc = 0;
  for (const m of items) { acc += m.tris / total; m.cum = acc; }
  if (items.length) items[items.length - 1].cum = 1;
  return (r.sampling = items);
}
const _p = new THREE.Vector3(), _n = new THREE.Vector3(), _uv = new THREE.Vector2(), _c = new THREE.Color();
function fillPoints(r, job, end) {
  const items = samplingFor(r), { N, pos, col, nor, rnd, dir } = job;
  if (!items.length) { job.k = N; job.empty = true; return; }   // alles ausgeblendet: keine Punkte
  let k = job.k, n = 0;
  while (k < N) {
    if (++n > 4096 && (n & 1023) === 0 && performance.now() > end) break;
    const x = Math.random();
    let m = items[0];
    for (const it of items) if (x <= it.cum) { m = it; break; }
    m.sampler.sample(_p, _n, undefined, _uv);
    _p.applyMatrix4(m.mw);
    _n.applyMatrix3(m.nm).normalize();
    pos[k*3] = _p.x; pos[k*3+1] = _p.y; pos[k*3+2] = _p.z;
    nor[k*3] = _n.x; nor[k*3+1] = _n.y; nor[k*3+2] = _n.z;
    if (m.data) {
      const u = _uv.x - Math.floor(_uv.x); let v = _uv.y - Math.floor(_uv.y);
      if (m.flipY) v = 1 - v;
      const o = (Math.min(m.h - 1, v * m.h | 0) * m.w + Math.min(m.w - 1, u * m.w | 0)) * 4;
      _c.setRGB(m.data[o] / 255, m.data[o+1] / 255, m.data[o+2] / 255, THREE.SRGBColorSpace);
    } else _c.copy(m.col);
    col[k*3] = _c.r; col[k*3+1] = _c.g; col[k*3+2] = _c.b;
    rnd[k*4] = Math.random(); rnd[k*4+1] = Math.random(); rnd[k*4+2] = Math.random(); rnd[k*4+3] = Math.random();
    const th = Math.random() * Math.PI * 2, z = Math.random() * 2 - 1, s = Math.sqrt(1 - z * z);
    dir[k*3] = s * Math.cos(th); dir[k*3+1] = z; dir[k*3+2] = s * Math.sin(th);
    k++;
  }
  job.k = k;
}
// vorhandene Punkte reichen, solange nicht unnötig viel Speicher brachliegt
const hasPoints = (r, N) => !!r.points && r.pointsN >= N && N >= r.pointsN / 3;
function ensurePoints(r, N, urgent) {
  if (hasPoints(r, N)) return Promise.resolve(r.points);
  if (r.job && r.job.N === N) { if (urgent) r.job.urgent = true; return r.job.promise; }
  if (r.job) r.job.cancelled = true;
  const job = { N, k:0, urgent, cancelled:false,
    pos:new Float32Array(N * 3), col:new Float32Array(N * 3), nor:new Float32Array(N * 3), rnd:new Float32Array(N * 4), dir:new Float32Array(N * 3) };
  r.job = job;
  job.promise = new Promise(res => {
    const schedule = () => (job.urgent || !window.requestIdleCallback) ? setTimeout(step, job.urgent ? 0 : 40) : requestIdleCallback(step, { timeout:1000 });
    const step = deadline => {
      if (job.cancelled) return res(null);
      const budget = job.urgent ? 32 : Math.max(3, (deadline?.timeRemaining?.() ?? 6) - 1);
      fillPoints(r, job, performance.now() + budget);
      if (job.k < N) return schedule();
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(job.pos, 3));
      geo.setAttribute('aColor', new THREE.BufferAttribute(job.col, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(job.nor, 3));
      geo.setAttribute('aRand', new THREE.BufferAttribute(job.rnd, 4));
      geo.setAttribute('aDir', new THREE.BufferAttribute(job.dir, 3));
      const old = r.points, visible = !!old?.visible && !!old.parent;
      if (old) { old.parent?.remove(old); old.geometry.dispose(); }
      r.points = new THREE.Points(geo, pcMaterial);
      r.points.frustumCulled = false;
      r.points.visible = false;
      r.points.userData.empty = !!job.empty;
      r.pointsN = N;
      if (visible) scene.add(r.points);
      r.job = null;
      res(r.points);
    };
    schedule();
  });
  return job.promise;
}
function showPoints(r) {
  const p = r.points;
  p.geometry.setDrawRange(0, p.userData.empty ? 0 : Math.min(P.density * 1000, r.pointsN));
  if (!p.parent) scene.add(p);
  p.visible = true; r.obj.visible = false;
}
function busy(on) {
  const l = $('loading');
  if (on) { l.textContent = 'Berechne Punkte …'; l.hidden = false; }
  else { l.hidden = true; l.textContent = 'Lade Modell …'; }
}
function prefetchPoints() {
  if (!cur || S.render !== 'points') return;
  const N = P.density * 1000, base = cur;
  load((base.i + 1) % ROOMS.length).then(r => { if (r !== cur && S.render === 'points' && cur === base) ensurePoints(r, N, false); }).catch(() => {});
}
// liefert true, sobald die Punkte (neu) zu sehen sind
let renderToken = 0;
function applyRender() {
  if (!cur) return Promise.resolve(false);
  const r = cur, token = ++renderToken;
  if (S.render !== 'points') { r.obj.visible = true; if (r.points) r.points.visible = false; busy(false); return Promise.resolve(false); }
  const N = P.density * 1000;
  if (hasPoints(r, N)) { showPoints(r); busy(false); prefetchPoints(); return Promise.resolve(true); }
  if (!r.points || !r.points.visible) r.obj.visible = false;   // alte Punkte bleiben stehen, bis die neuen fertig sind
  busy(true);
  return ensurePoints(r, N, true).then(p => {
    if (!p || token !== renderToken || cur !== r || S.render !== 'points') return false;
    showPoints(r); busy(false); prefetchPoints();
    return true;
  });
}
function startBuild() { if (P.buildOnLoad || arguments[0]) build = { t0:performance.now(), dur:P.buildDur * 1000 }; }

/* =====================================================================
   Kamera
   ===================================================================== */
const ship=createShip(scene,pcMaterial,renderer,() => { if (S.view === 'out') refitOutside(); });
function zepPose() {
  // Blick von der geöffneten Heckrampe des A400M hinunter auf das Denkmal
  const pos=ship.anchor('heckrampe',new THREE.Vector3());
  const aim=cur.center.clone(); aim.y+=cur.size.y*.12;
  const offset=pos.clone().sub(aim).normalize().multiplyScalar(.08);
  return {pos:pos.clone().add(offset),target:pos,fov:74,min:.08,max:.08};
}
function statuePose() {
  const c=cur.center.clone(), r=cur.span*.62, d=r/Math.tan(THREE.MathUtils.degToRad(P.fovOut/2))*1.15;
  const pos=c.clone().add(dirFrom(.35,THREE.MathUtils.degToRad(16)).multiplyScalar(d));
  return {pos,target:c,fov:P.fovOut,min:cur.span*.35,max:d*8};
}
// Größtes nutzbares Rechteck zwischen den tatsächlich sichtbaren Bedienfeldern.
const framePanels=[...document.querySelectorAll('header,.bar,#hint,#credit,#rooms,#status,.side')];
let outerFrame;
function safeArea(full){
  if(full)return {width:.96,height:.96,x:0,y:0};
  const w=innerWidth,h=innerHeight,pad=Math.min(16,w*.025,h*.025);
  const side=w<=760 && document.body.classList.contains('info-on')?Math.max(pad,42):pad;
  const blocks=framePanels.map(el=>el.getBoundingClientRect()).filter(r=>r.width&&r.height);
  const cuts=[pad,h-pad,...blocks.flatMap(r=>[r.top-pad,r.bottom+pad])]
    .filter(y=>y>=pad && y<=h-pad).sort((a,b)=>a-b);
  let best=0, area;
  for(let i=0;i<cuts.length;i++)for(let j=i+1;j<cuts.length;j++){
    const top=cuts[i],bottom=cuts[j],height=bottom-top;
    let left=side;
    const obstacles=blocks.filter(r=>r.top-pad<bottom && r.bottom+pad>top).sort((a,b)=>a.left-b.left);
    for(const obstacle of [...obstacles,{left:w-side+pad}]){
      const right=Math.min(w-side,obstacle.left-pad), width=right-left;
      if(width>0 && height>0){
        const x=(left+right)/2, y=(top+bottom)/2;
        const score=Math.min(width/1.2,height)-.015*Math.hypot(x-w/2,y-h/2);
        if(score>best){best=score;area={width:width/w,height:height/h,x:x/w-.5,y:y/h-.5};}
      }
      left=Math.max(left,obstacle.right+pad);
    }
  }
  return area || {width:.94,height:.94,x:0,y:0};
}
// Exakter Abstand zur ungünstigsten Tangente jedes Höhenrings, über alle Azimute.
function fitDistance(frame,y,el){
  const c=Math.cos(el),s=Math.sin(el), horizontal=Math.hypot(c,1/frame.kx);
  const up=s+c/frame.ky, down=s-c/frame.ky;
  const ru=Math.abs(c-s/frame.ky),rd=Math.abs(c+s/frame.ky);
  let d=0;
  for(const [height,r] of ship.rings){
    const dy=height-y;
    d=Math.max(d,dy*s+r*horizontal,dy*up+r*ru,dy*down+r*rd);
  }
  return d;
}
function outPose(aspect=camera.aspect,full=false,entry=false){
  const area=safeArea(full), tan=Math.tan(THREE.MathUtils.degToRad(P.fovOut)/2);
  const frame={...area,kx:tan*aspect*area.width,ky:tan*area.height};
  // Beim Schwanken dürfen auch die gedrehten Strahlen die vier Randebenen nicht überschreiten.
  const norm=Math.hypot(1,frame.kx,frame.ky), tight=Math.min(frame.kx,frame.ky);
  frame.shake=reduced?0:Math.min(P.shake,tight/(.12*norm*(1+tight)));
  const reserve=.06*frame.shake*norm;
  frame.kx-=reserve*(1+frame.kx); frame.ky-=reserve*(1+frame.ky);
  // Nur der Einstieg zeigt die Figur von der Breitseite unter der Hülle.
  // Manuelles Kippen, Kameraregler und Export behalten den gesamten Winkelbereich.
  const el=THREE.MathUtils.degToRad(entry?Math.min(P.camEl,52):P.camEl);
  // Gleicher Platz oben und unten, auch wenn die Bildbreite den Abstand bestimmt.
  const c=Math.cos(el),s=Math.sin(el),up=s+c/frame.ky,down=s-c/frame.ky;
  let upper=-Infinity,lower=-Infinity;
  for(const [y,r] of ship.rings){
    upper=Math.max(upper,y*up+r*Math.abs(c-s/frame.ky));
    lower=Math.max(lower,y*down+r*Math.abs(c+s/frame.ky));
  }
  const center=cur.center.clone(); center.y=(upper-lower)/(up-down);
  const min=fitDistance(frame,center.y,el),d=min*Math.max(0.65,P.camDist);
  if(!full)outerFrame={...frame,center};
  return {center,d,el,shake:frame.shake,fov:P.fovOut,pos:center.clone().add(dirFrom(.38,el).multiplyScalar(d)),target:center,min:Math.min(min*.1,10),max:d*4};
}
let shiftX=0,shiftY=0;
function shiftFrame(x=0,y=0){
  shiftX=x; shiftY=y;
  if(x||y)camera.setViewOffset(innerWidth,innerHeight,-x*innerWidth,-y*innerHeight,innerWidth,innerHeight);
  else if(camera.view?.enabled)camera.clearViewOffset();
}
const orbitOffset=new THREE.Vector3(), panOffset=new THREE.Vector3();
function keepOutsideFramed(){
  // Freies Zoomen im 1:1-Raum erlauben (vom 300-m-Überblick bis nah ans Denkmal)
  if(!outerFrame)return;
}
function inPose(box, aspect = camera.aspect) {
  const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
  const eye = new THREE.Vector3(center.x, box.min.y + Math.min(size.y * 0.5, size.y * 0.45 + 0.3), center.z);
  const fov = aspect < 1 ? Math.min(120, P.fovIn * 1.2) : P.fovIn;
  return { eye, fov, pos:eye.clone().add(new THREE.Vector3(0, 0, 0.05)), target:eye.clone(), min:0.05, max:0.05 };
}
function dirFrom(az, el) { return new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)); }
function lookDir(yaw, pitch) { return new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)); }
function currentLook() { return controls.enabled ? controls.target.clone() : camera.position.clone().add(camera.getWorldDirection(new THREE.Vector3())); }

function applyView(animate = true, entry = false) {
  if (!cur) return;
  const v = S.view;
  let to;
  if (v === 'out') { const p = outPose(camera.aspect,false,entry); to = { pos:p.pos, target:p.target, fov:p.fov, min:p.min, max:p.max }; }
  else if (v === 'statue') to = statuePose();
  else if(v==='zep') to=zepPose();
  else {
    const p = inPose(cur.box);
    if (v === 'in') to = { pos:p.pos, target:p.target, fov:p.fov, min:p.min, max:p.max };
    else {
      // Fußgänger-Augenhöhe (1,70 m) auf dem Mierendorffplatz, 14 m vor dem Denkmal mit Blick nach oben
      const m = ship.meterUnit || (cur.size.y / 3.8);
      const eye = new THREE.Vector3(cur.center.x + 2 * m, cur.box.min.y + 1.7 * m, cur.center.z + 14 * m);
      const look = new THREE.Vector3(cur.center.x, cur.box.min.y + 10 * m, cur.center.z);
      to = { pos:eye, target:look, fov:68 };
    }
  }
  const orbitView = v === 'out' || v === 'statue';
  shiftFrame(v==='out'?outerFrame.x:0,v==='out'?outerFrame.y:0);
  controls.enabled = v !== 'walk';
  canvas.classList.toggle('walk', v === 'walk');
  controls.enableZoom = controls.enablePan = orbitView;
  controls.rotateSpeed = orbitView ? 1 : -0.35;
  controls.minPolarAngle = orbitView ? 0.02 : 0.08;
  controls.maxPolarAngle = orbitView ? Math.PI * 0.495 : Math.PI - 0.06;
  controls.minDistance = 0; controls.maxDistance = Infinity;
  walk.goal = null;
  const done = () => {
    if (to.min !== undefined) { controls.minDistance = to.min; controls.maxDistance = to.max; }
    if (v === 'walk') syncWalkAngles();
    segStart = performance.now();
  };
  const from = { pos:camera.position.clone(), target:currentLook(), fov:camera.fov };
  if (!animate || reduced) { tween = { from:to, to, t0:0, dur:1, done }; stepTween(1); return; }
  tween = { from, to, t0:performance.now(), dur:1400, done };
}
function stepTween(now) {
  if (!tween) return;
  const k = Math.min(1, (now - tween.t0) / tween.dur), e = k < .5 ? 4*k*k*k : 1 - Math.pow(-2*k + 2, 3) / 2;
  if(tween.shift)shiftFrame(THREE.MathUtils.lerp(tween.shift[0],tween.shift[2],e),THREE.MathUtils.lerp(tween.shift[1],tween.shift[3],e));
  camera.position.lerpVectors(tween.from.pos, tween.to.pos, e);
  const t = new THREE.Vector3().lerpVectors(tween.from.target, tween.to.target, e);
  if (controls.enabled) controls.target.copy(t); else camera.lookAt(t);
  camera.fov = THREE.MathUtils.lerp(tween.from.fov, tween.to.fov, e); camera.updateProjectionMatrix();
  if (k === 1) { const d = tween.done; tween = null; d(); }
}
function syncWalkAngles() {
  const d = camera.getWorldDirection(new THREE.Vector3());
  walk.pitch = Math.asin(THREE.MathUtils.clamp(d.y, -1, 1));
  walk.yaw = Math.atan2(-d.x, -d.z);
}

/* =====================================================================
   Räume
   ===================================================================== */
function showRoom(r) {
  if (cur && cur !== r) { scene.remove(cur.obj); if (cur.points) scene.remove(cur.points); if (cur.plan) scene.remove(cur.plan); }
  const changed = cur !== r;
  if (changed && cur) { if (cur.job) { cur.job.cancelled = true; cur.job = null; } cur.sampling = null; }
  cur = r; if(changed) ship.place(r.box,r.obj);
  if (!r.obj.parent) scene.add(r.obj);
  if (r.plan && !r.plan.parent) scene.add(r.plan);
  return applyRender().then(shown => { if (shown && changed) startBuild(); });
}
async function go(i, view) {
  S.room = (i + ROOMS.length) % ROOMS.length;
  if (view) S.view = view;
  const token = ++loadToken;
  updateUI();
  $('loading').textContent = 'Lade Modell …'; $('loading').hidden = false;
  let r;
  try { r = await load(S.room); }
  catch { $('status').textContent = 'Modell konnte nicht geladen werden'; $('loading').hidden = true; return; }
  if (token !== loadToken || rec) return;
  $('loading').hidden = true;
  showRoom(r);
  if (S.view === 'out') { const p = outPose(camera.aspect,false,true); camera.position.copy(p.center).lerp(p.pos,1.25); controls.target.copy(p.target); }
  else { const p = inPose(r.box); camera.position.copy(S.view === 'walk' ? p.eye : p.pos); camera.lookAt(p.eye.clone().add(new THREE.Vector3(0, 0, -1))); if (controls.enabled) controls.target.copy(p.target); }
  applyView(true,true);
  const next = (S.room + 1) % ROOMS.length;
  trimCache([S.room, next, (S.room - 1 + ROOMS.length) % ROOMS.length]);
  load(next).catch(() => {});
}
function setView(v) { overlay.close(); if (v === S.view) return; S.view = v; updateUI(); applyView(true,true); }
function setRender(m) {
  if (m === S.render) return;
  S.render = m; updateUI();
  applyRender().then(shown => { if (shown && m === 'points') startBuild(); });
}

/* =====================================================================
   Oberfläche
   ===================================================================== */
const roomsNav = $('rooms');
{
  const btn = (f, label) => {
    const b = document.createElement('button');
    b.textContent = label; b.dataset.i = f.i;
    b.onclick = () => { stopTour(); go(f.i); };
    roomsNav.append(b);
  };
  const head = t => { const h = document.createElement('p'); h.className = 'floor'; h.textContent = t; roomsNav.append(h); };
  if (HAS_BUILDING) btn(ROOMS[BIDX], 'Gebäude, alle zugeordneten Räume');
  for (const f of FLOORS) {
    const list = SCANS.filter(r => r.floor === f);
    if (!list.length) continue;
    head(FLOOR_NAME[f]);
    list.forEach(r => btn(r, `${r.name}  ${r.time}${r.conf === 'wahrscheinlich' ? '  ?' : r.conf === 'geschätzt' ? '  ??' : ''}`));
  }
  const rest = SCANS.filter(r => !r.floor);
  if (rest.length) { if (HAS_BUILDING) head('Noch nicht zugeordnet'); rest.forEach(r => btn(r, `${r.name}  ${r.time}`)); }
}
const HINTS = coarse ? {
  out:'Wischen: drehen · Zwei Finger: zoomen',
  statue:'Wischen: drehen · Zwei Finger: zoomen',
  in:'Wischen: umsehen',
  zep:'Wischen: aus der Heckrampe umsehen', walk:'Wischen: umsehen · Doppeltippen: dorthin gehen',
} : {
  out:'Ziehen: drehen · Scrollen: zoomen · Rechtsklick: verschieben',
  statue:'Ziehen: drehen · Scrollen: zoomen · Rechtsklick: verschieben',
  in:'Ziehen: umsehen · Scrollen: Brennweite',
  zep:'Ziehen: aus der Heckrampe umsehen', walk:'Ziehen: umsehen · W A S D oder Pfeile: gehen · Q/E: Höhe · Scrollen: vor und zurück',
};
function updateUI() {
  roomsNav.querySelectorAll('button').forEach(b => { const on = +b.dataset.i === S.room; b.classList.toggle('active', on); b.setAttribute('aria-current', on ? 'true' : 'false'); });
  document.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === S.view));
  document.querySelectorAll('[data-alt]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.alt === ship.altitude));
  document.querySelectorAll('[data-finish]').forEach(b => b.setAttribute('aria-pressed', b.dataset.finish === S.finish));
  document.querySelectorAll('[data-render]').forEach(b => b.setAttribute('aria-pressed', b.dataset.render === S.render));
  $('bOrbit').setAttribute('aria-pressed', S.orbit);
  $('bTour').setAttribute('aria-pressed', S.tour);
  $('status').textContent = `${roomLabel(ROOMS[S.room])} · ${VIEW_LABEL[S.view]} · A400M ${ship.altitude} m${S.render === 'points' ? (P.shape === 'ascii' ? ' · Buchstaben' : ' · Point Cloud') : ''}${P.asciiFilter ? ' · ASCII-Raster' : ''}${S.tour ? ' · Rundgang' : ''}`;
  $('hint').textContent = HINTS[S.view];
  { const c = ROOMS[S.room].credit, el = $('credit');
    el.hidden = !c;
    if (c && el.dataset.id !== ROOMS[S.room].name) {
      el.dataset.id = ROOMS[S.room].name;
      el.innerHTML = '';
      const a = (href, t) => { const x = document.createElement('a'); x.href = href; x.target = '_blank'; x.rel = 'noopener'; x.textContent = t; return x; };
      el.append(`„${c.title}“ von ${c.artist} · 3D-Modell: ${c.author}, `, a(c.source, 'Zenodo'), ' · ', a(c.licenseUrl, c.license), ` · ${c.changes}`);
    } }
  $('exRoomLabel').textContent = ROOMS[S.room].building ? 'Gebäude' : 'Luftschifferdenkmal';
  syncPanel?.();
}
document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => { stopTour(); setView(b.dataset.view); });
function setAltitude(meters) {
  overlay.close();
  ship.setAltitude(meters);
  updateUI();
  if (S.view === 'out' || S.view === 'zep') applyView(true, true);
}
document.querySelectorAll('[data-alt]').forEach(b => b.onclick = () => { stopTour(); setAltitude(+b.dataset.alt); });
document.querySelectorAll('[data-finish]').forEach(b => b.onclick = () => {
  if (S.finish === b.dataset.finish) return;
  S.finish = b.dataset.finish;
  applyFinish();
  updateUI();
});
document.querySelectorAll('[data-render]').forEach(b => b.onclick = () => setRender(b.dataset.render));
$('bOrbit').onclick = () => { S.orbit = !S.orbit; if (!S.orbit) stopTour(); else lastInput = -Infinity; updateUI(); };
$('bTour').onclick = () => S.tour ? stopTour() : startTour();

let toastTimer = 0;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, 2600); }

/* ---------- Seitenpanels: Einstellungen und Export, immer nur eins offen ---------- */
const sides = { look:$('look'), export:$('export') };
function openSide(name) {
  if(name && overlay.enabled) overlay.set(false);
  for (const [n, el] of Object.entries(sides)) el.hidden = n !== name;
  $('bLook').setAttribute('aria-expanded', name === 'look');
  $('bVideo').setAttribute('aria-expanded', name === 'export');
  document.body.classList.toggle('side-open', !!name);
  if (name === 'export') { exForm.render.value = S.render; updateExInfo(); }
}
function closeSides() { if (rec) return; openSide(null); }
$('bLook').onclick = () => { if (!sides.look.hidden) return closeSides(); openSide('look'); if (S.render !== 'points') setRender('points'); };
$('lookClose').onclick = closeSides;
$('bVideo').onclick = () => sides.export.hidden ? openSide('export') : closeSides();
$('exClose').onclick = closeSides;

/* ---------- Einstellungs-Regler aus der Liste erzeugen ---------- */
const controlsByKey = {};
const rowsEl = $('lookRows');
SECTIONS.forEach(sec => {
  const det = document.createElement('details');
  det.open = !!sec.open;
  det.hidden = sec.title === 'Grundriss';   // kein Grundriss bei diesem Modell
  det.innerHTML = `<summary>${sec.title}</summary>`;
  const box = document.createElement('div'); box.className = 'rows';
  for (const it of sec.rows) {
    const id = `p-${it.k}`;
    const row = document.createElement(it.type === 'check' ? 'label' : 'div');
    row.className = 'row' + (it.type === 'check' ? ' check' : '');
    if (it.type === 'range') {
      row.innerHTML = `<label for="${id}">${it.label}</label><output for="${id}"></output><input type="range" id="${id}" min="${it.min}" max="${it.max}" step="${it.step}">`;
      const inp = row.querySelector('input');
      inp.addEventListener('input', () => { P[it.k] = +inp.value; row.querySelector('output').textContent = it.fmt(P[it.k]); if (it.live !== false) changed(it); });
      inp.addEventListener('change', () => { P[it.k] = +inp.value; changed(it, true); });
    } else if (it.type === 'check') {
      row.innerHTML = `<input type="checkbox" id="${id}"><span>${it.label}</span>`;
      row.querySelector('input').addEventListener('change', e => { P[it.k] = e.target.checked; changed(it, true); });
    } else if (it.type === 'select') {
      row.innerHTML = `<label for="${id}">${it.label}</label><select id="${id}">${it.options.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>`;
      row.querySelector('select').addEventListener('change', e => { P[it.k] = e.target.value; changed(it, true); });
    } else if (it.type === 'color') {
      row.innerHTML = `<label for="${id}">${it.label}</label><input type="color" id="${id}">`;
      row.querySelector('input').addEventListener('input', e => { P[it.k] = e.target.value; changed(it); });
      row.querySelector('input').addEventListener('change', () => changed(it, true));
    } else if (it.type === 'text') {
      row.innerHTML = `<label for="${id}">${it.label}</label><input type="text" id="${id}" maxlength="256">`;
      row.querySelector('input').addEventListener('input', e => { P[it.k] = e.target.value; changed(it, true); });
    } else if (it.type === 'button') {
      row.innerHTML = `<button type="button">${it.label}</button>`;
      row.querySelector('button').onclick = () => { if (S.render !== 'points') setRender('points'); startBuild(true); };
    } else if (it.type === 'note') {
      row.innerHTML = `<span class="hint-text">${it.text}</span>`;
    }
    controlsByKey[it.k] = { it, row };
    box.append(row);
  }
  det.append(box);
  rowsEl.append(det);
});
{
  const det = document.createElement('details');
  det.innerHTML = `<summary>Leistung</summary><div class="rows">
    <div class="row"><label for="p-quality">Qualität</label><select id="p-quality">
      <option value="auto">Automatisch</option><option value="high">Immer volle Auflösung</option><option value="low">Sparsam</option></select>
      <span class="hint-text">Automatisch senkt die Auflösung, sobald es ruckelt, und hebt sie wieder an, wenn Luft ist. Gilt nur für dieses Gerät, nicht für den Link und nicht für den Video-Export.</span>
      <span class="hint-text" id="perfNote"></span></div></div>`;
  const sel = det.querySelector('select');
  sel.value = Q.mode;
  sel.onchange = () => { Q.mode = sel.value; Q.level = 0; Q.lastChange = performance.now(); try { localStorage.setItem(QSTORE, Q.mode); } catch {} resize(); updatePerfNote(); };
  det.addEventListener('toggle', updatePerfNote);
  rowsEl.append(det);
}
function syncPanel() {
  for (const { it, row } of Object.values(controlsByKey)) {
    const inp = row.querySelector('input, select');
    if (it.type === 'range') { inp.value = P[it.k]; row.querySelector('output').textContent = it.fmt(P[it.k]); }
    else if (it.type === 'check') inp.checked = !!P[it.k];
    else if (it.type === 'select' || it.type === 'color' || it.type === 'text') { if (inp !== document.activeElement) inp.value = P[it.k]; }
    if (it.when) row.hidden = !it.when();
  }
  document.querySelectorAll('#presets button').forEach(b => b.setAttribute('aria-pressed', b.dataset.preset === activePreset));
}
let activePreset = null, saveTimer = 0, prevDensity = P.density;
function changed(it, commit) {
  activePreset = null;
  if (it.on === 'atlas') buildAtlas();
  if (it.on === 'view' && commit && !rec) applyView(true);
  if (it.k === 'shake') refitOutside();
  if (it.on === 'rebuild' && commit && P.density !== prevDensity) rebuildPoints();
  if (it.on === 'refresh') refreshPoints();
  if (commit || it.type !== 'range') syncPanel();
  if (it.k === 'shape' || it.k === 'asciiFilter') updateUI();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { localStorage.setItem(STORE, JSON.stringify(P)); } catch {} }, 300);
}
// sichtbare Teile haben sich geändert: Punkte des aktuellen Raums neu abtasten
function refreshPoints() {
  if (!cur) return;
  cur.sampling = null;
  if (S.render === 'points') { disposePoints(cur); applyRender(); }
}
function rebuildPoints() {
  prevDensity = P.density;
  const N = P.density * 1000;
  for (const p of cache.values()) p.then(r => { if (r !== cur && !hasPoints(r, N)) disposePoints(r); }).catch(() => {});
  if (cur && S.render === 'points') applyRender();
}
function applyAll(values) {
  const oldDensity = P.density;
  Object.assign(P, DEFS, values);
  P.density = Math.min(P.density, MAX_DENSITY);
  buildAtlas();
  syncPanel(); updateUI();
  if (P.density !== oldDensity) rebuildPoints();
  if (!rec) applyView(true);
  if (S.render !== 'points') setRender('points'); else startBuild();
  try { localStorage.setItem(STORE, JSON.stringify(P)); } catch {}
}
const presetsEl = $('presets');
Object.keys(PRESETS).forEach(name => {
  const b = document.createElement('button'); b.type = 'button'; b.textContent = name; b.dataset.preset = name;
  b.onclick = () => { applyAll(PRESETS[name]); activePreset = name; syncPanel(); };
  presetsEl.append(b);
});
$('lookReset').onclick = () => { applyAll({}); activePreset = 'Standard'; syncPanel(); };
$('lookRandom').onclick = () => {
  const R = (a, b) => a + Math.random() * (b - a), pick = a => a[Math.random() * a.length | 0], maybe = (p, v) => Math.random() < p ? v : 0;
  const hsl = (l = R(.45, .65)) => '#' + new THREE.Color().setHSL(Math.random(), R(.5, 1), l).getHexString();
  const shape = pick(['circle', 'soft', 'soft', 'square', 'ascii']);
  const dark = hsl(R(.02, .07));
  applyAll({
    density:shape === 'ascii' ? 30 : P.density, shape,
    size:shape === 'ascii' ? R(1.6, 2.6) : R(.4, 2), maxPx:shape === 'ascii' ? 18 : R(4, 12) | 0, sizeVar:R(0, .8),
    charset:pick(['ramp', 'ramp2', 'letters', 'binary', 'blocks', 'matrix', 'hex']), glyphMode:pick(['lum', 'random']), glyphRate:maybe(.4, R(1, 10)),
    opacity:R(.55, 1), additive:Math.random() < .35,
    colorMode:pick(['original', 'original', 'solid', 'height', 'depth', 'normal']), colA:hsl(), colB:hsl(),
    bright:R(.9, 1.5), sat:R(.3, 1.6), contrast:R(.9, 1.5), hue:maybe(.3, R(-90, 90) | 0),
    jitter:maybe(.4, R(0, .06)), noiseAmp:maybe(.5, R(0, .05)), noiseSpeed:R(.3, 2), noiseScale:R(1, 6), pulse:maybe(.3, R(0, .6)),
    explode:maybe(.2, R(0, .3)), twist:maybe(.2, R(-.4, .4)), rise:maybe(.25, R(0, .5)),
    scan:Math.random() < .35, scanColor:hsl(.8), scanDir:pick(['up', 'down', 'ping']),
    fog:R(0, .5), groundFog:maybe(.6, R(.2, .9)), wisps:maybe(.6, R(.2, .9)), fogColor:hsl(R(.12, .25)), bg:dark,
    bloom:maybe(.6, R(.2, 1.2)), bloomRadius:R(.3, 1), vignette:R(0, .8), grain:maybe(.5, R(0, .4)), ca:maybe(.3, R(0, .5)),
    shake:maybe(.3, R(0, .4)),
  });
};
function lookLink() {
  const diff = Object.fromEntries(Object.entries(P).filter(([k, v]) => DEFS[k] !== v));
  const code = btoa(unescape(encodeURIComponent(JSON.stringify(diff)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${location.origin}${location.pathname}#look=${code}`;
}
$('lookLink').onclick = async () => {
  const url = lookLink();
  history.replaceState(null, '', url);
  try { await navigator.clipboard.writeText(url); toast('Link mit diesen Einstellungen kopiert'); }
  catch { toast('Link steht jetzt in der Adresszeile'); }
};

/* ---------- Rundgang ---------- */
const rev = () => 60 / (SPEED * P.orbitSpeed);
function startTour() { S.tour = true; S.orbit = true; lastInput = -Infinity; go(S.room, 'out'); }
function stopTour() { if (!S.tour) return; S.tour = false; updateUI(); }
function tourTick(now) {
  if (!S.tour || tween || !cur || S.view === 'walk' || now - segStart < rev() * 1000) return;
  setView(S.view==='out'?'zep':'out');
}

/* =====================================================================
   Eingaben
   ===================================================================== */
const touch = () => { lastInput = performance.now(); };
controls.addEventListener('start', () => { touch(); stopTour(); });
controls.addEventListener('end', touch);
canvas.addEventListener('wheel', e => {
  if (rec || overlay.opened) return;
  touch(); stopTour();
  if (S.view === 'in' && !tween) { e.preventDefault(); camera.fov = THREE.MathUtils.clamp(camera.fov + e.deltaY * 0.04, 30, 120); camera.updateProjectionMatrix(); }
  if (S.view === 'walk' && !tween) { e.preventDefault(); walk.goal = null; camera.position.add(forward().multiplyScalar(-e.deltaY * 0.012 * (ship.meterUnit || 1))); }
}, { passive:false });
function forward() { return new THREE.Vector3(-Math.sin(walk.yaw), 0, -Math.cos(walk.yaw)); }
function right() { return new THREE.Vector3(Math.cos(walk.yaw), 0, -Math.sin(walk.yaw)); }
canvas.addEventListener('pointerdown', e => {
  if (S.view !== 'walk' || rec || overlay.opened) return;
  touch(); stopTour();
  canvas.setPointerCapture(e.pointerId);
  walk.drag = { x:e.clientX, y:e.clientY, sx:e.clientX, sy:e.clientY };
});
canvas.addEventListener('pointermove', e => {
  if (!walk.drag || S.view !== 'walk' || tween) return;
  touch();
  const k = coarse ? 0.006 : 0.004;
  walk.yaw += (e.clientX - walk.drag.x) * k;
  walk.pitch = THREE.MathUtils.clamp(walk.pitch + (e.clientY - walk.drag.y) * k, -1.3, 1.3);
  walk.drag.x = e.clientX; walk.drag.y = e.clientY;
});
canvas.addEventListener('pointerup', e => {
  if (!walk.drag) return;
  const moved = Math.hypot(e.clientX - walk.drag.sx, e.clientY - walk.drag.sy);
  walk.drag = null;
  if (moved > 8) return;
  const now = performance.now();
  if (now - walk.lastTap < 350) { walk.lastTap = 0; walkTo(e); } else walk.lastTap = now;
});
const ray = new THREE.Raycaster();
function walkTo(e) {
  if (!cur) return;
  const rect = canvas.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2((e.clientX - rect.left) / rect.width * 2 - 1, -(e.clientY - rect.top) / rect.height * 2 + 1), camera);
  const hit = ray.intersectObject(cur.obj, true)[0];
  if (!hit) return;
  const flat = hit.point.clone().sub(camera.position); flat.y = 0;
  const len = flat.length();
  if (len < 0.05) return;
  walk.goal = camera.position.clone().add(flat.multiplyScalar(Math.max(0, len - 0.5) / len));
}
addEventListener('keydown', e => {
  if (e.key === 'Escape') { if(overlay.opened)overlay.close(); else if(overlay.enabled){overlay.set(false); $('bInfo').focus();} else closeSides(); return; }
  if (rec || overlay.opened || (e.target instanceof Element && e.target.closest('input, select, .side'))) return;
  const k = e.key.toLowerCase();
  if (S.view === 'walk' && ['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright','q','e'].includes(k)) {
    e.preventDefault(); walk.keys.add(k); walk.goal = null; touch(); stopTour(); return;
  }
  if (false) {}
  else if (k === 'p') setRender(S.render === 'points' ? 'mesh' : 'points');
  else if (k === ' ' && (e.target === document.body || e.target === canvas)) { e.preventDefault(); $('bOrbit').click(); }
});
addEventListener('keyup', e => walk.keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => walk.keys.clear());

function walkStep(dt, idle) {
  if (S.view !== 'walk' || tween || !cur) return;
  const K = walk.keys, v = new THREE.Vector3();
  if (K.has('w') || K.has('arrowup')) v.add(forward());
  if (K.has('s') || K.has('arrowdown')) v.sub(forward());
  if (K.has('d')) v.add(right());
  if (K.has('a')) v.sub(right());
  if (K.has('arrowleft')) walk.yaw += 1.6 * dt;
  if (K.has('arrowright')) walk.yaw -= 1.6 * dt;
  if (K.has('e')) v.y += 1;
  if (K.has('q')) v.y -= 1;
  if (K.size) touch();
  if (v.lengthSq()) camera.position.addScaledVector(v.normalize(), 4.5 * (ship.meterUnit || 1) * dt);
  if (walk.goal) {
    camera.position.lerp(walk.goal, 1 - Math.exp(-4 * dt));
    if (camera.position.distanceTo(walk.goal) < 0.02) walk.goal = null;
    touch();
  }
  if (idle) walk.yaw += 0.12 * P.orbitSpeed * dt;
  camera.lookAt(camera.position.clone().add(lookDir(walk.yaw, walk.pitch)));
}

/* =====================================================================
   Video-Export
   ===================================================================== */
const exForm = $('exForm');
if (!HAS_BUILDING) $('exBuilding').hidden = true;
$('exAgain').onclick = () => { $('exDone').hidden = true; exForm.hidden = false; updateExInfo(); };
exForm.addEventListener('change', updateExInfo);
function exOptions() {
  const f = exForm, [w, h] = f.fmt.value.split('x').map(Number);
  const views = ['out', 'in','zep'].filter(v => f[v].checked);
  const rooms = f.rooms.value === 'all' ? SCANS.map(r => r.i) : f.rooms.value === 'building' ? [BIDX] : [S.room];
  return { w, h, views, rooms, dur:+f.dur.value, render:f.render.value };
}
const fmtTime = s => `${Math.floor(s / 60)}:${pad(Math.round(s % 60))}`;
function updateExInfo() {
  const o = exOptions(), n = o.views.length * o.rooms.length;
  $('exStart').disabled = !n;
  $('exInfo').textContent = n ? `${n} ${n === 1 ? 'Umdrehung' : 'Umdrehungen'}, Länge ${fmtTime(n * o.dur)} Minuten. Die Aufnahme dauert genauso lange. Alle Einstellungen werden übernommen.` : 'Bitte Außen wählen.';
}
function pickMime() {
  return ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm']
    .find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t));
}
exForm.addEventListener('submit', e => { e.preventDefault(); startExport(exOptions()); });
$('exCancel').onclick = () => { if (rec) { rec.cancelled = true; rec.recorder.stop(); } };

function setOutputSize(w, h, pr) {
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h, false);
  composer.setPixelRatio(pr);
  composer.setSize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
function startExport(o) {
  const mime = pickMime();
  if (!mime) { $('exInfo').textContent = 'Dieser Browser kann keine Videos aufnehmen. Bitte Chrome, Edge oder Safari verwenden.'; return; }
  overlay.set(false); stopTour();
  const segments = o.rooms.flatMap(r => o.views.map(v => ({ room:r, view:v })));
  const back = { room:S.room, view:S.view, render:S.render };
  shiftFrame();
  setOutputSize(o.w, o.h, 1);
  controls.enabled = false; tween = null;
  const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType:mime, videoBitsPerSecond:12e6 });
  const chunks = [];
  recorder.ondataavailable = ev => ev.data.size && chunks.push(ev.data);
  rec = { o, segments, idx:-1, seg:null, loading:true, recorder, back, mime, cancelled:false };
  recorder.onstop = () => finishExport(chunks);
  recorder.start(1000); recorder.pause();
  exForm.hidden = true; $('exRun').hidden = false; $('exDone').hidden = true;
  document.querySelectorAll('.bar button, nav.rooms button').forEach(b => b.disabled = true);
  nextSegment();
}
async function nextSegment() {
  const R = rec; if (!R || R.cancelled) return;
  R.loading = true;
  if (R.recorder.state === 'recording') R.recorder.pause();
  R.idx++;
  if (R.idx >= R.segments.length) { R.recorder.stop(); return; }
  const s = R.segments[R.idx];
  $('exProg').textContent = `${ROOMS[s.room].name} · ${VIEW_LABEL[s.view]} · Abschnitt ${R.idx + 1} von ${R.segments.length}`;
  const r = await load(s.room);
  if (rec !== R || R.cancelled) return;
  const newRoom = cur !== r;
  S.room = s.room; S.render = R.o.render; updateUI();
  await showRoom(r);
  if (rec !== R || R.cancelled) return;
  $('status').textContent = `${ROOMS[s.room].name} · ${VIEW_LABEL[s.view]} · Aufnahme`;
  const aspect = R.o.w / R.o.h;
  R.seg = { ...s, out:outPose(aspect, true), in:inPose(r.box, aspect),zep:zepPose() };
  load((s.room + 1) % ROOMS.length).catch(() => {});
  if (S.render === 'points' && (newRoom || R.idx === 0)) startBuild();
  recPose(0); renderFrame(performance.now());
  R.segStart = performance.now(); R.loading = false;
  R.recorder.resume();
}
function recPose(t) {
  const s = rec.seg, a = Math.PI / 4 + t * Math.PI * 2;
  if (s.view === 'out') {
    camera.fov = s.out.fov;
    camera.position.copy(s.out.center).add(dirFrom(a, s.out.el).multiplyScalar(s.out.d));
    camera.lookAt(s.out.center);
  } else if(s.view==='zep'){
    camera.fov=s.zep.fov; camera.position.copy(s.zep.target);
    camera.lookAt(cur.center.x+Math.sin(a)*1.5,cur.center.y,cur.center.z+Math.cos(a)*1.5);
  } else {
    camera.fov = s.in.fov;
    camera.position.copy(s.in.eye);
    camera.lookAt(s.in.eye.clone().add(new THREE.Vector3(-Math.sin(a), -0.08, -Math.cos(a))));
  }
  camera.updateProjectionMatrix();
}
function finishExport(chunks) {
  const R = rec; rec = null;
  document.querySelectorAll('.bar button, nav.rooms button').forEach(b => b.disabled = false);
  $('exRun').hidden = true;
  resize();
  S.render = R.back.render; S.view = R.back.view; controls.enabled = S.view !== 'walk';
  lastInput = -Infinity;
  go(R.back.room);
  if (R.cancelled) { exForm.hidden = false; updateExInfo(); return; }
  const blob = new Blob(chunks, { type:R.mime.split(';')[0] });
  const ext = R.mime.includes('mp4') ? 'mp4' : 'webm';
  const scope = 'modell';
  const look = R.o.render === 'points' ? (activePreset && activePreset !== 'Standard' ? `-${activePreset.toLowerCase().replace(/ä/g, 'ae')}` : (P.shape === 'ascii' ? '-ascii' : '-pointcloud')) : '';
  const link = $('exLink');
  if (link.href.startsWith('blob:')) URL.revokeObjectURL(link.href);
  link.href = URL.createObjectURL(blob);
  link.download = `luftschifferdenkmal-a400m-${ship.altitude}m-${scope}-${R.o.views.map(v => v === 'out' ? 'gesamt' : v==='zep'?'heckrampe':'innen').join('-')}${look}-${R.o.w}x${R.o.h}.${ext}`;
  $('exDoneInfo').textContent = `Fertig: ${fmtTime(R.segments.length * R.o.dur)} Minuten, ${(blob.size / 1e6).toFixed(1)} MB, ${ext.toUpperCase()}.`;
  $('exDone').hidden = false;
  link.focus();
}

/* =====================================================================
   Pro Bild: Einstellungen in Uniforms übertragen, rendern
   ===================================================================== */
const tmpQ = new THREE.Quaternion(), shakeQ = new THREE.Quaternion(), shakeE = new THREE.Euler();
let useComposer = true;
function updateUniforms(now) {
  const t = now / 1000, view = rec ? rec.seg?.view : S.view;
  const pr = renderer.getPixelRatio();
  const dbH = renderer.domElement.height;
  const box = cur?.box;
  U.uTime.value = t;
  U.uAtten.value = P.atten ? 1 : 0;
  const glyphBoost = P.shape === 'ascii' ? 4 : 1;   // Buchstaben brauchen mehr Fläche als Punkte
  U.uSize.value = P.atten ? (view === 'out' ? 0.03 : 0.012) * P.size * glyphBoost : 2.5 * P.size * pr * (glyphBoost > 1 ? 2 : 1);
  U.uScale.value = dbH / 2;
  U.uMaxPx.value = P.maxPx * pr * (dbH / pr > 1400 ? 1.4 : 1);
  U.uSizeVar.value = P.sizeVar;
  U.uShape.value = SHAPE_ID[P.shape];
  U.uOpacity.value = P.opacity;
  U.uMode.value = MODE_ID[P.colorMode];
  U.uColA.value.set(P.colA); U.uColB.value.set(P.colB);
  U.uBright.value = P.bright; U.uSat.value = P.sat; U.uContrast.value = P.contrast; U.uHue.value = THREE.MathUtils.degToRad(P.hue);
  U.uJitter.value = P.jitter; U.uNoiseAmp.value = P.noiseAmp; U.uNoiseSpeed.value = P.noiseSpeed; U.uNoiseScale.value = P.noiseScale;
  U.uPulse.value = P.pulse; U.uExplode.value = P.explode; U.uTwist.value = P.twist; U.uRise.value = P.rise;
  U.uCull.value = P.cull ? 1 : 0;
  U.uGlyphCount.value = glyphCount; U.uGlyphMode.value = { lum:0, random:1, seq:2 }[P.glyphMode]; U.uGlyphRate.value = P.glyphRate;
  const fogDensity = P.fog * 0.16;
  U.uFogDensity.value = fogDensity; U.uGroundFog.value = P.groundFog; U.uFogColor.value.set(P.fogColor);
  U.uBuild.value = Math.min(1, (now - build.t0) / build.dur);
  U.uBuildMode.value = { random:0, bottom:1, center:2 }[P.buildMode];
  if (box) {
    const yMin = box.min.y, yMax = box.max.y, h = yMax - yMin;
    U.uYMin.value = yMin; U.uYMax.value = yMax;
    U.uCenter.value.copy(cur.center);
    U.uSpan.value = cur.span;
    const clipY = P.clip > 0 ? yMax - P.clip * h : 1e6;
    U.uClipY.value = clipY; clipPlane.constant = clipY;
    const dc = camera.position.distanceTo(U.uCenter.value);
    U.uDepthNear.value = Math.max(0, dc - U.uSpan.value * 0.5); U.uDepthFar.value = dc + U.uSpan.value * 0.5;
    // Scanlinie
    const w = P.scanWidth, ph = (t * P.scanSpeed) % 1;
    let k = P.scanDir === 'ping' ? 1 - Math.abs(ph * 2 - 1) : ph;
    if (P.scanDir === 'down') k = 1 - k;
    U.uScan.value = P.scan ? 1 : 0; U.uScanPos.value = yMin - w + k * (h + 2 * w); U.uScanWidth.value = w; U.uScanAmt.value = P.scanAmt; U.uScanColor.value.set(P.scanColor);
    // Nebelschwaden
    WU.uMin.value.copy(box.min).addScaledVector(cur.size, -0.15);
    WU.uMax.value.copy(box.max).addScaledVector(cur.size, 0.15);
  }
  WU.uTime.value = t; WU.uAmt.value = P.wisps; WU.uSpeed.value = P.wispSpeed; WU.uSize.value = P.wispSize;
  WU.uScale.value = dbH / 2; WU.uColor.value.set(P.fogColor); WU.uGround.value = P.groundFog; WU.uMaxPx.value = dbH * 0.7;
  wisps.visible = P.wisps > 0.001 && !!box;
  wispGeo.setDrawRange(0, !rec && (Q.mode === 'low' || Q.level >= 3) ? WISPS / 2 : WISPS);
  // Szene, Nebel, Bild
  scene.background.set(P.bg);
  scene.fog.color.set(P.fogColor); scene.fog.density = fogDensity;
  const transparentish = P.additive || P.opacity < 0.99 || P.shape === 'soft';
  pcMaterial.blending = P.additive ? THREE.AdditiveBlending : THREE.NormalBlending;
  pcMaterial.depthWrite = !transparentish;
  const bloomOn = P.bloom > 0.001, asciiOn = !!P.asciiFilter;
  const fxOn = P.vignette > 0.001 || P.grain > 0.001 || P.ca > 0.001 || Math.abs(P.exposure - 1) > 0.001;
  useComposer = bloomOn || asciiOn || fxOn;          // ohne Effekte direkt zeichnen, ohne Zwischenbilder
  outputPass.enabled = asciiOn || !fxOn;
  fxPass.enabled = fxOn;
  fxPass.uniforms.uSRGB.value = asciiOn ? 0 : 1;
  bloomPass.enabled = bloomOn;
  bloomPass.strength = P.bloom; bloomPass.radius = P.bloomRadius; bloomPass.threshold = P.bloomThreshold;
  fxPass.uniforms.uVig.value = P.vignette; fxPass.uniforms.uGrain.value = P.grain; fxPass.uniforms.uCA.value = P.ca;
  fxPass.uniforms.uTime.value = t; fxPass.uniforms.uExposure.value = P.exposure;
  fxPass.uniforms.uAspect.value = camera.aspect;
  const A = asciiPass.uniforms;
  asciiPass.enabled = P.asciiFilter;
  A.uAtlas.value = atlasTex; A.uCount.value = glyphCount; A.uCell.value = P.asciiCell * pr;
  A.uRes.value.set(renderer.domElement.width, renderer.domElement.height);
  A.uGain.value = P.asciiGain; A.uMode.value = P.asciiColorMode === 'solid' ? 1 : 0;
  A.uTint.value.set(P.asciiTint).convertLinearToSRGB(); A.uBg.value.set(P.bg).convertLinearToSRGB();
  A.uRandom.value = P.glyphMode === 'random' ? 1 : 0; A.uRate.value = P.glyphRate; A.uTime.value = t;
}
function syncLayers() {
  if (!cur) return;
  planMat.opacity = P.planOpacity; planMat.color.set(P.planColor);
  const flOn = f => P[`fl_${f}`] !== false;
  if (cur.plan) { cur.plan.visible = P.plan; cur.plan.children.forEach(c => c.visible = !ROOMS[cur.i].building || flOn(c.userData.floor)); }
  for (const m of cur.patches) m.visible = P.patches;
  if (ROOMS[cur.i].building) cur.obj.children.forEach(c => c.visible = flOn(c.userData.floor));
}
function renderFrame(now) {
  ship.tick(now,reduced,S.render==="points");
  updateUniforms(now);
  syncLayers();
  // leichtes Handkamera-Schwanken nur für das Bild, ohne die Steuerung zu stören
  const exterior=rec?(rec.seg?.view==='out'?rec.seg.out:null):(S.view==='out'&&!overlay.opened?outerFrame:null);
  const s = reduced?0:(exterior?.shake??P.shake);
  if (s > 0) {
    const t = now / 1000;
    tmpQ.copy(camera.quaternion);
    shakeE.set((Math.sin(t * 0.9) + Math.sin(t * 2.3) * 0.4) * 0.012 * s, (Math.sin(t * 0.7 + 1) + Math.sin(t * 1.9) * 0.4) * 0.016 * s, Math.sin(t * 0.5 + 2) * 0.008 * s);
    camera.quaternion.multiply(shakeQ.setFromEuler(shakeE));
  }
  overlay.layout();
  if (useComposer) composer.render();
  else { renderer.setRenderTarget(null); renderer.render(scene, camera); }
  if (s > 0) camera.quaternion.copy(tmpQ);
}

/* ---------- Leistung: Auflösung passt sich der Bildrate an ---------- */
function qualityPR() {
  const f = Q.mode === 'high' ? 1 : Q.mode === 'low' ? 0.6 : Q_LEVELS[Q.level];
  return Math.max(0.5, MAX_PR * f);
}
function resize() {
  if (rec) return;
  setOutputSize(innerWidth, innerHeight, qualityPR());
}
function updatePerfNote() {
  if (sides.look.hidden) return;
  $('perfNote').textContent = `Gerade: ${Math.round(renderer.getPixelRatio() / MAX_PR * 100)} % Auflösung, ${Math.round(Q.fps)} Bilder pro Sekunde.`;
}
function adaptQuality(now, rawDt) {
  if (rec) return;
  // Ladepausen und Tabwechsel nicht mitzählen
  if (rawDt > 0.25 || !$('loading').hidden) { Q.frames = 0; Q.t0 = now; return; }
  if (!Q.frames++) { Q.t0 = now; return; }
  const span = now - Q.t0;
  if (span < 1000) return;
  Q.fps = (Q.frames - 1) * 1000 / span; Q.frames = 0;
  if (Q.mode === 'auto') {
    if (Q.fps < 45 && Q.level < Q_LEVELS.length - 1 && now - Q.lastChange > 1500) {
      if (now - Q.lastUp < 5000) Q.blockUpUntil = now + 60000;   // gerade erst hoch, gleich wieder runter: eine Weile Ruhe
      Q.level++; Q.lastChange = now; resize();
    } else if (Q.fps > 57 && Q.level > 0 && now - Q.lastChange > 8000 && now > Q.blockUpUntil) {
      Q.level--; Q.lastChange = Q.lastUp = now; resize();
    }
  }
  updatePerfNote();
}
function refitOutside(){
  if(!cur || rec || S.view!=='out' || overlay.opened)return;
  const offset=camera.position.clone().sub(controls.target);
  const old=outerFrame, pose=outPose();
  shiftFrame(outerFrame.x,outerFrame.y);
  if(!old || !offset.lengthSq())return;
  const el=Math.asin(offset.y/offset.length());
  const factor=Math.max(1,offset.length()/fitDistance(old,old.center.y,el));
  controls.target.copy(pose.center);
  camera.position.copy(pose.center).addScaledVector(offset.normalize(),fitDistance(outerFrame,pose.center.y,el)*factor);
  controls.maxDistance=pose.max; keepOutsideFramed();
}
addEventListener('resize',()=>{resize();refitOutside();}); resize();
const panelObserver=new ResizeObserver(refitOutside);
for(const el of framePanels)panelObserver.observe(el);

const clock = new THREE.Clock();
let savedInfoPose;
function detailTween(to,done=()=>{}){
  controls.minDistance=0; controls.maxDistance=Infinity; controls.minPolarAngle=0; controls.maxPolarAngle=Math.PI;
  tween={from:{pos:camera.position.clone(),target:currentLook(),fov:camera.fov},to,t0:performance.now(),dur:850,done,shift:[shiftX,shiftY,to.shiftX||0,to.shiftY||0]};
  if(reduced)stepTween(tween.t0+850);
}
const overlay=infoOverlay(ship,camera,canvas,{
  prepare(){stopTour();closeSides();},
  modeChange(){if(innerWidth<=760)refitOutside();},
  focus(part,first){
    if(first)savedInfoPose={shiftX,shiftY,pos:camera.position.clone(),target:currentLook(),fov:camera.fov,limits:[controls.minDistance,controls.maxDistance,controls.minPolarAngle,controls.maxPolarAngle]};
    const target=ship.anchor(part,new THREE.Vector3());
    // von der Seite des Teils schauen, untere Teile leicht von unten; Teil links (mobil: oben), Text daneben
    const a=ship.anchors[part], tall=innerWidth<=760, k=ship.aircraftScale||ship.meterUnit||1;
    const dist=(tall?30:22)*k;
    const dir=new THREE.Vector3(-.22,a.y<-1?-.15:.35,a.z<0?-1:1).applyQuaternion(ship.root.quaternion).normalize();
    const pos=target.clone().addScaledVector(dir,dist);
    const right=new THREE.Vector3(0,1,0).cross(dir).normalize(), up=dir.clone().cross(right);
    const half=dist*Math.tan(THREE.MathUtils.degToRad(25));
    const shift=tall?up.multiplyScalar(-half*.5):right.multiplyScalar(half*camera.aspect*.45);
    pos.add(shift); target.add(shift);
    detailTween({pos,target,fov:50});
  },
  restore(){
    const saved=savedInfoPose;
    if(S.view==='out'){outPose();saved.shiftX=outerFrame.x;saved.shiftY=outerFrame.y;}
    detailTween(saved,()=>{[controls.minDistance,controls.maxDistance,controls.minPolarAngle,controls.maxPolarAngle]=saved.limits;});
  }
});
if(/(?:^#|&)info(?:&|$)/.test(location.hash))overlay.set(true);
renderer.setAnimationLoop(() => {
  const now = performance.now(), rawDt = clock.getDelta(), dt = Math.min(rawDt, 0.1);
  adaptQuality(now, rawDt);
  if (rec) {
    if (!rec.loading) {
      const t = (now - rec.segStart) / (rec.o.dur * 1000);
      if (t >= 1) nextSegment();
      else { recPose(t); $('exMeter').style.width = `${(rec.idx + t) / rec.segments.length * 100}%`; }
    }
    renderFrame(now);
    return;
  }
  stepTween(now);
  const idle = !overlay.opened && S.orbit && !tween && now - lastInput > (S.view === 'walk' ? IDLE_MS * 2 : IDLE_MS);
  controls.autoRotate = idle && S.view !== 'walk';
  controls.autoRotateSpeed = (S.view === 'out' || S.view === 'statue' ? SPEED : -SPEED) * P.orbitSpeed;
  if (S.tour && !idle && !tween) segStart += dt * 1000;
  if (controls.enabled) controls.update(dt);
  if(cur && outerFrame && S.view==='out' && !tween && !overlay.opened)keepOutsideFramed();
  if(!overlay.opened) walkStep(dt, idle);
  tourTick(now);
  renderFrame(now);
});

buildAtlas();
syncPanel();
updateUI();
go(0);
window.__orbit = { go, setView, setAltitude, setRender, startExport, applyAll, P, get state() { return { ...S, alt:ship.altitude, rec:!!rec, fov:camera.fov, cam:camera.position.toArray() }; } };
