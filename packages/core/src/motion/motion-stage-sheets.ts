import * as THREE from "three";
import { stageItemAt, stageRandom, type MotionStage, type StageItem } from "./motion-stage";
import { stageAmountAt, stageFoldAngles, stageKeysAt, stagePulled } from "./motion-stage-acts";
import { tumble } from "./motion-stage-poses";

/** Pictures made of many parts: folded paper, slices by depth, and shards. Their points are moved every frame. */
export interface StageSheetMesh {
  readonly front: THREE.Mesh;
  /** Only folded paper has a back. */
  readonly back?: THREE.Mesh;
  /** `pictures` are the front and the back; nothing leaves the plain color. */
  readonly update: (stage: MotionStage, time: number, wide: number, pictures: readonly (THREE.Texture | null)[]) => void;
}

const DEG = Math.PI / 180;
const standing = (stage: MotionStage, item: StageItem, time: number): THREE.Matrix4 => {
  const { position, rotation } = item.keys?.length ? stageKeysAt(item, time) : stageItemAt(stage, item, time);
  return new THREE.Matrix4().compose(new THREE.Vector3(...position), new THREE.Quaternion().setFromEuler(new THREE.Euler(rotation[0] * DEG, rotation[1] * DEG, rotation[2] * DEG)), new THREE.Vector3(1, 1, 1));
};
const show = (material: THREE.MeshBasicMaterial, picture: THREE.Texture | null, blank: THREE.Texture) => { material.map = picture ?? blank; };
const tintOf = (item: StageItem) => new THREE.Color(item.color ?? "#ffffff").multiplyScalar(item.strength ?? 1);

function folded(item: StageItem, blank: THREE.Texture): StageSheetMesh {
  const parts = Math.max(2, item.sheet!.parts), shape = new THREE.BufferGeometry(), index: number[] = [], fronts: number[] = [], backs: number[] = [];
  for (let i = 0; i < parts; i++) {
    const a = i / parts, b = (i + 1) / parts, at = i * 4;
    fronts.push(a, 0, b, 0, b, 1, a, 1);
    // Seen from behind, the row of panels runs the other way.
    backs.push(1 - a, 0, 1 - b, 0, 1 - b, 1, 1 - a, 1);
    index.push(at, at + 1, at + 2, at, at + 2, at + 3);
  }
  const at = new THREE.BufferAttribute(new Float32Array(parts * 12), 3), shade = new THREE.BufferAttribute(new Float32Array(parts * 12), 3);
  shape.setIndex(index); shape.setAttribute("position", at); shape.setAttribute("color", shade); shape.setAttribute("uv", new THREE.Float32BufferAttribute(fronts, 2));
  const behind = new THREE.BufferGeometry();
  behind.setIndex(index); behind.setAttribute("position", at); behind.setAttribute("color", shade); behind.setAttribute("uv", new THREE.Float32BufferAttribute(backs, 2));
  const side = (which: THREE.Side, geometry: THREE.BufferGeometry) => { const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: which, map: blank, vertexColors: true, color: tintOf(item) })); mesh.frustumCulled = false; mesh.castShadow = item.shadow !== false; mesh.matrixAutoUpdate = false; return mesh; };
  const front = side(THREE.FrontSide, shape), back = side(THREE.BackSide, behind);
  return {
    front, back,
    update: (stage, time, wide, pictures) => {
      const page = Math.max(0, stageAmountAt(item.sheet!.keys, time)), angles = stageFoldAngles(parts, page), part = page - Math.floor(page), over = 4 * part * (1 - part) * 0.25, step = wide / parts;
      const xs = [0], zs = [0];
      angles.forEach((angle, i) => { const a = angle * DEG * (i % 2 ? -1 : 1); xs.push(xs[i] + Math.cos(a) * step); zs.push(zs[i] - Math.sin(a) * step); });
      // The turned part lies in front of the rest while both are flat.
      const turned = (i: number) => (angles[Math.min(parts - 1, i)] + angles[Math.max(0, i - 1)]) / 360 - Math.floor(page);
      const middle = (Math.min(...xs) + Math.max(...xs)) / 2, deep = zs.reduce((a, b) => a + b, 0) / zs.length;
      for (let i = 0; i < parts; i++) {
        const a = angles[i] * DEG, flat = Math.abs(Math.cos(a)), light = 0.32 + 0.68 * flat + 0.22 * Math.sin(a) * (i % 2 ? -1 : 1) * (1 - flat);
        [[i, 0], [i + 1, 0], [i + 1, 1], [i, 1]].forEach(([j, y], k) => { at.setXYZ(i * 4 + k, xs[j] - middle, y * item.height, zs[j] - deep + over * turned(j)); shade.setXYZ(i * 4 + k, light, light, light); });
      }
      at.needsUpdate = shade.needsUpdate = true;
      const place = standing(stage, item, time);
      [front, back].forEach((mesh, i) => { mesh.matrix.copy(place); mesh.matrixWorldNeedsUpdate = true; show(mesh.material as THREE.MeshBasicMaterial, pictures[i] ?? null, blank); });
    },
  };
}

