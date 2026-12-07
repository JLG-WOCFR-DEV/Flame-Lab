// Flame Lab — coque Liquid Glass Native Shell 0.8 (GPUI + gpui-fast + wgpu).
// Intègre les 3 packs : Cinéma (AgX + Halation), Variété (Tornade/Chalumeau/Explosion + Poudre)
// et Écrins/Météo (Lune/Pierre/Forge + Pluie).
import {
  type KeyEvent,
  type MouseEvent,
  mount,
  nativeComponent,
  type NativeComponentRef,
  type PressEvent,
  signal,
  Text,
  View,
  type WheelEvent,
} from "nsh";
import { Slider, Switch } from "nsh/base";
import {
  chipActive,
  chipIdle,
  liquidGlassClass,
  liquidGlassStyle,
  liquidPillClass,
  pillBtnActive,
  pillBtnIdle,
} from "./glass";

type ViewportProps = {
  recipe: string;
  profile: string;
  tier: string;
  tool: string;
  palette: string;
  ambience: string;
  cinema: boolean;
  rain: boolean;
  playing: boolean;
  speed: number;
  settings: string;
};

type ViewportStats = {
  fps: number;
  frameMs: number;
  steps: number;
  recipe: string;
  profile: string;
  host: string;
  notice?: string;
};

type ViewportEvents = {
  stats: ViewportStats;
};

const Viewport = nativeComponent<ViewportProps, ViewportEvents>("flame/viewport", {
  props: [
    "recipe",
    "profile",
    "tier",
    "tool",
    "palette",
    "ambience",
    "cinema",
    "rain",
    "playing",
    "speed",
    "settings",
  ],
  events: ["stats"],
});

const RECIPES: { id: string; label: string }[] = [
  { id: "bois", label: "Bois" },
  { id: "bougie", label: "Bougie" },
  { id: "torche", label: "Torche" },
  { id: "brasier", label: "Brasier" },
  { id: "lance", label: "Lance" },
  { id: "fumee", label: "Fumée" },
  { id: "couloir", label: "Couloir" },
  { id: "cabane", label: "Cabane" },
  { id: "arene", label: "Arène" },
  { id: "festival", label: "Festival" },
  { id: "tornade", label: "Tornade" },
  { id: "chalumeau", label: "Chalumeau" },
  { id: "explosion", label: "Explosion" },
];

const PROFILES: { id: string; label: string }[] = [
  { id: "basic", label: "Basique" },
  { id: "fluid", label: "Fluide" },
  { id: "balanced", label: "Équilibré" },
  { id: "detailed", label: "Détaillé" },
  { id: "ultra", label: "Ultra" },
];

const TIERS = ["S", "M", "L"] as const;

const TOOLS: { id: string; label: string; key: string }[] = [
  { id: "orbit", label: "Orbite", key: "1" },
  { id: "water", label: "Arrosoir", key: "2" },
  { id: "bellows", label: "Soufflet", key: "3" },
  { id: "paddle", label: "Palette", key: "4" },
  { id: "powder", label: "Poudre", key: "5" },
];

const AMBIENCES: { id: string; label: string }[] = [
  { id: "studio", label: "Studio" },
  { id: "lune", label: "Pleine lune" },
  { id: "pierre", label: "Cheminée" },
  { id: "forge", label: "Forge" },
];

const SPELLS: { id: string; label: string }[] = [
  { id: "boule", label: "Boule" },
  { id: "mur", label: "Mur" },
  { id: "cercle", label: "Cercle" },
  { id: "tourbillon", label: "Tourbillon" },
  { id: "souffle", label: "Souffle" },
  { id: "etouffement", label: "Étouffement" },
];

const PALETTES: { id: string; label: string }[] = [
  { id: "neutral", label: "Naturel" },
  { id: "copper", label: "Cuivre" },
  { id: "strontium", label: "Strontium" },
  { id: "potassium", label: "Potassium" },
  { id: "sodium", label: "Sodium" },
  { id: "magnesium", label: "Magnésium" },
  { id: "lycopodium", label: "Lycopode" },
];

const WIND_PRESETS: { label: string; x: number; z: number }[] = [
  { label: "Calme", x: 0, z: 0 },
  { label: "Brise", x: 0.45, z: 0.15 },
  { label: "Fort", x: 1.1, z: -0.3 },
  { label: "Tempête", x: 1.85, z: 0.65 },
];

const SPEEDS = [0.02, 0.25, 0.5, 1, 2, 4] as const;

