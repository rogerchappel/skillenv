# SARIF output

`skillenv --sarif path/to/SKILL.md [another/SKILL.md ...]` emits a SARIF 2.1.0 document on stdout. It uses the same checks and exit codes as text and JSON output (0 success, 1 findings, 2 usage or unreadable input); diagnostics remain on stderr. `--sarif` and `--json` are mutually exclusive. `--strict` changes warning exit status, not SARIF severity. No file is written implicitly.

The single run identifies `skillenv`; each distinct finding code is a rule ID. Results preserve finding messages, map `error` to SARIF `error` and `warn` to `warning`, and include the original level as `properties.skillenvLevel`. Artifact URIs are absolute paths resolved from the caller's working directory. Multi-file result ordering follows input and finding order. A clean audit has an empty results array. SARIF contains no environment variable values.
