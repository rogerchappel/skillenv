import { accessSync, constants } from 'node:fs';
import { delimiter, join } from 'node:path';

const SECTION_ALIASES = {
  requiredTools: ['required tools', 'tools', 'dependencies'],
  optionalTools: ['optional tools'],
  environment: ['environment variables', 'env vars', 'configuration'],
  approvals: ['approval requirements', 'approvals', 'external actions'],
  sideEffects: ['side-effect boundaries', 'side effects', 'side effects and safety'],
  inputs: ['inputs', 'required inputs']
};
const SUPPORTED_SECTIONS = new Set(Object.values(SECTION_ALIASES).flat().map(normalizeHeading));

const LIVE_ACTION_PATTERN = /\b(?:push(?:es|ed|ing)?|publish(?:es|ed|ing)?|deploy(?:s|ed|ing)?|delet(?:e|es|ed|ing)|merg(?:e|es|ed|ing)|send(?:s|ing)?|sent|charg(?:e|es|ed|ing)|transfer(?:s|red|ring)?|(?:write|writes|writing|wrote|written)\s+to|post(?:s|ed|ing)?\s+to|creat(?:e|es|ed|ing)\s+tickets?|updat(?:e|es|ed|ing)\s+crm)\b/i;
const APPROVAL_PATTERN = /\b(approval|approve|explicit consent|dry-run|dry run|confirm before|read-only by default)\b/i;
const NEGATED_APPROVAL_PATTERN = /\b(?:approval|explicit consent)\s+(?:is\s+)?(?:not\s+required|not\s+needed|unnecessary|waived)|\bno\s+(?:approval|explicit consent)(?:\s+(?:is\s+)?(?:required|needed))?|\bwithout\s+(?:approval|explicit consent)|\b(?:approval|explicit consent)\s+(?:was|has been|had been)\s+(?:denied|refused|rejected)\b|\b(?:denied|refused|rejected)\s+(?:approval|explicit consent)\b|\bdo\s+not\s+approve\b/gi;
const PROHIBITION_PATTERN = /\b(never|must not|do not|don't|cannot|can't|prohibit(?:ed|s)?|read-only|read only|no writes?|without writing)\b/i;

export function auditSkill(markdown, options = {}) {
  const sections = parseSections(markdown);
  const requirements = extractRequirements(sections);
  const findings = [];

  for (const tool of requirements.requiredTools) {
    if (!hasCommand(tool, options.pathEnv)) {
      findings.push({
        level: 'error',
        code: 'missing-tool',
        message: `Required tool '${tool}' was not found on PATH.`
      });
    }
  }

  for (const envName of requirements.envVars) {
    if (!options.env || !Object.prototype.hasOwnProperty.call(options.env, envName)) {
      findings.push({
        level: 'error',
        code: 'missing-env',
        message: `Required environment variable '${envName}' is not set.`
      });
    }
  }

  if (requirements.requiredTools.length === 0) {
    findings.push({
      level: 'warn',
      code: 'no-required-tools',
      message: 'No required tools were declared.'
    });
  }

  if (requirements.approvals.length === 0) {
    findings.push({
      level: 'warn',
      code: 'no-approvals',
      message: 'No approval requirements were declared.'
    });
  }

  const boundaries = [...requirements.approvals, ...requirements.sideEffects];
  const boundaryText = boundaries.join('\n');
  const nonNegatedBoundaryText = boundaryText.replace(NEGATED_APPROVAL_PATTERN, ' ');
  const hasDeclaredBoundary = boundaries.some(hasAffirmativeApprovalBoundary) || PROHIBITION_PATTERN.test(nonNegatedBoundaryText);
  const unsafeLiveAction = LIVE_ACTION_PATTERN.test(stripCode(markdown)) && !hasDeclaredBoundary;
  if (unsafeLiveAction) {
    findings.push({
      level: 'error',
      code: 'unsafe-live-action',
      message: 'Live-action wording appears without clear approval or dry-run boundaries.'
    });
  }

  const status = findings.some((finding) => finding.level === 'error')
    ? 'fail'
    : findings.some((finding) => finding.level === 'warn')
      ? 'warn'
      : 'pass';

  return {
    filePath: options.filePath || null,
    status,
    requirements,
    findings
  };
}

function hasAffirmativeApprovalBoundary(declaration) {
  return APPROVAL_PATTERN.test(declaration.replace(NEGATED_APPROVAL_PATTERN, ' '));
}

