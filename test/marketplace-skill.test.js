const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const {
  normalizeSkillDirName,
  getSkillInstallCandidates,
  resolveSkillDirName,
  parseGithubSkillUrl,
  listCatalogSkills,
  isSkillInstalledByName,
  isSkillInstalled,
  enrichSkillMarket,
} = require('../src/main/skill-utils');

// ── normalizeSkillDirName ─────────────────────────────────────────────────────

test('normalizeSkillDirName accepts alphanumeric names', () => {
  assert.equal(normalizeSkillDirName('my-skill'), 'my-skill');
  assert.equal(normalizeSkillDirName('MySkill123'), 'MySkill123');
  assert.equal(normalizeSkillDirName('skill.v2'), 'skill.v2');
});

test('normalizeSkillDirName rejects names starting with dot', () => {
  assert.equal(normalizeSkillDirName('.hidden'), '');
  assert.equal(normalizeSkillDirName('.'), '');
});

test('normalizeSkillDirName rejects names with spaces or special characters', () => {
  assert.equal(normalizeSkillDirName('my skill'), '');
  assert.equal(normalizeSkillDirName('skill/name'), '');
  assert.equal(normalizeSkillDirName('skill@v1'), '');
  assert.equal(normalizeSkillDirName('skill#tag'), '');
});

test('normalizeSkillDirName returns empty for empty or null input', () => {
  assert.equal(normalizeSkillDirName(''), '');
  assert.equal(normalizeSkillDirName(null), '');
  assert.equal(normalizeSkillDirName(undefined), '');
});

test('normalizeSkillDirName trims whitespace before validating', () => {
  assert.equal(normalizeSkillDirName('  my-skill  '), 'my-skill');
});

// ── getSkillInstallCandidates ─────────────────────────────────────────────────

test('getSkillInstallCandidates returns name, repo-id, and slug from owner/slug id', () => {
  const candidates = getSkillInstallCandidates('alice/git-helper', 'Git Helper');
  assert.deepEqual(candidates, ['Git Helper', 'git-helper', 'alice-git-helper']);
});

test('getSkillInstallCandidates handles id without slash', () => {
  const candidates = getSkillInstallCandidates('my-skill', 'My Skill');
  assert.deepEqual(candidates, ['My Skill', 'my-skill', 'my-skill']);
});

test('getSkillInstallCandidates filters out empty values', () => {
  const candidates = getSkillInstallCandidates('', '');
  assert.equal(candidates.length, 0);
});

test('getSkillInstallCandidates uses only id when name is empty', () => {
  const candidates = getSkillInstallCandidates('alice/my-skill', '');
  assert.deepEqual(candidates, ['my-skill', 'alice-my-skill']);
});

// ── resolveSkillDirName ───────────────────────────────────────────────────────

test('resolveSkillDirName returns first valid candidate', () => {
  assert.equal(resolveSkillDirName('alice/git-helper', 'git-helper'), 'git-helper');
});

test('resolveSkillDirName falls back to repo-id when name is invalid', () => {
  // "My Skill" has a space so it's invalid; falls back to "git-helper"
  assert.equal(resolveSkillDirName('alice/git-helper', 'My Skill'), 'git-helper');
});

test('resolveSkillDirName returns empty when all candidates are invalid', () => {
  assert.equal(resolveSkillDirName('', ''), '');
});

// ── parseGithubSkillUrl ───────────────────────────────────────────────────────

test('parseGithubSkillUrl parses simple owner/repo URL', () => {
  const result = parseGithubSkillUrl('https://github.com/alice/my-skill');
  assert.deepEqual(result, { owner: 'alice', repo: 'my-skill', branch: '', subPath: '' });
});

test('parseGithubSkillUrl parses URL with branch', () => {
  const result = parseGithubSkillUrl('https://github.com/alice/my-skill/tree/main');
  assert.deepEqual(result, { owner: 'alice', repo: 'my-skill', branch: 'main', subPath: '' });
});

