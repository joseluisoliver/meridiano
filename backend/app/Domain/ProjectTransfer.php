<?php

namespace App\Domain;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use JsonException;
use stdClass;

final class ProjectTransfer
{
    public const MAX_BYTES = 2_000_000;

    private const MAX_ISSUES = 1500;

    private const MAX_SPRINTS = 200;

    private const MAX_DEPENDENCIES = 4000;

    private const MAX_ENTRIES = 4000;

    private const CSV_COLUMNS = [
        'key', 'title', 'type', 'status', 'priority', 'description',
        'estimate_hours', 'start_date', 'due_date', 'parent_key', 'dependencies',
    ];

    public function __construct(private readonly ProjectData $data) {}

    public function snapshot(stdClass $project): array
    {
        $workspace = $this->data->workspace($project);
        $ids = $workspace['issues']->pluck('key', 'id');
        $users = $workspace['members']->pluck('email', 'id');
        $sprints = $workspace['sprints']->map(fn (array $sprint): array => [
            'ref' => 'sprint-'.$sprint['id'],
            ...array_intersect_key($sprint, array_flip(['name', 'goal', 'status', 'start_date', 'end_date'])),
        ]);
        $issues = $workspace['issues']->map(fn (array $issue): array => [
            ...array_intersect_key($issue, array_flip([
                'key', 'title', 'type', 'status', 'priority', 'description',
                'estimate_hours', 'start_date', 'due_date',
            ])),
            'parent_key' => $issue['parent_id'] === null ? null : $ids->get($issue['parent_id']),
            'sprint_ref' => $issue['sprint_id'] === null ? null : 'sprint-'.$issue['sprint_id'],
            'assignee_email' => $issue['assignee_id'] === null ? null : $users->get($issue['assignee_id']),
        ]);
        $dependencies = $workspace['dependencies']->map(fn (array $edge): array => [
            'issue_key' => $ids->get($edge['issue_id']),
            'depends_on_key' => $ids->get($edge['depends_on_id']),
        ]);
        $entries = $workspace['time_entries']->map(fn (array $entry): array => [
            'issue_key' => $ids->get($entry['issue_id']),
            'author_email' => $entry['user_id'] === null ? null : $users->get($entry['user_id']),
            ...array_intersect_key($entry, array_flip(['hours', 'work_date', 'note', 'hourly_cost'])),
        ]);

        return [
            'version' => 1,
            'exported_at' => now()->toIso8601String(),
            'project' => array_intersect_key($workspace['project'], array_flip([
                'key', 'name', 'description', 'color', 'budget', 'revenue', 'hourly_cost',
            ])),
            'sprints' => $sprints->all(),
            'issues' => $issues->all(),
            'dependencies' => $dependencies->all(),
            'time_entries' => $entries->all(),
        ];
    }

    /** @param resource $stream */
    public function writeCsv($stream, array $snapshot): void
    {
        fwrite($stream, "\xEF\xBB\xBF");
        fputcsv($stream, self::CSV_COLUMNS, ',', '"', '', "\r\n");
        $dependencies = collect($snapshot['dependencies'])->groupBy('issue_key');
        foreach ($snapshot['issues'] as $issue) {
            $issue['dependencies'] = collect($dependencies->get($issue['key']))->pluck('depends_on_key')->implode('|');
            $cells = array_map(fn (string $column): string => $this->protectCsv((string) ($issue[$column] ?? '')), self::CSV_COLUMNS);
            fputcsv($stream, $cells, ',', '"', '', "\r\n");
        }
    }

    public function parse(string $format, string $text): array
    {
        if (strlen($text) > self::MAX_BYTES) {
            $this->invalid('El archivo supera el límite de 2 MB.');
        }
        if (! mb_check_encoding($text, 'UTF-8')) {
            $this->invalid('El archivo debe estar en UTF-8.');
        }
        if (str_starts_with($text, "\xEF\xBB\xBF")) {
            $text = substr($text, 3);
        }

        $raw = $format === 'csv' ? $this->parseCsv($text) : $this->parseJson($text);
        return $this->validate($raw);
    }

