import assert from "node:assert/strict";
import { launch } from "./harness.mjs";

const { browser, page, ev, shot, waitFor, sleep, logs } = await launch({ quality: "high" });
const ready = async () => {
  await waitFor(() => {
    const game = window.__xl;
    return game.chunks.nearReady(game.player.pos.x, game.player.pos.z) && !game.chunks.stats.pending;
  }, 120000);
  await sleep(750);
};
try {
  await ev(() => {
    const game = window.__xl;
    game.start("new");
    game.weather.setPreset("golden", true, true);
    game.weather.timeScale = 0;
  });
  await ready();
  await shot("beach-play");
  await ev(() => document.body.classList.add("shot-clean"));
  await shot("beach");
  const recovery = await ev(() => {
    const game = window.__xl;
    const vehicles = game.vehicles;
    const car = vehicles.summon("sports");
    vehicles.enter(car);
    const origin = car.pos.clone();
    vehicles.launchStunt(car, 12);
    vehicles.exit();
    const stillDriving = vehicles.current === car;
    car.pos.set(12000, 0, 15000);
    car.vy = -10;
    vehicles.drive(1 / 30);
    const rescued = !car.airborne && car.pos.distanceTo(origin) < 12 && car.pos.distanceTo(game.player.pos) < 0.1;
    vehicles.launchStunt(car, 18);
    car.pos.y += 25;
    vehicles.exit(true);
    const forced = !vehicles.current && !car.airborne && car.pos.distanceTo(game.player.pos) < 0.1;
    const lights = car.brakeLightMats;
    car.braking = false;
    vehicles.sync(car);
    const dim = lights[0].color.r;
    car.braking = true;
    vehicles.sync(car);
    return { stillDriving, rescued, forced, brake: lights[0].color.r > dim };
  });
  assert.deepEqual(recovery, { stillDriving: true, rescued: true, forced: true, brake: true });
  await ev(() => window.__xl.sys.gta.teleportToInterior("dealership"));
  await ready();
  for (const [name, hour, camera] of [["day", 13, [3.8, 1.62, 3.95]], ["rear", 16, [3.6, 1.46, -3.65]], ["night", 22, [-4.1, 1.5, 3.7]]]) {
    await ev(([hour, camera]) => {
      const game = window.__xl;
      const car = game.sys.gta.displayCar;
      game.renderer.setAnimationLoop(null);
      car.rotation.y = 0;
      game.weather.setHour(hour);
      game.player.hidden = true;
      game.player.rig.root.visible = false;
      const local = (point) => car.localToWorld(car.position.clone().fromArray(point)).toArray();
      game.debugCam = [...local(camera), ...local([0, 0.65, 0])];
      for (let frame = 0; frame < 3; frame++) game.renderFrame(1 / 60);
    }, [hour, camera]);
    await sleep(450);
    await shot(`showroom-${name}`);
  }
  await ev(() => {
    const game = window.__xl;
    game.renderer.setAnimationLoop(() => game.renderFrame());
  });
  await page.setViewport({ width: 1024, height: 576, deviceScaleFactor: 1.25 });
  for (const [quality, grid] of [["low", 76], ["medium", 112], ["ultra", 148], ["high", 148]]) {
    await ev((quality) => window.__xl.applyQuality(quality), quality);
    await ready();
    const result = await ev(() => {
      const game = window.__xl;
      const target = game.composer?.renderTarget2;
      const canvas = game.renderer.domElement;
      const geometryOk = Object.values(game.chunks.geos).every((geometry) => geometry.attributes.position.array.every(Number.isFinite));
      return { grid: game.ocean.mesh.geometry.parameters.widthSegments, geometryOk,
        shadowMaps: [game.weather.sun, game.weather.sunFar].filter((sun) => sun.shadow.map).length,
        target: !target || (target.width === canvas.width && target.height === canvas.height && target.depthBuffer),
        context: !game.renderer.getContext().isContextLost(), perf: game.snapshot().perf.memory };
    });
    console.log(quality, result);
    assert.equal(result.grid, grid);
    if (quality === "low") assert.equal(result.shadowMaps, 0);
    assert(result.target && result.context && result.geometryOk);
  }
  await page.keyboard.press("Escape");
  await waitFor(() => window.__xl.paused);
  await sleep(1300);
  assert(await ev(() => window.__xl.sys.audio.master.gain.value < 0.02));
  await page.keyboard.press("Escape");
  await waitFor(() => !window.__xl.paused);
  const turn = await ev(() => {
    const game = window.__xl;
    game.renderer.setAnimationLoop(null);
    const display = game.sys.gta.displayCar;
    display.rotation.y = 0;
    for (let frame = 0; frame < 6; frame++) game.renderFrame(1 / 30);
    return display.rotation.y;
  });
  assert(Math.abs(turn - 0.074) < 0.0001);
  const showroom = await ev(() => {
    const game = window.__xl;
    const showroom = game.sys.gta;
    const paint = () => {
      const colors = [];
      showroom.displayCar.traverse((node) => {
        if (node.material?.name === "body_paint") colors.push(node.material.color.getHex());
      });
      return colors.length > 0 && colors.every((color) => color === 0x247ec4);
    };
    showroom.applyPaint(0x247ec4);
    const initial = showroom.releaseShowroomReflection;
    const camera = game.debugCam;
    game.debugCam = [-65, 8, 9589, -170, 5, 9650];
    for (let frame = 0; frame < 3; frame++) game.renderFrame(1 / 60);
    const released = !!initial && !showroom.releaseShowroomReflection && paint();
    game.debugCam = camera;
    for (let frame = 0; frame < 3; frame++) game.renderFrame(1 / 60);
    const rebound = !!showroom.releaseShowroomReflection && initial !== showroom.releaseShowroomReflection && paint();
    return { released, rebound };
  });
  assert.deepEqual(showroom, { released: true, rebound: true });
  assert.deepEqual(logs.filter((line) => /\[error\]|\[pageerror\]|webgl|shader/i.test(line)), []);
  console.log("PASS: render quality, tree geometry, vehicle recovery, brake lights, paused audio, fixed-step turntable and showroom materials");
} finally {
  await browser.close();
}
