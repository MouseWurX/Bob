# Goal jobs kit setup on Windows (npc). Installs tools INTO THIS FOLDER only (nothing system-wide, no PATH changes):
#   pylib\  PyYAML + yara-python     tools\jdk  Temurin JDK 21 (zip)     tools\cargo, tools\rustup  Rust (minimal, MSVC)
#   node_modules\jsdom                then writes toolchain.json. Safe to run again; skips what is there.
param([Parameter(Mandatory)]$LeanTrial)  # folder of the Lean trial (checkers.py, sandbox.py, lean-check)
$ErrorActionPreference = 'Stop'
$K = $PSScriptRoot; $T = Join-Path $K 'tools'; New-Item -ItemType Directory -Force $T | Out-Null
$py = (Get-Command python).Source
if (-not (Test-Path "$K\pylib\yaml")) { & $py -m pip install --quiet --target "$K\pylib" pyyaml yara-python }
if (-not (Test-Path "$T\jdk\bin\javac.exe")) {
  $z = "$T\jdk.zip"
  Invoke-WebRequest 'https://api.adoptium.net/v3/binary/latest/21/ga/windows/x64/jdk/hotspot/normal/eclipse' -OutFile $z
  Expand-Archive $z "$T\jdk-x" -Force; Remove-Item $z
  Move-Item (Get-ChildItem "$T\jdk-x" -Directory | Select-Object -First 1).FullName "$T\jdk"; Remove-Item "$T\jdk-x" -Recurse -Force
}
$env:CARGO_HOME = "$T\cargo"; $env:RUSTUP_HOME = "$T\rustup"
if (-not (Test-Path "$T\cargo\bin\rustc.exe")) {
  $ri = "$T\rustup-init.exe"
  Invoke-WebRequest 'https://static.rust-lang.org/rustup/dist/x86_64-pc-windows-msvc/rustup-init.exe' -OutFile $ri
  & $ri -y --no-modify-path --profile minimal --default-toolchain stable --default-host x86_64-pc-windows-msvc | Out-Null
  Remove-Item $ri
}
if (-not (Test-Path "$K\node_modules\jsdom")) { Push-Location $K; npm install --silent --no-audit --no-fund jsdom@26 | Out-Null; Pop-Location }
$vc = @('C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat',
        'C:\Program Files (x86)\Microsoft Visual Studio\2019\BuildTools\VC\Auxiliary\Build\vcvars64.bat') | Where-Object { Test-Path $_ } | Select-Object -First 1
$bash = @('C:\Program Files\Git\bin\bash.exe', 'C:\Program Files\Git\usr\bin\bash.exe') | Where-Object { Test-Path $_ } | Select-Object -First 1
$lt = $LeanTrial
$tc = [ordered]@{ python = $py; node = (Get-Command node).Source; nvcc = (Get-Command nvcc).Source; cuda_arch = 'native'
  vcvars64 = $vc; bash = $bash; jdk_bin = "$T\jdk\bin"; rustc = "$T\cargo\bin\rustc.exe"; cargo_home = "$T\cargo"; rustup_home = "$T\rustup"
  jsdom_dir = "$K\node_modules"; lean_trial_dir = $lt; lean_project = "$lt\lean-check" }
$tc | ConvertTo-Json | Set-Content -Encoding utf8 "$K\toolchain.json"
Get-Content "$K\toolchain.json"
