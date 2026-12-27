const action = (actionId, label, category, coachingCue, command = null) =>
  Object.freeze([actionId, label, category, coachingCue, command && Object.freeze(command)]);

const round = (id, purpose, actions) => Object.freeze({
  id,
  purpose,
  actions: Object.freeze(actions)
});

export const FOUNDATIONAL_FOOTWORK = Object.freeze({
  stances: Object.freeze({
    square: Object.freeze(["Left", "Right", "Circle Left", "Circle Right", "Quick Feet"]),
    staggered: Object.freeze(["Forward", "Back", "Pivot", "Quick Feet"])
  }),
  pivot: Object.freeze({ label: "Pivot", turn: "quarter" }),
  selfDirectedCommand: "Move Your Feet"
});

const footworkAction = (actionId, label, coachingCue, {
  stanceChange = null,
  movements,
  selfDirected = false
}) => action(actionId, label, "footwork", coachingCue, {
  stanceChange,
  movements: Object.freeze(movements),
  selfDirected,
  spokenCommands: Object.freeze([
    ...(stanceChange ? [`${stanceChange === "square" ? "Square" : "Staggered"} stance`] : []),
    ...movements
  ])
});

export const FOUNDATIONAL_FOOTWORK_ROUND = Object.freeze({
  ...round("footwork-foundation", "Discipline + Footwork", [
    footworkAction("square-left", "Left", "Establish square stance, then move one clean step left.", {
      stanceChange: "square", movements: ["Left"]
    }),
    footworkAction("square-right-circle", "Right → Circle Left", "Stay square and connect two controlled directions.", {
      movements: ["Right", "Circle Left"]
    }),
    footworkAction("staggered-forward-back-pivot", "Forward → Back → Pivot", "Establish staggered stance and finish with one quarter pivot.", {
      stanceChange: "staggered", movements: ["Forward", "Back", "Pivot"]
    }),
    footworkAction("staggered-quick-feet", "Quick Feet", "Keep the staggered stance and make the feet quick without crossing.", {
      movements: ["Quick Feet"]
    }),
    footworkAction("move-your-feet", "Move Your Feet", "Use the available space and keep disciplined movement.", {
      movements: ["Move Your Feet"], selfDirected: true
    })
  ]),
  mode: "footwork",
  movementMatrix: FOUNDATIONAL_FOOTWORK
});

const WRESTLING_ROUNDS = Object.freeze([
  FOUNDATIONAL_FOOTWORK_ROUND,
  round("level", "Level", [
    action("level-change", "Level Change", "position", "Lower your level with posture and balance."),
    action("recover-stance", "Recover Stance", "recovery", "Return to a strong stance under control."),
    action("level-change-repeat", "Level Change", "position", "Repeat the same clean level change.")
  ]),
  round("attack", "Attack", [
    action("set-up", "Set Up", "attack", "Move first and create a clean opening."),
    action("penetration-step", "Penetration Step", "attack", "Step through with posture and control."),
    action("recover-stance", "Recover Stance", "recovery", "Finish balanced and return to stance.")
  ]),
  round("defense", "Defense", [
    action("sprawl-motion", "Sprawl Motion", "defense", "Hips back, chest pressure, and stay controlled."),
    action("down-block", "Down Block", "defense", "Hands down, hips back, and recover your stance."),
    action("shot-response", "Shot", "response", "Score back with posture and control.")
  ]),
  Object.freeze({ ...round("recovery", "Bottom Recovery", [
    action("stand-up", "Stand Up", "recovery", "Protect your hands and rise with control."),
    action("switch", "Switch", "recovery", "Turn your hips, clear position, and build your base."),
    action("granby", "Granby", "recovery", "Stay compact and move through the roll under control."),
    action("stand-up-repeat", "Stand Up", "recovery", "Return to the foundation and finish with control.")
  ]), mode: "bottom", commandPattern: Object.freeze({
    leadInDuration: 3, countdown: Object.freeze([3, 2, 1]), executionCommand: "Hit it"
  }) })
]);

// First pass of Coach Sandoval's Warrior Wrestling command library.
 // Scoped to path2legend/t1; other ranks and sports keep their authored plans.
const wrestlingChain = (id, label, category, cue, commands) =>
  action(id, label, category, cue, { spokenCommands: Object.freeze(commands) });

