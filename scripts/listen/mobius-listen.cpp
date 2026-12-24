// mobius-listen: hears a recording and answers a question about it with MOSS-Music (OpenMOSS, Apache-2.0), for
// audio.listen (docs/design/audio-understanding.md, "Listening on this computer"). Part of Mobius (MIT). The model
// runs through HOT-Step CPP's port to GGML (MIT, https://github.com/scragnog/HOT-Step-CPP, engine/src/moss), used
// unchanged; this file is the part around it, after its engine/tools/ace-caption.cpp.
//
//   mobius-listen <audio .gguf> <language .gguf> <most words> <sound.wav> <question.txt> <answer.txt> [...]
//
// Each sound is 16-bit mono WAV at 16,000 Hz, as Mobius writes it. More sounds follow as three more files each; the
// model is loaded once. Progress goes to stdout, one word and a number a line ("loaded 0", "heard 1", "answered 1").
// A problem goes to stderr as one last line, with exit code 1.
#include "backend.h"
#include "bpe.h"
#include "hot-step-fsutf8.h"
#include "moss/moss-encoder-graph.h"
#include "moss/moss-lm-graph.h"
#include "moss/moss-mel.h"
#include "moss/moss-model.h"

#include <algorithm>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <unordered_map>
#include <vector>

namespace {

// Mel frames heard at once (4 s): how the model was trained. The whole recording in one go sounds wrong to it.
constexpr int WINDOW = 400;
// The model is told the time every two seconds, in the sound itself.
constexpr int MARK_SECONDS = 2;
constexpr int32_t END_OF_TURN = 151645;
// Five minutes, the most Mobius sends, and a little over.
constexpr size_t MOST_SAMPLES = 16000 * 310;

[[noreturn]] void fail(const std::string & why) {
    fflush(stdout);
    fprintf(stderr, "\n%s\n", why.c_str());
    exit(1);
}

void say(const char * what, int number) {
    printf("%s %d\n", what, number);
    fflush(stdout);
}

std::vector<char> read_file(const std::string & path, const char * what) {
    FILE * f = hs_fopen(path.c_str(), "rb");
    if (!f) {
        fail(std::string(what) + " could not be opened.");
    }
    std::vector<char> bytes;
    char part[65536];
    size_t got = 0;
    while ((got = fread(part, 1, sizeof(part), f)) > 0) {
        bytes.insert(bytes.end(), part, part + got);
    }
    fclose(f);
    return bytes;
}

template <typename T> T at(const std::vector<char> & b, size_t i) {
    T v;
    memcpy(&v, b.data() + i, sizeof(T));
    return v;
}

// A 16-bit mono WAV at 16,000 Hz, as samples from -1 to 1.
std::vector<float> read_wav(const std::string & path) {
    const std::vector<char> b = read_file(path, "The recording");
    if (b.size() < 12 || memcmp(b.data(), "RIFF", 4) != 0 || memcmp(b.data() + 8, "WAVE", 4) != 0) {
        fail("The recording is not a WAV file.");
    }
    bool right_kind = false;
    for (size_t i = 12; i + 8 <= b.size();) {
        const size_t size = at<uint32_t>(b, i + 4), body = i + 8;
        if (size > b.size() - body) {
            break;
        }
        if (memcmp(b.data() + i, "fmt ", 4) == 0 && size >= 16) {
            right_kind = at<uint16_t>(b, body) == 1 && at<uint16_t>(b, body + 2) == 1 &&
                         at<uint32_t>(b, body + 4) == 16000 && at<uint16_t>(b, body + 14) == 16;
        } else if (memcmp(b.data() + i, "data", 4) == 0 && right_kind) {
            std::vector<float> pcm(std::min(size / 2, MOST_SAMPLES));
            for (size_t k = 0; k < pcm.size(); ++k) {
                pcm[k] = (float) at<int16_t>(b, body + 2 * k) / 32768.0f;
            }
            if (pcm.size() < 8000) {
                fail("The recording is too short to listen to.");
            }
            return pcm;
        }
        i = body + size + (size & 1);
    }
    fail("The recording must be 16-bit mono at 16,000 Hz.");
}

// What the model made of the sound: a row for each 80 ms, joined into its words in two places.
struct Heard {
    int rows = 0;
    std::vector<float> main;
    std::vector<std::vector<float>> deep;
};

Heard hear(const moss::AudioTower & tower, const std::vector<float> & pcm, ggml_backend_t backend) {
    moss::MelParams mp;
    mp.sample_rate = (int) tower.hp.sample_rate;
    mp.n_fft       = (int) tower.hp.n_fft;
    mp.hop_length  = (int) tower.hp.hop_length;
    mp.n_mels      = (int) tower.hp.n_mels;
    int frames = 0;
    const std::vector<float> mel = moss::log_mel(pcm.data(), pcm.size(), mp, &frames);
    Heard heard;
    for (int from = 0; from < frames; from += WINDOW) {
        const int len = std::min(WINDOW, frames - from);
        std::vector<float> piece((size_t) mp.n_mels * len);
        for (int m = 0; m < mp.n_mels; ++m) {
            memcpy(piece.data() + (size_t) m * len, mel.data() + (size_t) m * frames + from, sizeof(float) * (size_t) len);
        }
        moss::EncoderOutput part;
        if (!moss::moss_encode_audio(tower, piece.data(), mp.n_mels, len, backend, &part)) {
            fail("The model could not hear the recording: the graphics card may be out of memory.");
        }
        heard.rows += part.n_tokens;
        heard.main.insert(heard.main.end(), part.adapter_out.begin(), part.adapter_out.end());
        heard.deep.resize(std::max(heard.deep.size(), part.merger_out.size()));
        for (size_t k = 0; k < part.merger_out.size(); ++k) {
            heard.deep[k].insert(heard.deep[k].end(), part.merger_out[k].begin(), part.merger_out[k].end());
        }
    }
    return heard;
}

void add_text(const BPETokenizer & tok, const std::string & s, std::vector<int32_t> & ids) {
    for (int id : bpe_encode(&tok, s, false)) {
        ids.push_back(id);
    }
}

void add_mark(const BPETokenizer & tok, const char * s, std::vector<int32_t> & ids) {
    const auto it = tok.vocab.find(s);
    if (it == tok.vocab.end()) {
        fail("The language model's words are not the ones expected.");
    }
    ids.push_back(it->second);
}

// The conversation as MOSS-Music was trained on it: the sound with the time told in it, then the question.
std::vector<int32_t> conversation(const BPETokenizer & tok, const moss::AudioHParams & hp, int rows, const std::string & question) {
    std::vector<int32_t> ids;
    add_mark(tok, "<|im_start|>", ids);
    add_text(tok, "system\nYou are a helpful assistant.", ids);
    add_mark(tok, "<|im_end|>", ids);
    add_text(tok, "\n", ids);
    add_mark(tok, "<|im_start|>", ids);
    add_text(tok, "user\n", ids);
    // The sound's marks go in by number: the vocabulary has no names for them.
    ids.push_back((int32_t) hp.audio_bos_id);
    const int each = (int) (hp.tokens_per_second * MARK_SECONDS);
    for (int row = 0; row < rows; ++row) {
        if (row > 0 && row % each == 0) {
            for (char digit : std::to_string(row / each * MARK_SECONDS)) {
                add_text(tok, std::string(1, digit), ids);
            }
        }
        ids.push_back((int32_t) hp.audio_token_id);
    }
    if (rows > 0 && rows % each == 0) {
        for (char digit : std::to_string(rows / each * MARK_SECONDS)) {
            add_text(tok, std::string(1, digit), ids);
        }
    }
    ids.push_back((int32_t) hp.audio_eos_id);
    // Nothing in the question can end the turn: bpe_encode splits text only into ordinary words.
    add_text(tok, "\n" + question, ids);
    add_mark(tok, "<|im_end|>", ids);
    add_text(tok, "\n", ids);
    add_mark(tok, "<|im_start|>", ids);
    add_text(tok, "assistant\n", ids);
    return ids;
}

// The model's words back to UTF-8: each character of a piece stands for one byte.
std::string words(const BPETokenizer & tok, const std::vector<int32_t> & ids) {
    std::unordered_map<std::string, char> bytes;
    for (int b = 0; b < 256; ++b) {
        bytes[tok.byte2str[b]] = (char) (unsigned char) b;
    }
    std::string out;
    for (int32_t id : ids) {
        if (id < 0 || (size_t) id >= tok.id_to_str.size()) {
            continue;
        }
        const std::string & piece = tok.id_to_str[(size_t) id];
        for (size_t i = 0; i < piece.size();) {
            int step = 1;
            utf8_codepoint(piece.c_str() + i, &step);
            const auto it = bytes.find(piece.substr(i, (size_t) step));
            if (it != bytes.end()) {
                out.push_back(it->second);
            }
            i += (size_t) std::max(1, step);
        }
    }
    return out;
}

std::string answer(const moss::LmModel & lm, const BPETokenizer & tok, const moss::AudioHParams & hp, const Heard & heard,
                   const std::string & question, int most, ggml_backend_t backend) {
    const std::vector<int32_t> ids = conversation(tok, hp, heard.rows, question);
    const size_t H = lm.hp.n_embd, T = ids.size();
    // One where there are words, zero where there is sound; and the sound's rows in their places.
    std::vector<float> is_text(T, 1.0f), main(H * T, 0.0f);
    std::vector<std::vector<float>> deep(heard.deep.size(), std::vector<float>(H * T, 0.0f));
    size_t row = 0;
    for (size_t i = 0; i < T; ++i) {
        if ((uint32_t) ids[i] != hp.audio_token_id) {
            continue;
        }
        is_text[i] = 0.0f;
        memcpy(&main[i * H], &heard.main[row * H], H * sizeof(float));
        for (size_t k = 0; k < deep.size(); ++k) {
            memcpy(&deep[k][i * H], &heard.deep[k][row * H], H * sizeof(float));
        }
        ++row;
    }
    struct Memory : moss::LmKv {
        ~Memory() { moss::moss_lm_kv_free(this); }
    } kv;
    std::vector<float> scores;
    if (!moss::moss_lm_kv_init(&kv, lm, (int64_t) T + most + 8, backend) ||
        !moss::moss_lm_eval(lm, kv, ids, main, deep, is_text, backend, &scores)) {
        fail("The model could not think about the recording: the graphics card may be out of memory.");
    }
    // Always the likeliest word, with the port's light penalties against going round in circles.
    moss::SamplerParams sampler;
    std::vector<int32_t> used((size_t) lm.hp.n_vocab, 0), said;
    while ((int) said.size() < most) {
        const int32_t next = moss::moss_sample(scores, used, sampler);
        if (next == END_OF_TURN) {
            break;
        }
        said.push_back(next);
        ++used[(size_t) next];
        if (!moss::moss_lm_eval(lm, kv, { next }, {}, {}, {}, backend, &scores)) {
            fail("The model stopped in the middle of its answer.");
        }
    }
    return words(tok, said);
}

}  // namespace

