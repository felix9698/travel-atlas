@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
where.exe node.exe >nul 2>&1
if errorlevel 1 (
  echo Node.js 24.7 이상을 설치한 뒤 다시 실행해 주세요.
  goto failed
)
if not exist "dist\server.mjs" goto incomplete
if not exist "dist\manifest.json" goto incomplete
node.exe -e "const [m,n]=process.versions.node.split('.').map(Number);process.exit(m>24||m===24&&n>=7?0:1)"
if errorlevel 1 (
  echo Node.js 24.7 이상이 필요합니다.
  goto failed
)
node.exe "dist\server.mjs" --launch
if errorlevel 1 goto failed
popd
exit /b 0
:incomplete
echo 배포 파일 동기화를 확인한 뒤 다시 실행해 주세요.
:failed
popd
pause
exit /b 1
