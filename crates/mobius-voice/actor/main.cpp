// mobius-actor <backbone.gguf> <decoder.gguf> <steer.gguf> [threads]
//
// Holds ZONOS3-Mini loaded and performs one line for each request, a JSON object on a line of its own:
//   {"text": "...", "speaker": [192 numbers], "controls": {"delivery.whisper": 2.5}, "seed": 1, "out": "line.f32"}
// `most` stops it after that many frames (15 a second), for a line whose end is not wanted.
// `out` gets the sound as 32-bit floats, one channel. The answer is one line too:
//   {"ok": true, "samples": 135240, "rate": 44100}   or   {"ok": false, "error": "..."}
// The first line it writes says it is ready: {"ok": true, "ready": true}. The libraries print to standard output, so
// answers go to a copy of it taken before they load, and the rest goes to standard error.
#include "json.hpp"
#include "ggml-cpu.h"
#include "wav.h"
#include "zac.h"
#include "zonos3-steer.h"
#include "zonos3.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <map>
#include <string>
#include <vector>
#ifdef _WIN32
#include <io.h>
#define dup _dup
#define dup2 _dup2
#define fdopen _fdopen
#define fileno _fileno
#else
#include <unistd.h>
#endif

using json = nlohmann::json;

namespace {

// The longest line performed in one go: 90 seconds of sound. mobius-voice sends a sentence or a few.
constexpr int MOST_FRAMES = 1350;

struct Actor {
    zonos3_model model;
    zac_model decoder;
    zonos3_steer_bundle steer;
};

std::vector<float> perform(const Actor & a, const json & ask, std::string & error) {
    const std::string text = ask.at("text").get<std::string>();
    std::vector<float> speaker = ask.at("speaker").get<std::vector<float>>();
    if (speaker.size() != a.model.hp.speaker_dim) {
        error = "the voice does not fit this model";
        return {};
    }
    const auto controls = ask.value("controls", std::map<std::string, double>{});
    zonos3_steering steering;
    std::optional<zonos3_steer_release_frames> release;
    // Strong deliveries ease off after a few seconds, as the model's makers measured: held, they climb into shouting.
    if (!zonos3_steer_request_release(&a.steer, std::nan(""), std::nan(""), std::nan(""), ZONOS3_FRAME_RATE, release, error) ||
        !zonos3_steer_resolve(a.steer, controls, {}, 0, ZONOS3_STEER_FRAMES_PER_CHAR, &speaker, steering, error,
                              release ? &*release : nullptr))
        return {};
    zonos3_prompt_options options;
    options.speaker_embedding = speaker.data();
    zonos3_prompt prompt;
    if (!zonos3_build_prompt(a.model, text, options, prompt, &error)) return {};
    zonos3_sampling sampling;
    sampling.seed = ask.value("seed", 1u);
    std::vector<int32_t> made;
    int end = -1;
    const int frames = zonos3_generate(a.model, prompt, std::clamp(ask.value("most", MOST_FRAMES), 1, MOST_FRAMES), sampling, 1.0f, made, end, true, nullptr, {}, &steering);
    if (frames <= 0) {
        error = "the model could not perform that";
        return {};
    }
    std::vector<int32_t> codes = zonos3_prefill_codes(a.model, prompt);
    codes.insert(codes.end(), made.begin(), made.end());
    std::vector<float> sound;
    if (!zac_decode(a.decoder, codes.data(), prompt.prefill_frames + frames, (int) a.model.hp.n_codebooks, end, sound)) {
        error = "the sound could not be made";
        return {};
    }
    // The silence it was started from is not part of the line.
    sound.erase(sound.begin(), sound.begin() + (ptrdiff_t) std::min(sound.size(), (size_t) prompt.prefill_frames * zac_samples_per_frame(a.decoder)));
    const float gain = zac_output_gain(a.decoder, -1.0);
    for (float & s : sound) s *= gain;
    zonos3_soft_limit(sound.data(), sound.size());
    return sound;
}

json answer(const Actor & a, const std::string & line) {
    try {
        const json ask = json::parse(line);
        std::string error;
        const std::vector<float> sound = perform(a, ask, error);
        if (sound.empty()) return {{"ok", false}, {"error", error.empty() ? "nothing was said" : error}};
        // u8path: Windows would otherwise read the path in the computer's own code page.
        std::ofstream out(std::filesystem::u8path(ask.at("out").get<std::string>()), std::ios::binary);
        out.write(reinterpret_cast<const char *>(sound.data()), (std::streamsize) (sound.size() * sizeof(float)));
        out.close();
        if (!out) return {{"ok", false}, {"error", "the sound could not be written"}};
        return {{"ok", true}, {"samples", sound.size()}, {"rate", a.decoder.sample_rate}};
    } catch (const std::exception & e) {
        return {{"ok", false}, {"error", e.what()}};
    }
}

} // namespace

int main(int argc, char ** argv) {
    FILE * answers = fdopen(dup(fileno(stdout)), "w");
    if (!answers || dup2(fileno(stderr), fileno(stdout)) < 0) return 1;
    const auto say = [&](const json & j) {
        const std::string line = j.dump(-1, ' ', false, json::error_handler_t::replace) + "\n";
        return fwrite(line.data(), 1, line.size(), answers) == line.size() && fflush(answers) == 0;
    };
    if (argc < 4) {
        say({{"ok", false}, {"error", "mobius-actor <backbone.gguf> <decoder.gguf> <steer.gguf> [threads]"}});
        return 1;
    }
    Actor a;
    std::string error;
    if (!zonos3_model_load(a.model, argv[1], false) || !zac_load(a.decoder, argv[2], false) ||
        !zonos3_steer_load(a.steer, argv[3], a.model, error)) {
        say({{"ok", false}, {"error", error.empty() ? "a file of the voice could not be loaded" : error}});
        return 1;
    }
    if (const int threads = argc > 4 ? std::atoi(argv[4]) : 0; threads > 0) {
        ggml_backend_cpu_set_n_threads(a.model.backend, threads);
        ggml_backend_cpu_set_n_threads(a.decoder.backend, threads);
    }
    if (!say({{"ok", true}, {"ready", true}})) return 1;
    for (std::string line; std::getline(std::cin, line);)
        if (!line.empty() && !say(answer(a, line))) return 1;
    zac_free(a.decoder);
    zonos3_model_free(a.model);
    return 0;
}
