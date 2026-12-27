# Arquitectura técnica de Meridiano

## Componentes

| Componente | Responsabilidad |
| --- | --- |
| React y TypeScript | Aplicación web en español con navegación de proyectos, Kanban, planificación, informes y administración. Las preferencias de presentación se guardan en el navegador. |
| Laravel | API JSON, autenticación de sesión, validación, autorización, operaciones transaccionales y exportación. |
| PostgreSQL | Fuente de datos de usuarios, proyectos, permisos, sprints, actividades, partes de horas, dependencias e historial. |
| Redis | Sesiones y caché de aplicación, incluido el limitador de inicio de sesión. Sus datos pueden caducar sin alterar los registros de proyecto. |
| Docker Compose | Define cómo construir y arrancar la aplicación, la interfaz y sus servicios de datos. |

La aplicación usa el mismo origen para la interfaz y `/api`. El servidor web entrega los archivos compilados de React y deriva las peticiones de API a Laravel. En desarrollo, Vite puede reenviar las peticiones de API al servidor PHP. Así se conserva el comportamiento de las cookies y CSRF en ambos modos.

```mermaid
flowchart LR
    Browser["React en el navegador"] --> Gateway["Nginx"]
    Gateway --> Api["Laravel y PHP-FPM"]
    Api --> Sql["PostgreSQL"]
    Api --> Cache["Redis"]
```

## Análisis de dependencias con Python

El [informe de entrega](../tools/README.md) lee una exportación JSON y calcula horas, coste y saldo. Solo considera las dependencias explícitas entre actividades. El orden topológico permite contar una única vez cada actividad pendiente que dependa de otra por varios caminos. Si una actividad aún requiere dos pasos, completar uno de ellos reduce el trabajo pendiente pero no la desbloquea.

El [Job de Kubernetes](../tools/k8s/README.md) ejecuta el mismo programa con un conjunto ficticio de cinco tareas. Kustomize empaqueta código y ejemplo en un ConfigMap. No se monta el token de la cuenta de servicio. El Job se limita al informe, sin arrancar la API ni copiar la base de datos. El flujo de CI crea y elimina un clúster de pruebas local en su ejecutor.

## Modelo de datos

- Un usuario tiene un rol global y un estado activo. La pertenencia a cada proyecto tiene un rol propio.
- Un proyecto identifica cada actividad con una clave legible y un número de secuencia. El identificador de base de datos se usa en las rutas.
- La jerarquía admite épicas, tareas y subtareas. La asignación a un sprint es opcional, lo que permite planificar desde el backlog.
- Las dependencias apuntan de una actividad a su predecesora. El Gantt visualiza el calendario guardado y las relaciones de precedencia. Las fechas se editan desde la actividad.
- Cada parte de horas conserva su coste horario aplicado en el momento del registro. Las modificaciones del coste del proyecto se aplican a los partes posteriores.
- El historial conserva eventos de las operaciones del proyecto, qué entidad afectaron, cuándo ocurrieron y su usuario cuando está disponible.

## Acceso a los proyectos

La administración de usuarios exige el rol global `admin`. Ese rol tiene acceso de responsable a todos los proyectos. Cualquier cuenta activa puede crear un proyecto y adquiere allí el rol de responsable. Para acceder a otros proyectos, un `member` requiere una asignación con uno de estos niveles.

| Rol asignado | Acceso al espacio de trabajo |
| --- | --- |
| `manager` | Consulta, actividad, planificación, partes, configuración, miembros, importación y eliminación del proyecto. |
| `editor` | Consulta y edición de actividades, sprints y dependencias. Puede añadir partes y retirar sus propios registros. |
| `viewer` | Consulta del trabajo, indicadores, pertenencias, historial y exportación. |

La desactivación de un usuario corta su acceso en la siguiente petición autenticada. [OWASP sobre autorización](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)

## Indicadores

| Indicador | Cálculo |
| --- | --- |
| Horas reales | Suma de las horas de los partes del proyecto. |
| Desviación de esfuerzo | Horas reales menos horas estimadas. Un valor positivo representa exceso de esfuerzo. |
| Coste real | Suma de las horas de cada parte multiplicadas por su coste horario registrado. |
| Desviación de presupuesto | Coste real menos presupuesto. Un valor positivo indica exceso sobre el presupuesto. |
| Resultado | Ingresos configurados menos coste real. |
| Margen | Resultado dividido entre ingresos, expresado en porcentaje. Con ingresos iguales a cero, se muestra sin valor. |

El resultado representa la rentabilidad imputada a partir de las horas de trabajo registradas y los ingresos configurados. La unidad monetaria de presentación es el euro.

## Contrato de la API

Para mutaciones autenticadas, el cliente obtiene un token desde `/api/csrf` o desde la respuesta de sesión, lo envía en `X-CSRF-TOKEN` y conserva la cookie del mismo origen. Las respuestas de validación devuelven un mensaje y el objeto `errors` por campo. Una operación sin cuerpo de respuesta puede devolver `204`.

Las rutas de la segunda tabla usan `/api/projects/{project}` como prefijo. Los identificadores de actividad, sprint, parte y dependencia se resuelven dentro de ese proyecto.

