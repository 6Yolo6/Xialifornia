import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire, Module } from "node:module";
import { fileURLToPath } from "node:url";

const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = path.join(frontendRoot, "src/gta/gta.ts");
const require = createRequire(path.join(frontendRoot, "package.json"));
const ts = require("typescript");
const THREE = require("three");
const source = fs.readFileSync(sourcePath, "utf8");
const output = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

const notices = [];
const storeStub = {
  toast: (...args) => notices.push(args),
  bump() {},
  set() {},
};
const stubs = new Map([
  ["../game/env", { env: { uSea: { value: 0.6 } } }],
  ["../game/kit", { DynLabel: class {} }],
  ["../game/store", { store: storeStub }],
  ["../world/WorldData", { F: {} }],
  ["../characters/models", { bakeStaticGroup() {}, box() {}, cyl() {}, label() {}, M() {}, makePoliceCar() {}, makeVehicle() {} }],
  ["../city/frond", { palmFrond: () => new THREE.BufferGeometry() }],
  ["./showroom", { displayPlinth() {}, lightDisplayCar() {} }],
]);
const originalLoad = Module._load;
const compiled = new Module(sourcePath);
compiled.filename = sourcePath;
compiled.paths = Module._nodeModulePaths(path.dirname(sourcePath));
Module._load = function (request, parent, isMain) {
  if (request === "three") return THREE;
  if (stubs.has(request)) return stubs.get(request);
  return originalLoad.call(this, request, parent, isMain);
};
try {
  compiled._compile(output, sourcePath);
} finally {
  Module._load = originalLoad;
}

const { GtaSandbox, activeMissionVehicle } = compiled.exports;
let passed = 0;
function check(name, action) {
  action();
  passed++;
  console.log(`PASS ${name}`);
}

function vehicle({ x = 0, y = 0, z = -10, speed = 40, mode = "car", isAir = false, isSea = false, airborne = false, drifting = false } = {}) {
  return {
    pos: new THREE.Vector3(x, y, z), speed, mode, isAir, isSea, airborne, drifting,
    spec: { width: 1.96 }, nitro: 0.2, driftScore: 0, driftMult: 1,
  };
}

function speedTrapRun(targetKmh = 105) {
  const rewards = [];
  const gate = { x: 0, y: 0, z: 0, yaw: 0, name: "test gate", targetKmh, bestKmh: 0, done: false, cd: 0, flashT: 0 };
  const sandbox = Object.create(GtaSandbox.prototype);
  sandbox.speedTraps = [gate];
  sandbox.trapPositions = new WeakMap();
  sandbox.g = {
    sys: { audio: { playSfx() {} } },
    addMoney: (...args) => rewards.push(args),
  };
  return { sandbox, gate, rewards };
}

function missionSandbox(mission, currentVehicle, { locked = false, playerAt = new THREE.Vector3() } = {}) {
  const rewards = [];
  const sandbox = Object.create(GtaSandbox.prototype);
  Object.assign(sandbox, {
    g: {
      camera: { position: new THREE.Vector3(), quaternion: {} },
      started: true,
      player: { locked, pos: playerAt, moving: 0 },
      vehicles: { current: currentVehicle },
      sys: { audio: { playSfx() {} } },
      nav: { set() {} },
      addMoney: (...args) => rewards.push(args),
    },
    mission,
    gtaMode: false,
    wanted: 0,
    speedHeatT: 0,
    pavilions: [],
    stuntRamps: [],
    speedTraps: [],
    trapPositions: new WeakMap(),
    displayCar: null,
    stopCalls: 0,
  });
  sandbox.stopMission = function () { this.stopCalls++; this.mission = null; };
  return { sandbox, rewards };
}

check("mission vehicle identity permits only the assigned active vehicle", () => {
  const assigned = vehicle();
  assert.equal(activeMissionVehicle(assigned, assigned), assigned);
  assert.equal(activeMissionVehicle(assigned, null), null);
  assert.equal(activeMissionVehicle(assigned, vehicle()), null);
});

