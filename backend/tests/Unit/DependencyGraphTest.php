<?php

namespace Tests\Unit;

use App\Domain\DependencyGraph;
use PHPUnit\Framework\TestCase;

final class DependencyGraphTest extends TestCase
{
    public function test_rejects_duplicate_self_and_transitive_cycles_without_mutating_the_graph(): void
    {
        $graph = new DependencyGraph([
            ['issue_id' => 3, 'depends_on_id' => 2],
            ['issue_id' => 2, 'depends_on_id' => 1],
        ]);

        self::assertFalse($graph->tryAdd(1, 3));
        self::assertFalse($graph->tryAdd(2, 1));
        self::assertFalse($graph->tryAdd(2, 2));
        self::assertTrue($graph->tryAdd(3, 1));
        self::assertTrue($graph->tryAdd(4, 3));
        self::assertFalse($graph->tryAdd(1, 4));
    }
}
