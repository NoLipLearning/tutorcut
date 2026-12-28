import * as THREE from "three";
import { stageItemAt, stageRandom, type MotionStage, type StageItem } from "./motion-stage";
import { stageKeysAt, stagePulled, stageSwarmAt, stageVisitAt } from "./motion-stage-acts";

const DEG = Math.PI / 180;
/** The paper edge around a printed photo, in shares of its height. */
export const PHOTO_EDGE = 0.045;

/** True for an item that does more than stand, sway or glide once. */
export const isActing = (stage: MotionStage, item: StageItem): boolean =>
  Boolean(item.keys?.length || item.orbit || item.visits?.length || item.swarm || item.hinged || (stage.pull && !item.fixed && !item.sheet));

/** Puts an acting item in its place: `out` takes a sheet one unit wide and tall, standing on y = 0. False hides it. The camera must be set already. */
export function poseItem(stage: MotionStage, item: StageItem, time: number, wide: number, camera: THREE.PerspectiveCamera, out: THREE.Matrix4): boolean {
  const plain = stageItemAt(stage, item, time);
  let { position, rotation } = plain, size = 1;
  if (item.keys?.length) {
    const key = stageKeysAt(item, time), sway = plain.rotation[2] - (item.rotation?.[2] ?? 0);
    position = key.position; rotation = [key.rotation[0], key.rotation[1], key.rotation[2] + sway]; size = key.size;
  }
  if (item.swarm) { const swarm = stageSwarmAt(stage, item, time, (a, b) => stageRandom(stage.seed, a, b)); position = swarm.position; rotation = swarm.rotation; size *= swarm.size; }
  if (item.orbit) {
    const { around, radius, speed, phase, bob, tilt } = item.orbit, turn = (phase + speed * time) * Math.PI * 2;
    position = [around[0] + Math.sin(turn) * radius, item.position[1] + (bob ?? 0) * Math.sin(time * 1.3 + phase * 40) - (tilt ?? 0) * 0.5 * Math.cos(turn), around[2] + Math.cos(turn) * radius];
    rotation = [rotation[0], rotation[1] + Math.atan2(camera.position.x - position[0], camera.position.z - position[2]) / DEG, rotation[2]];
  }
  const facing = new THREE.Quaternion().setFromEuler(new THREE.Euler(rotation[0] * DEG, rotation[1] * DEG, rotation[2] * DEG, item.hinged ? "ZYX" : "XYZ"));
  const up = new THREE.Vector3(0, (item.height * size) / 2, 0);
  // What flies about turns around its middle; what stands turns around its foot.
  if (!item.swarm && !item.orbit) up.applyQuaternion(facing);
  const middle = new THREE.Vector3(...position).add(up);
  if (stage.pull && !item.fixed) {
    const { at, fall } = stagePulled(stage.pull, [middle.x, middle.y, middle.z], time);
    if (fall >= 0.995) return false;
    if (fall) {
      middle.set(...at);
      size *= (1 - fall) ** 0.8;
      facing.premultiply(tumble(stage.items.indexOf(item), stage.seed, fall * 5));
    }
  }
  const visit = stageVisitAt(item, time);
  if (visit) {
    const away = 1.5, tall = 2 * away * Math.tan((camera.fov / 2) * DEG), edge = item.border ? PHOTO_EDGE : 0, aspect = wide / item.height;
    const whole = Math.max(tall / (1 - 2 * edge), (tall * camera.aspect) / (aspect - 2 * edge)) * 1.01, rolled = camera.getWorldQuaternion(new THREE.Quaternion());
    middle.lerp(new THREE.Vector3(0, 0, -away).applyMatrix4(camera.matrixWorld), visit);
    facing.slerp(rolled, visit);
    size += (whole / item.height - size) * visit;
  }
  if (size <= 1e-3) return false;
  out.compose(middle, facing, new THREE.Vector3(wide * size, item.height * size, size)).multiply(new THREE.Matrix4().makeTranslation(0, -0.5, 0));
  return true;
}

/** A turn about an axis of its own. */
export function tumble(index: number, seed: number, angle: number, into = new THREE.Quaternion()): THREE.Quaternion {
  const axis = new THREE.Vector3(stageRandom(seed, index, 91) - 0.5, stageRandom(seed, index, 92) - 0.5, stageRandom(seed, index, 93) - 0.5);
  return into.setFromAxisAngle(axis.lengthSq() > 1e-6 ? axis.normalize() : axis.set(0, 1, 0), angle * (0.6 + 0.8 * stageRandom(seed, index, 94)));
}
