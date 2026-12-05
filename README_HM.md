# H.M. (هنري مولايسون) — Short render package

1. Unzip at the root of the repo (it adds `kit/`, `scripts/get-cairo.sh`, `.github/workflows/render-hm.yml`).
2. GitHub > Actions > **render-hm** > Run workflow (quality 0 = fast, 1 = motion blur).
3. The `smoke` job uploads 3 stills first: look at them before waiting for the full render.
4. Result: artifact **HM_final** (1080x1920, 30 fps, 49.6 s, with the narrator's voice, no music).

Film files: `kit/src/films/hm/` (film.ts = the 27 shots on the word timings, world.ts = the room, words.json = timings).
