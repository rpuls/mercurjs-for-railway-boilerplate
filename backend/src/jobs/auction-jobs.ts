import type { MedusaContainer } from "@medusajs/framework/types"

import { runAuctionJobs } from "../modules/auction/job-runner"

export default async function auctionJobsJob(container: MedusaContainer) {
  return await runAuctionJobs(container)
}

export const config = {
  name: "auction-jobs",
  schedule: "* * * * *",
}
