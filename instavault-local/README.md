# InstaVault Local

Plataforma **self-hosted** nativa (sin Docker) para automatizar la descarga, organización y visualización en vivo o local de Historias, Publicaciones y Reels de Instagram mediante **FastAPI**, **instagrapi**, **SQLite** y **React**.

---

## Arquitectura del Sistema

```text
instavault-local/
├── .env.example              # Plantilla de variables de entorno
├── deploy/
│   ├── instavault.service    # Servicio systemd para Linux
│   └── start_prod.bat        # Lanzador nativo para Windows / NSSM
├── storage/                  # Creado automáticamente al iniciar
│   ├── db/                   # instavault.db (SQLite WAL) + session.json
│   └── media/                # {username}/{stories|posts}/{YYYY-MM-DD}_{media_id}.{jpg|mp4}
├── backend/
│   ├── requirements.txt
│   ├── alembic.ini
│   ├── alembic/              # Migraciones de esquema SQLite
│   └── app/                  # API FastAPI (/api/v1), APScheduler, instagrapi y SPA fallback
└── frontend/                 # Panel web React + Vite + Tailwind + TanStack Query
```

En producción, **Uvicorn** ejecuta la aplicación FastAPI en un único proceso (`--workers 1` para evitar duplicación de tareas programadas de APScheduler y conflictos de sesión en `instagrapi`), sirviendo:
- La API REST y WebSockets bajo `/api/v1/...`
- Los archivos multimedia protegidos por autenticación con soporte **HTTP Range (`206 Partial Content`)** en `/api/v1/media/file/{id}`
- El build estático del frontend (`frontend/dist`) directamente en `/`

---

## Requisitos Previos

- **Python 3.11+** (`python3 --version`)
- **Node.js 20+** y `npm` (para compilar el frontend en Fase 2)
- Una cuenta secundaria de Instagram dedicada para automatización

---

## Instalación Nativa (Linux / macOS)

### 1. Configurar variables de entorno

```bash
cd instavault-local
cp .env.example .env
```

Genera claves criptográficas seguras para `.env`:

```bash
# JWT_SECRET_KEY
python3 -c "import secrets; print(secrets.token_urlsafe(48))"

# FERNET_KEY
python3 -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

Edita `.env` y asigna `JWT_SECRET_KEY`, `FERNET_KEY` y opcionalmente `ADMIN_PASSWORD` (si lo dejas vacío, podrás configurar la contraseña del administrador directamente desde la pantalla inicial del panel web).

### 2. Preparar el Backend (venv + SQLite + Alembic)

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install --upgrade pip
pip install -r requirements.txt

# Aplicar migraciones de base de datos
alembic upgrade head
```

### 3. Compilar el Frontend (Fase 2)

```bash
cd ../frontend
npm install
npm run build
```

### 4. Iniciar en Producción

```bash
cd ../backend
source .venv/bin/activate
uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1
```

Accede al panel en `http://localhost:8000`.

---

## Servicio en Segundo Plano

### Linux (`systemd`)

1. Copia el proyecto a `/opt/instavault-local` y crea un usuario sin privilegios:
   ```bash
   sudo useradd -r -s /bin/false instavault
   sudo chown -R instavault:instavault /opt/instavault-local
   ```
2. Instala y habilita el servicio:
   ```bash
   sudo cp deploy/instavault.service /etc/systemd/system/instavault.service
   sudo systemctl daemon-reload
   sudo systemctl enable --now instavault.service
   sudo journalctl -u instavault.service -f
   ```

### Windows (Batch / NSSM)

1. Crea el entorno virtual dentro de `backend\.venv` e instala `backend\requirements.txt`.
2. Ejecuta `deploy\start_prod.bat` manualmente o regístralo como servicio con **NSSM**:
   ```cmd
   nssm install InstaVaultLocal "C:\ruta\a\instavault-local\deploy\start_prod.bat"
   nssm start InstaVaultLocal
   ```

---

## Desarrollo en Paralelo

- **Terminal 1 (Backend FastAPI con autoreload):**
  ```bash
  cd backend && source .venv/bin/activate
  uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
  ```
- **Terminal 2 (Frontend Vite con proxy `/api/v1` -> `:8000`):**
  ```bash
  cd frontend && npm run dev
  ```
