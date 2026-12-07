# Leaderboard staging browser-only verification

Run #622 verified the five deployed callable files and correct runtime account. Use the existing protected staging workflow with release leaderboard-1092, action leaderboard-staging-deploy, confirm sandman-combat-staging, exact merged main SHA and approval APPROVE_LEADERBOARD_621_STAGING_BROWSER_TEST_ONLY. This mode checks the exact #621 source and runtime again. If needed it configures transport just for that staging endpoint so Firebase sign-in can be verified. It verifies signed-out denial, authenticates one Youth and one Teen in an isolated browser using the exact three reviewed pages, and cleans up any needed temporary accounts.

Function source deploys, rebuilds, function creation/deletion, Hosting publication, IAM grants, real athlete writes and all production activity are out of scope. Failure stops without retry.
