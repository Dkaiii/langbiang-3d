@echo off
setlocal
set "openflag="
cd /d "%~dp0"
set "framework=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\selected-framework"
if exist "%framework%" set /p runtime=<"%framework%"
if defined runtime if exist "%runtime%\dependencies\node\bin\node.exe" set "PATH=%runtime%\dependencies\node\bin;%PATH%"
set "PATH=%CD%\.tools;%PATH%"
if exist "dist\index.html" if /i "%~1"=="preview" if "%~2"=="" goto preview
if exist "dist\index.html" if "%~1"=="" if not exist "node_modules\.bin\vite.cmd" goto openpreview
set "npmcmd=npm.cmd"
if exist ".tools\npm\bin\npm-cli.js" set "npmcmd=node .tools\npm\bin\npm-cli.js"
if not exist "node_modules\.bin\vite.cmd" (
  call %npmcmd% ci
  if errorlevel 1 exit /b 1
)
if "%~1"=="" (call %npmcmd% run dev -- --open) else (call %npmcmd% run %*)
exit /b %errorlevel%

:openpreview
set "openflag=--open"
:preview
where.exe node.exe >nul 2>nul
if errorlevel 1 (
  echo Langbiang 3D - Node.js 24 / Python 3 - README.md
  pause
  exit /b 1
)
node scripts\preview.mjs %openflag%
exit /b %errorlevel%
