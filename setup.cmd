@echo off
rem Sets up everything (node, kiwix-serve, the 18 GB archive, LM Studio entries). Safe to run again.
set "LM=%LMSTUDIO_HOME%"
if not defined LM set "LM=%USERPROFILE%\.lmstudio"
set "NODE=%~dp0node.exe"
if not exist "%NODE%" set "NODE=%LM%\.internal\utils\node.exe"
if not exist "%NODE%" goto none
"%NODE%" "%~dp0tools\setup.mjs" --apply %*
set "RC=%ERRORLEVEL%"
goto end
:none
echo LM Studio was not found. Install it from https://lmstudio.ai/ , open it once, then run this file again.
set "RC=1"
:end
pause
exit /b %RC%
