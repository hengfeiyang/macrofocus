# MacroFocus

**Agent-ready focus stacking for Mac — pixel-faithful optics, zero generative pixels.**

MacroFocus aligns close-ups taken at different focus distances and combines the sharpest parts of each frame into one photograph, locally on an Apple silicon Mac with macOS 26 or later — interactively in the workbench, through Lightroom Classic, or via the built-in `--cli` and bundled Agent Skill.

[Explore the website](https://hengfeiyang.github.io/macrofocus/) ([简体中文](https://hengfeiyang.github.io/macrofocus/zh/)) · [Mac App Store](https://apps.apple.com/app/macrofocus/id6836346236) ([中国大陆](https://apps.apple.com/cn/app/macrofocus/id6836346236)) · [Product support](https://github.com/hengfeiyang/macrofocus/issues) · [Privacy](https://hengfeiyang.github.io/macrofocus/privacy/)

| Focus bracket | Depth map | Inspect at 100% |
| :---: | :---: | :---: |
| [![Layered exposures of a jewel beetle](frames/frame_0095.webp)](https://hengfeiyang.github.io/macrofocus/?frame=95) | [![Depth contours across the beetle’s shell](frames/frame_0285.webp)](https://hengfeiyang.github.io/macrofocus/?frame=285) | [![Magnified view of the compound eye](frames/frame_0380.webp)](https://hengfeiyang.github.io/macrofocus/?frame=380) |

Select a preview to jump to that step. To compare a simulated single exposure with the stacked view, choose **Try Focus Demo** on the [home page](https://hengfeiyang.github.io/macrofocus/). Drag the divider across the beetle’s eye, then switch to the wing case.

## Photography guides

- [Stack the 24-frame pinecone demo](https://hengfeiyang.github.io/macrofocus/blog/first-stack/). Compare the tip in frame 12 with the finished stack at 100%. Look for a pale rim or a second outline.
- [Work with Lightroom Classic](https://hengfeiyang.github.io/macrofocus/blog/lightroom-classic/). Choose between camera originals and 16-bit TIFFs with your edits applied, then bring the result back into your catalog.
- [Compare settings with an AI assistant](https://hengfeiyang.github.io/macrofocus/blog/ai-focus-stacking/). Use the sample prompt to generate matching crops at Radius 4, 8, and 12. Follow a single hair across all three crops to see how its edges change.

## Preview the website locally

This repository contains the static website and guides. From the repository root, start a local HTTP server so [app.js](app.js) can fetch the [frame manifest](frames/manifest.json).

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [the home page](http://127.0.0.1:8000/) or [jump to the depth map](http://127.0.0.1:8000/?frame=285). No build step is required.

GitHub Pages publishes the root of `main` at `/macrofocus/`. Keep asset paths relative so they work both locally and on GitHub Pages.
