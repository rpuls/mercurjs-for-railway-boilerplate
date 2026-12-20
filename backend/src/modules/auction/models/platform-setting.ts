import { model } from "@medusajs/framework/utils"

export const PlatformSetting = model.define("platform_setting", {
  id: model.id({ prefix: "pset" }).primaryKey(),
  key: model.text().unique(),
  value: model.json(),
})

export default PlatformSetting
