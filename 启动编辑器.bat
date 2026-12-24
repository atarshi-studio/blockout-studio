@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
set "MAP=%~f1"
if not defined MAP (
  if not exist "my-design.layout.txt" copy /-Y "examples\ice-station.layout.txt" "my-design.layout.txt" >nul
  set "MAP=my-design.layout.txt"
)
py -3 -B -c "import sys;sys.exit(sys.version_info < (3,9))" >nul 2>&1
if not errorlevel 1 (
  py -3 -B scripts\studio.py edit "%MAP%"
  goto :done
)
python -B -c "import sys;sys.exit(sys.version_info < (3,9))" >nul 2>&1
if not errorlevel 1 (
  python -B scripts\studio.py edit "%MAP%"
  goto :done
)
echo Editing needs Python 3.9+. For offline review open Blockout-Studio-Demo.html.
pause
exit /b 1
:done
if errorlevel 1 pause
