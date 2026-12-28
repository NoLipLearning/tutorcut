/** Draws 3D titles: letters of any font cut out of a block, a studio they reflect, and finished materials. Loaded only with the 3D renderer. */
import * as THREE from "three";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { TextClip } from "../text/types";
import { title3DPose, type Title3DLook } from "../text/title-3d";
import { traceLetters } from "./letter-outlines";

type Canvas = HTMLCanvasElement | OffscreenCanvas;
type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type MakeCanvas = (width: number, height: number) => Canvas;

/** The camera stands this many frame heights away; at that distance a pixel of the title is a pixel of the frame. */
const AWAY = 1.9, TRACE_SIZE = 200, TRACE_WIDE = 6000, KEEP = 12;

/** How bright the studio is in a direction. It has a horizon, soft boxes and colored sides, which is what makes metal look like metal. */
function studio(x: number, y: number, z: number): [number, number, number] {
  const mix = (a: number, b: number, p: number) => a + (b - a) * Math.min(1, Math.max(0, p)), soft = (v: number, from: number, to: number) => { const p = Math.min(1, Math.max(0, (v - from) / (to - from))); return p * p * (3 - 2 * p); };
  const turn = Math.atan2(x, z), sky = soft(y, -0.05, 0.04), light = mix(0.3 - 0.12 * soft(-y, 0, 0.5), mix(1.2, 0.16, soft(y, 0, 0.5)), sky);
  let r = light * mix(0.85, 0.96, sky), g = light * mix(0.72, 0.98, sky), b = light * mix(0.62, 1.06, sky);
  const box = (at: number, wide: number, low: number, high: number, power: number, tint: readonly [number, number, number]) => {
    let d = Math.abs(turn - at); if (d > Math.PI) d = Math.PI * 2 - d;
    const on = (1 - soft(d, wide * 0.7, wide)) * soft(y, low - 0.06, low) * (1 - soft(y, high, high + 0.06)) * power;
    r += on * tint[0]; g += on * tint[1]; b += on * tint[2];
  };
  box(-0.55, 0.16, 0.12, 0.8, 5, [1, 0.97, 0.92]);
  box(0.75, 0.3, 0.2, 0.62, 3.4, [0.92, 0.97, 1]);
  box(-1.75, 0.3, -0.3, 0.7, 4, [1, 0.9, 0.78]);
  box(1.9, 0.25, -0.3, 0.7, 4, [0.78, 0.89, 1]);
  box(Math.PI, 0.7, 0.1, 0.6, 1.6, [1, 1, 1]);
  const top = soft(y, 0.86, 0.95) * 4;
  return [r + top, g + top, b + top];
}

function studioMap(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const W = 256, H = 128, data = new Float32Array(W * H * 4);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const up = ((j + 0.5) / H - 0.5) * Math.PI, round = ((i + 0.5) / W - 0.5) * Math.PI * 2, [r, g, b] = studio(Math.cos(up) * Math.cos(round), Math.sin(up), Math.cos(up) * Math.sin(round));
    data.set([r, g, b, 1], (j * W + i) * 4);
  }
  const map = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType);
  map.mapping = THREE.EquirectangularReflectionMapping;
  map.colorSpace = THREE.LinearSRGBColorSpace;
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const maker = new THREE.PMREMGenerator(renderer), made = maker.fromEquirectangular(map);
  maker.dispose();
  map.dispose();
  return made;
}

/** Even noise that repeats without a seam after `period` cells. */
function noise(x: number, y: number, period: number): number {
  const hash = (i: number, j: number) => { const v = Math.sin((((i % period) + period) % period) * 127.1 + (((j % period) + period) % period) * 311.7 + period * 13.7) * 43758.5453; return v - Math.floor(v); };
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v);
  return (hash(i, j) * (1 - s) + hash(i + 1, j) * s) * (1 - t) + (hash(i, j + 1) * (1 - s) + hash(i + 1, j + 1) * s) * t;
}
const cloud = (x: number, y: number, period: number): number => { let sum = 0, part = 0.5; for (let k = 0; k < 5; k++) { sum += part * noise(x * 2 ** k, y * 2 ** k, period * 2 ** k); part /= 2; } return sum; };

