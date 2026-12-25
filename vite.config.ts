import fs from "node:fs"
import path from "node:path"
import os from "node:os"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import { defineConfig, loadEnv, type Plugin } from "vite"
import { handleVrfRevealRequest } from "./server/vrfSigner.mjs"

function getWslIp(): string {
  const interfaces = os.networkInterfaces()
  const eth0 = interfaces["eth0"]
  const ipv4 = eth0?.find((addr) => addr.family === "IPv4" && !addr.internal)
  return ipv4?.address ?? "0.0.0.0"
}

function vrfRevealDevPlugin(mode: string): Plugin {
  const env = loadEnv(mode, process.cwd(), "")
  const depPath = path.resolve(import.meta.dirname, "./src/lib/starknet/deployment.json")

  return {
    name: "loot-showcase-vrf-reveal",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/api/vrf-reveal", (req, res) => {
        if (req.method !== "POST") {
          res.statusCode = 405
          res.setHeader("Content-Type", "application/json")
          res.end(JSON.stringify({ error: "Method not allowed" }))
          return
        }

        let rawBody = ""
        req.on("data", (chunk: Buffer) => {
          rawBody += chunk.toString("utf8")
        })
        req.on("end", async () => {
          try {
            const body = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {}
            let deployment: { contractAddress?: string; rpcUrl?: string; network?: string } = {}
            try {
              deployment = JSON.parse(fs.readFileSync(depPath, "utf8"))
            } catch {
              deployment = {}
            }

            const result = await handleVrfRevealRequest({
              player: String(body.player ?? ""),
              kind: String(body.kind ?? ""),
              contractAddress:
                typeof body.contractAddress === "string" ? body.contractAddress : undefined,
              allowedContractAddress:
                env.LOOT_SHOWCASE_ADDRESS || deployment.contractAddress || undefined,
              rpcUrl:
                env.STARKNET_RPC_URL ||
                env.VITE_STARKNET_RPC_URL ||
                deployment.rpcUrl ||
                "https://starknet-sepolia.drpc.org",
              chainId: env.STARKNET_CHAIN_ID || deployment.network || "SN_SEPOLIA",
              secretKey: env.VRF_SIGNER_PRIVATE_KEY || process.env.VRF_SIGNER_PRIVATE_KEY,
            })

            res.statusCode = result.status
            res.setHeader("Content-Type", "application/json")
            res.end(JSON.stringify(result.body))
          } catch (err) {
            res.statusCode = 400
            res.setHeader("Content-Type", "application/json")
            res.end(
              JSON.stringify({
                error: err instanceof Error ? err.message : "Invalid VRF reveal request",
              })
            )
          }
        })
      })
    },
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), vrfRevealDevPlugin(mode)],
  server: {
    host: getWslIp(),
    port: 5173,
  },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
}))