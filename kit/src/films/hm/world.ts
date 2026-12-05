// "H.M." film set: one pale-teal hospital room, open at the front. Stations in depth (the frame is narrow, so things are
// lined up along -z): the brain on its pedestal, two light bulbs, an energy meter, an operating table, the back wall
// with a clock. Units are metres, y up, the camera mostly looks towards -z. In-world text is Latin and numerals only
// (Inter ships in the kit; Arabic is only in the captions, which are DOM text).
import * as THREE from 'three';
import { boxUVs, paint, planeUVs } from '../../engine/paint';
import { rng } from '../../engine/util';

const R = rng(41);
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export const BRAIN = V(0, 1.55, -3.5); // the brain's centre, on the pedestal
export const BULB = V(-2.6, 2.05, -3.5);
export const METER = V(2.4, 0, -5.4);
export const TABLE = V(2.5, 0, -3.8);
export const BACK_Z = -8.9; // what hangs on the back wall sits here
export const SUN_DIR = V(0.35, 0.8, 0.5).normalize();
export const MOON_DIR = V(0.35, 0.55, -0.76).normalize();
export const MOON_SKY = V(-0.285, 0.31, -0.905).normalize();

function mesh(g: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], parent: THREE.Object3D, x = 0, y = 0, z = 0, shadow = true) {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.castShadow = shadow;
  o.receiveShadow = true;
  parent.add(o);
  return o;
}
function box(w: number, h: number, d: number, m: THREE.Material | THREE.Material[], parent: THREE.Object3D, x: number, y: number, z: number) {
  const g = new THREE.BoxGeometry(w, h, d);
  boxUVs(g, w, h, d, R);
  return mesh(g, m, parent, x, y, z);
}

/** A sign that changes its text: one canvas texture, redrawn when the text changes. 2:1. Lines split on "\n". */
export class Board {
  mesh: THREE.Mesh;
  private cv = document.createElement('canvas');
  private tex: THREE.CanvasTexture;
  private key = '';
  constructor(root: THREE.Object3D) {
    this.cv.width = 1024;
    this.cv.height = 512;
    this.tex = new THREE.CanvasTexture(this.cv);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 8;
    const mat = new THREE.MeshStandardMaterial({ map: this.tex, emissiveMap: this.tex, emissive: '#ffffff', emissiveIntensity: 0.85, roughness: 0.6, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.5), mat);
    this.mesh.visible = false;
    root.add(this.mesh);
  }
  set(text: string, bg: string, fg: string) {
    const key = text + bg + fg;
    if (key === this.key) return;
    this.key = key;
    const c = this.cv.getContext('2d')!;
    c.clearRect(0, 0, 1024, 512);
    c.fillStyle = '#fbf9f4';
    c.beginPath();
    c.roundRect(8, 8, 1008, 496, 56);
    c.fill();
    c.fillStyle = bg;
    c.beginPath();
    c.roundRect(34, 34, 956, 444, 38);
    c.fill();
    const lines = text.split('\n');
    let size = 380;
    for (;;) {
      c.font = `900 ${size}px Inter`;
      const wide = Math.max(...lines.map((l) => c.measureText(l).width));
      if ((wide <= 840 && size * lines.length * 1.05 <= 400) || size < 60) break;
      size -= 10;
    }
    c.fillStyle = fg;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    lines.forEach((l, i) => c.fillText(l, 512, 256 + (i - (lines.length - 1) / 2) * size * 1.05));
    this.tex.needsUpdate = true;
  }
}

export interface World {
  hippo: THREE.Group; // the small curled gold piece on the brain
  hippoMat: THREE.MeshStandardMaterial;
  cards: THREE.Mesh[]; // the memories orbiting the brain
  boards: Board[]; // signs the shots place
  clockMin: THREE.Group;
  clockHr: THREE.Group;
  bulbLight: THREE.PointLight;
  bulbGlass: THREE.MeshStandardMaterial;
}

