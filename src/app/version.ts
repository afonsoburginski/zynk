import packageJson from "../../package.json"

/** The one version string, read from package.json so a release bumps it in one place. */
export const VERSION: string = packageJson.version
