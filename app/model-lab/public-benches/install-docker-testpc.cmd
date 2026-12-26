@echo off
rem Benchmarks (Terminal-Bench / DeepSWE): installs WSL2 and Docker Desktop. Asks for admin (UAC) once.
rem Restart the PC after it finishes. Nothing else is changed; Docker Desktop does not start on sign-in.
net session >nul 2>&1 || (powershell -NoProfile -Command "Start-Process -Verb RunAs -FilePath '%~f0'" & exit /b)
echo Installing WSL2 (no Linux distribution)...
wsl --install --no-distribution
echo Installing Docker Desktop...
winget install --id Docker.DockerDesktop -e --accept-package-agreements --accept-source-agreements --silent
reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v "Docker Desktop" /f /t REG_SZ /d "" >nul 2>&1
reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v "Docker Desktop" /f >nul 2>&1
echo.
echo Done. Please restart the PC. Claude finishes the setup after that.
pause
