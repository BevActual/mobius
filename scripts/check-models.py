#!/usr/bin/env python3
"""Asks trellis-server for a 3D model in the way Mobius does (crates/mobius-host/src/apps/three_d/model_make.rs), without its models.

    python3 -I scripts/check-models.py path/to/trellis-server

Making one takes hours on a processor and needs 6.5 GB of models, so this only checks what Mobius relies on: that it says
it is up, takes the form Mobius sends, says how the work is going, and says in words why it could not be done.
"""
import json
import pathlib
import re
import struct
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import zlib

PORT = 18433
SOURCE = pathlib.Path(__file__).resolve().parent.parent / 'crates/mobius-host/src/apps/three_d/model_make.rs'


def png(side=64):
    """A red square on white."""
    rows = b''.join(b'\0' + b''.join(b'\xd0\x20\x20' if 16 <= x < 48 and 16 <= y < 48 else b'\xff\xff\xff' for x in range(side)) for y in range(side))
    chunk = lambda kind, data: struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', side, side, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')


def ask(path, method='GET', body=None, kind=None):
    request = urllib.request.Request(f'http://127.0.0.1:{PORT}{path}', body, {'Content-Type': kind} if kind else {}, method=method)
    try:
        with urllib.request.urlopen(request, timeout=60) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def form(fields, pictures):
    edge = 'mobius-check'
    out = b''.join(f'--{edge}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in fields.items())
    for side in pictures:
        out += f'--{edge}\r\nContent-Disposition: form-data; name="image"; filename="{side}.png"\r\nContent-Type: image/png\r\n\r\n'.encode() + png() + b'\r\n'
    return out + f'--{edge}--\r\n'.encode(), f'multipart/form-data; boundary={edge}'


def main(program):
    # The very fields Mobius sends, read out of its own source.
    names = re.findall(r'field\("(\w+)"', SOURCE.read_text())
    assert sorted(names) == ['atlas', 'azimuths', 'bg_removal', 'faces', 'resolution', 'seed', 'webp'], names
    fields = {'seed': 7, 'resolution': 512, 'faces': 3000, 'atlas': 1024, 'bg_removal': 'auto', 'webp': 'off'}
    with tempfile.TemporaryDirectory() as empty:
        server = subprocess.Popen([program, '--models', empty, '--host', '127.0.0.1', '--port', str(PORT)])
        try:
            for _ in range(60):
                assert server.poll() is None, 'the program stopped'
                try:
                    if ask('/health')[0] == 200:
                        break
                except OSError:
                    pass
                time.sleep(0.5)
            for sides in (['front'], ['front', 'left', 'back', 'right']):
                more = {'azimuths': ','.join(sides)} if len(sides) > 1 else {}
                status, said = ask('/jobs', 'POST', *form({**fields, **more}, sides))
                assert status == 202, (status, said)
                job = json.loads(said)['id']
                for _ in range(120):
                    status, said = ask(f'/jobs/{job}')
                    now = json.loads(said)
                    assert status == 200 and now['status'] in ('queued', 'running', 'error'), now
                    if now['status'] == 'error':
                        break
                    time.sleep(0.5)
                assert now['status'] == 'error' and now['error'], now
                print(f'{len(sides)} picture(s): taken as {job}, and without its models it says: {now["error"]}')
                assert ask(f'/jobs/{job}', 'DELETE')[0] == 200 and ask(f'/jobs/{job}')[0] == 404
            for wrong in ({'resolution': 512, 'faces': 10}, {'azimuths': 'sideways'}):
                status, said = ask('/jobs', 'POST', *form(wrong, ['front']))
                assert status == 400 and said.strip(), (status, said)
        finally:
            server.terminate()
            server.wait(30)


if __name__ == '__main__':
    main(*sys.argv[1:])
