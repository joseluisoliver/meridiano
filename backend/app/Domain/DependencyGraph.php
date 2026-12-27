<?php

namespace App\Domain;

final class DependencyGraph
{
    /** @param iterable<array{issue_id:int,depends_on_id:int}> $edges */
    public function __construct(iterable $edges = [])
    {
        foreach ($edges as $edge) {
            $this->edges[$edge['issue_id']][$edge['depends_on_id']] = true;
        }
    }

    /** @var array<int, array<int, true>> */
    private array $edges = [];

    public function tryAdd(int $issue, int $prerequisite): bool
    {
        if ($issue === $prerequisite || isset($this->edges[$issue][$prerequisite])) {
            return false;
        }

        $visited = [];
        $pending = [$prerequisite];
        while ($pending) {
            $next = array_pop($pending);
            if ($next === $issue) {
                return false;
            }
            if (! isset($visited[$next])) {
                $visited[$next] = true;
                foreach ($this->edges[$next] ?? [] as $following => $exists) {
                    $pending[] = $following;
                }
            }
        }

        $this->edges[$issue][$prerequisite] = true;

        return true;
    }
}
