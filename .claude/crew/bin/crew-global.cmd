@echo off
rem Global crew for Windows: put a copy of this file and crew-global into a folder on PATH (as crew.cmd + crew-global).
setlocal
set "CREW_PY="
where py >nul 2>nul && set "CREW_PY=py -3"
if not defined CREW_PY where python >nul 2>nul && set "CREW_PY=python"
if not defined CREW_PY (
  echo crew: Python 3 not found. Install Python 3.10+ 1>&2
  exit /b 9009
)
%CREW_PY% "%~dp0crew-global" %*
exit /b %errorlevel%
