@echo off
setlocal
cd /d "%~dp0"
py -3.12 -c "import struct,sys; sys.exit(0 if struct.calcsize('P')*8==64 else 1)" >nul 2>&1
if errorlevel 1 (
  echo 64-bit Python 3.12 was not found. Install 64-bit Python 3.12 and enable the Python Launcher, then run this file again.
  pause
  exit /b 1
)
if not exist .venv py -3.12 -m venv .venv
call .venv\Scripts\activate.bat
python -m pip install --upgrade pip setuptools wheel
if errorlevel 1 goto failed
python -m pip install --only-binary=:all: -r requirements-windows.txt
if errorlevel 1 goto failed
if not exist .env copy .env.example .env >nul
echo.
echo Install complete. Edit .env, then start with: .venv\Scripts\python app.py
pause
exit /b 0
:failed
echo.
echo Install failed. Confirm 64-bit Python 3.12 is installed and retry.
echo If the same error appears, send the first ERROR lines and Python version.
pause
exit /b 1
