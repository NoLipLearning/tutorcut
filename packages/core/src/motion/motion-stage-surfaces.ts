import * as THREE from "three";
import { hash, smooth } from "../video/hyper-parts";
import { SURFACE_MIX, SURFACE_TILE, surfaceAt, surfaceNumbers, type SurfaceKind } from "../video/surface-material";
import type { StageSurface, StageSurfaceLook } from "./motion-stage";

/** The walls and floors of the 3D scenes. The pattern is painted once from numbers, so nothing has to be loaded; the light on it is worked out for every frame. */
const SIDE = 1024;
/** One repeat of the pattern covers this many units of the scene; a person is about 2 tall. */
export const SURFACE_SIZE = 4;

/** How light the bare material is, and how much its own tone varies. */
const TONE: Readonly<Record<SurfaceKind, readonly [number, number]>> = { plaster: [0.86, 0.3], concrete: [0.8, 0.26], brick: [0.72, 0.5], canvas: [0.86, 0.12], stone: [0.52, 0.4], planks: [0.7, 0.55] };

type Rough = Exclude<StageSurface, "plain">;
/** Slope to the right and down, height, and how dark a hollow is: one picture. And how light the material is: another. */
interface Painted { readonly shape: Uint8Array; readonly shade: Uint8Array }
const painted = new Map<string, Painted>();

/** The same random numbers as the effect, but kept for a whole repeat of the pattern: it is asked for them millions of times. */
function lattice() {
  const grids = new Map<number, Float32Array>(), of = (salt: number, x: number, y: number) => {
    let grid = grids.get(salt);
    if (!grid) {
      grid = new Float32Array(x * y);
      for (let j = 0, i = 0; j < y; j++) for (let k = 0; k < x; k++, i++) grid[i] = hash(k, j, salt);
      grids.set(salt, grid);
    }
    return grid;
  };
  const wrap = (value: number, size: number) => ((value % size) + size) % size;
  const noise = (x: number, y: number, salt: number, wide: number, high: number) => {
    wide = Math.max(1, Math.round(wide)); high = Math.max(1, Math.round(high || 10));
    const xi = Math.floor(x), yi = Math.floor(y), u = x - xi, v = y - yi, fx = u * u * (3 - 2 * u), fy = v * v * (3 - 2 * v), grid = of(salt, wide, high);
    const x0 = wrap(xi, wide), x1 = x0 + 1 === wide ? 0 : x0 + 1, y0 = wrap(yi, high) * wide, y1 = (y0 / wide + 1 === high ? 0 : y0 / wide + 1) * wide;
    const a = grid[y0 + x0], b = grid[y0 + x1], c = grid[y1 + x0], d = grid[y1 + x1];
    return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
  };
  const cell = (x: number, y: number, salt: number, cells: number) => (cells ? hash(wrap(x, cells), wrap(y, cells), salt) : hash(wrap(x, 8), wrap(y, 20), salt));
  return { noise, cell };
}

function paint(kind: Rough, look: StageSurfaceLook): Painted {
  const of = { ...SURFACE_MIX, ...look }, key = JSON.stringify([kind, of.fine, of.bumps, of.pits, of.cracks, of.crackWidth, of.loss, of.seed]), kept = painted.get(key);
  if (kept) return kept;
  const numbers = surfaceNumbers(kind, of), { noise, cell } = lattice(), unit = SURFACE_TILE / SIDE, high = new Float32Array(SIDE * SIDE), shape = new Uint8Array(SIDE * SIDE * 4), shade = new Uint8Array(SIDE * SIDE * 4), [light, varies] = TONE[kind];
  for (let y = 0, i = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++, i++) {
    const [height, chip, hollow, tone] = surfaceAt(x * unit, y * unit, numbers, unit, noise, cell);
    high[i] = height;
    const own = Math.max(0, Math.min(1, (light + (tone - 0.5) * varies) * (1 - chip * 0.22) * (1 - hollow * 0.35)));
    shade[i * 4] = shade[i * 4 + 1] = shade[i * 4 + 2] = own * 255; shade[i * 4 + 3] = 255;
    shape[i * 4 + 3] = 255 * Math.max(0, Math.min(1, hollow * 0.8 + smooth(0.05, -0.35, height) * 0.6));
  }
  const at = (x: number, y: number) => high[((y + SIDE) % SIDE) * SIDE + ((x + SIDE) % SIDE)], byte = (value: number) => Math.max(0, Math.min(255, Math.round(value * 127.5 + 127.5)));
  for (let y = 0, i = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++, i++) {
    // Slopes in heights per pixel, four times as fine as needed for the steepest crack.
    shape[i * 4] = byte(((at(x + 1, y) - at(x - 1, y)) / (2 * unit)) * 6); shape[i * 4 + 1] = byte(((at(x, y + 1) - at(x, y - 1)) / (2 * unit)) * 6); shape[i * 4 + 2] = byte(high[i]);
  }
  const both = { shape, shade };
  // Somebody trying out the sliders leaves many behind.
  if (painted.size > 11) painted.delete(painted.keys().next().value!);
  painted.set(key, both);
  return both;
}

