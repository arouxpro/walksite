# Walksite

Turn a phone walkthrough into a restaurant website. Drop in a recording, enter the business name, and open a full-screen pitch. Export a static site when the owner is ready. Add a navigable 3D tour from an existing Gaussian splat or an optional KIRI Engine scan.

[Open the restaurant demo](https://arouxpro.github.io/walksite/) · [Download the source](https://github.com/arouxpro/walksite/archive/refs/heads/main.zip)

![The dining room in the fictional Luma Trattoria sample](public/sample/poster.jpg)

## Run the studio

Install [Node.js](https://nodejs.org/) 22.16 or newer and [FFmpeg](https://ffmpeg.org/download.html) 6 or newer with `ffprobe` and `libx264` on your PATH. There are no npm packages to install.

```sh
git clone https://github.com/arouxpro/walksite.git
cd walksite
npm start
```

Open [127.0.0.1:4173](http://127.0.0.1:4173). If you downloaded the ZIP, extract it first, open a terminal inside the folder and run `npm start`. The editor listens only on this computer. The root `index.html` is a static example that you can also open directly. It shows a fictional restaurant using five photographs.

## Make a site

1. Choose **New site**. Enter the business name, location and category. You can also adapt the sample. The first recording replaces unchanged sample details with blank or generic fields.
2. Choose **Upload walkthrough** for local editing, or **Interactive 3D tour → Add** for cloud scanning. Select one continuous MP4, MOV or WebM, 1–180 seconds and up to 2 GiB. A 30–90 second landscape recording usually works well.
3. The editor trims dark ends, smooths motion when possible, adjusts color, removes audio and generates a short looping MP4, a poster and three stills. It keeps the camera path in order. The site uses a center crop, so keep important subjects near the middle. Stabilization uses the optional `libvidstab` filters. HDR input requires `zscale` and `tonemap`.
4. Check **Content** and **Design**. Add a story, a menu or menu link, directions, hours, a phone number and an existing reservation URL. Separate dishes from prices with `|`, one dish per line. Optional sections disappear when empty. Check factual details with the business before publishing.
5. Use the desktop and phone previews. **Preview** opens the pitch in its own tab. This address is local. Keep the editor running during your presentation.
6. Choose **Export site → Download ZIP**. Extract it and deploy the contents, including `assets/` and any `viewer.js`, at the root of your static host. Use HTTP or HTTPS for interactive tours. Review any guests, screens and signs that appear in the footage before sharing it.

## Capture for depth

Start across from the storefront and move sideways with the sign in view. Approach the entrance slowly, walk through, then move in a wide arc from left to right. Return from another angle, keeping recognizable details in view. Film when the room is quiet. Avoid digital zoom, cuts, captions and fast turns. A stationary pan provides little depth information.

## Optional interactive 3D

The video cover follows your actual recording. A separate **Explore in 3D** button opens the reconstructed scene on demand. The viewer uses WebGL 2, draws depth-sorted Gaussian splats and reduces detail for larger scans. Drag to rotate, use the wheel or pinch to zoom, and shift-drag or use two fingers to pan. **Look inside** moves the camera to the scene center. Use the rotation and reset controls if the scan starts at an awkward angle.

- **Existing scan** — Choose **Add → Import a Gaussian PLY**. Use an uncompressed binary little-endian 3D Gaussian splat up to 1 GiB, with position, DC color, opacity, scale and quaternion fields. Meshes, ordinary point clouds and compressed PLY variants are unsupported. Importing a scan is local. For your own site, add the walkthrough first.
- **New reconstruction** — Install Info-ZIP `unzip`. Copy `.env.example` to `.env`, enter your [KIRI developer key](https://docs.kiriengine.app/3dgs-scan/video-upload/) as `KIRI_API_KEY` and restart. Choose **Add → Choose video for KIRI**. This explicitly sends a silent, scaled copy of the recording to KIRI and can consume credits. The server polls for the result and validates it before adding the tour. The local video remains available if cloud processing fails. Stopping locally may leave an already submitted job running at KIRI.

For large scenes, check the host’s file limits and test on a phone. The viewer uses the base color coefficients. Fine view-dependent reflections and reconstruction quality depend on the input and the scan.

## Storage

Site details are saved in this browser’s local storage. Processed media stays in `.walksite/` on this computer. Keep the same browser, address and port to return to saved projects. Keep the tab and server open during processing. Originals are removed from the local working folder when a job finishes. An interruption can leave temporary files. Back up exports before clearing site data, deleting a project or removing the working folder.

Only the selected site and its processed assets go into an export. The server, API key, input recording and other projects stay out. The public sample is independent of your projects.

## Development

```sh
npm test
npm run demo
npm run pages
```

Tests use Node’s test runner, FFmpeg, ffprobe, Info-ZIP `zip` and `unzip`. They exercise real video edits, simulated cloud responses, PLY decoding, depth sorting, ZIP integrity, form exports and HTTP endpoints. They do not submit paid scans. `npm run demo` writes the standalone sample to `dist/`. `npm run pages` also regenerates the repository’s root demo from the same template. The editor and exported sites use browser-native JavaScript and CSS.
