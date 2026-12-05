# Moodle Backend API

Backend en Node.js + Express que conecta la app móvil con Moodle: autenticación con Google, cursos, tareas,
foros, recursos, calificaciones, perfil y notificaciones push.

**Arquitectura, API y detalles de calificación docente:** [docs/Manual_Tecnico.docx](docs/Manual_Tecnico.docx)

## Requisitos

- Node.js 18 o superior
- Docker Desktop (para Moodle)
- Git

## Puesta en marcha

**1. Clonar e instalar dependencias**

```bash
git clone https://github.com/AbrahamzzZ/Moodle-Backend.git
cd Moodle-Backend
npm install
```

**2. Levantar Moodle con Docker**

```bash
docker compose up -d --build
```

La primera vez descarga e instala Moodle 4.5 (tarda varios minutos) y configura todo lo necesario: servicios
web, el plugin `local_moodleapp` y un token para el backend. Para ver ese token:

```bash
docker compose logs moodle | grep MOODLE_
```

Moodle queda en http://localhost:8081 — usuario `admin`, contraseña `Admin123!`.

**3. Configurar el `.env`**

Copiar `.env.example` a `.env` y completar:

```env
DATABASE_URL="file:./notifications.db"
MOODLE_URL=http://localhost:8081/webservice/rest/server.php
MOODLE_TOKEN=<token del paso 2>
JWT_SECRET=<un texto secreto>
JWT_EXPIRES=1d
```

Si falta una variable obligatoria, el servidor no arranca e indica cuál.

**4. Preparar la base de datos local**

```bash
npx prisma migrate dev
```

**5. Ejecutar**

```bash
npm run dev
```

El servidor queda en http://localhost:3000 (`GET /health` → `{ "ok": true }`).

## Usuarios

El login busca al usuario en Moodle **por email**: cada estudiante debe existir en Moodle con el mismo correo
de su cuenta de Google y estar matriculado en sus cursos (*Administración del sitio → Usuarios*).

El manual documenta la API y el uso móvil de la calificación docente.

## Comandos útiles

| Comando | Acción |
|---|---|
| `npm run dev` | Servidor en desarrollo (se reinicia al guardar) |
| `npm start` | Servidor en producción |
| `npx prisma migrate dev` | Aplicar migraciones (después de un `git pull` que las traiga) |
| `docker compose stop` / `start` | Apagar / encender Moodle conservando los datos |
| `docker compose down -v` | Borrar Moodle y su base para empezar de cero |

No se suben al repositorio: `.env`, `prisma/*.db`, `uploads/`.
