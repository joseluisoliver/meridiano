# Meridiano

[![CI](https://github.com/joseluisoliver/meridiano/actions/workflows/ci.yml/badge.svg)](https://github.com/joseluisoliver/meridiano/actions/workflows/ci.yml) · [Guía en español](README.es.md) · [Architecture and API](docs/ARCHITECTURE.md) · [Python report](tools/README.md)

**A project dashboard for software teams.** Plan a sprint, see which tasks block a release, and compare the cost of logged hours with the project budget. The interface is in Spanish and includes three fictional projects for local use.

![Atlas Digital dashboard with estimates, hours, project margin and work by status](docs/capturas/resumen-escritorio.png)

[Kanban board](docs/capturas/tablero-escritorio.png) · [Gantt chart in dark mode](docs/capturas/cronograma-oscuro.png) · [Mobile dashboard](docs/capturas/resumen-movil.png)

## A release decision in 30 seconds

The sample release needs a new API before Android and iOS checks can start. Which task should the team finish first? Run the report with Python 3.10 or later. It uses only the standard library.

```bash
git clone https://github.com/joseluisoliver/meridiano.git
cd meridiano
python3 tools/delivery_report.py tools/example.json
```

**APP-2** unlocks two checks immediately. A third task, publishing to the stores, still needs both checks. The report counts it once even though two paths reach it. The team has logged **6.5 of 12 estimated hours** and spent **€295 of €1,000**.

Use a project’s JSON export to run the same analysis on your own data. Keep exports private because they can contain email addresses and hourly rates.

### Run the same calculation in Kubernetes

The [batch Job](tools/k8s/README.md) runs the report against the same fictitious release. Kustomize packages the script and sample in a ConfigMap. The Job needs no database, account credentials or running web app. Preview its resources locally with `kubectl kustomize tools`.

CI creates a temporary [kind](https://kind.sigs.k8s.io/) cluster on the runner, checks the Job output against the local report, then deletes the cluster.

## Try the web app

From the repository root, use Docker Compose v2, a POSIX shell and OpenSSL. On Windows, use WSL or Git Bash.

```bash
sh scripts/init-dev.sh --demo
docker compose up --build --wait
```

Open [localhost:8080](http://localhost:8080). Sign in as `pm@meridiano.test` with `MeridianoDemo2026!`. These shared credentials are for an isolated local demo. The setup script generates fresh infrastructure secrets and leaves an existing `.env` untouched. Seeding runs only when the workspace is empty.

1. Open **Atlas Digital → Tablero** and move a task to **En revisión**. Check **Historial** for the change.
2. Open **Cronograma** to inspect the task dates and dependencies. Moving a card does not reschedule dependent work.
3. Log time on the task. In **Resumen**, compare actual hours, cost and margin with the original plan.

Run `docker compose down` to stop the stack and keep the data. The [Spanish setup guide](README.es.md) covers a blank instance, administrator creation and local development.

## Engineering decisions

| Question | Implementation |
| --- | --- |
| What did the work cost at the time? | Each time entry stores its hourly rate. Changing a project’s current rate leaves past costs intact. |
| Can a dependency loop block a sprint? | Laravel checks graph cycles before saving dependencies. PostgreSQL constrains references to the same project. |
| What happens when an import fails? | The API validates the file and applies the import in one transaction. JSON preserves time entries and dependencies. |
| Can the UI and API share a session? | Nginx serves the React and TypeScript build and routes API calls to PHP-FPM on the same origin. Redis stores sessions. |

```mermaid
flowchart TD
    UI["React and TypeScript"] --> Web["Nginx"]
    Web --> API["Laravel 12 and PHP 8.4"]
    API --> DB["PostgreSQL 17"]
    API --> Cache["Redis"]
    API --> Export["JSON export"]
    Export --> Report["Python delivery report"]
```

## Verification

[GitHub Actions](https://github.com/joseluisoliver/meridiano/actions) checks the API against a disposable PostgreSQL database, builds the frontend, tests the Python report, and starts the Docker Compose stack for Chromium tests. Python also reads a JSON file exported from the running app and checks the cost against the demo ledger. Each run shows the result for that revision.

- [Backend tests](backend/tests) cover sessions, roles, project boundaries, metrics and imports.
- [Frontend tests](frontend/tests) cover date handling, weekly totals and Gantt windows.
- [Browser tests](frontend/e2e) exercise keyboard navigation, persistence and permissions. Run them on a disposable demo because they change data.
- [Report tests](tools/test_delivery_report.py) run with `python3 -B -m unittest discover -s tools`.

This project is intended for local evaluation. A public deployment would also need TLS, private credentials, backup and recovery procedures, and monitoring.
