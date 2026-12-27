#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { auditSkill, formatSarifReport, formatTextReport } from '../src/index.js';

function usage() {
  return `Usage: skillenv [--json|--sarif] [--strict] <SKILL.md...>

Options:
  --json     Emit JSON instead of text
  --sarif    Emit SARIF 2.1.0 for code scanning
  --strict   Treat warnings as failures
  --help     Show this help`;
}

const args = process.argv.slice(2);
const knownOptions = new Set(['--json', '--sarif', '--strict', '--help', '-h']);
const unknownOption = args.find((arg) => arg.startsWith('-') && !knownOptions.has(arg));

if (unknownOption) {
  console.error(`Error: unknown option ${unknownOption}\n\n${usage()}`);
  process.exit(2);
}

const json = args.includes('--json');
const sarif = args.includes('--sarif');
const strict = args.includes('--strict');
const help = args.includes('--help') || args.includes('-h');
const paths = args.filter((arg) => !knownOptions.has(arg));

if (help) {
  console.log(usage());
  process.exit(0);
}

if (paths.length === 0) {
  console.error(usage());
  process.exit(2);
}

if (json && sarif) {
  console.error('Error: --json and --sarif cannot be used together');
  process.exit(2);
}

let reports;
let failedInput;
try {
  reports = paths.map((inputPath) => {
    failedInput = inputPath;
    const filePath = resolve(inputPath);
    const body = readFileSync(filePath, 'utf8');
    return auditSkill(body, { filePath, env: process.env });
  });
} catch (error) {
  console.error(`Error: cannot read input ${failedInput}: ${error.message}`);
  process.exit(2);
}

if (sarif) {
  console.log(JSON.stringify(formatSarifReport(reports), null, 2));
} else if (json) {
  console.log(JSON.stringify({ reports }, null, 2));
} else {
  console.log(reports.map(formatTextReport).join('\n\n'));
}

const hasFailures = reports.some((report) => report.status === 'fail');
const hasWarnings = reports.some((report) => report.status === 'warn');
process.exitCode = hasFailures || (strict && hasWarnings) ? 1 : 0;
