import type { Line } from "../api/types.ts";
import { lineColor } from "../lineColors.ts";

export type ColorFamily = {
  key: string;
  color: string;
  line: Line;
  routeSegments: Map<string, Set<string>>;
};

export function trackKey(firstId: string, secondId: string): string {
  if (firstId < secondId) {
    return `${firstId}:${secondId}`;
  }
  return `${secondId}:${firstId}`;
}

function localAlternatives(lines: Line[]): Map<string, string[]> {
  const directSegments = new Set<string>();
  for (const line of lines) {
    for (const path of line.paths) {
      for (let index = 1; index < path.length; index += 1) {
        directSegments.add(trackKey(path[index - 1], path[index]));
      }
    }
  }
  const alternatives = new Map<string, string[]>();
  for (const line of lines) {
    for (const path of line.paths) {
      for (let start = 0; start < path.length; start += 1) {
        for (let end = start + 2; end < path.length; end += 1) {
          const key = trackKey(path[start], path[end]);
          const previousLength = alternatives.get(key)?.length ?? 0;
          const pathLength = end - start + 1;
          if (directSegments.has(key) && pathLength > previousLength) {
            alternatives.set(key, path.slice(start, end + 1));
          }
        }
      }
    }
  }
  return alternatives;
}

function addSegmentKeys(stationIds: string[], segments: Set<string>) {
  for (let index = 1; index < stationIds.length; index += 1) {
    segments.add(trackKey(stationIds[index - 1], stationIds[index]));
  }
}

function expandSegment(
  firstId: string,
  secondId: string,
  alternatives: ReadonlyMap<string, string[]>,
  visiting: Set<string>,
): string[] {
  const key = trackKey(firstId, secondId);
  let path = alternatives.get(key);
  if (path === undefined) {
    return [firstId, secondId];
  }
  if (visiting.has(key)) {
    throw new Error(`Circular local path for ${key}`);
  }
  if (path[0] !== firstId) {
    path = [...path].reverse();
  }
  visiting.add(key);
  const expanded = [firstId];
  for (let index = 1; index < path.length; index += 1) {
    const localPath = expandSegment(path[index - 1], path[index], alternatives, visiting);
    expanded.push(...localPath.slice(1));
  }
  visiting.delete(key);
  return expanded;
}

function buildFamily(key: string, color: string, lines: Line[], alternatives: ReadonlyMap<string, string[]>): ColorFamily {
  const paths: string[][] = [];
  const routeSegments = new Map<string, Set<string>>();
  for (const line of lines) {
    const segments = new Set<string>();
    for (const path of line.paths) {
      const expanded: string[] = [];
      for (let index = 1; index < path.length; index += 1) {
        const firstId = path[index - 1];
        const secondId = path[index];
        const localPath = expandSegment(firstId, secondId, alternatives, new Set());
        if (expanded.length === 0) {
          expanded.push(firstId);
        }
        expanded.push(...localPath.slice(1));
        addSegmentKeys(localPath, segments);
      }
      if (expanded.length > 1) {
        paths.push(expanded);
      }
    }
    routeSegments.set(line.routeId, segments);
  }
  return { key, color, line: { routeId: key, paths }, routeSegments };
}

export function colorFamilies(lines: Line[]): ColorFamily[] {
  const groups = new Map<string, Line[]>();
  for (const line of lines) {
    const color = lineColor(line.routeId);
    const group = groups.get(color) ?? [];
    group.push(line);
    groups.set(color, group);
  }
  const alternatives = localAlternatives(lines);
  const families: ColorFamily[] = [];
  for (const [color, group] of groups) {
    const key = `family-${group[0].routeId}`;
    families.push(buildFamily(key, color, group, alternatives));
  }
  return families;
}
