import type { ExecArgs } from "@medusajs/framework/types"

import { runAuctionJobs } from "../modules/auction/job-runner"

/**
 * Deterministic local/verification trigger for the same job logic the
 * per-minute scheduled job runs. Usage:
 *   medusa exec ./src/scripts/auction-a3-run-jobs.ts
 */
export default async function auctionA3RunJobs({ container }: ExecArgs) {
  const summary = await runAuctionJobs(container)
  // eslint-disable-next-line no-console
  console.log(`A3_JOB_RESULT ${JSON.stringify(summary)}`)
}
