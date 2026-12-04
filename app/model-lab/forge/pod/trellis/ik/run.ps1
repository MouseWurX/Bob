# I-quant vs K-quant A/B on the 4B Heretic, home PC (Dec 3 2026; the owner's WickTrim format rule). Measure only.
#   powershell -ExecutionPolicy Bypass -File run.ps1 -Bin <folder with llama-quantize.exe etc> -Bf16 <Qwen3.5-4B-heretic BF16 .gguf> [-Wick <folder with WICK-2.gguf, HEAL-WICK-2.gguf>]
# Makes 6 files from the BF16 brain with one imatrix (Bob's tool work, calib.txt), then for every file: KLD vs BF16 on
# wikitext-2 test and on Bob's tool work (calib-test.txt), and llama-bench speed on the card. Writes results.tsv.
# Cleans up: every llama process it starts is stopped on exit or failure; leftovers are checked at start and end (it only
# stops its own; it refuses to start while another llama-quantize/imatrix/perplexity/bench runs).
param([Parameter(Mandatory)][string]$Bin, [Parameter(Mandatory)][string]$Bf16, [string]$Wick = "", [string]$Out = "")
$ErrorActionPreference = "Stop"
$here = $PSScriptRoot
# 3 Dec (home PC, PowerShell 5.1): $PSScriptRoot is empty in param defaults, so -Out defaults here
if (-not $Out) { $Out = Join-Path $here "out" }
New-Item -ItemType Directory -Force -Path $Out | Out-Null
$log = "$Out\steps.log"
function Say($m) { $l = "$(Get-Date -Format 'HH:mm:ss') $m"; Write-Host $l; Add-Content -Path $log -Value $l }
function Leftovers { Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -match '^llama-(quantize|imatrix|perplexity|bench)$' } }
$started = @()
function Run($exe, [string[]]$a, $outFile) {
  # PowerShell 5.1: arguments with spaces must be quoted, and the handle held, or ExitCode reads empty
  $q = $a | ForEach-Object { if ($_ -match '\s') { '"' + $_ + '"' } else { $_ } }
  $p = Start-Process -FilePath "$Bin\$exe.exe" -ArgumentList $q -NoNewWindow -PassThru -RedirectStandardOutput $outFile -RedirectStandardError "$outFile.err"
  $null = $p.Handle
  $script:started += $p.Id
  $p.WaitForExit()
  if ($p.ExitCode -ne 0) { throw "$exe failed (exit $($p.ExitCode)); see $outFile.err" }
}
function Cleanup { foreach ($id in $script:started) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue } }

