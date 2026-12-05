// The starter film: one place, one actor, four shots (the first two joined into one camera move), 8.5 s, in a day
// look and a night look (StarterDay and StarterNight run this same file). A TEMPLATE to start a new film from: the machinery is the worked example's
// (films/mill/film.ts) cut to the minimum; the place, the actor and the shots are placeholders.
// Change for your story (marked YOURS): W (your words), the cast in the constructor, the shot list, and the light
// in looks.ts and the sets in world.ts.
// Keep: the Shot fields, the camera helpers, join(), frame()'s motion blur and dissolves, the ink pass and the grade.
import * as THREE from 'three';
import { Core, DEFAULT_GRADE, Grade } from '../../engine/core';
import { Actor, Pose } from '../../engine/cast';
import { Sky } from '../../engine/sky';
import { easeInOutCubic, easeInOutSine, easeOutBack, lerp, noise1, remap, smoothstep } from '../../engine/util';
import { Word } from '../../types';
import { BRAIN, buildWorld, MOON_SKY, World } from './world';
import { EnvKind, Look, LOOKS, Mode, skyLight, TRIM, WARD } from './looks';
import words from './words.json';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const D = 9 / 30; // a dissolve's length: 9 frames (mill round 94: the reference's are 5 to 9)
/** fov is vertical, in degrees. A 9x16 frame is 0.56 as wide as it is tall: line things up in depth, not side by side. */
export interface Cam { pos: THREE.Vector3; tgt: THREE.Vector3; fov?: number; roll?: number }

// ---------------------------------------------------------------- shots
export interface Shot {
  id: string; // a name you'll recognise in the logs
  a: number; // start and end, seconds: always from W
  b: number;
  dissolve?: boolean; // comes in on a dissolve of D (else a cut): keep them for changes of place
  look: Look;
  cam: (t: number) => Cam;
  act?: (t: number, f: Film) => void; // place the cast (f.put) and move anything that moves
  blur?: number; // motion-blur subframes at quality 1 (default 2, raised on fast moves)
  shutter?: number; // in frames; unset = adaptive (blur only on fast moves)
  shutterMax?: number; // a ceiling on the adaptive shutter: a face stays readable through a fast move
  grade?: (t: number) => Partial<Grade>; // on top of the look's grade
  aperture?: number; // depth of field (0, the default, is off); the focus is where the camera aims
  hand?: number; // the handheld wobble's strength (1 = default, 0 = locked off)
  focus?: (t: number) => number; // a focus distance override, metres
  part?: (t: number) => Shot; // set by join(): the part on screen at t, for its look, action, lens and handheld
  mix?: (t: number) => { A: Shot; B: Shot; k: number } | null; // set by join(): inside the move, both parts and how far along
}

