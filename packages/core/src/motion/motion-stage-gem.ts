import * as THREE from "three";
import { stageRandom, type StageItem } from "./motion-stage";

/** A brilliant cut: a flat table, a ring of slanted faces, a thin belt, and a point below. One unit tall, its point at y = 0. */
export function gemShape(sides = 8): THREE.BufferGeometry {
  const ring = (radius: number, y: number, count: number, turn: number) => Array.from({ length: count }, (_, i) => new THREE.Vector3(Math.cos(((i + turn) / count) * Math.PI * 2) * radius, y, Math.sin(((i + turn) / count) * Math.PI * 2) * radius));
  const table = ring(0.5, 1, sides, 0), star = ring(0.72, 0.9, sides, 0.5), belt = ring(0.94, 0.7, sides * 2, 0), under = ring(0.94, 0.665, sides * 2, 0), low = ring(0.4, 0.28, sides, 0.5);
  const top = new THREE.Vector3(0, 1, 0), tip = new THREE.Vector3(0, 0, 0), points: THREE.Vector3[] = [], next = (i: number, count: number) => (i + 1) % count;
  const face = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => points.push(a, b, c);
  for (let i = 0; i < sides; i++) {
    const j = next(i, sides), b0 = i * 2, b1 = b0 + 1, b2 = next(b1, sides * 2);
    face(top, table[j], table[i]);
    face(table[i], table[j], star[i]);
    face(table[i], star[i], belt[b0]); face(star[i], belt[b1], belt[b0]); face(star[i], belt[b2], belt[b1]); face(star[i], table[j], belt[b2]);
    for (const [a, b] of [[b0, b1], [b1, b2]]) { face(belt[a], belt[b], under[a]); face(belt[b], under[b], under[a]); }
    face(under[b0], under[b1], low[i]); face(under[b1], under[b2], low[i]); face(under[b2], low[j], low[i]);
    face(low[i], low[j], tip);
  }
  const shape = new THREE.BufferGeometry().setFromPoints(points);
  shape.computeVertexNormals();
  return shape;
}

const GEM = `
varying vec3 vAt, vNormalW, vLocal; varying vec4 vScreen;
void main() {
  vec4 at = modelMatrix * vec4(position, 1.0); vAt = at.xyz; vLocal = position;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * at; vScreen = gl_Position;
}`;
/**
 * Light through a cut stone: it bends on the way in, bounces off the slanted faces below, and comes out carrying
 * a piece of the scene from somewhere else. The faces below are found by angle, not by tracing triangles.
 */
const STONE = `
varying vec3 vAt, vNormalW, vLocal; varying vec4 vScreen;
uniform sampler2D uBehind; uniform vec3 uColor, uEye, uMiddle; uniform float uWide; uniform mat4 uView; uniform mat3 uTurn; uniform float uClear, uGlints, uLight, uBend, uFire, uSides, uTint, uReflect, uEdge, uCalm, uSweep, uPass; uniform int uHops;
const float WIDE = 1.41;
vec3 lamps(vec3 d) {
  return vec3(3.4) * smoothstep(0.95, 0.985, dot(d, normalize(vec3(0.5, 0.75, 0.45)))) + vec3(2.4, 2.2, 1.7) * smoothstep(0.93, 0.98, dot(d, normalize(vec3(-0.75, 0.35, 0.55))))
    + vec3(1.0, 1.1, 1.2) * smoothstep(0.94, 0.99, dot(d, normalize(vec3(0.1, 0.95, -0.3))));
}
vec3 near(vec2 at) { return texture2D(uBehind, 0.5 + 0.495 * sin((at - 0.5) * 3.1416)).rgb; }
/** A calm stone shows no details: only the colors of a wide patch of the scene. */
vec3 scene(vec2 at) {
  if (uCalm <= 0.0) return near(at);
  vec3 sum = near(at);
  for (int i = 1; i < 12; i++) { float turn = float(i) * 2.399963; sum += near(at + vec2(cos(turn), sin(turn)) * sqrt(float(i) / 12.0) * 0.16 * uCalm); }
  return sum / 12.0;
}
/** Where a ray inside meets the cone below, and the slanted face there. */
float cone(vec3 o, vec3 d, out vec3 n) {
  float k = WIDE * WIDE, a = d.x * d.x + d.z * d.z - k * d.y * d.y, b = o.x * d.x + o.z * d.z - k * o.y * d.y, c = o.x * o.x + o.z * o.z - k * o.y * o.y;
  float root = sqrt(max(b * b - a * c, 0.0)), one = (-b - root) / a, two = (-b + root) / a, t = one > 0.01 && two > 0.01 ? min(one, two) : max(one, two);
  t = clamp(t, 0.0, 3.0); vec3 at = o + d * t;
  float low = step(at.y, 0.3), part = 6.2832 / (uSides * mix(2.0, 1.0, low)), turn = (floor(atan(at.z, at.x) / part) + 0.5) * part;
  n = normalize(vec3(cos(turn), -WIDE * mix(0.86, 1.08, low), sin(turn)));
  return t;
}
void main() {
  vec3 n = normalize(vNormalW), eye = normalize(uEye - vAt);
  if (dot(n, eye) < 0.0) n = -n;
  float rim = 1.0 - max(dot(n, eye), 0.0), edge = min(1.0, (0.04 + 0.7 * pow(rim, 5.0)) * uReflect);
  vec2 at = vScreen.xy / vScreen.w * 0.5 + 0.5; vec3 out_ = vec3(0.0); float way = 0.0;
  // Red, green and blue bend a little differently, which gives the fire at the edges of the faces.
  for (int i = 0; i < 3; i++) {
    vec3 d = uTurn * refract(-eye, n, uBend - float(i) * 0.012 * uFire), o = vLocal, m; way = 0.0;
    for (int hop = 0; hop < uHops; hop++) {
      float up = d.y > 0.0 ? (0.93 - o.y) / d.y : 9.0, down = cone(o, d, m);
      if (up < down) { if (hop > 0) break; o += d * up; d.y = -d.y; way += up; } else { o += d * down; d = reflect(d, m); way += down; }
    }
    vec3 leaves = normalize(d * uTurn), seen = scene(at + (mat3(uView) * leaves).xy * 0.42);
    out_[i] = seen[i] * 1.35 + lamps(leaves)[i] * uLight * (1.0 - 0.75 * uCalm);
  }
  vec3 tint = pow(max(uColor, vec3(0.015)), vec3(0.35 + min(way, 3.0) * 0.4));
  tint = mix(vec3(1.0), tint, uTint);
  vec3 straight = scene(at - (mat3(uView) * n).xy * 0.34 * (1.0 - uBend)) * mix(vec3(1.1), uColor * 1.3 + 0.05, uTint);
  vec3 c = mix(out_ * tint * 1.2, straight, uClear * 0.6);
  vec3 off = reflect(-eye, n);
  c = mix(c, scene(at + (mat3(uView) * off).xy * 0.4) * 0.8 + lamps(off) * uLight, edge);
  c += vec3(1.0, 0.98, 0.92) * uGlints * 1.6 * smoothstep(0.988, 0.999, dot(off, normalize(vec3(0.5, 0.75, 0.45))));
  c += mix(vec3(1.0), uColor, 0.6) * uEdge * 1.5 * pow(rim, 3.0);
  if (uSweep > 0.0) {
    // Every face takes the light at its own moment, so it breaks over the edges like real light on a stone.
    float along = (vAt.x - uMiddle.x) / uWide * 0.5 + 0.5 + dot(n, vec3(0.16, 0.05, 0.0)), front = uPass * 2.2 - 0.6;
    float band = smoothstep(front - 0.55, front - 0.05, along) * (1.0 - smoothstep(front + 0.2, front + 0.75, along));
    vec3 pure = uColor / max(max(uColor.r, max(uColor.g, uColor.b)), 0.02);
    c = c * (1.0 + band * uSweep) + mix(pure, vec3(1.0), 0.03) * band * band * uSweep * 0.7;
  }
  gl_FragColor = vec4(c, 1.0);
}`;

