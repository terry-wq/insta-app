@echo off
setlocal enabledelayedexpansion

REM ==============================================================================
REM InstaVault Local - Windows Native Production Launcher
REM Runs Uvicorn serving both the FastAPI API (/api/v1) and built React SPA (/).
REM Can be registered as a Windows Service using NSSM:
REM   nssm install InstaVaultLocal "C:\path\to\instavault-local\deploy\start_prod.bat"
REM ==============================================================================

set "PROJECT_ROOT=%~dp0.."
cd /d "%PROJECT_ROOT%"

if not exist ".env" (
    echo [ERROR] Archivo .env no encontrado en %PROJECT_ROOT%
    echo Copia .env.example a .env y configura JWT_SECRET_KEY y FERNET_KEY primero.
    exit /b 1
)

if not exist "backend\.venv\Scripts\python.exe" (
    echo [ERROR] Entorno virtual no encontrado en backend\.venv
    echo Ejecuta: python -m venv backend\.venv ^&^& backend\.venv\Scripts\pip install -r backend\requirements.txt
    exit /b 1
)

if not exist "frontend\dist\index.html" (
    echo [WARN] frontend\dist\index.html no encontrado. La API funcionara, pero el panel web requiere ejecutar:
    echo        cd frontend ^&^& npm install ^&^& npm run build
)

echo [InstaVault Local] Aplicando migraciones de base de datos...
set "PYTHONPATH=%PROJECT_ROOT%\backend"
"backend\.venv\Scripts\alembic.exe" -c backend\alembic.ini upgrade head
if errorlevel 1 (
    echo [ERROR] Fallo la migracion de Alembic.
    exit /b 1
)

echo [InstaVault Local] Iniciando servidor Uvicorn en http://0.0.0.0:8000 ...
"backend\.venv\Scripts\python.exe" -m uvicorn app.main:app ^
    --app-dir backend ^
    --host 0.0.0.0 ^
    --port 8000 ^
    --workers 1 ^
    --proxy-headers

endlocal
