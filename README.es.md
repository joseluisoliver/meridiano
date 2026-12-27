# Meridiano

[English overview](README.md) · [Informe de dependencias con Python](tools/README.md) · [Pruebas automáticas](https://github.com/joseluisoliver/meridiano/actions)

Meridiano es una aplicación de gestión de proyectos en español. Reúne la planificación de épicas, tareas y subtareas, el seguimiento en Kanban y el control de horas, coste y margen por proyecto. La interfaz incluye un Gantt, informes interactivos, historial y un tema claro y oscuro.

## Probar el informe sin instalar la aplicación

Con Python 3.10 o posterior, ejecuta `python3 tools/delivery_report.py tools/example.json`. En el ejemplo, la tarea APP-2 permite iniciar las dos pruebas móviles y afecta a tres tareas en total. El equipo ha consumido 295 € y conserva 705 € de presupuesto.

La [guía del Job de Kubernetes](tools/k8s/README.md) muestra cómo repetir la prueba con datos ficticios. El clúster de pruebas existe solo durante la ejecución de GitHub Actions.

## Arranque con Docker Compose

Necesitas Docker Engine o Docker Desktop con Compose v2 y una terminal POSIX con OpenSSL. En Windows puedes ejecutar el script desde WSL o Git Bash.

Desde el directorio que contiene `compose.yaml`:

```bash
sh scripts/init-dev.sh --demo
docker compose up --build -d
docker compose ps
```

Abre [http://localhost:8080](http://localhost:8080). El primer arranque instala las dependencias de las imágenes, aplica las migraciones y carga tres proyectos ficticios en una base vacía. El comando de inicialización genera contraseñas distintas para PostgreSQL y Redis y una clave de Laravel. Puedes cambiar el puerto con `MERIDIANO_PORT` y ajustar `APP_URL` en `.env`.

### Acceso de demostración

Todas las cuentas de prueba usan la contraseña `MeridianoDemo2026!`.

| Cuenta | Acceso |
| --- | --- |
| `admin@meridiano.test` | Administración de cuentas y acceso completo a los proyectos. |
| `pm@meridiano.test` | Gestión de los proyectos asignados con perfil gestor. |
| `dev@meridiano.test` | Edición y registro de horas en los proyectos donde tiene perfil editor. |
| `lector@meridiano.test` | Consulta de los proyectos donde tiene perfil lector. |

En **Atlas Digital** puedes recorrer el tablero, abrir una tarea, registrar horas, organizar el backlog en sprints y comprobar cómo cambian los informes. **Importar y exportar** permite transferir actividades. JSON también conserva sprints, dependencias y partes de horas. CSV intercambia las actividades y sus relaciones. Para una copia íntegra de la instancia se usa PostgreSQL.

### Instancia vacía y primer administrador

En una instalación nueva, ejecuta la inicialización sin `--demo`.

```bash
sh scripts/init-dev.sh
docker compose up --build -d
docker compose exec api php artisan meridiano:admin admin@ejemplo.com --name="Administración"
```

El comando pide la contraseña en la terminal y la confirma antes de crear la cuenta. El administrador puede entonces dar de alta usuarios desde **Usuarios** y asignarles acceso en cada proyecto. Conserva `.env` y los volúmenes entre actualizaciones. `docker compose down` detiene los servicios y conserva los volúmenes. La opción `--volumes` elimina los datos persistidos.

## Desarrollo en local

Necesitas PHP 8.4 con PDO PostgreSQL, Composer 2, Node.js 24 o 22.12+, PostgreSQL 15+ y Redis. Crea una base de desarrollo en PostgreSQL y configura el acceso en `backend/.env`.

```bash
cd backend
cp .env.example .env
composer install
php artisan key:generate
# Opcional: activa DEMO_SEED=true en .env antes de ejecutar la carga.
php artisan migrate --seed
php artisan serve --host=127.0.0.1 --port=8000
```

En otra terminal, desde la raíz:

```bash
cd frontend
npm ci
npm run dev
```

Abre [http://127.0.0.1:5173](http://127.0.0.1:5173). `MERIDIANO_API_ORIGIN` permite cambiar el destino del proxy de desarrollo. Nginx sirve los archivos compilados del frontend y enruta la API hacia Laravel en la configuración de Docker.

## Pruebas

Usa una base desechable y separada de cualquier instancia que quieras conservar. PHPUnit ejecuta migraciones y limpia datos de prueba.

```bash
cd backend
APP_ENV=testing DB_CONNECTION=pgsql DB_HOST=127.0.0.1 DB_PORT=5432 \
  DB_DATABASE=meridiano_test DB_USERNAME=meridiano DB_PASSWORD=tu_clave \
  vendor/bin/phpunit
```

Para las pruebas de navegador, arranca una instancia de demostración desechable y ejecuta estos comandos desde `frontend/`.

```bash
npm ci
npm run build
npm run test:unit
npx playwright install chromium
E2E_BASE_URL=http://127.0.0.1:8080 npm run test:e2e
```

Las pruebas E2E operan sobre la instancia real y escriben datos para verificar persistencia y permisos. Los comandos ejecutados, su resultado y el alcance de la revisión se recogen en [Verificación](docs/VERIFICACION.md).

## Operación

- Consulta los registros con `docker compose logs api web database cache`. `/up` comprueba el arranque de Laravel a través del proxy.
- Guarda las copias de PostgreSQL y ensaya su restauración en una instancia independiente. El formato personalizado se obtiene con `docker compose exec -T database sh -c 'pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB"' > meridiano.dump`.
- Para un entorno público, configura un proxy TLS, `APP_ENV=production`, `APP_DEBUG=false`, `DEMO_SEED=false`, una URL HTTPS en `APP_URL` y `SESSION_SECURE_COOKIE=true`. Los ajustes de Compose publican únicamente el servidor web en loopback por defecto. Usa secretos de tu entorno y limita el acceso a las redes de datos.
- La rentabilidad usa ingresos configurados y coste horario registrado en cada parte. La planificación del Gantt representa las fechas guardadas en las actividades y sus dependencias. `APP_WORK_TIMEZONE` define la fecha de referencia para registrar horas y usa `Europe/Madrid` por defecto.

Consulta la [arquitectura técnica y el contrato HTTP](docs/ARCHITECTURE.md) y el [formato de intercambio](docs/INTERCAMBIO.md).
