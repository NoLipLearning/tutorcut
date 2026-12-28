import { useState } from "react";
import { Button, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch } from "@openreel/ui";
import type { MotionAsset } from "@openreel/core";
import type { MotionScene3DLayer } from "@openreel/core";
import { stageCameraAt, type MotionStage, type StageCameraKey, type StageEase, type StageItem, type StageLight, type StageSurface, type StageVector } from "@openreel/core/motion/motion-stage";
import { useT } from "@openreel/i18n/react";
import { Camera, Copy, Lightbulb, Plus, SlidersHorizontal, Trash2, Users } from "lucide-react";
import { ColorSelector, Field, NumberInput, Section, Slider } from "../primitives";

const EASES: ReadonlyArray<readonly [StageEase, string]> = [["smooth", "Smooth"], ["linear", "Steady"], ["in", "Speeds up"], ["out", "Slows down"], ["hold", "Jump"]];
const LOOKS: ReadonlyArray<readonly [NonNullable<StageItem["look"]>, string]> = [["lit", "Lit by the lights"], ["glow", "Glows by itself"], ["shape", "Flat color"]];
const FLOORS: ReadonlyArray<readonly [string, string]> = [["none", "No floor"], ["plain", "Plain"], ["mirror", "Mirror"], ["tiles", "Tiles"]];
const SURFACES: ReadonlyArray<readonly [StageSurface, string]> = [["plain", "Smooth surface"], ["plaster", "Plaster"], ["brick", "Brick"], ["planks", "Planks"]];
const near = (value: number) => Math.round(value * 100) / 100;
const nearAll = (value: StageVector): StageVector => [near(value[0]), near(value[1]), near(value[2])];

function Place({ label, value, step = 0.1, onChange }: { label: string; value: StageVector; step?: number; onChange: (value: StageVector) => void }) {
  return (
    <Field label={label}>
      <div className="grid grid-cols-3 gap-1.5">
        {[0, 1, 2].map((axis) => <NumberInput key={axis} value={value[axis]} step={step} onChange={(next) => onChange(value.map((old, i) => (i === axis ? next : old)) as unknown as StageVector)} />)}
      </div>
    </Field>
  );
}

function Pick({ label, value, options, onChange }: { label: string; value: string; options: ReadonlyArray<readonly [string, string]>; onChange: (value: string) => void }) {
  const t = useT();
  return (
    <Field label={t(label)}>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label={t(label)} className="h-8 text-xs"><SelectValue /></SelectTrigger>
        <SelectContent>{options.map(([id, name]) => <SelectItem key={id} value={id}>{t(name)}</SelectItem>)}</SelectContent>
      </Select>
    </Field>
  );
}

function Row({ names, active, onPick }: { names: readonly string[]; active: number; onPick: (index: number) => void }) {
  return (
    <div className="flex max-h-28 flex-wrap gap-1 overflow-y-auto">
      {names.map((name, index) => <Button key={index} variant={index === active ? "secondary" : "ghost"} size="sm" aria-pressed={index === active} className="h-6 max-w-40 px-2 text-[11px]" onClick={() => onPick(index)}><span className="truncate">{name}</span></Button>)}
    </div>
  );
}

interface Props {
  readonly layer: MotionScene3DLayer & { readonly stage: MotionStage };
  readonly assets: readonly MotionAsset[];
  /** Seconds from the start of the layer. */
  readonly time: number;
  readonly onSeek: (time: number) => void;
  readonly onChange: (stage: MotionStage) => void;
}

