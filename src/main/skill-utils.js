'use strict';

const fs = require('fs');
const path = require('path');

// ── Pure utility functions ────────────────────────────────────────────────────

/**
 * Validates and returns a safe skill directory name.
 * Only allows alphanumeric characters, dots, dashes, and underscores.
 * Returns empty string for invalid names.
 */
function normalizeSkillDirName(name) {
  const raw = String(name || '').trim();
  if (!raw || raw.startsWith('.')) return '';
  return /^[a-zA-Z0-9._-]+$/.test(raw) ? raw : '';
}

/**
 * Returns candidate directory names for a skill based on its id and name.
 * Used to check if any variant is already installed.
 */
function getSkillInstallCandidates(skillId, skillName) {
  const idText = String(skillId || '').trim();
  const nameText = String(skillName || '').trim();
  const fromRepoId = idText.includes('/') ? idText.split('/').pop() : idText;
  const fromRepoSlug = idText.replace(/[\\/]/g, '-');
  return [nameText, fromRepoId, fromRepoSlug].filter(Boolean);
}

/**
 * Returns the best usable directory name for a skill,
 * trying each candidate in order.
 */
function resolveSkillDirName(skillId, skillName) {
  const candidates = getSkillInstallCandidates(skillId, skillName);
  for (const candidate of candidates) {
    const dirName = normalizeSkillDirName(candidate);
    if (dirName) return dirName;
  }
  return '';
}

/**
 * Parses a GitHub URL and returns { owner, repo, branch, subPath }.
 * Returns null for non-GitHub or malformed URLs.
 */
function parseGithubSkillUrl(url) {
  try {
    const parsed = new URL(String(url || ''));
    if (parsed.hostname !== 'github.com' && parsed.hostname !== 'www.github.com') return null;
    const parts = parsed.pathname.split('/').filter(Boolean).map((part) => decodeURIComponent(part));
    if (parts.length < 2) return null;
    const [owner, rawRepo, section, branch, ...subPathParts] = parts;
    const repo = String(rawRepo || '').replace(/\.git$/i, '');
    if (!owner || !repo) return null;
    if (section && section !== 'tree') return null;
    const branchName = section === 'tree' ? String(branch || '').trim() : '';
    if (section === 'tree' && !branchName) return null;
    if (subPathParts.some((part) => !part || part === '.' || part === '..')) return null;
    return {
      owner,
      repo,
      branch: branchName,
      subPath: subPathParts.join('/')
    };
  } catch {
    return null;
  }
}

/**
 * Flattens all skills from a catalog's skillMarket sections into a single array.
 * Each skill gets sectionId and sectionName fields added.
 */
function listCatalogSkills(catalog) {
  const sections = Array.isArray(catalog && catalog.skillMarket && catalog.skillMarket.sections)
    ? catalog.skillMarket.sections
    : [];
  const skills = [];
  for (const section of sections) {
    const sectionId = String((section && section.id) || '');
    const sectionName = String((section && section.name) || '');
    const skillList = Array.isArray(section && section.skills) ? section.skills : [];
    for (const skill of skillList) {
      skills.push({
        ...(skill || {}),
        sectionId,
        sectionName
      });
    }
  }
  return skills;
}

// ── File-system functions (skillRoot injected for testability) ─────────────────

/**
 * Checks if a skill is installed by looking for SKILL.md in the skill directory.
 * @param {string} name - directory name candidate
 * @param {string} skillRoot - base skills directory path
 */
function isSkillInstalledByName(name, skillRoot) {
  const dirName = normalizeSkillDirName(name);
  if (!dirName) return false;
  return fs.existsSync(path.join(skillRoot, dirName, 'SKILL.md'));
}

/**
 * Checks if a skill (by id or name) is installed under any candidate directory name.
 * @param {string} skillId
 * @param {string} skillName
 * @param {string} skillRoot - base skills directory path
 */
function isSkillInstalled(skillId, skillName, skillRoot) {
  return getSkillInstallCandidates(skillId, skillName).some(
    (candidate) => isSkillInstalledByName(candidate, skillRoot)
  );
}

/**
 * Enriches a skillMarket object by adding installed/installable flags to each skill.
 * @param {object} skillMarket
 * @param {string} skillRoot - base skills directory path
 */
function enrichSkillMarket(skillMarket, skillRoot) {
  const market = skillMarket && typeof skillMarket === 'object' ? skillMarket : {};
  const sections = Array.isArray(market.sections) ? market.sections : [];
  return {
    ...market,
    sections: sections.map((section) => {
      const skillList = Array.isArray(section && section.skills) ? section.skills : [];
      return {
        ...(section || {}),
        skills: skillList.map((skill) => {
          const skillName = String((skill && skill.name) || '').trim();
          const repoUrl = String((skill && skill.repoUrl) || '').trim();
          const installable = Boolean(skillName && repoUrl);
          return {
            ...(skill || {}),
            installed: isSkillInstalledByName(skillName, skillRoot),
            installable
          };
        })
      };
    })
  };
}

module.exports = {
  normalizeSkillDirName,
  getSkillInstallCandidates,
  resolveSkillDirName,
  parseGithubSkillUrl,
  listCatalogSkills,
  isSkillInstalledByName,
  isSkillInstalled,
  enrichSkillMarket,
};
