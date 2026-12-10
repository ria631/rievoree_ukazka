import { describe, expect, it } from "vitest"
import { classify } from "./instrumentedFetch"

const at = (path: string) => classify(new URL(`https://project.supabase.co${path}`))

describe("classify", () => {
  it("names a database function call by the function", () => {
    expect(at("/rest/v1/rpc/approve_batch")).toEqual({ kind: "rpc", target: "approve_batch" })
  })

  it("names a table or view read by the relation, without the query string", () => {
    expect(
      classify(new URL("https://project.supabase.co/rest/v1/entities?select=id,name&order=name")),
    ).toEqual({ kind: "rest", target: "entities" })
  })

  it("keeps the auth endpoint", () => {
    expect(at("/auth/v1/token")).toEqual({ kind: "auth", target: "token" })
  })

  it("groups storage and names edge functions", () => {
    expect(at("/storage/v1/object/upload/sign/ingest/a.csv")).toEqual({ kind: "storage", target: "storage" })
    expect(at("/functions/v1/demo-session")).toEqual({ kind: "functions", target: "demo-session" })
  })

  it("falls back to the path for anything else", () => {
    expect(at("/somewhere/else")).toEqual({ kind: "rest", target: "/somewhere/else" })
  })
})
