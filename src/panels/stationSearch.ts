import type { Place } from "../api/types.ts";
import { lineLabel } from "../lineColors.ts";
import type { StationGroup } from "../stationGroups.ts";

export type StationSearchOption = {
  groupId: string;
  label: string;
  name: string;
  // One entry per line mark (see distinctRouteIds).
  routeIds: string[];
  routeCount: number;
};

// One route per line mark: an express variant folds into its parent (6X into 6), and routes that
// share a label (the three S shuttles) appear once.
export function distinctRouteIds(routeIds: string[]): string[] {
  const present = new Set<string>();
  for (const routeId of routeIds) {
    present.add(routeId.toUpperCase());
  }

  const seenLabels = new Set<string>();
  const distinct: string[] = [];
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
      distinct.push(routeId);
    }
  }
  return distinct;
}

function distinctRouteLabels(routeIds: string[]): string[] {
  const labels: string[] = [];
  for (const routeId of distinctRouteIds(routeIds)) {
    labels.push(lineLabel(routeId));
  }
  return labels;
}

export function buildStationOptions(groups: StationGroup[]): StationSearchOption[] {
  const nameCounts = new Map<string, number>();
  for (const group of groups) {
    const previous = nameCounts.get(group.name) ?? 0;
    nameCounts.set(group.name, previous + 1);
  }

  const baseLabels = new Map<string, string>();
  const labelCounts = new Map<string, number>();
  for (const group of groups) {
    const count = nameCounts.get(group.name) ?? 0;
    let label = group.name;
    if (count > 1) {
      const routeLabels = distinctRouteLabels(group.routeIds);
      if (routeLabels.length > 0) {
        label = `${group.name} (${routeLabels.join(", ")})`;
      }
    }
    baseLabels.set(group.groupId, label);
    labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);
  }

  const options: StationSearchOption[] = [];
  for (const group of groups) {
    let label = baseLabels.get(group.groupId) ?? group.name;
    if ((labelCounts.get(label) ?? 0) > 1) {
      label = `${label} [${group.groupId}]`;
    }
    options.push({
      groupId: group.groupId,
      label,
      name: group.name,
      routeIds: distinctRouteIds(group.routeIds),
      routeCount: distinctRouteLabels(group.routeIds).length,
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

// True when the text appears in the label right after a space, dash, slash, or bracket, so "sq"
// finds "Times Sq-42 St" but "ime" does not.
function startsAWord(lowerLabel: string, lowerText: string): boolean {
  let index = lowerLabel.indexOf(lowerText);
  while (index !== -1) {
    if (index === 0) {
      return true;
    }
    const characterBefore = lowerLabel[index - 1];
    const isInsideWord = /[\p{L}\p{N}]/u.test(characterBefore);
    if (!isInsideWord) {
      return true;
    }
    index = lowerLabel.indexOf(lowerText, index + 1);
  }
  return false;
}

// The suggestion list under the search box. Best matches first: the label starts with the text,
// then a word in it does, then the text appears anywhere. Each group keeps the options' order.
export function suggestStations(
  query: string,
  options: StationSearchOption[],
  limit: number,
): StationSearchOption[] {
  const cleaned = query.trim().toLowerCase();
  if (cleaned.length === 0) {
    return [];
  }

  const labelStarts: StationSearchOption[] = [];
  const wordStarts: StationSearchOption[] = [];
  const contains: StationSearchOption[] = [];
  for (const option of options) {
    const lowerLabel = option.label.toLowerCase();
    if (lowerLabel.startsWith(cleaned)) {
      labelStarts.push(option);
    } else if (startsAWord(lowerLabel, cleaned)) {
      wordStarts.push(option);
    } else if (lowerLabel.includes(cleaned)) {
      contains.push(option);
    }
  }

  const ordered = [...labelStarts, ...wordStarts, ...contains];
  return ordered.slice(0, limit);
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

type SearchSubmission =
  | { kind: "station"; groupId: string; label: string }
  | { kind: "place"; text: string }
  | { kind: "nothing" };

export function submitSearchQuery(
  query: string,
  options: StationSearchOption[],
): SearchSubmission {
  const station = submitStationQuery(query, options);
  if (station !== null) {
    return { kind: "station", groupId: station.groupId, label: station.label };
  }
  const text = query.trim();
  if (text.length === 0) {
    return { kind: "nothing" };
  }
  return { kind: "place", text };
}

export function shortPlaceAddress(place: Place): string {
  let address = place.label.trim();
  const name = place.name.trim();
  const leadingText = address.slice(0, name.length);
  const afterName = address.slice(name.length).trimStart();
  const startsWithName = leadingText.toLowerCase() === name.toLowerCase() && afterName.startsWith(",");
  if (address.toLowerCase() === name.toLowerCase()) {
    return "";
  }
  if (startsWithName) {
    address = afterName.slice(1);
  }

  const labelParts: string[] = [];
  for (const part of address.split(",")) {
    const trimmed = part.trim();
    if (trimmed.length > 0) {
      labelParts.push(trimmed);
    }
  }

  const parts: string[] = [];
  for (let index = 0; index < labelParts.length; index += 1) {
    let part = labelParts[index];
    const isHouseNumber = /^\d\S*$/.test(part);
    if (isHouseNumber && index + 1 < labelParts.length) {
      part = `${part} ${labelParts[index + 1]}`;
      index += 1;
      if (part.toLowerCase() === name.toLowerCase()) {
        continue;
      }
    }
    parts.push(part);
    if (parts.length === 3) {
      break;
    }
  }
  return parts.join(", ");
}