| Método | Ruta | Función |
| --- | --- | --- |
| GET | `/api/csrf` | Cargar token CSRF. |
| POST | `/api/login` | Iniciar sesión. |
| GET | `/api/me` | Consultar la sesión. |
| POST | `/api/logout` | Invalidar la sesión. |
| GET, POST | `/api/users` | Consultar o crear usuarios. |
| PATCH | `/api/users/{user}` | Editar rol, actividad o credenciales de un usuario. |
| GET, POST | `/api/projects` | Consultar proyectos visibles o crear un proyecto. |
| GET | `/up` | Comprobar el arranque de Laravel. |

| Método | Ruta relativa | Función |
| --- | --- | --- |
| GET, PATCH, DELETE | `/` | Consultar, actualizar o eliminar el proyecto. |
| GET | `/workspace` | Cargar proyecto, miembros, actividades, sprints, partes, dependencias, métricas e historial. |
| GET | `/history?page=1` | Consultar el historial en páginas de hasta 100 eventos. |
| POST | `/members` | Crear o cambiar la pertenencia de un usuario al proyecto. |
| DELETE | `/members/{user}` | Retirar acceso al proyecto. |
| POST | `/sprints` | Crear un sprint. |
| PATCH, DELETE | `/sprints/{sprint}` | Cambiar o eliminar un sprint. |
| POST | `/issues` | Crear una actividad. |
| PATCH, DELETE | `/issues/{issue}` | Cambiar o eliminar una actividad. |
| POST | `/issues/{issue}/time-entries` | Registrar horas. |
| DELETE | `/time-entries/{entry}` | Eliminar un parte de horas. |
| POST | `/issues/{issue}/dependencies` | Crear una dependencia. |
| DELETE | `/dependencies/{dependency}` | Eliminar una dependencia. |
| GET | `/export?format=json` o `/export?format=csv` | Descargar una copia portable del trabajo del proyecto. |
| POST | `/import` | Añadir al proyecto el trabajo contenido en `{ format, data }`. |

## Formatos de intercambio

| Formato | Datos |
| --- | --- |
| JSON versión 1 | Metadatos de origen, actividades, jerarquía, estimaciones, fechas, sprints, dependencias y partes de horas. Los roles del proyecto de destino gobiernan el acceso y la importación conserva las asignaciones cuando reconoce la cuenta como miembro. |
| CSV en UTF-8 | Actividades, jerarquía y predecesoras. Se admite una cabecera `title` con títulos como entrada mínima. Las cabeceras exportadas sirven de plantilla para añadir las demás columnas. |

Cada importación crea nuevas actividades con las claves del proyecto de destino. Las referencias del archivo se usan para enlazarlas entre sí. Los datos se validan antes de escribirlos en una transacción. El límite es de 2 MB y 1.500 actividades por archivo. El intercambio de proyectos complementa la copia de seguridad de PostgreSQL, que conserva usuarios, permisos e historial.

## Controles de seguridad

- La API comprueba la sesión y el estado del usuario en el servidor. Las operaciones de escritura también requieren un token CSRF y el rol correspondiente. Compose cifra el contenido de las sesiones en Redis y usa bloqueos del mismo servicio para evitar escrituras concurrentes de una sesión.
- Las consultas de datos de trabajo se acotan al proyecto. El frontend adapta las acciones que se muestran al usuario según los permisos que devuelve la API.
- Las contraseñas se guardan mediante las funciones de hashing de Laravel. La validación de bcrypt se expresa en bytes. El inicio de sesión aplica límites por cuenta e IP, además del límite de ruta. [OWASP sobre almacenamiento de contraseñas](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- Las validaciones y restricciones de base de datos mantienen las relaciones dentro de cada proyecto. Las operaciones que cambian conjuntamente varias entidades emplean transacciones.
- Las exportaciones CSV protegen las celdas que una hoja de cálculo podría interpretar como fórmulas. Los contenidos introducidos por usuarios se representan en React como texto.
- Para un despliegue público, configura HTTPS, cookie segura, `APP_DEBUG=false`, una `APP_KEY` única y credenciales de base de datos propias. Los servicios de PostgreSQL y Redis deben quedar en redes privadas. Mantén las cuentas de demostración en una instancia aislada y usa copias de seguridad comprobadas de PostgreSQL. [OWASP sobre gestión de sesiones](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)

## Alcance operativo

La plataforma está organizada para proyectos de un equipo en una instancia. La vista de trabajo agrupa los datos del proyecto en una respuesta y muestra el historial reciente. Un despliegue con históricos voluminosos puede requerir paginación adicional y métricas calculadas de modo incremental. La gestión operativa de copias, rotación de secretos y monitorización queda en manos de quien despliegue la instancia.

## Capturas de la ejecución

La revisión visual se hizo en Chromium con una ventana de 1280 × 720 px y una simulación táctil de 390 × 844 px. Las capturas muestran la aplicación conectada a PostgreSQL y Redis con el proyecto de demostración Atlas Digital.

- [Resumen de escritorio](capturas/resumen-escritorio.png)
- [Tablero de escritorio](capturas/tablero-escritorio.png)
- [Cronograma y dependencias en modo oscuro](capturas/cronograma-oscuro.png)
- [Resumen móvil](capturas/resumen-movil.png)
