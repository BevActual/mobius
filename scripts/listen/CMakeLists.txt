# Builds `mobius-listen` for mobius-sound: Mobius's own small program (mobius-listen.cpp) around HOT-Step CPP's port of
# MOSS-Music (MIT, https://github.com/scragnog/HOT-Step-CPP, header files only) and GGML (MIT). Nothing else of
# HOT-Step CPP is built. GGML's own options choose the graphics card support (-DGGML_VULKAN=ON).
#
#   cmake -S scripts/listen -B build -DHOTSTEP_DIR=<HOT-Step-CPP checkout> -DGGML_DIR=<ggml checkout>
#   cmake --build build --config Release --target mobius-listen
cmake_minimum_required(VERSION 3.16)
project(mobius_listen C CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()
if(NOT HOTSTEP_DIR OR NOT GGML_DIR)
  message(FATAL_ERROR "Set HOTSTEP_DIR to a HOT-Step-CPP checkout and GGML_DIR to a ggml checkout")
endif()
if(MSVC)
  add_compile_options(/utf-8 /EHsc /bigobj)
  add_compile_definitions(_USE_MATH_DEFINES NOMINMAX _CRT_SECURE_NO_WARNINGS)
endif()

set(GGML_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(GGML_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
add_subdirectory("${GGML_DIR}" ggml EXCLUDE_FROM_ALL)

# yyjson (MIT) is what the port reads JSON with; bpe.h includes it.
set(ENGINE "${HOTSTEP_DIR}/engine")
add_executable(mobius-listen mobius-listen.cpp "${ENGINE}/vendor/yyjson/yyjson.c")
if(MSVC)
  target_sources(mobius-listen PRIVATE mobius-listen.manifest)
endif()
target_include_directories(mobius-listen PRIVATE "${ENGINE}/src" "${ENGINE}/vendor/yyjson")
target_link_libraries(mobius-listen PRIVATE ggml ${CMAKE_DL_LIBS})