test('parseGithubSkillUrl parses URL with branch and subPath', () => {
  const result = parseGithubSkillUrl('https://github.com/openclaw/skills/tree/main/skills/alice/git-helper');
  assert.deepEqual(result, {
    owner: 'openclaw',
    repo: 'skills',
    branch: 'main',
    subPath: 'skills/alice/git-helper'
  });
});

test('parseGithubSkillUrl strips .git suffix from repo name', () => {
  const result = parseGithubSkillUrl('https://github.com/alice/my-skill.git');
  assert.equal(result.repo, 'my-skill');
});

test('parseGithubSkillUrl accepts www.github.com hostname', () => {
  const result = parseGithubSkillUrl('https://www.github.com/alice/my-skill');
  assert.ok(result);
  assert.equal(result.owner, 'alice');
});

test('parseGithubSkillUrl returns null for non-GitHub URLs', () => {
  assert.equal(parseGithubSkillUrl('https://gitlab.com/alice/my-skill'), null);
  assert.equal(parseGithubSkillUrl('https://bitbucket.org/alice/my-skill'), null);
});

test('parseGithubSkillUrl returns null for malformed URLs', () => {
  assert.equal(parseGithubSkillUrl('not-a-url'), null);
  assert.equal(parseGithubSkillUrl(''), null);
  assert.equal(parseGithubSkillUrl(null), null);
});

test('parseGithubSkillUrl returns null for GitHub URL with only owner', () => {
  assert.equal(parseGithubSkillUrl('https://github.com/alice'), null);
});

test('parseGithubSkillUrl returns null for tree URL missing branch', () => {
  assert.equal(parseGithubSkillUrl('https://github.com/alice/repo/tree/'), null);
});

test('parseGithubSkillUrl returns null when section is not "tree"', () => {
  assert.equal(parseGithubSkillUrl('https://github.com/alice/repo/blob/main/README.md'), null);
});

test('parseGithubSkillUrl normalizes path traversal via URL parser (../ absorbed)', () => {
  // new URL() normalizes "main/../etc" → "etc", so the result is a valid branch, not null
  const result = parseGithubSkillUrl('https://github.com/alice/repo/tree/main/../etc');
  assert.ok(result);
  assert.equal(result.branch, 'etc');
  assert.equal(result.subPath, '');
});

// ── listCatalogSkills ─────────────────────────────────────────────────────────

test('listCatalogSkills flattens skills from all sections', () => {
  const catalog = {
    skillMarket: {
      sections: [
        { id: 'sec-a', name: 'Section A', skills: [{ id: 's1', name: 'Skill 1' }] },
        { id: 'sec-b', name: 'Section B', skills: [{ id: 's2', name: 'Skill 2' }, { id: 's3', name: 'Skill 3' }] }
      ]
    }
  };
  const skills = listCatalogSkills(catalog);
  assert.equal(skills.length, 3);
  assert.equal(skills[0].id, 's1');
  assert.equal(skills[0].sectionId, 'sec-a');
  assert.equal(skills[0].sectionName, 'Section A');
  assert.equal(skills[2].sectionId, 'sec-b');
});

test('listCatalogSkills returns empty array for empty catalog', () => {
  assert.deepEqual(listCatalogSkills({}), []);
  assert.deepEqual(listCatalogSkills(null), []);
  assert.deepEqual(listCatalogSkills({ skillMarket: { sections: [] } }), []);
});

test('listCatalogSkills tolerates sections without skills', () => {
  const catalog = {
    skillMarket: {
      sections: [
        { id: 'sec-a', name: 'Section A', skills: [] },
        { id: 'sec-b', name: 'Section B', skills: [{ id: 's1', name: 'S1' }] }
      ]
    }
  };
  const skills = listCatalogSkills(catalog);
  assert.equal(skills.length, 1);
});

