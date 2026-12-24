# Making pictures and short shots on this computer

Andrew approved free versions of picture and video making on 2026-12-24, as drawn: an optional download that runs on
the graphics card, beside the services that make them for money. It is off until someone sets it up, uses no Python, and
nothing asked of it leaves the computer. The licences fit MIT: the program is MIT and every model file is Apache-2.0.

## What is used

Read from each project's own page on 2026-12-24. Sizes and SHA-256s are pinned in `sound_local.rs`.

| Job | Model | Reads words with | Turns it into a picture with | Download | Needs |
| --- | --- | --- | --- | --- | --- |
| Pictures, new or from up to 4 others | FLUX.2 klein 4B (Q8_0), 4 steps | Qwen3 4B (Q4_K_M) | FLUX.2's VAE | about 7.1 GB | a graphics card with 8 GB or more |
| Shots of 3 or 5 seconds, from words or a first picture | FastWan 2.2 5B (Q8_0), 3 steps | UMT5 XXL (Q4_K_M) | Wan 2.2's VAE | about 10.5 GB | a graphics card with 12 GB or more, and 16 GB of memory |

Both run in **stable-diffusion.cpp**'s `sd-server` (MIT, on GGML), one Vulkan build for every card.

**Not used**, for their licences: FLUX.3 klein and LTX-2.5 (licences of their own), Qwen-Image-2.1 (non-commercial),
Hunyuan and MiniMax H3 (not allowed in some countries). What the shots lack is said where they are chosen: no sound, no
picture to end on, and about 832 by 480.

## How it runs

- **The program** is built from a pinned commit by `.github/workflows/pictures.yml`, which also makes one small picture
  and a few frames of film on every change to it, with the very files Mobius downloads (`scripts/check-pictures.py`).
  Run by hand it signs the Windows build and publishes it as `pictures-0.1.0`. Each publish waits for Andrew's word.
  Until its size and SHA-256 are pinned as `PICTURE_PROGRAM`, nothing in Mobius offers it.
- **Setting it up** (`DeviceSound::pictures` and `::clips` in `sound_local.rs`, bridge `providers.deviceStatus`,
  `deviceSetup`, `deviceCancel`, `deviceRemove`) is the same one-time, pinned download as for sounds, into `pictures/` in
  Mobius's data folder. The program is shared and goes with the last of the two.
- **Asking it** (`on_card.rs`): `POST /sdcpp/v1/img_gen` or `/vid_gen`, then `GET /sdcpp/v1/jobs/{id}` until it is done.
  A picture is about a megapixel; a shot is a WebM at 16 pictures a second. Only one of the two is kept running, so
  they do not share the card, and it stops after five idle minutes. Both make room first and are never
  stopped while at work (model-memory.md). A shot under way when Mobius closes is lost, and says so.
- **In the apps** it is a model like the others, under **On this computer** (gateway `device`), once it is set up. In
  Video it is used until another is chosen. In Photo finishing the download chooses it if nothing else was. The set-up
  itself is one card (`OnThisComputer.tsx`) in Photo's **Made with**, in Video's **Make a shot** and in Settings, AI model.
- **Tests** name stand-ins with `MOBIUS_PICTURE_URL` and `MOBIUS_CLIP_URL`.

## Tried

On a processor, with the pinned files, on 2026-12-24 (`scripts/check-pictures.py`): a 384 by 384 picture of a red kite over
green hills came out right in under three minutes. A clip of waves on a beach at sunset at 832 by 480 came out as asked,
with some red blotches in the water, but only five frames of it, a third of a second in 11 minutes, so how it moves over a
whole shot has not been seen. At 256 by 256 the same model made a garbled clip: it only works near its own size.

## Not done

- Fill and **Change a part** still need a service.
- Finish this shot in 3D needs a model that follows a film, which FastWan does not.
- Speed and memory on a real graphics card are not measured. The sizes above are the files' own, with parts moved to the
  card only while they work (`--offload-to-cpu`).