export function parseSections(markdown) {
  const sections = {};
  let current = 'preamble';
  let currentDepth = 0;
  let currentSupported = false;
  let fence = null;
  sections[current] = [];

  const lines = markdown.split(/\r?\n/);
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    if (fence) {
      sections[current].push(line);
      if (isClosingFence(line, fence)) fence = null;
      continue;
    }

    const openingFence = parseOpeningFence(line);
    if (openingFence) {
      fence = openingFence;
      sections[current].push(line);
      continue;
    }

    const heading = line.match(/^ {0,3}(#{1,6})\s+(.+?)\s*$/);
    if (heading) {
      const depth = heading[1].length;
      if (!currentSupported || depth <= currentDepth) {
        current = normalizeHeading(heading[2]);
        currentDepth = depth;
        currentSupported = SUPPORTED_SECTIONS.has(current);
        sections[current] ||= [];
      }
      continue;
    }

    const underline = lines[lineIndex + 1];
    const setext = underline?.match(/^ {0,3}(=+|-+)[ \t]*$/);
    const setextLabel = line.match(/^ {0,3}(\S.*?)[ \t]*$/);
    if (setext && setextLabel && !/^ {0,3}(?:#{1,6}(?:[ \t]|$)|(?:(?:\*[ \t]*){3,}|(?:_[ \t]*){3,}|(?:-[ \t]*){3,}))/.test(line)) {
      const depth = setext[1][0] === '=' ? 1 : 2;
      if (!currentSupported || depth <= currentDepth) {
        current = normalizeHeading(setextLabel[1]);
        currentDepth = depth;
        currentSupported = SUPPORTED_SECTIONS.has(current);
        sections[current] ||= [];
      }
      lineIndex += 1;
      continue;
    }
    sections[current].push(line);
  }

  return Object.fromEntries(
    Object.entries(sections).map(([key, lines]) => [key, lines.join('\n').trim()])
  );
}

function parseOpeningFence(line) {
  const match = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
  if (!match || (match[1][0] === '`' && match[2].includes('`'))) return null;
  return { marker: match[1][0], length: match[1].length };
}

function isClosingFence(line, fence) {
  const match = line.match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/);
  return Boolean(
    match &&
    match[1][0] === fence.marker &&
    match[1].length >= fence.length
  );
}

function stripFencedCode(markdown) {
  const lines = [];
  let fence = null;

  for (const line of markdown.split(/\r?\n/)) {
    if (fence) {
      if (isClosingFence(line, fence)) fence = null;
      continue;
    }

    fence = parseOpeningFence(line);
    if (!fence) lines.push(line);
  }

  return lines.join('\n');
}

function stripCode(markdown) {
  return stripInlineCode(stripFencedCode(markdown));
}

function stripInlineCode(markdown) {
  return markdown.replace(/(`+)([\s\S]*?)\1(?!`)/g, (span, opening, content, offset) => {
    const before = markdown[offset - 1];
    return before === '`' || content.includes(opening) ? span : ' ';
  });
}

export function extractRequirements(sections) {
  const read = (name) => {
    const aliases = SECTION_ALIASES[name] || [name];
    const parts = aliases.map((alias) => sections[normalizeHeading(alias)]).filter(Boolean);
    return stripFencedCode(parts.join('\n'));
  };

  return {
    requiredTools: unique(extractListItems(read('requiredTools')).map(cleanCommand).filter(Boolean)),
    optionalTools: unique(extractListItems(read('optionalTools')).map(cleanCommand).filter(Boolean)),
    envVars: unique(extractEnvVars(read('environment'))),
    inputs: unique(extractListItems(read('inputs'))),
    approvals: unique(extractListItems(read('approvals'))),
    sideEffects: unique(extractListItems(read('sideEffects')))
  };
}

export function formatTextReport(report) {
  const lines = [
    `skillenv ${report.status.toUpperCase()} ${report.filePath || ''}`.trim(),
    `required tools: ${report.requirements.requiredTools.join(', ') || 'none declared'}`,
    `env vars: ${report.requirements.envVars.join(', ') || 'none declared'}`
  ];

  for (const finding of report.findings) {
    lines.push(`${finding.level.toUpperCase()} ${finding.code}: ${finding.message}`);
  }

  return lines.join('\n');
}

export function formatSarifReport(reports) {
  const rules = new Map();
  const results = [];
  for (const report of reports) for (const finding of report.findings) {
    if (!rules.has(finding.code)) rules.set(finding.code, { id: finding.code, shortDescription: { text: finding.code } });
    results.push({ ruleId: finding.code, level: finding.level === 'error' ? 'error' : 'warning',
      message: { text: finding.message }, locations: [{ physicalLocation: { artifactLocation: { uri: report.filePath } } }],
      properties: { skillenvLevel: finding.level } });
  }
  return { $schema: 'https://json.schemastore.org/sarif-2.1.0.json', version: '2.1.0',
    runs: [{ tool: { driver: { name: 'skillenv', rules: [...rules.values()] } }, results }] };
}

function normalizeHeading(value) {
  return value.toLowerCase().replace(/[`*_]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

function extractListItems(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.match(/^\s*(?:[-*+]|\d+[.)])\s+(.*)$/)?.[1]?.trim())
    .filter(Boolean);
}

function extractEnvVars(text) {
  const names = new Set();
  for (const item of extractListItems(text)) {
    if (!/\brequired\b/i.test(item)) continue;
    const match = item.match(/`?([A-Z][A-Z0-9_]{2,})`?/);
    if (match) names.add(match[1]);
  }
  return [...names];
}

function cleanCommand(value) {
  const match = value.match(/`([^`]+)`/);
  const raw = (match ? match[1] : value).trim();
  return raw.split(/\s+/)[0].replace(/[,:;.]+$/, '');
}

function hasCommand(command, pathEnv = process.env.PATH || '') {
  if (!command || command.includes('/')) return false;
  for (const pathPart of pathEnv.split(delimiter)) {
    if (!pathPart) continue;
    try {
      accessSync(join(pathPart, command), constants.X_OK);
      return true;
    } catch {
      // Keep scanning PATH.
    }
  }
  return false;
}

function unique(values) {
  return [...new Set(values)];
}
