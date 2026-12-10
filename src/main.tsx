import { QueryClientProvider } from "@tanstack/react-query"
import { RouterProvider } from "@tanstack/react-router"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "./index.css"
import { router } from "./app/router"
import { AuthProvider } from "./lib/auth/AuthProvider"
import { installTornEdges } from "./lib/tornEdge"
import { queryClient } from "./lib/queryClient"

installTornEdges()

// After a deploy, a tab opened earlier asks for chunk names that no longer
// exist. Reload once to pick up the new build; the flag stops a reload loop
// when the network is really down.
window.addEventListener("vite:preloadError", (event) => {
  const key = "xray:chunk-reload"
  try {
    if (sessionStorage.getItem(key)) return
    sessionStorage.setItem(key, "1")
  } catch {
    return
  }
  event.preventDefault()
  window.location.reload()
})
window.addEventListener("load", () => {
  setTimeout(() => {
    try {
      sessionStorage.removeItem("xray:chunk-reload")
    } catch {
      /* storage blocked */
    }
  }, 10_000)
})

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
)
