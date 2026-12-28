import * as THREE from "three";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { isBent, stageBend, stageCameraAt, stageDetailAt, stageFrame, stageHitAt, stageItemAt, stageLightAt, stagePathAt, stagePick, stageRandom, stageTypeAt, type MotionStage, type StageDebris, type StageItem, type StageLight } from "./motion-stage";
import { LETTER_BOX, LETTER_FOOT, stageAmountAt, stageFoldPage, stagePulled } from "./motion-stage-acts";
import { beamOpening, beamWaver, StageBeams } from "./motion-stage-beam";
import { gemMaterial, gemPass, gemShape, gemSides, gemSparkles, SPARKLES } from "./motion-stage-gem";
import { isActing, PHOTO_EDGE, poseItem } from "./motion-stage-poses";
import { sheetMesh, type StageSheetMesh } from "./motion-stage-sheets";
import { roughen, type RoughWall } from "./motion-stage-surfaces";
import { typePiece, type TypePiece } from "./motion-stage-type";
import { LINEAR_GLSL, PROTECT_GLSL } from "../video/hyper-light-effects";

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
interface Piece { readonly front: THREE.Mesh; readonly sides?: THREE.Mesh; readonly mirrored?: THREE.Mesh; readonly type?: TypePiece; readonly sheet?: StageSheetMesh }

const DEG = Math.PI / 180, LONGEST = 1600, KEEP = 60, fontOf = (size: number) => `900 ${size}px Inter, "Arial Black", Arial, sans-serif`, FONT = fontOf(400);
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
const stageHash = (text: string) => Array.from(text).reduce((sum, one) => (sum * 31 + one.charCodeAt(0)) % 9973, 7);
const lampShows = (lamp: THREE.SpotLight) => lamp.intensity > 1e-3;
const MIRROR = new THREE.Matrix4().makeScale(1, -1, 1);
const WHITE = new THREE.Color("#ffffff");
const isTint = (color: string | undefined) => color !== undefined && !/^#f{3,8}$/i.test(color);

const SCREEN = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";

/** Blur by distance: every point gathers what is around it, as far as it is out of focus. */
const FOCUS = `
varying vec2 vUv; uniform sampler2D tPicture, tDepth; uniform vec2 uSize; uniform float uNear, uFar, uFocus, uReach, uKeep;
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
  vec3 c = sum / total; float top = max(c.r, max(c.g, c.b));
  // Whatever is too bright comes down as a whole, so dark lines on it stay darker than the rest and the glow stays small.
  float held = top < 0.55 ? top : 0.55 + 0.75 * (1.0 - exp(-(top - 0.55) / 1.6));
  gl_FragColor = vec4(uKeep > 0.5 && top > 0.55 ? c * held / top : c, 1.0);
}`;

/**
 * Detail Light: what is far too bright comes down as a whole, and what it loses of its drawing on the way is put back.
 * The second pass draws only what was taken away, for the glow around it.
 */
const DETAIL = `
varying vec2 vUv; uniform sampler2D tPicture, tDepth; uniform vec2 uSize; uniform float uNear, uFar, uKnee, uGuard, uRescue, uLimit, uRadius, uExcess, uTop;${LINEAR_GLSL}${PROTECT_GLSL}
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
float far(vec2 p) { float d = texture2D(tDepth, p).x; return uNear * uFar / (uFar - d * (uFar - uNear)); }
void main() {
  vec3 raw = max(texture2D(tPicture, vUv).rgb, 0.0); vec3 held = raw * protect(top3(raw) / uTop, uKnee, uGuard);
  if (uExcess > 0.5) { gl_FragColor = vec4(min(raw * (1.0 - protect(top3(raw) / uTop, uKnee, 1.0)), 3.0), 1.0); return; }
  float seen = log2(lum(raw) + 0.001), lit = log2(lum(held) + 0.001), z = far(vUv), before = 0.0, after = 0.0, all = 0.0;
  for (int i = 0; i < 24; i++) {
    float at = sqrt((float(i) + 0.5) / 24.0) * uRadius * 2.0, t = float(i) * 2.39996; vec2 p = vUv + vec2(cos(t), sin(t)) * at / uSize;
    vec3 c = max(texture2D(tPicture, p).rgb, 0.0); float l = log2(lum(c) + 0.001), k = exp(-(l - seen) * (l - seen) / 4.5) * (1.0 - smoothstep(0.02, 0.06, abs(far(p) / z - 1.0)));
    before += l * k; after += log2(lum(c) * protect(top3(c) / uTop, uKnee, uGuard) + 0.001) * k; all += k;
  }
  all = max(all, 1e-4);
  float missing = seen - before / all - (lit - after / all), hot = smoothstep(uKnee * 0.7, 1.2, top3(raw) / uTop);
  vec3 c = held * exp2(clamp(missing, -uLimit, uLimit) * uRescue * hot);
  c *= mix(1.0, protect(top3(c) / uTop, uKnee, 1.0), uGuard * hot);
  // A ceiling below white holds however much gets past the guard.
  gl_FragColor = vec4(uTop < 1.0 ? c * protect(top3(c) / uTop, 0.8, 1.0) : c, 1.0);
}`;

