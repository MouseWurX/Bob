# WickBook step 0 on npc (Dec 4 2026): our own code (learned int8 books, row-tile widths) on the 4B Heretic, at WQH2-XXS's
# exact bytes, measured by Lamplight's KLD next to WICK-2 and stock IQ2_XXS (same base.kld as the I-vs-K run). Measure only.
#   powershell -ExecutionPolicy Bypass -File run.ps1 -Bin <Lamplight bin folder> [-Ik <wick-ik folder>] [-Chunks 192]
# Uses what the I-vs-K run left in -Ik: hf\ (BF16 weights), Qwen3.5-4B-heretic-BF16.gguf, kit\out\base-wiki.kld,
# kit\out\base-tools.kld, kit\out\wiki-test.txt. Calibration text + WickTrim spans come with this kit (the rental's).
# Steps (each resumable, rerun the same command): python venv -> masked Hessians (layers in groups, one process each)
# -> compact -> ladder -> plans S2/U2/T/R -> for each: write, frame (embed q4_K, head q6_K, rest q8_0), KLD wiki + tools.
# Cleans up: stops every process it started on exit or failure, deletes each arm's 8 GB files once measured.
# Card safety: refuses to start unless the card has been quiet (no other compute process, under 10% busy) for 3 minutes.
param([Parameter(Mandatory)][string]$Bin, [string]$Ik = "C:\Unreal Projects\Bob\tests\wick-ik", [int]$Chunks = 192,
      [int]$Ctx = 2048, [int]$Group = 2, [string]$Arms = "S2,U2,T,R", [string]$Out = "$PSScriptRoot\out")
$ErrorActionPreference = "Stop"
$here = $PSScriptRoot
New-Item -ItemType Directory -Force -Path $Out | Out-Null
$log = "$Out\steps.log"
function Say($m) { $l = "$(Get-Date -Format 'HH:mm:ss') $m"; Write-Host $l; Add-Content -Path $log -Value $l }
$started = @()
function Run($exe, [string[]]$a, $outFile) {
  $a = @($a | ForEach-Object { if ($_ -match '\s' -and $_ -notmatch '^".*"$') { '"' + $_ + '"' } else { $_ } })  # PS 5.1 does not quote args with spaces
  $p = Start-Process -FilePath $exe -ArgumentList $a -NoNewWindow -PassThru -RedirectStandardOutput $outFile -RedirectStandardError "$outFile.err"
  $null = $p.Handle  # keep the handle so ExitCode is readable after exit (PS 5.1)
  $script:started += $p.Id
  $p.WaitForExit()
  return $p.ExitCode
}
function MustRun($exe, [string[]]$a, $outFile) { $c = Run $exe $a $outFile; if ($c -ne 0) { throw "$(Split-Path $exe -Leaf) failed (exit $c); see $outFile.err" } }
function Cleanup { foreach ($id in $script:started) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue } }
function CardBusy {
  # Windows lists desktop apps as compute users, so only how busy the card is counts, plus other llama tools
  $util = [int](& nvidia-smi --query-gpu=utilization.gpu --format=csv,noheader,nounits | Select-Object -First 1)
  $llama = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -match '^llama-' }
  return ($util -ge 10 -or $llama)
}

