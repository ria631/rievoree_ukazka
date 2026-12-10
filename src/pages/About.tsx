import { MotionConfig, motion } from "motion/react"
import { Link } from "@tanstack/react-router"
import { AUTHOR, EVIDENCE, contactLinks, repoUrl } from "@/lib/author"
import { usePageMeta } from "@/lib/pageMeta"

const STACK = [
  "React 19",
  "TypeScript",
  "Vite",
  "Tailwind v4",
  "TanStack",
  "recharts",
  "Supabase",
  "Postgres",
  "Edge / Deno",
  "Docker",
  "pg_cron",
  "pg_net",
  "RLS",
]

const LAYERS = [
  ["Browser", "React 19 reaches Postgres through one instrumented fetch — the seam the X-ray panel taps."],
  [
    "Edge / Deno",
    "Validated ingest, the demo sign-in and the review notice (a log line and a timeline event) run as Deno edge functions.",
  ],
  [
    "Postgres",
    "Row-level security, trigger chains, scheduled refresh and HTTP callbacks live in the database.",
  ],
  [
    "Docker worker",
    "A containerised Deno service drains the ingest queue with atomic, skip-locked claims — in the local stack (docker compose); the hosted demo reads CSV and Excel in the browser.",
  ],
]

export function About() {
  usePageMeta(
    "How X-Ray is built — Mariia Chernenko",
    "How X-Ray works under the hood: React 19, Postgres with row-level security, an ETL pipeline, scheduled jobs and edge functions — and the tests that prove it.",
  )
  return (
    <MotionConfig reducedMotion="user">
      <section className="mx-auto max-w-3xl px-6 py-20 md:py-28">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: "easeOut" }}
        >
          <span className="font-mono text-xs font-semibold tracking-widest text-accent uppercase">About</span>
          <h1 className="poster mt-3 text-[clamp(2rem,7.5vw,4.6rem)] leading-[0.88] text-foreground">
            A real backend, made visible.
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-muted-foreground">
            X-Ray is a financial reporting engine built backend-first: messy spreadsheets in, validated and
            anomaly-screened reports out — with row-level security, a real ETL pipeline, scheduled jobs, and a
            live X-ray of every layer. This site is the demo: explore it read-only, or create an account and
            land in a sample workspace.
          </p>
        </motion.div>

        <div className="mt-10 flex flex-wrap gap-2">
          {STACK.map((s, i) => (
            <motion.span
              key={s}
              initial={{ opacity: 0, y: 8 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.3, delay: i * 0.03 }}
              className="rounded-full border border-border px-3 py-1.5 font-mono text-xs text-foreground/75"
            >
              {s}
            </motion.span>
          ))}
        </div>

        <div className="mt-14">
          <h2 className="poster text-[clamp(1.4rem,4vw,2.2rem)] text-foreground">
            Four layers, each doing real work.
          </h2>
          <div className="mt-6 space-y-3">
            {LAYERS.map(([layer, detail], i) => (
              <motion.div
                key={layer}
                initial={{ opacity: 0, y: 14 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: "-40px" }}
                transition={{ duration: 0.4, delay: i * 0.06 }}
                className="flex flex-col gap-2 rounded-2xl border border-border p-5 md:flex-row md:items-center md:gap-6"
              >
                <span className="flex items-center gap-3 md:w-52 md:shrink-0">
                  <span className="font-mono text-sm text-foreground/75">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <span className="text-lg font-semibold">{layer}</span>
                </span>
                <p className="flex-1 text-sm leading-relaxed text-muted-foreground">{detail}</p>
              </motion.div>
            ))}
          </div>
        </div>

        <div className="mt-16 border-t border-border pt-12">
          <span className="font-mono text-xs font-semibold tracking-widest text-accent uppercase">
            Who built it
          </span>
          <h2 className="poster mt-3 text-[clamp(1.6rem,5vw,2.8rem)] leading-[0.92] text-foreground">
            {AUTHOR.name}
          </h2>
          <p className="mt-4 max-w-2xl text-lg leading-relaxed text-muted-foreground">
            Built end to end as a portfolio project: the data model and its security, the ETL and the anomaly
            screen, the scheduled jobs, the edge functions, the React app and the X-ray that shows them
            working. Each claim below links to the code behind it.
          </p>
          <dl className="mt-8 divide-y divide-border border-y border-border">
            {EVIDENCE.map((e) => (
              <div key={e.area} className="grid gap-2 py-5 md:grid-cols-[12rem_1fr] md:gap-6">
                <dt className="font-display text-lg leading-tight font-extrabold uppercase">{e.area}</dt>
                <dd>
                  <p className="text-base leading-relaxed text-foreground">{e.plain}</p>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{e.tech}</p>
                  <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs">
                    {e.where.map((w) => (
                      <a
                        key={w.path}
                        href={repoUrl(w.path)}
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold text-foreground underline-offset-4 hover:underline"
                      >
                        {w.label} ↗
                      </a>
                    ))}
                  </p>
                </dd>
              </div>
            ))}
          </dl>
          <div className="mt-8 flex flex-wrap gap-3">
            {contactLinks().map((c) => (
              <a
                key={c.href}
                href={c.href}
                {...(c.external ? { target: "_blank", rel: "noreferrer" } : {})}
                className="rounded-md bg-primary px-6 py-3 font-mono text-xs font-bold tracking-widest text-primary-foreground uppercase transition hover:brightness-125"
              >
                {c.label}
              </a>
            ))}
            <Link
              to="/"
              className="rounded-md border-[1.5px] border-foreground px-6 py-3 font-mono text-xs font-bold tracking-widest text-foreground uppercase transition hover:bg-foreground/10"
            >
              Back to the demo
            </Link>
          </div>
        </div>
      </section>
    </MotionConfig>
  )
}
