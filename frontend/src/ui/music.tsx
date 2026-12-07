// 音乐面板：程序化原创曲目（自动 / 手动选曲）与本机音乐歌单。
import { useEffect, useRef, useState } from "react";
import type { Game } from "../game/Game";
import { CONFIG } from "../game/config";
import { TRACKS, Music } from "../game/music";
import { useUI } from "../game/store";
import { Panel } from "./panels";

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const mb = (n: number) => (n / 1048576).toFixed(1) + " MB";

function Spectrum({ music }: { music: Music }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { let raf = 0, alive = true; const loop = () => { if (!alive) return; const cv = ref.current; if (cv) { const c = cv.getContext("2d")!, L = music.levels(), W = cv.width, H = cv.height, n = 24; c.clearRect(0, 0, W, H); for (let i = 0; i < n; i++) { const v = L[i] / 255, h = Math.max(2, v * H); c.fillStyle = `hsl(${28 + i * 9}, 90%, ${52 + v * 18}%)`; c.fillRect(i * (W / n) + 1, H - h, W / n - 2, h); } } raf = requestAnimationFrame(loop); }; raf = requestAnimationFrame(loop); return () => { alive = false; cancelAnimationFrame(raf); }; }, [music]);
  return <canvas ref={ref} className="spectrum" width={360} height={46} />;
}

export function MusicBody({ game: g }: { game: Game }) {
  useUI(); const m: Music = g.sys.music, files = useRef<HTMLInputElement>(null), dir = useRef<HTMLInputElement>(null), [, re] = useState(0), i = m.info(), amb = g.sys.audio;
  useEffect(() => { const t = setInterval(() => re((x) => x + 1), 500); return () => clearInterval(t); }, []);
  useEffect(() => { dir.current?.setAttribute("webkitdirectory", ""); }, []);
  const total = m.local.reduce((s, x) => s + x.size, 0), auto = m.pickAuto(), add = (e: React.ChangeEvent<HTMLInputElement>) => { if (e.target.files?.length) m.addFiles(e.target.files); e.target.value = ""; };
  return <>
    <div className="readout"><b className="np">{i.title ?? "音乐已关闭"}</b>
      <span>{m.mode === "local" ? `本地歌单 ${m.localIdx + 1} / ${m.local.length}${i.dur ? ` · ${mmss(i.pos)} / ${mmss(i.dur)}` : ""}` : m.mode === "off" ? "按 K 或选择下方模式开启" : `${i.track.en} · ${i.track.mood} · ${i.track.bpm} BPM · ${m.mode === "auto" ? "随时段 / 天气 / 区域自动选曲" : "手动选曲"}`}</span>
      <Spectrum music={m} />
      {m.mode === "local" && i.dur > 0 && <input type="range" min={0} max={1} step={0.001} value={i.pos / i.dur} onChange={(e) => m.seek(+e.target.value)} />}
      {!i.running && <span className="warn">浏览器要求先与页面交互才能发声：点击任意按钮即可开始播放。</span>}</div>
    <div className="row"><button onClick={() => m.prev()}>⏮ 上一首</button><button className="pri" onClick={() => m.toggle()}>{m.mode === "off" ? "▶ 开启" : m.playing ? "⏸ 暂停" : "▶ 播放"}<kbd>K</kbd></button><button onClick={() => m.next()}>下一首 ⏭<kbd>L</kbd></button></div>
    <h4>音乐音量</h4><input type="range" min={0} max={1} step={0.02} value={m.volume} onChange={(e) => m.setVolume(+e.target.value)} />
    <h4>环境音音量（海浪 / 风 / 雨 / 城市）</h4><input type="range" min={0} max={1} step={0.05} value={amb?.volume ?? 0} onChange={(e) => { amb?.setVolume(+e.target.value); re((x) => x + 1); }} />
    <h4>播放模式</h4>
    <div className="chips">{([["auto", "自动选曲"], ["manual", "手动选曲"], ["local", `本地歌单（${m.local.length}）`], ["off", "关闭"]] as const).map(([k, n]) => <button key={k} className={m.mode === k ? "on" : ""} onClick={() => (k === "manual" ? m.play(m.trackId) : m.setMode(k))}>{n}</button>)}</div>
    <h4>内置曲目（程序化合成）</h4>
    <div className="list plain tracks">{TRACKS.map((t) => <button key={t.id} className={m.mode !== "local" && m.mode !== "off" && m.trackId === t.id ? "on" : ""} onClick={() => m.play(t.id)}><b>{t.name}</b><span>{t.en} · {t.mood} · {t.bpm} BPM</span><em>{t.when}{auto === t.id ? " · 当前场景推荐" : ""}</em></button>)}</div>
    <p className="dim tiny">内置曲目由 WebAudio 音序器实时合成（和弦、琶音与生成式旋律均为本项目原创），不包含任何外部音频文件或受版权保护的素材。</p>
    <h4>本地音乐</h4>
    <div className="row wrap"><button className="pri" onClick={() => files.current?.click()}>＋ 添加音乐文件</button>{!g.isMobile && <button onClick={() => dir.current?.click()}>＋ 添加整个文件夹</button>}<button className={m.shuffle ? "on" : ""} onClick={() => { m.shuffle = !m.shuffle; m.setVolume(m.volume); }}>随机播放</button>{m.local.length > 0 && <button onClick={() => m.clearLocal()}>清空歌单</button>}</div>
    <input ref={files} type="file" accept="audio/*,.mp3,.m4a,.aac,.ogg,.opus,.wav,.flac" multiple hidden onChange={add} /><input ref={dir} type="file" multiple hidden onChange={add} />
    <label className="check"><input type="checkbox" checked={m.cacheLocal} onChange={(e) => m.setCache(e.target.checked)} />把歌单缓存到本机浏览器（IndexedDB，上限 {CONFIG.music.cacheMaxMB} MB），下次打开自动恢复</label>
    {m.local.length > 0 ? <div className="list plain tracks">{m.local.map((x, k) => <div key={x.name + x.size} className={"lrow" + (m.mode === "local" && m.localIdx === k ? " on" : "")}><button onClick={() => m.playLocal(k)}><b>{k + 1}. {x.name}</b><span>{mb(x.size)}</span></button><button className="del" title="从歌单移除" onClick={() => m.removeLocal(k)}>✕</button></div>)}</div>
      : <p className="dim">歌单为空。可以选择本机的 mp3 / m4a / ogg / wav / flac 等文件，或直接选一个音乐文件夹。</p>}
    <p className="dim tiny">本地音乐只在你的浏览器里读取与播放，不会上传。共 {m.local.length} 首 · {mb(total)}。能否播放取决于浏览器的解码支持（Chrome / Edge 支持 mp3、m4a、ogg、opus、wav、flac）。</p>
  </>;
}
export function MusicPanel({ game }: { game: Game }) { return <Panel title="音乐" sub="K 播放 / 暂停 · L 下一首 · 内置程序化曲目 + 本机音乐歌单" cls="side"><MusicBody game={game} /></Panel>; }
