"use strict";
// Called after the reviewed staff authentication inside the Bulletin transaction.
// No document mutation, even for an Admin. No client or environment override.
const { HttpsError } = require("firebase-functions/v2/https");
const { academy, facilities } = require("./bulletinAudience");
exports.manageBulletin = async function (_tx, _db, _uid, staff, data) {
  if (data.action === "facilities") {
    return { locations: academy(staff) === null ? [] : facilities(staff) };
  }
  throw new HttpsError("unavailable", "Bulletin posting is temporarily paused.");
};