function formatSpeed(s: number): string {
  return s === 1 ? "1×" : `${s}×`;
}

function App() {
  const recipe = signal("bois");
  const profile = signal("balanced");
  const tier = signal<string>("M");
  const tool = signal("orbit");
  const palette = signal("neutral");
  const ambience = signal("studio");
  const cinema = signal(true);
  const rain = signal(false);
  const playing = signal(true);
  const speed = signal<number>(1);
  const zen = signal(false);
  const inspectorOpen = signal(false);
  const grimoireOpen = signal(false);

  const windX = signal(0);
  const windZ = signal(0);
  const exposure = signal(1.0);
  const sharpen = signal(0.45);
  const emberRate = signal(1.3);
  const multiScatter = signal(0.35);
  const detailStrength = signal(0.55);
  const heatHaze = signal(true);
  const decorLight = signal<"field" | "point">("field");
  const audioEnabled = signal(false);
  const audioVolume = signal(0.45);

  const stats = signal<ViewportStats>({
    fps: 0,
    frameMs: 0,
    steps: 0,
    recipe: "bois",
    profile: "balanced",
    host: "wgpu · Metal",
    notice: "",
  });

  let viewportRef: NativeComponentRef | null = null;

  function settingsJson(): string {
    return JSON.stringify({
      windX: windX(),
      windZ: windZ(),
      exposure: exposure(),
      sharpen: sharpen(),
      emberRate: emberRate(),
      multiScatter: multiScatter(),
      detailStrength: detailStrength(),
      heatHaze: heatHaze(),
      decorLight: decorLight(),
      audioEnabled: audioEnabled(),
      audioVolume: audioVolume(),
    });
  }

  function resetSim() {
    viewportRef?.command("reset", {});
  }

  function stepOnce() {
    playing.set(false);
    viewportRef?.command("step", {});
  }

  function resetCamera() {
    viewportRef?.command("cameraReset", {});
  }

  function castSpell(id: string) {
    viewportRef?.command("castSpell", { id });
  }

  function detonate() {
    viewportRef?.command("detonate", {});
  }

  function exportPhoto() {
    viewportRef?.command("exportPhoto", {});
  }

  function onKeyDown(ev: KeyEvent) {
    const k = ev.key?.toLowerCase() ?? "";
    if (k === " " || k === "space") {
      playing.set(!playing());
    } else if (k === "s" || k === ".") {
      stepOnce();
    } else if (k === "r") {
      resetSim();
    } else if (k === "h") {
      zen.set(!zen());
    } else if (k === "i") {
      inspectorOpen.set(!inspectorOpen());
    } else if (k === "g") {
      grimoireOpen.set(!grimoireOpen());
    } else if (k === "c") {
      cinema.set(!cinema());
    } else if (k === "w") {
      rain.set(!rain());
    } else if (k === "x") {
      detonate();
    } else if (k === "m") {
      audioEnabled.set(!audioEnabled());
    } else if (k === "p") {
      exportPhoto();
    } else if (k === "0") {
      resetCamera();
    } else if (k === "1") {
      tool.set("orbit");
    } else if (k === "2") {
      tool.set("water");
    } else if (k === "3") {
      tool.set("bellows");
    } else if (k === "4") {
      tool.set("paddle");
    } else if (k === "5") {
      tool.set("powder");
    } else if (k === "escape") {
      if (zen()) zen.set(false);
      else if (inspectorOpen()) inspectorOpen.set(false);
      else if (grimoireOpen()) grimoireOpen.set(false);
    }
  }

  let stageSize = { width: 1440, height: 900 };
  let dragLast: { x: number; y: number } | null = null;

  function sendToolPointer(pageX: number, pageY: number) {
    const w = Math.max(1, stageSize.width);
    const h = Math.max(1, stageSize.height);
    const u = (pageX / w) * 2 - 1;
    const v = 1 - (pageY / h) * 2;
    viewportRef?.command("toolPointer", { active: true, u, v });
  }

  function onStagePressDown(e: PressEvent) {
    dragLast = { x: e.pagePosition.x, y: e.pagePosition.y };
    if (tool() !== "orbit") {
      sendToolPointer(e.pagePosition.x, e.pagePosition.y);
    }
  }

  function onStageMouseMove(e: MouseEvent) {
    if (e.pressedButton === "left") {
      if (tool() !== "orbit") {
        sendToolPointer(e.pagePosition.x, e.pagePosition.y);
      } else if (dragLast) {
        const dx = e.pagePosition.x - dragLast.x;
        const dy = e.pagePosition.y - dragLast.y;
        if (dx !== 0 || dy !== 0) {
          viewportRef?.command("orbit", { dx, dy });
        }
      }
      dragLast = { x: e.pagePosition.x, y: e.pagePosition.y };
    } else {
      dragLast = null;
    }
  }

  function onStageRelease() {
    dragLast = null;
    if (tool() !== "orbit") {
      viewportRef?.command("toolPointer", { active: false });
    }
  }

  function onStageWheel(e: WheelEvent) {
    const dy = e.deltaMode === "lines" ? e.delta.y * 24 : e.delta.y;
    if (dy !== 0) {
      viewportRef?.command("zoom", { delta: dy });
    }
  }

  return (
    <View
      class="flex-1"
      focusable
      onKeyDown={onKeyDown}
      onLayout={(e) => {
        if (e.bounds.size.width > 0 && e.bounds.size.height > 0) {
          stageSize = { width: e.bounds.size.width, height: e.bounds.size.height };
        }
      }}
    >
      {/* En natif GPUI, le composant natif reste à 0×0 pour ne jamais bloquer la hitbox des boutons. */}
      <Viewport
        ref={(r) => {
          viewportRef = r;
        }}
        class="h-0 w-0"
        recipe={recipe()}
        profile={profile()}
        tier={tier()}
        tool={tool()}
        palette={palette()}
        ambience={ambience()}
        cinema={cinema()}
        rain={rain()}
        playing={playing()}
        speed={speed()}
        settings={settingsJson()}
        onStats={(s) => stats.set(s)}
      />

      {/* Couche de gestes 3D (orbite, zoom, outils) derrière les panneaux flottants */}
      <View
        testID="native-stage-gestures"
        class="absolute inset-0"
        onLayout={(e) => {
          if (e.bounds.size.width > 0 && e.bounds.size.height > 0) {
            stageSize = { width: e.bounds.size.width, height: e.bounds.size.height };
          }
        }}
        onPressDown={onStagePressDown}
        onMouseMove={onStageMouseMove}
        onPressUp={onStageRelease}
        onMouseUp={onStageRelease}
        onWheel={onStageWheel}
      />

      {zen() ? (
        <View
          role="button"
          class={`absolute bottom-4 right-4 px-3.5 py-2 ${liquidPillClass}`}
          style={liquidGlassStyle}
          onPress={() => zen.set(false)}
        >
          <Text class="text-[12px] font-medium text-[#f7f5f0]">
            Afficher l’interface (H)
          </Text>
        </View>
      ) : (
        <View
          class="absolute inset-0 flex-col justify-between p-4"
          style={{ pointerEvents: "box-none" }}
        >
          {/* Barre supérieure : 13 Recettes + Profils + Grille */}
          <View class="flex-col gap-2" style={{ pointerEvents: "box-none" }}>
            <View
              class="flex-row items-start justify-between gap-3"
              style={{ pointerEvents: "box-none" }}
            >
              <View
                class={`flex-row flex-wrap items-center gap-1 px-2.5 py-1.5 ${liquidPillClass}`}
                style={liquidGlassStyle}
              >
                <Text class="mr-1.5 text-[12px] font-semibold text-[#ffb068]">
                  Flame Lab
                </Text>
                {RECIPES.map((r) => (
                  <View
                    key={r.id}
                    role="button"
                    class={recipe() === r.id ? chipActive : chipIdle}
                    onPress={() => recipe.set(r.id)}
                  >
                    <Text class="text-[11px] font-medium text-[#f7f5f0]">
                      {r.label}
                    </Text>
                  </View>
                ))}
              </View>

              <View
                class={`flex-row items-center gap-1 px-2 py-1.5 ${liquidPillClass}`}
                style={liquidGlassStyle}
              >
                {PROFILES.map((p) => (
                  <View
                    key={p.id}
                    role="button"
                    class={profile() === p.id ? pillBtnActive : pillBtnIdle}
                    onPress={() => profile.set(p.id)}
                  >
                    <Text class="text-[11px] font-medium text-[#f7f5f0]">
                      {p.label}
                    </Text>
                  </View>
                ))}
                <View class="mx-1 h-[14px] w-[1px] bg-[rgba(255,255,255,0.18)]" />
                {TIERS.map((t) => (
                  <View
                    key={t}
                    role="button"
                    class={tier() === t ? chipActive : chipIdle}
                    onPress={() => tier.set(t)}
                  >
                    <Text class="text-[11px] font-semibold text-[#f7f5f0]">
                      {t}
                    </Text>
                  </View>
                ))}
              </View>
            </View>

            {/* Pilule outils 1-5 + Détoner + Cinéma + Pluie + Sorts + Photo + Son */}
            <View
              class="flex-row items-center justify-between gap-3"
              style={{ pointerEvents: "box-none" }}
            >
              <View
                class={`flex-row flex-wrap items-center gap-1 px-2 py-1 ${liquidPillClass}`}
                style={liquidGlassStyle}
              >
                {TOOLS.map((t) => (
                  <View
                    key={t.id}
                    role="button"
                    class={tool() === t.id ? chipActive : chipIdle}
                    onPress={() => tool.set(t.id)}
                  >
                    <Text class="text-[11px] font-medium text-[#f7f5f0]">
                      {`${t.label} (${t.key})`}
                    </Text>
                  </View>
                ))}
                <View class="mx-1 h-[14px] w-[1px] bg-[rgba(255,255,255,0.18)]" />
                <View
                  role="button"
                  class={chipIdle}
                  style={{
                    borderColor: "rgba(255, 110, 64, 0.55)",
                    borderWidth: 1,
                  }}
                  onPress={detonate}
                >
                  <Text class="text-[11px] font-semibold text-[#ff9366]">
                    Détoner (X)
                  </Text>
                </View>
                <View
                  role="button"
                  class={cinema() ? chipActive : pillBtnIdle}
                  onPress={() => cinema.set(!cinema())}
                >
                  <Text class="text-[11px] font-medium text-[#f7f5f0]">
                    Cinéma AgX (C)
                  </Text>
                </View>
                <View
                  role="button"
                  class={rain() ? chipActive : pillBtnIdle}
                  onPress={() => rain.set(!rain())}
                >
                  <Text class="text-[11px] font-medium text-[#f7f5f0]">
                    Pluie (W)
                  </Text>
                </View>
                <View
                  role="button"
                  class={grimoireOpen() ? pillBtnActive : pillBtnIdle}
                  onPress={() => grimoireOpen.set(!grimoireOpen())}
                >
                  <Text class="text-[11px] font-medium text-[#ffb068]">
                    Sorts (G)
                  </Text>
                </View>
                <View role="button" class={pillBtnIdle} onPress={exportPhoto}>
                  <Text class="text-[11px] font-medium text-[#f7f5f0]">
                    PNG (P)
                  </Text>
                </View>
                <View
                  role="button"
                  class={audioEnabled() ? chipActive : pillBtnIdle}
                  onPress={() => audioEnabled.set(!audioEnabled())}
                >
                  <Text class="text-[11px] font-medium text-[#f7f5f0]">
                    {audioEnabled() ? "Son : ON (M)" : "Son : OFF (M)"}
                  </Text>
                </View>
              </View>

              {stats().notice ? (
                <View
                  class={`px-3 py-1 ${liquidPillClass}`}
                  style={liquidGlassStyle}
                >
                  <Text class="text-[11px] font-medium text-[#ffb068]">
                    {stats().notice}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>

          {/* Zone centrale : Grimoire à gauche + Inspecteur à droite */}
          <View
            class="flex-row items-center justify-between gap-3"
            style={{ pointerEvents: "box-none" }}
          >
            {grimoireOpen() ? (
              <View
                class={`w-[220px] flex-col gap-2 p-3.5 ${liquidGlassClass}`}
                style={liquidGlassStyle}
              >
                <View class="flex-row items-center justify-between">
                  <Text class="text-[12px] font-semibold text-[#ffb068]">
                    Grimoire de sorts
                  </Text>
                  <View
                    role="button"
                    class="rounded-full px-2 py-0.5 active:bg-[rgba(255,255,255,0.16)]"
                    onPress={() => grimoireOpen.set(false)}
                  >
                    <Text class="text-[11px] text-[#cfd4e0]">✕</Text>
                  </View>
                </View>
                <View class="flex-row flex-wrap gap-1.5">
                  {SPELLS.map((s) => (
                    <View
                      key={s.id}
                      role="button"
                      class={chipIdle}
                      style={{
                        borderColor: "rgba(255, 176, 104, 0.32)",
                        borderWidth: 1,
                      }}
                      onPress={() => castSpell(s.id)}
                    >
                      <Text class="text-[11px] font-medium text-[#f7f5f0]">
                        {s.label}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : (
              <View style={{ pointerEvents: "none" }} />
            )}

            {inspectorOpen() ? (
              <View
                class={`w-[320px] flex-col gap-2 p-4 ${liquidGlassClass}`}
                style={liquidGlassStyle}
              >
                <View class="flex-row items-center justify-between">
                  <Text class="text-[13px] font-semibold text-[#f7f5f0]">
                    Inspecteur Cinéma, Chimie & Écrin
                  </Text>
                  <View
                    role="button"
                    class="rounded-full px-2 py-0.5 active:bg-[rgba(255,255,255,0.16)]"
                    onPress={() => inspectorOpen.set(false)}
                  >
                    <Text class="text-[12px] text-[#cfd4e0]">✕</Text>
                  </View>
                </View>

                <View class="flex-col gap-1">
                  <Text class="text-[11px] text-[#d8dce6]">
                    Écrin / Ambiance
                  </Text>
                  <View class="flex-row flex-wrap gap-1">
                    {AMBIENCES.map((a) => (
                      <View
                        key={a.id}
                        role="button"
                        class={ambience() === a.id ? chipActive : chipIdle}
                        onPress={() => ambience.set(a.id)}
                      >
                        <Text class="text-[10px] font-medium text-[#f7f5f0]">
                          {a.label}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>

                <View class="flex-col gap-1">
                  <Text class="text-[11px] text-[#d8dce6]">
                    Chimie des flammes / Poudre (C152)
                  </Text>
                  <View class="flex-row flex-wrap gap-1">
                    {PALETTES.map((p) => (
                      <View
                        key={p.id}
                        role="button"
                        class={palette() === p.id ? chipActive : chipIdle}
                        onPress={() => palette.set(p.id)}
                      >
                        <Text class="text-[10px] font-medium text-[#f7f5f0]">
                          {p.label}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>

                <View class="flex-col gap-1">
                  <Text class="text-[11px] text-[#d8dce6]">Vent</Text>
                  <View class="flex-row flex-wrap gap-1">
                    {WIND_PRESETS.map((w) => (
                      <View
                        key={w.label}
                        role="button"
                        class={chipIdle}
                        onPress={() => {
                          windX.set(w.x);
                          windZ.set(w.z);
                        }}
                      >
                        <Text class="text-[10px] text-[#f7f5f0]">{w.label}</Text>
                      </View>
                    ))}
                  </View>
                  <Slider
                    min={-2}
                    max={2}
                    step={0.05}
                    value={windX()}
                    onValueChange={(v) => windX.set(v)}
                  />
                  <Slider
                    min={-2}
                    max={2}
                    step={0.05}
                    value={windZ()}
                    onValueChange={(v) => windZ.set(v)}
                  />
                </View>

                <View class="flex-col gap-1">
                  <View class="flex-row justify-between">
                    <Text class="text-[11px] text-[#d8dce6]">
                      Exposition / Netteté
                    </Text>
                    <Text class="text-[11px] text-[#ffb068]">
                      {`${exposure().toFixed(2)} · ${sharpen().toFixed(2)}`}
                    </Text>
                  </View>
                  <Slider
                    min={0.4}
                    max={2.2}
                    step={0.05}
                    value={exposure()}
                    onValueChange={(v) => exposure.set(v)}
                  />
                  <Slider
                    min={0}
                    max={1}
                    step={0.05}
                    value={sharpen()}
                    onValueChange={(v) => sharpen.set(v)}
                  />
                </View>

                <View class="flex-col gap-1">
                  <View class="flex-row justify-between">
                    <Text class="text-[11px] text-[#d8dce6]">
                      Étincelles / Détail
                    </Text>
                    <Text class="text-[11px] text-[#ffb068]">
                      {`${emberRate().toFixed(1)}× · ${detailStrength().toFixed(2)}`}
                    </Text>
                  </View>
                  <Slider
                    min={0}
                    max={3}
                    step={0.1}
                    value={emberRate()}
                    onValueChange={(v) => emberRate.set(v)}
                  />
                  <Slider
                    min={0}
                    max={1.2}
                    step={0.05}
                    value={detailStrength()}
                    onValueChange={(v) => detailStrength.set(v)}
                  />
                </View>

                <View class="flex-col gap-1">
                  <View class="flex-row justify-between">
                    <Text class="text-[11px] text-[#d8dce6]">
                      Diffusion / Volume son
                    </Text>
                    <Text class="text-[11px] text-[#ffb068]">
                      {`${multiScatter().toFixed(2)} · ${Math.round(audioVolume() * 100)} %`}
                    </Text>
                  </View>
                  <Slider
                    min={0}
                    max={1}
                    step={0.05}
                    value={multiScatter()}
                    onValueChange={(v) => multiScatter.set(v)}
                  />
                  <Slider
                    min={0}
                    max={1}
                    step={0.05}
                    value={audioVolume()}
                    onValueChange={(v) => audioVolume.set(v)}
                  />
                </View>

                <View class="flex-row items-center justify-between pt-0.5">
                  <Text class="text-[11px] text-[#d8dce6]">
                    Distorsion de chaleur
                  </Text>
                  <Switch
                    checked={heatHaze()}
                    onCheckedChange={(c) => heatHaze.set(c)}
                  />
                </View>

                <View class="flex-row items-center justify-between pt-0.5">
                  <Text class="text-[11px] text-[#d8dce6]">
                    Éclairage décor (C125)
                  </Text>
                  <View class="flex-row gap-1">
                    <View
                      role="button"
                      class={decorLight() === "field" ? chipActive : chipIdle}
                      onPress={() => decorLight.set("field")}
                    >
                      <Text class="text-[10px] text-[#f7f5f0]">Champ GPU</Text>
                    </View>
                    <View
                      role="button"
                      class={decorLight() === "point" ? chipActive : chipIdle}
                      onPress={() => decorLight.set("point")}
                    >
                      <Text class="text-[10px] text-[#f7f5f0]">Ponctuel</Text>
                    </View>
                  </View>
                </View>
              </View>
            ) : null}
          </View>

          {/* Dock inférieur : Transport, vitesse, caméra, inspecteur et télémétrie */}
          <View
            class="flex-row items-end justify-between gap-3"
            style={{ pointerEvents: "box-none" }}
          >
            <View
              class={`flex-row items-center gap-1.5 px-2.5 py-1.5 ${liquidPillClass}`}
              style={liquidGlassStyle}
            >
              <View
                role="button"
                class={playing() ? pillBtnActive : pillBtnIdle}
                onPress={() => playing.set(!playing())}
              >
                <Text class="text-[12px] font-medium text-[#f7f5f0]">
                  {playing() ? "Pause" : "Lecture"}
                </Text>
              </View>
              <View role="button" class={pillBtnIdle} onPress={stepOnce}>
                <Text class="text-[12px] text-[#f7f5f0]">Pas</Text>
              </View>
              <View role="button" class={pillBtnIdle} onPress={resetSim}>
                <Text class="text-[12px] text-[#f7f5f0]">RAZ</Text>
              </View>

              <View class="mx-1 h-[16px] w-[1px] bg-[rgba(255,255,255,0.18)]" />

              {SPEEDS.map((s) => (
                <View
                  key={String(s)}
                  role="button"
                  class={speed() === s ? chipActive : chipIdle}
                  onPress={() => speed.set(s)}
                >
                  <Text class="text-[11px] text-[#f7f5f0]">
                    {formatSpeed(s)}
                  </Text>
                </View>
              ))}

              <View class="mx-1 h-[16px] w-[1px] bg-[rgba(255,255,255,0.18)]" />

              <View role="button" class={pillBtnIdle} onPress={resetCamera}>
                <Text class="text-[12px] text-[#f7f5f0]">Caméra</Text>
              </View>
              <View
                role="button"
                class={inspectorOpen() ? pillBtnActive : pillBtnIdle}
                onPress={() => inspectorOpen.set(!inspectorOpen())}
              >
                <Text class="text-[12px] text-[#f7f5f0]">Inspecteur</Text>
              </View>
              <View
                role="button"
                class={pillBtnIdle}
                onPress={() => zen.set(true)}
              >
                <Text class="text-[12px] text-[#f7f5f0]">Zen</Text>
              </View>
            </View>

            <View
              class={`flex-row items-center gap-2.5 px-3.5 py-2 ${liquidPillClass}`}
              style={liquidGlassStyle}
            >
              <Text class="text-[11px] font-semibold text-[#ffb068]">
                {stats().fps > 0 ? `${stats().fps.toFixed(0)} i/s` : "—"}
              </Text>
              <Text class="text-[11px] text-[#d8dce6]">
                {stats().frameMs > 0 ? `${stats().frameMs.toFixed(1)} ms` : "—"}
              </Text>
              <Text class="text-[11px] text-[#9aa3b8]">{stats().host}</Text>
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

mount(App);
