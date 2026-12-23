"""Makes the recorded instruments Music ships (`*.opus` and `instruments.json`) from the Versilian Studios Chamber
Orchestra 2, Community Edition, by Sam Gossner and Simon Dalzell (CC0 1.0,
https://github.com/sgossner/VSCO-2-CE). Run by hand when they change:

    python make.py <folder holding VSCO-2-CE, or several>

Needs numpy, and ffmpeg with libopus. Each note is cut to where it starts, tuned by measuring it, evened out from note
to note, and, for an instrument that sustains, given the stretch that goes round while a key is held.
"""

import json
import subprocess
import sys
from pathlib import Path

import numpy as np

RATE = 48_000
HERE = Path(__file__).parent
NAMES = {n: i for i, n in enumerate(["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"])}


def load(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-ac", "2", "-ar", str(RATE), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).copy()


def midi(name):
    """A note's number from the library's names, whose C3 is middle C."""
    return 12 * (int(name[-1]) + 2) + NAMES[name[:-1]]


def measured(x, near, reach):
    """The note's true pitch near `near` (a MIDI number), by where it best repeats."""
    mono = x.mean(1)[int(0.25 * RATE) : int(1.45 * RATE)]
    n = len(mono)
    if n < RATE // 10:
        mono = x.mean(1)[int(0.03 * RATE) :]
        n = len(mono)
    f = np.fft.rfft(mono * np.hanning(n), 4 * n)
    c = np.fft.irfft(np.abs(f) ** 2)
    hz = 440 * 2 ** ((near - 69) / 12)
    guess = hz
    # First over two periods, then over more and more, each looking only close to the last: many periods at once make
    # a cent more than a sample, but alone could settle on the neighbouring one.
    for many, semitones in ((2, reach), (6, 0.5), (18, 0.15), (54, 0.05)):
        if many / guess > 0.4 * n / RATE:
            break
        lo, hi = (int(many * RATE / (guess * 2 ** (r / 12))) for r in (semitones, -semitones))
        k = max(2, lo) + int(np.argmax(c[max(2, lo) : hi + 2]))
        p, q, r = c[k - 1], c[k], c[k + 1]
        k += 0.5 * (p - r) / (p - 2 * q + r)
        guess = many * RATE / k
    return 69 + 12 * np.log2(guess / 440)


def level(x, seconds):
    n = max(1, int(seconds * RATE))
    p = np.concatenate([[0], np.cumsum((x**2).mean(1))])
    at = np.arange(len(x))
    lo, hi = np.maximum(at - n // 2, 0), np.minimum(at + n // 2, len(x))
    return np.sqrt((p[hi] - p[lo]) / (hi - lo)) + 1e-9


def cut(x, before=0.012):
    """From just before the sound starts."""
    e = level(x, 0.005)
    return x[max(0, int(np.argmax(e > 0.03 * e.max())) - int(before * RATE)) :]


def looped(x, first=1.3, longest=4.2, fade=0.35):
    """The sustain held at one loudness, and the loop in it whose ends are most alike. Its last `fade` seconds become
    its lead-in when it is read (recorded.rs), so it goes round without a seam."""
    e = level(x, 0.4)
    top = e[int(0.4 * RATE) :].max()
    held = np.nonzero(e > 0.3 * top)[0]
    end = min(int(longest * RATE), int(held[-1]) - int(0.35 * RATE))
    first = int(min(first, end / RATE * 0.4) * RATE)
    steady = np.ones(len(x))
    steady[first:] = np.clip(e[first] / e[first:], 0.4, 2.5)
    x = x * steady[:, None]
    n = min(int(fade * RATE), first)
    tail = x[end - n : end].mean(1)
    mono = x[:end].mean(1)
    last = max(first + 1, end - int(0.9 * RATE))
    # Every place the lead-in could start, all at once: the tail slid along the sustain.
    span = mono[first - n : last]
    size = 2 ** int(np.ceil(np.log2(len(span) + n)))
    dots = np.fft.irfft(np.fft.rfft(span, size) * np.conj(np.fft.rfft(tail, size)), size)[: len(span) - n]
    power = np.concatenate([[0], np.cumsum(span**2)])
    alike = dots / (np.linalg.norm(tail) * np.sqrt(power[n:-1] - power[: -n - 1]) + 1e-9)
    best = int(np.argmax(alike))
    return x[:end], float(first + best) / RATE, n / RATE, max(0.0, float(alike[best]))


def main(roots):
    def find(pattern):
        found = sorted(p for r in roots for p in Path(r).glob("VSCO-2-CE/" + pattern))
        assert found, pattern
        return found

    takes = {}

    def take(bank, path, note, layer, reach=0.7, sustain=False, seconds=None, fixed=False):
        x = cut(load(path))
        true = float(note) if fixed else measured(x, note, reach)
        # A short, high note can be too short to hear its pitch in; the player's tuning is then the better guess.
        if not abs(true - note) < min(reach, 0.36) and reach < 1:
            true = float(note)
        entry = {"root": round(true, 3), "layer": layer}
        if sustain:
            x, start, fade, alike = looped(x)
            entry |= {"loop": round(start, 5), "fade": round(fade, 5), "alike": round(alike, 3)}
            loud = float(np.sqrt((x[int(0.8 * RATE) :] ** 2).mean()))
        else:
            x = x[: int(seconds * RATE)]
            n = min(len(x), int(0.25 * RATE))
            x[-n:] *= np.linspace(1, 0, n)[:, None] ** 2
            loud = float(level(x, 0.12).max())
        takes.setdefault(bank, []).append((entry, x, loud))
        print(f"{bank:12} {path.name:34} {note:5} heard {true:7.2f} loud {loud:.4f}", {k: v for k, v in entry.items() if k not in ("root", "layer")}, flush=True)

    for p in find("Strings/Violin Section/susVib/*.wav"):
        _, _, note, v = p.stem.split("_")
        take("violins", p, midi(note), int(v[1]) - 1, sustain=True)
    for p in find("Strings/Cello Section/susvib/*_1.wav"):
        _, note, v, _ = p.stem.split("_")
        take("cellos", p, midi(note), 0 if v == "v1" else 1, sustain=True)
    for p in find("Strings/Cello Section/spic/*.wav"):
        _, note, v, _ = p.stem.split("_")
        take("spiccato", p, midi(note), int(v[1]) - 1, seconds=0.9)
    for p in find("Brass/F Horn/sus/*.wav"):
        _, _, note, v, _ = p.stem.split("_")
        # Its softest and its loudest ordinary playing, and the few notes with one take.
        if v in ("v1", "v3") or note in ("A0", "D4", "F4"):
            take("horns", p, midi(note), 0 if v == "v1" else 1, sustain=True)
    for p in find("Brass/Tenor Trombone/sus/*.wav"):
        _, _, note, v, _ = p.stem.split("_")
        if v != "v1" or note not in ("A#1", "C#3", "C3", "D#1", "D#3", "D2", "F1", "F2", "F3"):
            take("trombones", p, midi(note), 1 if v == "v3" or (v == "v2" and note in ("A#0", "C#1")) else 0, sustain=True)
    for p in find("Brass/Tuba/sus/*.wav"):
        _, _, note, v, _, _ = p.stem.split("_")
        if v == "v2" or note in ("D3", "F0"):
            take("tuba", p, midi(note), 0, sustain=True)
    for p in find("Keys/Upright Piano/*.wav"):
        key = 21 + 2 * int(p.stem[-3:])
        if key <= 101:
            take("piano", p, key, 0, seconds=max(2.5, 10 - (key - 21) / 10))
    for p in find("Percussion/Timpani/*.wav"):
        take("timpani", p, {"1": 41, "3": 46, "5": 53}[p.stem[7]], 0, reach=4, seconds=3.2)
    for p in find("VSCO 1 Percussion/drums/bass/*.wav"):
        take("bassdrum", p, 36, 0 if "_mp_" in p.stem else 1, seconds=2.6, fixed=True)

    banks = {}
    for bank, notes in takes.items():
        gap = np.zeros((int(0.02 * RATE), 2), np.float32)
        sound, zones, at = [gap], [], len(gap)
        for entry, x, loud in sorted(notes, key=lambda n: (n[0]["layer"], n[0]["root"])):
            # The same loudness on every note of a layer, a louder layer keeping its brighter sound; no peak past full.
            scale = min(0.12 / loud, 0.92 / float(np.abs(x).max()))
            zones.append({**entry, "at": round(at / RATE, 5), "length": round(len(x) / RATE, 5), "gain": round(0.12 / loud / scale, 3)})
            sound += [x * scale, gap]
            at += len(x) + len(gap)
        pcm = np.concatenate(sound).astype(np.float32)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "2", "-i", "-", "-c:a", "libopus", "-b:a", "96k", "-map_metadata", "-1", "-fflags", "+bitexact", str(HERE / f"{bank}.opus")], input=pcm.tobytes(), check=True)
        banks[bank] = zones
        print(bank, len(zones), f"{len(pcm) / RATE:.0f} s", (HERE / f"{bank}.opus").stat().st_size // 1000, "KB")
    lines = [f'  "{b}": [\n    ' + ",\n    ".join(json.dumps(z) for z in zones) + "\n  ]" for b, zones in banks.items()]
    (HERE / "instruments.json").write_text("{\n" + ",\n".join(lines) + "\n}\n")


main(sys.argv[1:])
