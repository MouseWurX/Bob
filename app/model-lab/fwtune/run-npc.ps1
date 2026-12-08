# Forward tune, first proof on npc (Dec 8 2026). Queue job only; see ../specs/fwtune.md "First proof".
# Probe on the processor (-ngl 0), drift and speed on the card. Both arms (POST, PRE) on the 4B Heretic stock IQ2_XXS.
#   powershell -NoProfile -ExecutionPolicy Bypass -File run-npc.ps1 -Ik <4B test folder> -Src <Lamplight checkout> [-Bin <Lamplight bin>]
# -Ik: the 4B I-vs-K test folder (BF16 gguf, kit\calib*.txt, kit\out\ with STOCK-IQ2_XXS, imatrix, base-*.kld)
# -Src: the Lamplight checkout the bins were built from (its gguf-py is used)
param([Parameter(Mandatory)][string]$Ik,
      [Parameter(Mandatory)][string]$Src,
      [string]$Bin = "",
      [string]$Python = "",  # a Python 3.10+ to make the venv from, when py / python are not on PATH
      [string]$Work = "",
      [string]$Squeezed = "",  # start from this file (default: the stock IQ2_XXS); e.g. an earlier run's -FT file, to tune further
      [string]$Tag = "STOCK-IQ2_XXS",
      [int]$Pre = 1,
      [string]$More = "",       # extra lab_fwtune.py arguments, e.g. "--rounds 8 --clamp-lo 0.7 --clamp-hi 1.4"
      [string]$Calib = "",      # probe text (default: the 4B kit's calib.txt)
      [string]$Check = "",      # held-out text for the keep rule (default: calib-test.txt with its saved odds)
      [string]$Topics = "",     # name=text,... drift per kind of work at the end
      [string]$Compare = "")    # files separated by ";": the first that exists is measured beside the result
$ErrorActionPreference = "Stop"
$here = $PSScriptRoot
if (-not $here) { $here = (Get-Location).Path }  # PS 5.1 under cmd: $PSScriptRoot can be empty in param defaults
if (-not $Bin) { $Bin = "$Src\build\bin" }
if (-not $Work) { $Work = "$here\work" }
New-Item -ItemType Directory -Force -Path $Work | Out-Null
function Say($m) { $l = "$(Get-Date -Format 'HH:mm:ss') $m"; Write-Host $l; Add-Content -Path "$Work\steps.log" -Value $l }
try {
  $ErrorActionPreference = "Continue"  # PS 5.1: a native stderr line under Stop would end the run
  if ($Python) {
    # a given Python is used as it is, when it already has numpy and yaml (a conda base usually does)
    $py = $Python
    $chk = & $py -c "import sys, numpy, yaml; print(sys.version_info >= (3, 10))" 2>&1
    Say "python $py`: $chk"
    if ("$chk" -notmatch "True") { $py = "" }
  } else { $py = "" }
  if (-not $py) {
    $py = "$here\.venv\Scripts\python.exe"
    if (-not (Test-Path $py)) {
      $base = $null
      foreach ($cs in @($Python, "py -3.12", "py -3.11", "py -3", "python")) {
        if (-not $cs) { continue }
        if ($cs -eq $Python) { $p = [string[]]@($cs) } else { $p = [string[]]$cs.Split(" ") }  # a path with spaces stays whole
        $v = & $p[0] @($p | Select-Object -Skip 1) -c "import sys; print(sys.version_info >= (3, 10))" 2>&1
        Say "python candidate $cs`: $v"
        if ("$v" -match "True") { $base = $p; break }
      }
      if (-not $base) { throw "no Python 3.10+ on this PC" }
      Say "python venv ($($base -join ' '))"
      & $base[0] @($base | Select-Object -Skip 1) -m venv "$here\.venv" 2>&1 | Out-File "$Work\venv.log"
      & $py -m pip install -q numpy pyyaml 2>&1 | Out-File "$Work\pip.log"
      if ($LASTEXITCODE -ne 0) { throw "pip failed; see $Work\pip.log" }
    }
  }
  $o = "$Ik\kit\out"
  if (-not $Squeezed) { $Squeezed = "$o\STOCK-IQ2_XXS.gguf" }
  if (-not (Test-Path $Squeezed)) { throw "no squeezed file at $Squeezed" }
  $extra = @(); if ($More) { $extra = $More.Split(" ", [StringSplitOptions]::RemoveEmptyEntries) }
  if (-not $Calib) { $Calib = "$Ik\kit\calib.txt" }
  if ($Check) { $extra += @("--check", $Check) } else { $extra += @("--check", "$Ik\kit\calib-test.txt", "--check-base", "$o\base-tools.kld") }
  if ($Topics) { $extra += @("--topics", $Topics) }
  foreach ($c in $Compare.Split(";")) { if ($c -and (Test-Path $c)) { $extra += @("--compare", $c); break } }
  Say "forward tune on $Squeezed (PRE $Pre) $More"
  & $py -I "$here\lab_fwtune.py" --bin $Bin --gguf-py "$Src\gguf-py" `
      --full "$Ik\Qwen3.5-4B-heretic-BF16.gguf" --squeezed $Squeezed `
      --calib $Calib --wiki "$o\wiki-test.txt" --wiki-base "$o\base-wiki.kld" `
      --pre $Pre --imatrix "$o\imatrix.gguf" --types-file "$o\types-STOCK-IQ2_XXS.txt" --qtype IQ2_XXS `
      --work $Work --out "$Work\$Tag-FT.gguf" --report "$Work\report.json" @extra 2>&1 | Tee-Object -FilePath "$Work\run.log" -Append
  $rc = $LASTEXITCODE; $ErrorActionPreference = "Stop"
  if ($rc -ne 0) { throw "lab_fwtune.py failed (exit $rc); see $Work\run.log" }
  Say "DONE: $Work\report.json"
} catch {
  Say "FAILED: $_"
  exit 1
}
# cleanup: lab_fwtune.py stops every engine process it started; the npc queue kills the job's whole process tree after