// ---------------------------------------------------------------- joins: two shots as one camera move
// The reference's cut rate is usually far under one cut per line (the worked example's reference 5.5 to 21 a minute;
// a starter film that cuts on every line measured 36). A join turns a cut into a camera move: shot A until `at`, then
// a move of `blend` seconds into shot B, the cast switching to B's places at `at`, inside the move's motion blur.
// What reverse-video's cut detector still counts as a cut (all found by measuring, none visible on stills):
// - a move under about 0.7 s (a 0.3 s whip measured as a hard cut): keep `blend` at 0.7 to 1.4 s;
// - the light switching in one frame inside a smooth move: here the whole look blends inside the move (every light,
//   the cast's tint, the fog, bloom, depth of field and the grade), so give each shot its own look freely;
// - someone vanishing in front of the lens when the cast switch: put the same people in both shots, or keep the
//   path clear of them (`lift` cranes the camera over heads on the way);
// - a camera that turns 100 degrees or more: a slid aim point passes under the lens and the move looks at the floor;
//   `turn` turns the camera on the short arc instead. Only where the aims are far apart: turning every join made
//   more hard cuts, not fewer.
// Check a join on the measured render (scripts/cutspots.py on its work folder, or the detector's cut list), never on
// stills: three rounds of a test film "passed" on stills a few frames apart and the detector still counted the cut.
/** Two shots as one camera move into B, centred on `at` (seconds, from W). */
function join(A: Shot, B: Shot, at: number, blend = 0.9, lift = 0, turn = false): Shot {
  const cam = (t: number): Cam => {
    if (t <= at - blend / 2) return A.cam(t);
    if (t >= at + blend / 2) return B.cam(t);
    const k = easeInOutCubic(remap(t, at - blend / 2, at + blend / 2));
    const ca = A.cam(t);
    const cb = B.cam(t);
    const pos = ca.pos.clone().lerp(cb.pos, k);
    pos.y += lift * Math.sin(Math.PI * k); // a crane over heads on the way
    const da = ca.tgt.clone().sub(ca.pos);
    const db = cb.tgt.clone().sub(cb.pos);
    let tgt = ca.tgt.clone().lerp(cb.tgt, k);
    if (turn && da.angleTo(db) > 1.75) {
      // yaw on the short arc, pitch and aim distance, from the moving camera
      const la = da.length();
      const lb = db.length();
      const ya = Math.atan2(da.x, da.z);
      let dy = Math.atan2(db.x, db.z) - ya;
      while (dy > Math.PI) dy -= 2 * Math.PI;
      while (dy < -Math.PI) dy += 2 * Math.PI;
      const yaw = ya + dy * k;
      const pitch = lerp(Math.asin(da.y / la), Math.asin(db.y / lb), k);
      tgt = pos.clone().add(V(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(lerp(la, lb, k)));
    }
    return { pos, tgt, fov: lerp(ca.fov ?? 50, cb.fov ?? 50, k), roll: lerp(ca.roll ?? 0, cb.roll ?? 0, k) };
  };
  const mix = (t: number): { A: Shot; B: Shot; k: number } | null => {
    if (Math.abs(t - at) < blend / 2) return { A, B, k: easeInOutCubic(remap(t, at - blend / 2, at + blend / 2)) };
    const x = t < at ? A : B;
    return x.mix ? x.mix(t) : null;
  };
  // a joined shot can join again: part and mix look inside
  const part = (t: number): Shot => {
    const x = t < at ? A : B;
    return x.part ? x.part(t) : x;
  };
  return { ...A, id: `${A.id} + ${B.id}`, b: B.b, dissolve: A.dissolve, cam, part, mix, blur: Math.max(A.blur ?? 2, B.blur ?? 2, 3) };
}
/** Join the shot whose id starts with `id` to the one after it, in place. */
function joinAt(L: Shot[], id: string, at: number, blend = 0.9, lift = 0, turn = false) {
  const i = L.findIndex((x) => x.id.startsWith(id));
  if (i < 0 || i + 1 >= L.length) throw new Error(`starter: no shot "${id}" with a shot after it to join`);
  L.splice(i, 2, join(L[i], L[i + 1], at, blend, lift, turn));
}

// ---------------------------------------------------------------- camera helpers. mill also has bez (a curved move),
// keyPath (one camera through many keyframes) and shake (impacts): copy them from films/mill/film.ts as you need them
/** A straight move from p0 to p1 between times a and b. */
function move(t: number, a: number, b: number, p0: THREE.Vector3, p1: THREE.Vector3, ease = easeInOutCubic) {
  return p0.clone().lerp(p1, ease(remap(t, a, b)));
}
/** A slow gimbal drift: a little life in a camera that would otherwise sit still. */
function drift(p: THREE.Vector3, t: number, k = 1) {
  return p.clone().add(V(noise1(t * 0.6, 11) * 0.03 * k, noise1(t * 0.5, 12) * 0.02 * k, noise1(t * 0.55, 13) * 0.03 * k));
}
/** Handheld: a small aim and roll wobble at 2 to 6 Hz, the same angle near or far. renderShot applies it to every
 *  shot at the shot's `hand` (mill: the reference's frame-to-frame jitter is 0.5 to 2.5% of the frame's width). */
function handheld(c: Cam, t: number, k = 1) {
  const d = c.pos.distanceTo(c.tgt);
  const a = 0.006 * k;
  const yaw = (noise1(t * 2.4, 21) + 0.6 * noise1(t * 5.5, 22)) * a;
  const pitch = (noise1(t * 2.2, 23) + 0.6 * noise1(t * 4.7, 24)) * a * 0.8;
  const fw = c.tgt.clone().sub(c.pos).normalize();
  const r = fw.clone().cross(V(0, 1, 0)).normalize();
  const u = r.clone().cross(fw).normalize();
  c.tgt = c.tgt.clone().addScaledVector(r, yaw * d).addScaledVector(u, pitch * d);
  c.roll = (c.roll ?? 0) + noise1(t * 1.2, 25) * 0.005 * k;
  return c;
}

// ---------------------------------------------------------------- the word times we cut on
const WORDS = words as Word[];
/** When the nth saying of a word starts, in words.json. Throws if it isn't there. */
function at(w: string, n = 0) {
  const hit = WORDS.filter((x) => x.w === w)[n];
  if (!hit) throw new Error(`hm: "${w}" (#${n}) is not in words.json: update W in film.ts`);
  return hit.s;
}
const W = {
  open: 0,
  two: at('2%'), // "2%"
  wz: at('بس', 0), // "only of your body weight"
  bas: at('بس', 1), // "but it carries all the memories"
  eat: at('وبيستهلك'), // "and uses 20% of the energy"
  watt: at('كل', 1), // "all that on 20 watts"
  less: at('يعني'), // "less than any bulb at home"
  year: at('سنة', 0), // "1953"
  young: at('شاب'), // "an American young man called Henry Molaison"
  age: at('عنده'), // "27"
  ill: at('كان', 0), // "severe epilepsy"
  doc: at('الدكتور'), // "Dr. Scoville, Hartford"
  decide: at('قرر'), // "decided to remove the part behind it"
  hippo: at('حتة'), // "a small piece called the hippocampus"
  ok: at('العملية'), // "the surgery worked, the seizures stopped"
  bad: at('بس', 3), // "but the disaster happened"
  lost: at('هنري', 1), // "Henry lost the ability to form any new memory"
  talk: at('يتكلم'), // "talks to you normally"
  forget: at('وبعد'), // "and minutes later forgets you were standing there"
  wake: at('بيصحى'), // "wakes up each day as if it were day one"
  nobody: at('ساعتها'), // "nobody knew the hippocampus is the memory store"
  hippo2: at('الحصين', 1),
  docs: at('الدكاترة'), // "the doctors went into an area whose job they didn't understand"
  live: at('هنري', 2), // "Henry lived 55 years"
  see: at('بيشوف'), // "seeing family and friends as strangers"
  died: at('لحد'), // "until he died in 2008"
  dead: at('مات'),
  world: at('ومن'), // "and from his case the world understood memory"
  all: at('العالم'),
  end: WORDS[WORDS.length - 1].e + 0.39, // the voice file is 49.60 s
};
export const DURATION = W.end;

/** Lip sync on the words (a new mouth shape every 2 frames inside a word). Only for a character who is speaking. */
function mouth(t: number) {
  for (const x of WORDS) {
    if (t < x.s - 0.03 || t >= x.e) continue;
    const k = Math.floor((t - x.s + 0.03) * 15);
    const h = Math.abs(Math.sin(k * 12.9898 + x.s * 78.233) * 43758.5453) % 1;
    return k === 0 ? 2 : h < 0.4 ? 3 : h < 0.65 ? 2 : h < 0.85 ? 4 : 1;
  }
  return 1;
}

/** the head centre of an actor of height h standing at p */
const hd = (p: THREE.Vector3, h: number) => p.clone().add(V(0, 0.827 * h, 0));
/** a camera move between two framings over a..b (it keeps moving 0.2 s past the cut: a shot never ends on a stand-still) */
const rig = (a: number, b: number, p0: THREE.Vector3, t0: THREE.Vector3, f0: number, p1: THREE.Vector3, t1: THREE.Vector3, f1: number, ease = easeInOutSine) =>
  (t: number): Cam => {
    const k = ease(remap(t, a, b + 0.2));
    return { pos: drift(p0.clone().lerp(p1, k), t), tgt: t0.clone().lerp(t1, k), fov: lerp(f0, f1, k) };
  };

// where the cast stand (stations along -z; the frame is narrow)
const HENRY_H = 1.7;
const MID = V(0.25, 0, -5.0); // Henry in the middle of the room (shots 9 to 11, 20, 23)
const BW_HENRY = V(0.2, 0, -6.6); // the back-wall station: Henry with the clock behind him
const BW_PAL = V(-1.1, 0, -6.1);
const BW_MOM = V(1.3, 0, -6.1);

/** The shot list, 27 shots on the narrator's phrases: a shot a phrase, cuts on the picturable noun or number. */
function shots(L: Look): Shot[] {
  const S: Shot[] = [
    // 1. 0.00 hook: frame 1 is the strange thing itself, a brain on a pedestal; the camera is already pushing in
    {
      id: '1 wide_establish: a brain on a pedestal (push-in)', a: W.open, b: W.two, look: L,
      cam: rig(W.open, W.two, V(0.4, 2.2, 1.6), BRAIN, 50, V(0.2, 1.9, -0.6), BRAIN, 38),
      act: (t, f) => f.put('henry', V(-1.4, 0, -3.0), { face: 'shock', arms: 'point', turn: 0.4, look: 0.5 }),
    },
    // 2. "2%": macro_insert on the number
    {
      id: '2 macro_insert: 2%', a: W.two, b: W.wz, look: L, hand: 0.6,
      cam: rig(W.two, W.wz, V(0.1, 1.15, -0.9), V(0.05, 1.25, -2.7), 40, V(0.05, 1.1, -1.5), V(0.05, 1.25, -2.7), 32),
      act: (t, f) => f.sign(0, '2%', V(0.05, 1.0, -2.7), 0.9, '#c0392b'),
    },
    // 3. "only of your body weight": Henry beside it, for scale (crane_up)
    {
      id: '3 crane_up: Henry next to the brain for scale', a: W.wz, b: W.bas, look: L,
      cam: rig(W.wz, W.bas, V(2.6, 1.1, 0.6), V(0.5, 1.2, -3), 50, V(2.0, 2.4, 0.9), V(0.4, 1.3, -3), 50),
      act: (t, f) => f.put('henry', V(1.1, 0, -2.6), { face: 'smug', arms: 'hips', turn: -0.3 }),
    },
    // 4. "but it carries every memory of your life": dolly_push_in on the brain, the memories orbiting
    {
      id: '4 dolly_push_in: the memories around the brain', a: W.bas, b: W.eat, look: L,
      cam: rig(W.bas, W.eat, V(-1.4, 2.0, -0.6), BRAIN, 44, V(-0.5, 1.75, -1.9), BRAIN, 34),
    },
    // 5. "and uses 20% of the body's energy": the meter, a fifth full
    {
      id: '5 crane_up: the energy meter, 20%', a: W.eat, b: W.watt, look: L,
      cam: rig(W.eat, W.watt, V(3.4, 0.7, -1.4), V(2.4, 1.3, -5.2), 48, V(3.0, 2.0, -2.4), V(2.4, 1.4, -5.2), 44),
      act: (t, f) => {
        f.sign(0, '20%', V(2.4, 3.15, -5.1), 0.95, '#d35400');
        f.put('henry', V(1.5, 0, -4.4), { face: 'shock', arms: 'point', turn: 0.5 });
      },
    },
    // 6. "all of that on 20 watts": macro_insert on the bulb
    {
      id: '6 macro_insert: the 20 W bulb', a: W.watt, b: W.less, look: L,
      cam: rig(W.watt, W.less, V(-1.4, 2.0, -1.2), V(-2.6, 2.05, -3.5), 40, V(-2.1, 2.05, -2.2), V(-2.6, 2.05, -3.5), 32),
      act: (t, f) => f.sign(0, '20 W', V(-2.6, 0.95, -3.0), 0.8, '#b7791f'),
    },
    // 7. "less than any bulb in your house": ground_track past the small bulb and a much bigger one
    {
      id: '7 ground_track: the small bulb, then a bigger one', a: W.less, b: W.year, look: L,
      cam: rig(W.less, W.year, V(-0.4, 1.4, -0.5), V(-2.6, 2.0, -3.8), 50, V(-3.4, 1.6, -1.0), V(-4.3, 2.8, -4.8), 50),
    },
    // 8. "in 1953": a time jump, so a dissolve; crane_down from the hospital's back wall
    {
      id: '8 crane_down: 1953 on the back wall', a: W.year, b: W.young, look: L, dissolve: true,
      cam: rig(W.year, W.young, V(0, 5.2, 2.0), V(0, 2.5, -8.8), 50, V(0, 2.4, 0.0), V(0, 2.5, -8.8), 46),
      act: (t, f) => f.sign(0, '1953', V(0, 2.9, -8.7), 1.5, '#1b4f72'),
    },
    // 9. "a young American called Henry Molaison": dolly_push_in on his face
    {
      id: '9 dolly_push_in: Henry', a: W.young, b: W.age, look: L, aperture: 3, shutterMax: 0.25,
      cam: rig(W.young, W.age, hd(MID, HENRY_H).add(V(0.9, 0.1, 2.2)), hd(MID, HENRY_H), 40, hd(MID, HENRY_H).add(V(0.35, 0.02, 1.0)), hd(MID, HENRY_H), 34),
      act: (t, f) => f.put('henry', MID, { face: t < W.age - 0.5 ? 'neutral' : 'smirk', arms: 'hips', turn: -0.25 }),
    },
    // 10. "27 years old": the number beside him
    {
      id: '10 macro_insert: 27', a: W.age, b: W.ill, look: L,
      cam: rig(W.age, W.ill, V(0.8, 1.9, -3.4), V(-0.2, 1.6, -5.0), 44, V(0.2, 1.9, -3.9), V(-0.2, 1.6, -5.0), 38),
      act: (t, f) => {
        f.sign(0, '27', V(-0.95, 1.9, -5.0), 0.9, '#1e8449');
        f.put('henry', MID, { face: 'neutral', arms: 'hips', turn: -0.3 });
      },
    },
    // 11. "severe epilepsy with no cure": ecu_face, handheld hard
    {
      id: '11 ecu_face: the seizures', a: W.ill, b: W.doc, look: L, hand: 2.2, shutterMax: 0.3,
      cam: rig(W.ill, W.doc, hd(MID, HENRY_H).add(V(0.5, 0.05, 1.4)), hd(MID, HENRY_H), 36, hd(MID, HENRY_H).add(V(0.3, 0, 0.9)), hd(MID, HENRY_H), 34),
      act: (t, f) => {
        const k = smoothstep(W.ill + 0.2, W.ill + 0.6, t);
        f.put('henry', MID, { face: 'worried', arms: 'flail', armsFrom: 'down', armsK: k, shake: 5 * k * Math.sin(t * 38), emanata: 0.8 * k, tilt: 0.08 * Math.sin(t * 11) * k });
      },
    },
    // 12. "Dr. William Scoville, a brain surgeon at Hartford Hospital": wide_establish, push-in
    {
      id: '12 wide_establish: the surgeon, Hartford Hospital', a: W.doc, b: W.decide, look: L,
      cam: rig(W.doc, W.decide, V(-0.8, 1.7, 0.8), V(1.8, 1.4, -4.5), 52, V(0.6, 1.7, -0.9), V(2.0, 1.5, -4.0), 46),
      act: (t, f) => {
        f.sign(0, 'HARTFORD\nHOSPITAL', V(2.4, 3.3, -8.7), 1.2, '#1b4f72');
        f.put('doc', V(1.5, 0, -3.2), { face: 'smug', arms: 'hips', turn: -0.3 });
      },
    },
    // 13. "decided to remove the part behind it": dolly_push_in on the surgeon, who points at the brain
    {
      id: '13 dolly_push_in: he decides', a: W.decide, b: W.hippo, look: L, aperture: 3, shutterMax: 0.25,
      cam: rig(W.decide, W.hippo, hd(V(1.0, 0, -3.0), 1.8).add(V(1.5, 0.1, 1.2)), hd(V(1.0, 0, -3.0), 1.8), 40, hd(V(1.0, 0, -3.0), 1.8).add(V(0.9, 0, 0.8)), hd(V(1.0, 0, -3.0), 1.8), 36),
      act: (t, f) => f.put('doc', V(1.0, 0, -3.0), { face: 'determined', arms: 'point', armsFrom: 'hips', armsK: smoothstep(W.decide, W.decide + 0.5, t), turn: 0.5 }),
    },
    // 14. "a small piece called the hippocampus": macro_insert on the gold piece
    {
      id: '14 macro_insert: the hippocampus', a: W.hippo, b: W.ok, look: L,
      cam: rig(W.hippo, W.ok, V(0.9, 1.5, -1.2), V(0, 1.4, -2.9), 36, V(0.35, 1.45, -2.0), V(0, 1.4, -2.9), 28),
      act: (t, f) => f.sign(0, 'Hippocampus', V(0.75, 2.0, -2.8), 0.6, '#7d6608'),
    },
    // 15. "the surgery worked and the seizures stopped": crane_up, the surgeon and Henry cheer; the piece is gone
    {
      id: '15 crane_up: it worked', a: W.ok, b: W.bad, look: L,
      cam: rig(W.ok, W.bad, V(0.6, 0.9, -0.4), V(0.2, 1.4, -3), 50, V(0.8, 3.0, 1.2), V(0.2, 1.2, -3), 50),
      act: (t, f) => {
        f.put('doc', V(1.2, 0, -2.6), { face: 'laugh', arms: 'up', armsFrom: 'hips', armsK: smoothstep(W.ok + 0.3, W.ok + 0.7, t), turn: -0.3 });
        f.put('henry', V(-1.0, 0, -2.6), { face: 'laugh', arms: 'up', armsFrom: 'down', armsK: smoothstep(W.ok + 0.6, W.ok + 1.0, t), turn: 0.3 });
      },
    },
    // 16. "but the disaster happened": crane_down, tilted, the colour drains
    {
      id: '16 crane_down: the disaster', a: W.bad, b: W.lost, look: L, shutterMax: 0.3,
      grade: (t) => ({ sat: 1 - 0.35 * smoothstep(W.bad, W.bad + 0.5, t), exposure: 1 - 0.12 * smoothstep(W.bad, W.bad + 0.5, t) }),
      cam: (t) => ({ ...rig(W.bad, W.lost, V(0.8, 2.6, 0.4), hd(V(0.2, 0, -2.6), HENRY_H), 44, V(0.4, 1.3, -1.3), hd(V(0.2, 0, -2.6), HENRY_H), 34)(t), roll: 0.12 }),
      act: (t, f) => {
        f.put('henry', V(0.2, 0, -2.6), { face: 'shock', arms: 'hang', armsFrom: 'up', armsK: smoothstep(W.bad, W.bad + 0.4, t), emanata: 0.6 });
        f.put('doc', V(1.4, 0, -2.9), { face: 'worried', arms: 'cross', turn: -0.4 });
      },
    },
    // 17. "Henry lost the ability to form any new memory": ecu_face, then the camera rises as the memory cards fall
    {
      id: '17 ecu_face to crane_up: the memories fall', a: W.lost, b: W.talk, look: L,
      grade: (t) => ({ sat: 0.82, exposure: 0.92 }),
      cam: rig(W.lost, W.talk, hd(V(0.2, 0, -2.6), HENRY_H).add(V(0.2, 0.1, 1.0)), hd(V(0.2, 0, -2.6), HENRY_H), 38, V(0.6, 2.6, 0.6), V(0, 0.9, -3.3), 48, easeInOutCubic),
      act: (t, f) => f.put('henry', V(0.2, 0, -2.6), { face: 'worried', arms: 'down', look: 0.6 * smoothstep(W.lost, W.lost + 0.6, t), tilt: 0.1 }),
    },
    // 18. "he talks to you normally": a friend and Henry by the back wall, Henry talking
    {
      id: '18 ots: Henry talks normally', a: W.talk, b: W.forget, look: L, aperture: 2.5,
      cam: rig(W.talk, W.forget, V(-1.7, 1.5, -3.8), hd(BW_HENRY, HENRY_H), 40, V(-1.4, 1.5, -4.2), hd(BW_HENRY, HENRY_H), 36),
      act: (t, f) => {
        f.put('henry', BW_HENRY, { face: 'smirk', arms: 'shrug', armsFrom: 'down', armsK: smoothstep(W.talk, W.talk + 0.4, t), turn: -0.2, talk: mouth(t) });
        f.put('pal', BW_PAL, { face: 'neutral', arms: 'down', turn: 0.4 });
      },
    },
    // 19. "and minutes later he forgets you were standing there": the clock spins, Henry blanks
    {
      id: '19 dolly_push_in: the clock spins, he forgets', a: W.forget, b: W.wake, look: L,
      cam: rig(W.forget, W.wake, V(0.4, 1.6, -3.9), V(0.2, 2.4, -8.7), 46, V(0.3, 1.5, -4.6), V(0.1, 1.5, -6.6), 38),
      act: (t, f) => {
        f.put('henry', BW_HENRY, { face: 'worried', arms: 'down', look: 0.7 * Math.sin(t * 3.1), tilt: 0.12 * Math.sin(t * 2.3) });
        f.put('pal', BW_PAL, { face: 'worried', arms: 'point', armsFrom: 'down', armsK: smoothstep(W.forget + 0.8, W.forget + 1.3, t), turn: 0.4 });
      },
    },
    // 20. "he wakes up every day as if it were day one": crane_up, DAY 1 pops again and again
    {
      id: '20 crane_up: day one, again', a: W.wake, b: W.nobody, look: L,
      cam: rig(W.wake, W.nobody, V(1.6, 0.9, -2.4), V(0.2, 1.6, -5.3), 50, V(0.9, 2.3, -2.2), V(0.2, 1.8, -5.3), 44),
      act: (t, f) => {
        const u = ((t - W.wake - 0.5) % 0.9 + 0.9) % 0.9;
        const pop = t > W.wake + 0.5 ? 1 + 0.25 * Math.max(0, 1 - u / 0.25) : 0.01;
        f.sign(0, 'DAY 1', V(0.2, 2.75, -5.3), 1.0 * pop, '#9a7d0a');
        const awake = smoothstep(W.wake + 0.4, W.wake + 0.8, t);
        f.put('henry', V(0.2, 0, -5.3), { face: awake < 0.5 ? 'sleepy' : 'shock', arms: 'raise', armsFrom: 'down', armsK: awake, turn: 0.2 });
      },
    },
    // 21. "nobody knew the hippocampus is the memory store": dolly_push_in, the secret
    {
      id: '21 dolly_push_in: the hippocampus is the memory store', a: W.nobody, b: W.docs, look: L,
      cam: rig(W.nobody, W.docs, V(-0.6, 1.6, -0.7), V(0, 1.4, -2.9), 44, V(0.15, 1.45, -1.9), V(0, 1.4, -2.9), 30),
      act: (t, f) => f.sign(0, 'MEMORY', V(0.9, 2.1, -2.9), 0.6, '#7d3c98'),
    },
    // 22. "the doctors went into an area whose job they didn't understand": wide, two shrugging surgeons, a big ?
    {
      id: '22 crane_up: the doctors do not understand', a: W.docs, b: W.live, look: L,
      cam: rig(W.docs, W.live, V(2.0, 1.2, 0.4), V(2.0, 1.6, -3.5), 50, V(2.1, 2.2, 1.2), V(2.0, 1.8, -3.5), 52),
      act: (t, f) => {
        f.sign(0, '?', V(2.0, 3.4, -3.5), 1.1, '#922b21');
        f.put('doc', V(1.4, 0, -3.4), { face: 'worried', arms: 'shrug', turn: 0.3 });
        f.put('doc2', V(2.6, 0, -3.6), { face: 'worried', arms: 'shrug', turn: -0.3 });
      },
    },
    // 23. "Henry lived another 55 years": dolly_push_in, an older Henry beside the number
    {
      id: '23 dolly_push_in: 55 years', a: W.live, b: W.see, look: L,
      cam: rig(W.live, W.see, V(1.4, 1.5, -2.4), V(0, 1.5, -5.4), 46, V(0.9, 1.5, -3.3), V(0, 1.5, -5.4), 38),
      act: (t, f) => {
        f.sign(0, '55 YEARS', V(-0.7, 2.4, -5.2), 0.9, '#5d6d7e');
        f.put('old', V(0.3, 0, -5.4), { face: 'neutral', arms: 'down', turn: 0.2 });
      },
    },
    // 24. "seeing his family and friends as strangers": ecu_face on the older Henry while they wave
    {
      id: '24 dolly_push_in: strangers who love him', a: W.see, b: W.died, look: L, aperture: 2.5,
      cam: rig(W.see, W.died, V(0.2, 1.5, -2.6), hd(V(0.2, 0, -5.8), 1.68), 44, V(0.2, 1.5, -3.6), hd(V(0.2, 0, -5.8), 1.68), 36),
      act: (t, f) => {
        f.put('old', V(0.2, 0, -5.8), { face: 'worried', arms: 'down', look: 0.6 * Math.sin(t * 2.2) });
        f.put('mom', V(-1.1, 0, -5.3), { face: 'laugh', arms: 'raise', turn: 0.4 });
        f.put('pal', V(1.3, 0, -5.3), { face: 'laugh', arms: 'raise', turn: -0.4 });
      },
    },
    // 25. "until he died in 2008": a dissolve (a time jump), the year on the wall, the light fades
    {
      id: '25 crane_up: 2008', a: W.died, b: W.world, look: L, dissolve: true,
      grade: (t) => ({ exposure: 1 - 0.28 * smoothstep(W.died, W.world, t), sat: 1 - 0.4 * smoothstep(W.died, W.world, t) }),
      cam: rig(W.died, W.world, V(0.2, 0.7, -3.4), V(0.2, 1.8, -8.6), 50, V(0.2, 2.4, -2.2), V(0.2, 2.2, -8.6), 50),
      act: (t, f) => {
        f.sign(0, '2008', V(0.2, 2.9, -8.7), 1.5, '#273746');
        if (t < W.dead + 0.35) f.put('old', V(0.2, 0, -6.4), { face: 'sleepy', arms: 'down', turn: 0.1 });
      },
    },
    // 26. "and from his case": the surgeons by the brain, the memories return
    {
      id: '26 crane_up: the brain again, the memories return', a: W.world, b: W.all, look: L,
      cam: rig(W.world, W.all, V(-0.6, 0.5, 0.3), BRAIN, 52, V(0.2, 1.8, 0.0), BRAIN, 44),
      act: (t, f) => {
        f.put('doc', V(1.5, 0, -2.8), { face: 'smirk', arms: 'point', turn: -0.4 });
        f.put('doc2', V(-1.5, 0, -2.8), { face: 'laugh', arms: 'up', turn: 0.4 });
      },
    },
    // 27. "the world understood how memory works": the pull-back, back to the opening picture, held to the end
    {
      id: '27 crane_up: the world understood memory (callback to the opening, held)', a: W.all, b: W.end, look: L,
      cam: rig(W.all, W.end - 0.2, V(0.2, 1.9, -1.4), V(0, 1.55, -3.5), 36, V(0.4, 3.2, 2.6), V(0, 1.35, -3.5), 50, easeInOutCubic),
      act: (t, f) => {
        f.put('doc', V(1.5, 0, -2.8), { face: 'laugh', arms: 'up', turn: -0.4 });
        f.put('doc2', V(-1.5, 0, -2.8), { face: 'laugh', arms: 'up', turn: 0.4 });
      },
    },
  ];
  return S;
}

/** Blend two looks (or grades) k of the way from a to b: numbers, number arrays, '#rrggbb' colours and Vector3s blend,
 *  plain objects (the sky) blend field by field, everything else (envKind, the shadow box) switches at halfway. */
function blendObj(a: object, b: object, k: number): object {
  const A = a as Record<string, unknown>;
  const B = b as Record<string, unknown>;
  const o: Record<string, unknown> = { ...(k < 0.5 ? A : B) };
  for (const key of Object.keys(B)) {
    const x = A[key];
    const y = B[key];
    if (typeof x === 'number' && typeof y === 'number') o[key] = lerp(x, y, k);
    else if (Array.isArray(x) && Array.isArray(y) && key !== 'shadow') o[key] = y.map((v: number, i: number) => lerp(x[i] as number, v, k));
    else if (typeof x === 'string' && typeof y === 'string' && /^#[0-9a-f]{6}$/i.test(x) && /^#[0-9a-f]{6}$/i.test(y)) o[key] = '#' + new THREE.Color(x).lerp(new THREE.Color(y), k).getHexString();
    else if (x instanceof THREE.Vector3 && y instanceof THREE.Vector3) o[key] = x.clone().lerp(y, k).normalize();
    else if (x && y && typeof x === 'object' && typeof y === 'object' && !Array.isArray(x) && !(x instanceof THREE.Vector3)) o[key] = blendObj(x, y, k);
  }
  return o;
}

// ---------------------------------------------------------------- the film
type Who = 'henry' | 'old' | 'doc' | 'doc2' | 'mom' | 'pal';

export class Film {
  core: Core;
  scene = new THREE.Scene();
  world: World;
  sky = new Sky();
  cast: Record<Who, Actor>;
  hemi = new THREE.HemisphereLight();
  key = new THREE.DirectionalLight('#ffffff', 1);
  fog = new THREE.FogExp2('#000000', 0.01);
  env: Record<EnvKind, THREE.Texture>;
  readonly shots: Shot[];
  private trim: Partial<Grade>;
  private placed = new Set<Who>();
  private redraw = true;
  private curT = 0;
  private probeCams = [new THREE.PerspectiveCamera(), new THREE.PerspectiveCamera()];

  static create(canvas: HTMLCanvasElement, o: { width: number; height: number; scale: number }, mode: Mode) {
    return new Film(canvas, o, mode);
  }

  private constructor(canvas: HTMLCanvasElement, o: { width: number; height: number; scale: number }, mode: Mode) {
    this.core = new Core(canvas, o);
    this.shots = shots(WARD);
    void LOOKS;
    this.trim = TRIM[mode];
    this.env = skyLight(this.core.renderer);
    const s = this.scene;
    s.fog = this.fog;
    s.add(this.hemi, this.key, this.key.target, this.sky.mesh);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(4096, 4096);
    this.key.shadow.bias = -0.0003;
    this.key.shadow.normalBias = 0.025;
    this.key.shadow.camera.near = 1;
    this.key.shadow.camera.far = 140;
    this.sky.mat.uniforms.uMoonDir.value.copy(MOON_SKY);
    this.world = buildWorld(s);
    // YOURS: the cast. Design your own (engine.md, "The cast"): colours, hat, hair, height, extras and a seed
    this.cast = {
      henry: new Actor({ body: '#9fc6e8', shirt: '#ffffff', hat: 'none', hatColor: '#000000', hair: '#5a3a24', height: 1.7, blush: true, seed: 5 }),
      old: new Actor({ body: '#9fc6e8', shirt: '#ffffff', hat: 'none', hatColor: '#000000', hair: '#c9c9c9', height: 1.68, seed: 6 }),
      doc: new Actor({ body: '#2f9c93', shirt: '#ffffff', hat: 'beanie', hatColor: '#2f9c93', hair: '#444444', height: 1.8, mustache: true, seed: 7 }),
      doc2: new Actor({ body: '#2f9c93', shirt: '#ffffff', hat: 'beanie', hatColor: '#3fb3a8', hair: '#cc8888', height: 1.7, blush: true, seed: 8 }),
      mom: new Actor({ body: '#c95b7a', shirt: '#f3efe6', hat: 'none', hatColor: '#000000', hair: '#9a9a9a', height: 1.55, scarf: '#f2b33c', scarfDots: '#fff4d8', blush: true, seed: 9 }),
      pal: new Actor({ body: '#e0a23c', shirt: '#f3efe6', hat: 'flatcap', hatColor: '#4a5a8a', hair: '#6a3a1a', height: 1.7, seed: 10 }),
    };
    for (const a of Object.values(this.cast)) {
      s.add(a.mesh, a.blob);
      a.hide();
    }
    this.core.collect(s); // last: every mesh built so far gets its normal material for the ink pass
  }

  /** A sign (Board) in the world, facing the camera: text, centre, height (the board is twice as wide), colour. */
  sign(i: number, text: string, pos: THREE.Vector3, h = 1, bg = '#1b4f72', fg = '#ffffff') {
    const b = this.world.boards[i];
    b.set(text, bg, fg);
    b.mesh.visible = true;
    b.mesh.position.copy(pos);
    b.mesh.scale.set(2 * h, h * 2, 1);
    b.mesh.lookAt(this.core.camera.position.x, pos.y, this.core.camera.position.z);
  }

  /** Everything in the room that moves on its own, set from the time: the gold piece (cut out at "the surgery worked",
   *  back as the memory store), the memory cards (orbit, fall at "lost", gone, back at the end), the clock (spins at "forgets"). */
  private dress(t: number) {
    const w = this.world;
    for (const b of w.boards) b.mesh.visible = false;
    const hs = t < W.ok + 0.5 ? 1 : t < W.ok + 0.8 ? 1 - remap(t, W.ok + 0.5, W.ok + 0.8) : t < W.hippo2 ? 0 : easeOutBack(remap(t, W.hippo2, W.hippo2 + 0.35));
    w.hippo.visible = hs > 0.01;
    w.hippo.scale.setScalar(Math.max(0.001, hs));
    const hot = t >= W.hippo && t < W.ok ? 1 : 0;
    w.hippoMat.emissiveIntensity = 0.6 + (0.25 + 0.6 * hot) * Math.sin(t * 7);
    let vis = true;
    let fall = 0;
    let sc = 1;
    if (t >= W.lost && t < W.talk) fall = remap(t, W.lost, W.lost + 1.8);
    else if (t >= W.talk && t < W.world) vis = false;
    else if (t >= W.world) sc = Math.max(0.001, easeOutBack(remap(t, W.world, W.world + 0.5)));
    w.cards.forEach((c, i) => {
      c.visible = vis;
      if (!vis) return;
      const a = t * 0.9 + (i * Math.PI * 2) / w.cards.length;
      const r = 1.0 + 0.08 * Math.sin(t * 1.7 + i);
      const g = fall * fall;
      const y = Math.max(0.12, BRAIN.y + 0.35 + 0.4 * Math.sin(i * 1.9 + t * 1.1) - g * 3.2);
      c.position.set(BRAIN.x + Math.cos(a) * r + (i % 2 ? 1 : -1) * g * 0.5, y, BRAIN.z + Math.sin(a) * r);
      c.quaternion.copy(this.core.camera.quaternion);
      c.rotateZ(fall > 0 ? fall * (i + 1) * 1.2 : 0.2 * Math.sin(t + i));
      c.scale.setScalar(sc * (1 - 0.35 * fall));
    });
    const ang = t * 0.35 + 60 * smoothstep(W.forget, W.forget + 1.7, t);
    w.clockMin.rotation.z = -ang;
    w.clockHr.rotation.z = -ang / 12;
  }

  /** Place a character with its feet at p, facing the camera, in a Pose (engine/cast.ts: face, arms, turn, walk, talk). */
  put(who: Who, p: THREE.Vector3, pose: Pose, flip = false) {
    const a = this.cast[who];
    a.place(p.x, p.y, p.z, this.core.camera, flip);
    if (this.redraw) a.draw(this.alive(who, pose)); // drawn once a frame, not per motion-blur subframe
    this.placed.add(who);
  }

  /** Nobody is ever still: a slow sway, breathing and a blink every 3.2 s, each actor on his own phase. */
  private alive(who: Who, pose: Pose): Pose {
    const T = this.curT;
    const ph = 1.7 * (Object.keys(this.cast).indexOf(who) + 1);
    const closed = pose.face === 'laugh' || pose.face === 'sleepy' || pose.face === 'blow';
    return {
      ...pose,
      tilt: (pose.tilt ?? 0) + 0.05 * Math.sin(T * 1.6 + ph) + 0.02 * Math.sin(T * 3.3 + 2 * ph),
      lean: (pose.lean ?? 0) + 0.02 * Math.sin(T * 1.05 + 3 * ph),
      bob: (pose.bob ?? 0) + 2.5 * Math.sin(T * 2.3 + ph),
      blink: pose.blink || (!closed && (T + ph * 0.61) % 3.2 < 0.09),
    };
  }

  /** The shots on screen at t and their weights (two during a dissolve). */
  private shotsAt(t: number): [Shot, number][] {
    const out: [Shot, number][] = [];
    const S = this.shots;
    for (let i = 0; i < S.length; i++) {
      const s = S[i];
      const inD = s.dissolve ? D / 2 : 0;
      const outD = S[i + 1]?.dissolve ? D / 2 : 0;
      if (t < s.a - inD || t >= s.b + outD) continue;
      let w = 1;
      if (inD > 0 && t < s.a + inD) w = remap(t, s.a - inD, s.a + inD);
      if (outD > 0 && t > s.b - outD) w = Math.min(w, 1 - remap(t, s.b - outD, s.b + outD));
      if (w > 0.001) out.push([s, w]);
    }
    if (!out.length) out.push([S[S.length - 1], 1]);
    return out;
  }

  private setLook(look: Look, cam: Cam) {
    const s = this.scene;
    this.hemi.color.set(look.hemiSky);
    this.hemi.groundColor.set(look.hemiGround);
    this.hemi.intensity = look.hemi;
    s.environment = this.env[look.envKind];
    s.environmentIntensity = look.env;
    this.key.color.set(look.keyColor);
    this.key.intensity = look.key;
    const [cx, cz, half] = look.shadow;
    this.key.target.position.set(cx, 0, cz);
    this.key.position.set(cx, 0, cz).addScaledVector(look.keyDir, 60);
    const sc = this.key.shadow.camera;
    if (sc.right !== half) {
      sc.left = sc.bottom = -half;
      sc.right = sc.top = half;
      sc.updateProjectionMatrix();
    }
    this.fog.color.set(look.fog);
    this.fog.density = look.fogDensity;
    const u = this.sky.mat.uniforms;
    const k = look.sky;
    u.uTop.value.set(k.top);
    u.uHorizon.value.set(k.horizon);
    u.uBottom.value.set(k.bottom);
    u.uCloudCol.value.set(k.cloudCol);
    [u.uClouds.value, u.uStars.value, u.uMoon.value, u.uBands.value, u.uRanges.value] = [k.clouds, k.stars, k.moon, k.bands, 0];
    this.sky.mesh.position.copy(cam.pos); // the dome follows the camera: it's at infinity
    // the set's practicals: the bulbs glow all film long (world.ts)
    for (const a of Object.values(this.cast)) {
      (a.colorMat.uniforms.uTint.value as THREE.Color).setRGB(...look.tint);
      (a.colorMat.uniforms.uRim.value as THREE.Color).setRGB(0, 0, 0); // a warm rim from a fire (mill's blast): off
    }
  }

  /** Point a camera along a Cam (the film's camera, or a probe for the shutter). */
  private aim(q: THREE.PerspectiveCamera, c: Cam) {
    q.fov = c.fov ?? 50;
    q.updateProjectionMatrix();
    q.position.copy(c.pos);
    q.up.set(0, 1, 0);
    q.lookAt(c.tgt);
    if (c.roll) q.rotateZ(c.roll);
    q.updateMatrixWorld();
  }

  /** How far the picture moves over the shutter, in output pixels: the most-moving of 27 probe points 2.5, 5 and 15 m
   *  out along the frame's rays (mill round 64). Drives the adaptive shutter and the number of subframes. */
  private shutterPx(shot: Shot, t0: number, t1: number) {
    const { W: w, H } = this.core;
    const [a, b] = this.probeCams;
    for (const [q, tt] of [[a, t0], [b, t1]] as [THREE.PerspectiveCamera, number][]) {
      q.aspect = w / H;
      this.aim(q, handheld(shot.cam(tt), tt, shot.hand ?? 1));
    }
    let px = 0;
    for (const nx of [-0.8, 0, 0.8])
      for (const ny of [-0.8, 0, 0.8])
        for (const d of [2.5, 5, 15]) {
          const v = V(nx, ny, 0.5).unproject(a).sub(a.position).normalize().multiplyScalar(d).add(a.position);
          const p0 = v.clone().project(a);
          const p1 = v.clone().project(b);
          if (Math.abs(p1.z) <= 1) px = Math.max(px, Math.hypot(((p1.x - p0.x) * w) / 2, ((p1.y - p0.y) * H) / 2));
        }
    return px;
  }

  private renderShot(shot: Shot, t: number, weight: number) {
    // a thumbnail can set its own fixed camera (Film.tsx's `thumbCam` prop); unset for the film
    const tc = (globalThis as { __thumbCam?: { pos: number[]; tgt: number[]; fov: number } | null }).__thumbCam;
    // a joined shot: the part on screen for the action, lens and handheld; inside the move, the two looks blended
    const bl = this.blendAt(shot, t);
    const p: Shot = { ...(shot.part ? shot.part(t) : shot), look: bl.look, aperture: bl.aperture };
    const cam = tc ? { pos: V(tc.pos[0], tc.pos[1], tc.pos[2]), tgt: V(tc.tgt[0], tc.tgt[1], tc.tgt[2]), fov: tc.fov } : handheld(shot.cam(t), t, p.hand ?? 1);
    this.aim(this.core.camera, cam); // before act: put() turns the cast to face this camera
    this.placed.clear();
    this.curT = t;
    this.dress(t);
    p.act?.(t, this);
    for (const k of Object.keys(this.cast) as Who[]) if (!this.placed.has(k)) this.cast[k].hide();
    this.sky.mat.uniforms.uTime.value = t; // the clouds drift
    this.setLook(p.look, cam);
    this.scene.updateMatrixWorld();
    this.core.view(this.scene, weight, {
      clear: new THREE.Color(p.look.clear),
      ink: p.look.ink,
      inkFar: 60,
      bloom: p.look.bloom,
      bloomThreshold: p.look.bloomThreshold,
      focus: p.focus ? p.focus(t) : cam.pos.distanceTo(cam.tgt),
      aperture: p.aperture ?? 0,
    });
  }

  /** The look at t: a plain shot's own; inside a join's move, the two parts' looks blended (numbers, colours,
   *  directions and the sky), so the light never switches in one frame (the detector counts that as a cut). */
  private blendAt(s0: Shot, t: number): { look: Look; aperture: number } {
    const m = s0.mix ? s0.mix(t) : null;
    if (!m) {
      const x = s0.part ? s0.part(t) : s0;
      return { look: x.look, aperture: x.aperture ?? 0 };
    }
    const a = this.blendAt(m.A, t);
    const b = this.blendAt(m.B, t);
    return { look: blendObj(a.look, b.look, m.k) as Look, aperture: lerp(a.aperture, b.aperture, m.k) };
  }

  /** Draw the frame at t seconds. quality 0: one subframe (stills, previews); 1: each shot's motion blur. */
  frame(t: number, fps: number, quality: number) {
    const shots = this.shotsAt(t);
    // a dissolve's two shots go into two accumulators, are graded on their own and mixed on screen (mill round 79)
    const two = shots.length === 2;
    this.core.begin();
    shots.forEach(([shot, w], li) => {
      this.core.setLayer(two ? li : 0);
      let n = quality > 0 ? shot.blur ?? 2 : 1;
      // the adaptive shutter (mill rounds 91 and 109): 0.15 of a frame on slow moves rising to 0.3 on fast ones (25 to
      // 70 px a frame), so drifts stay crisp and whips streak; enough subframes to sit at most 5 px apart (up to 24)
      const fast = shot.shutter === undefined && quality > 0 ? smoothstep(25, 70, this.shutterPx(shot, t - 0.5 / fps, t + 0.5 / fps)) : 0;
      const shutter = Math.min(shot.shutterMax ?? 1, shot.shutter ?? lerp(0.15, 0.3, fast)) / fps;
      if (n > 1) n = Math.max(n, Math.min(24, Math.ceil(this.shutterPx(shot, t - shutter / 2, t + shutter / 2) / 5)));
      for (let s = 0; s < n; s++) {
        this.redraw = s === 0;
        this.renderShot(shot, n > 1 ? t + ((s + 0.5) / n - 0.5) * shutter : t, (two ? 1 : w) / n);
      }
    });
    this.core.setLayer(0);
    const gradeOf = (s0: Shot): Grade => {
      const m = s0.mix ? s0.mix(t) : null;
      if (m) return blendObj(gradeOf(m.A), gradeOf(m.B), m.k) as Grade; // inside a join's move the grade travels too
      const s = s0.part ? s0.part(t) : s0;
      const g: Grade = { ...DEFAULT_GRADE, ...s.look.grade, ...(s.grade ? s.grade(t) : {}) };
      for (const k of ['exposure', 'gamma', 'lift', 'contrast', 'sat'] as const) g[k] = (g[k] ?? 1) * (this.trim[k] ?? 1);
      return g;
    };
    if (two) {
      const [[s0, w0], [s1, w1]] = shots;
      this.core.finish(gradeOf(s0), gradeOf(s1), w1 / Math.max(1e-6, w0 + w1));
    } else this.core.finish(gradeOf(shots[0][0]));
  }

  dispose() {
    this.core.dispose();
  }
}
