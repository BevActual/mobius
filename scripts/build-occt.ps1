# Builds Open CASCADE (OCCT) and Mobius's CAD shim on Windows, and stages what ships in target\occt-bundle:
# mobius_occt.dll, the OCCT libraries it needs (and only those), OCCT's licence and the offer of its source.
#
#   pwsh scripts/build-occt.ps1                 OCCT is built once into $env:OCCT_CACHE (default: %TEMP%\occt), then reused
#
# OCCT is LGPL-2.1 (with the Open CASCADE exception). Mobius stays MIT by loading it as separate DLLs at run time
# (crates/mobius-occt opens mobius_occt.dll from an occt folder beside the program), so anyone can swap them; the
# installer carries the licence and says where the exact source is. Needs Visual Studio (its compiler, CMake and Ninja).
$ErrorActionPreference = 'Stop'
$Version = '7.8.1'
$Tag = 'V7_8_1'
$root = Split-Path -Parent $PSScriptRoot
$cache = if ($env:OCCT_CACHE) { $env:OCCT_CACHE } else { Join-Path ([IO.Path]::GetTempPath()) 'occt' }
$install = Join-Path $cache "install-$Version"
$out = Join-Path $root 'target\occt-bundle'

# Visual Studio's compiler, CMake and Ninja: the developer shell's environment, taken into this one.
$vs = & "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -property installationPath
if (-not $vs) { throw 'Visual Studio is not installed' }
$vcvars = Join-Path $vs 'VC\Auxiliary\Build\vcvars64.bat'
cmd /c "`"$vcvars`" >nul && set" | ForEach-Object { if ($_ -match '^([^=]+)=(.*)$') { Set-Item "env:$($Matches[1])" $Matches[2] } }
$ext = Join-Path $vs 'Common7\IDE\CommonExtensions\Microsoft\CMake'
$env:PATH = "$(Join-Path $ext 'CMake\bin');$(Join-Path $ext 'Ninja');$env:PATH"

# OCCT itself, once per version: shared, Release, no Draw (its test shell, which needs Tcl/Tk), nothing for drawing on
# screen (OpenGL, FreeType, pictures, video) and no optional third-party libraries. STEP still brings in the document and
# view toolkits, which link without those. CMake 4 refuses OCCT 7.8's old minimum version unless told which policies to use.
if (-not (Test-Path (Join-Path $install 'win64\vc14\bin\TKernel.dll'))) {
  New-Item -ItemType Directory -Force $cache | Out-Null
  $archive = Join-Path $cache "occt-$Tag.tar.gz"
  if (-not (Test-Path $archive)) { Invoke-WebRequest "https://github.com/Open-Cascade-SAS/OCCT/archive/refs/tags/$Tag.tar.gz" -OutFile $archive }
  # The archive's one top folder (GitHub names it after the repository and the tag, without the tag's V).
  $top = ((tar -tzf $archive | Select-Object -First 1) -split '/')[0]
  $source = Join-Path $cache $top
  if (-not (Test-Path (Join-Path $source 'CMakeLists.txt'))) {
    tar -xzf $archive -C $cache
    if (-not (Test-Path (Join-Path $source 'CMakeLists.txt'))) { throw "The archive did not hold OCCT's source in $top" }
  }
  $build = Join-Path $cache "build-$Version"
  $off = 'BUILD_MODULE_Draw', 'BUILD_DOC_Overview', 'USE_D3D', 'USE_DRACO', 'USE_EIGEN', 'USE_FFMPEG', 'USE_FREEIMAGE', 'USE_FREETYPE', 'USE_GLES2', 'USE_OPENGL', 'USE_OPENVR', 'USE_RAPIDJSON', 'USE_TBB', 'USE_TCL', 'USE_TK', 'USE_VTK'
  $options = @('-G', 'Ninja', '-S', $source, '-B', $build, '-DCMAKE_BUILD_TYPE=Release', '-DBUILD_LIBRARY_TYPE=Shared', '-DCMAKE_POLICY_VERSION_MINIMUM=3.5', "-DINSTALL_DIR=$install") + ($off | ForEach-Object { "-D$_=OFF" })
  cmake @options
  if ($LASTEXITCODE -ne 0) { throw 'OCCT did not configure' }
  cmake --build $build --config Release
  if ($LASTEXITCODE -ne 0) { throw 'OCCT did not build' }
  cmake --install $build --config Release
  if ($LASTEXITCODE -ne 0) { throw 'OCCT did not install' }
  # Its licence, kept with the build (the source folder is not cached).
  foreach ($name in 'LICENSE_LGPL_21.txt', 'OCCT_LGPL_EXCEPTION.txt') { Copy-Item (Join-Path $source $name) (Join-Path $install $name) -Force }
}
$bin = Join-Path $install 'win64\vc14\bin'
if (-not (Test-Path (Join-Path $bin 'TKernel.dll'))) { throw "OCCT's libraries are not in $bin" }

# The shim, against that install.
$shimBuild = Join-Path $root 'target\occt-shim'
cmake -G Ninja -S (Join-Path $root 'crates\mobius-occt\shim') -B $shimBuild -DCMAKE_BUILD_TYPE=Release "-DOCCT_INCLUDE_DIR=$(Join-Path $install 'inc')" "-DOCCT_LIBRARY_DIR=$(Join-Path $install 'win64\vc14\lib')"
if ($LASTEXITCODE -ne 0) { throw 'The shim did not configure' }
cmake --build $shimBuild --config Release
if ($LASTEXITCODE -ne 0) { throw 'The shim did not build' }
$shim = Join-Path $shimBuild 'mobius_occt.dll'
if (-not (Test-Path $shim)) { throw "No mobius_occt.dll in $shimBuild" }

# What ships: the shim and every OCCT library it reaches, found by following each one's imports.
if (Test-Path $out) { Remove-Item -Recurse -Force $out }
New-Item -ItemType Directory -Force $out | Out-Null
Copy-Item $shim $out
$todo = [System.Collections.Generic.Queue[string]]::new()
$todo.Enqueue($shim)
$seen = @{}
while ($todo.Count -gt 0) {
  $file = $todo.Dequeue()
  foreach ($line in (dumpbin /nologo /dependents $file)) {
    $name = $line.Trim()
    if ($name -notmatch '^TK\w+\.dll$' -or $seen.ContainsKey($name)) { continue }
    $seen[$name] = $true
    $path = Join-Path $bin $name
    if (-not (Test-Path $path)) { throw "$name is needed but not built" }
    Copy-Item $path $out
    $todo.Enqueue($path)
  }
}
foreach ($name in 'LICENSE_LGPL_21.txt', 'OCCT_LGPL_EXCEPTION.txt') { Copy-Item (Join-Path $install $name) $out }
@"
Open CASCADE Technology $Version

The OCCT libraries in this folder (TK*.dll) are Open CASCADE Technology, (c) Open CASCADE SAS, used under the GNU
Lesser General Public License version 2.1 with the Open CASCADE exception (LICENSE_LGPL_21.txt and
OCCT_LGPL_EXCEPTION.txt here). They are unchanged, built as shared libraries, Release, with
scripts/build-occt.ps1 in Mobius's repository.

The exact source they were built from:
  https://github.com/Open-Cascade-SAS/OCCT/releases/tag/$Tag
  https://github.com/Open-Cascade-SAS/OCCT/archive/refs/tags/$Tag.tar.gz

Mobius loads them through mobius_occt.dll (its own code, MIT, source in crates/mobius-occt/shim at
https://github.com/BevActual/mobius). You may replace these libraries with your own build of the same version.
"@ | Set-Content -Encoding utf8 (Join-Path $out 'NOTICE-OCCT.txt')
$dlls = @(Get-ChildItem $out -Filter '*.dll')
$mb = [math]::Round(($dlls | Measure-Object Length -Sum).Sum / 1MB)
Write-Host "› OCCT for the installer: $($dlls.Count) libraries, $mb MB: $(($dlls | ForEach-Object Name) -join ', ')"
