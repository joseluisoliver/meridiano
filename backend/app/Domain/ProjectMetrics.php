<?php

namespace App\Domain;

use Illuminate\Support\Collection;
use stdClass;

final class ProjectMetrics
{
    public function summarize(stdClass $project, Collection $issues, Collection $sprints, Collection $entries): array
    {
        $estimated = round($issues->sum('estimate_hours'), 2);
        $actual = round($entries->sum('hours'), 2);
        $cost = round($entries->sum(fn (array $entry): float => $entry['hours'] * $entry['hourly_cost']), 2);
        $revenue = (float) $project->revenue;
        $budget = (float) $project->budget;
        $profit = round($revenue - $cost, 2);
        $statusCounts = array_replace(array_fill_keys(ProjectData::STATUSES, 0), $issues->countBy('status')->all());
        $bySprint = $issues->whereNotNull('sprint_id')->groupBy('sprint_id');
        $daily = $entries->groupBy('work_date')->sortKeys()
            ->map(fn (Collection $entries, string $date): array => [
                'date' => $date,
                'hours' => round($entries->sum('hours'), 2),
            ])->values();

        return [
            'estimated_hours' => $estimated,
            'actual_hours' => $actual,
            'variance_hours' => round($actual - $estimated, 2),
            'cost' => $cost,
            'budget' => $budget,
            'revenue' => $revenue,
            'profit' => $profit,
            'margin_percent' => $revenue > 0 ? round($profit * 100 / $revenue, 2) : null,
            'budget_variance' => round($cost - $budget, 2),
            'status_counts' => $statusCounts,
            'hours_by_day' => $daily,
            'sprint_hours' => $sprints->map(function (array $sprint) use ($bySprint): array {
                $issues = $bySprint->get($sprint['id'], collect());

                return [
                    'id' => $sprint['id'],
                    'name' => $sprint['name'],
                    'estimated_hours' => round($issues->sum('estimate_hours'), 2),
                    'actual_hours' => round($issues->sum('actual_hours'), 2),
                ];
            }),
            'issue_count' => $issues->count(),
        ];
    }
}
