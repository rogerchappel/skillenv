# SARIF output contract (planned)

This document specifies the contract for a future `skillenv --sarif` mode. It is
not implemented yet; current CLI output remains text or JSON.

## Invocation and stream behavior

The planned invocation is:

```sh
skillenv --sarif path/to/SKILL.md [another/SKILL.md ...] > skillenv.sarif
```

`--sarif` selects SARIF 2.1.0 JSON on stdout, using the same file inputs,
preflight checks, and exit codes as the existing report modes: 0 for success,
1 for failed findings, and 2 for usage or unreadable-input errors. Diagnostics
remain on stderr. The option is mutually exclusive with `--json`; `--strict`
continues to promote warnings to exit 1. No file is written implicitly.

## SARIF document

The top-level object has `version: "2.1.0"`, the OASIS SARIF 2.1.0 schema URI
in `$schema`, and one `runs` entry. That run identifies `skillenv` in
`tool.driver.name` and maps each distinct finding code to a `reportingDescriptor`
in `tool.driver.rules`. Findings are represented as `results` with:

- `ruleId`: the existing stable finding `code` (for example `missing-env`).
- `level`: `error` for findings whose skillenv level is `error`; `warning` for
  `warn`. No informational findings are currently emitted.
- `message.text`: the existing finding message, without rewriting its meaning.
- `locations[0].physicalLocation.artifactLocation.uri`: the input file path.
  The future implementation must choose and document a consistent URI base;
  relative paths should remain relative to the caller's working directory.
- `properties.skillenvLevel`: the original `error` or `warn` value, preserving
  skillenv terminology for consumers.

A run contains an empty `results` array when no findings exist. Multi-input
invocations produce results for each input in input order. SARIF output must
not include environment variable values or other secret values; the current
checks inspect names only.

## Severity mapping

| skillenv finding level | SARIF result level |
| --- | --- |
| `error` | `error` |
| `warn` | `warning` |

SARIF levels describe finding severity, not process exit status. In particular,
`--strict` changes the exit status for warnings but does not relabel them as
errors.

## Compatibility and validation

The implementation must preserve existing text and `--json` behavior, keep
SARIF on stdout and diagnostics on stderr, and test schema version, rule IDs,
severity mapping, paths, multiple inputs, empty results, option conflicts, and
exit codes. Until this mode exists, automation must not assume `--sarif` is
accepted; use `--json` instead.
