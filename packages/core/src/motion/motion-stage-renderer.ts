import * as THREE from "three";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { isBent, stageBend, stageCameraAt, stageFrame, stageItemAt, stageLightAt, stagePick, stageRandom, type MotionStage, type StageDebris, type StageItem } from "./motion-stage";

export interface MotionStageRenderInput {
  readonly stage: MotionStage;
  readonly time: number;
  readonly frameRate: number;
  readonly width: number;
  readonly height: number;
  readonly picture: (assetId: string) => Promise<CanvasImageSource | null>;
  /** True for footage: its picture is different every frame. */
  readonly moving?: (assetId: string) => boolean;
}

type Canvas = OffscreenCanvas | HTMLCanvasElement;
interface Skin { readonly texture: THREE.CanvasTexture; readonly aspect: number; readonly moment?: number }
interface Piece { readonly front: THREE.Mesh; readonly sides?: THREE.InstancedMesh; readonly mirrored?: THREE.Mesh }

const DEG = Math.PI / 180, LONGEST = 1600, KEEP = 60, FONT = '900 400px Inter, "Arial Black", Arial, sans-serif';
const canvasOf = (width: number, height: number): Canvas => {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  return canvas;
};
const context = (canvas: Canvas) => canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
const sizeOf = (image: CanvasImageSource): [number, number] => {
  const any = image as unknown as { naturalWidth?: number; naturalHeight?: number; videoWidth?: number; videoHeight?: number; width: number; height: number };
  return [any.naturalWidth || any.videoWidth || any.width || 1, any.naturalHeight || any.videoHeight || any.height || 1];
};
const isTint = (color: string | undefined) => color !== undefined && !/^#f{3,8}$/i.test(color);

const SCREEN = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";

/** Blur by distance: every point gathers what is around it, as far as it is out of focus. */
const FOCUS = `
varying vec2 vUv; uniform sampler2D tPicture, tDepth; uniform vec2 uSize; uniform float uNear, uFar, uFocus, uReach;
float far(vec2 p) { float d = texture2D(tDepth, p).x; return uNear * uFar / (uFar - d * (uFar - uNear)); }
float soft(float z) { return clamp(abs(1.0 - uFocus / z) - 0.06, 0.0, 1.0) * uReach; }
void main() {
  float z = far(vUv), own = soft(z); vec3 sum = texture2D(tPicture, vUv).rgb; float total = 1.0;
  if (uReach > 0.5) for (int i = 1; i < 56; i++) {
    float r = sqrt(float(i) / 56.0) * uReach, a = float(i) * 2.39996;
    vec2 p = vUv + vec2(cos(a), sin(a)) * r / uSize;
    float pz = far(p), theirs = soft(pz);
    // Something sharp or further away does not spill over a nearer thing.
    float reach = pz > z ? min(theirs, own) : theirs;
    float w = smoothstep(r - 1.0, r + 1.0, reach);
    sum += texture2D(tPicture, p).rgb * w; total += w;
  }
  gl_FragColor = vec4(sum / total, 1.0);
}`;