/** Replaces one part of three's own shader, and says so when a new version of it no longer has that part. */
function swap(source: string, from: string, to: string): string {
  if (!source.includes(from)) throw new Error(`The 3D library changed: "${from.slice(0, 60)}" is gone`);
  return source.split(from).join(to);
}

export interface RoughWall { readonly maps: readonly THREE.Texture[]; readonly resize: (wide: number, high: number) => void }

/**
 * Makes a lit material rough. The bumps turn away from each light, shade each other and gather dark in the hollows; a
 * picture thrown on them bends with them; and looking at them from the side moves the high parts over the low ones.
 */
export function roughen(material: THREE.MeshStandardMaterial, kind: Rough, relief: number, look: StageSurfaceLook, width: number, height: number): RoughWall {
  const both = paint(kind, look), texture = (data: Uint8Array, color: boolean) => {
    const one = new THREE.DataTexture(data as Uint8Array<ArrayBuffer>, SIDE, SIDE, THREE.RGBAFormat);
    one.wrapS = one.wrapT = THREE.RepeatWrapping; one.magFilter = THREE.LinearFilter; one.minFilter = THREE.LinearMipmapLinearFilter; one.generateMipmaps = true; one.anisotropy = 8;
    if (color) one.colorSpace = THREE.SRGBColorSpace;
    one.needsUpdate = true;
    return one;
  };
  const shape = texture(both.shape, false), shade = texture(both.shade, true), grain = Math.max(0.1, look.grain ?? 1), turn = ((look.turn ?? 0) * Math.PI) / 180, size = new THREE.Vector2(width, height);
  const uniforms = {
    uShape: { value: shape }, uShade: { value: shade }, uSize: { value: size }, uTurn: { value: new THREE.Vector2(Math.cos(turn), Math.sin(turn)) }, uTile: { value: 1 / (SURFACE_SIZE * grain) },
    // Steepness of the bumps, small shadows, dark hollows, bent pictures.
    uRough: { value: new THREE.Vector4(Math.max(0, relief) * 22 * (look.catch ?? 1.1), look.shadows ?? 0.65, look.occlusion ?? 0.4, (look.warp ?? 0.2) * 0.012) },
    uParallax: { value: ((look.parallax ?? 0.25) * relief * 0.05) / grain },
    uTint: { value: new THREE.Color(look.tint ?? "#d8d3c7") }, uTintMix: { value: look.tintMix ?? 0 }, uShine: { value: (look.shine ?? 0.08) / 0.08 },
  };
  material.roughness = Math.max(0.05, look.gloss ?? 0.88);
  // A picture stays the picture; without one the material shows its own color.
  const own = !material.map;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = swap(swap(shader.vertexShader, "#include <common>", "#include <common>\nvarying vec2 vWall;"), "#include <begin_vertex>", "#include <begin_vertex>\nvWall = uv;");
    let part = swap(shader.fragmentShader, "#include <common>", `#include <common>
varying vec2 vWall; uniform sampler2D uShape, uShade; uniform vec2 uSize, uTurn; uniform vec4 uRough; uniform float uTile, uParallax, uTintMix, uShine; uniform vec3 uTint;
vec2 wallAt; vec4 wallShape; vec3 wallX, wallY; vec2 wallBend; float wallFine;
vec2 wallTurned(vec2 v) { return vec2(v.x * uTurn.x + v.y * uTurn.y, -v.x * uTurn.y + v.y * uTurn.x); }
/** How much of a light the bumps between it and this point take away. */
float wallShadow(vec3 towards, vec3 face) {
  vec2 way = wallTurned(vec2(dot(towards, wallX), -dot(towards, wallY))); float up = max(dot(towards, face), 0.03), dark = 0.0;
  for (int i = 1; i < 6; i++) {
    float d = float(i * i) * 0.0016;
    dark = max(dark, smoothstep(0.0, 0.002, (texture2D(uShape, wallAt + way * d).z - wallShape.z) * uRough.x * 0.0016 - d * up * 0.9) * (1.0 - float(i) * 0.1));
  }
  return 1.0 - dark * uRough.y * wallFine;
}`);
    part = swap(part, "#include <map_fragment>", `#include <map_fragment>
  {
    // The wall's own directions, from how its place on the picture changes.
    vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition); vec2 ax = dFdx(vWall * uSize), ay = dFdy(vWall * uSize);
    float area = ax.x * ay.y - ax.y * ay.x; area = abs(area) < 1e-12 ? 1e-12 : area;
    wallX = normalize((dx * ay.y - dy * ax.y) / area); wallY = normalize((dy * ax.x - dx * ay.x) / area);
    vec2 at = wallTurned(vec2(vWall.x, 1.0 - vWall.y) * uSize) * uTile;
    vec3 eye = normalize(vViewPosition), flat_ = normalize(cross(wallX, wallY)); vec2 lean = wallTurned(vec2(dot(eye, wallX), -dot(eye, wallY))) / max(abs(dot(eye, flat_)), 0.35);
    wallAt = at + lean * (texture2D(uShape, at).z - 0.5) * uParallax;
    wallShape = texture2D(uShape, wallAt);
    // Seen from far away the finest bumps are smaller than a pixel.
    wallFine = 1.0 - smoothstep(1.0, 5.0, length(fwidth(wallAt)) * ${SIDE}.0);
    ${own ? "vec3 shadeOf = texture2D(uShade, wallAt).rgb; diffuseColor.rgb *= shadeOf * mix(vec3(1.0), uTint * 1.2, uTintMix);" : "diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * uTint * 1.2, uTintMix) * mix(1.0, texture2D(uShade, wallAt).r / 0.8, 0.5);"}
  }`);
    part = swap(part, "#include <normal_fragment_maps>", `#include <normal_fragment_maps>
  {
    vec2 slope = (wallShape.xy * 2.0 - 1.0) / 6.0;
    // The same pattern once more, small, for sand and scratches near the camera.
    vec2 sand = (texture2D(uShape, wallAt.yx * 5.37 + 0.31).xy * 2.0 - 1.0) / 6.0;
    slope = (slope + sand * 0.35) * uRough.x;
    wallBend = -vec2(slope.x * uTurn.x - slope.y * uTurn.y, slope.x * uTurn.y + slope.y * uTurn.x);
    normal = normalize(normal + wallX * wallBend.x - wallY * wallBend.y);
  }`);
    let lights = THREE.ShaderChunk.lights_fragment_begin;
    lights = swap(lights, "getSpotLightInfo( spotLight, geometryPosition, directLight );", "getSpotLightInfo( spotLight, geometryPosition, directLight );\n\t\tdirectLight.color *= wallShadow(directLight.direction, nonPerturbedNormal);");
    lights = swap(lights, "texture2D( spotLightMap[ SPOT_LIGHT_MAP_INDEX ], spotLightCoord.xy )", "texture2D( spotLightMap[ SPOT_LIGHT_MAP_INDEX ], spotLightCoord.xy + clamp(wallBend, -2.0, 2.0) * uRough.w )");
    part = swap(part, "#include <lights_fragment_begin>", lights);
    part = swap(part, "vec3 totalDiffuse = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;", `float hollow = 1.0 - wallShape.w * uRough.z;
	vec3 totalDiffuse = reflectedLight.directDiffuse * mix(1.0, hollow, 0.6) + reflectedLight.indirectDiffuse * hollow;`);
    part = swap(part, "vec3 totalSpecular = reflectedLight.directSpecular", "vec3 totalSpecular = uShine * hollow * reflectedLight.directSpecular");
    shader.fragmentShader = part;
  };
  material.customProgramCacheKey = () => `rough-wall-${own}`;
  return { maps: [shape, shade], resize: (wide, high) => { size.set(wide, high); } };
}
