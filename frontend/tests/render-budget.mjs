import { launch } from "./harness.mjs";

const quality = process.env.XL_QUALITY || "high";
const session = await launch({ width: 1600, height: 900, quality });
const { browser, page, ev, waitFor, sleep, logs, shot } = session;
page.on("console", (message) => {
  if (message.type() === "error") console.error(`[browser] ${message.text()} (${message.location().url || "inline"}:${message.location().lineNumber || 0})`);
});
try {
  const client = await page.createCDPSession();
  await ev(() => {
    const game = window.__xl;
    game.start("new");
    game.weather.timeScale = 0;
    document.body.classList.add("shot-clean");
  });
  await waitFor(() => window.__xl.sys.landmarks.heroModels.length >= 33, 90000);
  const cameras = [
    ["harbour", -45, 9590, "golden", 16.8, [-65, 8, 9589, -170, 5, 9650]],
    ["downtown", -1650, 6150, "partly", 15, [-1650, 43, 6150, -1250, 25, 5950]],
    ["coast", 5450, 8550, "clear", 14, [5450, 26, 8550, 5650, 9, 8700]],
    ["wetland", 6420, -2200, "clear", 16, [6420, 14, -2200, 6520, 5, -2500]],
    ["skyline", -1400, 11800, "partly", 16.8, [-1400, 1850, 11800, 800, 40, 2200]],
  ].filter(([name]) => !process.env.XL_SCENES || process.env.XL_SCENES.split(",").includes(name));
  if (!cameras.length) throw new Error("Set XL_SCENES to a known scene name.");
  for (const scene of cameras) {
    await ev(([, east, south, preset, hour, camera]) => {
      const game = window.__xl;
      game.weather.setPreset(preset, false, true);
      game.weather.setHour(hour);
      game.player.teleport(east, south);
      game.debugCam = camera;
    }, scene);
    await waitFor(() => {
      const game = window.__xl;
      return game.chunks.nearReady(game.player.pos.x, game.player.pos.z) && !game.chunks.stats.pending;
    }, 90000);
    await sleep(1500);
    await client.send("HeapProfiler.collectGarbage");
    const heap = await client.send("Runtime.getHeapUsage");
    const sample = await ev(async () => {
      const game = window.__xl;
      const renderer = game.renderer;
      const materialNames = new Map(Object.entries(game.chunks.mats).map(([name, material]) => [material, name]));
      const samples = [];
      let last = await new Promise(requestAnimationFrame);
      const start = last;
      while (last - start < 2500) {
        const now = await new Promise(requestAnimationFrame);
        samples.push(now - last);
        last = now;
      }
      samples.sort((first, second) => first - second);
      const draws = {};
      const sampleCount = 20;
      let calls = 0;
      const render = renderer.renderBufferDirect;
      renderer.renderBufferDirect = function(camera, world, geometry, material, object, group) {
        const count = renderer.info.render.triangles;
        render.call(this, camera, world, geometry, material, object, group);
        calls++;
        const key = materialNames.get(material) ?? material.type;
        draws[key] = (draws[key] || 0) + renderer.info.render.triangles - count;
      };
      try {
        for (let index = 0; index < sampleCount; index++) await new Promise(requestAnimationFrame);
      } finally {
        renderer.renderBufferDirect = render;
      }
      for (const name of Object.keys(draws)) draws[name] = Math.round(draws[name] / sampleCount);
      const triangles = Object.values(draws).reduce((total, value) => total + value, 0);
      const chunks = game.chunks;
      if (chunks.hlodSectors) {
        let expected = 0;
        for (let offset = 7; offset < chunks.hlodData.length; offset += 11) {
          const key = chunks.hlodData[offset];
          if (chunks.chunks.get(`n${key}`)?.state !== "ready" && chunks.chunks.get(`f${key}`)?.state !== "ready") expected++;
        }
        const actual = chunks.hlodSectors.reduce((total, sector) => total + (sector.mesh.visible ? sector.mesh.count : 0), 0);
        if (actual !== expected || chunks.stats.hlod !== expected) throw new Error(`HLOD coverage: expected ${expected}, got ${actual}`);
      }
      const buffers = new Set();
      game.chunks.group.traverse((node) => {
        if (!node.geometry) return;
        const attributes = [...Object.values(node.geometry.attributes), node.geometry.index, node.instanceMatrix, node.instanceColor];
        for (const attribute of attributes) if (attribute) buffers.add(attribute.array.buffer);
      });
      return {
        fps: +(samples.length * 1000 / (last - start)).toFixed(1), p95ms: +samples[Math.floor(samples.length * 0.95)].toFixed(1),
        calls: +(calls / sampleCount).toFixed(1), triangles, mainTriangles: triangles - (draws.MeshDepthMaterial || 0), draws,
        chunkMiB: +([...buffers].reduce((total, buffer) => total + buffer.byteLength, 0) / 1048576).toFixed(2),
        ...renderer.info.memory, size: [renderer.domElement.width, renderer.domElement.height],
      };
    });
    console.log(JSON.stringify({ scene: scene[0], quality, usedHeapMiB: +(heap.usedSize / 1048576).toFixed(2), ...sample }));
    await shot(`budget-${scene[0]}`);
  }
  const errors = logs.filter((line) => /\[error\]|\[pageerror\]|webgl|shader/i.test(line));
  if (errors.length) throw new Error(errors.join("\n"));
} finally {
  await browser.close();
}