int main(int argc, char ** argv) {
    const std::vector<std::string> args = hs_utf8_args(argc, argv);
    if (args.size() < 7 || (args.size() - 4) % 3 != 0) {
        fail("Usage: mobius-listen <audio .gguf> <language .gguf> <most words> <sound.wav> <question.txt> <answer.txt> [...]");
    }
    const int most = std::min(4096, std::max(1, atoi(args[3].c_str())));
    // Everything is read before the model is loaded, so a bad file is said at once.
    struct Job {
        std::vector<float> pcm;
        std::string question, out;
    };
    std::vector<Job> jobs;
    for (size_t i = 4; i + 2 < args.size(); i += 3) {
        const std::vector<char> q = read_file(args[i + 1], "The question");
        jobs.push_back({ read_wav(args[i]), std::string(q.begin(), q.end()), args[i + 2] });
    }

    const BackendPair bp = backend_init("listen");
    moss::AudioTower tower;
    moss::LmModel lm;
    BPETokenizer tok;
    if (!moss::moss_load_audio_tower(&tower, args[1].c_str(), bp.backend) || !moss::moss_load_lm(&lm, args[2].c_str(), bp.backend) ||
        !load_bpe_from_gguf(&tok, args[2].c_str())) {
        fail("The listening model could not be loaded. It needs about 8 GB of free graphics memory: close other programs that use the graphics card and try again.");
    }
    say("loaded", bp.has_gpu ? 1 : 0);
    for (size_t j = 0; j < jobs.size(); ++j) {
        const Heard heard = hear(tower, jobs[j].pcm, bp.backend);
        say("heard", (int) j + 1);
        const std::string text = answer(lm, tok, tower.hp, heard, jobs[j].question, most, bp.backend);
        FILE * f = hs_fopen(jobs[j].out.c_str(), "wb");
        const bool wrote = f && fwrite(text.data(), 1, text.size(), f) == text.size();
        if (!f || fclose(f) != 0 || !wrote) {
            fail("The answer could not be written.");
        }
        say("answered", (int) j + 1);
    }
    moss::moss_free_lm(&lm);
    moss::moss_free_audio_tower(&tower);
    backend_release(bp.backend, bp.cpu_backend);
    return 0;
}
