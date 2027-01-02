import { academyDay } from "./academyDay";
import { signalAttention } from "./attentionSignal";
import {
  activeGuardianRecipients,
  guardianLinkDecision,
  guardianRelationshipQuery,
} from "../../services/guardianRelationship";
import { normalizeStaffList, normalizeStaffScope } from "../../services/staffAuthorization";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import {
  getFirestore,
  Timestamp,
  DocumentData,
} from "firebase-admin/firestore";

function check(ok: unknown): asserts ok {
  if (!ok)
    throw new HttpsError(
      "permission-denied",
      "Conversation unavailable. Check assignment and guardian permissions.",
    );
}
function id(value: unknown): string {
  check(typeof value === "string" && /^[\w-]{1,128}$/.test(value));
  return value;
}
function text(value: unknown, max: number) {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    throw new HttpsError(
      "invalid-argument",
      "Enter text within the character limit.",
    );
  return value.trim();
}
function ageAt(raw: any, now: Date) {
  check(
    raw instanceof Timestamp ||
      (typeof raw === "string" && /^\d{4}-\d{2}-\d{2}(T.*)?$/.test(raw)),
  );
  const d = raw instanceof Timestamp ? raw.toDate() : new Date(raw);
  if (typeof raw === "string")
    check(
      Number.isFinite(d.getTime()) &&
        d.toISOString().slice(0, 10) === raw.slice(0, 10),
    );
  check(raw && Number.isFinite(d.getTime()) && d <= now);
  return (
    now.getUTCFullYear() -
    d.getUTCFullYear() -
    Number(now.toISOString().slice(5, 10) < d.toISOString().slice(5, 10))
  );
}
function scoped(
  staff: DocumentData,
  location: string,
  role: string,
  academy: unknown,
) {
  return (
    (!academy || staff.academyId === academy) &&
    staff.status === "active" &&
    staff.role === role &&
    (staff.locationId === location ||
      [staff.locationIds, staff.locations].some(
        (x) => Array.isArray(x) && x.includes(location),
      ))
  );
}