/** Light rays, then the look of a lens and film, and light to screen numbers. */
const FINISH = `
varying vec2 vUv; uniform sampler2D tPicture; uniform vec2 uSize, uFrom; uniform float uRays, uGrain, uVignette, uFrame;
float dots(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uFrame * 3.17) * 43758.5453); }
void main() {
  vec3 c = texture2D(tPicture, vUv).rgb;
  if (uRays > 0.0) {
    vec2 step_ = (uFrom - vUv) * 0.94 / 48.0, p = vUv + step_ * dots(floor(vUv * uSize) * 0.731); vec3 beam = vec3(0.0); float fade = 1.0;
    for (int i = 0; i < 48; i++) {
      vec3 s = texture2D(tPicture, clamp(p, 0.001, 0.999)).rgb;
      beam += max(s - 0.45, 0.0) * fade; fade *= 0.972; p += step_;
    }
    c += min(beam / 48.0, vec3(1.6)) * uRays * 1.7;
  }
  vec2 q = vUv - 0.5; c *= 1.0 - uVignette * smoothstep(0.18, 0.62, dot(q, q) * 1.55);
  float top = max(c.r, max(c.g, c.b));
  c += max(top - 1.0, 0.0) * 0.22;
  c = mix(c, 0.72 + 0.28 * tanh((c - 0.72) / 0.5), step(0.72, c));
  c = mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  float cell = max(1.0, uSize.y / 720.0);
  c += (dots(floor(vUv * uSize / cell)) - 0.5) * uGrain * 0.11;
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

/** Draws a MotionStage. One is kept per MotionRenderer; every frame depends only on the stage and the time. */
export class MotionStageRenderer {
  private canvas: Canvas | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private skins = new Map<string, Skin>();
  private built: { key: string; scene: THREE.Scene; pieces: Map<string, Piece>; lights: THREE.SpotLight[]; ambient: THREE.AmbientLight; floor?: THREE.Mesh; debris: THREE.InstancedMesh[] } | null = null;
  private drawn: THREE.WebGLRenderTarget | null = null;
  private focused: THREE.WebGLRenderTarget | null = null;
  private bloom: UnrealBloomPass | null = null;
  private readonly plane = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  private readonly camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
  private readonly flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly screen = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private focusPass: THREE.ShaderMaterial | null = null;
  private finishPass: THREE.ShaderMaterial | null = null;
  private font: Promise<unknown> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private failed = false;

  /** Frames are drawn one at a time: they share the scene. `use` gets the picture before the next one starts. */
  render(input: MotionStageRenderInput, use: (picture: Canvas) => void): Promise<boolean> {
    const run = this.queue.then(() => this.draw(input, use));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private ensure(width: number, height: number): THREE.WebGLRenderer | null {
    if (this.failed) return null;
    if (!this.renderer) {
      try {
        this.canvas = canvasOf(width, height);
        this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas as HTMLCanvasElement, antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
      } catch (error) {
        console.warn("[MotionStage] This computer cannot draw 3D scenes:", error);
        this.failed = true;
        return null;
      }
      this.canvas.addEventListener("webglcontextlost", () => this.drop());
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.toneMapping = THREE.NoToneMapping;
      this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
      const pass = (fragmentShader: string, uniforms: Record<string, unknown>) =>
        new THREE.ShaderMaterial({ vertexShader: SCREEN, fragmentShader, uniforms: Object.fromEntries(Object.entries(uniforms).map(([key, value]) => [key, { value }])), depthTest: false, depthWrite: false, toneMapped: false });
      this.focusPass = pass(FOCUS, { tPicture: null, tDepth: null, uSize: new THREE.Vector2(), uNear: 0.1, uFar: 200, uFocus: 5, uReach: 0 });
      this.finishPass = pass(FINISH, { tPicture: null, uSize: new THREE.Vector2(), uFrom: new THREE.Vector2(), uRays: 0, uGrain: 0, uVignette: 0, uFrame: 0 });
      this.bloom = new UnrealBloomPass(new THREE.Vector2(width, height), 1, 0.6, 0.75);
    }
    if (!this.drawn || this.drawn.width !== width || this.drawn.height !== height) {
      this.drawn?.dispose(); this.drawn?.depthTexture?.dispose(); this.focused?.dispose();
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(width, height, false);
      this.drawn = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(width, height, THREE.UnsignedIntType) });
      this.focused = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, depthBuffer: false });
      this.bloom!.setSize(width, height);
    }
    return this.renderer;
  }

  private async draw(input: MotionStageRenderInput, use: (picture: Canvas) => void): Promise<boolean> {
    const { stage, time } = input, frame = stageFrame(time, input.frameRate);
    this.font ??= typeof document !== "undefined" && document.fonts ? document.fonts.load(FONT, "Ab").catch(() => undefined) : Promise.resolve();
    await this.font;
    const stepOf = (every: number | undefined) => Math.floor(frame / Math.max(1, every ?? 1));
    const skins = await Promise.all(stage.items.map((item, i) => this.skin(item, item.assets?.[stagePick(item.assets.length, stepOf(item.every), stage.seed + i * 17)], input)));
    const thrown = await Promise.all(stage.lights.map((light, i) => {
      const id = light.assets?.[stagePick(light.assets.length, stepOf(light.every), stage.seed + 500 + i)];
      return id ? this.slide(id, input) : null;
    }));
    const renderer = this.ensure(input.width, input.height);
    if (!renderer || !this.canvas) return false;
    const built = this.scene(stage), turn = (stage.rainbow ?? 0) * time;

    stage.items.forEach((item, i) => {
      const piece = built.pieces.get(item.id), skin = skins[i];
      if (!piece) return;
      const words = item.words !== undefined || (item.assets?.length ?? 0) > 0;
      const shown = !words || skin !== null, at = stageItemAt(stage, item, time);
      const wide = item.height * (skin && (item.words !== undefined || item.aspect === undefined || (item.assets?.length ?? 0) > 1) ? skin.aspect : (item.aspect ?? skin?.aspect ?? 1));
      if (isBent(item)) this.bend(piece.front.geometry, item, wide, time);
      for (const mesh of [piece.front, piece.sides, piece.mirrored]) {
        if (!mesh) continue;
        const flip = mesh === piece.mirrored ? -1 : 1;
        mesh.visible = shown;
        mesh.position.set(at.position[0], at.position[1] * flip, at.position[2]);
        mesh.rotation.set(at.rotation[0] * DEG * flip, at.rotation[1] * DEG, at.rotation[2] * DEG * flip);
        mesh.scale.set(wide, item.height * flip, 1);
        const material = mesh.material as THREE.MeshBasicMaterial;
        if (skin && material.map !== skin.texture) material.map = skin.texture;
        if (stage.rainbow && item.words !== undefined && mesh !== piece.sides) material.color.set(item.color ?? "#ffffff").lerp(new THREE.Color().setHSL((turn + 0.5) % 1, 1, 0.6), 0.7).multiplyScalar(item.strength ?? 1);
      }
    });
    stage.lights.forEach((light, i) => {
      const lamp = built.lights[i];
      lamp.color.set(light.color);
      if (stage.rainbow) lamp.color.setHSL((turn + i * 0.33) % 1, 1, 0.55);
      lamp.intensity = stageLightAt(stage, i, frame);
      lamp.map = thrown[i];
    });
    built.ambient.color.set(stage.ambientColor ?? "#ffffff");
    if (stage.rainbow) built.ambient.color.setHSL((turn + 0.15) % 1, 0.7, 0.6);
    if (built.floor && stage.floor?.kind === "tiles") this.tiles(built.floor, stage, frame, turn);
    (stage.debris ?? []).forEach((debris, i) => this.scatter(built.debris[i], debris, stage.seed + i * 101, time));

    const view = stageCameraAt(stage, time), camera = this.camera;
    camera.fov = view.fov; camera.aspect = input.width / input.height;
    camera.position.set(...view.position); camera.up.set(0, 1, 0); camera.lookAt(...view.target); camera.rotateZ(view.roll * DEG);
    camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);

    renderer.setRenderTarget(this.drawn); renderer.clear(); renderer.render(built.scene, camera);
    const focus = this.focusPass!.uniforms, finish = this.finishPass!.uniforms, size = [input.width, input.height] as const;
    focus.tPicture.value = this.drawn!.texture; focus.tDepth.value = this.drawn!.depthTexture; focus.uSize.value.set(...size);
    focus.uFocus.value = Math.max(0.2, view.focus); focus.uReach.value = (stage.blur ?? 0) * input.height * 0.034;
    this.pass(renderer, this.focusPass!, this.focused);
    if (stage.glow) {
      this.bloom!.strength = stage.glow * 0.7;
      this.bloom!.render(renderer, null as unknown as THREE.WebGLRenderTarget, this.focused!, 0, false);
    }
    finish.tPicture.value = this.focused!.texture; finish.uSize.value.set(...size); finish.uFrame.value = frame % 997;
    finish.uGrain.value = stage.grain ?? 0; finish.uVignette.value = stage.vignette ?? 0;
    const from = stage.raysFrom && new THREE.Vector3(...stage.raysFrom).project(camera), ahead = from && Math.abs(from.z) <= 1;
    finish.uRays.value = ahead ? (stage.rays ?? 0) : 0;
    if (ahead) finish.uFrom.value.set(from.x / 2 + 0.5, from.y / 2 + 0.5);
    this.pass(renderer, this.finishPass!, null);
    use(this.canvas);
    return true;
  }

  private pass(renderer: THREE.WebGLRenderer, material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.screen.material = material;
    this.screen.frustumCulled = false;
    renderer.setRenderTarget(target);
    renderer.render(this.screen, this.flat);
  }

  /** The parts of the stage that stay the same from frame to frame. */
  private scene(stage: MotionStage) {
    const key = JSON.stringify([stage.items, stage.lights, stage.debris, stage.floor, stage.background, stage.mist, stage.mistColor, stage.ambient, stage.seed]);
    if (this.built?.key === key) return this.built;
    this.clear();
    const scene = new THREE.Scene(), air = new THREE.Color(stage.background).lerp(new THREE.Color(stage.mistColor ?? "#808080"), (stage.mist ?? 0) * 0.5);
    scene.background = air;
    if (stage.mist) scene.fog = new THREE.FogExp2(air, stage.mist * 0.085);
    const ambient = new THREE.AmbientLight(0xffffff, (stage.ambient ?? 0.3) * 3);
    scene.add(ambient);
    const mirrored = stage.floor?.kind === "mirror" || stage.floor?.kind === "tiles", pieces = new Map<string, Piece>();
    for (const item of stage.items) pieces.set(item.id, this.piece(scene, item, mirrored));
    const lights = stage.lights.map((light) => {
      const lamp = new THREE.SpotLight(light.color, light.strength, 0, (light.angle ?? 35) * DEG, light.assets?.length ? 0.25 : 0.7, 2);
      lamp.position.set(...light.position); lamp.target.position.set(...light.target);
      // A light only throws a picture when it also casts shadows.
      lamp.castShadow = light.shadow === true || (light.assets?.length ?? 0) > 0;
      lamp.shadow.mapSize.set(2048, 2048); lamp.shadow.bias = -0.0008; lamp.shadow.normalBias = 0.02; lamp.shadow.radius = 3; lamp.shadow.camera.near = 0.5; lamp.shadow.camera.far = 60;
      scene.add(lamp, lamp.target);
      return lamp;
    });
    let floor: THREE.Mesh | undefined;
    if (stage.floor) {
      const tiles = stage.floor.kind === "tiles";
      floor = new THREE.Mesh(new THREE.PlaneGeometry(tiles ? 40 : 160, tiles ? 40 : 160).rotateX(-Math.PI / 2),
        tiles ? new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.62 })
          : new THREE.MeshStandardMaterial({ color: stage.floor.color, roughness: 0.92, transparent: mirrored, opacity: mirrored ? 0.72 : 1 }));
      floor.receiveShadow = true;
      scene.add(floor);
    }
    const debris = (stage.debris ?? []).map((one) => {
      const count = Math.round({ lines: 420, shards: 160, rain: 900, dust: 320 }[one.kind] * Math.max(0, Math.min(1, one.amount)));
      const geometry = one.kind === "shards" ? new THREE.CircleGeometry(1, 3) : one.kind === "dust" ? new THREE.CircleGeometry(1, 8) : new THREE.BoxGeometry(1, 1, 1);
      const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), Math.max(1, count));
      mesh.count = count; mesh.castShadow = false; mesh.frustumCulled = false;
      const bright = one.kind === "lines" ? 2.2 : 1;
      for (let i = 0; i < count; i++) mesh.setColorAt(i, new THREE.Color(one.colors[Math.floor(stageRandom(stage.seed, i, 60) * one.colors.length)] ?? "#ffffff").multiplyScalar(bright * (0.4 + stageRandom(stage.seed, i, 61))));
      scene.add(mesh);
      return mesh;
    });
    this.built = { key, scene, pieces, lights, ambient, floor, debris };
    return this.built;
  }

  /** Moves the points of a bent item's own sheet; its sides and its reflection share it. */
  private bend(sheet: THREE.BufferGeometry, item: StageItem, wide: number, time: number): void {
    const at = sheet.attributes.position as THREE.BufferAttribute, uv = sheet.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < at.count; i++) {
      const [x, y, z] = stageBend(item, uv.getX(i) - 0.5, time);
      at.setXYZ(i, x, uv.getY(i) + y, z * wide);
    }
    at.needsUpdate = true;
  }

  private piece(scene: THREE.Scene, item: StageItem, mirrored: boolean): Piece {
    const strength = item.strength ?? 1, tint = new THREE.Color(item.color ?? "#ffffff"), pictured = item.words !== undefined || (item.assets?.length ?? 0) > 0;
    // A cut-out edge: hard for the shadow and the depth, smoothed by the extra samples per pixel.
    const cut = { side: THREE.DoubleSide, map: pictured ? BLANK() : null, ...(pictured ? { alphaTest: 0.5, alphaToCoverage: true } : {}) };
    const skin = () => (item.look === "glow" || item.look === "shape"
      ? new THREE.MeshBasicMaterial({ ...cut, color: tint.clone().multiplyScalar(strength) })
      : new THREE.MeshStandardMaterial({ ...cut, color: tint.clone().multiplyScalar(strength), roughness: 0.88 }));
    const sheet = isBent(item) ? new THREE.PlaneGeometry(1, 1, 64, 1) : this.plane;
    const front = new THREE.Mesh(sheet, skin());
    front.frustumCulled = sheet === this.plane;
    front.castShadow = item.shadow !== false; front.receiveShadow = true;
    scene.add(front);
    let sides: THREE.InstancedMesh | undefined;
    if (item.depth && pictured) {
      const layers = Math.max(2, Math.min(28, Math.ceil(item.depth / 0.028)));
      sides = new THREE.InstancedMesh(sheet, item.look === "shape" ? skin() : new THREE.MeshBasicMaterial({ ...cut, color: item.edge?.length ? new THREE.Color("#ffffff") : tint.clone().multiplyScalar(item.look === "glow" ? 0.16 : 0.05) }), layers);
      if (item.edge?.length) for (let i = 0; i < layers; i++) {
        const along = (i / Math.max(1, layers - 1)) * (item.edge.length - 1), k = Math.min(item.edge.length - 2, Math.floor(along));
        sides.setColorAt(i, k < 0 ? new THREE.Color(item.edge[0]) : new THREE.Color(item.edge[k]).lerp(new THREE.Color(item.edge[k + 1]), along - k));
      }
      for (let i = 0; i < layers; i++) sides.setMatrixAt(i, new THREE.Matrix4().makeTranslation(0, 0, (-item.depth * (i + 1)) / layers));
      sides.frustumCulled = false;
      scene.add(sides);
    }
    let twin: THREE.Mesh | undefined;
    if (mirrored) { twin = new THREE.Mesh(sheet, skin()); twin.frustumCulled = front.frustumCulled; scene.add(twin); }
    return { front, sides, mirrored: twin };
  }

  private scatter(mesh: THREE.InstancedMesh, debris: StageDebris, seed: number, time: number): void {
    const put = new THREE.Object3D(), long = debris.kind === "lines" ? 70 : debris.kind === "shards" ? 40 : 18, near = debris.kind === "dust" ? 1.5 : 5;
    for (let i = 0; i < mesh.count; i++) {
      const r = (n: number) => stageRandom(seed, i, n), wrap = (value: number, size: number) => ((value % size) + size) % size;
      put.rotation.set(0, 0, 0);
      if (debris.kind === "rain") {
        put.position.set((r(1) - 0.5) * 16, 9 - wrap(r(2) * 10 + time * debris.speed * (0.8 + r(4) * 0.4), 10), 4 - r(3) * 14);
        put.scale.set(0.006, 0.35 + r(5) * 0.3, 0.006);
      } else if (debris.kind === "dust") {
        put.position.set((r(1) - 0.5) * 14 + Math.sin(time * 0.6 + r(6) * 6.283) * 0.3, r(2) * 6 - 0.8, near - wrap(long * r(3) - time * debris.speed * (0.5 + r(4)), long));
        put.scale.setScalar(0.005 + r(5) ** 3 * 0.018);
      } else {
        const angle = r(1) * 6.283, away = 1.3 + r(2) ** 1.6 * 11;
        put.position.set(Math.cos(angle) * away, Math.sin(angle) * away, near - wrap(long * r(3) - time * debris.speed * (0.7 + r(4) * 0.6), long));
        if (debris.kind === "lines") put.scale.set(0.012 + r(5) * 0.02, 0.012 + r(5) * 0.02, 1.5 + r(6) * 6);
        else { put.scale.setScalar(0.06 + r(5) ** 2 * 0.32); put.rotation.set(r(6) * 6.283 + time * (1 + r(7) * 4), r(8) * 6.283 + time * (r(9) - 0.5) * 6, 0); }
      }
      put.updateMatrix(); mesh.setMatrixAt(i, put.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  private tiles(floor: THREE.Mesh, stage: MotionStage, frame: number, turn: number): void {
    const material = floor.material as THREE.MeshBasicMaterial, side = 40, cell = 16;
    if (!material.map) {
      const texture = new THREE.CanvasTexture(canvasOf(side * cell, side * cell) as HTMLCanvasElement);
      texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8;
      material.map = texture; material.needsUpdate = true;
    }
    const texture = material.map as THREE.CanvasTexture, ctx = context(texture.image as Canvas), step = Math.floor(frame / 8), color = new THREE.Color();
    ctx.fillStyle = "#020203"; ctx.fillRect(0, 0, side * cell, side * cell);
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
      const lit = stageRandom(stage.seed + step, x, y);
      if (stage.rainbow) color.setHSL((turn + stageRandom(stage.seed, x, y + 90) * 0.35) % 1, 1, 0.08 + lit ** 3 * 0.55);
      else color.set(stage.floor!.color).multiplyScalar(0.05 + lit ** 3);
      ctx.fillStyle = `#${color.getHexString()}`; ctx.fillRect(x * cell + 1, y * cell + 1, cell - 2, cell - 2);
    }
    texture.needsUpdate = true;
  }

  /** The picture of an item: its cut-out, its words, or a picture showing only inside the words. */
  private async skin(item: StageItem, assetId: string | undefined, input: MotionStageRenderInput): Promise<Skin | null> {
    if (item.words === undefined && !assetId) return null;
    const flat = item.look === "shape", gray = !flat && item.words === undefined && isTint(item.color), key = JSON.stringify([item.words, assetId, flat, gray]);
    const moment = assetId && input.moving?.(assetId) ? input.time : undefined, kept = this.keep(key, moment);
    if (kept) return kept;
    const image = assetId ? await input.picture(assetId) : null;
    if (assetId && !image && item.words === undefined) return null;
    let canvas: Canvas;
    if (item.words !== undefined) {
      const ruler = context(canvasOf(4, 4));
      ruler.font = FONT;
      const box = ruler.measureText(item.words), pad = 6;
      const width = Math.max(8, Math.ceil(box.actualBoundingBoxLeft + box.actualBoundingBoxRight)) + pad * 2, height = Math.max(8, Math.ceil(box.actualBoundingBoxAscent + box.actualBoundingBoxDescent)) + pad * 2;
      const scale = Math.min(1, 4096 / width);
      canvas = canvasOf(Math.ceil(width * scale), Math.ceil(height * scale));
      const ctx = context(canvas);
      ctx.scale(scale, scale); ctx.font = FONT; ctx.fillStyle = "#fff";
      ctx.fillText(item.words, box.actualBoundingBoxLeft + pad, box.actualBoundingBoxAscent + pad);
      if (image && !flat) {
        const [w, h] = sizeOf(image), cover = Math.max(width / w, height / h);
        ctx.globalCompositeOperation = "source-in";
        ctx.drawImage(image, (width - w * cover) / 2, (height - h * cover) / 2, w * cover, h * cover);
      }
    } else {
      const [w, h] = sizeOf(image!), scale = Math.min(1, LONGEST / Math.max(w, h));
      canvas = canvasOf(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
      const ctx = context(canvas);
      if (gray) ctx.filter = "grayscale(1) contrast(1.35)";
      ctx.drawImage(image!, 0, 0, canvas.width, canvas.height);
      if (flat) { ctx.globalCompositeOperation = "source-in"; ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height); }
    }
    if (moment !== undefined) (image as Partial<ImageBitmap> | null)?.close?.();
    return this.store(key, canvas, moment);
  }

  /** A picture for a light to throw: square, because the beam is round. */
  private async slide(assetId: string, input: MotionStageRenderInput): Promise<THREE.Texture | null> {
    const key = `slide:${assetId}`, moment = input.moving?.(assetId) ? input.time : undefined, kept = this.keep(key, moment);
    if (kept) return kept.texture;
    const image = await input.picture(assetId);
    if (!image) return null;
    const [w, h] = sizeOf(image), cover = Math.max(768 / w, 768 / h), canvas = canvasOf(768, 768);
    context(canvas).drawImage(image, (768 - w * cover) / 2, (768 - h * cover) / 2, w * cover, h * cover);
    if (moment !== undefined) (image as Partial<ImageBitmap>).close?.();
    return this.store(key, canvas, moment).texture;
  }

  private keep(key: string, moment?: number): Skin | undefined {
    const kept = this.skins.get(key);
    if (kept?.moment !== moment) return undefined;
    if (kept) { this.skins.delete(key); this.skins.set(key, kept); }
    return kept;
  }

  private store(key: string, canvas: Canvas, moment?: number): Skin {
    // Footage: only the newest frame of it is kept.
    this.skins.get(key)?.texture.dispose();
    const texture = new THREE.CanvasTexture(canvas as HTMLCanvasElement);
    texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8;
    const skin = { texture, aspect: canvas.width / canvas.height, moment };
    this.skins.set(key, skin);
    for (const [old, { texture: gone }] of this.skins) {
      if (this.skins.size <= KEEP) break;
      gone.dispose(); this.skins.delete(old);
    }
    return skin;
  }

  private clear(): void {
    this.built?.scene.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh) {
        if (mesh.geometry !== this.plane) mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      }
      if ((mesh as unknown as THREE.InstancedMesh).isInstancedMesh) (mesh as unknown as THREE.InstancedMesh).dispose();
      if ((node as THREE.SpotLight).isSpotLight) (node as THREE.SpotLight).dispose();
    });
    (this.built?.floor?.material as THREE.MeshBasicMaterial | undefined)?.map?.dispose();
    this.built = null;
  }

  /** Lets go of everything on the graphics card; the next frame starts afresh. */
  private drop(): void {
    this.clear();
    for (const { texture } of this.skins.values()) texture.dispose();
    this.skins.clear();
    this.drawn?.depthTexture?.dispose(); this.drawn?.dispose(); this.focused?.dispose(); this.bloom?.dispose();
    this.focusPass?.dispose(); this.finishPass?.dispose();
    this.renderer?.dispose();
    this.drawn = this.focused = this.bloom = this.focusPass = this.finishPass = this.renderer = this.canvas = null;
  }

  dispose(): void {
    this.failed = true;
    this.drop();
    this.plane.dispose();
  }
}

let blank: THREE.DataTexture | null = null;
/** Stands in until the real picture is set, so the material is built for one. */
const BLANK = () => (blank ??= Object.assign(new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1), { needsUpdate: true }));