check("drift mission accepts points from its active drifting car", () => {
  const assigned = vehicle({ drifting: true });
  const { sandbox } = missionSandbox({ id: "drift_master", vehicle: assigned, driftTotal: 250 }, assigned);
  sandbox.onDriftPoints(40, 40, 1, assigned);
  assert.equal(sandbox.mission.driftTotal, 290);
});

check("drift mission rejects walking, substitute vehicles and invalid drift points", () => {
  const assigned = vehicle({ drifting: true });
  const substitute = vehicle({ drifting: true });
  const { sandbox } = missionSandbox({ id: "drift_master", vehicle: assigned, driftTotal: 250 }, assigned);
  for (const [candidate, current, points] of [
    [assigned, null, 40],
    [substitute, substitute, 40],
    [{ ...assigned, mode: "bike" }, assigned, 40],
    [{ ...assigned, isAir: true }, assigned, 40],
    [{ ...assigned, isSea: true }, assigned, 40],
    [{ ...assigned, airborne: true }, assigned, 40],
    [{ ...assigned, drifting: false }, assigned, 40],
    [assigned, assigned, Number.NaN],
    [assigned, assigned, -10],
  ]) {
    sandbox.g.vehicles.current = current;
    sandbox.onDriftPoints(points, points, 1, candidate);
  }
  assert.equal(sandbox.mission.driftTotal, 250);
});

check("protected-flow rejection leaves the current mission intact", () => {
  const existing = { id: "street_race" };
  const { sandbox } = missionSandbox(existing, null, { locked: true });
  sandbox.startMission("street_race");
  assert.equal(sandbox.mission, existing);
  assert.equal(sandbox.stopCalls, 0);
});

check("active mission completes its assigned vehicle's legal drift progress", () => {
  const assigned = vehicle({ drifting: true });
  const mission = { id: "drift_master", vehicle: assigned, driftTotal: 3001, driftTarget: 3000, timer: 30, reward: 2800 };
  const { sandbox, rewards } = missionSandbox(mission, assigned);
  sandbox.update(0.016);
  assert.equal(rewards.length, 1);
  assert.equal(rewards[0][0], 3300);
  assert.equal(sandbox.mission, null);
});

check("leaving or replacing the mission vehicle cancels progress and reward", () => {
  for (const current of [null, vehicle()]) {
    const assigned = vehicle();
    const mission = { id: "drift_master", vehicle: assigned, driftTotal: 4000, driftTarget: 3000, timer: 30, reward: 2800 };
    const { sandbox, rewards } = missionSandbox(mission, current);
    sandbox.update(0.016);
    assert.equal(rewards.length, 0);
    assert.equal(sandbox.mission, null);
    assert.equal(sandbox.stopCalls, 1);
  }
});

check("checkpoints use vehicle position, not a nearby walking player", () => {
  const assigned = vehicle({ x: 100, z: 100 });
  const playerAt = new THREE.Vector3(10, 0, 0);
  const cp = (x, z) => ({ pos: new THREE.Vector3(x, 0, z), yaw: 0, trackIdx: 0 });
  const mission = {
    id: "street_race", title: "test race", vehicle: assigned, checkpoints: [cp(0, 0), cp(10, 0), cp(20, 0)],
    trackPts: [], idx: 1, timer: 100, reward: 100, rivals: [], navSyncedIdx: -1,
    cpGroup: { position: { copy() {} }, rotation: {} },
    ringInner: { scale: { set() {} } }, padMesh: { scale: { set() {} } },
    arrow: { position: {}, rotation: {}, visible: false },
    nextGroup: { position: { copy() {} }, rotation: {}, visible: false },
    cpLabel: { mesh: { position: { set() {} }, scale: { set() {} }, quaternion: { copy() {} } }, set() {} },
  };
  const { sandbox } = missionSandbox(mission, assigned, { playerAt });
  sandbox.update(0.016);
  assert.equal(mission.idx, 1);
  assert.equal(sandbox.mission, mission);

  assigned.pos.set(10, 0, 0);
  sandbox.update(0.016);
  assert.equal(mission.idx, 2);
});

