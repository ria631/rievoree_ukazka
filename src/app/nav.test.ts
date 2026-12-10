import { describe, expect, it } from "vitest"
import { hasRole } from "./nav"

describe("hasRole", () => {
  it("ranks viewer < manager < admin < super admin", () => {
    expect(hasRole("manager", "manager")).toBe(true)
    expect(hasRole("admin", "manager")).toBe(true)
    expect(hasRole("super_admin", "admin")).toBe(true)
    expect(hasRole("viewer", "manager")).toBe(false)
    expect(hasRole("manager", "admin")).toBe(false)
  })

  it("treats a missing or unknown role as a viewer", () => {
    expect(hasRole(null, "viewer")).toBe(true)
    expect(hasRole(undefined, "manager")).toBe(false)
    expect(hasRole("owner", "manager")).toBe(false)
  })
})
