import { build } from "esbuild"
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import { execFileSync } from "node:child_process"

const ROOT = resolve(import.meta.dirname, "..")
const DIST = join(ROOT, "dist")

async function buildPlugin() {
  rmSync(DIST, { recursive: true, force: true })
  mkdirSync(DIST, { recursive: true })

  await build({
    entryPoints: [join(ROOT, "src", "index.ts")],
    outfile: join(DIST, "index.js"),
    bundle: true,
    platform: "node",
    target: "node20",
    format: "cjs",
    sourcemap: false,
    minify: false,
    external: ["node:sqlite"],
    logLevel: "info"
  })

  cpSync(join(ROOT, "plugin.json"), join(DIST, "plugin.json"))
  cpSync(join(ROOT, "images"), join(DIST, "images"), { recursive: true })
  cpSync(join(ROOT, "lang"), join(DIST, "lang"), { recursive: true })
  console.log(`Built Wox plugin -> ${DIST}`)
}

async function packagePlugin() {
  await buildPlugin()
  const outFile = join(ROOT, "wox.plugin.zen.wox")
  rmSync(outFile, { force: true })
  execFileSync("zip", ["-r", outFile, "."], { cwd: DIST, stdio: "inherit" })
  console.log(`Packaged Wox plugin -> ${outFile}`)
}

function getWoxUserPluginsDir() {
  const woxHome = join(homedir(), ".wox")
  const locationFile = join(woxHome, ".userdata.location")
  if (existsSync(locationFile)) {
    const userDataDir = readFileSync(locationFile, "utf8").trim()
    if (userDataDir) {
      return join(userDataDir, "plugins")
    }
  }
  return join(woxHome, "wox-user", "plugins")
}

async function installPlugin() {
  await buildPlugin()
  const pluginsDir = getWoxUserPluginsDir()
  const targetDir = join(pluginsDir, "wox.plugin.zen")
  mkdirSync(pluginsDir, { recursive: true })
  rmSync(targetDir, { recursive: true, force: true })
  cpSync(DIST, targetDir, { recursive: true })
  console.log(`Installed Wox plugin -> ${targetDir}`)
}

const command = process.argv[2] ?? "build"
if (command === "build") {
  await buildPlugin()
} else if (command === "package") {
  await packagePlugin()
} else if (command === "install") {
  await installPlugin()
} else {
  console.error(`Unknown command: ${command}. Expected build | package | install`)
  process.exit(1)
}