try {
  foreach ($t in "llama-quantize", "llama-perplexity") { if (-not (Test-Path "$Bin\$t.exe")) { throw "no $t.exe in $Bin" } }
  $bf16 = "$Ik\Qwen3.5-4B-heretic-BF16.gguf"; $hf = "$Ik\hf"; $ko = "$Ik\kit\out"
  foreach ($f in $bf16, "$hf\model.safetensors", "$ko\base-wiki.kld", "$ko\base-tools.kld", "$here\calib.txt", "$here\calib.spans.json") {
    if (-not (Test-Path $f)) { throw "missing $f" }
  }
  $free = [math]::Floor((Get-PSDrive ($Out.Substring(0, 1))).Free / 1GB)
  if ($free -lt 40) { throw "only $free GB free on $($Out.Substring(0, 1)): (needs ~40: Hessians ~15, one arm at a time ~17)" }

  Say "waiting for 3 quiet minutes on the card"
  $quiet = 0
  for ($i = 0; $i -lt 360 -and $quiet -lt 18; $i++) { if (CardBusy) { $quiet = 0 } else { $quiet++ }; Start-Sleep 10 }
  if ($quiet -lt 18) { throw "the card stayed busy for an hour; nothing started" }

  # python: a venv of our own, so nothing else on npc changes
  $py = "$here\.venv\Scripts\python.exe"
  if (-not (Test-Path $py)) {
    $base = $null
    foreach ($cs in "py -3.12", "py -3.11", "py -3", "python") {
      $c = @($cs -split " ")
      try { $v = & $c[0] @($c | Select-Object -Skip 1) -c "import sys; print(sys.version_info[:2] >= (3, 10))" 2>$null; if ($v -eq "True") { $base = $c; break } } catch {}
    }
    if (-not $base) {
      Say "no Python 3.10+: installing Python 3.12 (winget, this user only)"
      & winget install -e --id Python.Python.3.12 --scope user --silent --accept-package-agreements --accept-source-agreements | Out-Null
      $base = @("py", "-3.12")
    }
    Say "python venv ($($base -join ' '))"
    & $base[0] @($base | Select-Object -Skip 1) -m venv "$here\.venv"
    MustRun $py @("-m", "pip", "install", "-q", "torch", "--index-url", "https://download.pytorch.org/whl/cu128") "$Out\pip-torch.log"
    MustRun $py @("-m", "pip", "install", "-q", "transformers==5.24.1", "accelerate", "safetensors", "sentencepiece", "protobuf", "numpy", "gguf", "jinja2>=3.1.6") "$Out\pip.log"
  }
  MustRun $py @("-c", "import torch; assert torch.cuda.is_available(), 'no CUDA in torch'; print(torch.cuda.get_device_name(0))") "$Out\torch-check.log"
  Say ("torch on " + (Get-Content "$Out\torch-check.log" -Raw).Trim())

  # masked Hessians (H_out on the brain's own words only, as WICK-2), layers in groups, each its own process
  $tp = if (Test-Path "$here\hess_hf.py") { $here } else { Split-Path $here -Parent }; $hess = "$Out\hess-masked"; New-Item -ItemType Directory -Force -Path $hess | Out-Null
  $coded = "attn_(q|k|v|qkv|output|gate)|ssm_out|ffn_(gate|up|down)"
  $nl = 32
  for ($g = 0; $g -lt $nl; $g += $Group) {
    $layers = @($g..([math]::Min($g + $Group, $nl) - 1))
    $mk = "$hess\.done-$($layers -join '-')"
    if (Test-Path $mk) { continue }
    $ok = $false
    foreach ($try in @(@(($layers -join '|'), $Ctx, $Chunks), @("one", $Ctx, $Chunks), @("one", [int]($Ctx / 2), ($Chunks * 2)))) {
      $sets = if ($try[0] -eq "one") { $layers | ForEach-Object { "$_" } } else { @($try[0]) }
      $all = $true
      foreach ($set in $sets) {
        Say "Hessians: layers $set, $($try[2]) x $($try[1]) tokens"
        $c = Run $py @("$tp\hess_hf.py", "--model", $hf, "--text", "$here\calib.txt", "--spans", "$here\calib.spans.json", "--out", $hess,
          "--chunks", "$($try[2])", "--ctx", "$($try[1])", "--match-gguf", $bf16, "--only", "^blk\.($set)\.($coded)\.weight$") "$Out\hess-$g.log"
        if ($c -ne 0) {
          if (-not (Select-String -Path "$Out\hess-$g.log.err" -Pattern "OutOfMemory" -Quiet)) { throw "hess_hf failed (exit $c); see $Out\hess-$g.log.err" }
          Say "out of card memory; trying smaller"; $all = $false; break
        }
      }
      if ($all) { $ok = $true; break }
    }
    if (-not $ok) { throw "Hessians for layers $($layers -join ',') do not fit the card" }
    MustRun $py @("$here\wickbook_quant.py", "compact", "--hess", $hess) "$Out\compact.log"
    New-Item -ItemType File -Force -Path $mk | Out-Null
  }

  Say "ladder: every coded tensor at 1.5 to 4 bits (resumable)"
  MustRun $py @("$here\wickbook_quant.py", "ladder", "--weights", $bf16, "--hess", $hess, "--out", "$Out\work") "$Out\ladder.log"

  $res = "$Out\results.tsv"
  if (-not (Test-Path $res)) {
    "name`tbpw`twiki_kld`twiki_same_top`ttools_kld`ttools_same_top`tnote" | Set-Content $res -Encoding ascii
    foreach ($l in (Get-Content "$ko\results.tsv" | Select-Object -Skip 1)) {
      $f = $l -split "`t"
      if ($f[0] -in "STOCK-IQ2_XXS", "WICK-2", "HEAL-WICK-2") { "$($f[0])`t`t$($f[2])`t$($f[3])`t$($f[4])`t$($f[5])`tI-vs-K run" | Add-Content $res -Encoding ascii }
    }
  }
  $tt = "$Out\frame-types.txt"
  Set-Content -Path $tt -Encoding ascii -Value ('blk\.[0-9]+\.(' + $coded + ')\.weight=bf16')
  foreach ($arm in ($Arms -split ",")) {
    $name = "BOOK-$arm"
    if (Select-String -Path $res -Pattern "^$name`t" -Quiet) { continue }
    Say "plan $arm"; MustRun $py @("$here\wickbook_quant.py", "plan", "--out", "$Out\work", "--arm", $arm) "$Out\plan-$arm.log"
    $bpw = ([regex]::Match((Get-Content "$Out\plan-$arm.log" -Raw), '"bpw": ([\d.]+)')).Groups[1].Value
    $raw = "$Out\$name.bf16.gguf"; $f = "$Out\$name.gguf"
    if (-not (Test-Path $f)) {
      Say "write $arm"; MustRun $py @("$here\wickbook_quant.py", "write", "--weights", $bf16, "--hess", $hess, "--out", "$Out\work", "--arm", $arm, "--gguf", $raw) "$Out\write-$arm.log"
      Say "frame $arm"; MustRun "$Bin\llama-quantize.exe" @("--tensor-type-file", $tt, "--token-embedding-type", "q4_K", "--output-tensor-type", "q6_K", $raw, "$f.part", "Q8_0") "$Out\quant-$arm.log"
      Move-Item "$f.part" $f -Force; Remove-Item $raw -Force
    }
    $row = @($name, $bpw)
    foreach ($k in "wiki", "tools") {
      $kl = "$Out\kld-$k-$name.log"
      if (-not (Test-Path $kl) -or -not (Select-String -Path $kl -Pattern "Mean +KLD" -Quiet)) {
        Say "KLD $name on $k"; MustRun "$Bin\llama-perplexity.exe" @("-m", $f, "-c", "2048", "--chunks", "32", "-ngl", "99", "--kl-divergence-base", "$ko\base-$k.kld", "--kl-divergence") $kl
      }
      $t = Get-Content $kl -Raw
      $row += [regex]::Match($t, "Mean\s+KLD:\s+([\d.]+)").Groups[1].Value, [regex]::Match($t, "Same top p:\s+([\d.]+)").Groups[1].Value
    }
    $row += "fake-quant in BF16, same bytes as WQH2-XXS"
    ($row -join "`t") | Add-Content $res -Encoding ascii
    Say ($row -join "  ")
    Remove-Item $f -Force
  }
  Say "DONE: $res"
} catch {
  Say "FAILED: $_"
  exit 1
} finally {
  Cleanup
  Say "stopped every process this test started"
}
