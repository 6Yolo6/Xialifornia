import math
import pathlib
import wave
import numpy as np
from scipy.signal import butter, lfilter

SR = 48000
BPM = 116.0
BEAT = 60.0 / BPM
BAR = 4.0 * BEAT  # 2.0689655 s
DURATION = 66.0
N = int(SR * DURATION)
T = np.arange(N, dtype=np.float64) / SR


def midi_to_hz(m: float) -> float:
    return 440.0 * (2.0 ** ((m - 69.0) / 12.0))


def lowpass(sig: np.ndarray, cutoff: float, order: int = 3) -> np.ndarray:
    b, a = butter(order, min(0.95, max(0.001, cutoff / (SR * 0.5))), btype="low")
    return lfilter(b, a, sig)


def highpass(sig: np.ndarray, cutoff: float, order: int = 2) -> np.ndarray:
    b, a = butter(order, min(0.95, max(0.001, cutoff / (SR * 0.5))), btype="high")
    return lfilter(b, a, sig)


def bandpass(sig: np.ndarray, lo: float, hi: float, order: int = 2) -> np.ndarray:
    b, a = butter(order, [max(0.001, lo / (SR * 0.5)), min(0.95, hi / (SR * 0.5))], btype="band")
    return lfilter(b, a, sig)


def env_ad(n: int, attack_s: float, decay_s: float) -> np.ndarray:
    t = np.arange(n, dtype=np.float64) / SR
    a = np.clip(t / max(1e-4, attack_s), 0.0, 1.0)
    d = np.exp(-np.maximum(0.0, t - attack_s) / max(1e-4, decay_s))
    return a * d


def env_asr(n: int, att: float, rel: float) -> np.ndarray:
    e = np.ones(n, dtype=np.float64)
    na = min(n, max(1, int(att * SR)))
    nr = min(n, max(1, int(rel * SR)))
    e[:na] = np.linspace(0.0, 1.0, na)
    e[n - nr :] *= np.linspace(1.0, 0.0, nr)
    return e


def supersaw(freq: float, n: int, detune_cents=(0.0, -9.0, 9.0, -17.0, 17.0)) -> tuple[np.ndarray, np.ndarray]:
    t = np.arange(n, dtype=np.float64) / SR
    L = np.zeros(n, dtype=np.float64)
    R = np.zeros(n, dtype=np.float64)
    for idx, c in enumerate(detune_cents):
        f = freq * (2.0 ** (c / 1200.0))
        ph = (t * f + 0.13 * idx) % 1.0
        saw = 2.0 * ph - 1.0
        # Soften upper aliasing slightly via triangle blend
        tri = 2.0 * np.abs(2.0 * ph - 1.0) - 1.0
        w = 0.72 * saw + 0.28 * tri
        pan = 0.5 if idx == 0 else (0.18 if idx % 2 == 1 else 0.82)
        L += w * (1.0 - pan)
        R += w * pan
    scale = 1.0 / len(detune_cents)
    return L * scale, R * scale


def add_stereo(bufL: np.ndarray, bufR: np.ndarray, start_s: float, sL: np.ndarray, sR: np.ndarray, gain: float = 1.0):
    i0 = int(start_s * SR)
    if i0 >= N or i0 + len(sL) <= 0:
        return
    a0 = max(0, i0)
    a1 = min(N, i0 + len(sL))
    b0 = a0 - i0
    b1 = b0 + (a1 - a0)
    bufL[a0:a1] += sL[b0:b1] * gain
    bufR[a0:a1] += sR[b0:b1] * gain


def synth_kick(n: int) -> np.ndarray:
    t = np.arange(n, dtype=np.float64) / SR
    f = 46.0 + 135.0 * np.exp(-t / 0.032)
    ph = 2.0 * np.pi * np.cumsum(f) / SR
    body = np.sin(ph) * np.exp(-t / 0.16)
    click = np.sin(2.0 * np.pi * 1900.0 * t) * np.exp(-t / 0.004) * 0.25
    return np.tanh((body + click) * 1.45)


def synth_snare(n: int, rng: np.random.Generator) -> np.ndarray:
    t = np.arange(n, dtype=np.float64) / SR
    noise = bandpass(rng.standard_normal(n), 900.0, 6800.0, 2) * np.exp(-t / 0.11)
    tone = np.sin(2.0 * np.pi * (185.0 + 70.0 * np.exp(-t / 0.015)) * t) * np.exp(-t / 0.065)
    return np.tanh((noise * 0.85 + tone * 0.55) * 1.2)


def synth_hat(n: int, rng: np.random.Generator, open_hat: bool = False) -> np.ndarray:
    t = np.arange(n, dtype=np.float64) / SR
    noise = highpass(rng.standard_normal(n), 6800.0, 2)
    dec = 0.11 if open_hat else 0.028
    return noise * np.exp(-t / dec)