type Skin = "stone" | "wood" | "lava" | "steel";
const SIDE = 256;
/** Color, height and glow of a material, as squares that repeat. */
function skin(kind: Skin, make: MakeCanvas): { map?: THREE.Texture; bump: THREE.Texture; glow?: THREE.Texture } {
  const paint = (of: (u: number, v: number) => readonly [number, number, number], color: boolean): THREE.Texture => {
    const canvas = make(SIDE, SIDE), ctx = canvas.getContext("2d") as Context, image = ctx.createImageData(SIDE, SIDE);
    for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) { const [r, g, b] = of(x / SIDE, y / SIDE), i = (y * SIDE + x) * 4; image.data[i] = r * 255; image.data[i + 1] = g * 255; image.data[i + 2] = b * 255; image.data[i + 3] = 255; }
    ctx.putImageData(image, 0, 0);
    const texture = new THREE.CanvasTexture(canvas as HTMLCanvasElement);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 4;
    if (color) texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  };
  const gray = (v: number) => [v, v, v] as const;
  if (kind === "steel") return { bump: paint((u, v) => gray(0.4 + 0.35 * noise(u * 4, v * 128, 128) + 0.25 * noise(u * 8, v * 64, 64)), false) };
  if (kind === "stone") {
    const rough = (u: number, v: number) => cloud(u * 6, v * 6, 6);
    return { map: paint((u, v) => { const c = 0.42 + 0.42 * rough(u, v) + 0.1 * (noise(u * 64, v * 64, 64) - 0.5); return [c, c * 0.975, c * 0.93]; }, true), bump: paint((u, v) => gray(rough(u, v) * 0.8 + 0.2 * noise(u * 64, v * 64, 64)), false) };
  }
  if (kind === "wood") {
    const grain = (u: number, v: number) => { const ring = Math.sin((v * 7 + cloud(u * 2, v * 4, 4) * 1.4) * Math.PI * 2) * 0.5 + 0.5; return ring * 0.65 + 0.35 * noise(u * 8, v * 128, 128); };
    return { map: paint((u, v) => { const g = grain(u, v); return [0.36 + 0.3 * g, 0.2 + 0.2 * g, 0.09 + 0.11 * g]; }, true), bump: paint((u, v) => gray(grain(u, v)), false) };
  }
  // Lava: plates of rock with glowing gaps between them.
  const CELLS = 5, seeds = Array.from({ length: CELLS * CELLS }, (_, i) => [noise(i * 1.7 + 0.5, 0.5, 97), noise(0.5, i * 2.3 + 0.5, 97)]);
  const gap = (u0: number, v0: number) => {
    const u = u0 * CELLS + (cloud(u0 * 6, v0 * 6, 6) - 0.5) * 1.2, v = v0 * CELLS + (cloud(u0 * 6 + 2, v0 * 6 + 3, 6) - 0.5) * 1.2;
    let near = 9, second = 9;
    for (let j = Math.floor(v) - 1; j <= Math.floor(v) + 1; j++) for (let i = Math.floor(u) - 1; i <= Math.floor(u) + 1; i++) {
      const [a, b] = seeds[(((j % CELLS) + CELLS) % CELLS) * CELLS + (((i % CELLS) + CELLS) % CELLS)], d = Math.hypot(i + a - u, j + b - v);
      if (d < near) { second = near; near = d; } else if (d < second) second = d;
    }
    return second - near;
  };
  const hot = (u: number, v: number) => Math.max(0, 1 - gap(u, v) / 0.16) ** 1.5;
  return {
    map: paint((u, v) => { const c = 0.16 + 0.24 * cloud(u * 6, v * 6, 6); return [c * 1.1, c, c * 0.95]; }, true),
    bump: paint((u, v) => gray(Math.min(1, gap(u, v) * 2.5) * 0.7 + 0.3 * cloud(u * 6, v * 6, 6)), false),
    glow: paint((u, v) => { const h = hot(u, v); return [h, h ** 2 * 0.55, h ** 5 * 0.3]; }, true),
  };
}

