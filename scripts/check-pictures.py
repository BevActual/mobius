#!/usr/bin/env python3
"""Makes one small picture, or a few frames of film, with the program and models Mobius uses on this computer.

    check-pictures.py picture|shot <sd-server> <folder for the models> <where to put what was made>

The files are read out of crates/mobius-center/src/sound/sound_local.rs, so what is checked here is what Mobius downloads. The
program is started and asked as crates/mobius-center/src/making/on_card.rs does it, only smaller, since this runs on the CPU.
Used by .github/workflows/pictures.yml. Python's own library only.
"""
import base64, hashlib, json, pathlib, re, subprocess, sys, time, urllib.error, urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
PORT = 18342


def pinned(kind):
    """(name kept as, address, size, SHA-256) of each file for `PICTURE` or `CLIP`."""
    source = (ROOT / 'crates/mobius-center/src/sound/sound_local.rs').read_text()
    repo = re.search(rf'const {kind}_REPO: &str = "([^"]+)"', source)[1]
    commit = re.findall(r'from revision ([0-9a-f]{40})', source[:source.index(f'const {kind}_REPO')])[-1]
    name, size, sha = re.search(rf'const {kind}_MODEL: .*?= \("([^"]+)", ([\d_]+), "([0-9a-f]{{64}})"\)', source).groups()
    files = [('model.gguf', f'https://huggingface.co/{repo}/resolve/{commit}/{name}', size, sha)]
    listed = re.search(rf'const {kind}_FILES: .*?= \[(.*?)\n\];', source, re.S)[1]
    files += re.findall(r'\("([^"]+)", "([^"]+)", ([\d_]+), "([0-9a-f]{64})"\)', listed)
    assert len(files) == 3, files
    return [(n, url, int(size.replace('_', '')), sha) for n, url, size, sha in files]


def fetch(folder, kind):
    folder.mkdir(parents=True, exist_ok=True)
    for name, url, size, sha in pinned(kind):
        path = folder / name
        if not (path.exists() and path.stat().st_size == size):
            subprocess.run(['curl', '-sSfL', '--retry', '3', '-o', path, url], check=True)
        with path.open('rb') as f:
            got = hashlib.file_digest(f, 'sha256').hexdigest()
        assert path.stat().st_size == size and got == sha, f'{url} is not the file Mobius expects: {path.stat().st_size} {got}'
        print(name, 'is as pinned', flush=True)


def ask(path, body=None):
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(f'http://127.0.0.1:{PORT}{path}', data, {'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(request, timeout=600) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode(errors='replace')


def main(make, program, folder, out):
    folder, shot = pathlib.Path(folder), make == 'shot'
    fetch(folder, 'CLIP' if shot else 'PICTURE')
    server = subprocess.Popen([program, '--diffusion-model', folder / 'model.gguf', '--t5xxl' if shot else '--llm', folder / 'reader.gguf',
                               '--vae', folder / 'vae.safetensors', '--offload-to-cpu', '--flash-attn', 'off,diffusion=on', '--no-media-view',
                               '--listen-ip', '127.0.0.1', '--listen-port', str(PORT)])
    try:
        for _ in range(600):
            assert server.poll() is None, 'the program stopped'
            try:
                if ask('/sdcpp/v1/capabilities')[0] == 200:
                    break
            except OSError:
                pass
            time.sleep(1)
        if shot:
            path, body = '/sdcpp/v1/vid_gen', {
                'prompt': 'Waves roll in on a beach at sunset', 'width': 832, 'height': 480, 'seed': 1, 'init_image': None, 'video_frames': 5, 'fps': 16,
                'sample_params': {'sample_method': 'lcm', 'sample_steps': 3, 'custom_sigmas': [1.0, 0.757, 0.522, 0.0], 'guidance': {'txt_cfg': 1.0}},
                'vae_tiling_params': {'enabled': True, 'tile_size_w': 256, 'tile_size_h': 256}, 'output_format': 'webm', 'output_compression': 95}
        else:
            path, body = '/sdcpp/v1/img_gen', {
                'prompt': 'A red kite over green hills', 'width': 384, 'height': 384, 'seed': 1, 'batch_count': 1, 'ref_images': [],
                'sample_params': {'sample_method': 'euler', 'sample_steps': 4, 'guidance': {'txt_cfg': 1.0}}, 'output_format': 'png', 'embed_image_metadata': False}
        started = time.time()
        status, job = ask(path, body)
        assert status == 202, (status, job)
        while True:
            time.sleep(2)
            assert server.poll() is None, 'the program stopped'
            status, now = ask(f"/sdcpp/v1/jobs/{job['id']}")
            assert status == 200, (status, now)
            if now['status'] in ('completed', 'failed', 'cancelled'):
                break
        assert now['status'] == 'completed', now
        data = base64.b64decode(now['result']['b64_json'] if shot else now['result']['images'][0]['b64_json'])
        assert data.startswith(b'\x1a\x45\xdf\xa3' if shot else b'\x89PNG'), data[:16]
        # Nothing much in it would be a blank picture.
        assert len(data) > (4_000 if shot else 40_000), len(data)
        made = pathlib.Path(out + ('.webm' if shot else '.png'))
        made.write_bytes(data)
        print(f'Made {made} in {time.time() - started:.0f} s: {len(data)} bytes')
    finally:
        server.terminate()
        server.wait(30)


if __name__ == '__main__':
    main(*sys.argv[1:])
