<?php

namespace App\Http\Controllers;

use App\Domain\ProjectData;
use App\Domain\ProjectTransfer;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

final class ProjectTransferController
{
    public function __construct(
        private readonly ProjectData $data,
        private readonly ProjectTransfer $transfer,
    ) {}

    public function export(Request $request, int $project): JsonResponse|StreamedResponse
    {
        $this->data->access($request, $project);
        $input = $request->validate(['format' => ['sometimes', Rule::in(['json', 'csv'])]]);
        [$name, $snapshot] = DB::transaction(function () use ($request, $project): array {
            $current = $this->data->access($request, $project, lock: true);

            return [strtolower($current->key).'-meridiano', $this->transfer->snapshot($current)];
        });

        if (($input['format'] ?? 'json') === 'csv') {
            return response()->streamDownload(function () use ($snapshot): void {
                $stream = fopen('php://output', 'wb');
                try {
                    $this->transfer->writeCsv($stream, $snapshot);
                } finally {
                    fclose($stream);
                }
            }, $name.'.csv', ['Content-Type' => 'text/csv; charset=UTF-8']);
        }

        return response()->json($snapshot, headers: [
            'Content-Disposition' => 'attachment; filename="'.$name.'.json"',
        ], options: JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
    }

    public function import(Request $request, int $project): JsonResponse
    {
        $this->data->access($request, $project, 'manager');
        $input = $request->validate([
            'format' => ['required', Rule::in(['json', 'csv'])],
            'data' => ['required', 'string', 'max:'.ProjectTransfer::MAX_BYTES],
        ]);
        $archive = $this->transfer->parse($input['format'], $input['data']);

        $result = DB::transaction(function () use ($request, $project, $input, $archive): array {
            $current = $this->data->access($request, $project, 'manager', lock: true);
            $user = (int) $request->user()->id;
            $result = $this->transfer->save($current, $user, $archive);
            $this->data->audit($project, $user, 'import', $project, 'imported', $result + ['format' => $input['format']]);

            return $result;
        });

        return response()->json($result, 201);
    }
}
