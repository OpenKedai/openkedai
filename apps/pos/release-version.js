// The app's version and build number for a release, from its tag: major × 1,000,000 + minor ×
// 10,000 + patch × 100 + the stage, where alpha.N is N (1-29), beta.N is 30 + N (1-29), rc.N is 60 + N (1-38) and a final release is 99. So
// 0.2.0-alpha.1 is 20001, 0.2.0-rc.1 is 20061 and 0.2.0 is 20099. Android only installs an
// update with a higher versionCode, so the rule keeps every build above the one before, in
// release order: alpha, beta, rc, final.
//
// Until 2026-12-03 the rule had rcs only (rc.N was N): the two rc builds, 0.1.0-rc.1 and rc.2,
// went out as 10001 and 10002. Every later release (0.1.0-rc.3 and on, 0.2.0-alpha.1 and on) is
// numbered above them; an alpha or beta of 0.1.0 would not be.
const pattern = /^v?(\d+)\.(\d{1,2})\.(\d{1,2})(?:-(alpha|beta|rc)\.(\d{1,2}))?$/;
const stages = {
  alpha: { base: 0, max: 29 },
  beta: { base: 30, max: 29 },
  rc: { base: 60, max: 38 },
};

function releaseVersion(tag) {
  const match = pattern.exec(tag);
  const stage = match?.[4] === undefined ? undefined : stages[match[4]];
  const n = Number(match?.[5]);
  if (!match || (stage && (n < 1 || n > stage.max)))
    throw new Error(
      `OPENKEDAI_VERSION must look like 0.2.0, 0.2.0-alpha.1 (1-29), 0.2.0-beta.1 (1-29) or 0.2.0-rc.1 (1-38), not "${tag}"`,
    );
  const [major, minor, patch] = [match[1], match[2], match[3]].map(Number);
  return {
    version: tag.replace(/^v/, ""),
    versionCode: major * 1_000_000 + minor * 10_000 + patch * 100 + (stage ? stage.base + n : 99),
  };
}

module.exports = { releaseVersion };
