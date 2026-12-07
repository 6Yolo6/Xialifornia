// 系统装配：按依赖顺序创建各玩法系统并注册到主循环。
import type { Game } from "./Game";
import { Audio } from "./audio";
import { Fly } from "./fly";
import { Music } from "./music";
import { env } from "./env";
import { Director, interiorLight } from "./kit";
import { Crowd } from "../ai/crowd";
import { Traffic } from "../ai/traffic";
import { Airport } from "../airport/airport";
import { Landmarks } from "../city/landmarks";
import { Ferry } from "../ferry/ferry";
import { GtaSandbox } from "../gta/gta";
import { Jobs } from "../jobs/jobs";
import { Metro } from "../metro/metro";
import { Sharing } from "../vehicles/sharing";

export async function installSystems(g: Game) {
  g.sys.director = new Director(g);
  const add = (k: string, s: any) => { g.sys[k] = s; if (typeof s.update === "function") g.systems.push(s); return s; };
  add("crowd", new Crowd(g)); add("traffic", new Traffic(g)); add("airport", new Airport(g)); add("metro", new Metro(g)); add("ferry", new Ferry(g)); add("jobs", new Jobs(g)); add("landmarks", new Landmarks(g)); add("audio", new Audio(g)); add("sharing", new Sharing(g)); add("fly", new Fly(g)); add("music", new Music(g)); add("gta", new GtaSandbox(g));
  g.scene.add(interiorLight);
  g.systems.push({ name: "interior", update() { const f = g.player.floor, ride = g.sys.director.ride, indoor = (!!f && f.id !== "airport") || g.sys.airport.indoor || (!!ride && !ride.outdoor) || (!!ride && g.player.firstPerson); const want = indoor ? 0.35 + env.uNight.value * 1.1 : 0; interiorLight.intensity += (want - interiorLight.intensity) * 0.08; } });
}
