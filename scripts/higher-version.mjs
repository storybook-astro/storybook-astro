// Returns the higher of two npm versions. A prerelease is lower than the
// release it leads up to, and two prereleases of one version compare as text,
// which suits Storybook's dated `next` tags.
export function higherVersion(a, b) {
  return compareVersions(a, b) >= 0 ? a : b;
}

function compareVersions(a, b) {
  const [coreA, preA] = splitPrerelease(a);
  const [coreB, preB] = splitPrerelease(b);

  for (let index = 0; index < 3; index++) {
    if (coreA[index] !== coreB[index]) {
      return coreA[index] - coreB[index];
    }
  }

  if (preA === undefined || preB === undefined) {
    return Number(preA === undefined) - Number(preB === undefined);
  }

  return preA.localeCompare(preB);
}

function splitPrerelease(version) {
  const [core, ...prerelease] = version.split('-');

  return [core.split('.').map(Number), prerelease.length ? prerelease.join('-') : undefined];
}