def synth_rhodes(freq: float, n: int) -> np.ndarray:
    t = np.arange(n, dtype=np.float64) / SR
    mod = np.sin(2.0 * np.pi * freq * 3.0 * t) * np.exp(-t / 0.14) * 1.35
    car = np.sin(2.0 * np.pi * freq * t + mod) * np.exp(-t / 0.85)
    sub = 0.35 * np.sin(2.0 * np.pi * freq * 0.5 * t) * np.exp(-t / 1.1)
    return (car + sub) * np.clip(t / 0.006, 0.0, 1.0)


def synth_impact(n: int, rng: np.random.Generator) -> tuple[np.ndarray, np.ndarray]:
    t = np.arange(n, dtype=np.float64) / SR
    f = 34.0 + 62.0 * np.exp(-t / 0.18)
    ph = 2.0 * np.pi * np.cumsum(f) / SR
    sub = np.sin(ph) * np.exp(-t / 0.85) * 0.95
    boom = lowpass(rng.standard_normal(n), 320.0, 2) * np.exp(-t / 0.55) * 0.45
    shimmer = bandpass(rng.standard_normal(n), 1800.0, 6200.0, 2) * np.exp(-t / 0.35) * 0.14
    return sub + boom + shimmer, sub + boom - shimmer * 0.7


def synth_riser(dur_s: float, rng: np.random.Generator) -> tuple[np.ndarray, np.ndarray]:
    n = int(dur_s * SR)
    t = np.arange(n, dtype=np.float64) / SR
    u = t / dur_s
    noiseL = rng.standard_normal(n)
    noiseR = rng.standard_normal(n)
    # Sweeping tone + filtered noise rise
    f_sweep = 160.0 * (2.0 ** (u * 3.2))
    ph = 2.0 * np.pi * np.cumsum(f_sweep) / SR
    tone = np.sin(ph) * (u ** 2.4) * 0.18
    nL = highpass(lowpass(noiseL, 5200.0, 2), 600.0, 2) * (u ** 3.0) * 0.28
    nR = highpass(lowpass(noiseR, 5200.0, 2), 600.0, 2) * (u ** 3.0) * 0.28
    return tone + nL, tone + nR


