# Builds demucs.cpp (MIT, https://github.com/sevagh/demucs.cpp) for mobius-sound as `mobius-demucs`: its library, with
# Eigen (MPL-2.0) from its submodule, and Mobius's own small program (mobius-demucs.cpp), which reads and writes WAV
# itself, so demucs.cpp's libnyquist and the codecs inside it are not built.
# demucs.cpp's own CMakeLists sets GCC-only flags (-march=native, -Ofast) that suit neither MSVC nor a program built
# for other computers, so this file builds the same sources with flags of its own: AVX2 and FMA, as the GGML builds.
#
#   cmake -S scripts/demucs -B build -DDEMUCS_DIR=<demucs.cpp checkout> && cmake --build build --config Release
cmake_minimum_required(VERSION 3.16)
project(mobius_demucs C CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()
if(NOT DEMUCS_DIR)
  message(FATAL_ERROR "Set DEMUCS_DIR to a demucs.cpp checkout with vendor/eigen and vendor/libnyquist")
endif()

find_package(OpenMP REQUIRED)
if(MSVC)
  add_compile_options(/O2 /arch:AVX2 /EHsc /bigobj /utf-8)
  add_compile_definitions(_USE_MATH_DEFINES NOMINMAX _CRT_SECURE_NO_WARNINGS)
else()
  add_compile_options(-O3 -mavx2 -mfma -fno-signed-zeros -freciprocal-math)
endif()

file(GLOB SOURCES "${DEMUCS_DIR}/src/*.cpp")
add_library(demucs STATIC ${SOURCES})
target_include_directories(demucs PUBLIC "${DEMUCS_DIR}/vendor/eigen" "${DEMUCS_DIR}/src")
target_compile_definitions(demucs PUBLIC NDEBUG)
target_link_libraries(demucs PUBLIC OpenMP::OpenMP_CXX)

add_executable(mobius-demucs mobius-demucs.cpp)
target_include_directories(mobius-demucs PRIVATE "${DEMUCS_DIR}/cli-apps")
target_link_libraries(mobius-demucs PRIVATE demucs)
