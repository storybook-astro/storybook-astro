// Returns the higher of two npm versions. A prerelease is lower than the
// release it leads up to, and two prereleases of one version compare their
// dot-separated identifiers as semver does: numbers as numbers (alpha.9 is below
// alpha.10), other identifiers as text, which suits Storybook's dated `next`
// tags.
export function higherVersion(a, b) {
  return compareVersions(a, b) >= 0 ? a : b;
}

// Negative when `a` is lower, positive when it is higher, 0 when they are equal.
export function compareVersions(a, b) {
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

  return comparePrereleases(preA, preB);
}

function comparePrereleases(a, b) {
  const identifiersA = a.split('.');
  const identifiersB = b.split('.');
  const shared = Math.min(identifiersA.length, identifiersB.length);

  for (let index = 0; index < shared; index++) {
    const order = compareIdentifiers(identifiersA[index], identifiersB[index]);

    if (order !== 0) {
      return order;
    }
  }

  return identifiersA.length - identifiersB.length;
}

function compareIdentifiers(a, b) {
  const aIsNumber = /^\d+$/.test(a);
  const bIsNumber = /^\d+$/.test(b);

  if (aIsNumber && bIsNumber) {
    return Number(a) - Number(b);
  }

  if (aIsNumber !== bIsNumber) {
    return aIsNumber ? -1 : 1;
  }

  return a < b ? -1 : a > b ? 1 : 0;
}

function splitPrerelease(version) {
  const [core, ...prerelease] = version.split('-');

  return [core.split('.').map(Number), prerelease.length ? prerelease.join('-') : undefined];
}
