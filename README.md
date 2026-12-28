# Scrapshift

[Run in your browser](index.html) · [Watch the walkthrough](demo/Scrapshift.mp4)

Can the next order fit on a scuffed roll end? Scrapshift looks for rectangular blanks on a photo of leftover sign vinyl. Its planning agent checks the proposed positions for fine scratches, rejects conflicts and tries again. A separate geometry check gates the final drawing.

## Run locally

Use Node.js 22 and a modern browser. The build requires no package installation, account, API key or network connection.

```sh
node tools/build.mjs
```

Open `dist/index.html` directly. For an HTTP preview, run the command below and open [localhost](http://127.0.0.1:4177/). Press Ctrl+C to stop.

```sh
node tools/serve.mjs --dist 4177
```

For static hosting, serve only `dist/index.html` over HTTPS. Preserve the file unchanged so its script and style hashes match. The browser must allow blob workers.

## Try the inspection loop

1. **Cobalt blue** starts automatically. Compare **Draft 1**, **Draft 2** and **Final plan**. The first two layouts conflict with fine damage. The third places all eight pieces.
2. Open **View trace** to see which pieces failed and which cell checks carried over. Choose **Mark damage**, select a cell under a piece and press **Replan**.
3. Select the sheet name and choose **Citrus yellow**. Seven of nine pieces fit in the returned plan. **Export plan** lists the two pending pieces without cut coordinates.

The three examples use procedurally generated sheets and fictional orders. These results describe those fixtures only.

## Try your own remnant

Photograph a flat, evenly lit, single-color sheet from directly overhead. Crop to all four edges, select **Load photo** and enter measured dimensions in whole millimetres. A new photo keeps the cut list and clears manual marks. Edit the rows and press **Run planner**, or paste this into **Import CSV**.

```csv
id,width_mm,height_mm,qty,rotate,rush
Fascia,230,150,1,1,1
Window,170,130,2,1,0
Panel,150,110,2,1,0
Decal,130,90,3,1,0
```

Use unique short IDs and up to 18 pieces total. Set `rotate` to 1 to permit a quarter turn and `rush` to 1 to prioritize a line. A 5 mm allowance on each side leaves at least 10 mm between adjacent blanks.

**Review the physical sheet before cutting.** Glare, perspective, patterns and faint defects can fool the detector. The SVG and printout are review drawings. CSV coordinates start at the upper left, increasing rightward and downward. Reloading clears edits.

## Verify

The [example receipt](examples/cobalt.json) comes from a browser run. Compare the [review drawing](examples/cobalt.svg) with the [coordinate list](examples/cobalt.csv). To verify a new run, choose **Export plan → Run receipt JSON** and use the downloaded file in the second command.

```sh
node --test tests/*.test.mjs
node tools/replay.mjs examples/cobalt.json
```

Sample receipts regenerate the image. Photo receipts retain orders and inspection evidence but omit the photo, so replay checks decisions and geometry only. Review IDs before sharing.

[Architecture and limits](docs/ARCHITECTURE.md) · [Credits](CREDITS.md)
