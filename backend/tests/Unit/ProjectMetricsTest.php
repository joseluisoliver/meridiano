<?php

namespace Tests\Unit;

use App\Domain\ProjectMetrics;
use Illuminate\Support\Collection;
use PHPUnit\Framework\TestCase;

final class ProjectMetricsTest extends TestCase
{
    public function test_summarizes_hours_costs_and_profit_using_the_historical_cost_rate(): void
    {
        $metrics = (new ProjectMetrics)->summarize(
            (object) ['budget' => 300, 'revenue' => 400, 'hourly_cost' => 999],
            new Collection([
                ['estimate_hours' => 6, 'actual_hours' => 5.5, 'status' => 'done', 'sprint_id' => 3],
                ['estimate_hours' => 2.5, 'actual_hours' => 0, 'status' => 'review', 'sprint_id' => null],
            ]),
            new Collection([['id' => 3, 'name' => 'Primer sprint']]),
            new Collection([
                ['hours' => 3, 'hourly_cost' => 40, 'work_date' => '2025-01-02'],
                ['hours' => 2.5, 'hourly_cost' => 50, 'work_date' => '2025-01-01'],
            ]),
        );

        self::assertSame(-3.0, $metrics['variance_hours']);
        self::assertSame(245.0, $metrics['cost']);
        self::assertSame(155.0, $metrics['profit']);
        self::assertSame(38.75, $metrics['margin_percent']);
        self::assertSame(-55.0, $metrics['budget_variance']);
        self::assertSame(['todo' => 0, 'in_progress' => 0, 'review' => 1, 'done' => 1], $metrics['status_counts']);
        self::assertSame(['date' => '2025-01-01', 'hours' => 2.5], $metrics['hours_by_day']->first());
        self::assertSame(5.5, $metrics['sprint_hours']->first()['actual_hours']);
    }

    public function test_has_no_margin_when_income_is_zero(): void
    {
        $metrics = (new ProjectMetrics)->summarize((object) ['budget' => 0, 'revenue' => 0], collect(), collect(), collect());

        self::assertNull($metrics['margin_percent']);
        self::assertSame(0, $metrics['issue_count']);
    }
}
