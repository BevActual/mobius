# Third-party notices

## Hermes Agent

Mobius reads and adapts ideas and, where marked in file headers, code from Hermes Agent.
Source: https://github.com/NousResearch/hermes-agent

MIT License

Copyright (c) 2025 Nous Research

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to
whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE,
ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

The licence text above was reproduced from the Hermes Agent repository's LICENSE header and standard MIT wording; verify
against the repository's LICENSE file before distributing.

## adblock-rust, EasyList and EasyPrivacy (blocking ads and trackers in the Browser)

The Browser matches what a page loads with adblock-rust, the engine of the Brave browser, used unchanged as the `adblock`
crate. Its source: https://github.com/brave/adblock-rust. Copyright the Brave authors, Mozilla Public License 2.0
(https://www.mozilla.org/MPL/2.0/).

EasyList and EasyPrivacy, the lists of what to block, are by the EasyList authors (https://easylist.to/), who offer them
under the GNU General Public License 3 or later, or Creative Commons Attribution-ShareAlike 3.0 or later. They are not
part of Mobius and are not in its installer or repository: Mobius fetches them from easylist.to onto the person's own
computer, unchanged, only once the person turns blocking on.

## Bevy and what Play's engine is built from

Play's games are drawn and run by an engine of Mobius's own made with Bevy (https://bevy.org, MIT OR Apache-2.0,
Copyright the Bevy contributors) and Rapier (https://rapier.rs, Apache-2.0, Copyright Dimforge). Every package in it, with
its licence's words, is listed in `play/licences.txt` in the installed folder, which is made from the engine's own
`Cargo.lock` each time it is built (`crates/mobius-play/web/credits.mjs`), and in every game shared as a page.

## Chromium Embedded Framework and Chromium (the Browser's engine, Windows)

The Browser's tabs run on the Chromium Embedded Framework (CEF), whose files ship beside the Mobius program on Windows.
CEF is Copyright (c) 2008-2026 Marshall A. Greenblatt and others, under a BSD 3-clause licence:
https://bitbucket.org/chromiumembedded/cef/src/master/LICENSE.txt. Chromium is Copyright The Chromium Authors, under a
BSD 3-clause licence, and includes third-party components under their own licences; their full notices are inside the
shipped files and open in the Browser at `chrome://credits`. The Rust bindings (`cef`, `cef-dll-sys`) are MIT or Apache-2.0.

## NSIS and Tauri's installer script (the Windows installer)

The Windows installer is made with [NSIS](https://nsis.sourceforge.io) 3.13 (zlib/libpng license), with the plug-in
[nsis-tauri-utils](https://github.com/tauri-apps/nsis-tauri-utils) 0.5.3 (MIT or Apache-2.0). Its script,
`crates/mobius-shell/windows/installer/`, comes from the bundler of [Tauri](https://github.com/tauri-apps/tauri)
(Copyright 2019-2024 Tauri Programme within The Commons Conservancy), used under the
[MIT license](https://github.com/tauri-apps/tauri/blob/dev/LICENSE_MIT), whose terms are those of Mobius's own LICENSE.

## Tuwunel (the local Mobius space's homeserver)

The local Mobius space in Messages runs Tuwunel, a Matrix homeserver. Mobius doesn't bundle it in the installer: it downloads a build of it the first time the space opens, checks the download against a SHA-256 pinned in Mobius, and runs it on 127.0.0.1 only. The build comes from `.github/workflows/homeserver.yml`, at the commit pinned there.
Source: https://github.com/matrix-construct/tuwunel (a successor of Conduit and conduwuit)

Licensed under the Apache License, Version 2.0. You may obtain a copy of the License at
https://www.apache.org/licenses/LICENSE-2.0. Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either
express or implied. See the License for the specific language governing permissions and limitations under the License.

Copyright: Timo Kösters, June Clementine Strawberry, Jason Volk, and the Conduit, conduwuit and Tuwunel contributors (as
listed in Tuwunel's Cargo.toml). Licence checked against its LICENSE file and Cargo.toml on 2026-11-22.

## Basic Pitch (Music's audio to MIDI)

Music's Convert Harmony and Convert Melody to New MIDI Track run Spotify's Basic Pitch model, which is built into Mobius as
data (`crates/mobius-audio/models/basic-pitch/nmp.onnx`, from the Basic Pitch repository's `saved_models/icassp_2022`).
Mobius's own Rust code does the rest of what Basic Pitch's Python does (resampling, windowing, turning the model's output
into notes); no Basic Pitch code is copied. Source: https://github.com/spotify/basic-pitch

Copyright 2022 Spotify AB. Licensed under the Apache License, Version 2.0. The licence text and Basic Pitch's NOTICE are
beside the model, in `crates/mobius-audio/models/basic-pitch/LICENSE` and `NOTICE`.

## pyannote segmentation 3.0 (who spoke when)

Mobius's hearing (`audio.analyze`) tells speakers apart with pyannote's segmentation-3.0 model, built into Mobius as data
(`crates/mobius-audio/models/pyannote-segmentation/segmentation.onnx`, the ONNX export sherpa-onnx publishes as
`sherpa-onnx-pyannote-segmentation-3-0`, `model.onnx`). Mobius's own Rust code does the rest (windows, voice prints,
joining them); no pyannote code is copied. Source: https://huggingface.co/pyannote/segmentation-3.0

Copyright (c) 2022 CNRS. Licensed under the MIT License; the licence text is beside the model, in
`crates/mobius-audio/models/pyannote-segmentation/LICENSE`. The voice prints come from 3D-Speaker's CAM++ (Apache-2.0),
the file meeting notes' Speaker labels already download.

## Versilian Studios Chamber Orchestra 2, Community Edition (Music's recorded instruments)

Music's recorded strings, brass, upright piano and concert drums are notes from VSCO 2 Community Edition by Sam Gossner
and Simon Dalzell (Versilian Studios), cut, tuned, evened out and encoded as Opus by
`crates/mobius-audio/instruments/make.py`, and built into Mobius as data (`crates/mobius-audio/instruments/*.opus`).
Source: https://github.com/sgossner/VSCO-2-CE

Dedicated to the public domain under CC0 1.0 Universal; the text is in `crates/mobius-audio/instruments/LICENSE`.

## Google GNM (the lifelike heads of 3D's people)

`apps/desktop/src/assets/people/face.bin` is made by `scripts/people/face.py` from the head model of Google's GNM v4
(https://huggingface.co/google/gnm-v4), Copyright Google LLC, under the Apache License 2.0
(https://www.apache.org/licenses/LICENSE-2.0). It is changed: laid over the body below, smaller and with fewer shapes.
The skin and eye pictures beside it (`face-*.webp`) are our own.

## MakeHuman (3D's people)

The people of 3D (`apps/desktop/src/assets/people/`: the body, its shapes and bones, the skins, eyes, hair and clothes) are
made by `scripts/people/body.py` and `scripts/people/shapes.py` from the files of MPFB, the MakeHuman plugin for Blender
(https://github.com/makehumancommunity/mpfb2), and of MakeHuman's asset packs
(https://static.makehumancommunity.org/assets/assetpacks.html), by the MakeHuman community and the authors named in them.
Those files are dedicated to the public domain under CC0 1.0 Universal. None of MakeHuman's or MPFB's program code is used.

## Quaternius Universal Animation Library (3D's ready moves)

Most of the ready moves of 3D's characters (`apps/desktop/src/assets/people/moves.bin`, made by `scripts/people/moves.py`)
come from the Universal Animation Library by Quaternius (https://quaternius.com), dedicated to the public domain under
CC0 1.0 Universal.

## 100STYLE (how people move in Play)

The ways people move in Play (`crates/mobius-play/ways/`, made by `scripts/people/ways.py`) come from the 100STYLE dataset by
Ian Mason (https://www.ianxmason.com/100style/), licensed under Creative Commons Attribution 4.0 International
(https://creativecommons.org/licenses/by/4.0/). They were cut into pieces, mirrored, and mixed with a run from the Universal
Animation Library for faster ones. Mason, Starke and Komura, "Real-Time Style Modelling of Human Locomotion via
Feature-Wise Transformations and Local Motion Phases", 2022. Every game shared from Play names it too.

## Poly Haven (Play's surfaces and skies)

The surfaces things in Play can be made of (`crates/mobius-play/surfaces/`, with their small pictures in
`apps/desktop/src/assets/surfaces/`) and its photographed skies (`crates/mobius-play/skies/`) come from Poly Haven
(https://polyhaven.com), made smaller and changed. Each one's own name there is in `surfaces.json` and `skies.json`.
Dedicated to the public domain under CC0 1.0 Universal.

## A photograph (Photo's example)

The photograph Photo offers to open where there is none yet (`apps/desktop/src/examples/above-the-clouds.jpg`, and its
small picture beside it) comes from Wikimedia Commons by way of the PD12M collection
(https://huggingface.co/datasets/Spawning/PD12M, id c4492c896fddfdfc483ac145c98d214b), made smaller. Dedicated to the
public domain under CC0 1.0 Universal: https://creativecommons.org/publicdomain/zero/1.0/. The other examples (a scene, a
part, a song and a home) were made for Mobius.

## YuNet (Photo's People)

Photo finds faces with YuNet, a small face detector from OpenCV Zoo, built into Mobius as data
(`crates/mobius-host/models/yunet/face_detection_yunet_2023mar.onnx`, sha256
8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4). Mobius's own Rust code prepares the picture and reads
the model's output; no OpenCV code is copied. Source: https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet

Copyright (c) 2020 Shiqi Yu. Licensed under the MIT License; the text is beside the model, in
`crates/mobius-host/models/yunet/LICENSE`.

## U-2-Net small (Photo's Select subject)

Photo finds a picture's main subject with U-2-Net's small model (u2netp, by Xuebin Qin and others), built into Mobius as
data (`crates/mobius-host/models/u2net/u2netp.onnx`, sha256
309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8), the ONNX export published by rembg (release v0.0.0).
Mobius's own Rust code prepares the picture and reads the model's output; no U-2-Net or rembg code is copied. Sources:
https://github.com/xuebinqin/U-2-Net and https://github.com/danielgatis/rembg

U-2-Net is licensed under the Apache License 2.0, its text beside the model in `crates/mobius-host/models/u2net/LICENSE`;
rembg is Copyright (c) 2020 Daniel Gatis, MIT License, its text in `crates/mobius-host/models/u2net/LICENSE-rembg`.

## acestep.cpp's MP3 encoder (Music's MP3 export)

Music's MP3 export is Mobius's own Rust port of the MPEG-1 Layer III encoder in acestep.cpp (`mp3/mp3enc*.h`, commit
973517be024ff8b6bbd50e0adc9e308ab2ed71b3), in `crates/mobius-audio/src/mp3/`. Its tables (ISO 11172-3 Annex B and C)
come from minimp3, which is CC0 (public domain). Source: https://github.com/ServeurpersoCom/acestep.cpp

Copyright (c) 2023-2026 The acestep.cpp authors. Licensed under the MIT License; the text is beside the port, in
`crates/mobius-audio/src/mp3/LICENSE-acestep.cpp`.

## vorbis-enc (Music's Ogg export)

Music writes Ogg Vorbis files with `vorbis-enc`, a Rust port of the aoTuV Vorbis encoder, used unchanged. Its source is
derived from libvorbis and libogg (https://xiph.org/vorbis/), Copyright (c) 2002-2020 Xiph.org Foundation, and from aoTuV
(https://ao-yumi.github.io/aotuv_web/), Copyright (c) 2003-2021 Aoyumi.

aoTuV - Copyright (c) 2003-2021 Aoyumi
Copyright (c) 2002-2020 Xiph.org Foundation

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions
are met:

- Redistributions of source code must retain the above copyright
notice, this list of conditions and the following disclaimer.

- Redistributions in binary form must reproduce the above copyright
notice, this list of conditions and the following disclaimer in the
documentation and/or other materials provided with the distribution.

- Neither the name of the Xiph.org Foundation nor the names of its
contributors may be used to endorse or promote products derived from
this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
``AS IS'' AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED.  IN NO EVENT SHALL THE FOUNDATION
OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

## Symphonia and symphonia-opus (reading recordings for Mobius to hear)

Mobius reads MP3, M4A/AAC, FLAC, OGG Vorbis, Opus, WebM, MP4, MOV, AIFF, ALAC and CAF sound with Symphonia
(https://github.com/pdeljanov/Symphonia, version 0.6.1) and Opus with symphonia-opus
(https://github.com/jiztastamablastamarang/symphonia-opus, version 0.1.3), both pure Rust, used unchanged as libraries
(`crates/mobius-audio/src/hear/decode.rs`). Both are licensed under the Mozilla Public License 2.0
(https://mozilla.org/MPL/2.0/); their source, unchanged, is at those addresses and on crates.io. Copyright the Symphonia
and symphonia-opus authors.

## hayagriva and citationberg (Docs' citations)

Docs writes citations and reference lists with hayagriva (https://github.com/typst/hayagriva, version 0.10.1),
citationberg and biblatex, Copyright the Typst project authors, each licensed under the MIT License or the Apache License
2.0, used unchanged as libraries (`crates/mobius-workspace/src/papers.rs`).

Mobius does not contain any citation styles: hayagriva is built without its own (its `archive` feature). The first time a
style is used, Mobius downloads it and its words from the Citation Style Language project
(https://github.com/citation-style-language/styles and /locales), and keeps the files unchanged on that computer. Their
authors are named in each style, and they are licensed under the Creative Commons Attribution-ShareAlike 3.0 Unported
license (https://creativecommons.org/licenses/by-sa/3.0/).

## MapLibre GL JS and Astronomy Engine (Maps)

Maps draws the Earth and its streets with MapLibre GL JS (https://github.com/maplibre/maplibre-gl-js), Copyright (c) 2023 MapLibre
contributors and Copyright (c) 2020 Mapbox, licensed under the BSD 3-Clause License, and reads their tiles with Mapbox's vector-tile and
pbf (BSD 3-Clause). Where the planets are is worked out with Astronomy Engine (https://github.com/cosinekitty/astronomy), Copyright (c)
2019-2025 Don Cross, licensed under the MIT License. All are used unchanged as libraries.

## The Earth, the cities and the stars (Maps)

`apps/desktop/src/common/earth/earth.json` and `crates/mobius-host/src/apps/maps/cities.tsv` are made from Natural Earth
(https://www.naturalearthdata.com), which is in the public domain; the first by way of world-atlas, Copyright 2013-2019 Michael Bostock
(ISC). `data/sky.json` is made from d3-celestial's stars, constellations and Milky Way (https://github.com/ofrohn/d3-celestial),
Copyright (c) 2015 Olaf Frohn, licensed under the BSD 3-Clause License; the text is beside it, in `data/LICENSE-d3-celestial`.
`scripts/maps-data.mjs` makes all three.

Streets are not part of Mobius. They are fetched from OpenFreeMap (https://openfreemap.org) as they are looked at: © OpenMapTiles,
data © OpenStreetMap contributors, under the Open Database License (https://www.openstreetmap.org/copyright). The map says so where it shows them.
`apps/desktop/e2e/fixtures/monaco/` holds Monaco from the same data, for tests only.

## Test recordings

`crates/mobius-audio/src/hear/testdata/` holds three one-second 440 Hz tones Mobius made with FFmpeg (WebM/Opus, M4A/AAC,
FLAC) for its own tests; no third-party recording is included.
