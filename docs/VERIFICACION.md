# Verificación de Meridiano

## Pruebas del repositorio público

El [primer ciclo de integración en GitHub Actions](https://github.com/joseluisoliver/meridiano/actions/runs/52110650000) del 27 de diciembre de 2026 compiló las dos imágenes y levantó los cuatro servicios con Docker Compose. Las pruebas sobre PostgreSQL (14), React (5), Python (7) y Chromium (11) pasaron. Esta ejecución comprobó el arranque en contenedores que estaba pendiente en la revisión inicial.

Las siguientes versiones añaden dos comprobaciones. La primera compara los resultados del informe local con los de un Job de Kubernetes en un clúster temporal de kind. La segunda usa el JSON descargado por Chromium para calcular el coste de Atlas Digital con Python. Consulta la [última ejecución de CI](https://github.com/joseluisoliver/meridiano/actions/workflows/ci.yml) para ver el estado de cada prueba.

## Revisión inicial

Verificación realizada el 8 de diciembre de 2026 con PHP 8.4.27, Laravel 12, PostgreSQL 17.12, Redis 8.0.2, Node.js 24.22.3 y Chromium 158. La interfaz compilada se sirvió con Nginx 1.26.3 y PHP-FPM. PostgreSQL y Redis atendieron las operaciones de la aplicación durante las pruebas de navegador.

| Comprobación | Resultado |
| --- | --- |
| Construcción del frontend | `npm run build` completó la comprobación de TypeScript y la compilación de Vite. |
| Pruebas unitarias del frontend | 5 pruebas pasadas. Cubren fechas, agregación semanal y escala del Gantt. |
| Pruebas de Laravel en PostgreSQL | 14 pruebas y 137 aserciones pasadas. Cubren permisos y sesiones, jerarquía, datos históricos de coste, dependencias, métricas e importación atómica. |
| Pruebas end-to-end con Playwright | 11 pruebas pasadas. Incluyen arrastrar y soltar, movimiento por teclado, persistencia, backlog, sprints, horas, dependencias, cambios de permisos, exportación y reimportación en JSON y CSV. |
| Migraciones y primer arranque | Migración, carga de demostración, repetición idempotente, reversión y nueva migración comprobadas. En una base independiente se verificaron el rol de PostgreSQL sin privilegios globales y el alta del primer administrador. |
| Interfaz en escritorio y móvil | Revisión visual en Chromium. Comprobados el panel, Kanban, Sprints, Gantt, formulario de acceso y tema oscuro. Se corrigieron el desbordamiento de Sprints a 390 px, el encuadre del Gantt móvil y la representación de iconos. |
| Docker Compose | El archivo se validó con `docker compose config --quiet` usando Compose v2.40.3. |
| Dependencias | `composer audit --locked` y `npm audit` terminaron sin alertas para las versiones fijadas en el proyecto. |

## Revisión de seguridad

La revisión defensiva abarcó el aislamiento de cada proyecto, las reglas de escritura y lectura, la revocación de sesiones, la entrada de importación y la configuración del proxy. Se comprobaron las cabeceras CSP, `X-Frame-Options` y `X-Content-Type-Options` en la respuesta HTTP. Las pruebas ejercitaron el cambio de contraseña, la desactivación de cuentas y las restricciones de origen de las relaciones en PostgreSQL.

Las sesiones usan cookies HttpOnly y SameSite y se guardan cifradas en Redis con la configuración de Compose. La entrada de archivos tiene límites de tamaño y validación de referencias. Las operaciones de importación se aplican de forma transaccional. La exportación CSV protege las celdas que una hoja de cálculo podría interpretar como fórmulas.

La repetición de las pruebas de navegador reveló una condición de carrera entre una lectura en curso y el cierre de sesión. Se activó el bloqueo por sesión en Redis para serializar ambas operaciones. Tras la corrección, el caso de cierre de sesión pasó cinco ejecuciones adicionales consecutivas.

## Capturas

- [Panel de control en escritorio](capturas/resumen-escritorio.png)
- [Tablero Kanban en escritorio](capturas/tablero-escritorio.png)
- [Cronograma y dependencias en modo oscuro](capturas/cronograma-oscuro.png)
- [Panel de control a 390 px](capturas/resumen-movil.png)

## Límites de la revisión inicial

- El entorno de verificación bloqueó los sockets Unix que requiere el daemon de Docker. La ejecución con Docker se completó el 27 de diciembre en GitHub Actions. El proyecto se ejecutó y probó con los procesos reales fuera de los contenedores.
- La revisión de navegador se realizó en Chromium. Quedan pendientes las pruebas de carga, la matriz de otros navegadores y el análisis de las imágenes de contenedor.
- La instalación incluye autenticación local y gestión de cuentas por administrador. El despliegue público requiere configurar TLS, copias de seguridad y monitorización.
- El intercambio se hace con los formatos de Meridiano. Una copia íntegra de la instancia se obtiene de PostgreSQL. El Gantt presenta el calendario registrado y sus dependencias.
