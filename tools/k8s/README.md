# Kubernetes report demo

The Job runs the [delivery report](../README.md) once and writes the result to standard output. Kustomize builds a ConfigMap directly from the Python script and the fictitious [release](../example.json). Keep this example limited to synthetic data. A ConfigMap and pod logs can be readable by other users of a namespace.

From the repository root, render the two resources locally. This command works without a cluster.

```sh
kubectl kustomize tools
```

To run the example, use an existing local development cluster with a dedicated namespace named `sandbox`. Check the current context first. The pod needs the public Python image and requires neither the Meridiano backend nor database credentials.

```sh
kubectl config current-context
```

Only proceed if this is your local test cluster. Use the same checkout through cleanup so the generated ConfigMap name stays consistent.

```sh
kubectl -n sandbox apply -k tools
kubectl -n sandbox wait --for=condition=complete --timeout=130s job/meridiano-report-demo
kubectl -n sandbox logs job/meridiano-report-demo
kubectl -n sandbox delete -k tools --ignore-not-found
```

The [CI workflow](../../.github/workflows/ci.yml) starts a separate kind cluster, creates the namespace and compares the Job logs to the local result byte for byte. It deletes the cluster on exit.

Expect a balance of EUR 705 and two immediate unlocks for APP-2. The Job runs as a non-root user with a read-only filesystem, no Linux capabilities and no mounted service account token. It has a two-minute deadline. After ten minutes Kubernetes can remove the finished Job and pod. The delete command also removes the ConfigMap. Clean up before repeating the run.
