export function honorSessionIdentity(key: unknown) {
  if (typeof key !== "string") return null;
  const canonical = /^HON([1-6])?-(\d+)$/i.exec(key);
  const legacy = /^honor_segment([1-6])_session(\d+)$/i.exec(key);
  const match = canonical ?? legacy;
  if (!match) return null;
  const segment = Number(match[1] ?? 1);
  const sessionN = Number(match[2]);
  if (sessionN < 1 || sessionN > (segment === 1 ? 39 : 40)) return null;
  return { segmentId: `segment${segment}`, sessionN };
}

