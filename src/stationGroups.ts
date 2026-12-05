import type { Complex } from "./api/types.ts";

// One station as a rider thinks of it: either a single ungrouped complex or a hand-picked
// group of nearby same-name complexes (such as Penn Station's 1/2/3 and A/C/E complexes).
export type StationGroup = {
  groupId: string;
  name: string;
  complexes: Complex[];
  routeIds: string[];
  latitude: number;
  longitude: number;
};

function combineRouteIds(complexes: Complex[]): string[] {
  const seen = new Set<string>();
  const combined: string[] = [];
  for (const complex of complexes) {
    for (const routeId of complex.routeIds) {
      if (!seen.has(routeId)) {
        seen.add(routeId);
        combined.push(routeId);
      }
    }
  }
  return combined;
}

function averagePosition(complexes: Complex[]): { latitude: number; longitude: number } {
  let latitudeSum = 0;
  let longitudeSum = 0;
  for (const complex of complexes) {
    latitudeSum += complex.latitude;
    longitudeSum += complex.longitude;
  }
  return {
    latitude: latitudeSum / complexes.length,
    longitude: longitudeSum / complexes.length,
  };
}

export function buildStationGroups(complexes: Complex[]): StationGroup[] {
  const membersByGroupId = new Map<string, Complex[]>();
  const orderedGroupIds: string[] = [];

  for (const complex of complexes) {
    let members = membersByGroupId.get(complex.groupId);
    if (members === undefined) {
      members = [];
      membersByGroupId.set(complex.groupId, members);
      orderedGroupIds.push(complex.groupId);
    }
    members.push(complex);
  }

  const groups: StationGroup[] = [];
  for (const groupId of orderedGroupIds) {
    const members = membersByGroupId.get(groupId)!;
    const center = averagePosition(members);
    groups.push({
      groupId,
      name: members[0].name,
      complexes: members,
      routeIds: combineRouteIds(members),
      latitude: center.latitude,
      longitude: center.longitude,
    });
  }
  return groups;
}

export function findStationGroup(
  groups: StationGroup[],
  groupId: string | null,
): StationGroup | null {
  if (groupId === null) {
    return null;
  }
  for (const group of groups) {
    if (group.groupId === groupId) {
      return group;
    }
  }
  return null;
}

// Accepts either a groupId or an old link's member complexId and returns the group's ID.
export function resolveStationGroupId(
  stationId: string | null,
  groups: StationGroup[],
): string | null {
  if (stationId === null) {
    return null;
  }
  for (const group of groups) {
    if (group.groupId === stationId) {
      return group.groupId;
    }
  }
  for (const group of groups) {
    for (const complex of group.complexes) {
      if (complex.complexId === stationId) {
        return group.groupId;
      }
    }
  }
  return null;
}