function shattered(item: StageItem, blank: THREE.Texture, seed: number): StageSheetMesh {
  const aspect = item.aspect ?? 1, down = Math.max(2, Math.round(Math.sqrt(item.sheet!.parts / 2 / aspect))), across = Math.max(2, Math.round(item.sheet!.parts / 2 / down));
  const corner = (x: number, y: number): readonly [number, number] => [(x + (x > 0 && x < across ? (stageRandom(seed, x * 131 + y, 71) - 0.5) * 0.8 : 0)) / across, (y + (y > 0 && y < down ? (stageRandom(seed, x * 131 + y, 72) - 0.5) * 0.8 : 0)) / down];
  const flat: number[] = [];
  for (let y = 0; y < down; y++) for (let x = 0; x < across; x++) {
    const a = corner(x, y), b = corner(x + 1, y), c = corner(x + 1, y + 1), d = corner(x, y + 1);
    for (const one of stageRandom(seed, x, y + 700) < 0.5 ? [a, b, c, a, c, d] : [a, b, d, b, c, d]) flat.push(...one);
  }
  const shape = new THREE.BufferGeometry(), points = flat.length / 2, at = new THREE.BufferAttribute(new Float32Array(points * 3), 3);
  shape.setAttribute("position", at); shape.setAttribute("uv", new THREE.Float32BufferAttribute(flat, 2));
  const front = new THREE.Mesh(shape, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, map: blank, color: tintOf(item) }));
  front.frustumCulled = false; front.castShadow = item.shadow !== false;
  return {
    front,
    update: (stage, time, wide, pictures) => {
      const place = standing(stage, item, time), corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], middle = new THREE.Vector3(), turn = new THREE.Quaternion();
      for (let i = 0; i < points; i += 3) {
        corners.forEach((one, k) => one.set((flat[(i + k) * 2] - 0.5) * wide, flat[(i + k) * 2 + 1] * item.height, 0).applyMatrix4(place));
        middle.copy(corners[0]).add(corners[1]).add(corners[2]).divideScalar(3);
        const pulled = stage.pull && !item.fixed ? stagePulled(stage.pull, [middle.x, middle.y, middle.z], time) : null;
        if (pulled?.fall) tumble(i, seed, pulled.fall * 9, turn);
        corners.forEach((one, k) => {
          if (pulled?.fall) one.sub(middle).applyQuaternion(turn).multiplyScalar((1 - pulled.fall) ** 0.8).add(new THREE.Vector3(...pulled.at));
          at.setXYZ(i + k, one.x, one.y, one.z);
        });
      }
      at.needsUpdate = true;
      show(front.material as THREE.MeshBasicMaterial, pictures[0] ?? null, blank);
    },
  };
}

const SLICE = `
attribute float slice; varying vec2 vUv; varying float vSlice; uniform float uOpen, uSpread;
void main() {
  vUv = uv; vSlice = slice;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy, (slice - 0.72) * uSpread * uOpen + slice * 0.004, 1.0);
}`;
const SLICES = `
varying vec2 vUv; varying float vSlice; uniform sampler2D map, uDeep; uniform vec3 uTint, uRim; uniform float uCount, uOpen;
void main() {
  vec3 c = texture2D(map, vUv).rgb; float own = clamp(texture2D(uDeep, vUv).r * 0.9 + dot(c, vec3(0.3, 0.59, 0.11)) * 0.1, 0.0, 0.9999);
  // Every point of the picture belongs to one slice, and a little to its neighbors, so no cracks show from the front.
  float off = abs(own * uCount - (vSlice * (uCount - 1.0) + 0.5));
  if (off > 0.53 + 0.57 * uOpen) discard;
  gl_FragColor = vec4(c * uTint + uRim * uOpen * smoothstep(0.55, 1.1, off) * (0.25 + c), 1.0);
}`;

