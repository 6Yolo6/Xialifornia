// IndexedDB 存档
import { CONFIG } from "./config";
import { idbGet, idbSet } from "../world/pack";
export interface SaveData { v: number; savedAt: string; x: number; y: number; z: number; yaw: number; date: string; hour: number; weather: string; money: number; stats: any; quality: string; airportMode: string; card: number }
export const saveGame = (d: SaveData) => idbSet(CONFIG.saveDb, "slot0", d);
export const loadGame = () => idbGet<SaveData>(CONFIG.saveDb, "slot0");