export const quickMessages = onCall(async (req) => {
  if (!req.auth || req.auth.token?.firebase?.sign_in_provider === "anonymous")
    throw new HttpsError("unauthenticated", "Sign in required.");
  const uid = id(req.auth.uid);
  const db = getFirestore();
  const input = req.data || {};
  const { action } = input;
  const threads = db.collection("paraThreads");
  const athletes = db.collection("athletes");
  const coachCreate = action === "coachCreate";
  const create = action === "create" || action === "eligibility" || coachCreate;

  // Initiation is limited to the same primary, active Coach, academy and
  // location as existing threads. Explicit program/discipline scope narrows
  // the selection further; a missing match never widens it.
  function canInitiate(a: DocumentData, staff: DocumentData) {
    const primary = a.coachUid || (Array.isArray(a.coachIds) && a.coachIds[0]);
    if (primary !== uid || typeof a.locationId !== "string" ||
      !scoped(staff, a.locationId, "coach", a.academyId)) return false;
    if (a.archived === true || a.deleted === true || a.status === "archived" ||
      !["current","active"].includes(String(a.rosterStatus || "").toLowerCase())) return false;
    const scope = normalizeStaffScope(staff);
    const programs = normalizeStaffList(a.programIds, a.programId, a.programs);
    const disciplines = normalizeStaffList(a.disciplineIds,a.disciplines,a.discipline)
      .map(v => v.toLowerCase());
    const allowedDisciplines = normalizeStaffList(staff.disciplineIds,staff.disciplines,staff.discipline)
      .map(v => v.toLowerCase());
    if (scope.programIds.length && !scope.programIds.some(p=>programs.includes(p))) return false;
    return !allowedDisciplines.length || allowedDisciplines.some(d=>disciplines.includes(d));
  }
  const rosterName = (a: DocumentData, aid: string) => String(a.fullName || a.publicName || aid);
  function guardianLabel(profile: DocumentData, links: DocumentData[], guardian: string) {
    const link = links.find(l=>l.parentUid===guardian);
    const name = String(profile.fullName || profile.displayName || profile.parentName || link?.parentName || "").trim();
    const email = String(link?.parentEmail || profile.email || "");
    const parts = email.split("@");
    const hint = parts.length===2 && parts[0] ? parts[0].slice(0,2)+"…@"+parts[1] : "ID ending "+guardian.slice(-6);
    return name ? name+" · "+hint : "Guardian · "+hint;
  }
  if (action === "coachRoster") {
    const staff = (await db.doc("staff/" + uid).get()).data() || {};
    check(staff.status === "active" && staff.role === "coach");
    const [primary, secondary] = await Promise.all([
      athletes.where("coachUid","==",uid).get(),
      athletes.where("coachIds","array-contains",uid).get(),
    ]);
    const records = new Map([...primary.docs,...secondary.docs].map(d=>[d.id,d.data()]));
    return { athletes: [...records].filter(([,a])=>canInitiate(a,staff)).map(([aid,a])=>({
      athleteId: aid, name: rosterName(a,aid),
      discipline: normalizeStaffList(a.discipline,a.disciplineIds,a.disciplines).join(", "),
    })).sort((a,b)=>a.name.localeCompare(b.name)||a.athleteId.localeCompare(b.athleteId)) };
  }
  if (action === "coachRecipients") {
    const aid = id(input.athleteId);
    return db.runTransaction(async tx => {
      const [athleteSnap, staffSnap] = await Promise.all([
        tx.get(athletes.doc(aid)), tx.get(db.doc("staff/"+uid)),
      ]);
      const a = athleteSnap.data() || {}, staff = staffSnap.data() || {};
      check(canInitiate(a,staff));
      const links = (await tx.get(db.collection("parentAthleteLinks").where("athleteUid","==",aid)))
        .docs.map(d=>d.data());
      const guardians = activeGuardianRecipients(links).filter(g=>g !== uid && g !== a.authUid && g !== aid);
      const recipients: Array<{mode:string; guardianUid?:string; label:string}> = [];
      // Present only verified relationship identities; no phone/email details.
      for (const guardian of guardians.sort()) {
        const profile = (await tx.get(db.doc("parents/" + id(guardian)))).data() || {};
        recipients.push({mode:"parent",guardianUid:guardian,label:guardianLabel(profile,links,guardian)});
      }
      try {
        const age=ageAt(a.dateOfBirth || a.dob || a.birthDate,new Date());
        const athlete=id(a.authUid);
        if (athlete!==uid) {
          if (age>=18) recipients.push({mode:"adult",label:"Adult athlete · "+rosterName(a,aid)});
          if (age>=14 && age<18) {
            const grant=(await tx.get(db.doc("communicationGrants/"+aid))).data() || {};
            if (grant.verified===true && grant.consent===true && grant.notifications===true &&
              !grant.revokedAt && grant.athleteUid===athlete && grant.locationId===a.locationId &&
              guardians.includes(grant.guardianUid))
              recipients.push({mode:"teen",label:"Teen athlete · Guardian visible"});
          }
        }
      } catch (e) {
        if (!(e instanceof HttpsError && e.code==="permission-denied")) throw e;
      }
      return { recipients };
    });
  }

  if (action === "consent") {
    const aid = id(input.athleteId);
    return db.runTransaction(async (tx) => {
      const links = await tx.get(guardianRelationshipQuery(db, uid, aid));
      check(guardianLinkDecision(links.docs.map((d) => d.data())) === true);
      const ref = db.doc("communicationGrants/" + aid);
      const existing = (await tx.get(ref)).data();
      check(!existing || existing.guardianUid === uid);
      if (input.enabled === false) {
        check(existing);
        tx.update(ref, { consent: false, revokedAt: Timestamp.now() });
        return { enabled: false };
      }
      check(req.auth?.token?.email_verified === true && input.enabled === true);
      const a = (await tx.get(athletes.doc(aid))).data();
      check(a && uid !== a.authUid && uid !== aid);
      const age = ageAt(a.dateOfBirth || a.dob || a.birthDate, new Date());
      check(age >= 14 && age < 18);
      tx.set(ref, {
        verified: true,
        guardianUid: uid,
        consent: true,
        notifications: true,
        athleteUid: id(a.authUid ?? aid),
        locationId: id(a.locationId),
        verifiedAt: Timestamp.now(),
      });
      return { enabled: true };
    });
  }

  // Candidate IDs confer no access. Recheck every record inside its own transaction.
  async function run(key: string, candidate?: string) {
    return db.runTransaction(async (tx) => {
      const ref = threads.doc(key);
      const t = create ? {} : (await tx.get(ref)).data();
      check(t && !t.deleted);
      if (action === "list" && input.unreadOnly === true) {
        const flagged = Array.isArray(t.unread)
          ? t.unread.includes(uid)
          : t.parentUid === uid
            ? t.parentHasUnread
            : t.coachHasUnread;
        if (!flagged) return null;
      }
      const aid = id(
        create ? candidate || input.athleteId : t.athleteUid || key,
      );
      const get = async (path: string) =>
        (await tx.get(db.doc(path))).data() || {};
      const a = await get("athletes/" + aid);
      const location = id(a.locationId);
      const coach = id(
        a.coachUid || (Array.isArray(a.coachIds) && a.coachIds[0]),
      );
      const coachStaff = await get("staff/" + coach);
      check(scoped(coachStaff, location, "coach", a.academyId));
      if (coachCreate) check(canInitiate(a,coachStaff));
      const mode = candidate
        ? ageAt(a.dateOfBirth || a.dob || a.birthDate, new Date()) >= 18
          ? "adult"
          : "teen"
        : create
          ? input.mode
          : t.mode || "parent";
      check(["parent", "teen", "adult"].includes(mode));
      const legacy = !create && !t.mode;
      check(
        create ||
          (legacy
            ? key === aid &&
              (!t.academyId ||
                t.academyId ===
                  String(
                    a.academyId ||
                      a.organizationId ||
                      a.gymId ||
                      a.teamId ||
                      "sandman-main",
                  ).toLowerCase())
            : t.coachUid === coach &&
              t.locationId === location &&
              t.academyId === (a.academyId || "")),
      );
      let guardian = "",
        athlete = "";
      if (mode === "parent") guardian = id(coachCreate ? input.guardianUid : create ? uid : t.parentUid);
      else {
        const age = ageAt(a.dateOfBirth || a.dob || a.birthDate, new Date());
        check(mode === "teen" ? age >= 14 && age < 18 : age >= 18);
        athlete = id(coachCreate ? a.authUid : a.authUid ?? aid);
        if (mode === "teen") {
          const grant = await get("communicationGrants/" + aid);
          check(
            !grant.revokedAt &&
              grant.athleteUid === athlete &&
              grant.locationId === location,
          );
          guardian = id(grant.guardianUid);
          check(
            grant.verified === true &&
              grant.consent === true &&
              grant.notifications === true,
          );
        }
        check(
          create || (t.athleteAuthUid === athlete && t.parentUid === guardian),
        );
      }
      let linkedGuardianRecords: DocumentData[] = [];
      if (guardian) {
        const links = await tx.get(
          guardianRelationshipQuery(db, guardian, aid),
        );
        linkedGuardianRecords = links.docs.map(d=>d.data());
        check(
          guardianLinkDecision(linkedGuardianRecords) === true &&
            guardian !== a.authUid &&
            guardian !== aid,
        );
      }
      const members = [coach, guardian, athlete].filter(Boolean);
      check(new Set(members).size === members.length);
      let manager = t.managerUid || "";
      if (action === "cc") {
        check(uid === coach && !manager);
        manager = id(input.managerUid);
      }
      if (manager) {
        const staff = await get("staff/" + id(manager));
        if (
          scoped(staff, location, "management", a.academyId) &&
          staff.communicationCC === true &&
          !members.includes(manager)
        )
          members.push(manager);
        else {
          check(action !== "cc");
          manager = "";
        }
      }
      check(members.includes(uid));
      const role =
        uid === coach
          ? "coach"
          : uid === guardian
            ? "parent"
            : uid === athlete
              ? "athlete"
              : "management";
      if (candidate) {
        check(role === "athlete");
        return {
          athleteId: aid,
          name: a.fullName || a.publicName || aid,
          mode,
        };
      }
      const unread: string[] =
        t.unread ||
        [t.parentHasUnread && guardian, t.coachHasUnread && coach].filter(
          Boolean,
        );
      // Multiple guardians of one athlete have separate threads. Do not
      // expose the identity on unrelated role views or merge their inbox rows.
      const contact = role==="coach" && mode==="parent" ?
        { contactId:guardian, contactLabel:guardianLabel(await get("parents/"+guardian),linkedGuardianRecords,guardian) } : {};
      const summary = {
        ...contact,
        id: key,
        athleteUid: aid,
        athleteName: a.fullName || a.publicName || aid,
        subject: t.subject || "Coach conversation",
        mode,
        role,
        status: t.status || "open",
        updatedAt: t.updatedAt?.toMillis?.() || 0,
        unread: unread.includes(uid),
        count: t.messageCount || 0,
        promptAt: t.promptAt || 10,
        cc: !!manager,
      };
      if (action === "list") return summary;
      const messages = ref.collection("messages");
      const flags = (ids: string[]) => ({
        unread: ids,
        parentHasUnread: ids.includes(guardian),
        coachHasUnread: ids.includes(coach),
      });
      if (action === "open") {
        const history = await tx.get(messages.orderBy("createdAt"));
        if (unread.includes(uid)) {
          tx.update(ref, flags(unread.filter((x) => x !== uid)));
          signalAttention(tx, db, uid);
        }
        return {
          ...summary,
          messages: history.docs
            .map((d) => d.data())
            .filter((m) => role !== "management" || m.ccUid === uid)
            .map((m) => ({
              from: m.from,
              body: m.body,
              at: m.createdAt?.toMillis?.() || 0,
            })),
        };
      }
      check(
        !["closed", "resolved", "email"].includes(summary.status) &&
          !t.archived,
      );
      const now = Timestamp.now();
      const base = {
        mode,
        athleteUid: aid,
        athleteAuthUid: athlete,
        parentUid: guardian,
        coachUid: coach,
        locationId: location,
        academyId: a.academyId || "",
        members,
        updatedAt: now,
      };
      if (!create && action !== "send") {
        check(
          uid === coach &&
            ["resolve", "extend", "email", "cc"].includes(action),
        );
        const patch =
          action === "cc"
            ? { managerUid: manager }
            : action === "extend"
              ? { promptAt: summary.count + 10 }
              : { status: action === "email" ? "email" : "resolved" };
        tx.update(ref, { ...base, ...patch });
        return { id: key };
      }
      check(role !== "management" && (mode !== "teen" || role !== "parent"));
      const body = text(input.body, 500);
      const subject = create ? text(input.subject, 100) : summary.subject;
      if (create) {
        check(coachCreate ? role === "coach" : uid === (athlete || guardian));
        // Coach-initiated messages do not consume the teen's existing daily
        // request quota. Guardian visibility and notifications are identical.
        if (mode === "teen" && !coachCreate) {
          const local = academyDay(
            now.toDate(),
            location,
            await get("paraSchedule/" + location),
          );
          const quota = db.doc("routineRequestDays/" + aid + "_" + local.day);
          if ((await tx.get(quota)).exists)
            throw new HttpsError(
              "resource-exhausted",
              "Your next routine request is available at academy-local midnight. You can still report a safety concern.",
            );
          tx.create(quota, { createdAt: now, locationId: location, ...local });
        }
      }
      const data = {
        ...base,
        subject,
        status: "open",
        messageCount: summary.count + 1,
        ...flags(members.filter((x) => x !== uid)),
        lastBody: body,
        lastSenderRole: role,
        lastReplyAt: now,
      };
      if (create) tx.create(ref, { ...data, createdAt: now });
      else tx.update(ref, data);
      for (const member of members) signalAttention(tx, db, member);
      tx.create(messages.doc(), {
        athleteUid: aid,
        from: role,
        fromUid: uid,
        body,
        createdAt: now,
        ccUid: manager,
      });
      if (mode === "teen")
        tx.create(db.collection("parentInbox").doc(), {
          parentUid: guardian,
          athleteId: aid,
          athleteName: summary.athleteName,
          type: "TEEN_MESSAGE",
          message:
            "New Teen conversation activity. Open Message Coach to review.",
          createdAt: now,
          read: false,
        });
      return { id: key };
    });
  }
  if (action === "eligibility") {
    const matches = await athletes.where("authUid", "==", uid).limit(2).get();
    if (matches.size > 1) return {};
    try {
      return await run(threads.doc().id, matches.docs[0]?.id || uid);
    } catch (e) {
      if (e instanceof HttpsError && e.code === "permission-denied") return {};
      throw e;
    }
  }
  if (action !== "list") return run(create ? threads.doc().id : id(input.id));
  const [direct, links, assigned, multiple] = await Promise.all([
    threads
      .where(
        input.unreadOnly === true ? "unread" : "members",
        "array-contains",
        uid,
      )
      .select()
      .get(),
    db.collection("parentAthleteLinks").where("parentUid", "==", uid).get(),
    athletes.where("coachUid", "==", uid).select().get(),
    athletes.where("coachIds", "array-contains", uid).select().get(),
  ]);
  const keys = new Set(
    [...direct.docs, ...assigned.docs, ...multiple.docs].map((d) => d.id),
  );
  for (const link of links.docs)
    if (link.data().status === "active") keys.add(id(link.data().athleteUid));
  const rows = await Promise.all(
    [...keys].map((k) =>
      run(k).catch((e) => {
        if (e instanceof HttpsError && e.code === "permission-denied")
          return null;
        throw e;
      }),
    ),
  );
  return { threads: rows.filter(Boolean) };
});
