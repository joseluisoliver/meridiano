"""Summarize effort, cost and actionable dependencies in a Meridiano JSON export."""

import argparse
import json
import re
from decimal import Decimal, ROUND_HALF_UP
from graphlib import CycleError, TopologicalSorter
from pathlib import Path


def amount(row, field):
    value = row[field]
    if type(value) not in (int, float, Decimal):
        raise ValueError(f"{field} must be a number")
    number = Decimal(str(value))
    if not number.is_finite() or number < 0:
        raise ValueError(f"{field} must be finite and non-negative")
    return number


def blockers(issues, dependencies):
    """Rank actionable prerequisites by distinct unfinished work downstream."""
    needs = {key: set() for key in issues}
    for edge in dependencies:
        key, prerequisite = edge["issue_key"], edge["depends_on_key"]
        if key not in issues or prerequisite not in issues:
            raise ValueError("unknown issue in dependencies")
        if prerequisite in needs[key]:
            raise ValueError("duplicate dependency")
        needs[key].add(prerequisite)

    try:
        order = list(TopologicalSorter(needs).static_order())
    except CycleError as exc:
        raise ValueError("dependency cycle") from exc

    unfinished = {key for key, issue in issues.items() if issue["status"] != "done"}
    downstream = {key: set() for key in unfinished}
    immediate = dict.fromkeys(unfinished, 0)
    for key in reversed(order):
        if key not in unfinished:
            continue
        pending = needs[key] & unfinished
        for parent in pending:
            downstream[parent].add(key)
            downstream[parent].update(downstream[key])
            if len(pending) == 1:
                immediate[parent] += 1

    roots = [key for key in unfinished if downstream[key] and needs[key].isdisjoint(unfinished)]
    roots.sort(key=lambda key: (-len(downstream[key]), -immediate[key], key))
    return [(key, len(downstream[key]), immediate[key]) for key in roots]


def report(data):
    if data["version"] != 1 or isinstance(data["version"], bool):
        raise ValueError("expected a Meridiano v1 export")
    for field in ("issues", "time_entries", "dependencies"):
        if not isinstance(data[field], list):
            raise ValueError(f"{field} must be a list")

    budget = amount(data["project"], "budget")
    issues = {}
    estimate = Decimal(0)
    for issue in data["issues"]:
        key = issue["key"]
        if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_.-]*", key) or key in issues:
            raise ValueError("invalid or duplicate issue key")
        if issue["status"] not in ("todo", "in_progress", "review", "done"):
            raise ValueError(f"unknown status for {key}")
        issues[key] = issue
        estimate += amount(issue, "estimate_hours")

    hours = cost = Decimal(0)
    for entry in data["time_entries"]:
        if entry["issue_key"] not in issues:
            raise ValueError("unknown issue in time entries")
        duration = amount(entry, "hours")
        hours += duration
        cost += duration * amount(entry, "hourly_cost")
    cost = cost.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    lines = [
        f"Effort   {hours:.2f} h logged / {estimate:.2f} h estimated",
        f"Budget   EUR {cost:.2f} spent / {budget:.2f} planned",
        f"Balance  EUR {budget - cost:.2f}",
        "",
        "Open prerequisites with no unfinished dependencies",
    ]
    ranked = blockers(issues, data["dependencies"])
    for key, affected, released in ranked:
        lines.append(f"  {key}   {affected} downstream, {released} unblocked on completion")
    if not ranked:
        lines.append("  None")
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("export", type=Path, help="Meridiano v1 JSON file")
    args = parser.parse_args()
    try:
        with args.export.open(encoding="utf-8-sig") as source:
            print(report(json.load(source, parse_float=Decimal)))
    except KeyError as exc:
        parser.error(f"missing field {exc}")
    except (OSError, ValueError, TypeError, ArithmeticError, RecursionError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
