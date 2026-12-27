@echo off
setlocal EnableExtensions
cd /d "%~dp0"

if not defined PORT set "PORT=8080"
if not defined BOOKREEL_LIBRARY set "BOOKREEL_LIBRARY=%CD%\library"
if not defined BOOKREEL_DATA set "BOOKREEL_DATA=%CD%\data"
if not defined BOOKREEL_FRONTEND set "BOOKREEL_FRONTEND=%CD%\frontend"

where cargo >nul 2>&1
if errorlevel 1 (
    if exist "%USERPROFILE%\.cargo\bin\cargo.exe" (
        set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
    ) else (
        echo [error] Rust/Cargo was not found in PATH. Install Rust from https://rustup.rs/
        pause
        exit /b 1
    )
)

echo [bookreel] building...
cargo build --manifest-path "%~dp0backend\Cargo.toml"
if errorlevel 1 (
    echo [error] build failed.
    pause
    exit /b 1
)

echo [bookreel] books:    %BOOKREEL_LIBRARY%
echo [bookreel] data:     %BOOKREEL_DATA%
echo [bookreel] open:     http://127.0.0.1:%PORT%

"%~dp0backend\target\debug\bookreel.exe"
if errorlevel 1 (
    echo [error] bookreel exited with code %ERRORLEVEL%.
    pause
    exit /b %ERRORLEVEL%
)
