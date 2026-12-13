@echo off
rem Start Task Clock Team on http://localhost:8791/ and open it in an Edge app window.
rem Uses Node.js if installed, otherwise PowerShell. Also works from a NAS folder.
pushd "%~dp0.."
where node >nul 2>nul
if %errorlevel%==0 (
  start "Task Clock Team server" /min node tools\serve.js 8791
) else (
  start "Task Clock Team server" /min powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1" -Port 8791
)
timeout /t 2 >nul
start "" msedge --app=http://localhost:8791/ --window-size=560,900
