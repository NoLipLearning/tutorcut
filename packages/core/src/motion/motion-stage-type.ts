import * as THREE from "three";
import { STAGE_TYPE, STAGE_TYPE_SHAPES, stageRandom, stageTypeAt, type StageItem } from "./motion-stage";
import { letterGeometry } from "./motion-stage-letters";

/** Where a point of a solid letter goes: shared by the letters, their shadows and the sparks that leave their edges. */
const WARP = `
attribute float line; attribute vec4 spot;
uniform float uWide, uBend, uArch, uTwist, uWave, uWaveHz, uDeep, uLines, uGap, uShrink, uNow, uSpin, uFall, uDelay, uEntered, uSeed; uniform int uShape;
float typeRoll(float n) { return fract(sin(n * 91.345 + uSeed * 7.13) * 47453.5453); }
vec3 warpLetter(vec3 p) {
  float own = uNow - spot.y * uDelay, up = clamp(own / 0.22, 0.0, 1.0); if (uEntered < 0.5) up = 1.0; up = up * up * (3.0 - 2.0 * up);
  // A letter grows out of its own foot, a little past its size and back.
  float size = uShape == 2 ? 1.0 : pow(uShrink, line), pop = up * (1.0 + 0.35 * sin(up * 3.14159)); size *= clamp(uLines - line, 0.0, 1.0);
  p.x = mix(spot.x, p.x, min(pop, 1.0)); p.yz *= pop;
  if (uFall > 0.0) {
    float k = spot.y + line * 17.0, a = uFall * (typeRoll(k) - 0.5) * 9.0, b = uFall * (typeRoll(k + 3.7) - 0.5) * 7.0; vec3 q = p - vec3(spot.x, 0.5, 0.0);
    q.xy = mat2(cos(a), sin(a), -sin(a), cos(a)) * q.xy; q.yz = mat2(cos(b), sin(b), -sin(b), cos(b)) * q.yz;
    p = q * (1.0 - uFall) + vec3(spot.x, 0.5, 0.0); p.x *= 1.0 - uFall * uFall; p.y += uFall * (typeRoll(k + 9.1) - 0.4) * 1.6;
  }
  p *= size;
  float wide = uWide * size, along = wide > 0.0 ? p.x / wide : 0.0, wave = sin(p.x * 1.15 + own * uWaveHz * 6.28318), turn = uTwist * along;
  if (uShape == 3) turn = uTwist * sin(along * 6.28318 + own * uWaveHz * 3.0);
  vec2 yz = p.yz - vec2(0.5 * size, 0.0); p.yz = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * yz + vec2(0.5 * size, 0.0);
  p.y += uWave * wave + uArch * (1.0 - 4.0 * along * along);
  if (uShape == 3) p.z += uWave * 2.2 * sin(p.x * 0.8 - own * uWaveHz * 4.7);
  float bend = abs(uBend) < 0.002 ? 0.002 : uBend, r = uWide / bend, a = bend * p.x / uWide;
  // Lines below the first sit under it and further back.
  float below = 0.0; if (uShape != 2 && line > 0.0) below = uShrink > 0.999 ? line * uGap : uGap * (1.0 - pow(uShrink, line)) / (1.0 - uShrink);
  if (uShape == 1) { a += uSpin * uNow * 6.28318 + line * 0.9; return vec3((abs(r) + p.z) * sin(a), p.y - below, (abs(r) + p.z) * cos(a)); }
  if (uShape == 2) { a += line * 0.5 + uSpin * uNow * 6.28318 * (mod(line, 2.0) < 0.5 ? 1.0 : -1.0); r = abs(r) + p.y; return vec3(r * sin(a), r * cos(a), p.z - line * uGap * 1.6); }
  if (uShape == 5) { a += uSpin * uNow * 6.28318 + line * 6.28318 / max(1.0, ceil(uLines)); return vec3((abs(r) + p.z) * sin(a), p.y - (a - uSpin * uNow * 6.28318) * uGap * 0.2, (abs(r) + p.z) * cos(a)); }
  if (uShape == 4) { p.y += (uGap * 0.62) * spot.z; p.z -= uGap * 1.5 * spot.z; }
  return vec3((r - p.z) * sin(a), p.y - below, r - (r - p.z) * cos(a) - line * 0.55);
}
vec3 letterPoint() { return vec3(position.xy, position.z - spot.w * uDeep); }
`;
const NORMAL = `
  vec3 whole = letterPoint(), here = warpLetter(whole);
  vec3 jx = warpLetter(whole + vec3(0.004, 0.0, 0.0)) - here, jy = warpLetter(whole + vec3(0.0, 0.004, 0.0)) - here, jz = warpLetter(whole + vec3(0.0, 0.0, 0.004)) - here;
  vec3 objectNormal = normal.x * cross(jy, jz) + normal.y * cross(jz, jx) + normal.z * cross(jx, jy); float normalLong = length(objectNormal); objectNormal = normalLong > 1e-12 ? objectNormal / normalLong : normal;
  vPart = part; vFace = vec2(position.x / uWide + 0.5, position.y);
`;
const SPARK_POINT = `
${WARP}
attribute vec4 rim; attribute vec4 dice; varying vec2 vAt; varying float vHot; uniform float uLife, uDrop, uRate, uHeight, uBurst, uOut;
float roll(float n) { return fract(sin(n * 12.9898 + dice.x * 78.233) * 43758.5453); }
void main() {
  float life = uLife * (0.5 + dice.y), pace = life * 1.15, cycle = floor((uNow + dice.z * pace) / pace), age = uNow + dice.z * pace - cycle * pace;
  float born = uNow - age, burst = smoothstep(0.42, 0.5, born) * smoothstep(0.85, 0.55, born) * uBurst + uOut, lit = step(roll(cycle), uRate + burst * 0.8) * step(age, life);
  vec3 from = warpLetter(vec3(rim.xy, 0.0)), beside = warpLetter(vec3(rim.xy + rim.zw * 0.02, 0.0)), away = normalize(beside - from + 1e-5);
  float fast = (0.8 + 2.6 * roll(cycle + 5.0)) * (1.0 + burst * 1.8); vec3 going = away * fast + vec3(roll(cycle + 1.0) - 0.5, roll(cycle + 2.0) - 0.2, roll(cycle + 3.0) - 0.2) * 1.8;
  vec3 at = from + going * age; at.y -= 0.5 * uDrop * age * age; vec3 then = from + going * max(0.0, age - 0.06); then.y -= 0.5 * uDrop * pow(max(0.0, age - 0.06), 2.0);
  vec4 head = modelViewMatrix * vec4(at, 1.0), tail = modelViewMatrix * vec4(then, 1.0); vec2 way = head.xy - tail.xy; way = length(way) > 1e-5 ? normalize(way) : vec2(1.0, 0.0);
  float thick = uHeight * (0.006 + 0.009 * dice.w) * lit;
  vAt = position.xy; vHot = lit * pow(max(0.0, 1.0 - age / life), 2.0);
  vec4 where = mix(tail, head, position.x * 0.5 + 0.5); where.xy += way * position.x * thick + vec2(-way.y, way.x) * position.y * thick;
  gl_Position = projectionMatrix * where;
}`;
const SPARK_COLOR = "varying vec2 vAt; varying float vHot; uniform vec3 uSpark; void main() { float off = (1.0 - smoothstep(0.1, 1.0, abs(vAt.y))) * smoothstep(-1.0, 0.7, vAt.x); if (vHot < 0.004) discard; gl_FragColor = vec4(mix(uSpark, vec3(1.0), vHot * 0.7) * off * vHot * 9.0, 1.0); }";