    public function save(stdClass $project, int $actor, array $input): array
    {
        $id = (int) $project->id;
        $now = now();
        $sprintIds = [];
        foreach ($input['sprints'] ?? [] as $sprint) {
            $ref = $sprint['ref'];
            unset($sprint['ref']);
            $sprintIds[$ref] = DB::table('sprints')->insertGetId($sprint + [
                'project_id' => $id,
                'status' => 'planned',
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }

        $members = $this->data->members($id)->get()->keyBy(fn (stdClass $row): string => mb_strtolower($row->email));
        $issueIds = [];
        $number = (int) $project->next_issue_number;
        $position = ((int) DB::table('issues')->where('project_id', $id)->max('position')) + 1;
        foreach ($input['issues'] as $issue) {
            $key = $issue['key'];
            $sprintRef = $issue['sprint_ref'] ?? null;
            $assignee = $members->get(mb_strtolower($issue['assignee_email'] ?? ''));
            unset($issue['key'], $issue['sprint_ref'], $issue['assignee_email'], $issue['parent_key']);
            $issueIds[$key] = DB::table('issues')->insertGetId($issue + [
                'project_id' => $id,
                'sprint_id' => $sprintRef === null ? null : $sprintIds[$sprintRef],
                'assignee_id' => $assignee?->active ? $assignee->user_id : null,
                'reporter_id' => $actor,
                'number' => $number++,
                'position' => $position++,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }
        foreach ($input['issues'] as $issue) {
            $parent = $issue['parent_key'] ?? null;
            if ($parent !== null) {
                DB::table('issues')->where('project_id', $id)->where('id', $issueIds[$issue['key']])
                    ->update(['parent_id' => $issueIds[$parent]]);
            }
        }

        $edges = $input['dependencies'] ?? [];
        foreach ($edges as $edge) {
            DB::table('issue_dependencies')->insert([
                'project_id' => $id,
                'issue_id' => $issueIds[$edge['issue_key']],
                'depends_on_id' => $issueIds[$edge['depends_on_key']],
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }

        $entries = $input['time_entries'] ?? [];
        foreach ($entries as $entry) {
            $issue = $issueIds[$entry['issue_key']];
            $author = $members->get(mb_strtolower($entry['author_email'] ?? ''));
            unset($entry['issue_key'], $entry['author_email']);
            DB::table('work_logs')->insert($entry + [
                'issue_id' => $issue,
                'user_id' => $author?->user_id,
                'hourly_cost' => $project->hourly_cost,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }
        DB::table('projects')->where('id', $id)->update(['next_issue_number' => $number]);

        return [
            'issues_created' => count($issueIds),
            'sprints_created' => count($sprintIds),
            'dependencies_created' => count($edges),
            'time_entries_created' => count($entries),
        ];
    }

    private function parseJson(string $text): array
    {
        try {
            $result = json_decode($text, true, 32, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            $this->invalid('El archivo JSON no tiene un formato válido.');
        }
        if (! is_array($result) || ! in_array($result['version'] ?? 1, [1, '1'], true)) {
            $this->invalid('Versión o estructura JSON no compatible.');
        }
        $this->validateCollectionSizes($result);
        if (array_is_list($result['issues'])) {
            foreach ($result['issues'] as $index => $issue) {
                if (is_array($issue) && ! isset($issue['key'])) {
                    $result['issues'][$index]['key'] = 'row-'.($index + 1);
                }
            }
        }

        return $result;
    }

    private function parseCsv(string $text): array
    {
        $stream = fopen('php://temp', 'w+b');
        try {
            fwrite($stream, $text);
            rewind($stream);
            $header = fgetcsv($stream, escape: '');
            if (! is_array($header)) {
                $this->invalid('El archivo CSV está vacío.');
            }
            $header = array_map(fn (?string $value): string => strtolower(trim($value ?? '')), $header);
            if (! in_array('title', $header, true) || array_diff($header, self::CSV_COLUMNS) || count($header) !== count(array_unique($header))) {
                $this->invalid('Usa las columnas de la exportación CSV. La columna title es obligatoria.');
            }

            $issues = [];
            $edges = [];
            while (($cells = fgetcsv($stream, escape: '')) !== false) {
                if ($cells === [null]) {
                    continue;
                }
                if (count($cells) !== count($header)) {
                    $this->invalid('La fila '.(count($issues) + 2).' tiene un número de columnas incorrecto.');
                }
                if (count($issues) >= self::MAX_ISSUES) {
                    $this->invalid('El archivo contiene más de '.self::MAX_ISSUES.' incidencias.');
                }

                $columns = array_combine($header, array_map($this->restoreCsv(...), $cells));
                $key = ($columns['key'] ?? '') !== '' ? $columns['key'] : 'row-'.(count($issues) + 1);
                foreach (explode('|', $columns['dependencies'] ?? '') as $prerequisite) {
                    if ($prerequisite !== '') {
                        if (count($edges) >= self::MAX_DEPENDENCIES) {
                            $this->invalid('El archivo contiene más de '.self::MAX_DEPENDENCIES.' dependencias.');
                        }
                        $edges[] = ['issue_key' => $key, 'depends_on_key' => $prerequisite];
                    }
                }
                unset($columns['dependencies']);
                $issue = array_filter($columns, fn (?string $value): bool => $value !== '' && $value !== null);
                $issue['key'] = $key;
                $issues[] = $issue;
            }

            return ['issues' => $issues, 'dependencies' => $edges];
        } finally {
            fclose($stream);
        }
    }

    private function validateCollectionSizes(array $input): void
    {
        $limits = [
            'issues' => self::MAX_ISSUES,
            'sprints' => self::MAX_SPRINTS,
            'dependencies' => self::MAX_DEPENDENCIES,
            'time_entries' => self::MAX_ENTRIES,
        ];
        foreach ($limits as $field => $limit) {
            if ($field !== 'issues' && ! array_key_exists($field, $input)) {
                continue;
            }
            $rows = $input[$field] ?? null;
            if (! is_array($rows) || ! array_is_list($rows) || count($rows) > $limit) {
                $this->invalid('El archivo debe contener una lista de hasta '.$limit.' elementos en '.$field.'.');
            }
        }
    }

    private function validate(array $input): array
    {
        array_walk_recursive($input, function (mixed $value): void {
            if (is_string($value) && str_contains($value, "\0")) {
                $this->invalid('El archivo contiene caracteres nulos.');
            }
        });
        $ref = ['string', 'max:80', 'regex:/\A[A-Za-z0-9][A-Za-z0-9_.-]*\z/'];
        $validated = Validator::make($input, [
            'issues' => ['present', 'array', 'list', 'max:'.self::MAX_ISSUES],
            'issues.*' => ['required', 'array:key,title,type,status,priority,description,estimate_hours,start_date,due_date,parent_key,sprint_ref,assignee_email'],
            'issues.*.key' => ['required', ...$ref, 'distinct:strict'],
            'issues.*.title' => ['required', 'string', 'max:200'],
            'issues.*.type' => ['sometimes', 'required', Rule::in(ProjectData::ISSUE_TYPES)],
            'issues.*.status' => ['sometimes', 'required', Rule::in(ProjectData::STATUSES)],
            'issues.*.priority' => ['sometimes', 'required', Rule::in(ProjectData::PRIORITIES)],
            'issues.*.description' => ['nullable', 'string', 'max:10000'],
            'issues.*.estimate_hours' => ['sometimes', 'required', 'numeric', 'decimal:0,2', 'min:0', 'max:99999.99'],
            'issues.*.start_date' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:0001-01-01'],
            'issues.*.due_date' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:0001-01-01'],
            'issues.*.parent_key' => ['nullable', ...$ref],
            'issues.*.sprint_ref' => ['nullable', ...$ref],
            'issues.*.assignee_email' => ['nullable', 'email', 'max:254'],
            'sprints' => ['sometimes', 'array', 'list', 'max:'.self::MAX_SPRINTS],
            'sprints.*' => ['required', 'array:ref,name,goal,status,start_date,end_date'],
            'sprints.*.ref' => ['required', ...$ref, 'distinct:strict'],
            'sprints.*.name' => ['required', 'string', 'max:120'],
            'sprints.*.goal' => ['nullable', 'string', 'max:5000'],
            'sprints.*.status' => ['sometimes', 'required', Rule::in(ProjectData::SPRINT_STATUSES)],
            'sprints.*.start_date' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:0001-01-01'],
            'sprints.*.end_date' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:0001-01-01'],
            'dependencies' => ['sometimes', 'array', 'list', 'max:'.self::MAX_DEPENDENCIES],
            'dependencies.*' => ['required', 'array:issue_key,depends_on_key'],
            'dependencies.*.issue_key' => ['required', ...$ref],
            'dependencies.*.depends_on_key' => ['required', ...$ref],
            'time_entries' => ['sometimes', 'array', 'list', 'max:'.self::MAX_ENTRIES],
            'time_entries.*' => ['required', 'array:issue_key,author_email,hours,work_date,note,hourly_cost'],
            'time_entries.*.issue_key' => ['required', ...$ref],
            'time_entries.*.author_email' => ['nullable', 'email', 'max:254'],
            'time_entries.*.hours' => ['required', 'numeric', 'decimal:0,2', 'min:0.01', 'max:24'],
            'time_entries.*.work_date' => ['required', 'date_format:Y-m-d', 'after_or_equal:0001-01-01', 'before_or_equal:'.now(config('meridiano.timezone'))->toDateString()],
            'time_entries.*.note' => ['nullable', 'string', 'max:2000'],
            'time_entries.*.hourly_cost' => ['sometimes', 'required', 'numeric', 'decimal:0,2', 'min:0', 'max:99999999.99'],
        ])->stopOnFirstFailure()->validate();

        $issues = collect($validated['issues'])->keyBy('key');
        $sprints = collect($validated['sprints'] ?? [])->keyBy('ref');
        foreach ($issues as $key => $issue) {
            $this->data->validDates($issue['start_date'] ?? null, $issue['due_date'] ?? null, 'data');
            $type = $issue['type'] ?? 'task';
            $parent = $issue['parent_key'] ?? null;
            $expected = match ($type) {
                'task' => 'epic',
                'subtask' => 'task',
                default => null,
            };
            $parentType = $issues->has($parent) ? ($issues->get($parent)['type'] ?? 'task') : null;
            if (($parent === null && $type === 'subtask') || ($parent !== null && ($expected === null || $parentType !== $expected))) {
                $this->invalid('Jerarquía no válida para la incidencia '.$key.'.');
            }
            $sprint = $issue['sprint_ref'] ?? null;
            if ($sprint !== null && ! $sprints->has($sprint)) {
                $this->invalid('Sprint no definido para la incidencia '.$key.'.');
            }
        }
        foreach ($sprints as $sprint) {
            $this->data->validDates($sprint['start_date'] ?? null, $sprint['end_date'] ?? null, 'data');
        }

        $graph = new DependencyGraph;
        $references = array_flip($issues->keys()->all());
        foreach ($validated['dependencies'] ?? [] as $edge) {
            $issue = $edge['issue_key'];
            $prerequisite = $edge['depends_on_key'];
            if (! isset($references[$issue], $references[$prerequisite]) || ! $graph->tryAdd($references[$issue], $references[$prerequisite])) {
                $this->invalid('Una dependencia contiene referencias inválidas, está duplicada o crea un ciclo.');
            }
        }
        foreach ($validated['time_entries'] ?? [] as $entry) {
            if (! $issues->has($entry['issue_key'])) {
                $this->invalid('Un parte de horas referencia una incidencia inexistente.');
            }
        }

        return $validated;
    }

    private function protectCsv(string $value): string
    {
        return $this->csvNeedsProtection($value) ? "'".$value : $value;
    }

    private function restoreCsv(?string $value): string
    {
        $value ??= '';
        $remaining = substr($value, 1);

        return str_starts_with($value, "'") && $this->csvNeedsProtection($remaining) ? $remaining : $value;
    }

    private function csvNeedsProtection(string $value): bool
    {
        return str_starts_with($value, "'") || preg_match('/\A(?:[\t\r\n]|[\x00-\x20]*[=+@-])/u', $value) === 1;
    }

    private function invalid(string $message): never
    {
        throw ValidationException::withMessages(['data' => [$message]]);
    }
}
