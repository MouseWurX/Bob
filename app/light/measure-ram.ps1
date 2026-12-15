# Bob Light: how much memory Bob's window takes, Electron against Bob Light, on this Windows PC (made for the Legion Go).
# Run it while Bob (one of the two) is open and settled for a minute:
#   powershell -ExecutionPolicy Bypass -File measure-ram.ps1            (finds Bob.exe or bob-light.exe)
#   powershell -ExecutionPolicy Bypass -File measure-ram.ps1 -Samples 6 (six readings, 10 s apart, averaged)
# Counts each program's private memory (what Task Manager's "Memory" column shows) for the whole family: Bob.exe and
# every helper it started (GPU, page, network, audio), or bob-light.exe, its node.exe brain and its WebView2 helpers.
# The brain engine (llama-server) and other tools Bob starts are listed apart and left out of the window's total.
param([int]$Samples = 3, [int]$Every = 10)

$procs = Get-CimInstance Win32_Process
$byParent = @{}
foreach ($p in $procs) { $k = [int]$p.ParentProcessId; if (-not $byParent.ContainsKey($k)) { $byParent[$k] = @() }; $byParent[$k] += $p }
$root = $procs | Where-Object { $_.Name -in @('Bob.exe', 'bob-light.exe') } | Where-Object { ($procs | Where-Object ProcessId -eq $_.ParentProcessId).Name -notin @('Bob.exe', 'bob-light.exe') } | Select-Object -First 1
if (-not $root) { Write-Output 'Bob is not open (neither Bob.exe nor bob-light.exe).'; exit 1 }

$family = @()
$queue = @($root)
while ($queue.Count) {
  $p = $queue[0]; $queue = @($queue | Select-Object -Skip 1)
  $family += $p
  if ($byParent.ContainsKey([int]$p.ProcessId)) { $queue += $byParent[[int]$p.ProcessId] }
}
$engine = @('llama-server.exe', 'ollama.exe', 'python.exe', 'ffmpeg.exe', 'blender.exe', 'whisper-server.exe')
$kind = {
  param($p)
  if ($engine -contains $p.Name) { return 'tool: ' + $p.Name }
  $c = [string]$p.CommandLine
  if ($c -match '--type=([a-z-]+)') { $t = $Matches[1]; if ($c -match '--utility-sub-type=[a-z_.]*\.mojom\.([A-Za-z]+)') { $t += '/' + $Matches[1] }; return "$($p.Name) $t" }
  return "$($p.Name) main"
}

$sum = @{}
for ($i = 0; $i -lt $Samples; $i++) {
  foreach ($p in $family) {
    $proc = Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue
    if (-not $proc) { continue }
    $k = & $kind $p
    $sum[$k] = [double]($sum[$k]) + $proc.PrivateMemorySize64 / 1MB
  }
  if ($i -lt $Samples - 1) { Start-Sleep -Seconds $Every }
}
$window = 0; $tools = 0
Write-Output "Bob family from $($root.Name) (pid $($root.ProcessId)), average of $Samples readings:"
foreach ($k in ($sum.Keys | Sort-Object)) {
  $mb = [math]::Round($sum[$k] / $Samples)
  if ($k -like 'tool:*') { $tools += $mb } else { $window += $mb }
  Write-Output ('  {0,-48} {1,6} MB' -f $k, $mb)
}
Write-Output ('  {0,-48} {1,6} MB' -f 'BOB WITHOUT TOOLS (window + brain)', $window)
Write-Output ('  {0,-48} {1,6} MB' -f 'tools Bob started (left out above)', $tools)
