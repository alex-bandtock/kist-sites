import type {
  KistAsset,
  KistAssetLink,
  KistEntry,
  KistEntryLink,
  KistIncludes,
} from './types.js';

const hasOwn = Object.prototype.hasOwnProperty;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isEntryLink(value: unknown): value is KistEntryLink {
  if (!isPlainObject(value)) return false;
  return (
    value._type === 'entry' &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    !hasOwn.call(value, 'sys')
  );
}

function isAssetLink(value: unknown): value is KistAssetLink {
  if (!isPlainObject(value)) return false;
  return (
    value._type === 'asset' &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    !hasOwn.call(value, 'sys')
  );
}

function isKistEntry(value: unknown): value is KistEntry {
  if (!isPlainObject(value)) return false;
  if (!isPlainObject(value.sys) || !isPlainObject(value.fields)) return false;
  return typeof value.sys.id === 'string' && typeof value.sys.contentType === 'string';
}

function cloneAsset(asset: KistAsset): KistAsset {
  return {
    ...asset,
    sys: { ...asset.sys },
    focalPoint: asset.focalPoint ? { ...asset.focalPoint } : asset.focalPoint,
  };
}

function cloneEntrySys(sys: KistEntry['sys']): KistEntry['sys'] {
  return {
    ...sys,
    ...(sys.resolvedLocales ? { resolvedLocales: { ...sys.resolvedLocales } } : {}),
  };
}

const MAX_OBJECT_DEPTH = 64;

function hydrateValue(
  value: unknown,
  entriesMap: Record<string, KistEntry>,
  assetsMap: Record<string, KistAsset>,
  depth: number,
  maxDepth: number,
  ancestors: ReadonlySet<string>,
  objectDepth: number,
  activeObjects: Set<object>,
): unknown {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }

  if (objectDepth >= MAX_OBJECT_DEPTH || activeObjects.has(value)) {
    return value;
  }

  if (Array.isArray(value)) {
    activeObjects.add(value);
    try {
      return value.map((item) =>
        hydrateValue(
          item,
          entriesMap,
          assetsMap,
          depth,
          maxDepth,
          ancestors,
          objectDepth + 1,
          activeObjects,
        ),
      );
    } finally {
      activeObjects.delete(value);
    }
  }

  if (!isPlainObject(value)) {
    return value;
  }

  // Entry link: { _type: 'entry', id }
  if (isEntryLink(value)) {
    const id = value.id;
    if (depth >= maxDepth || ancestors.has(id) || !hasOwn.call(entriesMap, id)) {
      return { _type: 'entry', id };
    }
    const target = entriesMap[id];
    if (!target || !isKistEntry(target)) {
      return { _type: 'entry', id };
    }
    const nextAncestors = new Set(ancestors);
    nextAncestors.add(id);
    activeObjects.add(value);
    try {
      return {
        sys: cloneEntrySys(target.sys),
        fields: hydrateValue(
          target.fields,
          entriesMap,
          assetsMap,
          depth + 1,
          maxDepth,
          nextAncestors,
          objectDepth + 1,
          activeObjects,
        ) as Record<string, unknown>,
      };
    } finally {
      activeObjects.delete(value);
    }
  }

  // Asset link: { _type: 'asset', id }
  if (isAssetLink(value)) {
    const id = value.id;
    if (depth >= maxDepth || !hasOwn.call(assetsMap, id)) {
      return { _type: 'asset', id };
    }
    const target = assetsMap[id];
    if (!target || typeof target !== 'object') {
      return { _type: 'asset', id };
    }
    return cloneAsset(target);
  }

  // Root or nested KistEntry object
  if (isKistEntry(value)) {
    const nextAncestors = new Set(ancestors);
    nextAncestors.add(value.sys.id);
    activeObjects.add(value);
    try {
      return {
        sys: cloneEntrySys(value.sys),
        fields: hydrateValue(
          value.fields,
          entriesMap,
          assetsMap,
          depth,
          maxDepth,
          nextAncestors,
          objectDepth + 1,
          activeObjects,
        ) as Record<string, unknown>,
      };
    } finally {
      activeObjects.delete(value);
    }
  }

  // Arbitrary plain object (e.g. entry.fields or nested json)
  activeObjects.add(value);
  try {
    const cloned: Record<string, unknown> = {};
    for (const key of Object.keys(value)) {
      if (key === '__proto__') continue;
      cloned[key] = hydrateValue(
        value[key],
        entriesMap,
        assetsMap,
        depth,
        maxDepth,
        ancestors,
        objectDepth + 1,
        activeObjects,
      );
    }
    return cloned;
  } finally {
    activeObjects.delete(value);
  }
}

/**
 * Pure, immutable, prototype-safe, cycle-safe link hydrator.
 *
 * Replaces `{ _type: 'entry', id }` and `{ _type: 'asset', id }` links with
 * matching objects from `includes.entries` and `includes.assets` up to `maxDepth`.
 * Uses ancestor-path tracking so cycles (`A -> B -> A`, `A -> A`) terminate cleanly
 * while diamond/DAG references (`A -> C` and `B -> C`) both hydrate completely.
 */
export function hydrateIncludes<T>(
  data: T,
  includes?: KistIncludes | null,
  maxDepth = 2,
): T {
  if (data === null || data === undefined || typeof data !== 'object') {
    return data;
  }

  const effectiveMaxDepth =
    typeof maxDepth === 'number' && Number.isFinite(maxDepth) ? Math.floor(maxDepth) : 0;

  if (!includes || effectiveMaxDepth <= 0) {
    return data;
  }

  const entriesMap =
    includes.entries && typeof includes.entries === 'object' ? includes.entries : {};
  const assetsMap =
    includes.assets && typeof includes.assets === 'object' ? includes.assets : {};

  return hydrateValue(
    data,
    entriesMap,
    assetsMap,
    0,
    effectiveMaxDepth,
    new Set<string>(),
    0,
    new Set<object>(),
  ) as T;
}
