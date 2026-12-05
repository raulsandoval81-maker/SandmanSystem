// Cosmetic controls only. This module has no access to progression or photo data.
export const styleOptions = Object.freeze({
  tone: Object.freeze({ porcelain: "Porcelain", light: "Light", golden: "Golden", tan: "Tan", brown: "Brown", deep: "Deep" }),
  avatar: Object.freeze({ original: "Original", female: "Female" }),
  hair: Object.freeze({ short: "Short", curls: "Curls", buzz: "Buzz", pony: "Ponytail", braid: "Braids" }),
  shirt: Object.freeze({ classic: "Classic", training: "Training Tee", raglan: "Raglan", sport: "Sport" }),
  pose: Object.freeze({ ease: "At Ease", ready: "Ready Stance", victory: "Victory (Back View)", "sport-stance": "Sport Stance" }),
});
const defaults = Object.freeze({ avatar: "original", tone: "tan", hair: "short", shirt: "classic", pose: "ease" });
export function normalizePortraitStyle(input) {
  return Object.fromEntries(Object.entries(defaults).map(([key, fallback]) => {
    const value = input?.[key];
    return [key, typeof value === "string" && Object.hasOwn(styleOptions[key], value) ? value : fallback];
  }));
}

export function selfPortraitKey(user, athlete) {
  if (!user?.uid || user.isAnonymous || !athlete?.id) return "";
  const identity = typeof athlete.authUid === "string" ? athlete.authUid.trim() : "";
  if (identity ? identity !== user.uid : (athlete.authUid != null || athlete.id !== user.uid)) return "";
  return "sandman.portrait-style.v2:" + JSON.stringify([user.uid, athlete.id]);
}

export function portraitStyleSettings(key, storage) {
  const read = () => {
    if (!key) return null;
    try {
      const value = JSON.parse(storage().getItem(key));
      return value && typeof value === "object" && !Array.isArray(value) &&
        Object.keys(defaults).some((part) => typeof value[part] === "string" && Object.hasOwn(styleOptions[part], value[part])) ? value : null;
    } catch { return null; }
  };
  return {
    hasSaved() { return read() !== null; },
    load() { return normalizePortraitStyle(read()); },
    save(value) {
      if (!key) return false;
      try {
        storage().setItem(key, JSON.stringify(normalizePortraitStyle(value)));
        return true;
      } catch { return false; }
    },
  };
}
