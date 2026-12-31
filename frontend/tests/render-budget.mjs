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
      for (const { material } of game.terrain.group.children) {
        for (const terrainMaterial of [material].flat()) materialNames.set(terrainMaterial, "terrain");
      }
      materialNames.set(game.ocean.mat, "ocean");
      materialNames.set(game.sky.mat, "sky");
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
      const cityMeshes = new Map();
      const sampleCount = 20;
      let calls = 0;
      const render = renderer.renderBufferDirect;
      renderer.renderBufferDirect = function(camera, world, geometry, material, object, group) {
        const count = renderer.info.render.triangles;
        const callsBefore = renderer.info.render.calls;
        render.call(this, camera, world, geometry, material, object, group);
        calls++;
        const key = materialNames.get(material) ?? material.type;
        const submitted = renderer.info.render.triangles - count;
        draws[key] = (draws[key] || 0) + submitted;
        if (key === "bld" || key === "road" || key === "hlod") {
          const totals = cityMeshes.get(object) ?? { calls: 0, triangles: 0 };
          totals.calls += renderer.info.render.calls - callsBefore;
          totals.triangles += submitted;
          cityMeshes.set(object, totals);
        }
      };
      try {
        for (let index = 0; index < sampleCount; index++) await new Promise(requestAnimationFrame);
      } finally {
        renderer.renderBufferDirect = render;
      }
      for (const name of Object.keys(draws)) draws[name] = Math.round(draws[name] / sampleCount);
      const triangles = Object.values(draws).reduce((total, value) => total + value, 0);
      const chunks = game.chunks;
      // Reconcile actual main-pass submissions with the worker's index ranges after timing.
      const city = {
        near: { calls: 0, triangles: 0, trimTriangles: 0, culledTriangles: 0 },
        far: { calls: 0, triangles: 0 },
        hlod: { calls: 0, triangles: 0 },
        road: { calls: 0, triangles: 0, gapTriangles: 0 },
      };
      function record(mesh, category) {
        const totals = cityMeshes.get(mesh);
        if (!totals) return 0;
        category.calls += totals.calls / sampleCount;
        category.triangles += totals.triangles / sampleCount;
        return totals.triangles / sampleCount;
      }
      const bounds = chunks.roadBounds.clone();
      for (const chunk of chunks.chunks.values()) {
        if (chunk.lod === "far") {
          for (const mesh of chunk.group.children) record(mesh, city.far);
          continue;
        }
        for (const { mesh, fullCount, trimCount, detailed, sections } of chunk.buildings ?? []) {
          const submitted = record(mesh, city.near);
          const { start, count } = mesh.geometry.drawRange;
          const expected = detailed ? fullCount : fullCount - trimCount;
          const end = start + expected;
          const ranges = !sections ? [{ start, count }] : mesh.geometry.groups;
          if (count !== expected) throw new Error(`Building LOD mismatch in chunk ${chunk.ck}`);
          if (sections && !mesh.castShadow && game.terrain.frustum.intersectsBox(mesh.geometry.boundingBox)) {
            for (let first = start, offset = 0; first < end; first += sections.sectionSize, offset += 6) {
              bounds.min.fromArray(sections.bounds, offset);
              bounds.max.fromArray(sections.bounds, offset + 3);
              if (!game.terrain.frustum.intersectsBox(bounds)) continue;
              const last = Math.min(first + sections.sectionSize, end);
              if (!mesh.visible || !ranges.some((range) => range.start <= first && range.start + range.count >= last)) {
                throw new Error(`Uncovered building section in chunk ${chunk.ck} at index ${first}`);
              }
            }
          }
          if (!submitted) continue;
          let previousEnd = start;
          let grouped = 0;
          const trimStart = start + fullCount - trimCount;
          for (const range of ranges) {
            const last = range.start + range.count;
            if (range.start < previousEnd || last > end || range.start % 3 || range.count % 3) {
              throw new Error(`Invalid building range in chunk ${chunk.ck}`);
            }
            previousEnd = last;
            grouped += range.count;
            city.near.trimTriangles += Math.max(0, last - Math.max(range.start, trimStart)) / 3;
          }
          if (grouped !== submitted * 3 || (mesh.castShadow && grouped !== expected)) {
            throw new Error(`Building range mismatch in chunk ${chunk.ck}`);
          }
          city.near.culledTriangles += (expected - grouped) / 3;
        }
        if (!chunk.road) continue;
        const { mesh, sectionSize, bounds: boxes } = chunk.road;
        const submitted = record(mesh, city.road);
        if (!submitted) continue;
        // Groups bridge short off-screen gaps. Count only the sections that meet the frustum.
        const { index, groups } = mesh.geometry;
        let required = 0;
        for (let offset = 0; offset < boxes.length; offset += 6) {
          bounds.min.fromArray(boxes, offset);
          bounds.max.fromArray(boxes, offset + 3);
          if (!game.terrain.frustum.intersectsBox(bounds)) continue;
          const start = offset / 6 * sectionSize;
          const end = Math.min(start + sectionSize, index.count);
          if (!groups.some(range => range.start <= start && range.start + range.count >= end)) {
            throw new Error(`Uncovered road section in chunk ${chunk.ck} at index ${start}`);
          }
          required += end - start;
        }
        const grouped = groups.reduce((sum, range) => sum + range.count, 0);
        if (grouped !== submitted * 3 || grouped < required) throw new Error(`Road range mismatch in chunk ${chunk.ck}`);
        city.road.gapTriangles += (grouped - required) / 3;
      }
      for (const sector of chunks.hlodSectors ?? []) record(sector.mesh, city.hlod);
      if (city.near.triangles + city.far.triangles !== (draws.bld ?? 0)
        || city.road.triangles !== (draws.road ?? 0) || city.hlod.triangles !== (draws.hlod ?? 0)) {
        throw new Error("City mesh totals differ from material submissions");
      }
      if (chunks.hlodSectors) {
        let expected = 0;
        for (let offset = 7; offset < chunks.hlodData.length; offset += 11) {
          const key = chunks.hlodData[offset];
          if (chunks.chunks.get(`n${key}`)?.state !== "ready" && chunks.chunks.get(`f${key}`)?.state !== "ready") expected++;
        }
        const frustum = game.terrain.frustum;
        let covered = 0;
        for (const { ranges, mesh, coverageMask, mask } of chunks.hlodSectors) {
          let visible = 0;
          for (const { ck, start, end, bit, bounds } of ranges) {
            const fallback = chunks.chunks.get(`n${ck}`)?.state !== "ready" && chunks.chunks.get(`f${ck}`)?.state !== "ready";
            const inView = fallback && frustum.intersectsBox(bounds);
            if (Boolean(coverageMask & bit) !== fallback || Boolean(mask & bit) !== inView) {
              throw new Error(`HLOD chunk ${ck} coverage or frustum mismatch`);
            }
            if (fallback) covered += (end - start) / 11;
            if (inView) visible += (end - start) / 11;
          }
          if (mesh.count !== visible || mesh.visible !== (visible > 0)) {
            throw new Error(`HLOD sector: expected ${visible} instances, got ${mesh.count}`);
          }
        }
        if (covered !== expected || chunks.stats.hlod !== expected) throw new Error(`HLOD coverage: expected ${expected}, got ${covered}`);
      }
      const buffers = new Set();
      game.chunks.group.traverse((node) => {
        if (!node.geometry) return;
        const attributes = [...Object.values(node.geometry.attributes), node.geometry.index, node.instanceMatrix, node.instanceColor];
        for (const attribute of attributes) if (attribute) buffers.add(attribute.array.buffer);
      });
      const metadataBuffers = new Set();
      const buildingMetadataBuffers = new Set();
      for (const chunk of chunks.chunks.values()) {
        if (chunk.road) metadataBuffers.add(chunk.road.bounds.buffer);
        for (const building of chunk.buildings ?? []) {
          if (building.sections) buildingMetadataBuffers.add(building.sections.bounds.buffer);
        }
      }
      const chunkGeometryBytes = [...buffers].reduce((total, buffer) => total + buffer.byteLength, 0);
      const roadCullingBytes = [...metadataBuffers].reduce((total, buffer) => total + buffer.byteLength, 0);
      const buildingCullingBytes = [...buildingMetadataBuffers].reduce((total, buffer) => total + buffer.byteLength, 0);
      const metadataBytes = roadCullingBytes + buildingCullingBytes;
      // Totals cover unique typed-array buffers, excluding JS objects and GPU allocations.
      return {
        fps: +(samples.length * 1000 / (last - start)).toFixed(1), p95ms: +samples[Math.floor(samples.length * 0.95)].toFixed(1),
        calls: +(calls / sampleCount).toFixed(1), triangles, mainTriangles: triangles - (draws.MeshDepthMaterial || 0), draws, city,
        chunkGeometryBytes, roadCullingBytes, buildingCullingBytes,
        chunkMiB: +(chunkGeometryBytes / 1048576).toFixed(2),
        chunkCpuMetadataMiB: +(metadataBytes / 1048576).toFixed(3),
        chunkTrackedMiB: +((chunkGeometryBytes + metadataBytes) / 1048576).toFixed(3),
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