try {
  $left = Leftovers
  if ($left) { throw "llama processes already running before the test (ids $($left.Id -join ', ')); stop them first" }
  foreach ($t in "llama-quantize", "llama-imatrix", "llama-perplexity", "llama-bench") { if (-not (Test-Path "$Bin\$t.exe")) { throw "no $t.exe in $Bin" } }
  if (-not (Test-Path $Bf16)) { throw "no BF16 brain at $Bf16" }

  # neutral KLD text: wikitext-2 test, the same text the rental measured
  $wiki = "$Out\wiki-test.txt"
  if (-not (Test-Path $wiki)) {
    Say "fetching wikitext-2 test"
    $z = "$Out\wikitext-2-raw-v1.zip"
    Invoke-WebRequest -Uri "https://huggingface.co/datasets/ggml-org/ci/resolve/main/wikitext-2-raw-v1.zip" -OutFile $z
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zz = [IO.Compression.ZipFile]::OpenRead($z)
    try { $e = $zz.Entries | Where-Object { $_.FullName -eq "wikitext-2-raw/wiki.test.raw" }; [IO.Compression.ZipFileExtensions]::ExtractToFile($e, $wiki, $true) } finally { $zz.Dispose() }
  }

  $im = "$Out\imatrix.gguf"
  if (-not (Test-Path $im)) { Say "imatrix on Bob's tool work (calib.txt)"; Run "llama-imatrix" @("-m", $Bf16, "-f", "$here\calib.txt", "-c", "2048", "-ngl", "99", "-o", $im) "$Out\imatrix.log" }

  # the MTP layer (blk.32) has no imatrix: q8_0 in every file, as on the rental
  $mtp = "$Out\mtp.txt"; Set-Content -Path $mtp -Value '^blk\.32\.=q8_0' -Encoding ascii
  $files = [ordered]@{}
  $make = [ordered]@{
    "STOCK-IQ2_XXS" = @("IQ2_XXS", "")
    "RULE2-K"       = @("IQ2_XXS", "types-RULE2-K.txt")
    "RULE2-I"       = @("IQ2_XXS", "types-RULE2-I.txt")
    "RULE35-K"      = @("IQ2_XXS", "types-RULE35-K.txt")
    "RULE35-I"      = @("IQ2_XXS", "types-RULE35-I.txt")
    "STOCK-Q3_K_M"  = @("Q3_K_M", "")
  }
  foreach ($n in $make.Keys) {
    $f = "$Out\$n.gguf"; $files[$n] = $f
    if (Test-Path $f) { continue }
    $tt = "$Out\types-$n.txt"
    Get-Content $mtp | Set-Content $tt -Encoding ascii
    if ($make[$n][1]) { Get-Content "$here\$($make[$n][1])" | Add-Content $tt -Encoding ascii }
    Say "making $n"
    Run "llama-quantize" @("--imatrix", $im, "--tensor-type-file", $tt, $Bf16, "$f.part", $make[$n][0]) "$Out\quant-$n.log"
    Move-Item "$f.part" $f -Force
  }
  if ($Wick) { foreach ($n in "WICK-2", "HEAL-WICK-2") { if (Test-Path "$Wick\$n.gguf") { $files[$n] = "$Wick\$n.gguf" } } }

  $res = "$Out\results.tsv"
  "name`tsize_bytes`twiki_kld`twiki_same_top`ttools_kld`ttools_same_top`tread_ts`twrite_ts" | Set-Content $res -Encoding ascii
  foreach ($txt in @(@("wiki", $wiki), @("tools", "$here\calib-test.txt"))) {
    $base = "$Out\base-$($txt[0]).kld"
    if (-not (Test-Path $base)) { Say "KLD reference: BF16 on $($txt[0])"; Run "llama-perplexity" @("-m", $Bf16, "-f", $txt[1], "-c", "2048", "--chunks", "32", "-ngl", "99", "--kl-divergence-base", $base) "$Out\base-$($txt[0]).log" }
  }
  foreach ($n in $files.Keys) {
    $row = @($n, (Get-Item $files[$n]).Length)
    foreach ($k in "wiki", "tools") {
      $kl = "$Out\kld-$k-$n.log"
      if (-not (Test-Path $kl) -or -not (Select-String -Path $kl -Pattern "Mean +KLD" -Quiet)) {
        Say "KLD $n on $k"; Run "llama-perplexity" @("-m", $files[$n], "-c", "2048", "--chunks", "32", "-ngl", "99", "--kl-divergence-base", "$Out\base-$k.kld", "--kl-divergence") $kl
      }
      $t = Get-Content $kl -Raw
      $m = [regex]::Match($t, "Mean\s+KLD:\s+([\d.]+)"); $s = [regex]::Match($t, "Same top p:\s+([\d.]+)")
      $row += $m.Groups[1].Value, $s.Groups[1].Value
    }
    $bc = "$Out\bench-$n.csv"
    if (-not (Test-Path $bc)) { Say "speed $n"; Run "llama-bench" @("-m", $files[$n], "-ngl", "99", "-fa", "1", "-p", "512", "-n", "128", "-r", "3", "-o", "csv") $bc }
    $b = Import-Csv $bc
    $row += ($b | Where-Object { [int]$_.n_prompt -gt 0 } | Select-Object -First 1).avg_ts, ($b | Where-Object { [int]$_.n_gen -gt 0 } | Select-Object -First 1).avg_ts
    ($row -join "`t") | Add-Content $res -Encoding ascii
    Say ($row -join "  ")
  }
  Say "DONE: $res"
} catch {
  Say "FAILED: $_"
  exit 1
} finally {
  Cleanup
  $mine = Leftovers | Where-Object { $script:started -contains $_.Id }
  if ($mine) { $mine | Stop-Process -Force -ErrorAction SilentlyContinue; Say "stopped this test's leftover llama processes: $($mine.Id -join ', ')" }
  $other = Leftovers | Where-Object { $script:started -notcontains $_.Id }
  if ($other) { Say "llama processes this test did not start are running (left alone): $($other.Id -join ', ')" } elseif (-not $mine) { Say "no leftover llama processes" }
}
