# One baseline: serve a model on Lamplight, run the goal jobs, stop the server. Meant to run as an npc queue job.
#   powershell -NoProfile -ExecutionPolicy Bypass -File run-baseline.ps1 -Server <llama-server.exe> -Model <gguf> -Label <name>
#     [-Mmproj <gguf>] [-ServerArgs "<flags>"] [-Split final] [-Rounds 3] [-Effort off] [-Port 8093] [-Only kinds-or-ids]
param([Parameter(Mandatory)]$Server, [Parameter(Mandatory)]$Model, [Parameter(Mandatory)]$Label, $Mmproj = '',
      $ServerArgs = '-c 32768 -ngl 99 --n-cpu-moe 28 -fa on --jinja -np 1', $Split = 'final', $Rounds = 3, $Effort = 'off', $Port = 8093, $Only = '')
$ErrorActionPreference = 'Stop'
$K = $PSScriptRoot; $out = Join-Path $K "results\$Label"; New-Item -ItemType Directory -Force $out | Out-Null
$log = Join-Path $out 'server.log'
$args = "-m `"$Model`" --port $Port --host 127.0.0.1 $ServerArgs"
if ($Mmproj) { $args += " --mmproj `"$Mmproj`"" }
"$(Get-Date -Format s) server: $Server $args" | Add-Content (Join-Path $out 'run.log')
$p = Start-Process -FilePath $Server -ArgumentList $args -RedirectStandardError $log -RedirectStandardOutput "$log.out" -PassThru -WindowStyle Hidden
try {
  $ok = $false
  for ($i = 0; $i -lt 240; $i++) {
    Start-Sleep 5
    if ($p.HasExited) { throw "server exited early, see $log" }
    try { if ((Invoke-WebRequest "http://127.0.0.1:$Port/health" -UseBasicParsing -TimeoutSec 5).StatusCode -eq 200) { $ok = $true; break } } catch {}
    if ($env:NPC_QUEUE_HEARTBEAT) { (Get-Item $env:NPC_QUEUE_HEARTBEAT -ErrorAction SilentlyContinue) | ForEach-Object { $_.LastWriteTime = Get-Date } }
  }
  if (-not $ok) { throw 'server not healthy after 20 minutes' }
  $py = (Get-Content "$K\toolchain.json" | ConvertFrom-Json).python
  $a = @("$K\goal_jobs.py", 'run', '--url', "http://127.0.0.1:$Port", '--jobs', "$K\jobs.jsonl", '--split', $Split, '--rounds', $Rounds,
         '--label', $Label, '--out', $out, '--effort', $Effort, '--model-file', $Model, '--server-note', $ServerArgs)
  if ($Only) { $a += @('--only', $Only) }
  & $py @a 2>&1 | Tee-Object -Append (Join-Path $out 'run.log')
  if ($LASTEXITCODE) { throw "goal_jobs exited $LASTEXITCODE" }
} finally {
  if (-not $p.HasExited) { & taskkill /PID $p.Id /T /F | Out-Null }
}
