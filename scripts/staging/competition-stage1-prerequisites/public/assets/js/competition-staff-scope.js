export async function openCompetitionAcademy(callList) {
  const { data } = await callList({ scopeAction: "status" });
  return data;
}

export async function competitionToolAcademy(callList) {
  const { scope } = await openCompetitionAcademy(callList);
  if (!scope?.locationId) throw new Error("Open Competition Schedule to verify your academy sign-in or select your authorized academy.");
  return scope.locationId;
}