export const WARRIOR_WRESTLING_ROUNDS = Object.freeze([
  Object.freeze({
    ...round("footwork-foundation", "Discipline + Footwork", [
      footworkAction("warrior-circle-left", "Circle Left", "Establish square stance and circle left without crossing your feet.", {
        stanceChange: "square", movements: ["Circle Left"]
      }),
      footworkAction("warrior-circle-right-left", "Circle Right → Circle Left", "Stay square and change your direction under control.", {
        movements: ["Circle Right", "Circle Left"]
      }),
      footworkAction("warrior-forward-back-pivot", "Forward → Back → Pivot", "Establish staggered stance; finish balanced after the pivot.", {
        stanceChange: "staggered", movements: ["Forward", "Back", "Pivot"]
      }),
      footworkAction("warrior-quick-feet", "Quick Feet", "Stay staggered and keep your feet moving.", { movements: ["Quick Feet"] }),
      footworkAction("warrior-free-feet", "Move Your Feet", "Keep range, posture and a ready stance.", { movements: ["Move Your Feet"], selfDirected: true })
    ]), mode: "footwork", movementMatrix: FOUNDATIONAL_FOOTWORK
  }),
  round("level", "Level", [
    wrestlingChain("level-change-shoot", "Level Change → Shoot", "position", "Lower your level, then shoot under control and recover stance.", ["Level change", "Shoot"]),
    wrestlingChain("fake-go", "Fake → Go", "attack", "Show a convincing fake, then attack when the opening appears.", ["Fake", "Go"]),
    wrestlingChain("fake-snap-go", "Fake → Snap → Go", "attack", "Fake, snap down with control, then attack from a balanced stance.", ["Fake", "Snap", "Go"])
  ]),
  round("attack", "Attack", [
    wrestlingChain("snap-shoot", "Snap → Shoot", "attack", "Snap, reset your posture, and shoot into the opening.", ["Snap", "Shoot"]),
    wrestlingChain("post-shoot", "Post → Shoot", "attack", "Show the post before changing level for the shot.", ["Post", "Shoot"]),
    wrestlingChain("touch-go", "Touch and Go", "attack", "Touch to create an opening, then go.", ["Touch", "Go"]),
    wrestlingChain("shoot-spinout", "Shoot → Spin Out", "attack", "Finish the motion and spin out to a balanced stance.", ["Shoot", "Spin out"]),
    wrestlingChain("shoot-recover-shoot", "Shoot → Recover → Shoot", "attack", "Recover a clean stance before taking the second shot.", ["Shoot", "Recover", "Shoot"])
  ]),
  round("defense", "Defense", [
    wrestlingChain("downblock-shoot", "Down Block → Shoot", "response", "Down block, recover base, then attack back.", ["Down block", "Shoot"]),
    wrestlingChain("sprawl-shoot", "Sprawl → Shoot", "response", "Sprawl, bring your feet underneath you, and shoot.", ["Sprawl", "Shoot"]),
    wrestlingChain("sprawl-spin", "Sprawl → Spin", "response", "Sprawl and spin around with control.", ["Sprawl", "Spin"])
  ]),
  WRESTLING_ROUNDS[4]
]);

const SUBMISSION_GRAPPLING_ROUNDS = Object.freeze([
  ...WRESTLING_ROUNDS.slice(0, 4),
  Object.freeze({ ...round("grappling-recovery", "Grappling Recovery", [
    action("hip-escape", "Hip Escape", "recovery", "Frame, move your hips, and rebuild safe position."),
    action("bridge", "Bridge", "recovery", "Drive through your feet and keep the motion controlled."),
    action("technical-stand-up", "Technical Stand Up", "recovery", "Protect your space and return to your feet safely."),
    action("hip-escape-repeat", "Hip Escape", "recovery", "Return to the foundation and finish with clean movement.")
  ]), mode: "bottom", commandPattern: Object.freeze({
    leadInDuration: 3, countdown: Object.freeze([3, 2, 1]), executionCommand: "Hit it"
  }) })
]);

