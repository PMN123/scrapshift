# How Scrapshift checks a plan

Scrapshift combines deterministic computer vision with symbolic planning. Proposed cuts determine which cells need a closer look. When inspection overturns a proposal, the controller keeps the evidence, updates the constraints and searches again. The system uses no trained model or external inference service at runtime.

## One job, one worker

[`input.mjs`](../web/src/input.mjs) validates dimensions, IDs and flags, then expands quantities into unique pieces. Use an opaque, still JPEG or PNG up to 12 MiB and 24 megapixels. Both sides must span 96–12,000 pixels, with at least eight pixels per grid cell. Photo proportions must match the sheet within 2%.

[`session.mjs`](../web/src/session.mjs) transfers a copy of the raster to a dedicated worker. Edits invalidate the previous revision, cancel outstanding work and disable stale exports. A worker error or nine-second timeout withholds the result. Reloading clears the session. The packed page sets `connect-src 'none'`.

## What changes between passes

[`vision.mjs`](../web/src/vision.mjs) samples 64 points per 32 × 32 cell and estimates the background from RGB medians. A pixel's residual is its largest absolute channel difference. The outlier threshold is `max(28, 4 × median residual + 6)`. The scout rejects scans with a median residual above 16 or more than 35% outlier samples.

[`engine.mjs`](../web/src/engine.mjs) tracks blocked, clear and uninspected cells. Manual marks and cells with at least 12 outlier samples start blocked. The controller inspects every unknown cell reserved by a proposed blank, including its allowance. A cell fails if seven outliers connect, including diagonally, or if 32 outliers appear anywhere in it. After three rejected layouts the agent surveys all remaining unknown cells before a fourth search. Unused cells can otherwise remain uninspected.

## What the search guarantees

[`nest.mjs`](../web/src/nest.mjs) searches a grid of at most 40 × 40 cells. It rounds each oriented dimension plus twice the allowance up to whole cells. Incomplete right and bottom edge cells stay outside the search.

The objective favors rush count, then total count, then nominal cut area. Compactness breaks ties. Two greedy orders seed the search. Bounded beam searches vary piece order, compare edge contact and allow skips. A summed-area table answers collision queries in constant time. For at most 1,024 initial positions across all pieces and orientations, the planner can also try branch-and-bound. All passes for one proposal share 600,000 candidate checks.

| Receipt proof | Meaning for this grid and its exclusions |
| --- | --- |
| `all-fit` | Every requested copy was placed. |
| `area-bound` | The plan reaches an optimistic bound derived from available cells and job areas. |
| `enumerated` | Branch-and-bound ruled out a better job objective. |
| `null` | A better arrangement may exist. |

Proofs cover the three job objectives only. Gridding can discard viable space. Sheet use divides placed nominal area by total sheet area. It measures neither money saved nor physical stock quality.

## Release and replay

[`audit.mjs`](../web/src/audit.mjs) reconstructs cuts from the original orders and checks identities, permissions, bounds, spacing and full inspection coverage cell by cell. Before release the main thread recomputes the recorded observations from its retained pixels and repeats the audit.

[`release.mjs`](../web/src/release.mjs) rechecks geometry for SVG and CSV. The optional JSON receipt includes a raster digest and SHA-256 checksum over its source record and report. The checksum detects accidental changes. It cannot authenticate the creator. [Replay](../tools/replay.mjs) reconstructs decisions from recorded readings. For generated samples it also regenerates the pixels and repeats the whole run. Uploaded photos are excluded.
