# Delivery report

Run this read-only report on a Meridiano **JSON export** with Python 3.10+ and the standard library. The sample contains a fictitious app release. From the repository root, run

```sh
python3 tools/delivery_report.py tools/example.json
python3 -B -m unittest discover -s tools -p 'test_*.py'
```

**What should the team finish first?** In the sample, APP-2 is the API deployment. Completing it frees both mobile checks. The store release still depends on those checks, so the report counts three downstream issues and two immediate unlocks.

- Effort compares hours logged so far with the sum of all issue estimates, including completed work.
- Cost uses each entry’s historical hourly rate. The report rounds the total to cents, then subtracts it from the project budget. A negative balance indicates overspend.
- The ranking includes only open prerequisites that have no unfinished prerequisites of their own. It follows explicit dependencies through unfinished issues, counting each reachable issue once per row. Rows can overlap. A dependency is clear only when its status is `done`.

Use a full v1 export from **Importar y exportar**. CSV lacks the cost data. Keep real exports private because they can include email addresses and rates.

See the [Kubernetes Job example](k8s/README.md) to run this same report on the synthetic data in a disposable pod.
