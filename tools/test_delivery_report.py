import json
import unittest
from pathlib import Path

from delivery_report import blockers, report


class DeliveryReportTest(unittest.TestCase):
    def setUp(self):
        self.data = json.loads(Path(__file__).with_name("example.json").read_text(encoding="utf-8"))

    def ranking(self):
        issues = {issue["key"]: issue for issue in self.data["issues"]}
        return blockers(issues, self.data["dependencies"])

    def test_effort_and_historical_rates(self):
        result = report(self.data)
        self.assertIn("6.50 h logged / 12.00 h estimated", result)
        self.assertIn("EUR 295.00 spent / 1000.00 planned", result)
        self.assertIn("EUR 705.00", result)

    def test_round_once_after_summing_all_entries(self):
        self.data["project"]["budget"] = 0
        for entry in self.data["time_entries"]:
            entry.update(hours=0.25, hourly_cost=1.02)
        self.assertIn("EUR -0.51", report(self.data))

    def test_diamond_counts_release_once_and_excludes_finished_design(self):
        self.assertEqual(self.ranking(), [("APP-2", 3, 2)])

    def test_two_checks_must_both_finish_before_release(self):
        self.data["issues"][1]["status"] = "done"
        self.assertEqual(self.ranking(), [("APP-3", 1, 0), ("APP-4", 1, 0)])
        self.data["issues"][2]["status"] = "done"
        self.assertEqual(self.ranking(), [("APP-4", 1, 1)])

    def test_finished_checks_stop_dependency_propagation(self):
        self.data["issues"][2]["status"] = "done"
        self.data["issues"][3]["status"] = "done"
        self.assertEqual(self.ranking(), [])

    def test_rejects_bad_edges(self):
        for key in ["APP-5", "APP-1", "unknown"]:
            with self.subTest(key=key), self.assertRaises(ValueError):
                self.data["dependencies"].append({"issue_key": "APP-2", "depends_on_key": key})
                try:
                    report(self.data)
                finally:
                    self.data["dependencies"].pop()

    def test_no_partial_results_for_invalid_time_entries(self):
        for change in [{"issue_key": "unknown"}, {"hours": -1}, {"hourly_cost": None}]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                self.data["time_entries"][0] = dict(issue_key="APP-1", hours=1, hourly_cost=10) | change
                report(self.data)
