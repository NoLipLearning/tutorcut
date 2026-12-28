import * as THREE from "three";
import { noise } from "../video/hyper-parts";
import type { StageLight } from "./motion-stage";

/**
 * Light you can see in the air. From the camera to whatever stands there, the ray is walked in steps; every step asks
 * the light how much of it arrives: its picture, its cone, and, from its own shadow map, whether something is in the way.
 */
const STEPS = 48;
const BEAM = `
varying vec2 vUv; uniform sampler2D tDepth, tSlide; uniform highp sampler2DShadow tShade; uniform mat4 uBack, uInto; uniform vec3 uEye, uLamp, uAim, uColor;
uniform float uNear, uFar, uDensity, uDepth, uTurbulence, uBleed, uTime, uCone, uSoft, uSlide, uStrength, uSeed;
float cell(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float air(vec3 p) {
  vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(cell(i), cell(i + vec3(1, 0, 0)), f.x), mix(cell(i + vec3(0, 1, 0)), cell(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(cell(i + vec3(0, 0, 1)), cell(i + vec3(1, 0, 1)), f.x), mix(cell(i + vec3(0, 1, 1)), cell(i + 1.0), f.x), f.y), f.z);
}
void main() {
  vec4 end = uBack * vec4(vUv * 2.0 - 1.0, texture2D(tDepth, vUv).x * 2.0 - 1.0, 1.0); vec3 way = end.xyz / end.w - uEye; float far = length(way); way /= far;
  // Only the part of the ray inside the cone counts: a sphere around it is cheaper to find and close enough.
  float reach = min(far, 26.0), step_ = reach / ${STEPS}.0;
  float t = step_ * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), left = 1.0; vec3 sum = vec3(0.0);
  for (int i = 0; i < ${STEPS}; i++) {
    vec3 at = uEye + way * t, from = at - uLamp; float away = length(from), turn = dot(from / away, uAim);
    float drift = mix(1.0, 0.35 + 1.3 * air(at * 0.9 + vec3(uTime * 0.21, -uTime * 0.1, uTime * 0.13 + uSeed)) * air(at * 2.3 - uTime * 0.17) * 2.0, uTurbulence), thick = uDensity * drift * 0.16;
    if (turn > uCone) {
      vec4 on = uInto * vec4(at, 1.0); on.xyz /= on.w;
      float seen = on.z < 1.0 && on.z > 0.0 ? texture(tShade, vec3(on.xy, on.z - 0.0012)) : 1.0;
      if (seen > 0.0) {
        vec3 picture = uSlide > 0.5 ? mix(texture2D(tSlide, on.xy, 2.0).rgb, texture2D(tSlide, on.xy, 6.5).rgb, uBleed) : vec3(1.0);
        // Shafts: seen from the lamp, dark gaps between the bright parts, which run through the whole room.
        float shaft = air(vec3(on.xy * 7.0, uSeed)) * 0.65 + air(vec3(on.xy * 19.0, uSeed + 9.0)) * 0.35;
        picture *= mix(0.12 + 2.2 * smoothstep(0.4, 0.78, shaft), 1.0, 0.2 + 0.6 * uBleed);
        // Dust throws most of the light onward, so the beam is brightest looking towards the lamp.
        float g = 0.45, onward = dot(way, -from / away), phase = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * onward, 1.5);
        sum += picture * seen * smoothstep(uCone, mix(uCone, 1.0, uSoft), turn) * phase * left * thick * step_ * exp(-away * (1.0 - uDepth) * 0.28) / max(away * away, 1.5);
      }
    }
    left *= exp(-thick * step_ * 0.35);
    t += step_;
  }
  // Air never gets brighter than what it lights: a bright picture fills it with color, not with white.
  vec3 glow = sum * uColor * uStrength; float most = max(glow.r, max(glow.g, glow.b)), room = 0.2 + 0.45 * uDensity;
  gl_FragColor = vec4(glow * (room * (1.0 - exp(-most * 0.7 / room)) / max(most, 1e-5)), 1.0 - left);
}`;
/** Smooths the steps out and lays the light over the picture; the air in front of a thing also dims it. */
const LAY = `
varying vec2 vUv; uniform sampler2D tBeam, tPicture; uniform vec2 uSize;
void main() {
  vec4 sum = vec4(0.0);
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) sum += texture2D(tBeam, vUv + (vec2(float(x), float(y)) - 1.5) / uSize);
  vec4 here = texture2D(tPicture, vUv); sum /= 16.0;
  gl_FragColor = vec4(here.rgb * (1.0 - sum.a) + sum.rgb, here.a);
}`;
const SCREEN = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";

