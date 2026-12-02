"""The Sound workflow's check of SoulX-Singer's voice conversion (.github/workflows/sound.yml).

make <take.wav> <voice.wav>: four seconds of a sung-like line (a vowel-ish tone gliding over three notes, with vibrato)
and five seconds of a lower, darker one to take the voice from, both 16-bit mono at 44.1 kHz.
check <out.wav> <rate> <seconds>: the converted take is a WAV at <rate>, about <seconds> long, and not silent.
"""
import math
import struct
import sys

RATE = 44100


def tone(seconds, notes, bright):
    out = []
    n = int(seconds * RATE)
    phase = 0.0
    for i in range(n):
        t = i / RATE
        midi = notes[min(int(t / seconds * len(notes)), len(notes) - 1)]
        hz = 440 * 2 ** ((midi - 69) / 12) * (1 + 0.01 * math.sin(2 * math.pi * 5.5 * t))
        phase += 2 * math.pi * hz / RATE
        v = sum(math.sin(k * phase) * bright ** (k - 1) / k for k in range(1, 9))
        env = min(1.0, t * 10, (seconds - t) * 10)
        out.append(0.3 * v * env)
    return out


def write(path, samples):
    data = b''.join(struct.pack('<h', max(-32767, min(32767, int(s * 32767)))) for s in samples)
    head = b'RIFF' + struct.pack('<I', 36 + len(data)) + b'WAVEfmt ' + struct.pack('<IHHIIHH', 16, 1, 1, RATE, RATE * 2, 2, 16)
    with open(path, 'wb') as f:
        f.write(head + b'data' + struct.pack('<I', len(data)) + data)


def check(path, rate, seconds):
    raw = open(path, 'rb').read()
    assert raw[:4] == b'RIFF' and raw[8:12] == b'WAVE', 'not a WAV file'
    pos, fmt, data = 12, None, None
    while pos + 8 <= len(raw):
        tag, size = raw[pos:pos + 4], struct.unpack('<I', raw[pos + 4:pos + 8])[0]
        if tag == b'fmt ':
            fmt = struct.unpack('<HHIIHH', raw[pos + 8:pos + 24])
        elif tag == b'data':
            data = raw[pos + 8:pos + 8 + size]
        pos += 8 + size + (size & 1)
    kind, channels, got_rate, _, align, bits = fmt
    frames = len(data) // align
    print(f'{path}: format {kind}, {channels} channel(s), {got_rate} Hz, {bits}-bit, {frames / got_rate:.2f} s')
    assert got_rate == rate, f'rate {got_rate}, not {rate}'
    assert abs(frames / got_rate - seconds) < 0.5, f'{frames / got_rate:.2f} s, not about {seconds}'
    if kind == 3:
        values = struct.unpack(f'<{len(data) // 4}f', data[:len(data) // 4 * 4])
    else:
        values = [v / 32768 for v in struct.unpack(f'<{len(data) // 2}h', data[:len(data) // 2 * 2])]
    peak = max(abs(v) for v in values)
    print(f'peak {peak:.3f}')
    assert peak > 0.01, 'silent'


if sys.argv[1] == 'make':
    write(sys.argv[2], tone(4.0, [64, 67, 69], 0.7))
    write(sys.argv[3], tone(5.0, [52, 55, 50], 0.45))
else:
    check(sys.argv[2], int(sys.argv[3]), float(sys.argv[4]))
