# WickBook step 0 on npc (Dec 4 2026): our own code (learned int8 books, row-tile widths) on the 4B Heretic, at WQH2-XXS's
# exact bytes, measured by Lamplight's KLD next to WICK-2 and stock IQ2_XXS (same base.kld as the I-vs-K run). Measure only.
#   powershell -ExecutionPolicy Bypass -File run.ps1 -Bin <Lamplight bin folder> [-Ik <wick-ik folder>] [-Chunks 192]
# Uses what the I-vs-K run left in -Ik: hf\ (BF16 weights), Qwen3.5-4B-heretic-BF16.gguf, kit\out\base-wiki.kld,
# kit\out\base-tools.kld, kit\out\imatrix.gguf, kit\out\STOCK-IQ2_XXS.gguf; and -Wick: WICK-2.gguf (HEAL-WICK-2.gguf).
# Calibration text + WickTrim spans come with this kit (the rental's).
# Steps (each resumable, rerun the same command): python venv -> masked Hessians (layers in groups, one process each)
# -> compact (whole H_out kept) -> ladder (152 tensors or it stops) -> the controls measured again with this -Bin ->
# plans S2/U2/T/R -> for each: write, frame (every tensor outside the coded set at WICK-2's own type), KLD wiki + tools
# -> the best arm against WICK-2 chunk by chunk, and coded again with -Seeds more seeds -> verdict.txt.
# 6 Dec 2026: the outside review's fixes (frame = WICK-2's own types, two-sided gate, paired chunks, seed repeat, true
# drift, same bytes in every arm, coded-count check, controls in the same run, size column, rotation made once).
# Cleans up: stops every process it started on exit or failure, deletes each arm's 8 GB files once measured.
# Card safety: refuses to start unless the card has been quiet (no other compute process, under 10% busy) for 3 minutes.
param([Parameter(Mandatory)][string]$Bin, [string]$Ik = "C:\Unreal Projects\Bob\tests\wick-ik", [int]$Chunks = 192,
      [string]$Wick = "C:\Unreal Projects\Bob\tests\wick-compare\models", [int]$Seeds = 2, [int]$Expect = 152,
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
  foreach ($f in $bf16, "$hf\model.safetensors", "$ko\base-wiki.kld", "$ko\base-tools.kld", "$ko\imatrix.gguf", "$ko\STOCK-IQ2_XXS.gguf", "$Wick\WICK-2.gguf", "$here\calib.txt", "$here\calib.spans.json") {
    if (-not (Test-Path $f)) { throw "missing $f" }
  }
  $free = [math]::Floor((Get-PSDrive ($Out.Substring(0, 1))).Free / 1GB)
  if ($free -lt 60) { throw "only $free GB free on $($Out.Substring(0, 1)): (needs ~60: Hessians with the whole H_out ~38, one arm at a time ~17)" }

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
    MustRun $py @("$here\wickbook_quant.py", "compact", "--hess", $hess, "--keep-full") "$Out\compact.log"
    New-Item -ItemType File -Force -Path $mk | Out-Null
  }

  Say "ladder: every coded tensor at 1.5 to 4 bits (resumable)"
  MustRun $py @("$here\wickbook_quant.py", "ladder", "--weights", $bf16, "--hess", $hess, "--out", "$Out\work", "--expect", "$Expect") "$Out\ladder.log"

  # the frame: every tensor outside the coded set at WICK-2's own type (not a blanket Q8_0), the coded set bf16
  $tt = "$Out\frame-types.txt"
  $cre = '^blk\.\d+\.(' + $coded + ')\.weight$'
  MustRun $py @("$here\wickbook_quant.py", "frame-types", "--like", "$Wick\WICK-2.gguf", "--match", $cre, "--expect", "$Expect", "--out", $tt) "$Out\frame-types.log"
  Say (Get-Content "$Out\frame-types.log" -Raw).Trim()

  $res = "$Out\results.tsv"
  if (-not (Test-Path $res)) { "name`tsize_bytes`tbpw`twiki_kld`twiki_same_top`ttools_kld`ttools_same_top`ttrue_over_est`tnote" | Set-Content $res -Encoding ascii }
  function Kld($name, $file) {  # KLD on both texts with this -Bin; logs kept for the paired test
    $row = @()
    foreach ($k in "wiki", "tools") {
      $kl = "$Out\kld-$k-$name.log"
      if (-not (Test-Path $kl) -or -not (Select-String -Path $kl -Pattern "Mean +KLD" -Quiet)) {
        Say "KLD $name on $k"; MustRun "$Bin\llama-perplexity.exe" @("-m", $file, "-c", "2048", "--chunks", "32", "-ngl", "99", "--kl-divergence-base", "$ko\base-$k.kld", "--kl-divergence") $kl
      }
      $t = Get-Content $kl -Raw
      $row += [regex]::Match($t, "Mean\s+KLD:\s+([\d.]+)").Groups[1].Value, [regex]::Match($t, "Same top p:\s+([\d.]+)").Groups[1].Value
    }
    return $row
  }
  function Has($name) { return (Select-String -Path $res -Pattern "^$name`t" -Quiet) }
  # the controls, measured again in this run with this engine (not copied from the I-vs-K table)
  $controls = [ordered]@{ "STOCK-IQ2_XXS" = "$ko\STOCK-IQ2_XXS.gguf"; "WICK-2" = "$Wick\WICK-2.gguf"; "HEAL-WICK-2" = "$Wick\HEAL-WICK-2.gguf" }
  foreach ($n in $controls.Keys) {
    if ((Has $n) -or -not (Test-Path $controls[$n])) { continue }
    $k = Kld $n $controls[$n]
    (@($n, (Get-Item $controls[$n]).Length, "") + $k + @("", "control, this run") -join "`t") | Add-Content $res -Encoding ascii
  }

  function Arm($arm, $seed) {
    $name = "BOOK-$arm" + $(if ($seed) { "-seed$seed" } else { "" })
    if (Has $name) { return }
    if (-not $seed) { Say "plan $arm"; MustRun $py @("$here\wickbook_quant.py", "plan", "--out", "$Out\work", "--arm", $arm) "$Out\plan-$arm.log" }
    $bpw = ([regex]::Match((Get-Content "$Out\plan-$arm.log" -Raw), '"bpw": ([\d.]+)')).Groups[1].Value
    $raw = "$Out\$name.bf16.gguf"; $f = "$Out\$name.gguf"
    if (-not (Test-Path $f)) {
      Say "write $name"; MustRun $py @("$here\wickbook_quant.py", "write", "--weights", $bf16, "--hess", $hess, "--out", "$Out\work", "--arm", $arm, "--seed", "$seed", "--gguf", $raw) "$Out\write-$name.log"
      Say "frame $name (WICK-2's types outside the coded set)"
      MustRun "$Bin\llama-quantize.exe" @("--imatrix", "$ko\imatrix.gguf", "--tensor-type-file", $tt, $raw, "$f.part", "Q8_0") "$Out\quant-$name.log"
      Move-Item "$f.part" $f -Force; Remove-Item $raw -Force
    }
    MustRun $py @("$here\wickbook_quant.py", "frame-check", "--like", "$Wick\WICK-2.gguf", "--gguf", $f, "--match", $cre) "$Out\frame-check-$name.log"
    $ratio = ([regex]::Match((Get-Content "$Out\write-$name.log" -Raw), 'true drift / estimate = ([\d.]+)')).Groups[1].Value
    $k = Kld $name $f
    $row = @($name, (Get-Item $f).Length, $bpw) + $k + @($ratio, "fake quant in BF16 coded set, WICK-2's frame")
    ($row -join "`t") | Add-Content $res -Encoding ascii
    Say ($row -join "  ")
    Remove-Item $f -Force
  }
  foreach ($arm in ($Arms -split ",")) { Arm $arm 0 }

  # the best arm (lowest tools KLD, then wiki) against WICK-2 chunk by chunk, then coded again with other seeds
  $rows = Import-Csv $res -Delimiter "`t"
  $best = $rows | Where-Object { $_.name -match '^BOOK-[A-Z0-9]+$' } | Sort-Object { [double]$_.tools_kld }, { [double]$_.wiki_kld } | Select-Object -First 1
  if ($best) {
    $ba = $best.name -replace '^BOOK-', ''
    for ($sd = 1; $sd -le $Seeds; $sd++) { Arm $ba $sd }
    $v = "$Out\verdict.txt"
    "WickBook step 0 verdict ($(Get-Date -Format 'yyyy-MM-dd HH:mm')), best arm $($best.name)" | Set-Content $v -Encoding ascii
    foreach ($k in "wiki", "tools") {
      foreach ($vs in "WICK-2", "HEAL-WICK-2") {
        if (-not (Test-Path "$Out\kld-$k-$vs.log")) { continue }
        MustRun $py @("$here\wickbook_quant.py", "paired", "--a", "$Out\kld-$k-$($best.name).log", "--b", "$Out\kld-$k-$vs.log") "$Out\paired-$k-$vs.log"
        "$k, $($best.name) vs ${vs}: $((Get-Content "$Out\paired-$k-$vs.log" -Raw).Trim())" | Add-Content $v -Encoding ascii
      }
    }
    $rows = Import-Csv $res -Delimiter "`t"
    $w2 = $rows | Where-Object { $_.name -eq "WICK-2" } | Select-Object -First 1
    $seedRows = @($rows | Where-Object { $_.name -eq $best.name -or $_.name -like "$($best.name)-seed*" })
    $tk = @($seedRows | ForEach-Object { [double]$_.tools_kld }); $wk = @($seedRows | ForEach-Object { [double]$_.wiki_kld })
    "seeds ($($seedRows.Count)): wiki KLD $(($wk | Measure-Object -Minimum).Minimum) to $(($wk | Measure-Object -Maximum).Maximum), tools KLD $(($tk | Measure-Object -Minimum).Minimum) to $(($tk | Measure-Object -Maximum).Maximum)" | Add-Content $v -Encoding ascii
    if ($w2) {
      # two-sided gate against WICK-2 (unhealed, measured in this run): both texts at or below it on every seed. Passing
      # means "worth a kernel prototype and a heal test", not "the format wins": the shipping bar is HEAL-WICK-2
      $pass = (($wk | Measure-Object -Maximum).Maximum -le [double]$w2.wiki_kld) -and (($tk | Measure-Object -Maximum).Maximum -le [double]$w2.tools_kld)
      "gate (every seed: wiki <= $($w2.wiki_kld) and tools <= $($w2.tools_kld), WICK-2 this run): $(if ($pass) { 'PASS: worth a kernel prototype and a heal test' } else { 'NOT PASSED' })" | Add-Content $v -Encoding ascii
    }
    "The engine must turn each coded matmul's input by the tensor's own rotation (R^T x): this KLD is the best case; step 2 measures that cost." | Add-Content $v -Encoding ascii
    Get-Content $v | ForEach-Object { Say $_ }
  }
  Say "DONE: $res and $Out\verdict.txt"
} catch {
  Say "FAILED: $_"
  exit 1
} finally {
  Cleanup
  Say "stopped every process this test started"
}