/** All letters as one block with a flat front and smooth sides. `tile` is how many pixels one repeat of a material covers. */
function cutOut(shapes: readonly THREE.Shape[], depth: number, edge: number, round: number, steps: number, tile: number): THREE.BufferGeometry {
  const parts = shapes.map((shape) => {
    const { shape: outer, holes } = shape.extractPoints(1), full = Math.abs(THREE.ShapeUtils.area(outer)) - holes.reduce((sum, hole) => sum + Math.abs(THREE.ShapeUtils.area(hole)), 0);
    for (let e = edge; ; e = e > 0.2 ? e / 2 : 0) {
      const made = new THREE.ExtrudeGeometry(shape, { depth, steps: 1, curveSegments: 1, bevelEnabled: e > 0, bevelSize: e, bevelOffset: -e, bevelThickness: round * (edge > 0 ? e / edge : 1), bevelSegments: steps });
      const [caps] = made.groups, at = made.attributes.position;
      let front = 0;
      for (let i = caps.start; i < caps.start + caps.count; i += 3) front += Math.abs((at.getX(i + 1) - at.getX(i)) * (at.getY(i + 2) - at.getY(i)) - (at.getX(i + 2) - at.getX(i)) * (at.getY(i + 1) - at.getY(i))) / 4;
      // Where a letter is too thin for this edge the front folds over itself, so the edge gets smaller there.
      if (e === 0 || front <= full * 1.0005) return made;
      made.dispose();
    }
  });
  const count = (group: number) => parts.reduce((sum, part) => sum + part.groups[group].count, 0), caps = count(0), all = caps + count(1);
  const position = new Float32Array(all * 3), normal = new Float32Array(all * 3), uv = new Float32Array(all * 2), next = [0, caps];
  for (const part of parts) {
    part.groups.forEach(({ start, count: n }, group) => {
      const from = part.attributes, to = next[group], spots = (from.position.array as Float32Array).slice(start * 3, (start + n) * 3);
      position.set(spots, to * 3);
      uv.set((from.uv.array as Float32Array).slice(start * 2, (start + n) * 2), to * 2);
      if (group === 0) normal.set((from.normal.array as Float32Array).slice(start * 3, (start + n) * 3), to * 3);
      else {
        const sides = new THREE.BufferGeometry();
        sides.setAttribute("position", new THREE.BufferAttribute(spots, 3));
        const smooth = toCreasedNormals(sides, 0.75);
        normal.set(smooth.attributes.normal.array as Float32Array, to * 3);
        sides.dispose();
        smooth.dispose();
      }
      next[group] += n;
    });
    part.dispose();
  }
  // Materials repeat with the size of the letters, not with the size of the frame.
  for (let i = 0; i < uv.length; i++) uv[i] /= tile;
  const block = new THREE.BufferGeometry();
  block.setAttribute("position", new THREE.BufferAttribute(position, 3));
  block.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  block.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  block.addGroup(0, caps, 0);
  block.addGroup(caps, all - caps, 1);
  block.translate(0, 0, -depth / 2);
  return block;
}

