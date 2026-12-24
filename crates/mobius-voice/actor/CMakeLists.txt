# mobius-actor: the program that performs a line with ZONOS3-Mini (Zyphra; code MIT, weights Apache-2.0). It is a
# program of its own because the model runs on ggml, which is C++, while mobius-voice forbids unsafe code; mobius-voice
# starts it and talks to it over its pipes (src/actor.rs). Nothing of ZONOS3's own server, studio or Python is built.
#
#   cmake -B build -DCMAKE_BUILD_TYPE=Release && cmake --build build --target mobius-actor -j
#
# With a checkout already here: -DFETCHCONTENT_SOURCE_DIR_ZONOS3=<path>.
cmake_minimum_required(VERSION 3.28)
project(mobius-actor C CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
# One file to download, with ggml inside it.
set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
include(FetchContent)
FetchContent_Declare(zonos3
    GIT_REPOSITORY https://github.com/Zyphra/ZONOS3-Mini.git
    GIT_TAG afa8e4b23138a195817116ac0ae2dc572f5e0131
    GIT_SUBMODULES servers/ggml/ggml third_party/zyphra-textnorm
    SOURCE_SUBDIR servers/ggml
    EXCLUDE_FROM_ALL)
FetchContent_MakeAvailable(zonos3)
add_executable(mobius-actor main.cpp)
target_include_directories(mobius-actor PRIVATE ${zonos3_SOURCE_DIR}/servers/ggml/vendor)
target_link_libraries(mobius-actor PRIVATE zonos3 zonos3-audio)
