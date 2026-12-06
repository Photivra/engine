# facade/layered-chart-preset.ts public contracts

The package and root API versions are recorded once in [Navigation](../API_REFERENCE.md) · [Developer guide](https://github.com/Photivra/engine/blob/main/docs/DEVELOPERS.md). Generated signatures retain independent schema/model versions. Only the exports listed here are root-package contracts; module-local helpers are not supported deep imports.

## LAYERED_CHART_PRESET_SCALES

Preset scales: the first depth step from the focus plane.

```ts
LAYERED_CHART_PRESET_SCALES = Object.freeze({ macro: 0.001, tabletop: 0.01, large: 0.25 })
```

## LAYERED_CHART_PRESET_STEP_RATIO

Growth of successive depth steps away from the focus plane (owner decision 5 of the 2.27.0 plan).

```ts
LAYERED_CHART_PRESET_STEP_RATIO = 1.5
```

## resolveLayeredChartPreset

The staircase preset: `cards` cards (default 5, 1 to 9) with one at the focus distance, the rest stepping back and to the right,
each overlapping the one behind it, and a back plane with a grid of point lights two steps beyond the farthest card (the next two
steps of the series behind the focus plane).

Spacing. Behind the focus plane the steps grow geometrically from a first step by a ratio r: d_i = s + first·(1 + r + … + r^(i−1)).
Without `spacing` the first step is the scale's (`macro` 1 mm, `tabletop` 1 cm, `large` 0.25 m) and r is
{@link LAYERED_CHART_PRESET_STEP_RATIO} (1.5). In front of the focus plane the cards are placed symmetric in defocus: the blur
diameter c = f²·|s − d|/(N·d·(s − f)) is proportional to |s − d|/d, so the front card matching d_i is at s·d_i/(2·d_i − s),
whatever the lens. More cards then sit where sharpness changes fastest.

From 2.30.0 (#812), `spacing: { firstStepM, stepRatio }` sets either number (the other keeps its default); omitted, the scene is
the same as before, bit for bit. A wider spacing shows more of the change in blur, and costs more to render: each card's blur
diameter grows with its distance from the focus plane (the formula above), the layered sum's work at a card edge grows with the
square of the kernel radius, and a scene whose largest kernel radius is beyond `LAYERED_CHART_LIMITS.maximumEdgeKernelRadiusSites`
is refused. `calculateLayeredChartKernelRadii` gives each surface's radius for a lens, aperture and pixel pitch before rendering.
Refused, naming the option: a first step that is not above 0, a ratio under 1, a nearest card within 1.01 focal lengths, steps so
small that two surfaces fall at one distance, and a back plane beyond 1e6 m.

Each card shows a Siemens star and its depth label (from 2.30.0 with its unit, #813) and, from 2.30.0 (#816), a dark border along
its edges that shows where it overlaps the next, unless `border: false`. From 2.30.0 (#819) each card also reports
`depthLabelText`, the characters its label prints, and `starCenter`, its star's center in frame units (where a distortion-free
rectilinear capture renders it); `resolveLayeredChartScene` ignores both. The lights' intensity, 0.05 cd per square meter of distance, gives every
scale the same illuminance at the lens (a starting value, to be revisited once the presets can be looked at).

```ts
export function resolveLayeredChartPreset(input: PresetDepthInput & { focusDistanceM: number; aspect?: number; pointLights?: boolean; border?: boolean }): LayeredChartPresetScene;
```

This call is synchronous; any supplied provider must follow its explicit synchronous contract.