export class Title3DRenderer {
  private studio: THREE.WebGLRenderTarget | null = null;
  private readonly skins = new Map<Skin, ReturnType<typeof skin>>();
  private readonly letters = new Map<string, THREE.BufferGeometry | null>();
  private readonly camera = new THREE.PerspectiveCamera();
  private readonly mixed: Canvas;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly make: MakeCanvas) {
    this.mixed = make(1, 1);
  }

  /** The letters as one block, in pixels of the frame, around the point the text hangs on. */
  private block(clip: TextClip): THREE.BufferGeometry | null {
    const { style } = clip, set = clip.text3d!, k = Math.min(TRACE_SIZE / Math.max(1, style.fontSize), 1e9), lines = clip.text.split("\n");
    const probe = this.make(1, 1).getContext("2d") as Context;
    const dress = (ctx: Context, scale: number) => {
      ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize * scale}px "${style.fontFamily}"`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      if ("letterSpacing" in ctx) ctx.letterSpacing = `${style.letterSpacing * scale}px`;
    };
    dress(probe, k);
    const measured = lines.map((line) => { const m = probe.measureText(line); return { width: m.width, left: m.actualBoundingBoxLeft ?? 0, right: m.actualBoundingBoxRight ?? m.width, up: m.actualBoundingBoxAscent ?? TRACE_SIZE, down: m.actualBoundingBoxDescent ?? TRACE_SIZE / 2 }; });
    // A font that has just arrived measures differently, which makes a new block.
    const key = JSON.stringify([clip.text, style.fontFamily, style.fontWeight, style.fontStyle, style.fontSize, style.letterSpacing, style.lineHeight, style.textAlign, style.verticalAlign, set.depth, set.bevelThickness, set.bevelSize, set.bevelSegments, measured]);
    const known = this.letters.get(key);
    if (known !== undefined) { this.letters.delete(key); this.letters.set(key, known); return known; }

    const step = style.fontSize * style.lineHeight, first = style.verticalAlign === "top" ? 0 : style.verticalAlign === "bottom" ? -lines.length * step : (-(lines.length - 1) * step) / 2;
    const shapes = lines.flatMap((line, row) => {
      const box = measured[row], ink = box.left + box.right;
      if (!line.trim() || !(ink > 0)) return [];
      const less = Math.min(1, TRACE_WIDE / ink), scale = k * less, canvas = this.make(Math.ceil(ink * less) + 6, Math.ceil((box.up + box.down) * less) + 6), ctx = canvas.getContext("2d", { willReadFrequently: true }) as Context;
      dress(ctx, scale);
      ctx.fillStyle = "#fff";
      ctx.fillText(line, 3 + box.left * less, 3 + box.up * less);
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height), cover = new Uint8Array(canvas.width * canvas.height);
      for (let i = 0; i < cover.length; i++) cover[i] = data[i * 4 + 3];
      const start = style.textAlign === "center" ? -box.width / 2 : style.textAlign === "right" ? -box.width : 0;
      const place = (p: { x: number; y: number }) => new THREE.Vector2((p.x + 0.5 - 3 - box.left * less) / scale + start / k, -((p.y + 0.5 - 3 - box.up * less) / scale + first + row * step));
      return traceLetters(cover, canvas.width, canvas.height).map((letter) => { const shape = new THREE.Shape(letter.outer.map(place)); shape.holes = letter.holes.map((hole) => new THREE.Path(hole.map(place))); return shape; });
    });
    const made = shapes.length ? cutOut(shapes, Math.max(1, set.depth), Math.max(0, set.bevelSize), Math.max(0, set.bevelThickness), Math.max(1, set.bevelSegments), style.fontSize * 1.1) : null;
    this.letters.set(key, made);
    for (const [old, geometry] of this.letters) { if (this.letters.size <= KEEP) break; this.letters.delete(old); geometry?.dispose(); }
    return made;
  }

  private skin(kind: Skin) {
    if (!this.skins.has(kind)) this.skins.set(kind, skin(kind, this.make));
    return this.skins.get(kind)!;
  }

  /** Front and sides. */
  private materials(look: Title3DLook, color: string, time: number): [THREE.Material, THREE.Material] {
    const metal = (tint: string, roughness: number) => new THREE.MeshStandardMaterial({ color: tint, metalness: 1, roughness });
    switch (look) {
      case "gold": return [metal("#ffc24a", 0.16), metal("#e89a25", 0.24)];
      case "chrome": return [metal("#f4f6fa", 0.06), metal("#cfd6e2", 0.12)];
      case "copper": return [metal("#f0916a", 0.2), metal("#c9643f", 0.28)];
      case "steel": {
        const of = (tint: string) => { const m = metal(tint, 0.36); m.bumpMap = this.skin("steel").bump; m.bumpScale = 0.6; return m; };
        return [of("#7f8894"), of("#5b636e")];
      }
      case "glass": {
        const of = (opacity: number) => {
          const m = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(color).lerp(new THREE.Color("#ffffff"), 0.1), metalness: 0, roughness: 0.03, ior: 1.9, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.2, transparent: true, opacity, side: THREE.FrontSide });
          // Light that glass throws back covers what is behind it, however clear the glass is.
          m.onBeforeCompile = (shader) => { shader.fragmentShader = shader.fragmentShader.replace("#include <dithering_fragment>", "#include <dithering_fragment>\n{ float rim = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 1.6); vec3 lit = gl_FragColor.rgb * 1.15 + rim * 0.55; float shine = max(lit.r, max(lit.g, lit.b)); gl_FragColor = vec4(lit, clamp(max(max(gl_FragColor.a, rim * 0.85), (shine - 0.6) * 1.1), 0.0, 1.0)); }"); };
          return m;
        };
        return [of(0.22), of(0.5)];
      }
      case "neon": {
        const tube = new THREE.Color(color), hot = tube.clone().lerp(new THREE.Color("#ffffff"), 0.6);
        return [new THREE.MeshBasicMaterial({ color: hot, toneMapped: false }), new THREE.MeshBasicMaterial({ color: tube.clone().multiplyScalar(0.75), toneMapped: false })];
      }
      case "stone": {
        const { map, bump } = this.skin("stone"), of = (tint: string) => new THREE.MeshStandardMaterial({ color: tint, map, bumpMap: bump, bumpScale: 5, metalness: 0, roughness: 0.95 });
        return [of("#ffffff"), of("#b9b3aa")];
      }
      case "wood": {
        const { map, bump } = this.skin("wood"), of = (tint: string) => new THREE.MeshPhysicalMaterial({ color: tint, map, bumpMap: bump, bumpScale: 1.6, metalness: 0, roughness: 0.55, clearcoat: 0.45, clearcoatRoughness: 0.3 });
        return [of("#ffffff"), of("#c9b7a6")];
      }
      case "lava": {
        // The heat under the plates swells and fades slowly.
        const { map, bump, glow } = this.skin("lava"), heat = 4.6 + 1.4 * Math.sin(time * 2.1), of = (tint: string) => new THREE.MeshStandardMaterial({ color: tint, map, bumpMap: bump, bumpScale: 7, metalness: 0, roughness: 0.85, emissive: "#ffffff", emissiveMap: glow, emissiveIntensity: heat });
        return [of("#ffffff"), of("#cccccc")];
      }
      default: {
        const of = (tint: THREE.Color) => new THREE.MeshPhysicalMaterial({ color: tint, metalness: 0, roughness: 0.38, clearcoat: 0.8, clearcoatRoughness: 0.06, envMapIntensity: 0.36, toneMapped: false }), front = new THREE.Color(color);
        return [of(front.clone().multiplyScalar(0.74)), of(front.clone().multiplyScalar(0.42))];
      }
    }
  }

  /** The title at this moment, ready to stand in the scene; null when the text has no letters. */
  build(clip: TextClip, width: number, height: number, time: number): THREE.Group | null {
    const geometry = this.block(clip);
    if (!geometry) return null;
    const set = clip.text3d!, { transform } = clip, away = height * AWAY, pose = title3DPose(set.move, time, clip.duration), rad = Math.PI / 180, turn = transform.rotate3d;
    const mesh = new THREE.Mesh(geometry, this.materials(set.look!, clip.style.color, time));
    mesh.position.set((transform.position.x - 0.5) * width + pose.x * height, -(transform.position.y - 0.5) * height + pose.y * height, pose.z * away);
    mesh.scale.set(transform.scale.x, transform.scale.y, (transform.scale.x + transform.scale.y) / 2);
    mesh.rotation.set((pose.rx + (turn?.x ?? 0)) * rad, (pose.ry + (turn?.y ?? 0)) * rad, (pose.rz - transform.rotation + (turn?.z ?? 0)) * rad, "ZXY");
    const group = new THREE.Group(), key = new THREE.DirectionalLight(0xfff4e6, 1.6);
    key.position.set(-0.5, 0.9, 1);
    group.add(mesh, key);
    group.userData.title3D = { glow: set.look === "neon" ? clip.style.fontSize : set.look === "lava" ? clip.style.fontSize * 0.5 : 0, glowPower: set.look === "neon" ? 1 : 0.45, opacity: transform.opacity, width, height };
    return group;
  }

  /** Draws a scene that holds a title from `build`; null when it holds something else. */
  draw(scene: THREE.Scene, canvas: Canvas): Canvas | null {
    const group = scene.children.find((child) => child.userData.title3D);
    if (!group) return null;
    const { glow, glowPower, opacity, width, height } = group.userData.title3D as { glow: number; glowPower: number; opacity: number; width: number; height: number };
    const lights = scene.children.filter((child) => child instanceof THREE.Light), { renderer, camera } = this, mapping = renderer.toneMapping, exposure = renderer.toneMappingExposure, around = scene.environment;
    this.studio ??= studioMap(renderer);
    camera.fov = (Math.atan(0.5 / AWAY) * 360) / Math.PI;
    camera.aspect = width / height;
    camera.near = height * 0.02;
    camera.far = height * AWAY * 6;
    camera.position.set(0, 0, height * AWAY);
    camera.updateProjectionMatrix();
    lights.forEach((light) => { light.visible = false; });
    scene.environment = this.studio.texture;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1;
    try {
      renderer.render(scene, camera);
    } finally {
      lights.forEach((light) => { light.visible = true; });
      scene.environment = around;
      renderer.toneMapping = mapping;
      renderer.toneMappingExposure = exposure;
    }
    if (glow <= 0 && opacity >= 1) return canvas;
    // The whole title fades as one, and light spills over its rim.
    const mixed = this.mixed;
    mixed.width = canvas.width;
    mixed.height = canvas.height;
    const ctx = mixed.getContext("2d") as Context, px = canvas.height / height;
    ctx.globalAlpha = opacity;
    if (glow > 0) {
      for (const [reach, power] of [[0.34, 0.75], [0.12, 0.9]]) {
        ctx.globalAlpha = opacity * power * glowPower;
        ctx.filter = `blur(${glow * reach * px}px)`;
        ctx.drawImage(canvas, 0, 0);
      }
      ctx.filter = "none";
      ctx.globalAlpha = opacity;
    }
    ctx.drawImage(canvas, 0, 0);
    return mixed;
  }

  /** Things that stay for the next frame. */
  owns(thing: THREE.BufferGeometry | THREE.Texture): boolean {
    if (thing instanceof THREE.BufferGeometry) return [...this.letters.values()].includes(thing);
    return [...this.skins.values()].some((one) => one.map === thing || one.bump === thing || one.glow === thing);
  }

  dispose(): void {
    this.studio?.dispose();
    for (const geometry of this.letters.values()) geometry?.dispose();
    for (const one of this.skins.values()) { one.map?.dispose(); one.bump.dispose(); one.glow?.dispose(); }
    this.letters.clear();
    this.skins.clear();
  }
}