export function buildWorld(scene: THREE.Scene): World {
  const root = new THREE.Group();
  scene.add(root);

  // ---------------- the room: floor, back wall, two side walls, a darker band along the bottom
  const floorG = new THREE.PlaneGeometry(16, 22);
  planeUVs(floorG, 16, 22);
  floorG.rotateX(-Math.PI / 2);
  mesh(floorG, paint('slabs', { base: '#dfe9e8', seed: 3, grime: 0 }), root, 0, 0, -2, false);
  const wall = paint('plaster', { base: '#bfe3de', seed: 7, grime: 0.15 });
  const band = new THREE.MeshStandardMaterial({ color: '#4f9c9a', roughness: 0.6 });
  box(16, 8, 0.3, wall, root, 0, 4, BACK_Z - 0.2 - 0.0);
  box(16.2, 1.1, 0.12, band, root, 0, 0.55, BACK_Z + 0.03);
  box(0.3, 8, 22, wall, root, -6.6, 4, -2);
  box(0.3, 8, 22, wall, root, 6.6, 4, -2);
  const frameM = new THREE.MeshStandardMaterial({ color: '#8fd0c8', roughness: 0.5 });
  for (const x of [-4.6, 4.6]) box(1.3, 1.7, 0.08, frameM, root, x, 2.3, BACK_Z + 0.05);

  // ---------------- the brain on its pedestal
  const stone = paint('stone', { base: '#cfd6d6', seed: 11, grime: 0.1 });
  mesh(new THREE.CylinderGeometry(0.55, 0.68, BRAIN.y - 0.6, 32), stone, root, BRAIN.x, (BRAIN.y - 0.6) / 2, BRAIN.z);
  mesh(new THREE.CylinderGeometry(0.72, 0.72, 0.1, 32), stone, root, BRAIN.x, BRAIN.y - 0.6 - 0.05, BRAIN.z);
  const brainG = new THREE.SphereGeometry(0.62, 72, 52);
  const p = brainG.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = Math.sin(11 * x + 3 * y) * Math.sin(9 * z + 2 * x) + 0.7 * Math.sin(15 * y + 4 * z) * Math.cos(8 * x);
    let r = 1 + 0.04 * n;
    if (Math.abs(x) < 0.05 && y > 0) r -= 0.07 * (1 - Math.abs(x) / 0.05); // the groove between the halves
    p.setXYZ(i, x * r * 1.18, y * r * 0.86, z * r * 1.05);
  }
  brainG.computeVertexNormals();
  mesh(brainG, new THREE.MeshStandardMaterial({ color: '#f4a9bd', roughness: 0.55 }), root, BRAIN.x, BRAIN.y, BRAIN.z);
  // the hippocampus: a curled gold tube on the front of the brain
  const hippo = new THREE.Group();
  hippo.position.set(BRAIN.x, BRAIN.y - 0.14, BRAIN.z + 0.58);
  root.add(hippo);
  const curve = new THREE.CatmullRomCurve3([V(0.02, 0.2, 0), V(0.16, 0.15, 0.01), V(0.21, 0.01, 0.02), V(0.13, -0.12, 0.02), V(-0.02, -0.16, 0.01), V(-0.11, -0.07, 0)]);
  const hippoMat = new THREE.MeshStandardMaterial({ color: '#ffc83d', emissive: '#ff9a1f', emissiveIntensity: 0.6, roughness: 0.35 });
  mesh(new THREE.TubeGeometry(curve, 48, 0.05, 10), hippoMat, hippo, 0, 0, 0);
  mesh(new THREE.SphereGeometry(0.075, 14, 10), hippoMat, hippo, 0.02, 0.2, 0); // the head end

  // ---------------- the memories: coloured cards that orbit the brain (placed every frame in film.ts)
  const cardColors = ['#ff7a7a', '#ffd24a', '#7ad0ff', '#9be37a', '#c79bff', '#ffa24a', '#ff8ac2', '#6ee0c8'];
  const cards = cardColors.map((c) => {
    const m = mesh(new THREE.PlaneGeometry(0.34, 0.24), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.35, roughness: 0.5, side: THREE.DoubleSide }), root, 0, 0, 0, false);
    return m;
  });

  // ---------------- two light bulbs: ours (20 W) and a bigger one behind it
  const iron = new THREE.MeshStandardMaterial({ color: '#4a5560', roughness: 0.45, metalness: 0.4 });
  const bulbGlass = new THREE.MeshStandardMaterial({ color: '#fff0c8', emissive: '#ffd27a', emissiveIntensity: 2.2, roughness: 0.2 });
  mesh(new THREE.CylinderGeometry(0.06, 0.07, BULB.y - 0.3, 12), iron, root, BULB.x, (BULB.y - 0.3) / 2, BULB.z);
  mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.08, 20), iron, root, BULB.x, 0.04, BULB.z);
  mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.28, 16), iron, root, BULB.x, BULB.y - 0.32, BULB.z);
  mesh(new THREE.SphereGeometry(0.42, 28, 20), bulbGlass, root, BULB.x, BULB.y, BULB.z, false);
  const bulbLight = new THREE.PointLight('#ffd9a0', 6, 0, 2);
  bulbLight.position.set(BULB.x, BULB.y + 0.1, BULB.z + 0.3);
  scene.add(bulbLight);
  mesh(new THREE.CylinderGeometry(0.08, 0.09, 2.5, 12), iron, root, -4.5, 1.25, -4.8);
  mesh(new THREE.CylinderGeometry(0.4, 0.45, 0.08, 20), iron, root, -4.5, 0.04, -4.8);
  mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.4, 16), iron, root, -4.5, 2.65, -4.8);
  mesh(new THREE.SphereGeometry(0.78, 32, 24), new THREE.MeshStandardMaterial({ color: '#fff4d4', emissive: '#ffe08a', emissiveIntensity: 3.2, roughness: 0.2 }), root, -4.5, 3.4, -4.8, false);

  // ---------------- the energy meter: a tall tube, a fifth of it filled
  mesh(new THREE.BoxGeometry(0.62, 2.7, 0.34), new THREE.MeshStandardMaterial({ color: '#e8eef0', roughness: 0.4 }), root, METER.x, 1.35, METER.z - 0.02);
  mesh(new THREE.BoxGeometry(0.44, 2.1, 0.12), new THREE.MeshStandardMaterial({ color: '#33424d', roughness: 0.6 }), root, METER.x, 1.75, METER.z + 0.17, false);
  mesh(new THREE.BoxGeometry(0.44, 0.52, 0.13), new THREE.MeshStandardMaterial({ color: '#ff9a2e', emissive: '#ff7a10', emissiveIntensity: 0.8, roughness: 0.4 }), root, METER.x, 0.46, METER.z + 0.17, false);

  // ---------------- the operating table and its lamp
  const sheet = new THREE.MeshStandardMaterial({ color: '#f4f8f8', roughness: 0.8 });
  box(2.0, 0.14, 0.9, iron, root, TABLE.x, 0.9, TABLE.z);
  box(1.9, 0.1, 0.8, sheet, root, TABLE.x, 1.0, TABLE.z);
  for (const sx of [-0.85, 0.85]) box(0.1, 0.84, 0.1, iron, root, TABLE.x + sx, 0.42, TABLE.z);
  mesh(new THREE.CylinderGeometry(0.04, 0.05, 3.2, 10), iron, root, TABLE.x + 1.3, 1.6, TABLE.z - 0.5);
  box(1.5, 0.05, 0.05, iron, root, TABLE.x + 0.55, 3.1, TABLE.z - 0.5);
  mesh(new THREE.CylinderGeometry(0.42, 0.34, 0.14, 24), new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 1.3 }), root, TABLE.x - 0.15, 2.98, TABLE.z - 0.5, false);

  // ---------------- the wall clock on the back wall
  const face = new THREE.CylinderGeometry(0.95, 0.95, 0.1, 48);
  face.rotateX(Math.PI / 2);
  mesh(face, new THREE.MeshStandardMaterial({ color: '#fbfaf4', roughness: 0.5 }), root, 0, 3.1, BACK_Z + 0.06);
  const ring = new THREE.TorusGeometry(0.95, 0.06, 10, 48);
  mesh(ring, iron, root, 0, 3.1, BACK_Z + 0.1);
  const dark = new THREE.MeshStandardMaterial({ color: '#1a1a22', roughness: 0.6 });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const tk = box(0.07, i % 3 === 0 ? 0.2 : 0.11, 0.03, dark, root, Math.sin(a) * 0.78, 3.1 + Math.cos(a) * 0.78, BACK_Z + 0.13);
    tk.rotation.z = -a;
  }
  const hand = (len: number, wd: number) => {
    const g = new THREE.Group();
    g.position.set(0, 3.1, BACK_Z + 0.16);
    root.add(g);
    mesh(new THREE.BoxGeometry(wd, len, 0.03), dark, g, 0, len / 2 - 0.08, 0, false);
    return g;
  };
  const clockMin = hand(0.8, 0.045);
  const clockHr = hand(0.52, 0.07);

  // ---------------- the signs (the shots place and word them)
  const boards = [0, 1, 2].map(() => new Board(root));

  return { hippo, hippoMat, cards, boards, clockMin, clockHr, bulbLight, bulbGlass };
}