/** How near every part of a picture probably is: what is low, central and bright comes forward. Spread evenly, so every slice gets its share. */
function nearness(picture: THREE.Texture | null, into: THREE.DataTexture): void {
  const { width, height } = into.image, count = width * height, data = into.image.data as Uint8Array, light = new Float32Array(count).fill(0.5);
  const image = picture?.image as CanvasImageSource | undefined;
  if (image) {
    const canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(width, height) : Object.assign(document.createElement("canvas"), { width, height }), ctx = canvas.getContext("2d", { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D;
    ctx.imageSmoothingQuality = "high"; ctx.filter = "blur(1.5px)"; ctx.drawImage(image, 0, 0, width, height);
    const seen = ctx.getImageData(0, 0, width, height).data;
    for (let i = 0; i < count; i++) light[i] = (seen[i * 4] * 0.3 + seen[i * 4 + 1] * 0.59 + seen[i * 4 + 2] * 0.11) / 255;
  }
  const score = light.map((one, i) => { const x = (i % width) / width - 0.5, y = Math.floor(i / width) / height; return one * 0.75 + y * 0.6 - Math.hypot(x, y - 0.55) * 0.5; });
  const order = Array.from(score.keys()).sort((a, b) => score[a] - score[b] || a - b);
  // The picture runs from the top down, the texture from the bottom up.
  order.forEach((i, rank) => { data[(height - 1 - Math.floor(i / width)) * width + (i % width)] = Math.round((rank / Math.max(1, count - 1)) * 255); });
  into.needsUpdate = true;
}

function sliced(item: StageItem, blank: THREE.Texture, maps: THREE.Texture[]): StageSheetMesh {
  const parts = Math.max(2, item.sheet!.parts), shape = new THREE.InstancedBufferGeometry(), plain = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  shape.setIndex(plain.index); shape.setAttribute("position", plain.attributes.position); shape.setAttribute("uv", plain.attributes.uv);
  shape.setAttribute("slice", new THREE.InstancedBufferAttribute(Float32Array.from({ length: parts }, (_, i) => i / (parts - 1)), 1));
  shape.instanceCount = parts;
  const across = 128, deep = new THREE.DataTexture(new Uint8Array(across * 72), across, 72, THREE.RedFormat);
  deep.minFilter = deep.magFilter = THREE.LinearFilter; maps.push(deep);
  const uniforms = { map: { value: blank }, uDeep: { value: deep }, uTint: { value: tintOf(item) }, uRim: { value: new THREE.Color(item.edge?.[0] ?? "#8fc7ff") }, uCount: { value: parts }, uOpen: { value: 0 }, uSpread: { value: item.sheet!.spread ?? 8 } };
  const front = new THREE.Mesh(shape, new THREE.ShaderMaterial({ vertexShader: SLICE, fragmentShader: SLICES, uniforms, side: THREE.DoubleSide, toneMapped: false }));
  front.frustumCulled = false; front.matrixAutoUpdate = false;
  let known: THREE.Texture | null | undefined;
  return {
    front,
    update: (stage, time, wide, pictures) => {
      const picture = pictures[0] ?? null;
      if (known !== picture) { nearness(picture, deep); known = picture; }
      uniforms.map.value = picture ?? blank; uniforms.uOpen.value = stageAmountAt(item.sheet!.keys, time);
      front.matrix.copy(standing(stage, item, time)).scale(new THREE.Vector3(wide, item.height, 1)); front.matrixWorldNeedsUpdate = true;
    },
  };
}

export function sheetMesh(item: StageItem, blank: THREE.Texture, seed: number, maps: THREE.Texture[]): StageSheetMesh {
  const kind = item.sheet!.kind;
  return kind === "fold" ? folded(item, blank) : kind === "layers" ? sliced(item, blank, maps) : shattered(item, blank, seed);
}
