<?php

declare(strict_types=1);

namespace Database\Seeders;

use App\Models\User;
use Illuminate\Database\Seeder;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Support\Facades\DB;
use RuntimeException;

final class DemoSeeder extends Seeder
{
    private const PASSWORD = 'MeridianoDemo2026!';

    public function run(): void
    {
        if (! config('meridiano.demo_seed') || ! app()->environment('local', 'testing')) {
            throw new RuntimeException('La carga de demostración requiere DEMO_SEED=true y APP_ENV=local o testing.');
        }

        DB::transaction(function (): void {
            if (DB::getDriverName() === 'pgsql') {
                DB::statement('LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE');
            }

            // Do not mix the shared demonstration credentials with an existing workspace.
            if (DB::table('users')->exists() || DB::table('projects')->exists()) {
                return;
            }

            $today = CarbonImmutable::today();
            $now = now();
            $person = [];
            $accounts = [
                'admin' => ['Marina Vidal', 'admin'],
                'pm' => ['Sofía Martín', 'member'],
                'dev' => ['Álex Romero', 'member'],
                'lector' => ['Daniel León', 'member'],
            ];

            foreach ($accounts as $account => [$name, $role]) {
                $person[$account] = User::create([
                    'name' => $name,
                    'email' => $account.'@meridiano.test',
                    'password' => self::PASSWORD,
                    'role' => $role,
                    'active' => true,
                ])->id;
            }

            $projects = [
                'ATL' => [
                    'name' => 'Atlas Digital',
                    'description' => 'Evolución de la plataforma de reservas y operaciones para una red de alojamientos de montaña.',
                    'color' => '#6B5AE8',
                    'budget' => 14800,
                    'revenue' => 21400,
                    'hourly_cost' => 62,
                ],
                'BOR' => [
                    'name' => 'Portal Boreal',
                    'description' => 'Nuevo portal de soporte con guías, consultas y seguimiento de incidencias.',
                    'color' => '#0F9F8D',
                    'budget' => 7800,
                    'revenue' => 12200,
                    'hourly_cost' => 56,
                ],
                'FAR' => [
                    'name' => 'Operación Faro',
                    'description' => 'Automatización de los informes operativos y su puesta a disposición del equipo.',
                    'color' => '#CE711E',
                    'budget' => 4400,
                    'revenue' => 7200,
                    'hourly_cost' => 51,
                ],
            ];

            foreach ($projects as $key => $definition) {
                $this->seedProject($key, $definition, $person, $today, $now);
            }
        });
    }