def main():
    rng = np.random.default_rng(20261207)
    L = np.zeros(N, dtype=np.float64)
    R = np.zeros(N, dtype=np.float64)

    # Chord progression in A minor / C major coastal California vibe:
    # Fmaj7 -> G6 -> Em7 -> Am9
    CHORDS = [
        [53, 60, 64, 69],  # Fmaj7
        [55, 62, 64, 67],  # G6
        [52, 59, 62, 67],  # Em7
        [57, 60, 64, 71],  # Am9
    ]
    BASS_ROOTS = [41, 43, 40, 45]  # F2, G2, E2, A2

    # 1. Subtle coastal ocean breeze in intro (0..9s) and outro (57..65.5s)
    surfL = lowpass(rng.standard_normal(N), 680.0, 2)
    surfR = lowpass(rng.standard_normal(N), 640.0, 2)
    swell = 0.55 + 0.45 * np.sin(2.0 * np.pi * 0.18 * T)
    intro_mask = np.clip(1.0 - (T - 2.0) / 8.5, 0.0, 1.0) * np.clip(T / 1.5, 0.0, 1.0)
    outro_mask = np.clip((T - 56.5) / 2.5, 0.0, 1.0) * np.clip((65.5 - T) / 3.5, 0.0, 1.0)
    surf_env = (intro_mask * 0.12 + outro_mask * 0.10) * swell
    L += surfL * surf_env
    R += surfR * surf_env

    # Sidechain pump envelope (ducks slightly on beats during groove sections)
    sc = np.ones(N, dtype=np.float64)
    beat_phase = (T % BEAT) / BEAT
    groove_mask = (
        ((T >= 4 * BAR) & (T < 16 * BAR)).astype(np.float64)
        + ((T >= 21 * BAR) & (T < 28 * BAR)).astype(np.float64)
    )
    sc -= groove_mask * 0.34 * np.exp(-beat_phase * 7.5)

    # 2. Lush warm synth pads across all 32 bars
    padL = np.zeros(N, dtype=np.float64)
    padR = np.zeros(N, dtype=np.float64)
    for bar in range(31):
        start_s = bar * BAR
        chord = CHORDS[bar % 4]
        dur = BAR * (2.6 if bar == 28 else 1.04)
        if bar > 28:
            continue
        n_seg = int(dur * SR)
        env = env_asr(n_seg, 0.18 if bar != 28 else 0.05, 0.35 if bar != 28 else 3.2)
        segL = np.zeros(n_seg, dtype=np.float64)
        segR = np.zeros(n_seg, dtype=np.float64)
        for m in chord:
            sL, sR = supersaw(midi_to_hz(m), n_seg)
            segL += sL
            segR += sR
        if bar < 4:
            cut = 750.0 + bar * 280.0
            gain = 0.22 + bar * 0.03
        elif bar < 16:
            cut = 2100.0
            gain = 0.28
        elif bar < 21:
            cut = 1050.0
            gain = 0.22
        elif bar < 28:
            cut = 3100.0
            gain = 0.33
        else:
            cut = 1600.0
            gain = 0.30
        segL = lowpass(segL * env, cut, 3)
        segR = lowpass(segR * env, cut, 3)
        add_stereo(padL, padR, start_s, segL, segR, gain)

    L += padL * sc
    R += padR * sc

    # 3. Warm pulsing 8th-note synth bass (Bars 4..28)
    bass = np.zeros(N, dtype=np.float64)
    eighth = BEAT * 0.5
    for bar in range(4, 28):
        root = BASS_ROOTS[bar % 4]
        freq = midi_to_hz(root)
        is_break = 16 <= bar < 21
        for step in range(8):
            if is_break and step not in (0, 3, 6):
                continue
            st = bar * BAR + step * eighth
            dur = eighth * (1.8 if is_break else 0.92)
            ns = int(dur * SR)
            t = np.arange(ns, dtype=np.float64) / SR
            ph = (t * freq) % 1.0
            saw = 2.0 * ph - 1.0
            sub = np.sin(2.0 * np.pi * freq * t)
            sig = lowpass(0.55 * saw + 0.65 * sub, 520.0 if not is_break else 340.0, 3)
            sig *= env_ad(ns, 0.008, 0.16 if not is_break else 0.30)
            gain = 0.34 if (bar >= 21 or bar >= 8) else 0.27
            add_stereo(bass, bass, st, sig, sig, gain * 0.5)
    L += bass * sc
    R += bass * sc

    # 4. California-sunset Rhodes / Pluck Arpeggio (Bars 0..28)
    arpL = np.zeros(N, dtype=np.float64)
    arpR = np.zeros(N, dtype=np.float64)
    sixteenth = BEAT * 0.25
    arp_pat = [0, 1, 2, 3, 2, 1, 3, 2, 0, 2, 3, 1, 2, 3, 2, 1]
    for bar in range(28):
        chord = [m + 12 for m in CHORDS[bar % 4]]
        if bar < 4:
            # Sparse sparkling intro motif on quarter/eighth notes
            for idx, step in enumerate([0, 4, 6, 10, 12]):
                m = chord[idx % len(chord)]
                ns = int(0.85 * SR)
                sig = synth_rhodes(midi_to_hz(m), ns)
                pan = 0.3 + 0.4 * (idx % 2)
                add_stereo(arpL, arpR, bar * BAR + step * sixteenth, sig * (1 - pan), sig * pan, 0.24)
        else:
            is_break = 16 <= bar < 21
            for step in range(16):
                if is_break and step % 2 == 1:
                    continue
                m = chord[arp_pat[step]]
                if bar >= 21 and step % 4 == 2:
                    m += 12
                ns = int((0.42 if not is_break else 0.65) * SR)
                sig = synth_rhodes(midi_to_hz(m), ns)
                pan = 0.25 + 0.5 * ((step % 4) / 3.0)
                g = 0.16 if not is_break else 0.20
                if bar >= 21:
                    g = 0.19
                add_stereo(arpL, arpR, bar * BAR + step * sixteenth, sig * (1 - pan), sig * pan, g)

    # Simple stereo ping-pong delay on arpeggio for wide California sheen
    d1 = int(BEAT * 0.75 * SR)
    d2 = int(BEAT * 1.5 * SR)
    arpL_wet = arpL.copy()
    arpR_wet = arpR.copy()
    arpL_wet[d1:] += arpR[:-d1] * 0.34
    arpR_wet[d1:] += arpL[:-d1] * 0.34
    arpL_wet[d2:] += arpL[:-d2] * 0.18
    arpR_wet[d2:] += arpR[:-d2] * 0.18
    L += arpL_wet
    R += arpR_wet

    # 5. Soaring uplifting synth lead melody in Chorus 1 (Bars 8..16) and Finale (Bars 21..28)
    melody = [
        # (bar_offset, beat_offset, dur_beats, midi_note)
        (0, 0.0, 1.5, 76), (0, 1.5, 1.0, 79), (0, 2.5, 1.5, 81),
        (1, 0.0, 1.5, 79), (1, 1.5, 1.0, 76), (1, 2.5, 1.5, 74),
        (2, 0.0, 1.5, 76), (2, 1.5, 1.0, 74), (2, 2.5, 1.5, 71),
        (3, 0.0, 2.0, 72), (3, 2.0, 2.0, 76),
    ]
    leadL = np.zeros(N, dtype=np.float64)
    leadR = np.zeros(N, dtype=np.float64)
    for section_bar, gain in [(8, 0.18), (12, 0.21), (21, 0.24), (24, 0.26)]:
        for bo, bt, dur_b, m in melody:
            bar_idx = section_bar + bo
            if bar_idx >= 28:
                continue
            st = bar_idx * BAR + bt * BEAT
            ns = int((dur_b * BEAT + 0.12) * SR)
            sL, sR = supersaw(midi_to_hz(m), ns, detune_cents=(0.0, -7.0, 7.0))
            env = env_asr(ns, 0.03, 0.18)
            sL = lowpass(sL * env, 3600.0, 2)
            sR = lowpass(sR * env, 3600.0, 2)
            add_stereo(leadL, leadR, st, sL, sR, gain)
    leadL_wet = leadL.copy()
    leadR_wet = leadR.copy()
    leadL_wet[d1:] += leadR[:-d1] * 0.28
    leadR_wet[d1:] += leadL[:-d1] * 0.28
    L += leadL_wet
    R += leadR_wet

    # 6. Drums: Kick, Snare, Hi-Hats
    kick_sample = synth_kick(int(0.32 * SR))
    snare_sample = synth_snare(int(0.28 * SR), rng)
    hat_c = synth_hat(int(0.08 * SR), rng, False)
    hat_o = synth_hat(int(0.22 * SR), rng, True)

    for bar in range(4, 28):
        is_break = 16 <= bar < 21
        is_pre_drop = bar == 20
        for b in range(4):
            bt = bar * BAR + b * BEAT
            if not is_break:
                add_stereo(L, R, bt, kick_sample, kick_sample, 0.52)
                if b in (1, 3) and bar >= 8:
                    add_stereo(L, R, bt, snare_sample, snare_sample, 0.36)
                # 8th hats
                add_stereo(L, R, bt, hat_c * 0.45, hat_c * 0.55, 0.13)
                add_stereo(L, R, bt + 0.5 * BEAT, hat_o * 0.55, hat_o * 0.45, 0.15 if bar >= 8 else 0.10)
            else:
                # Half-time pulse during code/architecture breakdown
                if b == 0:
                    add_stereo(L, R, bt, kick_sample, kick_sample, 0.38)
                if is_pre_drop:
                    # Accelerating snare build-up into Bar 21 climax!
                    subdiv = 2 if b < 2 else 4
                    for s in range(subdiv):
                        frac = (b + s / subdiv) / 4.0
                        add_stereo(L, R, bt + (s / subdiv) * BEAT, snare_sample, snare_sample, 0.14 + 0.28 * frac)

    # 7. Synced Cinematic Risers & Impact Hits at Act Transitions
    for riser_end, dur_r, gain_r in [(4 * BAR, 2.4, 0.65), (16 * BAR, 1.8, 0.5), (21 * BAR, 3.0, 0.85)]:
        rL, rR = synth_riser(dur_r, rng)
        add_stereo(L, R, riser_end - dur_r, rL, rR, gain_r)

    impL, impR = synth_impact(int(2.4 * SR), rng)
    for hit_t, g_hit in [(4 * BAR, 0.65), (8 * BAR, 0.45), (21 * BAR, 0.78), (28 * BAR, 0.75)]:
        add_stereo(L, R, hit_t, impL, impR, g_hit)

    # 8. Master bus: gentle warmth, fade-in/fade-out & peak normalization
    master_fade = np.clip(T / 0.8, 0.0, 1.0) * np.clip((DURATION - T) / 1.8, 0.0, 1.0)
    L *= master_fade
    R *= master_fade

    # Soft limiter / analog glue
    L = np.tanh(L * 1.12)
    R = np.tanh(R * 1.12)
    peak = max(float(np.max(np.abs(L))), float(np.max(np.abs(R))), 1e-6)
    norm = 0.89 / peak  # -1.0 dBFS headroom
    L *= norm
    R *= norm

    out_path = pathlib.Path("tools/promo/work/soundtrack.wav")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    interleaved = np.empty((N * 2,), dtype=np.int16)
    interleaved[0::2] = np.clip(L * 32767.0, -32768, 32767).astype(np.int16)
    interleaved[1::2] = np.clip(R * 32767.0, -32768, 32767).astype(np.int16)
    with wave.open(str(out_path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(interleaved.tobytes())
    print(f"Synthesized trailer soundtrack: {out_path} ({DURATION:.1f}s, {BPM:.0f} BPM, BAR={BAR:.4f}s)")


if __name__ == "__main__":
    main()
