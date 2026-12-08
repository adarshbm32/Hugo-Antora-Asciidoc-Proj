@echo off
setlocal
pushd "%~dp0"
python -c "import sys; sys.exit(sys.version_info < (3, 11))" >nul 2>&1
if errorlevel 1 goto prerequisites
if not exist ".tools\hugo.exe" (
  where hugo.exe >nul 2>&1
  if errorlevel 1 goto setup
  call asciidoctor --version >nul 2>&1
  if errorlevel 1 goto setup
)
if exist ".tools\hugo.exe" if not exist ".tools\asciidoctor.bat" goto setup
goto menu

:setup
where ruby.exe >nul 2>&1
if errorlevel 1 goto prerequisites
powershell.exe -NoProfile -File "tools\setup.ps1"
if errorlevel 1 goto failed

:menu
python -B -m tools.launcher
if errorlevel 1 goto failed
popd
exit /b 0

:prerequisites
echo First install Ruby and Python 3.11 or later. See README.md.
echo In the Python installer, select the option to add Python to PATH.
goto failed

:failed
echo See README.md and MANUAL.md for setup help.
pause
popd
exit /b 1

