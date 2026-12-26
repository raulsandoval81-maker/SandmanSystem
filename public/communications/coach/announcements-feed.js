import { requireCoach } from "/assets/js/coach-guard.js";
import { board } from "../shared/bulletin-board.js";
import { moderation, bindModerator } from "./bulletin-console.js";
await requireCoach();
await board("coach", null, moderation);
bindModerator(() => location.reload());