const BOXING_ROUNDS = Object.freeze([
  FOUNDATIONAL_FOOTWORK_ROUND,
  round("straight-shots", "Straight Shots", [
    action("jab", "Jab", "attack", "Use the lead hand without reaching."),
    action("one-two", "1-2", "attack", "Turn the cross and return to stance."),
    action("angle-out", "Angle Out", "movement", "Exit on an angle with your guard up.")
  ]),
  round("defense", "Defense", [
    action("slip", "Slip", "defense", "Move just outside the center line."),
    action("roll", "Roll", "defense", "Stay balanced as you roll under."),
    action("angle-out", "Angle Out", "movement", "Finish the defense with your feet.")
  ]),
  round("combine", "Combine", [
    action("jab", "Jab", "attack", "Set the range with the lead hand."),
    action("one-two", "1-2", "attack", "Keep the combination straight and controlled."),
    action("angle-out", "Angle Out", "movement", "Move after the combination.")
  ]),
  Object.freeze({ ...round("control", "Control", [
    action("stance-motion", "Move Your Feet", "foundation", "Stay relaxed and hold your stance."),
    action("double-jab", "Double Jab", "attack", "Build rhythm without rushing."),
    action("slip", "Slip", "defense", "Finish responsible and ready.")
  ]), trailingTransition: false })
]);

const MUAY_THAI_ROUNDS = Object.freeze([
  FOUNDATIONAL_FOOTWORK_ROUND,
  round("defense", "Defense", [
    action("check", "Check", "defense", "Lift the leg without losing posture."),
    action("move", "Move Your Feet", "movement", "Reset your base after the check."),
    action("exit", "Exit", "movement", "Leave safely with your guard in place.")
  ]),
  round("striking", "Striking", [
    action("jab", "Jab", "attack", "Use the jab to establish range."),
    action("kick", "Kick", "attack", "Turn the hip and recover your stance."),
    action("exit", "Exit", "movement", "Move after the strike.")
  ]),
  round("close-range", "Close Range", [
    action("knee", "Knee", "attack", "Stay tall and return the foot under you."),
    action("teep", "Teep", "attack", "Create space with balance."),
    action("check", "Check", "defense", "Finish ready to defend.")
  ]),
  Object.freeze({ ...round("control", "Control", [
    action("stance-motion", "Move Your Feet", "foundation", "Control your pace and posture."),
    action("jab", "Jab", "attack", "Stay clean and accurate."),
    action("exit", "Exit", "movement", "Finish every exchange safely.")
  ]), trailingTransition: false })
]);

const MMA_ROUNDS = Object.freeze([
  FOUNDATIONAL_FOOTWORK_ROUND,
  round("entry", "Entry", [
    action("jab", "Jab", "attack", "Establish range before changing levels."),
    action("shoot", "Shoot", "attack", "Enter with posture and control."),
    action("exit", "Exit", "movement", "Recover your stance after the entry.")
  ]),
  round("defense", "Defense", [
    action("sprawl", "Sprawl", "defense", "Send the hips back and stay controlled."),
    action("pummel", "Pummel", "position", "Recover inside position with good posture."),
    action("exit", "Exit", "movement", "Clear safely and reset.")
  ]),
  round("connection", "Connection", [
    action("jab", "Jab", "attack", "Start with a clean straight attack."),
    action("level-change", "Level Change", "position", "Show the level without reaching."),
    action("sprawl", "Sprawl", "defense", "Return quickly to a stable stance.")
  ]),
  Object.freeze({ ...round("control", "Control", [
    action("stance-motion", "Move Your Feet", "foundation", "Control distance and stay ready."),
    action("pummel", "Pummel", "position", "Work for balanced inside position."),
    action("exit", "Exit", "movement", "Finish in a responsible stance.")
  ]), trailingTransition: false })
]);

const transition = (label, spokenCommand, coachingCue) =>
  Object.freeze({ duration: 3, label, spokenCommand, coachingCue });

export const COMBAT_DISCIPLINE_LIBRARY = Object.freeze({
  wrestling: Object.freeze({
    label: "Wrestling",
    transition: transition("Hand Fight", "Hand fight", "Stay active with your hands and keep position."),
    rounds: WRESTLING_ROUNDS
  }),
  boxing: Object.freeze({
    label: "Boxing",
    transition: transition("Move", "Move", "Stay responsible with your feet and guard."),
    rounds: BOXING_ROUNDS
  }),
  "muay-thai": Object.freeze({
    label: "Muay Thai",
    transition: transition("Reset", "Reset", "Recover your stance and guard before the next action."),
    rounds: MUAY_THAI_ROUNDS
  }),
  mma: Object.freeze({
    label: "MMA",
    transition: transition("Reset Position", "Reset position", "Return to a stance that supports striking and grappling."),
    rounds: MMA_ROUNDS
  }),
  "submission-grappling": Object.freeze({
    label: "Submission Grappling",
    derivedFrom: "wrestling",
    transition: transition("Hand Fight", "Hand fight", "Recover inside position and stay balanced."),
    rounds: SUBMISSION_GRAPPLING_ROUNDS
  })
});
