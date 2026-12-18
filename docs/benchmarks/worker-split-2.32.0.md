# Worker split, 2.32.0 (#954)

How a render splits across worker threads, and what passing its samples back costs. Measured with
`scripts/measure-worker-split.mjs` on the 2.32.0 release branch (kernel kit on, fixed 32 MiB kernel memory), Node.js 22,
Linux x64, 4 CPUs. One run per row; the records are
[2026-12-18-worker-split-2.32.0-copy.json](2026-12-18-worker-split-2.32.0-copy.json) and
[2026-12-18-worker-split-2.32.0-move.json](2026-12-18-worker-split-2.32.0-move.json).

Each case is rendered in N bands of rows through the engine's region option, one band per worker. "Render" is the sum of the
workers' render seconds; "longest" is the slowest band. "Copy" posts each band's samples by structured clone; "move" transfers
the buffer. Rows with 8 workers run on 4 CPUs, so their times include waiting for a CPU; they are kept to show the cost of
oversubscription, not as a scaling result.

## Wall and CPU seconds (copy)

| Case | Workers | Wall s | CPU s | Module load s (sum) | Setup s (sum) | Render s (sum) | Longest band s |
|---|---:|---:|---:|---:|---:|---:|---:|
| default-fast | 1 | 1.06 | 1.24 | 0.12 | 0.00 | 0.90 | 0.90 |
| default-fast | 2 | 0.74 | 1.74 | 0.25 | 0.00 | 1.12 | 0.57 |
| default-fast | 4 | 0.77 | 2.76 | 0.71 | 0.00 | 2.09 | 0.54 |
| default-fast | 8 | 1.26 | 4.77 | 2.81 | 0.00 | 5.84 | 0.80 |
| catalogue-fast | 1 | 2.63 | 3.20 | 0.11 | 0.00 | 2.48 | 2.48 |
| catalogue-fast | 2 | 1.84 | 4.58 | 0.25 | 0.00 | 3.34 | 1.68 |
| catalogue-fast | 4 | 1.85 | 7.14 | 0.65 | 0.00 | 6.51 | 1.65 |
| catalogue-fast | 8 | 3.53 | 12.97 | 2.95 | 0.00 | 21.60 | 3.03 |
| mixed-light | 1 | 12.30 | 12.84 | 0.12 | 0.17 | 11.98 | 11.98 |
| mixed-light | 2 | 6.85 | 13.68 | 0.25 | 0.38 | 12.07 | 6.48 |
| mixed-light | 4 | 4.64 | 16.82 | 0.76 | 1.20 | 15.00 | 4.11 |
| mixed-light | 8 | 5.25 | 19.69 | 2.84 | 5.10 | 27.18 | 4.17 |
| dof-near-s1 | 1 | 3.49 | 4.60 | 0.11 | 0.16 | 3.18 | 3.18 |
| dof-near-s1 | 2 | 2.25 | 5.83 | 0.27 | 0.33 | 3.75 | 1.90 |
| dof-near-s1 | 4 | 1.98 | 7.45 | 0.71 | 1.07 | 5.81 | 1.50 |
| dof-near-s1 | 8 | 3.20 | 12.35 | 2.75 | 4.33 | 16.50 | 2.24 |

The move runs gave the same wall times within run-to-run noise (for example mixed-light × 4: 4.26 s move, 4.64 s copy;
catalogue-fast × 4: 2.00 s move, 1.85 s copy).

## Passing the samples back

| Case | Bytes per render | Copy, post to receipt | Move, post to receipt |
|---|---:|---|---|
| default-fast, catalogue-fast | 4,718,592 | 3.3–6.0 ms (1–4 workers), 14–15 ms (8) | 0.2–0.9 ms (1–4 workers), 7–17 ms (8) |
| dof-near-s1 | 99,072 | 0.4–3.5 ms (1–4 workers), 4.9 ms (8) | 0.1–0.5 ms (1–4 workers), 2.5 ms (8) |
| mixed-light | 25,344 | 0.2–0.7 ms (1–4 workers), 8.9 ms (8) | 0.2–0.5 ms (1–4 workers), 1.0 ms (8) |

Against renders of 0.5 s and more, either way of passing the samples costs under 1 % at 1–4 workers.

## A transfer slows the worker that sends it

A transfer detaches the sent buffer in the sender's realm. In V8 the first detached `ArrayBuffer` in a realm slows that
realm's later typed-array access (the same effect as #958, where a growing WebAssembly memory detached its old buffer). To
check whether this reaches a persistent worker, one worker rendered dof-near-s1, posted an 8 KiB buffer by copy or by
transfer, and rendered again. CPU seconds of the first and second render, three runs each:

| Run | Copy: first / second | Move: first / second |
|---|---|---|
| 1 | 3.23 / 3.36 | 3.40 / 3.97 |
| 2 | 3.36 / 3.41 | 3.35 / 3.82 |
| 3 | 3.25 / 3.46 | 3.27 / 3.79 |

After a transfer the worker's next render took 3.79–3.97 CPU s against 3.36–3.46 s after a copy, about 13–15 % slower. A
worker that renders once and exits is not affected. A worker kept for several renders is better off copying its results;
in a browser this has not been measured.

## What this shows

- **Splitting helps up to the core count, less than linearly.** Wall time at 4 workers is 0.73× (default-fast), 0.70×
  (catalogue-fast), 0.38× (mixed-light) and 0.57× (dof-near-s1) of one worker. Mixed-light, the slowest case, gains most.
- **Each band repeats work.** Summed render seconds grow with the number of bands: catalogue-fast 2.48 s at 1 band, 6.51 s at
  4 (2.6×); dof-near-s1 3.18 s and 5.81 s (1.8×). Setup seconds grow with the band count too (mixed-light 0.17 s to 1.20 s).
  A band renders its rows, but preparation that depends on the whole view (catalogue rays, defocus regrouping) runs again in
  each band. Shared preparation is the change these numbers point to; it is not part of 2.32.0.
- **Module load is a fixed cost per worker:** about 0.12 s alone, 0.16–0.19 s each at 4 workers on 4 CPUs. A long-lived
  worker pays it once.
- **Not measured:** a browser's workers.

## Apple silicon

The same script on the same commit on the maintainer's Mac: Apple M5 Pro (6 performance and 12 efficiency cores), macOS 27.3,
Node.js 26.13.1, on AC power. One run per row; wall seconds:

| Case | Copy × 1 | × 2 | × 4 | × 8 | Move × 1 | × 2 | × 4 | × 8 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| default-fast | 0.63 | 0.47 | 0.33 | 0.34 | 0.58 | 0.37 | 0.29 | 0.30 |
| catalogue-fast | 1.46 | 1.12 | 0.74 | 0.84 | 1.39 | 0.89 | 0.77 | 0.74 |
| mixed-light | 10.99 | 5.35 | 3.28 | 2.15 | 10.40 | 5.69 | 3.08 | 2.09 |
| dof-near-s1 | 1.63 | 1.01 | 0.74 | 0.66 | 1.53 | 0.94 | 0.73 | 0.68 |

At 4 workers the wall time is 0.52× (default-fast), 0.51× (catalogue-fast), 0.30× (mixed-light) and 0.45× (dof-near-s1) of one
worker. Only mixed-light keeps gaining at 8 workers (0.20×); for the fast cases the module load, about 0.07 s with one worker and
0.7–0.8 s summed at 8, cancels the gain past 4. Handing back 4.7 MB took 0.6–1.2 ms by copy and 0.1–0.7 ms by move, within the
run-to-run noise of the totals. Peak heap was 26–53 MiB per worker.