export interface TypePiece { readonly mesh: THREE.Mesh; readonly mirrored?: THREE.Mesh; readonly sparks?: THREE.Mesh; readonly set: (item: StageItem, time: number, picture: THREE.Texture | null) => void }

export function typePiece(item: StageItem, font: (size: number) => string, seed: number, mirrored: boolean): TypePiece {
  const type = { ...STAGE_TYPE, ...item.type! }, { geometry: flat, wide, rims } = letterGeometry(item.words ?? "", font, Math.max(0, Math.min(0.03, type.bevel))), most = 30;
  const value = <T,>(one: T) => ({ value: one });
  const uniforms = {
    uWide: value(wide), uBend: value(0), uArch: value(0), uTwist: value(0), uWave: value(0), uWaveHz: value(0), uDeep: value(0), uLines: value(1), uGap: value(1), uShrink: value(1), uNow: value(0), uSpin: value(0), uFall: value(0), uDelay: value(0), uEntered: value(0),
    uSeed: value(seed % 89), uShape: value(Math.max(0, STAGE_TYPE_SHAPES.findIndex((one) => one.id === type.shape))),
    uFront: value(new THREE.Color(item.color ?? "#fff3d9")), uSide: value(new THREE.Color(type.side)), uEdge: value(new THREE.Color(type.edge)), uGlow: value(type.glow), uMetal: value(type.metal), uSelf: value((item.look === "glow" ? 0.85 : 0.06) * (item.strength ?? 1)),
    uPicture: value(null as THREE.Texture | null), uPictured: value(0), uCover: value(new THREE.Vector2(1, 1)),
    uLife: value(type.sparkLife), uDrop: value(type.sparkFall), uRate: value(0.25), uHeight: value(item.height), uBurst: value(type.enter === undefined ? 0 : 1), uOut: value(0), uSpark: value(new THREE.Color(type.edge)),
  };
  const lines = (from: THREE.BufferGeometry) => { const many = new THREE.InstancedBufferGeometry(); many.index = from.index; for (const [name, one] of Object.entries(from.attributes)) many.setAttribute(name, one); return many; };
  const geometry = lines(flat);
  geometry.setAttribute("line", new THREE.InstancedBufferAttribute(Float32Array.from({ length: most }, (_, i) => i), 1));
  const swap = (text: string, from: string, to: string) => { if (!text.includes(from)) throw new Error(`Letters: ${from} is gone from three's shader`); return text.replace(from, to); };
  const material = new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.15, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = swap(swap(swap(shader.vertexShader, "void main() {", `${WARP}\nattribute float part; varying float vPart; varying vec2 vFace;\nvoid main() {`), "#include <beginnormal_vertex>", NORMAL), "#include <begin_vertex>", "vec3 transformed = here;");
    shader.fragmentShader = swap(swap(swap(shader.fragmentShader, "void main() {", "varying float vPart; varying vec2 vFace; uniform vec3 uFront, uSide, uEdge; uniform float uGlow, uMetal, uSelf, uPictured; uniform sampler2D uPicture; uniform vec2 uCover;\nvoid main() {"),
      "#include <color_fragment>", "vec3 face = uPictured > 0.5 ? texture2D(uPicture, (vFace - 0.5) * uCover + 0.5).rgb : uFront; float rimmed = vPart > 0.5 && vPart < 1.5 ? 1.0 : 0.0; diffuseColor.rgb = vPart < 0.5 ? face : vPart < 1.5 ? mix(face, uEdge, 0.8) : uSide;"),
      "#include <emissivemap_fragment>", `
      vec3 toEye = normalize(vViewPosition), thrown = reflect(-toEye, normal);
      // A made-up room to mirror: bright above, dark at eye height, one long lamp.
      float room = 0.08 + 0.75 * pow(smoothstep(-0.15, 1.0, thrown.y), 1.6) + 0.9 * smoothstep(0.12, 0.2, thrown.y) * smoothstep(0.42, 0.3, thrown.y) + 0.25 * smoothstep(-0.55, -0.95, thrown.y);
      float facing = max(dot(normal, toEye), 0.0);
      totalEmissiveRadiance += diffuseColor.rgb * room * uMetal * (vPart < 0.5 && uPictured > 0.5 ? 0.15 : 0.6);
      totalEmissiveRadiance += (vPart < 0.5 ? face * uSelf : vec3(0.0)) + uEdge * uGlow * (rimmed * 1.5 + (vPart > 1.5 ? 0.35 : 0.12) * pow(1.0 - facing, 3.0));`);
  };
  const shade = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide, depthPacking: THREE.RGBADepthPacking });
  shade.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = swap(swap(shader.vertexShader, "void main() {", `${WARP}\nvoid main() {`), "#include <begin_vertex>", "vec3 transformed = warpLetter(letterPoint());");
  };
  const one = () => { const mesh = new THREE.Mesh(geometry, material); mesh.customDepthMaterial = shade; mesh.frustumCulled = false; return mesh; };
  const mesh = one(), twin = mirrored ? one() : undefined;
  mesh.castShadow = item.shadow !== false; mesh.receiveShadow = true;

  let sparks: THREE.Mesh | undefined;
  const count = rims.length ? Math.round(Math.max(0, Math.min(500, type.sparks))) * 4 : 0;
  if (count) {
    const many = new THREE.InstancedBufferGeometry(), put = (name: string, size: number, of: (i: number) => number[]) => many.setAttribute(name, new THREE.InstancedBufferAttribute(Float32Array.from(Array.from({ length: count }, (_, i) => of(i)).flat()), size));
    many.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); many.setIndex([0, 1, 2, 0, 2, 3]);
    const rim = (i: number) => Math.floor(stageRandom(seed, i, 700) * (rims.length / 7)) * 7;
    put("rim", 4, (i) => { const k = rim(i); return [rims[k], rims[k + 1], rims[k + 5], rims[k + 6]]; });
    put("spot", 4, (i) => { const k = rim(i); return [rims[k + 2], rims[k + 3], rims[k + 4], 0]; });
    put("line", 1, (i) => [Math.floor(stageRandom(seed, i, 701) * Math.min(4, Math.max(1, type.lines)))]);
    put("dice", 4, (i) => [stageRandom(seed, i, 702) * 91, stageRandom(seed, i, 703), stageRandom(seed, i, 704), stageRandom(seed, i, 705)]);
    many.instanceCount = count;
    sparks = new THREE.Mesh(many, new THREE.ShaderMaterial({ vertexShader: SPARK_POINT, fragmentShader: SPARK_COLOR, uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    sparks.frustumCulled = false;
  }
  return {
    mesh, mirrored: twin, sparks,
    set(now, time, picture) {
      const at = stageTypeAt(now, time), rad = Math.PI / 180;
      uniforms.uBend.value = at.bend * rad; uniforms.uArch.value = now.arch ?? 0; uniforms.uTwist.value = type.twist * rad; uniforms.uWave.value = now.wave ?? type.wave; uniforms.uWaveHz.value = type.waveSpeed;
      uniforms.uDeep.value = Math.max(2 * type.bevel + 0.002, at.depth / now.height); uniforms.uLines.value = at.lines; uniforms.uGap.value = type.spacing; uniforms.uShrink.value = type.shrink; uniforms.uSpin.value = type.spin;
      uniforms.uFall.value = at.fall; uniforms.uDelay.value = type.delay; uniforms.uEntered.value = type.enter === undefined ? 0 : 1; uniforms.uNow.value = at.now; uniforms.uOut.value = at.out;
      uniforms.uPicture.value = picture; uniforms.uPictured.value = picture ? 1 : 0;
      if (picture) { const image = picture.image as { width: number; height: number }, ratio = image.width / image.height / wide; uniforms.uCover.value.set(Math.min(1, 1 / ratio), Math.min(1, ratio)); }
      geometry.instanceCount = Math.max(1, Math.min(most, Math.ceil(at.lines - 1e-6)));
    },
  };
}
