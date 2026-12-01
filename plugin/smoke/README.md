# AO bake smoke

Headless verification for the extract → `lightmap-studio` bake → glTF
write-back → save path. The page builds its own L-shaped room, so it needs no
workspace fixture.

Build the standalone page (not part of the deployed plugin):

```sh
cd plugin
AO_SMOKE_OUT=/tmp/ao-smoke-dist npx vite build --config vite.ao-smoke.config.ts
```

Serve the output with correct `application/wasm` MIME type and open
`/smoke/ao-smoke.html` in a browser with WebGL2 + `EXT_color_buffer_float`.
For headless Chrome on the verification server:

```sh
python3 -m http.server 18765 --bind 127.0.0.1 --directory /tmp/ao-smoke-dist
CHROME_SHELL_PATH=$HOME/browsers/chrome-headless-shell/linux-131.0.6778.264/chrome-headless-shell-linux64/chrome-headless-shell \
  <your puppeteer/CDP runner> http://127.0.0.1:18765/smoke/ao-smoke.html
```

Wait until `#result` no longer reads `running`; a pass is a JSON object with
`"ok":true`, `"uvSet":1`, at least two images, and the `.gltf` data-URI
assertions completed. See `openspec/changes/m5-ao-bake/verification.md` for the
recorded run.
