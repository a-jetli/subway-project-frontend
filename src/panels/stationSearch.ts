import type { Complex } from "../api/types.ts";
import { lineLabel } from "../lineColors.ts";

export type StationSearchOption = {
  complexId: string;
  label: string;
  name: string;
  routeCount: number;
};

function distinctRouteLabels(routeIds: string[]): string[] {
  const present = new Set<string>();
  for (const routeId of routeIds) {
    present.add(routeId.toUpperCase());
  }

  const seenLabels = new Set<string>();
  const labels: string[] = [];
  for (const routeId of routeIds) {
    const normalized = routeId.toUpperCase();
    const isExpressWithParent =
      normalized.length === 2 &&
      normalized.endsWith("X") &&
      present.has(normalized.slice(0, 1));
    if (isExpressWithParent) {
      continue;
    }
    const label = lineLabel(routeId);
    if (!seenLabels.has(label)) {
      seenLabels.add(label);
      labels.push(label);
    }
  }
  return labels;
}

export function buildStationOptions(complexes: Complex[]): StationSearchOption[] {
  const nameCounts = new Map<string, number>();
  for (const complex of complexes) {
    const previous = nameCounts.get(complex.name) ?? 0;
    nameCounts.set(complex.name, previous + 1);
  }

  const baseLabels = new Map<string, string>();
  const labelCounts = new Map<string, number>();
  for (const complex of complexes) {
    const count = nameCounts.get(complex.name) ?? 0;
    let label = complex.name;
    if (count > 1) {
      const routeLabels = distinctRouteLabels(complex.routeIds);
      if (routeLabels.length > 0) {
        label = `${complex.name} (${routeLabels.join(", ")})`;
      }
    }
    baseLabels.set(complex.complexId, label);
    labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);
  }

  const options: StationSearchOption[] = [];
  for (const complex of complexes) {
    let label = baseLabels.get(complex.complexId) ?? complex.name;
    if ((labelCounts.get(label) ?? 0) > 1) {
      label = `${label} [${complex.complexId}]`;
    }
    options.push({
      complexId: complex.complexId,
      label,
      name: complex.name,
      routeCount: distinctRouteLabels(complex.routeIds).length,
    });
  }

  options.sort((first, second) => first.label.localeCompare(second.label));
  return options;
}

export function matchStationOption(
  query: string,
  options: StationSearchOption[],
): StationSearchOption | null {
  const cleaned = query.trim().toLowerCase();
  if (cleaned.length === 0) {
    return null;
  }
  for (const option of options) {
    if (option.label.toLowerCase() === cleaned) {
      return option;
    }
  }
  return null;
}

function pickBestCandidate(candidates: StationSearchOption[]): StationSearchOption | null {
  let best: StationSearchOption | null = null;
  for (const candidate of candidates) {
    if (best === null || candidate.routeCount > best.routeCount) {
      best = candidate;
    }
  }
  return best;
}

export function submitStationQuery(
  query: string,
  options: StationSearchOption[],
): StationSearchOption | null {
  const exactOption = matchStationOption(query, options);
  if (exactOption !== null) {
    return exactOption;
  }

  const cleaned = query.trim().toLowerCase();
  if (cleaned.length === 0) {
    return null;
  }

  const exactNames: StationSearchOption[] = [];
  const prefixMatches: StationSearchOption[] = [];
  const substringMatches: StationSearchOption[] = [];

  for (const option of options) {
    const lowerName = option.name.toLowerCase();
    const lowerLabel = option.label.toLowerCase();
    if (lowerName === cleaned) {
      exactNames.push(option);
    } else if (lowerName.startsWith(cleaned)) {
      prefixMatches.push(option);
    } else if (lowerLabel.includes(cleaned)) {
      substringMatches.push(option);
    }
  }

  if (exactNames.length > 0) {
    return pickBestCandidate(exactNames);
  }
  if (prefixMatches.length > 0) {
    return pickBestCandidate(prefixMatches);
  }
  return pickBestCandidate(substringMatches);
}
