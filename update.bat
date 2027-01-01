@echo off
setlocal
cd /d "%~dp0"

echo.
echo  Vitals - rebuilding dashboard data
echo  ----------------------------------

if not exist "Apple Health Data\apple_health_export\export.xml" (
  echo.
  echo  ERROR: no export found.
  echo.
  echo  On your iPhone: Health ^> profile picture ^> Export All Health Data.
  echo  Unzip it here so the path becomes:
  echo      Apple Health Data\apple_health_export\export.xml
  echo.
  pause
  exit /b 1
)

python build\parse.py
if errorlevel 1 (
  echo.
  echo  Build failed - nothing was committed.
  pause
  exit /b 1
)

echo.
echo  Publishing...
git add docs/data data/manual
git diff --cached --quiet
if errorlevel 1 (
  git commit -m "Refresh dashboard data"
  git push
  echo.
  echo  Done. The live page updates in about a minute.
) else (
  echo  No changes since the last refresh.
)

echo.
pause
