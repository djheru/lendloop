/**
 * Decides if a pull request from Dependabot can merge with no person.
 *
 * `.github/workflows/dependabot-auto-merge.yml` runs this script. It reads
 * two texts from the environment, prints the decision, and writes it where
 * GitHub Actions reads it. `support/auto-merge-policy.mts` holds the rule.
 *
 * To see the decision for a pull request on your machine:
 *
 *   PR_BRANCH="$(gh pr view NUMBER --json headRefName --jq .headRefName)" \
 *   PR_COMMITS_JSON="$(gh api repos/OWNER/REPO/pulls/NUMBER/commits)" \
 *   node scripts/dependabot-auto-merge.mts
 *
 * It changes nothing there: the two files that it writes exist only in a
 * workflow run.
 */
import { appendFileSync } from "node:fs";
import { decide } from "./support/auto-merge-policy.mts";

const { GITHUB_OUTPUT, GITHUB_STEP_SUMMARY, PR_BRANCH, PR_COMMITS_JSON } = process.env;

const decision = decide({ branch: PR_BRANCH, commitsJson: PR_COMMITS_JSON });
const summary = decision.summary.join("\n");

console.info(summary);
if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `${summary}\n`);
if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `auto-merge=${decision.autoMerge}\n`);