/** Everything inside a 3D scene, by hand: the camera's way through it, what stands in it, its lights and its air. */
export function StageInspector({ layer: { stage }, assets, time, onSeek, onChange }: Props) {
  const t = useT(), [itemAt, setItemAt] = useState(0), [lightAt, setLightAt] = useState(0);
  const set = (change: Partial<MotionStage>) => onChange({ ...stage, ...change, edited: true });
  const keys = [...stage.camera].sort((a, b) => a.time - b.time), current = keys.findIndex((key) => Math.abs(key.time - time) < 0.02), key = keys[current];
  const setKey = (change: Partial<StageCameraKey>) => set({ camera: keys.map((one, index) => (index === current ? { ...one, ...change } : one)) });
  const addKey = () => {
    const now = stageCameraAt({ ...stage, shake: 0 }, time);
    set({ camera: [...keys, { time: near(time), position: nearAll(now.position), target: nearAll(now.target), fov: near(now.fov), roll: near(now.roll), ease: "smooth" as const }].sort((a, b) => a.time - b.time) });
  };
  const chosen = Math.min(itemAt, stage.items.length - 1), item = stage.items[chosen], lit = Math.min(lightAt, stage.lights.length - 1), light = stage.lights[lit];
  const setItem = (change: Partial<StageItem>) => set({ items: stage.items.map((one, index) => (index === chosen ? { ...one, ...change } : one)) });
  const setLight = (change: Partial<StageLight>) => set({ lights: stage.lights.map((one, index) => (index === lit ? { ...one, ...change } : one)) });
  const nameOf = (one: StageItem) => one.words || (one.gem ? t("Gem") : one.name) || assets.find((asset) => asset.id === one.assets?.[0])?.name || t("Board");
  const addItem = (next: Omit<StageItem, "id">) => { set({ items: [...stage.items, { ...next, id: `item-${crypto.randomUUID().slice(0, 8)}` }] }); setItemAt(stage.items.length); };
  const pictures = assets.filter((asset) => asset.type === "image" || asset.type === "video");
  const small = "h-7 gap-1.5 px-2 text-[11px]";
  const amount = (label: string, id: "ambient" | "mist" | "blur" | "glow" | "rays" | "beams" | "grain" | "vignette" | "shake", max = 1) => (
    <Field key={id} label={t(label)}><Slider value={stage[id] ?? 0} max={max} onChange={(value) => set({ [id]: value })} /></Field>
  );
  return (
    <>
      <Section title={t("Camera path")} icon={Camera}>
        <Row names={keys.map((one) => `${near(one.time)}s`)} active={current} onPick={(index) => onSeek(keys[index].time)} />
        {key ? (
          <div className="space-y-2.5">
            <Place label={t("Camera stands at")} value={key.position} onChange={(position) => setKey({ position })} />
            <Place label={t("Camera looks at")} value={key.target} onChange={(target) => setKey({ target })} />
            <div className="grid grid-cols-3 gap-1.5">
              <Field label={t("Zoom angle")}><NumberInput value={key.fov ?? 40} min={5} max={140} onChange={(fov) => setKey({ fov })} /></Field>
              <Field label={t("Tilt")}><NumberInput value={key.roll ?? 0} onChange={(roll) => setKey({ roll })} /></Field>
              <Field label={t("Time")}><NumberInput value={key.time} min={0} step={0.1} onChange={(at) => { setKey({ time: at }); onSeek(at); }} /></Field>
            </div>
            <Pick label="How it gets here" value={key.ease ?? "linear"} options={EASES} onChange={(ease) => setKey({ ease: ease as StageEase })} />
            <Button variant="ghost" size="sm" className={small} disabled={keys.length < 2} onClick={() => set({ camera: keys.filter((_, index) => index !== current) })}><Trash2 size={12} aria-hidden />{t("Remove this camera key")}</Button>
          </div>
        ) : <Button variant="secondary" size="sm" className={small} onClick={addKey}><Plus size={12} aria-hidden />{t("Add a camera key here")}</Button>}
        {amount("Camera shake", "shake", 3)}
      </Section>
      <Section title={t("Things in the scene")} icon={Users}>
        <Row names={stage.items.map(nameOf)} active={chosen} onPick={setItemAt} />
        <div className="flex flex-wrap gap-1">
          <Button variant="secondary" size="sm" className={small} onClick={() => addItem({ words: t("Words"), position: [0, 0.6, 0], height: 1, depth: 0.2, look: "glow", color: "#ffffff" })}><Plus size={12} aria-hidden />{t("Words")}</Button>
          <Button variant="secondary" size="sm" className={small} disabled={!pictures.length} onClick={() => addItem({ assets: [pictures[0].id], position: [0, 0, 0], height: 2, look: "lit", shadow: true })}><Plus size={12} aria-hidden />{t("Picture")}</Button>
          <Button variant="secondary" size="sm" className={small} onClick={() => addItem({ name: "Gem", position: [0, 0.2, 0], rotation: [10, 0, 8], height: 1.4, look: "glow", color: "#17b56c", shadow: true, gem: { spin: 0.2, clear: 0.5, glints: 0.8 } })}><Plus size={12} aria-hidden />{t("Gem")}</Button>
          <Button variant="secondary" size="sm" className={small} onClick={() => addItem({ name: "Wall", position: [0, 0, -5], height: 9, aspect: 3, look: "lit", color: "#8d8a86", surface: "plaster", relief: 0.6 })}><Plus size={12} aria-hidden />{t("Wall")}</Button>
          {item && <Button variant="ghost" size="sm" className={small} onClick={() => { const { id: _id, ...rest } = item; addItem({ ...rest, position: [item.position[0] + 0.6, item.position[1], item.position[2]] }); }}><Copy size={12} aria-hidden />{t("Duplicate")}</Button>}
          {item && <Button variant="ghost" size="sm" className={small} onClick={() => set({ items: stage.items.filter((_, index) => index !== chosen) })}><Trash2 size={12} aria-hidden />{t("Delete")}</Button>}
        </div>
        {item && (
          <div className="space-y-2.5">
            {item.words !== undefined
              ? <Field label={t("Words")}><Input key={item.id + item.words} aria-label={t("Words")} defaultValue={item.words} className="h-8 text-xs" onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} onBlur={(event) => { if (event.currentTarget.value !== item.words) setItem({ words: event.currentTarget.value }); }} /></Field>
              : pictures.length > 0 && item.assets?.length === 1 && <Pick label="Picture" value={item.assets[0]} options={pictures.map((asset) => [asset.id, asset.name] as const)} onChange={(id) => setItem({ assets: [id], aspect: undefined })} />}
            <Place label={t("Place")} value={item.position} onChange={(position) => setItem({ position })} />
            <Place label={t("Turn")} value={item.rotation ?? [0, 0, 0]} step={1} onChange={(rotation) => setItem({ rotation })} />
            <div className="grid grid-cols-3 gap-1.5">
              <Field label={t("Height")}><NumberInput value={item.height} min={0.05} step={0.1} onChange={(height) => setItem({ height })} /></Field>
              {!item.gem && <Field label={t("Thickness")}><NumberInput value={item.depth ?? 0} min={0} step={0.05} onChange={(depth) => setItem({ depth })} /></Field>}
              <Field label={t("Sway")}><NumberInput value={item.sway ?? 0} min={0} onChange={(sway) => setItem({ sway })} /></Field>
              {item.gem ? <Field label={t("Turns a second")}><NumberInput value={item.gem.spin} min={-5} max={5} step={0.05} onChange={(spin) => setItem({ gem: { ...item.gem!, spin } })} /></Field> : <>
              <Field label={t("Bend")}><NumberInput value={item.bend ?? 0} min={-180} max={180} step={5} onChange={(bend) => setItem({ bend })} /></Field>
              <Field label={t("Arch")}><NumberInput value={item.arch ?? 0} step={0.1} onChange={(arch) => setItem({ arch })} /></Field>
              <Field label={t("Wave")}><NumberInput value={item.wave ?? 0} step={0.05} onChange={(wave) => setItem({ wave })} /></Field>
              </>}
            </div>
            {item.gem ? <>
              <Field label={t("Clearness")}><Slider value={item.gem.clear} max={1} onChange={(clear) => setItem({ gem: { ...item.gem!, clear } })} /></Field>
              <Field label={t("Glints")}><Slider value={item.gem.glints} max={1} onChange={(glints) => setItem({ gem: { ...item.gem!, glints } })} /></Field>
            </> : <Pick label="Look" value={item.look ?? "lit"} options={LOOKS} onChange={(look) => setItem({ look: look as StageItem["look"] })} />}
            {!item.gem && item.words === undefined && (item.look ?? "lit") === "lit" && <>
              <Pick label="Surface" value={item.surface ?? "plain"} options={SURFACES} onChange={(surface) => setItem({ surface: surface as StageSurface })} />
              {item.surface && item.surface !== "plain" && <Field label={t("Surface depth")}><Slider value={item.relief ?? 0.5} max={1} onChange={(relief) => setItem({ relief })} /></Field>}
            </>}
            <Field label={t("Color")}><ColorSelector label={t("Color")} value={item.color ?? "#ffffff"} onChange={(color) => setItem({ color })} /></Field>
            <label className="flex items-center justify-between text-xs">{t("Casts a shadow")}<Switch checked={!!item.shadow} onCheckedChange={(shadow) => setItem({ shadow })} /></label>
          </div>
        )}
      </Section>
      <Section title={t("Lights")} icon={Lightbulb}>
        <Row names={stage.lights.map((_, index) => t("Light {number}", { number: String(index + 1) }))} active={lit} onPick={setLightAt} />
        <div className="flex gap-1">
          <Button variant="secondary" size="sm" className={small} onClick={() => { set({ lights: [...stage.lights, { color: "#ffffff", strength: 40, position: [0, 4, 4], target: [0, 1, 0], angle: 35, shadow: true }] }); setLightAt(stage.lights.length); }}><Plus size={12} aria-hidden />{t("Light")}</Button>
          {light && <Button variant="ghost" size="sm" className={small} onClick={() => set({ lights: stage.lights.filter((_, index) => index !== lit) })}><Trash2 size={12} aria-hidden />{t("Delete")}</Button>}
        </div>
        {light && (
          <div className="space-y-2.5">
            <Field label={t("Color")}><ColorSelector label={t("Color")} value={light.color} onChange={(color) => setLight({ color })} /></Field>
            <Place label={t("Place")} value={light.position} onChange={(position) => setLight({ position })} />
            <Place label={t("Shines at")} value={light.target} onChange={(target) => setLight({ target })} />
            <div className="grid grid-cols-3 gap-1.5">
              <Field label={t("Strength")}><NumberInput value={light.strength} min={0} onChange={(strength) => setLight({ strength })} /></Field>
              <Field label={t("Beam")}><NumberInput value={light.angle ?? 35} min={1} max={89} onChange={(angle) => setLight({ angle })} /></Field>
              <Field label={t("Flicker")}><NumberInput value={light.flicker ?? 0} min={0} max={1} step={0.1} onChange={(flicker) => setLight({ flicker })} /></Field>
            </div>
            {!!light.assets?.length && <Field label={t("Softness of its picture")}><Slider value={light.softness ?? 0} max={1} onChange={(softness) => setLight({ softness })} /></Field>}
          </div>
        )}
      </Section>
      <Section title={t("Room and air")} icon={SlidersHorizontal}>
        <div className="grid grid-cols-2 gap-1.5">
          <Field label={t("Background")}><ColorSelector label={t("Background")} value={stage.background} onChange={(background) => set({ background })} /></Field>
          <Field label={t("Mist color")}><ColorSelector label={t("Mist color")} value={stage.mistColor ?? stage.background} onChange={(mistColor) => set({ mistColor })} /></Field>
        </div>
        <Pick label="Floor" value={stage.floor?.kind ?? "none"} options={FLOORS} onChange={(kind) => set({ floor: kind === "none" ? undefined : { color: "#222222", ...stage.floor, kind: kind as "plain" } })} />
        {stage.floor && <Field label={t("Floor color")}><ColorSelector label={t("Floor color")} value={stage.floor.color} onChange={(color) => set({ floor: { ...stage.floor!, color } })} /></Field>}
        {stage.floor?.kind !== undefined && stage.floor.kind !== "tiles" && <Pick label="Floor surface" value={stage.floor.surface ?? "plain"} options={SURFACES} onChange={(surface) => set({ floor: { ...stage.floor!, surface: surface as StageSurface } })} />}
        {amount("Room light", "ambient", 2)}
        {amount("Mist", "mist")}
        {amount("Focus blur", "blur")}
        {amount("Glow", "glow")}
        <label className="flex items-center justify-between text-xs">{t("Keep drawing in bright light")}<Switch checked={stage.keepDrawing !== false} onCheckedChange={(keepDrawing) => set({ keepDrawing })} /></label>
        {amount("Light rays", "rays")}
        {stage.raysFrom && amount("Light beams from above", "beams")}
        {amount("Grain", "grain")}
        {amount("Dark edges", "vignette")}
      </Section>
    </>
  );
}