/** Light rays, then the look of a lens and film, and light to screen numbers. */
const FINISH = `
varying vec2 vUv; uniform sampler2D tPicture, tDepth, tExcess; uniform vec2 uSize, uFrom, uAbove; uniform float uExcess, uTop, uRays, uGrain, uVignette, uFrame, uBeams, uTime, uNear, uFar, uFocus; uniform vec3 uBeam; uniform float uWash; uniform vec2 uLamp; uniform vec3 uSpill; uniform vec4 uStars[${SPARKLES}];
float far(vec2 p) { float d = texture2D(tDepth, p).x; return uNear * uFar / (uFar - d * (uFar - uNear)); }
float wave(float x, float s) { return 0.5 + 0.5 * sin(x + s + sin(x * 0.47 + s * 1.7) * 1.9); }
float dots(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uFrame * 3.17) * 43758.5453); }
void main() {
  vec3 c = texture2D(tPicture, vUv).rgb;
  if (uExcess > 0.0) {
    // The glow stays mostly off what the light falls on, dark lines included, or it would wash the drawing out again.
    float lit = 0.0;
    for (int i = 0; i < 16; i++) { float at = sqrt((float(i) + 0.5) / 16.0) * 0.03, t = float(i) * 2.39996; vec3 s = texture2D(tPicture, vUv + vec2(cos(t) * uSize.y / uSize.x, sin(t)) * at).rgb; lit += max(s.r, max(s.g, s.b)) / 16.0; }
    c = max(c, uTop - (uTop - min(c, uTop)) * exp(-min(texture2D(tExcess, vUv).rgb, 2.5) * uExcess * mix(1.0, 0.12, smoothstep(0.2, 0.65, lit))));
  }
  if (uWash > 0.0) {
    // The light hangs in the air: more of it the farther away, a little already in front of what stands nearest, in slow clouds.
    vec2 air = vUv * vec2(uSize.x / uSize.y, 1.0) * 3.1; float cloud = wave(air.x + uTime * 0.11, air.y * 1.3) * 0.6 + wave(air.y * 1.7 - uTime * 0.07, air.x * 2.1 + 4.0) * 0.4;
    float haze = uWash * (1.0 - exp(-far(vUv) / uFocus * 0.85)) * mix(0.72, 1.12, cloud);
    // It gathers around the lamp: the far corners stay black, however thick it gets.
    vec2 gone = (vUv - uLamp) * vec2(uSize.x / uSize.y, 1.0); float around = exp(-dot(gone, gone) * 2.6); haze *= mix(0.18, 1.0, around);
    c = c * (1.0 + 0.5 * uWash * mix(-0.5, 1.0, around)) * (1.0 - 0.3 * haze) + uSpill * haze * 0.2;
    // Held as a whole below white, so what is lit stays drawn.
    float high = max(c.r, max(c.g, c.b)); c *= mix(1.0, high < 0.45 ? 1.0 : (0.45 + 0.5 * (1.0 - exp(-(high - 0.45) / 0.5))) / high, uWash);
  }
  if (uRays > 0.0) {
    vec2 step_ = (uFrom - vUv) * 0.94 / 48.0, p = vUv + step_ * dots(floor(vUv * uSize) * 0.731); vec3 beam = vec3(0.0); float fade = 1.0;
    for (int i = 0; i < 48; i++) {
      vec3 s = texture2D(tPicture, clamp(p, 0.001, 0.999)).rgb;
      beam += max(s - 0.45, 0.0) * fade; fade *= 0.972; p += step_;
    }
    c += min(beam / 48.0, vec3(1.6)) * uRays * 1.7;
  }
  if (uBeams > 0.0) {
    // Wide shafts fanning out from the lamp above: a slow pattern over the angle, softer and wider with the distance.
    vec2 way = (vUv - uAbove) * vec2(uSize.x / uSize.y, 1.0); float turn = atan(way.x, -way.y) * 10.0, along = length(way);
    float shaft = smoothstep(0.2, 1.05, wave(turn * 1.3, uTime * 0.21) * 0.6 + wave(turn * 2.9, 2.0 - uTime * 0.13) * 0.25 + wave(turn * 7.3, uTime * 0.17) * 0.15);
    float air = smoothstep(0.35, 1.05, far(vUv) / uFocus) * exp(-along * 0.22) * mix(1.0, 0.25, smoothstep(0.85, 0.0, vUv.y));
    c += uBeam * shaft * air * uBeams;
  }
  for (int i = 0; i < ${SPARKLES}; i++) {
    vec4 star = uStars[i];
    if (star.z > 0.0 && far(star.xy) > star.w - 0.12) {
      vec2 d = abs((vUv - star.xy) * vec2(uSize.x / uSize.y, 1.0)) / (0.02 + 0.075 * star.z);
      float arm = max(0.0, 1.0 - max(d.x, d.y));
      c += vec3(1.0, 0.98, 0.92) * star.z * (0.02 * arm * arm / (d.x * d.y + 0.006) + 0.6 * exp(-dot(d, d) * 26.0));
    }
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

const penumbraOf = (light: StageLight) => (light.assets?.length ? 0.25 + 0.6 * Math.max(0, Math.min(1, light.softness ?? 0)) : 0.7);

/** Draws a MotionStage. One is kept per MotionRenderer; every frame depends only on the stage and the time. */
export class MotionStageRenderer {
  private canvas: Canvas | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private skins = new Map<string, Skin>();
  private built: { key: string; scene: THREE.Scene; pieces: Map<string, Piece>; lights: THREE.SpotLight[]; ambient: THREE.AmbientLight; floor?: THREE.Mesh; debris: THREE.InstancedMesh[]; walls: Map<string, RoughWall>; maps: THREE.Texture[] } | null = null;
  private drawn: THREE.WebGLRenderTarget | null = null;
  private focused: THREE.WebGLRenderTarget | null = null;
  /** The scene without its gems, for them to bend. */
  private behind: THREE.WebGLRenderTarget | null = null;
  private bloom: UnrealBloomPass | null = null;
  /** Only for Detail Light: the picture with its bright parts held back, and what was taken from them. */
  private held: THREE.WebGLRenderTarget | null = null;
  private excess: THREE.WebGLRenderTarget | null = null;
  private halo: UnrealBloomPass | null = null;
  private beams: StageBeams | null = null;
  private detailPass: THREE.ShaderMaterial | null = null;
  private readonly plane = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  private readonly camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
  private readonly pose = new THREE.Matrix4();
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
      // Not PCFSoftShadowMap: three 0.182 quietly turns that into hard, unfiltered shadows.
      this.renderer.shadowMap.type = THREE.PCFShadowMap;
      this.renderer.toneMapping = THREE.NoToneMapping;
      this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
      const pass = (fragmentShader: string, uniforms: Record<string, unknown>) =>
        new THREE.ShaderMaterial({ vertexShader: SCREEN, fragmentShader, uniforms: Object.fromEntries(Object.entries(uniforms).map(([key, value]) => [key, { value }])), depthTest: false, depthWrite: false, toneMapped: false });
      this.focusPass = pass(FOCUS, { tPicture: null, tDepth: null, uSize: new THREE.Vector2(), uNear: 0.1, uFar: 200, uFocus: 5, uReach: 0, uKeep: 1 });
      this.detailPass = pass(DETAIL, { tPicture: null, tDepth: null, uSize: new THREE.Vector2(), uNear: 0.1, uFar: 200, uKnee: 0.65, uGuard: 0.8, uRescue: 0.7, uLimit: 0.65, uRadius: 6, uExcess: 0, uTop: 1 });
      this.finishPass = pass(FINISH, { tPicture: null, tExcess: null, uExcess: 0, uTop: 1, uSize: new THREE.Vector2(), uFrom: new THREE.Vector2(), uLamp: new THREE.Vector2(0.5, 0.5), uRays: 0, uGrain: 0, uVignette: 0, uFrame: 0, tDepth: null, uAbove: new THREE.Vector2(), uBeams: 0, uBeam: new THREE.Vector3(1, 1, 1), uTime: 0, uWash: 0, uSpill: new THREE.Vector3(1, 1, 1), uNear: 0.1, uFar: 200, uFocus: 5, uStars: Array.from({ length: SPARKLES }, () => new THREE.Vector4()) });
      this.bloom = new UnrealBloomPass(new THREE.Vector2(width, height), 1, 0.6, 0.75);
    }
    if (!this.drawn || this.drawn.width !== width || this.drawn.height !== height) {
      this.drawn?.dispose(); this.drawn?.depthTexture?.dispose(); this.focused?.dispose(); this.behind?.dispose(); this.behind = null; this.held?.dispose(); this.held = null; this.excess?.dispose(); this.excess = null;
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
    const openings = stage.lights.map((light) => beamOpening(light, time, input.frameRate));
    const pages = await Promise.all(stage.items.map((item, i) => {
      const ids = item.sheet?.kind === "fold" ? (item.sheet.pages ?? []) : [], page = Math.max(0, stageAmountAt(item.sheet?.keys, time));
      return Promise.all(ids.length ? ([0, 1] as const).map((side) => this.skin(item, ids[stageFoldPage(page, side) % ids.length], input)) : [skins[i]]);
    }));
    const thrown = await Promise.all(stage.lights.map((light, i) => {
      const id = light.assets?.[stagePick(light.assets.length, openings[i]?.picture ?? stepOf(light.every), stage.seed + 500 + i)];
      return id ? this.slide(id, input, Math.max(0, Math.min(1, light.softness ?? 0))) : null;
    }));
    const renderer = this.ensure(input.width, input.height);
    if (!renderer || !this.canvas) return false;
    const detail = stageDetailAt(stage, time), power = detail ? 2 ** detail.power * detail.level : 1;
    const built = this.scene(stage), turn = (stage.rainbow ?? 0) * time, hit = stageHitAt(stage, time);
    // A yellow room would be far brighter than a violet one.
    const tone = new THREE.Color(hit?.color), even = Math.max(0.4, Math.min(1.3, 0.42 / (0.12 + tone.r * 0.2126 + tone.g * 0.7152 + tone.b * 0.0722)));
    const view = stageCameraAt(stage, time), camera = this.camera;
    camera.fov = view.fov; camera.aspect = input.width / input.height;
    camera.position.set(...view.position); camera.up.set(0, 1, 0); camera.lookAt(...view.target); camera.rotateZ(view.roll * DEG);
    // A path moves the finished view, so nothing outside the frame is ever missing.
    const path = stagePathAt(stage, time);
    camera.zoom = path?.zoom ?? 1; camera.rotateZ((path?.turn ?? 0) * DEG); camera.updateProjectionMatrix();
    if (path) { camera.projectionMatrix.elements[8] -= 2 * path.x; camera.projectionMatrix.elements[9] += 2 * path.y; camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert(); }
    camera.updateMatrixWorld(true);

    stage.items.forEach((item, i) => {
      const piece = built.pieces.get(item.id), skin = skins[i];
      if (!piece) return;
      if (piece.type) {
        const { mesh, mirrored, sparks } = piece.type, at = stageItemAt(stage, item, time), gone = stageTypeAt(item, time);
        piece.type.set(item, time, skin?.texture ?? null);
        for (const one of [mesh, mirrored, sparks]) if (one) {
          const flip = one === mirrored ? -1 : 1;
          one.visible = gone.now >= 0 && gone.fall < 1;
          one.position.set(at.position[0], at.position[1] * flip, at.position[2]);
          one.rotation.set(at.rotation[0] * DEG * flip, at.rotation[1] * DEG, at.rotation[2] * DEG * flip);
          one.scale.set(item.height, item.height * flip, item.height);
        }
        return;
      }
      const words = item.words !== undefined || (item.assets?.length ?? 0) > 0;
      const shown = !words || skin !== null, at = stageItemAt(stage, item, time);
      const wide = item.height * (skin && (item.words !== undefined || item.aspect === undefined || (item.assets?.length ?? 0) > 1) ? skin.aspect : (item.aspect ?? skin?.aspect ?? 1));
      if (piece.sheet) {
        for (const mesh of [piece.sheet.front, piece.sheet.back]) if (mesh) mesh.visible = !words || skin !== null;
        piece.sheet.update(stage, time, item.height * (item.aspect ?? 1), pages[i].map((one) => one?.texture ?? null));
        return;
      }
      const acting = !item.gem && isActing(stage, item), standing = !acting || poseItem(stage, item, time, wide, camera, this.pose);
      if (isBent(item)) this.bend(piece.front.geometry, item, wide, time);
      for (const mesh of [piece.front, piece.sides, piece.mirrored]) {
        if (!mesh) continue;
        const flip = mesh === piece.mirrored ? -1 : 1;
        mesh.visible = shown && standing;
        if (item.gem) {
          mesh.position.set(at.position[0], at.position[1] * flip, at.position[2]);
          mesh.rotation.set(at.rotation[0] * DEG, at.rotation[1] * DEG, at.rotation[2] * DEG);
          mesh.rotateY(item.gem.spin * time * Math.PI * 2);
          mesh.scale.setScalar(item.height);
          if (flip < 0) { mesh.updateMatrix(); mesh.matrix.premultiply(new THREE.Matrix4().makeScale(1, -1, 1)); mesh.matrix.setPosition(at.position[0], -at.position[1], at.position[2]); mesh.matrixAutoUpdate = false; }
          continue;
        }
        if (acting) { mesh.matrixAutoUpdate = false; mesh.matrix.copy(this.pose); if (flip < 0) mesh.matrix.premultiply(MIRROR); mesh.matrixWorldNeedsUpdate = true; }
        mesh.position.set(at.position[0], at.position[1] * flip, at.position[2]);
        mesh.rotation.set(at.rotation[0] * DEG * flip, at.rotation[1] * DEG, at.rotation[2] * DEG * flip);
        mesh.scale.set(wide, item.height * flip, 1);
        built.walls.get(item.id)?.resize(wide, item.height);
        const material = mesh.material as THREE.MeshBasicMaterial;
        if (skin && material.map !== skin.texture) material.map = skin.texture;
        if (stage.rainbow && item.words !== undefined && mesh !== piece.sides) material.color.set(item.color ?? "#ffffff").lerp(new THREE.Color().setHSL((turn + 0.5) % 1, 1, 0.6), 0.7).multiplyScalar(item.strength ?? 1);
        if (hit && item.words !== undefined && item.look !== "lit" && mesh !== piece.sides) material.color.set(hit.color).lerp(WHITE, hit.fresh * 0.6).multiplyScalar(item.strength ?? 1);
      }
    });
    stage.lights.forEach((light, i) => {
      const lamp = built.lights[i];
      lamp.color.set(light.color);
      if (stage.rainbow) lamp.color.setHSL((turn + i * 0.33) % 1, 1, 0.55);
      if (hit) lamp.color.set(hit.color).lerp(WHITE, i === 1 ? 0.3 : hit.fresh * 0.25);
      if (detail) { const gray = lamp.color.r * 0.299 + lamp.color.g * 0.587 + lamp.color.b * 0.114; lamp.color.lerp(new THREE.Color(gray, gray, gray), detail.keep); }
      lamp.intensity = (openings[i] ? light.strength * openings[i].level : stageLightAt(stage, i, frame)) * power * (hit ? (1 + hit.fresh * 0.6) * even : 1);
      lamp.shadow.intensity = detail ? detail.shadow : 1;
      lamp.map = thrown[i];
      const [aside, up] = beamWaver(light, time, stage.seed + i);
      lamp.target.position.set(light.target[0] + aside, light.target[1] + up, light.target[2]);
    });
    built.ambient.color.set(stage.ambientColor ?? "#ffffff");
    built.ambient.intensity = Math.max(stage.ambient ?? 0.3, detail ? detail.floor * 0.35 : 0) * 3;
    // How bright the main light is right now, for everything that hangs in the air.
    const wash = Math.max(0, Math.min(1, stage.wash ?? 0)), main = stage.lights[0], burning = main ? Math.min(1.6, (openings[0] ? openings[0].level : stageLightAt(stage, 0, frame) / Math.max(1e-6, main.strength)) * (detail ? Math.min(1.3, power) : 1)) : 1;
    if (wash) {
      built.ambient.intensity += wash * 0.6 * burning;
      if (main) built.ambient.color.lerp(new THREE.Color(main.color), wash * 0.5);
      stage.lights.forEach((light, i) => { built.lights[i].penumbra = THREE.MathUtils.lerp(penumbraOf(light), 1, wash); built.lights[i].shadow.radius = 3 + wash * 6; });
    }
    if (stage.rainbow) built.ambient.color.setHSL((turn + 0.15) % 1, 0.7, 0.6);
    if (hit) {
      built.ambient.color.copy(tone);
      const air = built.scene.background as THREE.Color;
      air.set(stage.background).lerp(tone, (stage.mist ?? 0) * (0.5 + hit.fresh) * even);
      (built.scene.fog as THREE.FogExp2 | null)?.color.copy(air);
    }
    if (built.floor && stage.floor?.kind === "tiles") this.tiles(built.floor, stage, frame, turn);
    (stage.debris ?? []).forEach((debris, i) => this.scatter(built.debris[i], debris, stage, stage.seed + i * 101, time));

    const gems = stage.items.flatMap((item) => { const piece = item.gem && built.pieces.get(item.id); return piece ? [{ item, piece }] : []; });
    if (gems.length) {
      this.behind ??= new THREE.WebGLRenderTarget(Math.ceil(input.width / 2), Math.ceil(input.height / 2), { type: THREE.HalfFloatType });
      const show = (on: boolean) => { for (const { piece } of gems) for (const mesh of [piece.front, piece.mirrored]) if (mesh) mesh.visible = on; };
      show(false);
      renderer.setRenderTarget(this.behind); renderer.clear(); renderer.render(built.scene, camera);
      show(true);
      for (const { item, piece } of gems) for (const mesh of [piece.front, piece.mirrored]) if (mesh) {
        const uniforms = (mesh.material as THREE.ShaderMaterial).uniforms;
        uniforms.uBehind.value = this.behind.texture; uniforms.uEye.value.copy(camera.position); uniforms.uView.value.copy(camera.matrixWorldInverse);
        uniforms.uPass.value = gemPass(item, time); uniforms.uMiddle.value.setFromMatrixPosition(mesh.matrixWorld);
        // From the room to the stone's own directions: the turn, undone.
        uniforms.uTurn.value.setFromMatrix4(new THREE.Matrix4().extractRotation(mesh.matrixWorld)).transpose();
      }
    }
    renderer.setRenderTarget(this.drawn); renderer.clear(); renderer.render(built.scene, camera);
    let picture = this.drawn!;
    stage.lights.forEach((light, i) => {
      if (light.beam && lampShows(built.lights[i])) picture = (this.beams ??= new StageBeams((...of) => this.pass(...of))).draw(renderer, picture, this.drawn!, camera, built.lights[i], light, time, stage.seed + i * 13);
    });
    if (detail) {
      const uniforms = this.detailPass!.uniforms, target = () => new THREE.WebGLRenderTarget(input.width, input.height, { type: THREE.HalfFloatType, depthBuffer: false });
      this.held ??= target();
      uniforms.tPicture.value = picture.texture; uniforms.tDepth.value = this.drawn!.depthTexture; uniforms.uSize.value.set(input.width, input.height);
      uniforms.uKnee.value = detail.knee; uniforms.uGuard.value = detail.guard; uniforms.uRescue.value = detail.rescue; uniforms.uLimit.value = detail.limit; uniforms.uTop.value = detail.top;
      uniforms.uRadius.value = (detail.radius * Math.min(input.width, input.height)) / 1080; uniforms.uExcess.value = 0;
      this.pass(renderer, this.detailPass!, this.held);
      picture = this.held;
      if (detail.glow > 0) {
        this.excess ??= target();
        this.halo ??= new UnrealBloomPass(new THREE.Vector2(input.width, input.height), 1, 0.75, 0);
        this.halo.setSize(input.width, input.height);
        uniforms.uExcess.value = 1;
        this.pass(renderer, this.detailPass!, this.excess);
        this.halo.render(renderer, null as unknown as THREE.WebGLRenderTarget, this.excess, 0, false);
      }
    }
    const focus = this.focusPass!.uniforms, finish = this.finishPass!.uniforms, size = [input.width, input.height] as const;
    focus.tPicture.value = picture.texture; focus.tDepth.value = this.drawn!.depthTexture; focus.uSize.value.set(...size);
    focus.uFocus.value = Math.max(0.2, view.focus); focus.uKeep.value = stage.keepDrawing === false || detail ? 0 : 1; focus.uReach.value = (stage.blur ?? 0) * input.height * 0.034;
    this.pass(renderer, this.focusPass!, this.focused);
    if (stage.glow || wash) {
      this.bloom!.strength = (stage.glow ?? 0) * (detail ? 0.3 : 0.7) + wash * 0.4;
      this.bloom!.radius = 0.6 + wash * 0.4; this.bloom!.threshold = 0.75 * (1 - wash * 0.65);
      this.bloom!.render(renderer, null as unknown as THREE.WebGLRenderTarget, this.focused!, 0, false);
    }
    finish.tPicture.value = this.focused!.texture; finish.uSize.value.set(...size); finish.uFrame.value = frame % 997;
    // The glow alone, without the picture it came from.
    finish.uTop.value = detail ? detail.top : 1; finish.uExcess.value = detail ? detail.glow * 0.4 : 0; finish.tExcess.value = detail && detail.glow > 0 ? this.halo!.renderTargetsHorizontal[0].texture : null;
    finish.uGrain.value = stage.grain ?? 0; finish.uVignette.value = stage.vignette ?? 0;
    const from = stage.raysFrom && new THREE.Vector3(...stage.raysFrom).project(camera), ahead = from && Math.abs(from.z) <= 1;
    finish.uRays.value = ahead ? (stage.rays ?? 0) : 0;
    if (ahead) finish.uFrom.value.set(from.x / 2 + 0.5, from.y / 2 + 0.5);
    // Real beams take the place of the painted shafts.
    const above = stage.beams && stage.raysFrom && !stage.lights.some((light) => light.beam) ? this.above(stage.raysFrom, camera) : null, lamp = built.lights[0];
    finish.uBeams.value = above ? stage.beams! * 0.34 * THREE.MathUtils.smoothstep(view.focus, 2, 6) : 0;
    if (above) {
      finish.uAbove.value.copy(above);
      // The shafts belong to the main light: its color, and part of its flicker.
      const level = lamp ? 0.45 + 0.55 * Math.min(1.4, stageLightAt(stage, 0, frame) / Math.max(1e-6, stage.lights[0].strength)) * (detail ? Math.min(1.3, power) : 1) : 1, tone = new THREE.Color(stage.lights[0]?.color ?? "#ffffff").lerp(new THREE.Color("#ffffff"), 0.4);
      finish.uBeam.value.set(tone.r, tone.g, tone.b).multiplyScalar(level);
    }
    finish.uWash.value = wash;
    const hung = wash && main ? this.above(main.position, camera) : null;
    finish.uLamp.value.set(hung ? THREE.MathUtils.clamp(hung.x, 0.15, 0.85) : 0.5, hung ? THREE.MathUtils.clamp(hung.y, 0.25, 0.85) : 0.55);
    if (wash) { const spill = new THREE.Color(main?.color ?? "#ffffff").lerp(new THREE.Color("#ffffff"), 0.35); finish.uSpill.value.set(spill.r, spill.g, spill.b).multiplyScalar(burning); }
    finish.tDepth.value = this.drawn!.depthTexture; finish.uTime.value = time; finish.uFocus.value = Math.max(0.2, view.focus);
    const stars = gems.flatMap(({ item, piece }, i) => gemSparkles(piece.front, item, camera, stage.seed + i * 41, time)).slice(0, SPARKLES);
    (finish.uStars.value as THREE.Vector4[]).forEach((star, i) => (stars[i] ? star.copy(stars[i]) : star.set(0, 0, 0, 0)));
    this.pass(renderer, this.finishPass!, null);
    use(this.canvas);
    return true;
  }

  /** Where a lamp is on the screen, also when that is far above its edge. Nothing when it is behind the camera. */
  private above(at: readonly [number, number, number], camera: THREE.PerspectiveCamera): THREE.Vector2 | null {
    const seen = new THREE.Vector3(...at).applyMatrix4(camera.matrixWorldInverse);
    if (seen.z > -0.5) return null;
    seen.applyMatrix4(camera.projectionMatrix);
    return new THREE.Vector2(seen.x / 2 + 0.5, seen.y / 2 + 0.5);
  }

  private pass(renderer: THREE.WebGLRenderer, material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.screen.material = material;
    this.screen.frustumCulled = false;
    renderer.setRenderTarget(target);
    renderer.render(this.screen, this.flat);
  }

  /** The parts of the stage that stay the same from frame to frame. */
  private scene(stage: MotionStage) {
    const key = JSON.stringify([stage.items, stage.lights, stage.debris, stage.floor, stage.background, stage.mist, stage.mistColor, stage.ambient, stage.seed, stage.wash]);
    if (this.built?.key === key) return this.built;
    this.clear();
    const scene = new THREE.Scene(), air = new THREE.Color(stage.background).lerp(new THREE.Color(stage.mistColor ?? "#808080"), (stage.mist ?? 0) * 0.5);
    scene.background = air;
    if (stage.mist) scene.fog = new THREE.FogExp2(air, stage.mist * 0.085);
    const ambient = new THREE.AmbientLight(0xffffff, (stage.ambient ?? 0.3) * 3);
    scene.add(ambient);
    const mirrored = stage.floor?.kind === "mirror" || stage.floor?.kind === "tiles", pieces = new Map<string, Piece>(), walls = new Map<string, RoughWall>(), maps: THREE.Texture[] = [];
    for (const item of stage.items) pieces.set(item.id, this.piece(scene, item, mirrored, walls, maps, stage.seed));
    const lights = stage.lights.map((light) => {
      const lamp = new THREE.SpotLight(light.color, light.strength, 0, (light.angle ?? 35) * DEG, penumbraOf(light), 2);
      lamp.position.set(...light.position); lamp.target.position.set(...light.target);
      // A light only throws a picture when it also casts shadows.
      lamp.castShadow = light.shadow === true || light.beam !== undefined || (light.assets?.length ?? 0) > 0;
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
      const { surface, relief, surfaceLook } = stage.floor;
      if (!tiles && surface && surface !== "plain") walls.set("", roughen(floor.material as THREE.MeshStandardMaterial, surface, relief ?? 0.5, surfaceLook ?? {}, 160, 160));
      scene.add(floor);
    }
    const debris = (stage.debris ?? []).map((one) => {
      const count = Math.round({ lines: 420, shards: 160, rain: 900, dust: 320, sparks: 220 }[one.kind] * Math.max(0, Math.min(1, one.amount)));
      const geometry = one.kind === "shards" ? new THREE.CircleGeometry(1, 3) : one.kind === "dust" || one.kind === "sparks" ? new THREE.CircleGeometry(1, 8) : new THREE.BoxGeometry(1, 1, 1);
      const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), Math.max(1, count));
      mesh.count = count; mesh.castShadow = false; mesh.frustumCulled = false;
      const bright = one.kind === "lines" || one.kind === "sparks" ? 2.2 : 1;
      for (let i = 0; i < count; i++) mesh.setColorAt(i, new THREE.Color(one.colors[Math.floor(stageRandom(stage.seed, i, 60) * one.colors.length)] ?? "#ffffff").multiplyScalar(bright * (0.4 + stageRandom(stage.seed, i, 61))));
      scene.add(mesh);
      return mesh;
    });
    this.built = { key, scene, pieces, lights, ambient, floor, debris, walls, maps };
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

  private piece(scene: THREE.Scene, item: StageItem, mirrored: boolean, walls: Map<string, RoughWall>, maps: THREE.Texture[], seed: number): Piece {
    if (item.sheet) {
      const sheet = sheetMesh(item, BLANK(), seed, maps);
      scene.add(sheet.front); if (sheet.back) scene.add(sheet.back);
      return { front: sheet.front, sheet };
    }
    if (item.gem) {
      const shape = gemShape(gemSides(item.gem.facets)), one = () => { const mesh = new THREE.Mesh(shape, gemMaterial(item)); mesh.frustumCulled = false; scene.add(mesh); return mesh; };
      const front = one();
      front.castShadow = item.shadow !== false;
      return { front, mirrored: mirrored ? one() : undefined };
    }
    if (item.type && item.words !== undefined) {
      const type = typePiece(item, fontOf, stageHash(item.id), mirrored);
      for (const one of [type.mesh, type.mirrored, type.sparks]) if (one) scene.add(one);
      return { front: type.mesh, sides: type.sparks, mirrored: type.mirrored, type };
    }
    const strength = item.strength ?? 1, tint = new THREE.Color(item.color ?? "#ffffff"), pictured = item.words !== undefined || (item.assets?.length ?? 0) > 0;
    // A cut-out edge: hard for the shadow and the depth, smoothed by the extra samples per pixel.
    if (item.look === "light") {
      // Added to what is behind it, so a glow or a flare keeps its soft edge. It hides nothing and throws no shadow.
      const light = () => { const mesh = new THREE.Mesh(isBent(item) ? new THREE.PlaneGeometry(1, 1, 64, 1) : this.plane, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, map: pictured ? BLANK() : null, color: tint.clone().multiplyScalar(strength), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); mesh.frustumCulled = !isBent(item); scene.add(mesh); return mesh; };
      return { front: light(), mirrored: mirrored ? light() : undefined };
    }
    const cut = { side: THREE.DoubleSide, map: pictured ? BLANK() : null, ...(pictured ? { alphaTest: 0.5, alphaToCoverage: true } : {}) };
    const skin = () => (item.look === "glow" || item.look === "shape"
      ? new THREE.MeshBasicMaterial({ ...cut, color: tint.clone().multiplyScalar(strength) })
      : new THREE.MeshStandardMaterial({ ...cut, color: tint.clone().multiplyScalar(strength), roughness: 0.88 }));
    const sheet = isBent(item) ? new THREE.PlaneGeometry(1, 1, 64, 1) : this.plane;
    const front = new THREE.Mesh(sheet, skin());
    front.frustumCulled = sheet === this.plane;
    front.castShadow = item.shadow !== false; front.receiveShadow = true;
    if (item.surface && item.surface !== "plain" && front.material instanceof THREE.MeshStandardMaterial) walls.set(item.id, roughen(front.material, item.surface, item.relief ?? 0.5, item.surfaceLook ?? {}, item.height * (item.aspect ?? 1), item.height));
    scene.add(front);
    let sides: THREE.InstancedMesh | undefined;
    if (item.depth && pictured) {
      const layers = Math.max(2, Math.min(28, Math.ceil(item.depth / (item.letter ? 0.012 : 0.028))));
      sides = new THREE.InstancedMesh(sheet, item.look === "shape" ? skin() : new THREE.MeshBasicMaterial({ ...cut, color: item.edge?.length ? new THREE.Color("#ffffff") : tint.clone().multiplyScalar(item.look === "glow" ? 0.16 : 0.05) }), layers);
      if (item.edge?.length) for (let i = 0; i < layers; i++) {
        const along = (i / Math.max(1, layers - 1)) * (item.edge.length - 1), k = Math.min(item.edge.length - 2, Math.floor(along));
        sides.setColorAt(i, k < 0 ? new THREE.Color(item.edge[0]) : new THREE.Color(item.edge[k]).lerp(new THREE.Color(item.edge[k + 1]), along - k));
      }
      // In shares of the item, because the whole of it is stretched to its size afterwards.
      const lean = item.lean ? [item.lean[0] / Math.max(0.01, item.height), item.lean[1] / Math.max(0.01, item.height)] : [0, 0];
      for (let i = 0; i < layers; i++) sides.setMatrixAt(i, new THREE.Matrix4().makeTranslation((lean[0] * (i + 1)) / layers, (lean[1] * (i + 1)) / layers, (-item.depth * (i + 1)) / layers));
      sides.frustumCulled = false;
      scene.add(sides);
    }
    let twin: THREE.Mesh | undefined;
    if (mirrored) { twin = new THREE.Mesh(sheet, skin()); twin.frustumCulled = front.frustumCulled; scene.add(twin); }
    return { front, sides, mirrored: twin };
  }

  private scatter(mesh: THREE.InstancedMesh, debris: StageDebris, stage: MotionStage, seed: number, time: number): void {
    const put = new THREE.Object3D(), long = debris.kind === "lines" ? 70 : debris.kind === "shards" ? 40 : 18, near = debris.kind === "dust" ? 1.5 : 5;
    for (let i = 0; i < mesh.count; i++) {
      const r = (n: number) => stageRandom(seed, i, n), wrap = (value: number, size: number) => ((value % size) + size) % size;
      put.rotation.set(0, 0, 0);
      if (debris.kind === "sparks") {
        // Crackle: every spark is somewhere else at each jump, close to the middle of the scene, and only some are lit.
        const jump = Math.floor(time * debris.speed + r(1)), at = (n: number) => stageRandom(seed + jump * 7, i, n), group = stageRandom(seed + jump * 7, i % 14, 80) * 6.283;
        const turn = group + (at(1) - 0.5) * 0.7, away = 1.5 + at(2) * 2.6;
        put.position.set(Math.cos(turn) * away * 1.5, Math.sin(turn) * away * 0.7, (at(3) - 0.3) * 2);
        put.scale.setScalar(at(4) < 0.55 ? 0.0001 : 0.008 + at(5) ** 4 * 0.035);
        put.updateMatrix(); mesh.setMatrixAt(i, put.matrix);
        continue;
      }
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
      if (stage.pull) {
        const { at, fall } = stagePulled(stage.pull, [put.position.x, put.position.y, put.position.z], time);
        put.position.set(...at); put.scale.multiplyScalar(Math.max(1e-4, 1 - fall));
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
    if (item.type && item.words !== undefined) item = { ...item, words: undefined, look: "lit", color: undefined };
    if (item.words === undefined && !assetId) return null;
    const flat = item.look === "shape", gray = !flat && item.words === undefined && isTint(item.color), cover = item.cover && item.words === undefined ? [item.aspect ?? 1, item.border] : undefined, key = JSON.stringify([item.words, assetId, flat, gray, item.letter, item.window, cover]);
    const moment = assetId && input.moving?.(assetId) ? input.time : undefined, kept = this.keep(key, moment);
    if (kept) return kept;
    const image = assetId ? await input.picture(assetId) : null;
    if (assetId && !image && item.words === undefined) return null;
    let canvas: Canvas;
    if (item.words !== undefined) {
      const ruler = context(canvasOf(4, 4));
      ruler.font = FONT;
      const box = ruler.measureText(item.words), pad = 6;
      if (item.letter) {
        const size = 400, letter = canvasOf(Math.ceil(box.width) + pad * 2, Math.round(size * LETTER_BOX)), ink = context(letter);
        ink.font = FONT; ink.fillStyle = "#fff"; ink.fillText(item.words, pad, letter.height * (1 - LETTER_FOOT));
        if (image && !flat) {
          const [from, to] = item.window ?? [0, 1], whole = letter.width / Math.max(0.01, to - from), [w, h] = sizeOf(image), fit = Math.max(whole / w, letter.height / h);
          ink.globalCompositeOperation = "source-in";
          ink.drawImage(image, (whole - w * fit) / 2 - from * whole, (letter.height - h * fit) / 2, w * fit, h * fit);
          if (moment !== undefined) (image as Partial<ImageBitmap>).close?.();
        }
        return this.store(key, letter, moment);
      }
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
    } else if (cover) {
      const [w, h] = sizeOf(image!), aspect = item.aspect ?? 1, long = Math.min(LONGEST, Math.max(480, w, h));
      canvas = canvasOf(Math.round(aspect > 1 ? long : long * aspect), Math.round(aspect > 1 ? long / aspect : long));
      const ctx = context(canvas), edge = item.border ? canvas.height * PHOTO_EDGE : 0, wide = canvas.width - edge * 2, high = canvas.height - edge * 2, fit = Math.max(wide / w, high / h);
      if (item.border) { ctx.fillStyle = item.border; ctx.fillRect(0, 0, canvas.width, canvas.height); }
      if (gray) ctx.filter = "grayscale(1) contrast(1.35)";
      ctx.drawImage(image!, (w - wide / fit) / 2, (h - high / fit) / 2, wide / fit, high / fit, edge, edge, wide, high);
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

  /** A picture for a light to throw: square, because the beam is round. A soft one is blurred and gets a dark, uneven edge. */
  private async slide(assetId: string, input: MotionStageRenderInput, soft: number): Promise<THREE.Texture | null> {
    const key = `slide:${assetId}:${soft}`, moment = input.moving?.(assetId) ? input.time : undefined, kept = this.keep(key, moment);
    if (kept) return kept.texture;
    const image = await input.picture(assetId);
    if (!image) return null;
    const side = 768, [w, h] = sizeOf(image), cover = Math.max(side / w, side / h), canvas = canvasOf(side, side), ctx = context(canvas);
    if (soft) ctx.filter = `blur(${(soft * 11).toFixed(1)}px)`;
    ctx.drawImage(image, (side - w * cover) / 2, (side - h * cover) / 2, w * cover, h * cover);
    if (soft) {
      const cells = 32, edge = canvasOf(cells, cells), small = context(edge), data = small.createImageData(cells, cells);
      for (let y = 0, i = 0; y < cells; y++) for (let x = 0; x < cells; x++, i += 4) {
        const u = (x + 0.5) / cells - 0.5, v = (y + 0.5) / cells - 0.5, rough = stageRandom(17, x >> 2, y >> 2) * 0.6 + stageRandom(18, x >> 1, y >> 1) * 0.4;
        const dark = Math.max(0, Math.min(1, (Math.hypot(u, v) * 2 - 0.55 + (rough - 0.5) * 0.5) / 0.6));
        data.data[i + 3] = Math.round(255 * dark * (0.4 + 0.6 * soft));
      }
      small.putImageData(data, 0, 0);
      ctx.filter = "blur(14px)"; ctx.imageSmoothingEnabled = true;
      ctx.drawImage(edge as CanvasImageSource, -8, -8, side + 16, side + 16);
      ctx.filter = "none";
    }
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
        (mesh.material as THREE.Material).dispose(); mesh.customDepthMaterial?.dispose();
      }
      if ((mesh as unknown as THREE.InstancedMesh).isInstancedMesh) (mesh as unknown as THREE.InstancedMesh).dispose();
      if ((node as THREE.SpotLight).isSpotLight) (node as THREE.SpotLight).dispose();
    });
    for (const wall of this.built?.walls.values() ?? []) for (const map of wall.maps) map.dispose();
    for (const map of this.built?.maps ?? []) map.dispose();
    (this.built?.floor?.material as THREE.MeshBasicMaterial | undefined)?.map?.dispose();
    this.built = null;
  }

  /** Lets go of everything on the graphics card; the next frame starts afresh. */
  private drop(): void {
    this.clear();
    for (const { texture } of this.skins.values()) texture.dispose();
    this.skins.clear();
    this.drawn?.depthTexture?.dispose(); this.drawn?.dispose(); this.focused?.dispose(); this.behind?.dispose(); this.bloom?.dispose(); this.held?.dispose(); this.excess?.dispose(); this.halo?.dispose(); this.detailPass?.dispose(); this.beams?.dispose();
    this.focusPass?.dispose(); this.finishPass?.dispose();
    this.renderer?.dispose();
    this.drawn = this.focused = this.behind = this.bloom = this.focusPass = this.finishPass = this.renderer = this.canvas = this.held = this.excess = this.halo = this.detailPass = this.beams = null;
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
