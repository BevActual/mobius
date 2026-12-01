// mobius-demucs: splits a song into stems with demucs.cpp (MIT, https://github.com/sevagh/demucs.cpp), for Music's
// Separate Stems (docs/reference/music-parity.md). Part of Mobius (MIT). It reads and writes only what Mobius gives
// it, 32-bit float stereo WAV at 44,100 Hz, so it needs no audio library of its own.
//
//   mobius-demucs <model .bin> <in.wav> <out folder> <threads>
//
// Writes <out folder>/drums.wav, bass.wav, other.wav and vocals.wav (and guitar.wav and piano.wav with a six-source
// model), each 32-bit float stereo at 44,100 Hz and as long as the input. Progress goes to stdout from demucs.cpp's
// threads as "(  42.000%)"; a problem goes to stderr as one line, with exit code 1.
#include "model.hpp"
#include "threaded_inference.hpp"
#include <Eigen/Core>
#include <cstdint>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <string>
#include <vector>

namespace {

[[noreturn]] void fail(const std::string &why)
{
    std::cerr << why << std::endl;
    std::exit(1);
}

uint32_t u32(const std::vector<char> &b, size_t at)
{
    uint32_t v;
    std::memcpy(&v, b.data() + at, 4);
    return v;
}

uint16_t u16(const std::vector<char> &b, size_t at)
{
    uint16_t v;
    std::memcpy(&v, b.data() + at, 2);
    return v;
}

// A 32-bit float stereo WAV at 44,100 Hz (plain or WAVE_FORMAT_EXTENSIBLE), as a 2 x frames matrix.
Eigen::MatrixXf read_wav(const std::string &path)
{
    std::ifstream in(path, std::ios::binary);
    if (!in)
        fail("The sound to split could not be opened.");
    std::vector<char> b((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
    if (b.size() < 12 || std::memcmp(b.data(), "RIFF", 4) != 0 || std::memcmp(b.data() + 8, "WAVE", 4) != 0)
        fail("The sound to split is not a WAV file.");
    size_t at = 12, data = 0, bytes = 0;
    bool fmt_ok = false;
    while (at + 8 <= b.size())
    {
        const uint32_t size = u32(b, at + 4);
        const size_t body = at + 8;
        if (body + size > b.size())
            break;
        if (std::memcmp(b.data() + at, "fmt ", 4) == 0 && size >= 16)
        {
            uint16_t tag = u16(b, body);
            if (tag == 0xFFFE && size >= 26)
                tag = u16(b, body + 24);
            fmt_ok = tag == 3 && u16(b, body + 2) == 2 && u32(b, body + 4) == 44100 && u16(b, body + 14) == 32;
        }
        else if (std::memcmp(b.data() + at, "data", 4) == 0)
        {
            data = body;
            bytes = size;
        }
        at = body + size + (size & 1);
    }
    if (!fmt_ok)
        fail("The sound to split must be 32-bit float stereo at 44,100 Hz.");
    if (data == 0)
        fail("The sound to split has no sound in it.");
    const size_t frames = bytes / 8;
    Eigen::MatrixXf audio(2, frames);
    const float *f = reinterpret_cast<const float *>(b.data() + data);
    for (size_t i = 0; i < frames; ++i)
    {
        audio(0, i) = f[2 * i];
        audio(1, i) = f[2 * i + 1];
    }
    return audio;
}

void write_wav(const std::filesystem::path &path, const Eigen::Tensor3dXf &targets, int target, long frames)
{
    std::ofstream out(path, std::ios::binary);
    if (!out)
        fail("A stem could not be written.");
    const uint32_t bytes = static_cast<uint32_t>(frames) * 8;
    auto put32 = [&](uint32_t v) { out.write(reinterpret_cast<const char *>(&v), 4); };
    auto put16 = [&](uint16_t v) { out.write(reinterpret_cast<const char *>(&v), 2); };
    out.write("RIFF", 4);
    put32(36 + bytes);
    out.write("WAVEfmt ", 8);
    put32(16);
    put16(3);
    put16(2);
    put32(44100);
    put32(44100 * 8);
    put16(8);
    put16(32);
    out.write("data", 4);
    put32(bytes);
    std::vector<float> row(static_cast<size_t>(frames) * 2);
    for (long i = 0; i < frames; ++i)
    {
        row[2 * i] = targets(target, 0, i);
        row[2 * i + 1] = targets(target, 1, i);
    }
    out.write(reinterpret_cast<const char *>(row.data()), static_cast<std::streamsize>(row.size() * 4));
    if (!out)
        fail("A stem could not be written.");
}

} // namespace

int main(int argc, const char **argv)
{
    if (argc != 5)
        fail("Usage: mobius-demucs <model .bin> <in.wav> <out folder> <threads>");
    const int threads = std::max(1, std::atoi(argv[4]));
    Eigen::MatrixXf audio = read_wav(argv[2]);
    if (audio.cols() < 44100 / 10)
        fail("The sound to split is too short.");

    demucscpp::demucs_model model{};
    if (!demucscpp::load_demucs_model(argv[1], &model))
        fail("The stem model could not be read.");

    Eigen::Tensor3dXf targets = demucscppthreaded::threaded_inference(model, audio, threads);

    static const char *NAMES[] = {"drums", "bass", "other", "vocals", "guitar", "piano"};
    const int sources = model.is_4sources ? 4 : 6;
    const std::filesystem::path dir = argv[3];
    std::error_code ec;
    std::filesystem::create_directories(dir, ec);
    for (int t = 0; t < sources; ++t)
        write_wav(dir / (std::string(NAMES[t]) + ".wav"), targets, t, audio.cols());
    std::cout << "done " << sources << std::endl;
    return 0;
}