check("speed gate does not judge a fast approach before the gate plane", () => {
  notices.length = 0;
  const { sandbox, gate, rewards } = speedTrapRun();
  const car = vehicle({ z: -7, speed: 40 });
  sandbox.checkSpeedTraps(car, 0.016);
  car.pos.z = -2;
  sandbox.checkSpeedTraps(car, 0.125);
  assert.equal(gate.cd, 0);
  assert.equal(gate.done, false);
  assert.equal(rewards.length, 0);
  assert.equal(notices.length, 0);
});

check("speed gate rewards an eligible car at the interpolated crossing", () => {
  const { sandbox, gate, rewards } = speedTrapRun();
  const car = vehicle({ z: -2, speed: 40 });
  sandbox.checkSpeedTraps(car, 0.016);
  car.pos.z = 4;
  sandbox.checkSpeedTraps(car, 0.125);
  assert.equal(gate.done, true);
  assert.equal(gate.bestKmh, 144);
  assert.equal(gate.cd, 18);
  assert.equal(rewards.length, 1);
  assert.match(rewards[0][1], /144 km\/h/);
});

check("speed gate reports a genuine under-target crossing once", () => {
  notices.length = 0;
  const { sandbox, gate, rewards } = speedTrapRun();
  const car = vehicle({ z: -2, speed: 20 });
  sandbox.checkSpeedTraps(car, 0.016);
  car.pos.z = 2;
  sandbox.checkSpeedTraps(car, 0.05);
  assert.equal(gate.done, false);
  assert.equal(gate.bestKmh, 72);
  assert.equal(gate.cd, 18);
  assert.equal(rewards.length, 0);
  assert.equal(notices.length, 1);
  assert.match(notices[0][0], /72 km\/h/);
});

check("active vehicle updates feed the speed gate crossing detector", () => {
  const assigned = vehicle({ z: -2, speed: 40 });
  const { sandbox, gate, rewards } = speedTrapRun();
  gate.root = {};
  gate.flashMat = { color: { setHex() {} } };
  Object.assign(sandbox, {
    g: {
      camera: { position: new THREE.Vector3() },
      started: true,
      vehicles: { current: assigned },
      sys: { audio: { playSfx() {} } },
      addMoney: (...args) => rewards.push(args),
    },
    gtaMode: false,
    police: [],
    pavilions: [],
    stuntRamps: [],
    speedTraps: [gate],
    trapPositions: new WeakMap(),
    displayCar: null,
    wanted: 0,
    speedHeatT: 0,
    mission: null,
  });
  sandbox.update(0.016);
  assigned.pos.z = 2;
  sandbox.update(0.05);
  assert.equal(gate.done, true);
  assert.equal(rewards.length, 1);
});

check("speed gate rejects wrong vehicle types, missed lanes and teleport crossings", () => {
  const { sandbox, gate, rewards } = speedTrapRun();
  const bike = vehicle({ z: -2, speed: 40, mode: "bike" });
  sandbox.checkSpeedTraps(bike, 0.016);
  bike.pos.z = 2;
  sandbox.checkSpeedTraps(bike, 0.05);

  const boat = vehicle({ z: -2, speed: 40, isSea: true });
  sandbox.checkSpeedTraps(boat, 0.016);
  boat.pos.z = 2;
  sandbox.checkSpeedTraps(boat, 0.05);

  const missedLane = vehicle({ x: 12, z: -2, speed: 40 });
  sandbox.checkSpeedTraps(missedLane, 0.016);
  missedLane.pos.z = 2;
  sandbox.checkSpeedTraps(missedLane, 0.05);

  const teleported = vehicle({ z: -30, speed: 40 });
  sandbox.checkSpeedTraps(teleported, 0.016);
  teleported.pos.z = 30;
  sandbox.checkSpeedTraps(teleported, 0.016);

  assert.equal(gate.done, false);
  assert.equal(gate.cd, 0);
  assert.equal(gate.bestKmh, 0);
  assert.equal(rewards.length, 0);
});

console.log(`\n${passed} race checks passed.`);
