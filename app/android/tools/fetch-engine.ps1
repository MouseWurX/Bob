# Gets the phone brain's engine: Lamplight (Bob's own build of llama.cpp, github.com/MouseWurX/Lamplight) at the exact
# commit in lamplight.pin, into android\third_party\lamplight (Windows). Its llama.cpp folder is what the app builds.
# Run once before opening the android folder in Android Studio. Needs Git for Windows.
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$pin = (Get-Content lamplight.pin -Raw).Trim()
$dir = 'third_party\lamplight'
New-Item -ItemType Directory -Force $dir | Out-Null
Push-Location $dir
if (-not (Test-Path .git)) { git init -q }
git remote remove origin 2>$null
git remote add origin https://github.com/MouseWurX/Lamplight
# Only the one commit (the whole history is llama.cpp's, over a gigabyte). Three tries, a little apart.
foreach ($try in 1..3) {
  git fetch -q --depth 1 origin $pin
  if ($LASTEXITCODE -eq 0) { break }
  if ($try -eq 3) { Pop-Location; throw "Couldn't get Lamplight $pin from GitHub" }
  Write-Host "Lamplight didn't come down; trying again in $($try * 20) seconds"
  Start-Sleep -Seconds ($try * 20)
}
git checkout -q --force $pin
$head = (git rev-parse HEAD).Trim()
Pop-Location
if ($head -ne $pin) { throw "Got the wrong commit ($head)" }
if (-not (Test-Path "$dir\llama.cpp\CMakeLists.txt")) { throw "No llama.cpp folder in Lamplight $pin" }
Write-Host "Lamplight at $head"
