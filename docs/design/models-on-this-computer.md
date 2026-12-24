# Making 3D models from pictures on this computer

Andrew chose this on 2026-12-24 as the second of four additions to 3D, as drawn, and approved building trellis.cpp and
trying it. It is off until someone sets it up, uses no Python, and nothing asked of it leaves the computer.

## What is used

Read from each project's own page on 2026-12-24. Sizes and SHA-256s are pinned in `sound_local.rs`.

| Part | What it does | Licence |
| --- | --- | --- |
| [trellis.cpp](https://github.com/pwilkin/trellis.cpp), its `trellis-server` | Runs the models, on GGML | MIT |
| [TRELLIS.2](https://huggingface.co/microsoft/TRELLIS.2-4B) (Microsoft), 4-bit | Makes the shape, then its colors | MIT |
| BiRefNet | Finds the thing in its picture | MIT |
| [DINOv3](https://github.com/facebookresearch/dinov3/blob/main/LICENSE.md) (Meta) | Sees what the picture shows | Meta's own: free, also for business, and may be passed on with a copy of the licence; not for weapons or the military |

About 6.5 GB in one download, for a graphics card with 12 GB or more.

DINOv3 is the one part that is not MIT or Apache. The set-up card says so and links to its licence before anything is
downloaded, and the program's zip carries a copy. **Do not publish the program until Andrew has said yes to that part.**

## How it runs

- **The program** is built from a pinned commit by `.github/workflows/models.yml`. On every change to it,
  `scripts/check-models.py` asks it for a model in the way Mobius does, without the models: making one takes hours on a
  processor. Run by hand it signs the Windows build and publishes it as `models-0.1.0`; each publish waits for Andrew's
  word. Until its size and SHA-256 are pinned as `MODEL_MAKER_PROGRAM`, nothing in Mobius offers it.
- **Setting it up** is the same pinned download as for pictures (`DeviceSound::models`, bridge `providers.deviceStatus`,
  `deviceSetup`, `deviceCancel`, `deviceRemove` with `models`), into `models-made/` in Mobius's data folder.
- **Asking it** (`model_make.rs`): `POST /jobs` as a form, `GET /jobs/{id}` until it is done, `/jobs/{id}/result` is a
  `.glb`. Several sides of one thing go as several pictures with `azimuths`. What makes pictures and shots rests
  meanwhile, so they do not share the card. One under way when Mobius closes is lost, and says so.
- **Detail** is the size it is made at and how many faces it keeps: Quick 512 and 10,000, Fine 1024 and 30,000, Finest
  1536 and 100,000. Few, clean faces is 3,000. The picture on it keeps the detail the faces lose, and a lighter shape can
  still be edited, sculpted and kept in the scene's file.
- **The takes** are kept with the scene's files like finished shots (`made.json`, `kind: "model"`). One is read by
  `scene-model.ts`: put on the ground, a metre at its longest side, or 1.7 m tall with bones. It is drawn in the scene but
  not in the file until **Keep in the scene**. The file has a picture of how rough and how much of a metal it is; an
  object in 3D has one of each, so it gets the middle of what the picture says where the shape uses it.
- **From words**, or with something to change, a picture is made first by what makes pictures in Photo.
- **Tests** name a stand-in with `MOBIUS_MODEL_URL`.

## Not done

- Bones are worked out from the shape as for any character: something that stands on two legs with its arms free.
- Its surface detail as a picture of bumps (a normal map) is not used: 3D has none.
- Speed and memory on a real graphics card are not measured.