export class StageBeams {
  private readonly march: THREE.ShaderMaterial;
  private readonly lay: THREE.ShaderMaterial;
  private target: THREE.WebGLRenderTarget | null = null;
  /** Two pictures to take turns, for more than one beam. */
  private readonly laid: THREE.WebGLRenderTarget[] = [];
  constructor(private readonly pass: (renderer: THREE.WebGLRenderer, material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) => void) {
    const of = (uniforms: Record<string, unknown>) => Object.fromEntries(Object.entries(uniforms).map(([key, value]) => [key, { value }]));
    this.march = new THREE.ShaderMaterial({ vertexShader: SCREEN, fragmentShader: BEAM, depthTest: false, depthWrite: false, toneMapped: false, uniforms: of({ tDepth: null, tSlide: null, tShade: null, uBack: new THREE.Matrix4(), uInto: new THREE.Matrix4(), uEye: new THREE.Vector3(), uLamp: new THREE.Vector3(), uAim: new THREE.Vector3(), uColor: new THREE.Color(), uNear: 0.1, uFar: 200, uDensity: 0, uDepth: 0, uTurbulence: 0, uBleed: 0, uTime: 0, uCone: 0, uSoft: 0, uSlide: 0, uStrength: 1, uSeed: 0 }) });
    this.lay = new THREE.ShaderMaterial({ vertexShader: SCREEN, fragmentShader: LAY, depthTest: false, depthWrite: false, toneMapped: false, uniforms: of({ tBeam: null, tPicture: null, uSize: new THREE.Vector2() }) });
  }

  /** The picture with the beam in it, or the same picture when there is none to draw. */
  draw(renderer: THREE.WebGLRenderer, picture: THREE.WebGLRenderTarget, drawn: THREE.WebGLRenderTarget, camera: THREE.PerspectiveCamera, lamp: THREE.SpotLight, light: StageLight, time: number, seed: number): THREE.WebGLRenderTarget {
    const beam = light.beam, shade = lamp.shadow.map?.depthTexture;
    if (!beam || !(beam.density > 0) || !shade || !drawn.depthTexture) return picture;
    // Half as many points each way: air has no sharp edges, and this is the slowest part of the scene.
    const small = drawn.width > 1100 ? 2 : 1, width = Math.ceil(drawn.width / small), height = Math.ceil(drawn.height / small);
    if (!this.target || this.target.width !== width || this.target.height !== height) {
      this.free();
      this.target = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, depthBuffer: false });
    }
    const u = this.march.uniforms;
    u.tDepth.value = drawn.depthTexture; u.tShade.value = shade; u.tSlide.value = lamp.map; u.uSlide.value = lamp.map ? 1 : 0;
    u.uBack.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse); u.uInto.value.copy(lamp.shadow.matrix); u.uEye.value.copy(camera.position);
    u.uLamp.value.setFromMatrixPosition(lamp.matrixWorld); u.uAim.value.setFromMatrixPosition(lamp.target.matrixWorld).sub(u.uLamp.value).normalize();
    u.uColor.value.copy(lamp.color); u.uStrength.value = lamp.intensity; u.uDensity.value = beam.density; u.uDepth.value = beam.depth ?? 0.65; u.uTurbulence.value = beam.turbulence ?? 0.1; u.uBleed.value = beam.bleed ?? 0.15;
    u.uTime.value = time; u.uSeed.value = seed % 97; u.uCone.value = Math.cos(lamp.angle); u.uSoft.value = Math.max(0.02, lamp.penumbra);
    this.pass(renderer, this.march, this.target);
    this.lay.uniforms.tBeam.value = this.target.texture; this.lay.uniforms.uSize.value.set(width, height);
    this.lay.uniforms.tPicture.value = picture.texture;
    const at = picture === this.laid[0] ? 1 : 0, into = (this.laid[at] ??= new THREE.WebGLRenderTarget(drawn.width, drawn.height, { type: THREE.HalfFloatType, depthBuffer: false }));
    this.pass(renderer, this.lay, into);
    return into;
  }

  private free(): void { this.target?.dispose(); this.target = null; for (const one of this.laid.splice(0)) one?.dispose(); }
  dispose(): void { this.free(); this.march.dispose(); this.lay.dispose(); }
}

/** The seconds of an opening: how bright the light is, and which picture in the run it shows (0 is the last one, which stays). */
export function beamOpening(light: StageLight, time: number, frameRate: number): { readonly level: number; readonly picture: number } | null {
  if (light.opening === undefined) return null;
  const t = Math.floor((time - light.opening) * frameRate + 1e-6) / frameRate, ease = (from: number, to: number) => { const f = Math.max(0, Math.min(1, (t - from) / (to - from))); return f * f * (3 - 2 * f); };
  if (t < 0.3) return { level: 0.18 * ease(0.05, 0.2), picture: 1 };
  if (t < 1.3) return { level: 0.75 + 0.25 * ease(0.3, 0.4) - (t < 0.4 ? 0 : 0.2 * ((Math.floor((t - 0.4) * 10) % 3) / 2)), picture: t < 0.4 ? 1 : 2 + Math.floor((t - 0.4) * 10 + 1e-6) };
  return { level: 1 + 0.6 * (1 - ease(1.35, 1.9)), picture: 0 };
}

/** How a haunted projector wavers: where it points moves a little, and now and then it jerks. */
export function beamWaver(light: StageLight, time: number, seed: number): readonly [number, number] {
  const much = light.beam?.waver ?? 0;
  if (!much) return [0, 0];
  const at = (salt: number) => (noise(time * 2.1, 0.5, seed * 7 + salt) - 0.5) * 0.7 + (noise(Math.floor(time * 9), 3.5, seed * 7 + salt + 1) > 0.86 ? noise(Math.floor(time * 9), 9.5, seed * 7 + salt + 2) - 0.5 : 0);
  return [at(300) * much, at(310) * much];
}
