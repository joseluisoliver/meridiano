# Intercambio de datos de Meridiano

Ambos formatos se pueden descargar desde un proyecto y volver a importar en cualquiera al que se tenga acceso como responsable. La importación añade registros con identificadores y claves nuevos en el destino. Cada importación es una operación atómica. La configuración, los miembros y el historial de origen se mantienen en el proyecto original. La importación admite archivos UTF-8 de hasta 2 MB, con un máximo de 1.500 actividades, 200 sprints, 4.000 dependencias y 4.000 partes.

## JSON

La exportación incluye la versión de formato `1`. Los datos en `project` sirven de referencia. Los demás bloques contienen los registros que se pueden importar.

| Colección | Campos |
| --- | --- |
| `issues` | `key`, `title`, `type`, `status`, `priority`, `description`, `estimate_hours`, `start_date`, `due_date`, `parent_key`, `sprint_ref`, `assignee_email` |
| `sprints` | `ref`, `name`, `goal`, `status`, `start_date`, `end_date` |
| `dependencies` | `issue_key`, `depends_on_key` |
| `time_entries` | `issue_key`, `author_email`, `hours`, `work_date`, `note`, `hourly_cost` |

`issues` debe estar presente, aunque la lista puede estar vacía. Para una actividad sin referencias basta con `title`. Conserva `key` para relacionarla con las demás actividades. Cada sprint requiere `ref` y `name`. Un parte exige `issue_key`, `hours` y `work_date`. Las fechas usan `AAAA-MM-DD`. La fecha del parte se comprueba en la zona horaria de trabajo de la instancia.

Los correos se cotejan con los miembros existentes en el destino. La actividad queda sin asignar si el usuario indicado no pertenece al proyecto o está desactivado. Los partes conservan su importe y su autor cuando este pertenece al destino. Los partes sin autor identificado siguen sumando horas y coste.

```json
{
  "version": 1,
  "issues": [
    {"key": "EP-1", "title": "Preparar el lanzamiento", "type": "epic"},
    {
      "key": "TASK-2",
      "title": "Revisar el despliegue",
      "type": "task",
      "parent_key": "EP-1",
      "sprint_ref": "s1",
      "estimate_hours": 3.5
    }
  ],
  "sprints": [{"ref": "s1", "name": "Lanzamiento"}],
  "dependencies": [{"issue_key": "TASK-2", "depends_on_key": "EP-1"}],
  "time_entries": [
    {"issue_key": "TASK-2", "hours": 1.25, "work_date": "2025-10-10", "hourly_cost": 42}
  ]
}
```

## CSV

La primera fila identifica las columnas. La única columna obligatoria es `title`. Las comas separan columnas y las barras verticales separan dependencias en la misma celda. La exportación usa UTF-8 con BOM para facilitar su apertura en hojas de cálculo. El CSV conserva las actividades, su jerarquía y sus dependencias.

```csv
key,title,type,status,priority,description,estimate_hours,start_date,due_date,parent_key,dependencies
EP-1,Preparar el lanzamiento,epic,in_progress,high,,0,,,,
TASK-2,Revisar el despliegue,task,todo,medium,,3.5,,,EP-1,EP-1
```

Para evitar fórmulas involuntarias, la exportación antepone un apóstrofo a determinados valores de texto. La importación de Meridiano revierte esa protección.