    private function seedProject(string $key, array $definition, array $person, CarbonImmutable $today, CarbonInterface $now): void
    {
        $issues = $this->issues($key);
        $projectId = DB::table('projects')->insertGetId([
            ...$definition,
            'key' => $key,
            'next_issue_number' => count($issues) + 1,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        $members = ['pm' => 'manager', 'dev' => 'editor'];
        if ($key === 'ATL') {
            $members['lector'] = 'viewer';
        }

        foreach ($members as $account => $role) {
            DB::table('project_user')->insert([
                'project_id' => $projectId,
                'user_id' => $person[$account],
                'role' => $role,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }

        $sprints = [
            'closed' => ['Sprint 06', 'Completar los flujos principales y el traspaso técnico.', -19, -6],
            'active' => ['Sprint 07', 'Estabilizar la entrega y validar los recorridos prioritarios.', -5, 8],
            'planned' => ['Sprint 08', 'Preparar la publicación y cerrar el piloto.', 9, 22],
        ];
        $sprintIds = [];
        foreach ($sprints as $status => [$name, $goal, $start, $end]) {
            $sprintIds[$status] = DB::table('sprints')->insertGetId([
                'project_id' => $projectId,
                'name' => $name,
                'goal' => $goal,
                'status' => $status,
                'start_date' => $today->addDays($start)->toDateString(),
                'end_date' => $today->addDays($end)->toDateString(),
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }

        $issueIds = [];
        foreach ($issues as $number => $issue) {
            $issueIds[$number] = DB::table('issues')->insertGetId([
                'project_id' => $projectId,
                'sprint_id' => $sprintIds[$issue['sprint'] ?? ''] ?? null,
                'parent_id' => $issueIds[$issue['parent'] ?? 0] ?? null,
                'assignee_id' => $person[$issue['assignee'] ?? ''] ?? null,
                'reporter_id' => $person['pm'],
                'number' => $number,
                'type' => $issue['type'] ?? 'task',
                'title' => $issue['title'],
                'description' => $issue['description'],
                'status' => $issue['status'] ?? 'todo',
                'priority' => $issue['priority'] ?? 'medium',
                'estimate_hours' => $issue['estimate'] ?? 0,
                'start_date' => $today->addDays($issue['start'])->toDateString(),
                'due_date' => $today->addDays($issue['due'])->toDateString(),
                'position' => $number * 10,
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            foreach ($issue['logs'] ?? [] as [$days, $hours, $note]) {
                $workDay = $today->subDays($days);
                DB::table('work_logs')->insert([
                    'issue_id' => $issueIds[$number],
                    'user_id' => $person[$issue['assignee'] ?? 'dev'],
                    'hours' => $hours,
                    'work_date' => $workDay->toDateString(),
                    'note' => $note,
                    'hourly_cost' => $definition['hourly_cost'],
                    'created_at' => $workDay->hour(11),
                    'updated_at' => $workDay->hour(11),
                ]);
            }
        }

        $dependencies = $key === 'ATL'
            ? [[3, 5], [6, 3], [8, 7], [9, 8], [11, 6], [12, 9]]
            : [[4, 2], [4, 3]];
        foreach ($dependencies as [$issue, $prerequisite]) {
            DB::table('issue_dependencies')->insert([
                'project_id' => $projectId,
                'issue_id' => $issueIds[$issue],
                'depends_on_id' => $issueIds[$prerequisite],
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }

        DB::table('audit_logs')->insert([
            [
                'project_id' => $projectId,
                'user_id' => $person['pm'],
                'entity_type' => 'project',
                'entity_id' => $projectId,
                'action' => 'created',
                'changes' => json_encode(['name' => $definition['name']], JSON_THROW_ON_ERROR),
                'created_at' => $today->subDays(20)->hour(9),
                'updated_at' => $today->subDays(20)->hour(9),
            ],
            [
                'project_id' => $projectId,
                'user_id' => $person['pm'],
                'entity_type' => 'sprint',
                'entity_id' => $sprintIds['active'],
                'action' => 'updated',
                'changes' => json_encode(['status' => ['before' => 'planned', 'after' => 'active']], JSON_THROW_ON_ERROR),
                'created_at' => $today->subDays(5)->hour(9),
                'updated_at' => $today->subDays(5)->hour(9),
            ],
        ]);
    }

    private function issues(string $key): array
    {
        return match ($key) {
            'ATL' => $this->atlasIssues(),
            'BOR' => $this->borealIssues(),
            'FAR' => $this->faroIssues(),
        };
    }

    private function atlasIssues(): array
    {
        return [
            1 => [
                'type' => 'epic',
                'title' => 'Experiencia de reserva',
                'description' => 'Simplificar la confirmación de reservas y la comunicación con viajeros.',
                'status' => 'in_progress', 'priority' => 'high', 'assignee' => 'pm',
                'start' => -16, 'due' => 16,
            ],
            2 => [
                'type' => 'epic',
                'title' => 'Operaciones y calidad',
                'description' => 'Mejorar el seguimiento operativo y la calidad de la próxima entrega.',
                'status' => 'in_progress', 'assignee' => 'pm',
                'start' => -10, 'due' => 19,
            ],
            3 => [
                'title' => 'Integrar avisos de reserva',
                'description' => 'Enviar un aviso de confirmación y registrar el resultado de cada entrega.',
                'parent' => 1, 'sprint' => 'active', 'status' => 'in_progress', 'priority' => 'high',
                'assignee' => 'dev', 'estimate' => 24, 'start' => -5, 'due' => 4,
                'logs' => [[5, 5.5, 'Integración con el proveedor'], [3, 6, 'Registro de entregas'], [1, 4, 'Gestión de reintentos']],
            ],
            4 => [
                'type' => 'subtask',
                'title' => 'Crear plantilla de confirmación',
                'description' => 'Implementar la plantilla móvil con los datos básicos del alojamiento.',
                'parent' => 3, 'sprint' => 'active', 'status' => 'done', 'priority' => 'medium',
                'assignee' => 'dev', 'estimate' => 6, 'start' => -5, 'due' => 1,
                'logs' => [[4, 4, 'Plantilla inicial'], [2, 2.5, 'Verificación de lectura móvil']],
            ],
            5 => [
                'title' => 'Definir regla de cancelación',
                'description' => 'Acordar con Operaciones los plazos, excepciones y textos de la política.',
                'parent' => 1, 'sprint' => 'closed', 'status' => 'done', 'priority' => 'high',
                'assignee' => 'pm', 'estimate' => 12, 'start' => -16, 'due' => -8,
                'logs' => [[15, 5, 'Mapa de casuísticas'], [12, 5.5, 'Validación con Operaciones'], [8, 4, 'Documento de decisión']],
            ],
            6 => [
                'title' => 'Revisar el flujo de cambios',
                'description' => 'Verificar que los viajeros reciben el aviso correcto al cambiar sus fechas.',
                'parent' => 1, 'sprint' => 'active', 'status' => 'review', 'priority' => 'high',
                'assignee' => 'pm', 'estimate' => 16, 'start' => -3, 'due' => 6,
                'logs' => [[3, 3.5, 'Plan de verificación'], [1, 5, 'Validación de casuísticas']],
            ],
            7 => [
                'title' => 'Añadir filtro por alojamiento',
                'description' => 'Filtrar el listado de operaciones por alojamiento y conservar el filtro entre recargas.',
                'parent' => 2, 'sprint' => 'active', 'status' => 'review', 'priority' => 'medium',
                'assignee' => 'dev', 'estimate' => 15, 'start' => -5, 'due' => 3,
                'logs' => [[5, 6, 'Consulta e índice'], [3, 6, 'Filtro persistente'], [2, 5, 'Revisión de rendimiento']],
            ],
            8 => [
                'title' => 'Preparar pruebas de accesibilidad',
                'description' => 'Comprobar el flujo de reserva con teclado y lector de pantalla.',
                'parent' => 2, 'sprint' => 'active', 'priority' => 'high',
                'assignee' => 'pm', 'estimate' => 10, 'start' => 2, 'due' => 8,
            ],
            9 => [
                'title' => 'Actualizar la guía de soporte',
                'description' => 'Documentar el procedimiento para gestionar cambios y cancelaciones.',
                'parent' => 2, 'priority' => 'low',
                'estimate' => 8, 'start' => 8, 'due' => 15,
            ],
            10 => [
                'title' => 'Optimizar la carga del listado',
                'description' => 'Medir y reducir el tiempo de respuesta del listado de operaciones.',
                'parent' => 2, 'sprint' => 'closed', 'status' => 'done', 'priority' => 'medium',
                'assignee' => 'dev', 'estimate' => 20, 'start' => -18, 'due' => -8,
                'logs' => [[18, 7, 'Medición inicial'], [15, 7.5, 'Consultas e índices'], [11, 6, 'Pruebas de carga'], [8, 4, 'Revisión final']],
            ],
            11 => [
                'title' => 'Pilotar cambios con dos alojamientos',
                'description' => 'Recoger incidencias y medir la satisfacción del personal del piloto.',
                'parent' => 1, 'sprint' => 'planned', 'priority' => 'urgent',
                'assignee' => 'pm', 'estimate' => 18, 'start' => 10, 'due' => 17,
            ],
            12 => [
                'title' => 'Checklist de publicación',
                'description' => 'Verificar migraciones, comunicación de cambios y procedimiento de restauración.',
                'parent' => 2, 'sprint' => 'planned', 'priority' => 'medium',
                'estimate' => 10, 'start' => 14, 'due' => 20,
            ],
        ];
    }

    private function borealIssues(): array
    {
        return [
            1 => [
                'type' => 'epic', 'title' => 'Portal de autoservicio',
                'description' => 'Centralizar guías y consultas frecuentes en un portal accesible.',
                'status' => 'in_progress', 'assignee' => 'pm', 'start' => -12, 'due' => 18,
            ],
            2 => [
                'title' => 'Inventariar artículos existentes',
                'description' => 'Identificar artículos vigentes, duplicados y entradas faltantes.',
                'parent' => 1, 'sprint' => 'closed', 'status' => 'done', 'assignee' => 'pm',
                'estimate' => 10, 'start' => -13, 'due' => -7,
                'logs' => [[13, 5.5, 'Revisión de contenido'], [8, 6, 'Inventario final']],
            ],
            3 => [
                'title' => 'Crear buscador de guías',
                'description' => 'Implementar búsqueda con resaltado, filtros y estado vacío.',
                'parent' => 1, 'sprint' => 'active', 'status' => 'in_progress', 'assignee' => 'dev',
                'priority' => 'high', 'estimate' => 20, 'start' => -5, 'due' => 7,
                'logs' => [[4, 7, 'Índice de contenidos'], [2, 5, 'Interfaz de búsqueda']],
            ],
            4 => [
                'title' => 'Validar navegación de guías',
                'description' => 'Comprobar que se puede llegar a cada guía desde distintas rutas.',
                'parent' => 1, 'sprint' => 'planned', 'assignee' => 'pm', 'estimate' => 8,
                'start' => 11, 'due' => 18,
            ],
        ];
    }

    private function faroIssues(): array
    {
        return [
            1 => [
                'type' => 'epic', 'title' => 'Reporting operativo',
                'description' => 'Agrupar indicadores operativos y publicar un informe semanal.',
                'status' => 'in_progress', 'assignee' => 'pm', 'start' => -11, 'due' => 18,
            ],
            2 => [
                'title' => 'Definir indicadores del informe',
                'description' => 'Fijar propietarios, fuentes y frecuencia de actualización de cada indicador.',
                'parent' => 1, 'sprint' => 'closed', 'status' => 'done', 'assignee' => 'pm',
                'estimate' => 9, 'start' => -11, 'due' => -6,
                'logs' => [[10, 4, 'Taller inicial'], [9, 4, 'Diccionario de indicadores']],
            ],
            3 => [
                'title' => 'Conectar origen de métricas',
                'description' => 'Leer métricas consolidadas y validar los contratos de las fuentes.',
                'parent' => 1, 'sprint' => 'active', 'status' => 'review', 'assignee' => 'dev',
                'priority' => 'high', 'estimate' => 16, 'start' => -5, 'due' => 5,
                'logs' => [[5, 5, 'Adaptador de métricas'], [4, 6, 'Validación de contratos']],
            ],
            4 => [
                'title' => 'Programar publicación semanal',
                'description' => 'Ejecutar la generación de informes y registrar el resultado de cada envío.',
                'parent' => 1, 'sprint' => 'planned', 'estimate' => 12, 'start' => 9, 'due' => 17,
            ],
        ];
    }
}
