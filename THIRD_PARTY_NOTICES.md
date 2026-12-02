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

## YuNet (Photo's People)

Photo finds faces with YuNet, a small face detector from OpenCV Zoo, built into Mobius as data
(`crates/mobius-host/models/yunet/face_detection_yunet_2023mar.onnx`, sha256
8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4). Mobius's own Rust code prepares the picture and reads
the model's output; no OpenCV code is copied. Source: https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet

Copyright (c) 2020 Shiqi Yu. Licensed under the MIT License; the text is beside the model, in
`crates/mobius-host/models/yunet/LICENSE`.

## acestep.cpp's MP3 encoder (Music's MP3 export)

Music's MP3 export is Mobius's own Rust port of the MPEG-1 Layer III encoder in acestep.cpp (`mp3/mp3enc*.h`, commit
973517be024ff8b6bbd50e0adc9e308ab2ed71b3), in `crates/mobius-audio/src/mp3/`. Its tables (ISO 11172-3 Annex B and C)
come from minimp3, which is CC0 (public domain). Source: https://github.com/ServeurpersoCom/acestep.cpp

Copyright (c) 2023-2026 The acestep.cpp authors. Licensed under the MIT License; the text is beside the port, in
`crates/mobius-audio/src/mp3/LICENSE-acestep.cpp`.