// ── isSkillInstalledByName / isSkillInstalled (integration) ──────────────────
// Note: normalizeAwesomeSkillRepoUrl and parseAwesomeSkillsReadme have been moved
// to freeopen-server/src/services/awesomeSkillsService.js and are tested there.

test('isSkillInstalledByName returns false when skill directory does not exist', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-test-'));
  try {
    assert.equal(isSkillInstalledByName('nonexistent-skill', tmpRoot), false);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('isSkillInstalledByName returns false when directory exists but SKILL.md is missing', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-test-'));
  try {
    fs.mkdirSync(path.join(tmpRoot, 'my-skill'), { recursive: true });
    assert.equal(isSkillInstalledByName('my-skill', tmpRoot), false);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('isSkillInstalledByName returns true when SKILL.md is present', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-test-'));
  try {
    const skillDir = path.join(tmpRoot, 'my-skill');
    fs.mkdirSync(skillDir, { recursive: true });
    fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '# My Skill');
    assert.equal(isSkillInstalledByName('my-skill', tmpRoot), true);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('isSkillInstalledByName returns false for invalid dir names', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-test-'));
  try {
    assert.equal(isSkillInstalledByName('', tmpRoot), false);
    assert.equal(isSkillInstalledByName('.hidden', tmpRoot), false);
    assert.equal(isSkillInstalledByName('bad name', tmpRoot), false);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('isSkillInstalled finds skill by name', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-test-'));
  try {
    const skillDir = path.join(tmpRoot, 'git-helper');
    fs.mkdirSync(skillDir, { recursive: true });
    fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '# Git Helper');
    assert.equal(isSkillInstalled('alice/git-helper', 'git-helper', tmpRoot), true);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('isSkillInstalled finds skill by repo-id when name dir is absent', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-test-'));
  try {
    // skill name has space so dir is "git-helper" (from repo-id)
    const skillDir = path.join(tmpRoot, 'git-helper');
    fs.mkdirSync(skillDir, { recursive: true });
    fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '# Git Helper');
    assert.equal(isSkillInstalled('alice/git-helper', 'Git Helper', tmpRoot), true);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('isSkillInstalled returns false when skill is not installed', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-test-'));
  try {
    assert.equal(isSkillInstalled('alice/git-helper', 'git-helper', tmpRoot), false);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

// ── enrichSkillMarket (integration) ──────────────────────────────────────────

test('enrichSkillMarket marks installed skills correctly', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-test-'));
  try {
    const skillDir = path.join(tmpRoot, 'git-helper');
    fs.mkdirSync(skillDir, { recursive: true });
    fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '# Git Helper');

    const skillMarket = {
      sections: [{
        id: 'sec-git',
        name: 'Git',
        skills: [
          { id: 'alice/git-helper', name: 'git-helper', repoUrl: 'https://github.com/alice/git-helper' },
          { id: 'bob/pr-review', name: 'pr-review', repoUrl: 'https://github.com/bob/pr-review' },
        ]
      }]
    };

    const result = enrichSkillMarket(skillMarket, tmpRoot);
    assert.equal(result.sections[0].skills[0].installed, true);
    assert.equal(result.sections[0].skills[0].installable, true);
    assert.equal(result.sections[0].skills[1].installed, false);
    assert.equal(result.sections[0].skills[1].installable, true);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('enrichSkillMarket marks skill as not installable when repoUrl is missing', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-test-'));
  try {
    const skillMarket = {
      sections: [{
        id: 'sec-a',
        name: 'A',
        skills: [{ id: 's1', name: 'my-skill', repoUrl: '' }]
      }]
    };
    const result = enrichSkillMarket(skillMarket, tmpRoot);
    assert.equal(result.sections[0].skills[0].installable, false);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('enrichSkillMarket handles empty skillMarket gracefully', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-test-'));
  try {
    const result = enrichSkillMarket({}, tmpRoot);
    assert.deepEqual(result.sections, []);
    const result2 = enrichSkillMarket(null, tmpRoot);
    assert.deepEqual(result2.sections, []);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
