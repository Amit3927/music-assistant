@echo off
rem One-time setup for Music Assistant on Windows.
cd /d "%~dp0"
where py >nul 2>nul
if errorlevel 1 (
  echo The Python launcher "py" was not found.
  echo Install Python 3.12 from https://www.python.org/downloads/ and tick "Add python.exe to PATH", then run this again.
  pause
  exit /b 1
)
if not exist .venv\Scripts\python.exe (
  py -3.12 -m venv .venv 2>nul || py -3 -m venv .venv
)
.venv\Scripts\python -m pip install --upgrade pip
.venv\Scripts\python -m pip install -r requirements.txt
if errorlevel 1 (
  echo Installing the core packages failed. See the messages above.
  pause
  exit /b 1
)
echo.
set /p STEMS=Also install stem separation (Demucs, about 300 MB download)? [y/N] 
if /i "%STEMS%"=="y" .venv\Scripts\python -m pip install -r requirements-stems.txt
echo.
echo Setup finished. Double-click run_windows.bat to start.
pause
