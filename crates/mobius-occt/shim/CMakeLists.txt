# Builds mobius_occt (the CAD kernel shim) against an Open CASCADE build or install:
#   cmake -S crates/mobius-occt/shim -B target/occt-shim -DOpenCASCADE_DIR=<installed OCCT's cmake folder>
# or, against a build tree that was not installed:
#   cmake ... -DOCCT_INCLUDE_DIR=<build>/include/opencascade -DOCCT_LIBRARY_DIR=<build>/lin64/gcc/lib
#   cmake --build target/occt-shim --config Release
# The library goes beside OCCT's own libraries when shipped; Mobius finds it as crates/mobius-occt/src/lib.rs says.
cmake_minimum_required(VERSION 3.16)
project(mobius_occt CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_VISIBILITY_PRESET hidden)
add_library(mobius_occt SHARED mobius_occt.cpp)
if(OCCT_INCLUDE_DIR AND OCCT_LIBRARY_DIR)
  target_include_directories(mobius_occt PRIVATE ${OCCT_INCLUDE_DIR})
  target_link_directories(mobius_occt PRIVATE ${OCCT_LIBRARY_DIR})
else()
  find_package(OpenCASCADE REQUIRED COMPONENTS FoundationClasses ModelingData ModelingAlgorithms DataExchange)
  target_include_directories(mobius_occt PRIVATE ${OpenCASCADE_INCLUDE_DIR})
endif()
target_link_libraries(mobius_occt PRIVATE TKernel TKMath TKG2d TKG3d TKGeomBase TKBRep TKGeomAlgo TKTopAlgo TKPrim TKBO TKBool TKFillet TKOffset TKHLR TKMesh TKShHealing TKDESTEP TKXSBase)
# Linux and macOS: look for OCCT's libraries beside this one.
set_target_properties(mobius_occt PROPERTIES BUILD_RPATH "$ORIGIN" INSTALL_RPATH "$ORIGIN")
if(APPLE)
  set_target_properties(mobius_occt PROPERTIES BUILD_RPATH "@loader_path" INSTALL_RPATH "@loader_path")
endif()
