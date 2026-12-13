# facade/layered-chart-preset.ts public contracts

The package and root API versions are recorded once in [Navigation](../API_REFERENCE.md) · [Developer guide](https://github.com/Photivra/engine/blob/main/docs/DEVELOPERS.md). Generated signatures retain independent schema/model versions. Only the exports listed here are root-package contracts; module-local helpers are not supported deep imports.

## calculateLayeredChartPresetFocusLimit

From 2.30.0 (#818): the smallest focus distance at which `resolveLayeredChartPreset`, given the same `scale`, `cards`, `lens` and
`spacing`, puts its nearest card at or beyond `nearestCardDistanceM` (a lens's minimum focus distance, for example), and the
preset's depth range: at `focusDistanceM` when given, else at the returned focus distance.

Closed form, from the preset's own arithmetic. With F = ⌊(cards − 1)/2⌋ cards in front of the focus plane the nearest card mirrors
the card F steps behind it, b = s + S (S the sum of the first F steps), so it stands at s·b/(2b − s) = s(s + S)/(s + 2S), which
grows with s; for a nearest distance D, s is the positive root of s² + (S − D)·s − 2SD = 0. With no card in front (1 or 2 cards)
the nearest card is the one at the focus distance, s = D. The answer is then raised by a few units in the last place, if needed,
until the preset's own arithmetic puts the nearest card at or beyond D, and it is never within 1.01 focal lengths. Inputs are
validated as the preset's, with the same messages; `nearestCardDistanceM` must be above 0, and an answer beyond 1e6 m is refused.
From 2.31.0 (#881) the answer is checked as the preset checks it, whether or not `focusDistanceM` is given: an answer the preset
refuses is thrown, with the preset's own message where `spacing` is given, else naming `nearestCardDistanceM` (an answer whose back
plane is beyond 1e6 m, #876, or whose depth labels repeat, #878).

From 2.31.0 (#834): a `focusDistanceM` the preset refuses (a nearest card within 1.01 focal lengths, a back plane beyond 1e6 m (#876),
cards that print the same depth label at hundredths of a millimeter (#832, #878), or with `spacing`, two surfaces at one distance)
still returns `minimumFocusDistanceM`, with `depthRange: null` and `refusal`: the preset's message and its `details` (#820). Without
such a distance `refusal` is absent.

```ts
export function calculateLayeredChartPresetFocusLimit(input: PresetDepthInput & { nearestCardDistanceM: number; focusDistanceM?: number }):
  { minimumFocusDistanceM: number; depthRange: LayeredChartPresetDepthRange | null; refusal?: { message: string; details: DistanceErrorDetails } };
```

This call is synchronous; any supplied provider must follow its explicit synchronous contract.

## LAYERED_CHART_PRESET_SCALES

Preset scales: the first depth step from the focus plane.

```ts
LAYERED_CHART_PRESET_SCALES = Object.freeze({ macro: 0.001, tabletop: 0.01, large: 0.25 })
```

## LAYERED_CHART_PRESET_STEP_RATIO

Growth of successive depth steps away from the focus plane (decision 5 of the 2.27.0 plan).

```ts
LAYERED_CHART_PRESET_STEP_RATIO = 1.5
```

## LayeredChartPresetCard

From 2.30.0 (#819): a preset card, with the derived fields a scene ignores.

```ts
export interface LayeredChartPresetCard extends LayeredChartCard {
  depthLabelText: string;
  starCenter: { u: number; v: number };
}
```

## LayeredChartPresetDepthRange

From 2.30.0 (#818): the preset's depth range at one focus distance.

```ts
export interface LayeredChartPresetDepthRange {
  focusDistanceM: number;
  /** The nearest card's distance, meters. */
  nearestCardDistanceM: number;
  /** The farthest card's distance, meters. */
  farthestCardDistanceM: number;
  backPlaneDistanceM: number;
}
```

## LayeredChartPresetScene

The preset's scene.

```ts
export interface LayeredChartPresetScene extends LayeredChartScene {
  cards: LayeredChartPresetCard[];
}
```

## LayeredChartPresetSpacing

From 2.30.0 (#812): the preset's depth spacing, `resolveLayeredChartPreset`'s `spacing`.

```ts
export interface LayeredChartPresetSpacing {
  /** The first depth step behind the focus plane, meters, above 0. Default: the scale's ({@link LAYERED_CHART_PRESET_SCALES}). */
  firstStepM?: number;
  /** Growth of each further step, 1 (equal steps) to 100. Default {@link LAYERED_CHART_PRESET_STEP_RATIO}. */
  stepRatio?: number;
}
```

## resolveLayeredChartPreset

The staircase preset: `cards` cards (default 5, 1 to 9) with one at the focus distance, the rest stepping back and to the right,
each overlapping the one behind it, and a back plane with a grid of point lights two steps beyond the farthest card (the next two
steps of the series behind the focus plane).

Spacing. Behind the focus plane the steps grow geometrically from a first step by a ratio r: d_i = s + first·(1 + r + … + r^(i−1)).
Without `spacing` the first step is the scale's (`macro` 1 mm, `tabletop` 10 mm, `large` 250 mm) and r is
{@link LAYERED_CHART_PRESET_STEP_RATIO} (1.5). In front of the focus plane the cards are placed symmetric in defocus: the blur
diameter c = f²·|s − d|/(N·d·(s − f)) is proportional to |s − d|/d, so the front card matching d_i is at s·d_i/(2·d_i − s),
whatever the lens. More cards then sit where sharpness changes fastest.

From 2.30.0 (#812), `spacing: { firstStepM, stepRatio }` sets either number (the other keeps its default); omitted, the scene is
the same as before, bit for bit. A wider spacing shows more of the change in blur, and costs more to render: each card's blur
diameter grows with its distance from the focus plane (the formula above), the layered sum's work at a card edge grows with the
square of the kernel radius, and a scene whose largest kernel radius is beyond `LAYERED_CHART_LIMITS.maximumEdgeKernelRadiusSites`
is refused. `calculateLayeredChartKernelRadii` gives each surface's radius for a lens, aperture and pixel pitch before rendering.
Refused, naming the option: a first step that is not above 0, a ratio under 1, a nearest card within 1.01 focal lengths, steps so
small that two surfaces fall at one distance, a back plane beyond 1e6 m (from 2.31.0, #876, also without `spacing`: a focus distance
within the back plane's distance behind it of 1e6 m, 2.5 mm for `macro` with 1 card to 5.2 m for `large` with 9, naming
`focusDistanceM`) and, from 2.31.0 (#832, #878), cards that print the same depth label at hundredths of a millimeter: with `spacing`,
steps too small (`spacing.firstStepM`); without it, a focus distance far smaller than the scale's first step (`focusDistanceM`).

Each card shows a Siemens star and its depth label (from 2.30.0 with its unit, #813) and, from 2.30.0 (#816), a dark border along
its edges that shows where it overlaps the next, unless `border: false`. From 2.30.0 (#819) each card also reports
`depthLabelText`, the characters its label prints, and `starCenter`, its star's center in frame units (where a distortion-free
rectilinear capture renders it); `resolveLayeredChartScene` ignores both. The lights' intensity, 0.05 cd per square meter of distance, gives every
scale the same illuminance at the lens (a starting value, to be revisited once the presets can be looked at). From 2.31.0 (#830) it is held at
`LAYERED_CHART_LIMITS.maximumCandela` (1e7 cd, a back plane beyond about 14,142 m), and the lights then report the intensity before the
hold, `uncappedLuminousIntensityCandela`, so the scene is one `resolveLayeredChartScene` accepts; the lights are then dimmer than that
rule gives.

```ts
export function resolveLayeredChartPreset(input: PresetDepthInput & { focusDistanceM: number; aspect?: number; pointLights?: boolean; border?: boolean }): LayeredChartPresetScene;
```

This call is synchronous; any supplied provider must follow its explicit synchronous contract.