export function gemMaterial(item: StageItem): THREE.ShaderMaterial {
  const gem = item.gem!, part = (value: number | undefined, or: number) => ({ value: value ?? or });
  return new THREE.ShaderMaterial({
    vertexShader: GEM, fragmentShader: STONE, side: THREE.FrontSide, toneMapped: false,
    uniforms: { uBehind: { value: null }, uColor: { value: new THREE.Color(item.color ?? "#1fd08a") }, uEye: { value: new THREE.Vector3() }, uView: { value: new THREE.Matrix4() }, uTurn: { value: new THREE.Matrix3() }, uClear: { value: gem.clear }, uGlints: { value: gem.glints }, uBend: { value: 1 / Math.max(1.01, gem.bend ?? GEM_BEND) }, uFire: part(gem.fire, 1), uSides: { value: gemSides(gem.facets) }, uTint: part(gem.tint, 1), uReflect: part(gem.reflect, 1), uEdge: part(gem.edge, 0), uCalm: part(gem.calm, 0), uSweep: part(gem.sweep, 0), uPass: { value: 0 }, uMiddle: { value: new THREE.Vector3() }, uWide: { value: item.height }, uHops: { value: Math.round(Math.max(1, Math.min(4, gem.bounces ?? 3))) }, uLight: { value: item.strength ?? 1 } },
  });
}

/** How strongly the stone bends light: glass is 1.52, diamond 2.4. */
export const GEM_BEND = 2.27;
export const gemSides = (facets = 8) => Math.max(3, Math.min(32, Math.round(facets)));

/** The most sparkles one picture can have. */
export const SPARKLES = 8;

/** Four-pointed stars on the corners of the stone, each lighting up for a moment: x and y on the screen, strength, distance. */
export function gemSparkles(gem: THREE.Mesh, item: StageItem, camera: THREE.PerspectiveCamera, seed: number, time: number): THREE.Vector4[] {
  const corners = gem.geometry.attributes.position as THREE.BufferAttribute, stars: THREE.Vector4[] = [];
  gem.updateMatrixWorld();
  for (let i = 0; i < 6; i++) {
    const turn = time * (0.55 + stageRandom(seed, i, 3) * 0.6) + stageRandom(seed, i, 4), at = turn % 1, lit = at < 0.3 ? Math.sin((at / 0.3) * Math.PI) : 0;
    if (!lit) continue;
    const corner = Math.floor(stageRandom(seed + Math.floor(turn) * 13, i, 5) * corners.count);
    const seen = new THREE.Vector3().fromBufferAttribute(corners, corner).applyMatrix4(gem.matrixWorld), far = -seen.clone().applyMatrix4(camera.matrixWorldInverse).z;
    if (far < 0.2) continue;
    seen.project(camera);
    stars.push(new THREE.Vector4(seen.x / 2 + 0.5, seen.y / 2 + 0.5, lit * item.gem!.glints * (0.5 + 0.5 * stageRandom(seed, i, 6)), far));
  }
  return stars;
}

/** Where the passing light is: 0 before the stone, 1 past it. */
export const gemPass = (item: StageItem, time: number): number => { const turn = time / Math.max(0.2, item.gem?.sweepTime ?? 2.4) + 0.15; return turn - Math.floor(turn); };
