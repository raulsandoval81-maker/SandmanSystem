// Only a transport-unavailable result gets a second authenticated read.
// Empty results, permission denials, and other errors are not retried.
export const isArsenalAccessUnavailable = error =>
  ["unavailable", "firestore/unavailable"].includes(error?.code);

const pauseForRetry = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function resolveArsenalAccess(resolveSelf, {
  pause = pauseForRetry,
  onRetry = () => {},
} = {}) {
  try {
    return await resolveSelf();
  } catch (error) {
    if (!isArsenalAccessUnavailable(error)) throw error;
    onRetry();
    await pause(300);
    return await resolveSelf();
  }
}
